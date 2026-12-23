# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium", "shapely"]
# ///
"""Prepare town.py's three OSM inputs from one Geofabrik Oberbayern snapshot.

curl -fL https://download.geofabrik.de/europe/germany/bayern/oberbayern-latest.osm.pbf -o .cache/oberbayern.osm.pbf
uv run tools/regional_osm.py
This is a local alternative to per-town Overpass downloads for the regional build.
"""
import json
from pathlib import Path

import osmium as osm
from shapely.geometry import LineString, Point
from shapely.ops import polygonize, unary_union
from shapely.prepared import prep

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
PBF = CACHE / "oberbayern.osm.pbf"
PLACE_KEYS = {"amenity", "leisure", "shop", "tourism", "healthcare", "sport", "railway", "historic"}
LEISURE = {"pitch", "park", "golf_course", "garden", "track", "swimming_pool"}


def member_geometry(source, ids):
    ways = {}
    reader = osm.FileProcessor(source, osm.osm.NODE | osm.osm.WAY).with_locations()
    reader.with_filter(osm.filter.EntityFilter(osm.osm.WAY)).with_filter(osm.filter.IdFilter(list(ids)))
    for way in reader:
        ways[way.id] = [(n.lon, n.lat) for n in way.nodes]
    return ways


def points(coords):
    return [{"lon": x, "lat": y} for x, y in coords]


def relation(element):
    return {"id": element.id, "type": "relation", "tags": dict(element.tags),
            "members": [{"ref": m.ref, "type": "way", "role": m.role} for m in element.members if m.type == "w"]}


def set_geometry(element, ways):
    for member in element["members"]:
        member["geometry"] = points(ways[member["ref"]])


def boundaries(towns):
    names = {town["ags"]: town["key"] for town in towns}
    result = {}
    field = "de:amtlicher_gemeindeschluessel"
    for r in osm.FileProcessor(PBF, osm.osm.RELATION).with_filter(osm.filter.KeyFilter(field)):
        key = names.get(r.tags.get(field))
        if key and r.tags.get("admin_level") == "8":
            result[key] = relation(r)
    ways = member_geometry(PBF, {m["ref"] for entry in result.values() for m in entry["members"]})
    for key in names.values():
        entry = result[key]
        set_geometry(entry, ways)
        def polygons(inner):
            lines = [LineString(ways[m["ref"]]) for m in entry["members"] if (m["role"] == "inner") == inner]
            return unary_union(list(polygonize(unary_union(lines))))
        region = polygons(False).difference(polygons(True))
        if region.is_empty or not region.is_valid:
            raise ValueError(f"Bad boundary for {key}")
        yield key, entry, region


def is_place(tags):
    return not PLACE_KEYS.isdisjoint(tags) or tags.get("office") == "government"


def is_map(tags):
    return "landuse" in tags or "natural" in tags or tags.get("leisure") in LEISURE


def layers(bounds):
    west, south, east, north = bounds
    nodes, ways, relations = [], {}, []
    # Retain all local ways, even untagged ones. A lake or forest may consist of several.
    reader = osm.FileProcessor(PBF).with_locations()
    reader.with_filter(osm.filter.EmptyTagFilter().enable_for(osm.osm.NODE))
    for obj in reader:
        if obj.is_node():
            if west <= obj.lon <= east and south <= obj.lat <= north:
                nodes.append({"type": "node", "id": obj.id, "tags": dict(obj.tags), "lat": obj.lat, "lon": obj.lon})
        elif obj.is_way():
            if not any(west <= n.lon <= east and south <= n.lat <= north for n in obj.nodes):
                continue
            ways[obj.id] = (dict(obj.tags), [(n.lon, n.lat) for n in obj.nodes])
        elif obj.is_relation() and obj.tags.get("type") == "multipolygon":
            tags = dict(obj.tags)
            if (is_map(tags) or is_place(tags)) and any(m.type == "w" and m.ref in ways for m in obj.members):
                relations.append(relation(obj))
    print(len(nodes), "nodes", len(ways), "ways", len(relations), "multipolygons", flush=True)
    missing = {m["ref"] for r in relations for m in r["members"]} - ways.keys()
    geometry = {key: coords for key, (_, coords) in ways.items()}
    if missing:
        geometry.update(member_geometry(PBF, missing))
    for n in nodes:
        tags = n["tags"]
        stop = tags.get("highway") == "bus_stop" or (tags.get("public_transport") == "platform" and tags.get("bus") == "yes")
        label = "place" in tags or tags.get("natural") == "tree"
        if stop or label or is_place(tags):
            yield n, Point(n["lon"], n["lat"]), label, stop
    for key, (tags, coords) in ways.items():
        draw = is_map(tags) or "highway" in tags or "waterway" in tags or "bridge" in tags or "rail" in tags.get("railway", "")
        if len(coords) >= 2 and (is_place(tags) or draw):
            yield {"id": key, "type": "way", "tags": tags, "geometry": points(coords)}, LineString(coords), draw, False
    for r in relations:
        set_geometry(r, geometry)
        shape = unary_union([LineString(geometry[m["ref"]]) for m in r["members"]])
        yield r, shape, is_map(r["tags"]), False


def main():
    stamp = osm.FileProcessor(PBF).header.get("osmosis_replication_timestamp")
    if not stamp:
        raise ValueError("Missing OSM snapshot date")
    towns = [t for t in json.loads((ROOT / "src/data/towns.json").read_text()) if t.get("regional")]
    regions = {}
    for key, boundary, shape in boundaries(towns):
        # Allow room for the buffered terrain rim and adjacent roads.
        bounds = shape.buffer(0.012).envelope
        regions[key] = (prep(shape), prep(bounds), {"places": [boundary], "map": [], "bus": []})
    bounds = unary_union([entry[1].context for entry in regions.values()]).bounds
    for element, geom, draw, stop in layers(bounds):
        if element["type"] != "node":
            element["bounds"] = dict(zip(("minlon", "minlat", "maxlon", "maxlat"), geom.bounds))
        for region, rectangle, data in regions.values():
            if not rectangle.intersects(geom):
                continue
            if draw:
                data["map"].append(element)
            if stop:
                data["bus"].append(element)
            if is_place(element["tags"]) and region.intersects(geom):
                data["places"].append(element)
    for key, (_, _, data) in regions.items():
        print(key, {layer: len(rows) for layer, rows in data.items()}, flush=True)
        for layer, rows in data.items():
            path = CACHE / f"osm-{layer}-{key}.json"
            response = {"osm3s": {"timestamp_osm_base": stamp, "copyright": "© OpenStreetMap contributors, ODbL 1.0"}, "elements": rows}
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(response, ensure_ascii=False, separators=(",", ":")))
            tmp.replace(path)


if __name__ == "__main__":
    main()
