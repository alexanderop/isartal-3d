# Isartal in 3D

Geretsried, Wolfratshausen, Bad Tölz and their neighbours as a 3D map: real buildings, places to
search, buses and trains on the real timetable, the sun of the day, and Geretsried's history from 1083 on.

```sh
pnpm install
pnpm dev          # http://localhost:4390
pnpm check        # lint, types, tests, build, browser tests
pnpm measure:startup  # after building, simulate a slow phone in Chromium
```

## Map controls

Use `/` to focus search, arrow keys to move through suggestions and Enter to
choose a place or street. Tap a building, or press Enter with the map focused,
to inspect it. Opening hours follow the map clock in Bavaria. A missing or
unreadable schedule cannot qualify a place for **Open now**.

Choose **Miniature world** to watch a staged scene. The scene has its own clock.
Pause or drag the timeline to explore it, then close it to restore map time.
With reduced motion enabled, scenes open on a still frame and wait for Play.
Ambient activity follows the map clock. Traffic signals, shop lights and
people’s routines are illustrative. The timetable still drives scheduled transit.

The browser language sets the first view. Use the language button in the
expanded panel to switch. **Share** opens the phone share sheet or copies
a link. The build produces a preview page per town and language. A ride link
includes the service and map time, so it can expire when the timetable changes.

Press `H` to hide or restore the controls. Escape restores them too. On phones,
tap or drag the handle above search to see more. Location is a one-time fix on
request. Press its button again to remove the marker and distance sorting.

Weather is optional. Choose **Weather** on the clock at **Now** to request the
town's conditions from [Open-Meteo](https://open-meteo.com/en/docs) every
15 minutes. Only the rounded public town coordinates are used. Changing the
time or entering the history tour suspends updates. A failed request leaves
the normal daylight cycle in place.

## Riding a bus

Choose a bus line to follow a vehicle. The camera turns with the bus. Rotate
the map to choose your own angle, or pan away and use **Ride along** to rejoin.
At close range you can see the destination signs, doors and brake lights.

Positions and speeds are estimates from the MVV timetable and route shapes.
The simulation uses stop spacing to estimate cruising speed, slows for bends
and allows time for boarding. When published times are too close together,
the bus can run behind schedule and recover on later stretches. Stop boards
keep the published timetable. The ride panel shows estimated times. The map
does not receive live vehicle positions or traffic updates.

## Keyboard navigation

Press `/` to search. Use the arrow keys to browse results, `Enter` to open one and
`Escape` to return. The search also finds district labels. Tab to a bus or train line
and press `Enter` to ride. The next stop is announced as it changes.

With the map focused, use the arrows to pan, `Shift` and the arrows to rotate or tilt,
`+` and `-` to zoom and `Enter` to inspect the building in the centre.
Press `H` outside a field to hide or restore the controls.

The Playwright accessibility tests cover keyboard journeys, loading announcements,
accessible names and contrast. For a VoiceOver check in Safari, repeat the search and
ride journeys with speech on, switch towns, and listen for the new town, result count,
place heading and next stop.

## Add a town

1. Append `key`, `name` and `ags` (the official municipality number) to `src/data/towns.json`.
2. `uv run tools/town.py <key>` downloads and builds it. Plan for 10 to 30 minutes and about 1 GB in `.cache`.
3. `uv run tools/buses.py` adds its scheduled services.
4. Look at it. `home` sets a better first view, `landmarks` picks the places that always show their name,
   and `extra` adds land outside the town limits, such as a road that joins two towns.

A town ends where the ones above it in the list begin, so keep the order.

### Regional builds

The map also covers Eurasburg, Egling, Dietramszell, Münsing, Bad Heilbrunn,
Wackersberg, Wolfratshauser Forst and Pupplinger Au. Entries with `regional: true`
use Bavarian LoD2 buildings and DGM5 elevations sampled on the same 20 m grid
as the original towns. Roof colours come from a fixed palette. Individual mapped
trees and a generated canopy inside OpenStreetMap woodland replace the aerial
photo and surface model in these areas.

For a consistent snapshot across the regional entries, run these steps from the
repository root before building the towns in list order.

