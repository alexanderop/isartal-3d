# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "shapely", "pyproj", "tifffile", "imagecodecs", "mapbox-earcut", "lxml"]
# ///
"""Builds one town of the map from open geodata.

    uv run tools/town.py koenigsdorf

To add a town, append its key, name and official municipality number (ags) to src/data/towns.json and
run this. Order matters: a town ends where the ones above it begin, so rebuild those below after a
change. Rebuilding Geretsried renumbers its houses, so run history.py afterwards. Run buses.py after
every new town.

Sources
  OpenStreetMap (ODbL): places, streets, land use, municipal boundary.
  Bayerische Vermessungsverwaltung (CC BY 4.0): LoD2 buildings, DGM1 terrain, DOM20 surface,
  DOP40 aerial photos for roof colours and tree types. Regional builds use DGM5 and LoD2
  with mapped woodland and a deterministic roof palette.

Writes src/data/towns/<key>.bin (gzip, see src/map/city.ts for the reader), <key>.json with the places
and the town's rectangle in src/data/areas.json. Each file uses a local scale to fit its
coordinates into 16 bits. Downloaded tiles are cached in .cache. Use uv run tools/places.py to refresh only the places.
"""

import gzip
import json
import math
import re
import struct
import subprocess
import sys
import time
import urllib.parse
import warnings
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from place_ids import assign_ids

import regional
import mapbox_earcut as earcut
import numpy as np
import pyproj
import shapely
import tifffile
from lxml import etree
from scipy import ndimage
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
DATA = ROOT / "src/data"
OUT = DATA / "towns"
BAVARIA = "https://download1.bayernwolke.de/a"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
UNIT = 0.2  # metres per integer step for every int16 coordinate
STEP = 20  # metres between terrain samples
CHUNK = 256  # metres per tree tile, so an offset fits one byte
# Map space of all towns starts at the middle of Geretsried, at its lowest ground.
ORIGIN = (684260.0, 5305030.0, 572.5465087890625)
TOWNS = json.loads((DATA / "towns.json").read_text())
KEYS = [each["key"] for each in TOWNS]
# Corner of the working grid in UTM. Set once the outline is known.
X0, Y0, X1, Y1 = 0, 0, 0, 0

to_utm = pyproj.Transformer.from_crs(4326, 25832, always_xy=True).transform
to_wgs = pyproj.Transformer.from_crs(25832, 4326, always_xy=True).transform

QUERY_PLACES = """[out:json][timeout:120];
area["de:amtlicher_gemeindeschluessel"="{ags}"]["admin_level"="8"]->.a;
rel["de:amtlicher_gemeindeschluessel"="{ags}"]["admin_level"="8"];out geom;
(nwr(area.a)["amenity"];nwr(area.a)["leisure"];nwr(area.a)["shop"];nwr(area.a)["tourism"];nwr(area.a)["healthcare"];nwr(area.a)["office"="government"];nwr(area.a)["sport"];nwr(area.a)["railway"];nwr(area.a)["historic"];);out geom;"""
QUERY_MAP = """[out:json][timeout:170][bbox:%s];
(way["highway"];way["railway"~"rail"];way["waterway"];wr["natural"];wr["landuse"];wr["leisure"~"pitch|park|golf_course|garden|track|swimming_pool"];node["natural"="tree"];way["natural"="tree_row"];node["place"];way["bridge"];);out geom;"""

QUERY_BUS = """[out:json][timeout:60][bbox:%s];
(node["highway"="bus_stop"];node["public_transport"="platform"]["bus"="yes"];);out;"""


def download(url, target, data=None):
    """Uses curl, because the tile server likes to go silent. It gives up on a stalled transfer and resumes it."""
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    command = ["curl", "-sSfL", "-A", "city-map-build/1.0", "--connect-timeout", "20", "--speed-limit", "20000", "--speed-time", "25", "-o", str(partial), url]
    if data:
        # Database queries think for a while before the first byte.
        command[command.index("25")] = "180"
        subprocess.run([*command, "--data-binary", data], check=True)
    else:
        for attempt in range(12):
            if subprocess.run([*command, "-C", "-"], check=False).returncode == 0:
                break
        else:
            raise OSError(f"{url} keeps failing")
    partial.rename(target)


def overpass(name, query):
    target = CACHE / name
    body = urllib.parse.urlencode({"data": query})
    for attempt in range(12):
        if target.exists():
            try:
                response = json.loads(target.read_text())
                if "remark" in response:
                    raise ValueError(f"{name}: incomplete Overpass response: {response['remark']}")
                return response["elements"]
            except (json.JSONDecodeError, KeyError):
                # Busy servers answer with an error page.
                target.unlink()
        if attempt:
            time.sleep(10)
        try:
            download(OVERPASS[attempt % len(OVERPASS)], target, body)
        except (OSError, subprocess.CalledProcessError) as error:
            print(name, error, file=sys.stderr)
    sys.exit(f"OpenStreetMap did not answer for {name}. Try again later.")


def shrink(raw, target, reduce):
    """Keeps one value per metre and drops the original, which is up to 25 times larger."""
    if target.exists():
        return
    values = reduce(tifffile.imread(raw))
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".part.npz")
    np.savez_compressed(partial, values)
    partial.rename(target)
    raw.unlink()


def mean_height(tile):
    tile = tile.astype(np.float32)
    tile[(tile < 300) | (tile > 2000)] = np.nan
    with np.errstate(all="ignore"), warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return np.nanmean(tile.reshape(1000, 5, 1000, 5), axis=(1, 3))


def sample_photo(tile):
    index = ((np.arange(1000) + 0.5) * 2.5).astype(int)
    return tile[::-1, :, :3][np.ix_(index, index)]


def fetch_tile(x, y):
    name = f"{x}_{y}"
    download(f"{BAVARIA}/dgm/dgm1/{name}.tif", CACHE / f"dgm/{name}.tif")
    for kind, url, reduce in (("dop", f"{BAVARIA}/dop40/data/32{name}.tif", sample_photo), ("dom", f"{BAVARIA}/dom20/DOM/32{name}_20_DOM.tif", mean_height)):
        small = CACHE / f"{kind}1/{name}.npz"
        if not small.exists():
            raw = CACHE / f"{kind}/{name}.tif"
            download(url, raw)
            shrink(raw, small, reduce)


