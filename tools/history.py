# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pyproj", "shapely"]
# ///
"""Rebuilds the past of the map: when each building appeared and what stood there before.

    uv run tools/history.py

Sources
  Statistisches Bundesamt, Zensus 2022, buildings by age in 100 m squares (dl-de/by-2-0).
  Two plans on https://www.geretsried.de/stadtgeschichte, read by hand and matched to today's roads:
  Buchberg camp (survey of 1940, amended from aerial photos of 1944 and 1945) and the southern
  factory with the Stein camp (about 1950). No plan of the northern factory's halls turned up.

The census gives counts per square, not per house, so years are right for a block and guessed for a
house. Squares that hide their ages for privacy borrow the mix of their neighbours.
Run town.py first: this reads city.bin and its cached OpenStreetMap download.
Writes src/data/history.bin (gzip, see history.ts for the reader).
"""

import csv
import gzip
import io
import json
import struct
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pyproj
import shapely
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
DATA = ROOT / "src/data"
CENSUS = "https://www.destatis.de/static/DE/zensus/gitterdaten/Gebaeude_nach_Baujahresklassen_in_Gitterzellen.zip"
SPANS = [(1800, 1859), (1860, 1918), (1919, 1939), (1949, 1957), (1958, 1968), (1969, 1978), (1979, 1983), (1984, 1994), (1995, 2001), (2002, 2009), (2010, 2022)]
CELL = 12  # metres per pixel of the map that says when land was first built on
# Buildings with a documented year: chapel, inn and farm beside it, town hall, factory office (now St. Ursula), indoor pool.
KNOWN = {2836: 1722, 2647: 1700, 2648: 1700, 5390: 1939, 4537: 1939, 8121: 2021}