```sh
mkdir -p .cache
curl -fL https://download.geofabrik.de/europe/germany/bayern/oberbayern-latest.osm.pbf -o .cache/oberbayern.osm.pbf
uv run tools/regional_osm.py
```

The two entries marked `nature: true` keep their administrative boundaries for
navigation. Earlier towns already include parts of the forest and floodplain.
Only the uncovered terrain goes into the new meshes. Run `uv run tools/buses.py`
once after the last build.

## Data tools

| Tool | Makes | Source |
|---|---|---|
| `tools/town.py` | `towns/<key>.bin`, `towns/<key>.json`, `areas.json` | OpenStreetMap, Bayerische Vermessungsverwaltung |
| `tools/places.py` | Places and bench positions in `towns/<key>.json` | OpenStreetMap |
| `tools/buses.py` | `buses.json` | MVV timetable |
| `tools/history.py` | `history.bin` (Geretsried only) | Zensus 2022, plans on geretsried.de |
| `tools/alps.py` | `alps.bin` | Copernicus WorldDEM-30 |

The MVV regional bus feed supplies bus paths. MVV Gesamt supplies S7 and RB 56
times, including station stops. Train positions follow the main track, without
platform-specific switching or live delays. To refresh the track geometry, run
`uv run tools/tracks.py` with the Wolfratshausen and Bad Tölz OpenStreetMap
snapshots in `.cache` before rebuilding the timetable. Clear `.cache/mvv.zip`
and `.cache/gesamt.zip` to fetch new schedules.

The MVV feed covers about three months. A GitHub Action rebuilds the timetable every month.

Run `uv run tools/places.py` to refresh places in every town using the existing models. It reads
fresh OpenStreetMap data and keeps shared links by matching OSM IDs. It writes nothing if more
than 10% of any town’s previous places disappear, even if new places make up the difference.
Check the Overpass response and local changes before investigating a legitimate large removal.
The monthly Places workflow runs the same tool on the ninth and tests the result before pushing.
Run `python3 tools/test_place_ids.py` for the link and removal checks.

Geretsried loads in two stages. `tools/town.py` runs `tools/startup.py` automatically to produce
`landscape.bin` (all buildings with simple roofs, streets, terrain and a lighter forest) and
`details.bin` (exact roof shapes and remaining trees). The original town file still supplies
building numbers for the history tool. The startup check allows 3 seconds for the still and
8 seconds for an interactive map at 1.6 Mbit/s with 150 ms latency and a 4× CPU slowdown.
The extra geometry downloads in the background.

## Release

The build also runs `tools/previews.mjs` to write a small HTML page per town and language
for link previews. These use the same JavaScript and data as the main map. Ride links include
the date, time and scheduled service. If a service disappears from a later timetable, the
map explains that the ride is unavailable.

Every push to `main` is checked and published to GitHub Pages: https://alexanderop.github.io/isartal-3d/

## How it fits together

- `src/map/CityMap.vue` is the page: search, panel, pins, links. `scene.ts` owns the camera and the frame.
- `world.ts` puts the towns on one map. `town.ts` draws one of them. Towns load when the camera comes near.
- Three.js loads after the panel, so searching works first. Nothing is drawn while nothing moves.
- The renderer is `WebGLRenderer`. Our shader patches do not work with `WebGPURenderer`.

## Rendering checks

With the production build running under `pnpm preview`, run `pnpm measure:render`.
It counts rendered frames for five seconds at the Geretsried town hall, then visits
every town twice and reports the JavaScript heap and backing storage after each
round. Compare runs on the same machine with other GPU workloads stopped. These
are Chromium viewport checks. They do not measure GPU memory, heat or battery use
on a physical phone.


On a physical phone, compare the same view at 12:30 with battery saver off
and on. Record the device, OS, browser, rendered FPS, memory after each tour
and any thermal throttling in issue #3. Use Safari Web Inspector on iOS or
Chrome remote debugging on Android. The battery button stores only the
quality preference. A new browser uses hardware hints and camera flight
timings to decide whether to reduce quality.
