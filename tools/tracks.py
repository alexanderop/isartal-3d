"""Rebuild tools/tracks.json after refreshing the towns' OSM map snapshots.

Run with uv run tools/tracks.py. MVV Gesamt publishes times but no route
shapes. Keep the two railway centre lines beside the importer so that the
monthly timetable build doesn't need to download the whole map again.
Coordinates from © OpenStreetMap contributors, ODbL 1.0.
"""
# /// script
# requires-python = ">=3.11"
# dependencies = ["shapely"]
# ///
import json
from pathlib import Path

from shapely.ops import linemerge

ROOT = Path(__file__).resolve().parent.parent


def track(town, ref):
    source = json.loads((ROOT / ".cache" / f"osm-map-{town}.json").read_text())
    ways = []
    for element in source["elements"]:
        tags = element.get("tags", {})
        if tags.get("railway") == "rail" and tags.get("ref") == ref and "service" not in tags:
            ways.append([(p["lon"], p["lat"]) for p in element["geometry"]])
    # Fail on a new branch or a gap instead of routing across it.
    return list(linemerge(ways).coords)


if __name__ == "__main__":
    tracks = {"S7": track("wolfratshausen", "5507"), "RB 56": track("bad-toelz", "5505")}
    (ROOT / "tools/tracks.json").write_text(json.dumps(tracks) + "\n")
