"""Low-storage vegetation and roof styling for the outlying municipalities."""

import numpy as np
import shapely
from shapely.geometry import LineString


def trees(outline, forest, water, roads, buildings, mapped, seed):
    """Keep mapped individual trees, and fill forest polygons with a jittered canopy.

    Surveyed tree heights aren't available in this build. Leave roads, rivers and
    buildings clear and give neighbouring trees similar colour and species.
    """
    rng = np.random.default_rng(seed)
    west, south, east, north = outline.bounds
    spacing = max(11, (forest.area / 180_000) ** 0.5)
    x, y = np.meshgrid(np.arange(west, east, spacing), np.arange(south, north, spacing))
    xy = np.column_stack((x.ravel(), y.ravel()))
    xy += rng.uniform(-0.49 * spacing, 0.49 * spacing, xy.shape)
    shapely.prepare(forest)
    xy = xy[shapely.contains_xy(forest, *xy.T)]
    if mapped:
        xy = np.vstack((xy, mapped))
    inside = outline.buffer(-2)
    shapely.prepare(inside)
    xy = xy[shapely.contains_xy(inside, *xy.T)]
    paths = [LineString(coords).buffer(width / 2 + 2, quad_segs=2) for coords, width in roads]
    clear = shapely.STRtree([*paths, *water, *(house["footprint"].buffer(2) for house in buildings)])
    keep = np.ones(len(xy), bool)
    for start in range(0, len(xy), 20000):
        points = shapely.points(xy[start:start + 20000])
        keep[start + clear.query(points, predicate="within")[0]] = False
    xy = xy[keep]
    x, y = xy.T
    patch = np.cos(x / 113) * np.sin(y / 90) + np.sin((x + y) / 57) * 0.5
    spruce = rng.random(len(xy)) < 0.58 + 0.3 * patch
    height = rng.normal(16, 3.2, len(xy)) + 3 * patch + 3 * spruce
    light = rng.normal(101, 12, len(xy)) - 24 * spruce - 8 * patch
    return np.column_stack((xy, height.clip(5, 32), spruce, light.clip(48, 155)))


def roof(building):
    """Use a stable local palette where no orthophoto was downloaded."""
    x, y = building["vertices"][0, :2]
    choices = [(150, 88, 65), (119, 80, 68), (167, 95, 67), (107, 101, 94), (98, 91, 83)]
    if building["facade"] == 1 or building["footprint"].area > 1000:
        choices = [(155, 159, 159), (127, 132, 133), (184, 181, 173)]
    return choices[(int(x) * 31 + int(y)) % len(choices)]
