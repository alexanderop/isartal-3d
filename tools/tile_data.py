"""Small-area LoD2 and DGM5 tiles from Bayerische Vermessungsverwaltung, CC BY 4.0.

Each regional town samples terrain every 20 m. Smoothing a 5 m mosaic keeps
even Wackersberg within a few hundred MB of working memory.
"""
import math
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

import numpy as np
from scipy import ndimage
from shapely.geometry import box

CACHE = Path(__file__).resolve().parents[1] / ".cache"
BAVARIA = "https://download1.bayernwolke.de/a"


def _fetch(source, target):
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as output:
        partial = Path(output.name)
    try:
        # Large GML files contain repeated XML tags and compress very well.
        subprocess.run(["curl", "-fsSL", "--compressed", "--connect-timeout", "15",
                        "--max-time", "180", "--retry", "4", "-o", str(partial),
                        f"{BAVARIA}/{source}/{target.name}"], check=True)
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)


def _tiles(outline, interval):
    # A border vertex uses the surrounding terrain grid points and their
    # Gaussian kernels. Fetch at least one full kernel past the last point.
    bounds = outline.buffer(60)
    west, south, east, north = bounds.bounds
    size = 1000 * interval
    return [(x * interval, y * interval)
            for x in range(math.floor(west / size), math.ceil(east / size))
            for y in range(math.floor(south / size), math.ceil(north / size))
            if bounds.intersects(box(x * size, y * size, (x + 1) * size, (y + 1) * size))]


def house_tiles(outline):
    tiles = _tiles(outline, 2)
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(lambda p: _fetch("lod2/citygml", CACHE / "lod2" / f"{p[0]}_{p[1]}.gml"), tiles))
    return tiles


def _elevation(x, y):
    path = CACHE / "dgm5" / f"{x}_{y}.zip"
    _fetch("dgm/dgm5xyz", path)
    with ZipFile(path) as archive:
        # Rows start at the north-west corner, with samples at cell centres.
        raw = archive.read(f"{x}_{y}.txt")
    lines = raw.splitlines()
    first = (x * 1000 + 2.5, y * 1000 + 997.5)
    last = (x * 1000 + 997.5, y * 1000 + 2.5)
    if (len(lines) != 40000 or tuple(map(float, lines[0].split()[:2])) != first
            or tuple(map(float, lines[-1].split()[:2])) != last):
        raise ValueError(f"Unexpected DGM5 extent or row order in {path}")
    return np.loadtxt(lines, usecols=2, dtype=np.float32).reshape(200, 200)[::-1]


def grid(left, bottom, columns, rows, step, outline):
    """Absolute terrain heights on the shared UTM grid, with row zero in the south."""
    tiles = _tiles(outline, 1)
    west = min(x for x, _ in tiles)
    south = min(y for _, y in tiles)
    width = max(x for x, _ in tiles) + 1 - west
    height = max(y for _, y in tiles) + 1 - south
    mosaic = np.full((height * 200, width * 200), np.nan, np.float32)

    def fill(at):
        x, y = at
        i, j = (x - west) * 200, (y - south) * 200
        mosaic[j:j + 200, i:i + 200] = _elevation(x, y)

    with ThreadPoolExecutor(5) as pool:
        list(pool.map(fill, tiles))

    # One 5 m standard deviation matches town.py's original terrain filter.
    # Average the four adjacent cell centres to sample at the grid intersection.
    mosaic[(mosaic < 300) | (mosaic > 2000)] = np.nan
    ndimage.gaussian_filter(mosaic, 1, output=mosaic)
    x = (left + np.arange(columns) * step - west * 1000) // 5
    y = (bottom + np.arange(rows) * step - south * 1000) // 5
    samples = sum(mosaic[np.ix_(y - j, x - i)] for i in (0, 1) for j in (0, 1)) / 4
    # Only the unrendered corners of an irregular town lack tiles. Fill them
    # on the coarse grid so neighbouring height differences remain small.
    missing = np.isnan(samples)
    if missing.all():
        raise ValueError("No terrain samples in town")
    if missing.any():
        nearest = ndimage.distance_transform_edt(missing, return_distances=False, return_indices=True)
        samples[missing] = samples[tuple(nearest[:, missing])]
    return samples
