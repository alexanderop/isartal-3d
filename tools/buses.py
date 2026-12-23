# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pyproj", "shapely"]
# ///
"""Rebuilds the bus timetable of the map.

    uv run tools/buses.py

Source: MVV timetable with route shapes (GTFS, CC BY), https://www.mvv-muenchen.de/service-hilfe/mvv-content-fuer-entwickler
A feed covers about three months. After that the map repeats the last matching weekday, so rerun this
script a few times a year. Delete .cache/mvv.zip first to get the new feed.
Reads the .bin file of every town, so build those first. Writes src/data/buses.json, see buses.ts for the reader.
"""

import csv
import gzip
import io
import json
import struct
import urllib.request
import zipfile
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pyproj
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import substring, unary_union

ROOT = Path(__file__).resolve().parent.parent
FEED = ROOT / ".cache/mvv.zip"
DATA = ROOT / "src/data"
URL = "https://www.mvv-muenchen.de/fileadmin/mediapool/developer/opendata/mvv_shape_gtfs.zip"


TOWNS = [town["key"] for town in json.loads((DATA / "towns.json").read_text())]


def town_outline(name):
    raw = gzip.decompress((DATA / f"towns/{name}.bin").read_bytes())
    size = struct.unpack("<I", raw[:4])[0]
    head = json.loads(raw[4 : 4 + size])
    offset, count, kind = head["sections"]["edge"]
    edge = np.frombuffer(raw, "<" + kind, count, 4 + size + offset).reshape(3, -1)[:2].T * head["unit"]
    # A hair too wide, so that no gap opens where two towns touch.
    return Polygon(edge + head.get("offset", (0, 0))[:2]).buffer(3)


