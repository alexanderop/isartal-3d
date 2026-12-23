# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "shapely", "pyproj", "tifffile", "imagecodecs", "mapbox-earcut", "lxml"]
# ///
"""uv run tools/places.py — refresh every atlas from OpenStreetMap without rebuilding the models."""
import json
from tempfile import TemporaryDirectory
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, MultiPoint

import town
from place_ids import check_removals

# Include named roads for the nearest street, but no terrain, trees or other layers.
QUERY = town.QUERY_PLACES + """
(node(area.a)["highway"="bus_stop"];node(area.a)["public_transport"="platform"]["bus"="yes"];);out;"""
STREETS = """[out:json][timeout:120];
area["de:amtlicher_gemeindeschluessel"="{ags}"]["admin_level"="8"]->.a;
way(area.a)["highway"]["name"];out geom;"""


def model(key):
    """Recover approximate footprints and exact terrain heights from the shipped model."""
    head, section = town.read_model(key)
    centre = np.add(town.ORIGIN, head.get("offset", [0, 0, 0]))
    origins = section("buildingOrigins").reshape(3, -1).T
    vertices = section("buildingVertices").reshape(3, -1).T
    buildings = []
    start = 0
    for origin, count in zip(origins, section("buildingCounts").reshape(2, -1)[0], strict=True):
        end = start + int(count)
        corners = centre + (vertices[start:end].astype(float) + origin) * head["unit"]
        buildings.append({"footprint": MultiPoint(corners[:, :2]).convex_hull, "top": corners[:, 2].max()})
        start = end
    step = head["step"]
    grid = section("heights").reshape(head["rows"], head["columns"]).cumsum(axis=1)
    left = centre[0] - (head["columns"] - 1) * step / 2
    bottom = centre[1] - (head["rows"] - 1) * step / 2
    return buildings, town.terrain_height(grid, left, bottom, centre[2], step)


def refresh(key, atlas, elements, roads, updated):
    boundary = next(town.polygon(e) for e in elements if e["type"] == "relation" and e["tags"].get("admin_level") == "8")
    streets = [{"name": e["tags"]["name"], "line": LineString(town.ring(e["geometry"]))} for e in roads
               if e["type"] == "way" and e["tags"].get("highway") in town.ROAD and "name" in e["tags"]]
    buildings, ground_at = model(key)
    found = town.read_places(elements, boundary, streets, buildings, ground_at, key)
    # Keep the more precise LoD2 association for unchanged locations.
    previous = {p["osm"]: p for p in atlas["places"]}
    for p in found:
        old = previous.get(p["osm"])
        if old and all(p[field] == old[field] for field in ("x", "y", "kind")):
            if "building" not in old:
                p.pop("building", None)
            for field in ("top", "building"):
                if field in old:
                    p[field] = old[field]
    result = town.atlas_json(key, {**atlas, "benches": town.benches(elements)}, found, updated)
    check_removals(key, atlas["places"], json.loads(result)["places"])
    print(f"{key}: {len(atlas['places'])} → {len(found)} places as of {updated}")
    return result


def main():
    pending = {}
    # Never reuse stale Overpass responses from a previous build.
    with TemporaryDirectory() as temp:
        for entry in town.TOWNS:
            key = entry["key"]
            response = Path(temp) / f"{key}.json"
            elements = town.overpass(response, QUERY.format(ags=entry["ags"]))
            roads = town.overpass(Path(temp) / f"{key}-streets.json", STREETS.format(ags=entry["ags"]))
            path = town.OUT / f"{key}.json"
            pending[path] = refresh(key, json.loads(path.read_text()), elements, roads, town.places_date(response))
    # A failed download or guard leaves all atlases untouched.
    for path, data in pending.items():
        path.write_text(data)


if __name__ == "__main__":
    main()