def fetch_tiles(outline):
    """Only the tiles the town touches. The rest of the rectangle stays empty."""
    wanted = [(x, y) for x in range(X0 // 1000, X1 // 1000) for y in range(Y0 // 1000, Y1 // 1000) if outline.intersects(box(x * 1000, y * 1000, x * 1000 + 1000, y * 1000 + 1000).buffer(30))]
    print(len(wanted), "tiles")
    houses = {(x // 2 * 2, y // 2 * 2) for x, y in wanted}
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(lambda at: download(f"{BAVARIA}/lod2/citygml/{at[0]}_{at[1]}.gml", CACHE / f"lod2/{at[0]}_{at[1]}.gml"), sorted(houses)))
        list(pool.map(lambda at: fetch_tile(*at), wanted))
    return wanted, sorted(houses)


def raster(kind, tiles):
    """Mosaic of 1 m cells, row 0 in the south."""
    mosaic = np.full((Y1 - Y0, X1 - X0), np.nan, np.float32)
    for x, y in tiles:
        if kind == "dom":
            tile = np.load(CACHE / f"dom1/{x}_{y}.npz")["arr_0"]
        else:
            tile = tifffile.imread(CACHE / kind / f"{x}_{y}.tif").astype(np.float32)
            tile[(tile < 300) | (tile > 2000)] = np.nan
        row, col = y * 1000 - Y0, x * 1000 - X0
        mosaic[row : row + 1000, col : col + 1000] = tile[::-1]
    return mosaic


def photo(tiles):
    """Aerial photo as 1 m cells of red, green and blue, row 0 in the south."""
    mosaic = np.zeros((Y1 - Y0, X1 - X0, 3), np.uint8)
    for x, y in tiles:
        row, col = y * 1000 - Y0, x * 1000 - X0
        mosaic[row : row + 1000, col : col + 1000] = np.load(CACHE / f"dop1/{x}_{y}.npz")["arr_0"]
    return mosaic


def read_model(key):
    raw = gzip.decompress((OUT / f"{key}.bin").read_bytes())
    size = struct.unpack("<I", raw[:4])[0]
    head = json.loads(raw[4 : 4 + size])
    def section(name):
        offset, count, kind = head["sections"][name]
        return np.frombuffer(raw, "<" + kind, count, 4 + size + offset)

    return head, section


def finished(key):
    """Outline of a town as it was built, in UTM."""
    head, section = read_model(key)
    edge = section("edge").reshape(3, -1)[:2].T * head["unit"]
    edge += ORIGIN[:2] + np.array(head.get("offset", (0, 0))[:2])
    ends = head.get("edgeEnds", [len(edge)])
    return unary_union([shapely.make_valid(Polygon(edge[a:b])) for a, b in zip([0] + ends, ends)])


def write_overview():
    """Tiny outlines in shared map metres. Opening the town picker shouldn't load any 3D models."""
    shapes = {}
    for entry in TOWNS:
        key = entry["key"]
        if not (OUT / f"{key}.bin").exists():
            continue
        shape, *islands = sorted(polygons(finished(key)), key=lambda polygon: -polygon.area)
        shape = shape.simplify(110)
        edge = [[round(x - ORIGIN[0]), round(y - ORIGIN[1])] for x, y in shape.exterior.coords]
        districts = json.loads((OUT / f"{key}.json").read_text())["districts"]
        centre = next(([d["x"], d["y"]] for d in districts if d["name"] == entry["name"]), None)
        if not centre:
            point = shape.representative_point()
            centre = [round(point.x - ORIGIN[0]), round(point.y - ORIGIN[1])]
        shapes[key] = {"centre": centre, "edge": edge}
        if entry.get("nature"):
            edge, *islands = read_model(key)[0]["boundary"]
            shapes[key] = {"centre": centre, "edge": edge, "islands": islands}
        elif islands:
            shapes[key]["islands"] = [[[round(x - ORIGIN[0]), round(y - ORIGIN[1])]
                                       for x, y in island.simplify(60).exterior.coords]
                                      for island in islands if island.area > 10000]
    (DATA / "overview.json").write_text(json.dumps(shapes, separators=(",", ":")) + "\n")


def roof_color(image, footprint):
    """Colour of the sunlit half of a roof, ignoring trees that hang over it."""
    inner = footprint.buffer(-1)
    if inner.is_empty:
        inner = footprint
    x0, y0, x1, y1 = (int(v) for v in inner.bounds)
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    inside = shapely.contains_xy(inner, xs, ys)
    pixels = image[ys[inside].astype(int) - Y0, xs[inside].astype(int) - X0].astype(float)
    if not len(pixels):
        point = footprint.representative_point()
        pixels = image[int(point.y) - Y0, int(point.x) - X0][None].astype(float)
    leaf = 2 * pixels[:, 1] - pixels[:, 0] - pixels[:, 2] > 24
    if 0.1 < leaf.mean() < 0.7:
        pixels = pixels[~leaf]
    light = pixels.sum(axis=1)
    return np.median(pixels[light >= np.median(light)], axis=0).round().astype(int)


# Building use from the official function code: which kind of facade to draw. Keep in step with meshes.ts.
FACADES = {"2463": 1, "2465": 1, "2461": 1, "2523": 1, "1610": 1, "3041": 2, "3043": 2, "2000": 3, "2050": 1, "1800": 1}


def ring(points):
    return [to_utm(p["lon"], p["lat"]) for p in points if p]


def polygon(element):
    """Area of a closed way or multipolygon, or None."""
    if element["type"] == "way":
        points = ring(element.get("geometry", []))
        if len(points) < 4 or points[0] != points[-1]:
            return None
        return shapely.make_valid(Polygon(points))
    if element["type"] != "relation":
        return None
    lines = {"outer": [], "inner": []}
    for member in element["members"]:
        if member["type"] == "way" and len(member.get("geometry", [])) > 1:
            lines["inner" if member["role"] == "inner" else "outer"].append(LineString(ring(member["geometry"])))
    outer = unary_union(list(polygonize(unary_union(lines["outer"])))) if lines["outer"] else None
    if outer is None or outer.is_empty:
        return None
    inner = unary_union(list(polygonize(unary_union(lines["inner"])))) if lines["inner"] else Polygon()
    return outer.difference(inner)


def polygons(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == "Polygon":
        return [geometry]
    return [p for part in getattr(geometry, "geoms", []) for p in polygons(part)]


def lines(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == "LineString":
        return [geometry]
    return [g for g in getattr(geometry, "geoms", []) if g.geom_type == "LineString"]


# --- buildings -------------------------------------------------------------

def triangulate(points):
    """Triangles of a planar 3D ring that keep the ring's facing."""
    normal = np.zeros(3)
    for a, b in zip(points, np.roll(points, -1, axis=0)):
        normal += np.cross(a - points[0], b - points[0])
    axis = int(np.argmax(np.abs(normal)))
    flat = np.delete(points, axis, axis=1)
    index = earcut.triangulate_float64(flat, np.array([len(flat)], np.uint32)).reshape(-1, 3)
    out = []
    for a, b, c in index:
        facing = np.dot(np.cross(points[b] - points[a], points[c] - points[a]), normal)
        out.append((a, b, c) if facing > 0 else (a, c, b))
    return out


def read_buildings(outline, tiles):
    prepared = shapely.prepare(outline) or outline
    ns = {"bldg": "http://www.opengis.net/citygml/building/1.0", "gml": "http://www.opengis.net/gml"}
    buildings = []
    for path in sorted(CACHE / f"lod2/{x}_{y}.gml" for x, y in tiles):
        for _, node in etree.iterparse(str(path), tag=f"{{{ns['bldg']}}}Building", huge_tree=True):
            surfaces = {}
            for kind in ("Roof", "Wall", "Ground"):
                found = node.iterfind(f".//bldg:{kind}Surface//gml:Polygon/gml:exterior//gml:posList", ns)
                surfaces[kind] = [np.array(p.text.split(), float).reshape(-1, 3)[:-1] for p in found]
            node_function = node.findtext(".//bldg:function", namespaces=ns)
            node.clear()
            function = (node_function or "").split("_")[-1]
            ground = [Polygon(p[:, :2]) for p in surfaces["Ground"] if len(p) > 2]
            footprint = unary_union([shapely.make_valid(p) for p in ground]) if ground else Polygon()
            if footprint.area < 14 or not prepared.contains(footprint.centroid):
                continue
            low = min(p[:, 2].min() for p in surfaces["Ground"])
            vertices, order, triangles = {}, [], []
            for points in surfaces["Roof"] + surfaces["Wall"]:
                if len(points) < 3:
                    continue
                local = []
                for x, y, z in points:
                    # Sink the walls so no gap shows where the coarser terrain dips below them.
                    key = (round(x / UNIT), round(y / UNIT), round((z - 2 if z < low + 0.3 else z) / UNIT))
                    if key not in vertices:
                        vertices[key] = len(order)
                        order.append(key)
                    local.append(vertices[key])
                for a, b, c in triangulate(points):
                    face = local[a], local[b], local[c]
                    if len(set(face)) == 3:
                        triangles.append(face)
            if not triangles:
                continue
            top = max(p[:, 2].max() for p in surfaces["Roof"])
            buildings.append({"footprint": footprint, "facade": FACADES.get(function, 0), "low": low, "top": top, "vertices": np.array(order) * UNIT, "triangles": triangles})
    return buildings


# --- places ----------------------------------------------------------------

AMENITY = {
    "restaurant": ("food", "Restaurant"), "fast_food": ("food", "Takeaway"), "cafe": ("food", "Café"),
    "ice_cream": ("food", "Ice cream"), "pub": ("food", "Pub"), "bar": ("food", "Bar"),
    "biergarten": ("food", "Beer garden"), "nightclub": ("food", "Nightclub"),
    "doctors": ("health", "Doctor"), "dentist": ("health", "Dentist"), "pharmacy": ("health", "Pharmacy"),
    "clinic": ("health", "Clinic"), "hospital": ("health", "Hospital"), "veterinary": ("health", "Vet"),
    "school": ("school", "School"), "kindergarten": ("school", "Kindergarten"), "childcare": ("school", "Childcare"),
    "music_school": ("school", "Music school"), "driving_school": ("school", "Driving school"),
    "library": ("city", "Library"), "townhall": ("city", "Town hall"), "police": ("city", "Police"),
    "fire_station": ("city", "Fire station"), "post_office": ("city", "Post office"), "bank": ("city", "Bank"),
    "atm": ("city", "ATM"), "place_of_worship": ("city", "Church"), "community_centre": ("city", "Community centre"),
    "social_centre": ("city", "Community centre"), "events_venue": ("city", "Events venue"),
    "social_facility": ("city", "Social services"), "marketplace": ("city", "Market"), "toilets": ("city", "Public toilet"),
    "theatre": ("city", "Theatre"), "cinema": ("city", "Cinema"),
    "charging_station": ("transport", "EV charging"), "fuel": ("transport", "Petrol station"),
    "car_sharing": ("transport", "Car sharing"), "car_wash": ("transport", "Car wash"),
    "dojo": ("fitness", "Martial arts"),
}
GROCERY = {
    "supermarket": "Supermarket", "bakery": "Bakery", "butcher": "Butcher", "beverages": "Drinks market",
    "convenience": "Convenience store", "greengrocer": "Greengrocer", "farm": "Farm shop", "chemist": "Drugstore",
    "kiosk": "Kiosk",
}
SHOP = {
    "car": "Car dealer", "car_repair": "Car repair", "clothes": "Clothes shop", "doityourself": "DIY store",
    "sports": "Sports shop", "beauty": "Beauty salon", "shoes": "Shoe shop", "bicycle": "Bike shop",
    "electronics": "Electronics shop", "furniture": "Furniture store", "optician": "Optician", "outdoor": "Outdoor shop",
    "books": "Bookshop", "toys": "Toy shop", "music": "Music shop", "variety_store": "Discount store",
    "funeral_directors": "Funeral director", "medical_supply": "Medical supplies", "charity": "Charity shop",
    "kitchen": "Kitchen studio", "caravan": "Caravan dealer", "motorcycle": "Motorbike dealer", "tiles": "Tile shop",
    "wine": "Wine shop", "trade": "Trade supplies", "tyres": "Tyre shop", "jewelry": "Jeweller", "deli": "Delicatessen",
    "lottery": "Lottery and kiosk", "tobacco": "Tobacconist",
}
SPORT = {
    "soccer": "Football pitch", "tennis": "Tennis court", "basketball": "Basketball court", "karting": "Karting track",
    "beachvolleyball": "Beach volleyball", "equestrian": "Horse riding", "archery": "Archery range",
    "athletics": "Athletics track", "table_tennis": "Table tennis", "skateboard": "Skate park", "boules": "Boules",
    "multi": "Sports ground", "climbing": "Climbing", "shooting": "Shooting range", "ice_stock": "Ice stock",
}


def classify(tags):
    amenity, leisure, shop = tags.get("amenity"), tags.get("leisure"), tags.get("shop")
    sports = tags.get("sport", "").split(";")
    if tags.get("railway") in ("station", "halt") and tags.get("train") == "yes" and tags.get("name"):
        return "transport", "Train station"
    if tags.get("highway") == "bus_stop" or tags.get("public_transport") == "platform":
        return ("transport", "Bus stop") if "name" in tags else None
    if tags.get("access") in ("private", "no"):
        return None
    # A closed place keeps its name and sport on the map, as the Alpamare in Bad Tölz does.
    if any(key.startswith(("abandoned:", "disused:")) for key in tags) and not (amenity or leisure or shop):
        return None
    # Accommodation for refugees is a home, not a destination.
    if "refugee" in tags.get("social_facility:for", "") or "asyl" in tags.get("name", "").lower():
        return None
    named = "name" in tags
    if named and ("swimming" in sports or "bad" in tags["name"].lower().split()[-1:]) and leisure != "swimming_pool":
        return "swim", "Swimming pool"
    if "ice_skating" in sports or "ice_hockey" in sports:
        return "swim", "Ice rink"
    if leisure == "fitness_centre" or (leisure == "sports_centre" and set(sports) & {"fitness", "gymnastics"}):
        return ("fitness", "Squash and gym" if "squash" in sports else "Gym") if named else None
    if leisure == "fitness_station":
        return "fitness", "Outdoor gym"
    if amenity in AMENITY:
        category, kind = AMENITY[amenity]
        if amenity == "place_of_worship" and tags.get("religion") == "muslim":
            kind = "Mosque"
        if amenity == "charging_station":
            return category, kind
        return (category, kind) if named or amenity in ("toilets", "atm", "marketplace") else None
    if leisure == "slipway" and named:
        return "play", "Boat launch"
    if leisure == "playground":
        return "play", "Playground"
    if leisure == "park" and named:
        return "play", "Park"
    if leisure in ("pitch", "sports_centre", "stadium", "track", "sports_hall", "horse_riding"):
        kind = next((SPORT[s] for s in sports if s in SPORT), None)
        if leisure == "stadium":
            kind = "Stadium"
        if leisure == "sports_hall" or tags.get("name", "").startswith("Turnhalle"):
            kind = "Sports hall"
        if not kind and not named:
            return None
        return "sport", kind or "Sports centre"
    if shop in GROCERY and named:
        return "grocery", GROCERY[shop]
    if shop and shop != "vacant" and named:
        return "shop", SHOP.get(shop) or shop.replace("_", " ").capitalize()
    if tags.get("healthcare") and named:
        return "health", tags["healthcare"].replace("_", " ").capitalize()
    if tags.get("tourism") in ("hotel", "guest_house", "museum", "gallery") and named:
        return "city", tags["tourism"].replace("_", " ").capitalize()
    return None


def website(url, town_key):
    if not url:
        return None
    url = url if re.match(r"https?://", url) else "https://" + url
    # Mapping slips happen: the museum in Bad Tölz carries the address of the one in Wolfratshausen.
    if any(key in url.split("/")[2] for key in KEYS if key != town_key and "museum" in url):
        return None
    return url if re.fullmatch(r"https?://[^\s\"'<>;]+", url) else None


STOP_PREFIX = rf"^({'|'.join([*(each['name'] for each in TOWNS), 'Gelting'])}), "


def read_places(elements, town, streets, buildings, ground_at, town_key):
    footprints = shapely.STRtree([b["footprint"] for b in buildings])
    names = [s["name"] for s in streets]
    street_tree = shapely.STRtree([s["line"] for s in streets])
    found = []
    for element in elements:
        tags = element.get("tags", {})
        kind = classify(tags)
        if not kind:
            continue
        area = polygon(element) if element["type"] != "node" else None
        if element["type"] == "node":
            point = Point(to_utm(element["lon"], element["lat"]))
        elif area is not None and not area.is_empty:
            point = area.representative_point()
        else:
            box_ = element["bounds"]
            point = Point(to_utm((box_["minlon"] + box_["maxlon"]) / 2, (box_["minlat"] + box_["maxlat"]) / 2))
        if not town.contains(point):
            continue
        category, label = kind
        building = None
        if category not in ("play",) and label not in ("EV charging", "Outdoor gym", "Bus stop", "Train station") and tags.get("leisure") not in ("pitch", "track"):
            near = footprints.query_nearest(point, max_distance=12)
            if area is not None and not len(near):
                inside = footprints.query(area, predicate="intersects")
                near = inside[np.argsort([-buildings[i]["footprint"].area for i in inside])][:1]
            building = int(near[0]) if len(near) else None
        nearest = street_tree.query_nearest(point)
        street = tags.get("addr:street")
        address = f"{street} {tags.get('addr:housenumber', '')}".strip() if street else None
        lon, lat = to_wgs(point.x, point.y)
        ground = ground_at(point.x, point.y)
        top = buildings[building]["top"] if building is not None else ground + 2
        place = {
            "name": re.sub(STOP_PREFIX, "", tags.get("name") or label) if label == "Bus stop" else tags.get("name") or label,
            "category": category,
            "kind": label,
            "x": round(point.x - ORIGIN[0], 1),
            "y": round(point.y - ORIGIN[1], 1),
            "top": round(float(top - ORIGIN[2]), 1),
            "building": building,
            "address": address,
            "near": None if address else names[nearest[0]] if len(nearest) else None,
            "hours": tags.get("opening_hours"),
            "phone": tags.get("phone") or tags.get("contact:phone"),
            "website": website(tags.get("website") or tags.get("contact:website"), town_key),
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "osm": f"{element['type']}/{element['id']}",
        }
        # Keep each physical court so the atlas can count it, even if its neighbour is only metres away.
        if not tags.get("name"):
            place["unnamed"] = True
            if tags.get("leisure") in ("pitch", "sports_centre") and category == "sport":
                place["court"] = tags["leisure"] == "pitch"
                found.append(place)
                continue
        twin = next((
            p for p in found
            if (p["name"], p["category"], p.get("unnamed")) == (place["name"], category, place.get("unnamed"))
            and (p["kind"] == "Train station") == (label == "Train station")
            and math.dist((p["x"], p["y"]), (place["x"], place["y"])) < (120 if "name" in tags else 45)
        ), None)
        if twin:
            for key, value in place.items():
                if twin[key] is None:
                    twin[key] = value
            continue
        found.append(place)
    found.sort(key=lambda p: (p["category"], p["name"].lower(), p["osm"]))
    return [{k: v for k, v in p.items() if v is not None} for p in found]


def places_date(path):
    return json.loads(path.read_text())["osm3s"]["timestamp_osm_base"][:10]


def benches(elements):
    """Bench seats in the shared map's metres, with compass bearing if surveyed."""
    compass = {"north": 0, "east": 90, "south": 180, "west": 270}
    seats = []
    for element in elements:
        tags = element.get("tags", {})
        if element["type"] != "node" or tags.get("amenity") != "bench" or tags.get("indoor") == "yes":
            continue
        x, y = to_utm(element["lon"], element["lat"])
        direction = tags.get("direction", "")
        angle = int(direction) % 360 if direction.isdecimal() else compass.get(direction)
        seats.append([round(x - ORIGIN[0], 1), round(y - ORIGIN[1], 1), angle])
    return seats


def atlas_json(key, atlas, found, updated):
    prefix = "" if key == KEYS[0] else f"{key}-"
    places, retired = assign_ids(found, atlas, prefix)
    # The organiser corrects the older Wednesday entry in OSM.
    # https://www.procitgeretsried.de/wochenmarkt-in-geretsried/
    for place in places:
        if place.get("osm") == "node/8108498675" and place.get("hours") == "We 07:30-12:00":
            place["hours"] = "Tu 07:30-12:30"
    result = {**atlas, "placesUpdated": updated, "places": places}
    if retired:
        result["retired"] = retired
    else:
        result.pop("retired", None)
    return json.dumps(result, ensure_ascii=False, indent=1) + "\n"


# --- map layers ------------------------------------------------------------

ROAD = {
    "motorway_link": (0, 8), "primary": (0, 9), "primary_link": (0, 6), "secondary": (0, 8), "secondary_link": (0, 6),
    "tertiary": (1, 7), "tertiary_link": (1, 6), "residential": (2, 5.5), "unclassified": (2, 5), "living_street": (2, 5),
    "busway": (2, 5), "pedestrian": (3, 5), "service": (3, 3.4), "track": (4, 2.6), "path": (4, 1.4), "footway": (4, 1.8),
    "cycleway": (4, 2.2), "bridleway": (4, 1.6), "steps": (4, 1.8), "raceway": (1, 8),
}
# Painted in this order. Keep in step with AREAS in ground.ts.
AREAS = ["residential", "industrial", "farmland", "meadow", "scrub", "forest", "park", "cemetery", "parking", "shingle", "playground", "pitch", "hardcourt", "track", "water"]


def area_class(tags):
    natural, landuse, leisure = tags.get("natural"), tags.get("landuse"), tags.get("leisure")
    if natural == "water" or leisure == "swimming_pool" or landuse == "basin":
        return "water"
    if landuse == "forest" or natural == "wood":
        return "forest"
    if natural in ("scrub", "wetland"):
        return "scrub"
    if natural in ("shingle", "sand", "beach"):
        return "shingle"
    if landuse in ("meadow", "grass", "recreation_ground", "greenfield") or natural == "grassland":
        return "meadow"
    if landuse in ("farmland", "orchard", "plant_nursery"):
        return "farmland"
    if landuse in ("residential", "farmyard", "allotments"):
        return "residential"
    if landuse in ("industrial", "commercial", "retail", "construction", "brownfield", "quarry"):
        return "industrial"
    if landuse == "cemetery":
        return "cemetery"
    if leisure in ("park", "garden", "golf_course"):
        return "park"
    if leisure == "playground":
        return "playground"
    if leisure == "track":
        return "track"
    if leisure == "pitch":
        return "pitch" if tags.get("sport") in (None, "soccer", "multi") and tags.get("surface") in (None, "grass", "artificial_turf") else "hardcourt"
    if tags.get("amenity") == "parking" and tags.get("parking") in (None, "surface"):
        return "parking"
    return None


def road_width(tags, kind, usual):
    """Mapped width in metres, else lanes, else what is usual for this kind of road."""
    try:
        width = float(tags["width"].split()[0].replace(",", "."))
        if 1 <= width <= 25:
            return width
    except (KeyError, ValueError):
        pass
    if kind <= 2 and tags.get("lanes", "").isdigit():
        return max(3.2, int(tags["lanes"]) * 3.2)
    return usual


def court(tags, shape, centre, outline):
    """Frame for the painted lines of a pitch: sport, centre, angle, length and width."""
    sport = tags.get("sport")
    if tags.get("leisure") != "pitch" or sport not in ("soccer", "tennis", "basketball") or not outline.contains(shape):
        return []
    frame = shape.minimum_rotated_rectangle
    if frame.geom_type != "Polygon" or shape.area / frame.area < 0.85:
        return []
    corners = np.array(frame.exterior.coords)
    sides = np.diff(corners[:3], axis=0)
    long = sides[np.argmax(np.hypot(*sides.T))]
    length, width = sorted(np.hypot(*sides.T), reverse=True)
    if sport == "soccer" and length < 30:
        return []
    middle = frame.centroid
    return [[sport, *(round(float(v), 2) for v in (middle.x - centre[0], middle.y - centre[1], math.atan2(long[1], long[0]), length, width))]]


def street_labels(streets, outline, centre):
    """One anchor with a direction every few hundred metres of each named street."""
    named = {}
    for street in streets:
        named.setdefault(street["name"], []).append(street["line"])
    labels = []
    for name, parts in sorted(named.items()):
        for part in lines(shapely.line_merge(shapely.MultiLineString(parts)).intersection(outline)):
            if part.length < 60:
                continue
            count = max(1, round(part.length / 320))
            for n in range(count):
                at = part.length * (n + 0.5) / count
                a, b = part.interpolate(at - 20), part.interpolate(at + 20)
                size = math.dist((a.x, a.y), (b.x, b.y)) or 1
                x, y = (a.x + b.x) / 2 - centre[0], (a.y + b.y) / 2 - centre[1]
                labels.append([name, round(x), round(y), round((b.x - a.x) / size, 2), round((b.y - a.y) / size, 2)])
    return labels


def read_trees(image, surface, terrain, buildings, forest, outline):
    height = np.nan_to_num(surface - terrain)
    built = shapely.STRtree([b["footprint"].buffer(1.5) for b in buildings])
    smooth = ndimage.gaussian_filter(height, 1.1)
    peaks = np.zeros(height.shape, bool)
    wooded = rasterize(forest, height.shape)
    # Crowns in a closed forest merge visually, so wider spacing there reads the same for less geometry.
    for mask, spacing in ((wooded, 11), (~wooded, 7)):
        peaks |= mask & (smooth == ndimage.maximum_filter(smooth, spacing)) & (smooth > 3.5) & (smooth < 48)
    rows, cols = np.nonzero(peaks)
    points = shapely.points(cols + X0 + 0.5, rows + Y0 + 0.5)
    keep = shapely.contains(outline.buffer(-6), points)
    keep[built.query(points, predicate="within")[0]] = False
    rows, cols = rows[keep], cols[keep]
    soft = np.stack([ndimage.uniform_filter(image[..., band].astype(np.float32), 3)[rows, cols] for band in range(3)], axis=1)
    # Masts, cranes and chimneys are tall too, but they are not green.
    green = (2 * soft[:, 1] - soft[:, 0] - soft[:, 2] > 4) | wooded[rows, cols]
    rows, cols, soft = rows[green], cols[green], soft[green]
    # Spruce crowns are darker and bluer than leafy ones in the summer photo.
    light = soft.mean(axis=1)
    spruce = light - 0.6 * (soft[:, 2] - soft[:, 0]) < np.where(wooded[rows, cols], 84, 66)
    print(f"{spruce.mean():.0%} conifers, light {np.percentile(light, [10, 50, 90])}")
    return np.column_stack([cols + X0 + 0.5, rows + Y0 + 0.5, height[rows, cols].clip(4, 48), spruce, light.clip(0, 255)])


def rasterize(geometry, shape):
    """Even-odd scanline fill on the 1 m grid."""
    mask = np.zeros(shape, bool)
    for poly in polygons(geometry):
        x0, y0, x1, y1 = poly.bounds
        r0, r1 = max(0, int(y0 - Y0)), min(shape[0], int(y1 - Y0) + 1)
        c0, c1 = max(0, int(x0 - X0)), min(shape[1], int(x1 - X0) + 1)
        if r1 <= r0 or c1 <= c0:
            continue
        shapely.prepare(poly)
        xs, ys = np.meshgrid(np.arange(c0, c1) + X0 + 0.5, np.arange(r0, r1) + Y0 + 0.5)
        mask[r0:r1, c0:c1] |= shapely.contains_xy(poly, xs, ys)
    return mask


def terrain_height(grid, left, bottom, base, step):
    def ground_at(x, y):
        """Height of the rendered mesh, matching heightAt in city.ts."""
        u, v = (x - left) / step, (y - bottom) / step
        i, j = int(u), int(v)
        s, t = u - i, v - j
        a, b, c, d = (float(grid[r, q]) for r, q in ((j, i), (j, i + 1), (j + 1, i), (j + 1, i + 1)))
        return base + 0.1 * (a + s * (b - a) + t * (c - a) if s + t <= 1 else d + (1 - s) * (c - d) + (1 - t) * (b - d))

    return ground_at


def main(KEY):
    TOWN = TOWNS[KEYS.index(KEY)]
    FIRST = KEY == KEYS[0]
    wide = TOWN.get("regional", False)
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    global X0, Y0, X1, Y1
    place_elements = overpass(f"osm-places-{KEY}.json", QUERY_PLACES.format(ags=TOWN["ags"]))
    town = next(polygon(e) for e in place_elements if e["type"] == "relation" and e["tags"].get("de:amtlicher_gemeindeschluessel") == TOWN["ags"])
    parts = [town.buffer(TOWN.get("margin", 120))]
    for extra in TOWN.get("extra", []):
        parts.append((LineString if extra["shape"] == "road" else Polygon)(extra["points"]).buffer(extra["buffer"]))
    outline = unary_union(parts).buffer(320).buffer(-320).buffer(-120).buffer(120)
    for key in KEYS[: KEYS.index(KEY)]:
        outline = outline.difference(finished(key))
    pieces = sorted(polygons(outline), key=lambda p: -p.area)
    if wide:
        # Keep disconnected parts, e.g. where the earlier X970 corridor cuts the valley.
        pieces = [p for p in pieces if p.area >= 10000]
        outline = unary_union([Polygon(p.exterior).simplify(1.5) for p in pieces])
    else:
        outline = Polygon(pieces[0].exterior).simplify(1.5)
    print(f"outline {outline.area / 1e6:.1f} km²")
    west, south, east, north = outline.buffer(60).bounds
    X0, Y0, X1, Y1 = int(west // 1000) * 1000, int(south // 1000) * 1000, int(east // 1000 + 1) * 1000, int(north // 1000 + 1) * 1000
    corners = [to_wgs(x, y) for x in (west - 300, east + 300) for y in (south - 300, north + 300)]
    bbox = ",".join(f"{v:.4f}" for v in (min(c[1] for c in corners), min(c[0] for c in corners), max(c[1] for c in corners), max(c[0] for c in corners)))
    map_elements = overpass(f"osm-map-{KEY}.json", QUERY_MAP % bbox)
    place_elements += overpass(f"osm-bus-{KEY}.json", QUERY_BUS % bbox)
    # Features in an earlier model’s margin still need a local elevation sample.
    coverage = outline.union(town) if wide else outline
    x0, y0, x1, y1 = coverage.bounds
    left, bottom = math.floor(x0 / STEP) * STEP - STEP, math.floor(y0 / STEP) * STEP - STEP
    columns, rows = math.ceil((x1 - left) / STEP) + 2, math.ceil((y1 - bottom) / STEP) + 2
    # Keep a buffer for roads, roofs and land-use edges crossing the town boundary.
    unit = max(UNIT, math.ceil((max(columns, rows) * STEP / 2 + 200) / 32766 * 100) / 100)
    if wide:
        import tile_data
        house_tiles = tile_data.house_tiles(outline)
        grid = tile_data.grid(left, bottom, columns, rows, STEP, coverage)
    else:
        tiles, house_tiles = fetch_tiles(outline)
        image = photo(tiles)

        terrain = raster("dgm", tiles)
        holes = np.isnan(terrain)
        terrain[holes] = terrain[tuple(ndimage.distance_transform_edt(holes, return_distances=False, return_indices=True)[:, holes])]
        soft = ndimage.gaussian_filter(terrain, 5)
        grid = soft[np.ix_(bottom - Y0 + np.arange(rows) * STEP, left - X0 + np.arange(columns) * STEP)]
    base = float(grid.min())
    centre = (left + (columns - 1) * STEP / 2, bottom + (rows - 1) * STEP / 2, base)
    print("centre", centre)
    if FIRST and max(np.abs(np.subtract(centre, ORIGIN))) > 0.05:
        sys.exit(f"Geretsried has moved. Set ORIGIN to {centre} and rebuild every town.")
    grid = np.round((grid - base) / 0.1).astype(np.uint16)

    ground_at = terrain_height(grid, left, bottom, base, STEP)

    # Terrain cells: whole ones come from the grid, cut ones ship as triangles.
    shapely.prepare(outline)
    whole = np.zeros((rows - 1, columns - 1), np.uint8)
    rim = []
    xs = left + np.arange(columns - 1) * STEP
    for j in range(rows - 1):
        y = bottom + j * STEP
        cells = shapely.box(xs, y, xs + STEP, y + STEP)
        whole[j] = shapely.contains(outline, cells)
        for i in np.flatnonzero(shapely.intersects(outline, cells) & (whole[j] == 0)):
            x = int(xs[i])
            for half in ([(x, y), (x + STEP, y), (x, y + STEP)], [(x + STEP, y), (x + STEP, y + STEP), (x, y + STEP)]):
                for piece in polygons(outline.intersection(Polygon(half))):
                    points = np.array(shapely.geometry.polygon.orient(piece).exterior.coords)[:-1]
                    for k in range(1, len(points) - 1):
                        if Polygon(points[[0, k, k + 1]]).area > 0.05:
                            rim.extend(points[[0, k, k + 1]])
    rim = np.array([(x - centre[0], y - centre[1], ground_at(x, y) - base) for x, y in rim])
    edges = [LineString(p.exterior.coords).segmentize(STEP / 2) for p in polygons(outline)]
    edge = np.array([(x - centre[0], y - centre[1], ground_at(x, y) - base) for part in edges for x, y in part.coords])

    buildings = read_buildings(outline, house_tiles)
    print(len(buildings), "buildings")
    counts, origins, vertices, indices, looks = [], [], [], [], []
    for building in buildings:
        # Stand each building on the simplified terrain, keeping its real height.
        point = building["footprint"].representative_point()
        shift = ground_at(point.x, point.y) - building["low"]
        building["top"] += shift
        shape = building["vertices"] + (0, 0, shift)
        # Corners are relative to the first one and indices to the previous one: small numbers compress.
        corners = np.round((shape - centre) / unit).astype(int)
        assert np.max(np.abs(corners)) < 32767
        origins.append(corners[0])
        roof = regional.roof(building) if wide else roof_color(image, building["footprint"])
        looks.append((*roof, building["facade"]))
        counts.append((len(shape), len(building["triangles"])))
        vertices.append(corners - corners[0])
        indices.extend(np.diff(np.array(building["triangles"]).ravel(), prepend=0))
    vertices = np.concatenate(vertices) if vertices else np.empty((0, 3))

    roads, road_points, streets = [], [], []
    areas = {name: [] for name in AREAS}
    waterways, marks = [], []
    clear_paths, mapped_trees = [], []
    for element in map_elements + [e for e in place_elements if e.get("tags", {}).get("amenity") == "parking" or e.get("tags", {}).get("leisure") == "playground"]:
        tags = element.get("tags", {})
        if wide and element["type"] == "node" and tags.get("natural") == "tree":
            mapped_trees.append(to_utm(element["lon"], element["lat"]))
        if element["type"] == "way" and len(element.get("geometry", [])) > 1:
            line = LineString(ring(element["geometry"]))
            highway = tags.get("highway")
            if "name" in tags and highway in ROAD:
                streets.append({"name": tags["name"], "line": line})
            if tags.get("tunnel") not in (None, "no"):
                continue
            kind = ROAD.get(highway) if tags.get("area") != "yes" else None
            if tags.get("railway") == "rail":
                kind = (5, 2.6)
            if tags.get("waterway"):
                width = {"river": 26, "canal": 14, "stream": 2.6}.get(tags["waterway"], 1.8)
                waterways.append(line.buffer(width / 2))
            if kind:
                kind = kind[0], road_width(tags, *kind)
                single = tags.get("oneway") == "yes" or tags.get("lanes") == "1" or tags.get("junction") == "roundabout"
                bridge = tags.get("bridge") not in (None, "no")
                for part in lines(outline.intersection(line)):
                    part = part.simplify(0.25)
                    if wide:
                        clear_paths.append((part.coords, kind[1]))
                    roads.append((kind[0] + (8 if bridge else 0) + (16 if single else 0), round(kind[1] * 10), len(part.coords)))
                    road_points.extend((x - centre[0], y - centre[1]) for x, y in part.coords)
        name = area_class(tags)
        shape = polygon(element) if name else None
        if shape is not None:
            areas[name].append(shape)
            marks += court(tags, shape, centre, outline)
    areas["water"] += waterways

    forest = unary_union(areas["forest"]).intersection(outline.buffer(20))
    if wide:
        trees = regional.trees(outline, forest, areas["water"], clear_paths, buildings, mapped_trees, int(TOWN["ags"]))
    else:
        trees = read_trees(image, raster("dom", tiles), terrain, buildings, forest, outline)
    print(len(trees), "trees")
    chunk = ((trees[:, 1] - bottom) // CHUNK).astype(int) * 1000 + ((trees[:, 0] - left) // CHUNK).astype(int)
    trees, chunk = trees[np.argsort(chunk, kind="stable")], np.sort(chunk)
    ids, sizes = np.unique(chunk, return_counts=True)
    tree_chunks = np.column_stack([ids % 1000, ids // 1000, sizes])
    tree_bytes = np.column_stack([(trees[:, 0] - left) % CHUNK, (trees[:, 1] - bottom) % CHUNK, np.round(trees[:, 2]) + 64 * trees[:, 3], trees[:, 4]])

    area_rings, area_points = [], []
    for index, name in enumerate(AREAS):
        shape = unary_union(areas[name]).intersection(outline.buffer(30)).simplify(0.2 if name in ("pitch", "hardcourt", "track") else 1 if name in ("water", "playground", "parking") else 2)
        for poly in polygons(shape):
            if poly.area < 25:
                continue
            for number, coords in enumerate([poly.exterior, *poly.interiors]):
                area_rings.append((index, int(number > 0), len(coords.coords) - 1))
                area_points.extend((x - centre[0], y - centre[1]) for x, y in list(coords.coords)[:-1])

    places = read_places(place_elements, town, streets, buildings, ground_at, KEY)
    print(len(places), "places")
    districts = []
    if TOWN.get("nature"):
        point = town.representative_point()
        districts.append({"name": TOWN["name"], "size": "village", "x": round(point.x - ORIGIN[0]),
                          "y": round(point.y - ORIGIN[1]), "ground": round(ground_at(point.x, point.y) - ORIGIN[2])})
    for element in map_elements:
        tags = element.get("tags", {})
        if element["type"] == "node" and tags.get("name") and tags.get("place") in ("town", "suburb", "village", "hamlet"):
            x, y = to_utm(element["lon"], element["lat"])
            if town.contains(Point(x, y)):
                districts.append({"name": tags["name"], "size": tags["place"], "x": round(x - ORIGIN[0]), "y": round(y - ORIGIN[1]), "ground": round(ground_at(x, y) - ORIGIN[2])})
    for name in ("Isar", "Loisach", "Loisach-Isar-Kanal"):
        parts = [p for e in map_elements if e.get("tags", {}).get("name") == name and "waterway" in e["tags"] for p in lines(outline.intersection(LineString(ring(e["geometry"]))))]
        if not parts:
            continue
        point = max(parts, key=lambda p: p.length).interpolate(0.5, normalized=True)
        districts.append({"name": name, "size": "water", "x": round(point.x - ORIGIN[0]), "y": round(point.y - ORIGIN[1]), "ground": round(ground_at(point.x, point.y) - ORIGIN[2])})

    def fixed(values):
        steps = np.round(np.asarray(values) / unit)
        assert np.abs(steps).max(initial=0) < 32767, "too wide for 16-bit coordinates"
        return steps.astype("<i2")

    sections = {
        "heights": np.diff(grid.astype(int), axis=1, prepend=0).astype("<i2"),
        "cells": np.packbits(whole.ravel(), bitorder="little"),
        "rim": fixed(rim),
        "edge": fixed(edge),
        "buildingCounts": np.array(counts, "<u2"),
        "buildingOrigins": np.array(origins, "<i2"),
        "buildingVertices": vertices.astype("<i2"),
        "buildingIndices": np.array(indices, "<i2"),
        "buildingLooks": np.array(looks, "u1"),
        "roads": np.array(roads, "<u2"),
        "roadPoints": fixed(road_points),
        "treeChunks": tree_chunks.astype("<u2"),
        "trees": tree_bytes.astype("u1"),
        "areaRings": np.array(area_rings, "<u2"),
        "areaPoints": fixed(area_points),
    }
    header = {"unit": unit, "step": STEP, "chunk": CHUNK, "columns": columns, "rows": rows, "areas": AREAS, "marks": marks, "streets": street_labels(streets, outline, centre), "sections": {}}
    if TOWN.get("nature"):
        # The neighbouring towns already render much of these forests.
        header["boundary"] = [[[round(x - ORIGIN[0]), round(y - ORIGIN[1])]
                               for x, y in part.simplify(40).exterior.coords]
                              for part in sorted(polygons(town), key=lambda p: -p.area)]
    if len(edges) > 1:
        header["edgeEnds"] = np.cumsum([len(part.coords) for part in edges]).tolist()
    body = b""
    for name, values in sections.items():
        # Column order compresses about a fifth better than interleaved coordinates.
        raw = np.ascontiguousarray(values.T).tobytes() if values.ndim == 2 and name != "heights" else values.tobytes()
        header["sections"][name] = [len(body), values.size, values.dtype.str[1:]]
        body += raw + b"\0" * (-len(raw) % 4)
        print(f"{name:18}{values.size:9}  {len(gzip.compress(raw)) / 1024:7.0f} KiB")
    if not FIRST:
        header["offset"] = [round(float(v), 2) for v in np.subtract(centre, ORIGIN)]
    head = json.dumps(header, ensure_ascii=False).encode()
    head += b" " * (-len(head) % 4)
    packed = gzip.compress(struct.pack("<I", len(head)) + head + body, 9, mtime=0)
    (OUT / f"{KEY}.bin").write_bytes(packed)
    if FIRST:
        from startup import split
        split(OUT / f"{KEY}.bin")
    path = OUT / f"{KEY}.json"
    atlas = json.loads(path.read_text()) if path.exists() else {}
    atlas["districts"] = districts
    atlas["benches"] = benches(place_elements)
    path.write_text(atlas_json(KEY, atlas, places, places_date(CACHE / f"osm-places-{KEY}.json")))
    areas_file = DATA / "areas.json"
    areas = json.loads(areas_file.read_text()) if areas_file.exists() else {}
    areas[KEY] = [round(v) for v in np.subtract(coverage.bounds, (ORIGIN[0], ORIGIN[1]) * 2)]
    areas_file.write_text(json.dumps({key: areas[key] for key in KEYS if key in areas}, indent=2) + "\n")
    write_overview()
    print(f"{KEY}.bin {len(packed) / 1024:.0f} KiB")


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in KEYS:
        sys.exit(f"Usage: uv run tools/town.py [{' | '.join(KEYS)}]")
    main(sys.argv[1])
