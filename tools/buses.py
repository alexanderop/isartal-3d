# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pyproj", "shapely>=2"]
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
from functools import cache
from pathlib import Path

import numpy as np
import pyproj
from shapely import contains_xy, prepare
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
    edge += head.get("offset", (0, 0))[:2]
    ends = head.get("edgeEnds", [len(edge)])
    return unary_union([Polygon(edge[a:b]).buffer(3) for a, b in zip([0] + ends, ends)])


def archive_rows(filename, remote):
    path = CACHE / filename
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(URL + remote, path)
    archive = zipfile.ZipFile(path)

    def rows(name, *, select=None):
        with archive.open(name) as file:
            reader = csv.reader(io.TextIOWrapper(file, "utf-8-sig"))
            fields = next(reader)
            # Skip unrelated rows before building dictionaries for multi-million-row GTFS tables.
            if select is not None:
                field, wanted = select
                column = fields.index(field)
            for row in reader:
                if row and (select is None or row[column] in wanted):
                    yield dict(zip(fields, row))

    return rows


def minutes(value):
    hours, minute, _ = value.split(":")
    return int(hours) * 60 + int(minute)


def main():
    bus = archive_rows("mvv.zip", "mvv_shape_gtfs.zip")
    rail = archive_rows("gesamt.zip", "gesamt_gtfs.zip")
    tracks = json.loads((ROOT / "tools/tracks.json").read_text())
    towns = [town_outline(name) for name in TOWNS]
    prepare(towns)

    def where(points):
        # The first listed town wins where the buffered outlines overlap.
        indices = np.full(len(points), -1)
        for n, town in enumerate(towns):
            indices[(indices < 0) & contains_xy(town, points[:, 0], points[:, 1])] = n
        return indices.tolist()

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
    stop_towns = {}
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
        added = [key for key in stops if key not in stop_towns]
        stop_towns.update(zip(added, where(np.array([stops[key][1] for key in added]))))
        inside = {key for key, town in stop_towns.items() if town >= 0}
        served = {row["trip_id"] for row in rows("stop_times.txt", select=("trip_id", candidates)) if mode + row["stop_id"] in inside}
        for row in rows("stop_times.txt", select=("trip_id", served)):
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
    for row in bus("shapes.txt", select=("shape_id", wanted)):
        shapes[row["shape_id"]].append((float(row["shape_dist_traveled"]), float(row["shape_pt_lon"]), float(row["shape_pt_lat"])))

    words, lines, paths, patterns = {}, {}, {}, {}
    number = lambda table, key: table.setdefault(key, len(table))

    # Departures at different times share the same route geometry and stop distances.
    @cache
    def geometry(name, shape_id, visits):
        track = tracks.get(name)
        if track:
            # Off-map neighbours anchor the timings beyond the ends of the OSM extract.
            line = LineString([on_map(*point) for point in track])
            first_stop, last_stop = (Point(stops[stop][1]) for stop, _ in (visits[0], visits[-1]))
            if line.project(first_stop) > line.project(last_stop):
                line = line.reverse()
            coords = list(line.coords)
            if line.project(first_stop) == 0:
                coords.insert(0, first_stop.coords[0])
            if line.project(last_stop) == line.length:
                coords.append(last_stop.coords[0])
            line = LineString(coords)
            reach = [line.project(Point(stops[stop][1])) for stop, _ in visits]
        else:
            shape = np.array(sorted(shapes[shape_id]))
            line = LineString(np.column_stack(to_utm(shape[:, 1], shape[:, 2])) - centre)
            # Feed distances and projected lengths drift apart over long routes. Match
            # the platform locally near its recorded chainage to keep the right pass
            # through a loop. Use the same simplified path that the map will draw.
            along = np.r_[0, np.hypot(*np.diff(np.asarray(line.coords), axis=0).T).cumsum()]
            line = line.simplify(0.4)
            reach = []
            for stop, distance in visits:
                platform = Point(stops[stop][1])
                if distance is None:
                    reach.append(line.project(platform))
                else:
                    at = np.interp(distance, shape[:, 0], along)
                    left = max(0, at - 100)
                    nearby = substring(line, left, at + 100)
                    reach.append(left + nearby.project(platform))
        reach = np.maximum.accumulate(reach)
        start, end = reach[0], reach[-1]
        part = substring(line, start, end)
        path = tuple(np.round(np.array(part.simplify(0.4).coords) * 5).astype(int).ravel().tolist())
        # Walk in route order, including repeated crossings of the same point.
        xy = np.asarray(part.coords)
        lengths = np.hypot(*np.diff(xy, axis=0).T)
        along = np.r_[0, lengths.cumsum()]
        metres = np.arange(0, int(part.length) + 1, 10)
        points = np.column_stack([np.interp(metres, along, axis) for axis in xy.T])
        areas = where(points)
        breaks = [0, *(np.flatnonzero(np.diff(areas)) + 1).tolist(), len(areas)]
        within = tuple((a * 10, b * 10, areas[a]) for a, b in zip(breaks, breaks[1:]) if areas[a] >= 0)
        return number(paths, (path, within)), reach - start

    service_ids = {key: n for n, key in enumerate(sorted(runs))}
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
        sequence = tuple((v[1], None if np.isnan(v[3]) else v[3]) for v in visits)
        path_id, reach = geometry(route["route_short_name"], trip["shape_id"], sequence)
        halts = tuple((number(words, stops[v[1]][0]), round(float(at)), v[2] - visits[0][2], stop_towns[v[1]]) for v, at in zip(visits, reach))
        # Save bus layovers too. Ordinary bus calls have identical arrival and
        # departure times at minute resolution, so the map estimates their dwell.
        halts = tuple((*halt, v[4] - visits[0][2]) if track or v[4] < v[2] else halt
                      for halt, v in zip(halts, visits))
        key = (path_id, halts, bool(track))
        result.append([number(patterns, key), number(lines, (route["route_short_name"], "#" + route["route_color"], "#" + route["route_text_color"])), number(words, trip["trip_headsign"]), service_ids[trip["service_id"]], visits[0][2]])

    data = {
        "version": " / ".join(dict.fromkeys(i["feed_version"] for i in info)),
        "towns": TOWNS,
        "first": first.isoformat(),
        "services": ["".join(map(str, runs[key])) for key in service_ids],
        "words": list(words),
        "lines": [list(line) for line in lines],
        # Points in 20 cm steps, each as the distance from the one before. `within` holds metres from, metres to, and the town.
        "paths": [{"points": np.concatenate([p[:2], np.subtract(p[2:], p[:-2])]).astype(int).tolist(), "within": [list(w) for w in within]} for p, within in paths],
        # Stop name, metres along the path, minutes after the start, town or -1, optional arrival.
        "patterns": [[path, list(halts), rail] for path, halts, rail in patterns],
        "trips": sorted(result, key=lambda t: t[4]),
    }
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (DATA / "buses.json").write_text(text + "\n")
    print(f"{without} trips without a route line left out")
    print(f"{len(result)} trips, {len(patterns)} patterns, {len(paths)} paths, lines {', '.join(sorted(l[0] for l in lines))}")
    print(f"feed {data['version']}, {first} to {last}, {len(text) / 1024:.0f} KiB, {len(gzip.compress(text.encode())) / 1024:.0f} KiB packed")


if __name__ == "__main__":
    main()
