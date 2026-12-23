# Isartal in 3D

Geretsried, Wolfratshausen, Bad Tölz and their neighbours as a 3D map: real buildings, places to
search, buses on the real timetable, the sun of the day, and Geretsried's history from 1083 on.

```sh
pnpm install
pnpm dev          # http://localhost:4390
pnpm check        # lint, types, tests, build, browser tests
```

## Add a town

1. Append `key`, `name` and `ags` (the official municipality number) to `src/data/towns.json`.
2. `uv run tools/town.py <key>` downloads and builds it. Plan for 10 to 30 minutes and about 1 GB in `.cache`.
3. `uv run tools/buses.py` adds its bus stops.
4. Look at it. `home` sets a better first view, `landmarks` picks the places that always show their name,
   and `extra` adds land outside the town limits, such as a road that joins two towns.

A town ends where the ones above it in the list begin, so keep the order.

## Data tools

| Tool | Makes | Source |
|---|---|---|
| `tools/town.py` | `towns/<key>.bin`, `towns/<key>.json`, `areas.json` | OpenStreetMap, Bayerische Vermessungsverwaltung |
| `tools/buses.py` | `buses.json` | MVV timetable |
| `tools/history.py` | `history.bin` (Geretsried only) | Zensus 2022, plans on geretsried.de |
| `tools/alps.py` | `alps.bin` | Copernicus WorldDEM-30 |

The MVV feed covers about three months. A GitHub Action rebuilds the timetable every month.

## Release

Every push to `main` is checked and published to GitHub Pages: https://alexanderop.github.io/isartal-3d/

## How it fits together

- `src/map/CityMap.vue` is the page: search, panel, pins, links. `scene.ts` owns the camera and the frame.
- `world.ts` puts the towns on one map. `town.ts` draws one of them. Towns load when the camera comes near.
- Three.js loads after the panel, so searching works first. Nothing is drawn while nothing moves.
- The renderer is `WebGLRenderer`. Our shader patches do not work with `WebGPURenderer`.