# x, y, length, width, angle, year it was gone.
BUCHBERG = [
    (-330, -22, 20, 12, 1.49, 1950), (-322, 40, 65, 12, -1.68, 1950), (-298, -9, 63, 11, 1.47, 1950), (-276, -66, 31, 11, -0.12, 1950),
    (-461, 548, 14, 6, -1.31, 1943), (-313, 124, 66, 12, -1.68, 1950), (-426, 443, 14, 6, 1.87, 1943), (-385, 357, 30, 13, 0.3, 1950),
    (-388, 404, 50, 16, -2.88, 1943), (-474, 627, 50, 13, 1.81, 1943), (-267, -12, 63, 11, -1.67, 1950), (-413, 497, 50, 15, 0.25, 1943),
    (-438, 588, 50, 15, 0.26, 1943), (-288, 77, 65, 12, 1.46, 1950), (-437, 548, 18, 15, 1.78, 1943), (-239, -38, 64, 11, 1.47, 1950),
    (-306, 185, 21, 10, -1.66, 1950), (-458, 706, 35, 17, 1.5, 1950), (-384, 455, 49, 15, 1.84, 1943), (-258, 74, 65, 11, 1.46, 1950),
    (-408, 546, 51, 15, -1.31, 1943), (-433, 637, 50, 17, -1.39, 1943), (-278, 164, 67, 12, 1.46, 1950), (-226, 68, 14, 9, 3.1, 1950),
    (-269, 269, 67, 18, 1.43, 1950), (-359, 523, 50, 16, 1.82, 1943), (-203, 10, 11, 9, -0.08, 1950), (-244, 183, 68, 12, 1.44, 1950),
    (-225, 90, 21, 11, 1.46, 1950), (-446, 842, 61, 15, 1.5, 1950), (-361, 595, 58, 47, -1.32, 1943), (-390, 647, 16, 12, -0.03, 1943),
    (-379, 676, 49, 13, -0.03, 1943), (-169, -46, 52, 27, 1.46, 1950), (-444, 880, 14, 13, 3.14, 1950), (-182, 66, 53, 26, 1.44, 1950),
    (-344, 545, 15, 6, 1.83, 1943), (-207, 162, 54, 26, 1.46, 1950), (-388, 736, 20, 12, -1.63, 1950), (-161, 5, 22, 12, 3.06, 1950),
    (-262, 335, 15, 14, 1.45, 1950), (-358, 644, 15, 14, -2.85, 1950), (-125, -78, 25, 9, 3.05, 1950), (-446, 1034, 64, 7, 1.51, 1950),
    (-128, -37, 14, 8, 1.87, 1950), (-321, 594, 22, 5, 1.87, 1950), (-355, 820, 70, 12, -0.07, 1950), (-355, 787, 17, 11, 1.49, 1950),
    (-135, 88, 19, 11, 1.08, 1950), (-81, -73, 26, 9, 1.46, 1950), (-82, -45, 30, 11, 3.05, 1950), (-326, 732, 9, 7, 1.52, 1950),
    (-324, 748, 22, 10, 1.47, 1950), (-163, 225, 27, 9, 1.89, 1950), (-99, 48, 24, 14, -0.51, 1950), (-154, 199, 24, 9, 1.91, 1950),
    (-325, 770, 15, 12, -1.58, 1950), (-117, 118, 20, 10, 1.08, 1950), (-109, 154, 30, 16, 2.62, 1950), (-89, 82, 22, 14, 2.62, 1950),
    (-35, -39, 19, 18, -2.44, 1950), (19, -179, 60, 13, -0.88, 1950), (22, -144, 24, 8, 0.69, 1950), (-25, 20, 19, 11, 2.26, 1950),
    (25, -106, 14, 8, 0.71, 1950), (8, 118, 57, 23, 0.82, 1950), (45, 42, 70, 19, -2.42, 1950), (76, 8, 70, 19, -2.43, 1950),
    (108, -25, 69, 18, 0.72, 1950), (133, -154, 38, 11, -0.87, 1950), (137, -121, 18, 11, -0.86, 1950), (168, -65, 70, 18, -2.44, 1950),
    (193, -94, 69, 17, -2.43, 1950), (139, 88, 12, 10, 2.29, 1950), (195, 45, 19, 10, -0.84, 1950), (188, 90, 26, 11, 2.46, 1950),
    (-208, -40, 63, 15, 1.49, 1950), (-307, 273, 68, 19, 1.42, 1950), (137, -51, 59, 12, 0.76, 1950), (219, -120, 66, 13, 0.73, 1950),
    (-417, 721, 47, 13, 1.45, 1950), (-451, 766, 56, 18, 1.52, 1950), (-409, 783, 51, 13, 1.52, 1950), (-355, 737, 70, 15, 1.51, 1950),
    (-445, 935, 51, 16, 1.52, 1950), (-405, 847, 47, 21, 1.59, 1950), (21, -60, 140, 32, 2.27, 1950), (-6, -90, 66, 29, 0.76, 1950),
]
# Positions on the plan of the southern factory, in pixels of the published image.
BUNKERS = [
    (210, 282), (238, 294), (210, 307), (227, 319), (262, 319), (207, 333), (228, 344), (250, 341), (276, 339), (461, 292), (496, 282), (513, 282),
    (485, 312), (480, 325), (495, 335), (512, 327), (446, 320), (447, 336), (432, 342), (472, 343), (451, 355), (415, 353), (497, 350), (399, 370),
    (440, 371), (460, 370), (479, 364), (493, 384), (429, 392), (454, 394), (470, 393), (401, 403), (382, 390), (475, 411), (417, 419), (435, 425),
    (460, 424), (490, 425), (512, 403), (523, 415), (532, 429), (548, 436), (720, 408), (720, 430), (750, 417), (744, 437), (769, 425), (764, 443),
    (730, 449), (709, 451), (680, 444), (681, 464), (700, 476), (720, 472), (747, 464), (766, 475), (786, 458), (793, 440), (783, 412), (742, 491),
]
HALLS = [
    (310, 288), (315, 298), (275, 310), (326, 248), (313, 229), (330, 221), (340, 245), (362, 248), (367, 262), (305, 198), (470, 251), (507, 247),
    (530, 253), (537, 257), (560, 266), (543, 337), (532, 340), (536, 355), (545, 357), (514, 365), (529, 367), (561, 355), (562, 373), (521, 383),
    (537, 394), (549, 381), (557, 391), (557, 406), (575, 405), (582, 370), (583, 388), (583, 353), (760, 322), (782, 326), (790, 371), (781, 361),
    (730, 346), (740, 343), (774, 509), (790, 516), (805, 518), (782, 524), (792, 530), (816, 532), (818, 545),
]
STEIN = [
    (233, 468), (244, 482), (243, 507), (256, 503), (260, 516), (262, 528), (195, 521), (225, 525), (203, 535), (217, 546), (232, 553), (249, 541),
    (203, 558), (265, 556), (260, 567), (268, 570), (212, 576), (233, 583), (238, 602), (266, 592), (202, 498), (185, 500), (175, 510), (187, 490), (213, 486),
]
# The same places on the plan and on today's map: road junctions, the Isar bridge, the turn to Stein.
MATCH = [((232, 170), (985, -1195)), ((410, 287), (1800, -1686)), ((719, 257), (3170, -1505)), ((635, 432), (2860, -2315)), ((809, 280), (3606, -1607)), ((150, 498), (645, -2700))]
# Fields around the old hamlet, from the forest map of the 19th century in the town magazine of 2020.
FIELDS = Polygon([(300, -700), (620, -760), (1050, -1080), (1150, -1330), (900, -1560), (560, -1950), (300, -2050)])