def main():
    if not FEED.exists():
        FEED.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(URL, FEED)
    archive = zipfile.ZipFile(FEED)

    def rows(name):
        with archive.open(name) as file:
            yield from csv.DictReader(io.TextIOWrapper(file, "utf-8-sig"))

    towns = [town_outline(name) for name in TOWNS]
    town = unary_union(towns)
    where = lambda at: next((n for n, each in enumerate(towns) if each.contains(Point(at))), -1)
    listed = json.loads((DATA / "towns/geretsried.json").read_text())["places"]
    to_utm = pyproj.Transformer.from_crs(4326, 25832, always_xy=True).transform
    centre = np.median([np.subtract(to_utm(p["lon"], p["lat"]), (p["x"], p["y"])) for p in listed], axis=0)
    on_map = lambda lon, lat: np.subtract(to_utm(lon, lat), centre)

    stops = {s["stop_id"]: (s["stop_name"], on_map(float(s["stop_lon"]), float(s["stop_lat"]))) for s in rows("stops.txt") if s["stop_lon"]}
    inside = {key for key, (_, at) in stops.items() if town.contains(Point(at))}
    calls = defaultdict(list)
    served = set()
    for row in rows("stop_times.txt"):
        if row["stop_id"] in inside:
            served.add(row["trip_id"])
    for row in rows("stop_times.txt"):
        if row["trip_id"] in served:
            hours, minutes, _ = row["departure_time"].split(":")
            calls[row["trip_id"]].append((int(row["stop_sequence"]), row["stop_id"], int(hours) * 60 + int(minutes), float(row["shape_dist_traveled"] or "nan")))
    trips = [t for t in rows("trips.txt") if t["trip_id"] in served]
    routes = {r["route_id"]: r for r in rows("routes.txt")}
    trips = [t for t in trips if routes[t["route_id"]]["route_type"] == "3"]
    wanted = {t["shape_id"] for t in trips}
    shapes = defaultdict(list)
    for row in rows("shapes.txt"):
        if row["shape_id"] in wanted:
            shapes[row["shape_id"]].append((float(row["shape_dist_traveled"]), float(row["shape_pt_lon"]), float(row["shape_pt_lat"])))

    info = next(rows("feed_info.txt"))
    day = lambda text: date(int(text[:4]), int(text[4:6]), int(text[6:]))
    first, last = day(info["feed_start_date"]), day(info["feed_end_date"])
    days = [first + timedelta(n) for n in range((last - first).days + 1)]
    names = "monday tuesday wednesday thursday friday saturday sunday".split()
    runs = {}
    services = {t["service_id"] for t in trips}
    for row in rows("calendar.txt"):
        if row["service_id"] in services:
            runs[row["service_id"]] = [int(day(row["start_date"]) <= d <= day(row["end_date"]) and row[names[d.weekday()]] == "1") for d in days]
    for row in rows("calendar_dates.txt"):
        if row["service_id"] in services and first <= day(row["date"]) <= last:
            runs.setdefault(row["service_id"], [0] * len(days))[(day(row["date"]) - first).days] = int(row["exception_type"] == "1")

    words, lines, paths, patterns = {}, {}, {}, {}
    number = lambda table, key: table.setdefault(key, len(table))
    result = []
    without = 0
    for trip in trips:
        if trip["shape_id"] not in shapes:
            without += 1
            continue
        visits = sorted(calls[trip["trip_id"]])
        here = [n for n, visit in enumerate(visits) if visit[1] in inside]
        # One stop beyond the town on either side, so the bus drives in and out at the right speed.
        visits = visits[max(0, here[0] - 1) : here[-1] + 2]
        shape = np.array(sorted(shapes[trip["shape_id"]]))
        line = LineString(np.column_stack(to_utm(shape[:, 1], shape[:, 2])) - centre)
        scale = line.length / shape[-1, 0]
        # A few trips lack distances. Their stops are matched to the nearest point of the route.
        reach = [line.project(Point(stops[v[1]][1])) if np.isnan(v[3]) else v[3] * scale for v in visits]
        reach = np.maximum.accumulate(reach)
        start, end = reach[0], reach[-1]
        part = substring(line, start, end)
        path = tuple(np.round(np.array(part.simplify(0.4).coords) * 5).astype(int).ravel().tolist())
        # Walk the route and note where it changes towns. Projecting cut pieces fails where a route crosses itself.
        merged = []
        for metres in range(0, int(part.length) + 1, 10):
            here = where(part.interpolate(metres).coords[0])
            if merged and merged[-1][2] == here:
                merged[-1][1] = metres + 10
            else:
                merged.append([metres, metres + 10, here])
        merged = [piece for piece in merged if piece[2] >= 0]
        halts = tuple((number(words, stops[v[1]][0]), round(float(at - start)), v[2] - visits[0][2], where(stops[v[1]][1])) for v, at in zip(visits, reach))
        route = routes[trip["route_id"]]
        key = (number(paths, (path, tuple(map(tuple, merged)))), halts)
        result.append([number(patterns, key), number(lines, (route["route_short_name"], "#" + route["route_color"], "#" + route["route_text_color"])), number(words, trip["trip_headsign"]), sorted(runs).index(trip["service_id"]), visits[0][2]])

    data = {
        "version": info["feed_version"],
        "towns": TOWNS,
        "first": first.isoformat(),
        "services": ["".join(map(str, runs[key])) for key in sorted(runs)],
        "words": list(words),
        "lines": [list(line) for line in lines],
        # Points in 20 cm steps, each as the distance from the one before. `within` holds metres from, metres to, and the town.
        "paths": [{"points": np.concatenate([p[:2], np.subtract(p[2:], p[:-2])]).astype(int).tolist(), "within": [list(w) for w in within]} for p, within in paths],
        # Stop name, metres along the path, minutes after the start, and the town or -1.
        "patterns": [[path, [[a, b, c, d] for a, b, c, d in halts]] for path, halts in patterns],
        "trips": sorted(result, key=lambda t: t[4]),
    }
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (DATA / "buses.json").write_text(text + "\n")
    print(f"{without} trips without a route line left out")
    print(f"{len(result)} trips, {len(patterns)} patterns, {len(paths)} paths, lines {', '.join(sorted(l[0] for l in lines))}")
    print(f"feed {info['feed_version']}, {first} to {last}, {len(text) / 1024:.0f} KiB, {len(gzip.compress(text.encode())) / 1024:.0f} KiB packed")


if __name__ == "__main__":
    main()
