# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pyproj", "tifffile", "imagecodecs"]
# ///
"""Rebuilds the mountains on the horizon of the map.

    uv run tools/alps.py

Source: Copernicus WorldDEM-30, see the notice in CityMap.vue. Peak names and heights: Wikipedia.
Reads data/places.json for the map origin, so run town.py first when that changes.
Writes src/data/alps.bin (gzip, see alps.ts for the reader).
"""

import gzip
import json
import struct
import urllib.request
from pathlib import Path

import numpy as np
import pyproj
import tifffile
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache/dem"
DATA = ROOT / "src/data"
STEP = 250  # metres between samples
LEFT, RIGHT, SOUTH, NORTH = -46000, 42000, -56000, 3000
PEAKS = [
    ("Zugspitze", 2962, 47.42122, 10.9863),
    ("Alpspitze", 2628, 47.42944, 11.0475),
    ("Krottenkopf", 2086, 47.54444, 11.19139),
    ("Heimgarten", 1790, 47.61361, 11.28194),
    ("Herzogstand", 1731, 47.61444, 11.31),
    ("Birkkarspitze", 2749, 47.41111, 11.4375),
    ("Benediktenwand", 1801, 47.65306, 11.46556),
    ("Schafreuter", 2102, 47.50917, 11.4875),
    ("Brauneck", 1555, 47.665, 11.52611),
    ("Seekarkreuz", 1601, 47.64964, 11.64853),
]


def tile(east):
    name = f"Copernicus_DSM_COG_10_N47_00_E0{east}_00_DEM"
    path = CACHE / f"{name}.tif"
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(f"https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif", path)
    return tifffile.imread(path)


def main():
    world = np.hstack([tile(10), tile(11)])
    to_utm = pyproj.Transformer.from_crs(4326, 25832, always_xy=True).transform
    to_wgs = pyproj.Transformer.from_crs(25832, 4326, always_xy=True).transform
    data = json.loads((DATA / "towns/geretsried.json").read_text())
    offsets = [np.subtract(to_utm(p["lon"], p["lat"]), (p["x"], p["y"])) for p in data["places"]]
    centre = np.median(offsets, axis=0)

    def height(x, y):
        lon, lat = to_wgs(np.asarray(x) + centre[0], np.asarray(y) + centre[1])
        return ndimage.map_coordinates(world, [(48 - lat) * 3600, (lon - 10) * 3600], order=1, mode="nearest")

    land = [d for d in data["districts"] if d["size"] != "water"]
    base = float(np.median(height([d["x"] for d in land], [d["y"] for d in land]) - [d["ground"] for d in land]))

    fine = STEP // 5
    xs, ys = np.arange(LEFT, RIGHT, fine) + fine / 2, np.arange(SOUTH, NORTH, fine) + fine / 2
    cells = height(*np.meshgrid(xs, ys)).reshape(len(ys) // 5, 5, len(xs) // 5, 5)
    # Averages alone would shave off the summits.
    grid = 0.35 * cells.mean(axis=(1, 3)) + 0.65 * cells.max(axis=(1, 3)) - base

    peaks = []
    for name, official, lat, lon in PEAKS:
        x, y = np.subtract(to_utm(lon, lat), centre)
        print(f"{name:16}{official:6}  model {height(*(np.mgrid[-300:301:30, -300:301:30] + np.array([x, y])[:, None, None])).max():6.0f}")
        peaks.append([name, official, round(x), round(y), round(official - base)])

    rows, columns = grid.shape
    head = json.dumps({"columns": columns, "rows": rows, "step": STEP, "left": LEFT + STEP // 2, "south": SOUTH + STEP // 2, "base": round(base), "peaks": peaks}, ensure_ascii=False).encode()
    head += b" " * (-len(head) % 4)
    body = np.diff(np.round(grid).astype(int), axis=1, prepend=0).astype("<i2").tobytes()
    packed = gzip.compress(struct.pack("<I", len(head)) + head + body, 9, mtime=0)
    (DATA / "alps.bin").write_bytes(packed)
    print(f"base {base:.0f} m, {columns} x {rows}, alps.bin {len(packed) / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