def read_city():
    raw = gzip.decompress((DATA / "towns/geretsried.bin").read_bytes())
    size = struct.unpack("<I", raw[:4])[0]
    head = json.loads(raw[4 : 4 + size])

    def section(name):
        offset, count, kind = head["sections"][name]
        return np.frombuffer(raw, "<" + kind, count, 4 + size + offset).astype(int)

    return head, section


def census_cells(wanted):
    target = CACHE / "census-age.zip"
    if not target.exists():
        urllib.request.urlretrieve(CENSUS, target)
    found = {}
    with zipfile.ZipFile(target) as archive, archive.open("Zensus2022_Baujahresklassen_100m-Gitter.csv") as file:
        rows = csv.reader(io.TextIOWrapper(file, "latin1"), delimiter=";")
        next(rows)
        for row in rows:
            key = (int(row[1]) // 100, int(row[2]) // 100)
            if key in wanted:
                found[key] = np.array([int(v) if v.isdigit() else 0 for v in row[4:]], float)
    return found


def building_years(places, use, centre):
    to_grid = pyproj.Transformer.from_crs(25832, 3035, always_xy=True).transform
    east, north = to_grid(places[:, 0] + centre[0], places[:, 1] + centre[1])
    keys = np.column_stack([east // 100, north // 100]).astype(int)
    cells = census_cells(set(map(tuple, keys)))
    known = np.array([key for key, mix in cells.items() if mix.sum() > 0])
    tree = cKDTree(known)
    years = np.zeros(len(places), int)
    homes = use == 0
    guessed = 0
    for key in {tuple(k) for k in keys}:
        here = np.flatnonzero((keys == key).all(axis=1) & homes)
        if not len(here):
            continue
        mix = cells.get(key, np.zeros(len(SPANS)))
        if not mix.sum():
            guessed += len(here)
            mix = sum(cells[tuple(known[n])] for n in tree.query(key, 4)[1])
        # Neighbours were mostly built together, so ages run across the square in order.
        share = np.cumsum(mix) / mix.sum()
        for rank, building in enumerate(here[np.argsort(places[here] @ [0.8, 0.6])]):
            part = (rank + 0.5) / len(here)
            span = int(np.searchsorted(share, part))
            low, high = SPANS[span]
            before = share[span - 1] if span else 0
            years[building] = round(low + (high - low) * (part - before) / (share[span] - before))
    print(f"{homes.sum()} homes, {guessed} in squares without ages")
    nearest = cKDTree(places[homes]).query(places[~homes])[1]
    years[~homes] = years[homes][nearest]
    for building, year in KNOWN.items():
        years[building] = year
    return years


def main():
    head, section = read_city()
    unit = head["unit"]
    width, depth = (head["columns"] - 1) * head["step"], (head["rows"] - 1) * head["step"]
    origins = section("buildingOrigins").reshape(3, -1)[:2].T * unit
    use = section("buildingLooks").reshape(4, -1)[3]
    listed = json.loads((DATA / "towns/geretsried.json").read_text())["places"]
    to_utm = pyproj.Transformer.from_crs(4326, 25832, always_xy=True).transform
    centre = np.median([np.subtract(to_utm(p["lon"], p["lat"]), (p["x"], p["y"])) for p in listed], axis=0)
    years = building_years(origins, use, centre)

    # Forest covered everything east of the main road until 1938, except the fields of the hamlet.
    elements = json.loads((CACHE / "osm-map-geretsried.json").read_text())["elements"]
    roads = [(e["tags"], LineString([np.subtract(to_utm(q["lon"], q["lat"]), centre) for q in e["geometry"]])) for e in elements if "highway" in e.get("tags", {}) and len(e.get("geometry", [])) > 1]
    main_road = [np.array(line.coords) for tags, line in roads if tags.get("ref") == "B 11"]
    points = np.vstack(main_road)
    levels = np.arange(-3600, 3200, 50)
    west = np.array([np.median(points[np.abs(points[:, 1] - y) < 60, 0]) if (np.abs(points[:, 1] - y) < 60).any() else np.nan for y in levels])
    west = np.interp(levels, levels[~np.isnan(west)], west[~np.isnan(west)])

    columns, rows = int(width // CELL), int(depth // CELL)
    x, y = np.meshgrid((np.arange(columns) + 0.5) * CELL - width / 2, (np.arange(rows) + 0.5) * CELL - depth / 2)
    forest = (x > np.interp(y, levels, west) + 25) & (y > -3500) & ~shapely.contains_xy(FIELDS, x, y)
    pixel = lambda at: (int(np.clip((at[1] + depth / 2) // CELL, 0, rows - 1)), int(np.clip((at[0] + width / 2) // CELL, 0, columns - 1)))
    first = np.full((rows, columns), 3000)
    for place, year in zip(origins, years):
        spot = pixel(place)
        first[spot] = min(first[spot], max(year, 1938))
    # Gardens and side streets came with the nearest house. The straight main streets are the factories' concrete roads.
    distance, (row, column) = ndimage.distance_transform_edt(first == 3000, return_indices=True)
    built = np.where(distance * CELL < 60, first[row, column], 0)
    old_roads = np.zeros_like(forest)
    for tags, line in roads:
        kind = tags["highway"]
        for step in np.arange(0, line.length, CELL / 2):
            spot = pixel(line.interpolate(step).coords[0])
            if tags.get("ref") == "B 11" or "Tattenkofener" in tags.get("name", ""):
                old_roads[spot] = True
            elif kind in ("primary", "secondary", "tertiary"):
                built[spot] = 1939 if not built[spot] else min(built[spot], 1939)
    built[~forest | old_roads] = 0
    built[(built > 0) & (built < 1938)] = 1938
    # Outside the forest, today's gardens, pitches and car parks used to be meadow.
    modern = np.zeros_like(forest)
    for element in elements:
        tags = element.get("tags", {})
        if tags.get("leisure") in ("pitch", "track", "swimming_pool") or tags.get("landuse") in ("cemetery", "allotments", "recreation_ground") or tags.get("amenity") == "parking":
            if len(element.get("geometry", [])) > 3:
                shape = Polygon([np.subtract(to_utm(q["lon"], q["lat"]), centre) for q in element["geometry"]]).buffer(CELL)
                modern |= shapely.contains_xy(shape, x, y)
    meadow = np.where(distance * CELL < 45, np.maximum(first[row, column], 1938), np.where(modern, 1962, 0))
    meadow[forest | old_roads] = 0
    for tags, line in roads:
        if tags["highway"] in ("service", "footway", "residential", "living_street", "cycleway", "pedestrian"):
            for step in np.arange(0, line.length, CELL / 2):
                spot = pixel(line.interpolate(step).coords[0])
                if not forest[spot] and not old_roads[spot] and not meadow[spot]:
                    meadow[spot] = 1960

    system = np.array([[u, v, 1] for (u, v), _ in MATCH], float)
    matrix = np.linalg.lstsq(system, np.array([m for _, m in MATCH], float), rcond=None)[0]
    print("plan error, metres:", np.linalg.norm(system @ matrix - [m for _, m in MATCH], axis=1).round())
    on_map = lambda at: np.array([*at, 1.0]) @ matrix
    # Camps and halls stood in clearings. Bunkers hid right under the trees.
    for spots, clearing in ((STEIN, 38), (HALLS, 34), (BUNKERS, 24)):
        for at in spots:
            near = np.hypot(x - on_map(at)[0], y - on_map(at)[1]) < clearing
            built[near & forest & ~old_roads] = 1939
    trees_until = np.where(built == 1939, 0, built)
    land = np.stack([np.where(v > 0, np.clip(v - 1900, 0, 255), 0) for v in (built, meadow)], axis=-1).astype("u1")

    random = np.random.default_rng(1938)
    spots = np.argwhere(trees_until > 0)
    spots = spots[random.random(len(spots)) < 0.95]
    jitter = random.random((len(spots), 2))
    trees = np.column_stack([
        (spots[:, 1] + jitter[:, 0]) * CELL - width / 2,
        (spots[:, 0] + jitter[:, 1]) * CELL - depth / 2,
        random.integers(13, 27, len(spots)),
        trees_until[spots[:, 0], spots[:, 1]],
    ])

    # x, y, length, width, angle, kind (0 barrack, 1 bunker under earth, 2 hall), first and last year.
    past = [(cx, cy, length, wide, angle, 0, 1939, gone) for cx, cy, length, wide, angle, gone in BUCHBERG]
    past += [(*on_map(at), 34, 10, -0.45 + (n % 3) * 0.5, 0, 1939, 1962 + n % 14) for n, at in enumerate(STEIN)]
    past += [(*on_map(at), 34, 24, -0.6 + (n % 5) * 0.3, 1, 1940, 1947 + n % 2) for n, at in enumerate(BUNKERS)]
    past += [(*on_map(at), 38, 16, -0.6 + (n % 2) * 1.57, 2, 1940, 1947 if n % 2 else 1953) for n, at in enumerate(HALLS)]
    print(len(past), "vanished buildings,", len(trees), "trees")

    sections = {
        "years": years.astype("<u2"),
        "land": land.ravel(),  # pairs: when forest was cleared, when meadow was built on
        "trees": np.column_stack([np.round(trees[:, :2] * 2), trees[:, 2:]]).astype("<i2"),
        "past": np.column_stack([np.round(np.array(past)[:, 0:2] * 2), np.array(past)[:, 2:4], np.round(np.array(past)[:, 4] * 1000), np.array(past)[:, 5:]]).astype("<i2"),
    }
    header = {"columns": columns, "rows": rows, "sections": {}}
    body = b""
    for name, values in sections.items():
        raw = np.ascontiguousarray(values.T).tobytes() if values.ndim == 2 else values.tobytes()
        header["sections"][name] = [len(body), values.size, values.dtype.str[1:]]
        body += raw + b"\0" * (-len(raw) % 4)
    packed_head = json.dumps(header).encode()
    packed_head += b" " * (-len(packed_head) % 4)
    packed = gzip.compress(struct.pack("<I", len(packed_head)) + packed_head + body, 9, mtime=0)
    (DATA / "history.bin").write_bytes(packed)
    for year in (1722, 1939, 1950, 1970, 1990, 2010, 2026):
        print(year, (years <= year).sum(), "of today's buildings")
    print(f"history.bin {len(packed) / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
