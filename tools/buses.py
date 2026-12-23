# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pyproj", "shapely"]
# ///
"""Rebuilds the bus and rail timetable of the map.

    uv run tools/buses.py

Source: MVV timetable with route shapes (GTFS, CC BY), https://www.mvv-muenchen.de/service-hilfe/mvv-content-fuer-entwickler
A feed covers about three months. After that the map repeats the last matching weekday, so rerun this
script a few times a year. Delete .cache/mvv.zip and .cache/gesamt.zip first to get the new feed.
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
CACHE = ROOT / ".cache"
DATA = ROOT / "src/data"
URL = "https://www.mvv-muenchen.de/fileadmin/mediapool/developer/opendata/"


TOWNS = [town["key"] for town in json.loads((DATA / "towns.json").read_text())]


def town_outline(name):
    raw = gzip.decompress((DATA / f"towns/{name}.bin").read_bytes())
    size = struct.unpack("<I", raw[:4])[0]
    head = json.loads(raw[4 : 4 + size])
    offset, count, kind = head["sections"]["edge"]
    edge = np.frombuffer(raw, "<" + kind, count, 4 + size + offset).reshape(3, -1)[:2].T * head["unit"]
    # A hair too wide, so that no gap opens where two towns touch.
    return Polygon(edge + head.get("offset", (0, 0))[:2]).buffer(3)


def archive_rows(filename, remote):
    path = CACHE / filename
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(URL + remote, path)
    archive = zipfile.ZipFile(path)

    def rows(name):
        with archive.open(name) as file:
            yield from csv.DictReader(io.TextIOWrapper(file, "utf-8-sig"))

    return rows


def minutes(value):
    hours, minute, _ = value.split(":")
    return int(hours) * 60 + int(minute)


def main():
    bus = archive_rows("mvv.zip", "mvv_shape_gtfs.zip")
    rail = archive_rows("gesamt.zip", "gesamt_gtfs.zip")
    tracks = json.loads((ROOT / "tools/tracks.json").read_text())
    towns = [town_outline(name) for name in TOWNS]
    town = unary_union(towns)
    where = lambda at: next((n for n, each in enumerate(towns) if each.contains(Point(at))), -1)
    listed = json.loads((DATA / "towns/geretsried.json").read_text())["places"]
    to_utm = pyproj.Transformer.from_crs(4326, 25832, always_xy=True).transform
    centre = np.median([np.subtract(to_utm(p["lon"], p["lat"]), (p["x"], p["y"])) for p in listed], axis=0)
    on_map = lambda lon, lat: np.subtract(to_utm(lon, lat), centre)

    # The bus package has shapes but no trains. Gesamt includes trains but no shapes.
    # Prefix stop and service IDs: the files have independent calendars and platforms.
    feeds = {"bus": bus, "rail": rail}
    info = [next(rows("feed_info.txt")) for rows in feeds.values()]
    first = max(date.fromisoformat(i["feed_start_date"]) for i in info)
    last = min(date.fromisoformat(i["feed_end_date"]) for i in info)
    if (last - first).days < 7:
        raise ValueError("The MVV timetable feeds do not overlap for a week")
    days = [first + timedelta(n) for n in range((last - first).days + 1)]
    stops, routes, calls, runs, trips = {}, {}, defaultdict(list), {}, []
    names = "monday tuesday wednesday thursday friday saturday sunday".split()
    for mode, rows in feeds.items():
        for row in rows("stops.txt"):
            if row["stop_lon"]:
                name = row["stop_name"].split(" Gleis ")[0] if mode == "rail" else row["stop_name"]
                stops[mode + row["stop_id"]] = (name, on_map(float(row["stop_lon"]), float(row["stop_lat"])))
        routes.update({r["route_id"]: r for r in rows("routes.txt") if
                       (r["route_type"] == "3" if mode == "bus" else r["route_short_name"] in tracks and r["route_type"] in ("0", "2"))})
        candidates = {t["trip_id"]: t for t in rows("trips.txt") if t["route_id"] in routes and
                      (routes[t["route_id"]]["route_type"] == "3") == (mode == "bus")}
        inside = {key for key, (_, at) in stops.items() if town.contains(Point(at))}
        served = {row["trip_id"] for row in rows("stop_times.txt") if row["trip_id"] in candidates and mode + row["stop_id"] in inside}
        for row in rows("stop_times.txt"):
            if row["trip_id"] in served:
                calls[row["trip_id"]].append((int(row["stop_sequence"]), mode + row["stop_id"],
                    minutes(row["departure_time"]), float(row["shape_dist_traveled"] or "nan"), minutes(row["arrival_time"])))
        for key, trip in candidates.items():
            if key in served:
                trips.append({**trip, "service_id": mode + trip["service_id"]})
        services = {t["service_id"] for t in trips}
        for row in rows("calendar.txt"):
            key = mode + row["service_id"]
            if key in services:
                runs[key] = [int(date.fromisoformat(row["start_date"]) <= d <= date.fromisoformat(row["end_date"]) and row[names[d.weekday()]] == "1") for d in days]
        for row in rows("calendar_dates.txt"):
            key = mode + row["service_id"]
            when = date.fromisoformat(row["date"])
            if key in services and first <= when <= last:
                runs.setdefault(key, [0] * len(days))[(when - first).days] = int(row["exception_type"] == "1")

    wanted = {t["shape_id"] for t in trips}
    shapes = defaultdict(list)
    for row in bus("shapes.txt"):
        if row["shape_id"] in wanted:
            shapes[row["shape_id"]].append((float(row["shape_dist_traveled"]), float(row["shape_pt_lon"]), float(row["shape_pt_lat"])))

    words, lines, paths, patterns = {}, {}, {}, {}
    number = lambda table, key: table.setdefault(key, len(table))
    result = []
    without = 0
    for trip in trips:
        route = routes[trip["route_id"]]
        track = tracks.get(route["route_short_name"])
        if not track and trip["shape_id"] not in shapes:
            without += 1
            continue
        visits = sorted(calls[trip["trip_id"]])
        here = [n for n, visit in enumerate(visits) if visit[1] in inside]
        # One stop beyond the town on either side, so the bus drives in and out at the right speed.
        visits = visits[max(0, here[0] - 1) : here[-1] + 2]
        if track:
            # Off-map neighbours anchor the timings beyond the ends of the OSM extract.
            line = LineString([on_map(*point) for point in track])
            first_stop, last_stop = (Point(stops[v[1]][1]) for v in (visits[0], visits[-1]))
            if line.project(first_stop) > line.project(last_stop):
                line = line.reverse()
            coords = list(line.coords)
            if line.project(first_stop) == 0:
                coords.insert(0, first_stop.coords[0])
            if line.project(last_stop) == line.length:
                coords.append(last_stop.coords[0])
            line = LineString(coords)
            reach = [line.project(Point(stops[v[1]][1])) for v in visits]
        else:
            shape = np.array(sorted(shapes[trip["shape_id"]]))
            line = LineString(np.column_stack(to_utm(shape[:, 1], shape[:, 2])) - centre)
            scale = line.length / shape[-1, 0]
            # A few trips lack distances. Match their stops to the nearest point of the route.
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
        if track:
            halts = tuple((*halt, v[4] - visits[0][2]) for halt, v in zip(halts, visits))
        key = (number(paths, (path, tuple(map(tuple, merged)))), halts)
        result.append([number(patterns, key), number(lines, (route["route_short_name"], "#" + route["route_color"], "#" + route["route_text_color"])), number(words, trip["trip_headsign"]), sorted(runs).index(trip["service_id"]), visits[0][2]])

    data = {
        "version": " / ".join(dict.fromkeys(i["feed_version"] for i in info)),
        "towns": TOWNS,
        "first": first.isoformat(),
        "services": ["".join(map(str, runs[key])) for key in sorted(runs)],
        "words": list(words),
        "lines": [list(line) for line in lines],
        # Points in 20 cm steps, each as the distance from the one before. `within` holds metres from, metres to, and the town.
        "paths": [{"points": np.concatenate([p[:2], np.subtract(p[2:], p[:-2])]).astype(int).tolist(), "within": [list(w) for w in within]} for p, within in paths],
        # Stop name, metres along the path, minutes after the start, town or -1, optional rail arrival.
        "patterns": [[path, list(halts)] for path, halts in patterns],
        "trips": sorted(result, key=lambda t: t[4]),
    }
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (DATA / "buses.json").write_text(text + "\n")
    print(f"{without} trips without a route line left out")
    print(f"{len(result)} trips, {len(patterns)} patterns, {len(paths)} paths, lines {', '.join(sorted(l[0] for l in lines))}")
    print(f"feed {data['version']}, {first} to {last}, {len(text) / 1024:.0f} KiB, {len(gzip.compress(text.encode())) / 1024:.0f} KiB packed")


if __name__ == "__main__":
    main()
