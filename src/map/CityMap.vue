<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import { refDebounced, useEventListener, useMediaQuery, useResizeObserver } from "@vueuse/core";
import { language, setPageLanguage, tr } from "./locale";
import BusLines from "./BusLines.vue";
import BusRide from "./BusRide.vue";
import CityIcon from "./CityIcon.vue";
import PlaceSource from "./PlaceSource.vue";
import SheetHandle from "./SheetHandle.vue";
import StoryTour from "./StoryTour.vue";
import SunClock from "./SunClock.vue";
import TimeMachine from "./TimeMachine.vue";
import Miniatures from "./Miniatures.vue";
import type { Visit } from "./miniatures/scenes";
import TownMenu from "./TownMenu.vue";
import { lift, loadAlps, type Peak } from "./alps";
import { createPlan, isExpress, loadTimetable, stopAt, type Plan, type Timetable, type Trip } from "./buses";
import busesUrl from "../data/buses.json?url";
import alpsUrl from "../data/alps.bin?url";
import historyUrl from "../data/history.bin?url";
import { loadPast, present } from "./history";
import landscapeUrl from "../data/landscape.bin?url";
import detailsUrl from "../data/details.bin?url";
import { loadCity, loadDetails, refineCity, type City, type Street } from "./city";
import { initialSaver, watchFlight } from "./quality";
import { useLocation } from "./location";
import { distanceToOutline, valleyDistance } from "./overview";
import { kindLabel } from "./kinds";
import { buildingTap, inspectBuilding } from "./inspection";
import { declutter } from "./labels";
import { categories, displayName, openingHours, searchPlaces, searchRows, searchStreets, type StreetResult, type Atlas, type Category, type Place } from "./places";
import type { CityScene } from "./scene";
import { useHours } from "./useHours";
import { resolveRide, rideLink, useShare } from "./share";
import { useWeather, weatherLabel } from "./weather";
import { useMapClock } from "./mapClock";
import { atHour, clock, daylight, sunAt } from "./sun";
import { readingTime, stops } from "./tour";
import { first, firstAtlas, homeOf, landmarksOf, residentTowns, townOf, towns } from "./towns";
import "./city.css";

const narrow = useMediaQuery("(max-width: 760px)");
const town = ref(first.key);
const info = computed(() => towns.find(({ key }) => key === town.value) ?? first);
const home = () => homeOf(info.value, narrow.value);
/** Places and districts of the towns that have arrived. */
const atlases = shallowRef(new Map<string, Atlas>([[first.key, firstAtlas]]));
const atlas = computed(() => atlases.value.get(town.value) ?? { places: [], districts: [], benches: [], placesUpdated: "" });
const places = computed(() => atlas.value.places);
const landmarks = computed(() => landmarksOf(info.value, atlas.value));
const allPlaces = computed(() => [...atlases.value.values()].flatMap((each) => each.places));
const districts = computed(() => [...atlases.value.values()].flatMap((each) => each.districts));
const placeById = computed(() => {
  const index = new Map<string, Place>();
  for (const place of allPlaces.value) {
    index.set(place.id, place);
    for (const alias of place.aliases ?? []) index.set(alias, place);
  }
  return index;
});
const findPlace = (id: string) => placeById.value.get(id);

const keys = Object.keys(categories) as Category[];
const suggestions = computed(() => landmarks.value.slice(0, 5).flatMap((id) => findPlace(id) ?? []));

const query = ref("");
const category = ref<Category>();
const selected = shallowRef<Place>();
const inspection = shallowRef<ReturnType<typeof inspectBuilding>>();
const buildingTitle = useTemplateRef("buildingTitle");
const hovered = shallowRef<Place>();
const clockOpen = ref(false);
const clean = ref(false);
const viewToggle = useTemplateRef("viewToggle");
const toggleLabel = computed(() => clean.value ? tr("Show controls", "Bedienelemente zeigen") : tr("Hide controls", "Bedienelemente ausblenden"));
const story = ref<number>();
const playing = ref(false);
const year = ref(present);
/** The first seconds belong to the landscape. Pins wait until the camera rises over the town. */
const opening = ref(false);
const stop = computed(() => (story.value === undefined ? undefined : stops[story.value]));
const flightTime = 4200;
const minutes = computed(() => Math.round(stops.reduce((sum, each) => sum + flightTime + readingTime(each), 0) / 60_000));
const calm = useMediaQuery("(prefers-reduced-motion: reduce)");
const { today, hour, liveClock, setHour, returnToNow, moveSun } = useMapClock(
  () => Boolean(stop.value), () => calm.value, flightTime,
);
const state = ref<"loading" | "ready" | "failed">("loading");
const heading = ref(0);
const townMenu = useTemplateRef("townMenu");

const canvas = useTemplateRef("canvas");
const root = useTemplateRef("root");
const panel = useTemplateRef("panel");
const expanded = ref(false);
const sheetHandle = useTemplateRef("sheetHandle");
watch(expanded, () => panel.value?.scrollTo({ top: 0 }));
watch(selected, (place) => {
  if (narrow.value) expanded.value = !place && (Boolean(inspection.value) || filtering.value);
});
const search = useTemplateRef("search");
const title = useTemplateRef("title");
const pins = useTemplateRef<HTMLButtonElement[]>("pins");
const names = useTemplateRef<HTMLSpanElement[]>("names");
const roadNames = useTemplateRef<HTMLSpanElement[]>("roadNames");
const flag = useTemplateRef("flag");
const below = useTemplateRef("below");
const peakNames = useTemplateRef<HTMLSpanElement[]>("peakNames");
const peaks = shallowRef<Peak[]>([]);
const scene = shallowRef<CityScene>();
const { enabled: weatherOn, weather, failed: weatherFailed } = useWeather(
  () => liveClock.value && !stop.value, () => places.value,
);
const saverKey = "isartal.battery";
let choice: string | null = null;
try {
  choice = localStorage.getItem(saverKey);
} catch {
  // The switch still works when storage is disabled.
}
const saver = ref(initialSaver(navigator, choice));
const struggling = watchFlight();
function toggleSaver() {
  saver.value = !saver.value;
  choice = saver.value ? "on" : "off";
  try {
    localStorage.setItem(saverKey, choice);
  } catch {
    // Keep this choice for the current visit.
  }
}
watch(saver, (enabled) => scene.value?.setSaver(enabled));
let streets: Street[] = [];
const cities = new Map<string, City>();
const miniature = shallowRef<Visit>();
watch([weather, miniature], ([report, visit]) => scene.value?.setWeather(visit ? undefined : report), { flush: "post" });
const sceneTime = ref(0);
const paused = ref(false);
let transit: Promise<void> | undefined;
let started = 0;
function seekScene(seconds: number, hold: boolean) {
  const visit = miniature.value;
  if (!visit || arriving.value) return;
  clearTimeout(sceneTimer);
  paused.value = hold;
  sceneTime.value = seconds;
  started = performance.now() - seconds * 1000;
  scene.value?.playScene(visit.id, seconds, hold);
  if (!hold) sceneTimer = setTimeout(endScene, (visit.duration - seconds) * 1000);
}
let sceneTimer: ReturnType<typeof setTimeout> | undefined;
function endScene() {
  clearTimeout(sceneTimer);
  if (!miniature.value) return;
  miniature.value = undefined;
  scene.value?.playScene();
  arriving.value = "";
}
async function chooseScene(visit: Visit) {
  const view = scene.value;
  if (!view) return;
  opening.value = false;
  query.value = "";
  category.value = undefined;
  openOnly.value = false;
  expanded.value = false;
  getOff();
  if (town.value !== visit.town) previousTowns.value.push(town.value);
  town.value = visit.town;
  miniature.value = visit;
  sceneTime.value = 0;
  paused.value = calm.value;
  arriving.value = info.value.name;
  remember();
  try {
    const required = [visit.town, ...(visit.nearby ?? [])];
    await Promise.all([view.loadScenes(), ...required.map(bring)]);
    if (visit.id === "transfer") await transit;
    if (miniature.value !== visit || loading.signal.aborted) return;
    if (visit.id === "transfer" && !plan.value) throw new Error("Missing timetable");
    if (!required.every(key => cities.has(key))) throw new Error("Missing town model");
    const duration = calm.value ? 0 : 1600;
    view.fly({ ...visit.view, distance: narrow.value ? visit.phone : visit.view.distance }, duration);
    const begin = () => {
      if (miniature.value !== visit) return;
      arriving.value = "";
      seekScene(calm.value ? Math.floor(visit.duration * 0.45) : 0, calm.value);
    };
    if (duration) sceneTimer = setTimeout(begin, duration);
    else begin();
  } catch {
    if (miniature.value !== visit) return;
    endScene();
    announce(tr("Could not load the scene.", "Szene konnte nicht geladen werden."));
  }
}
const arrivals = new Map<string, Promise<void>>();
const arriving = ref("");
const terrainFiles = import.meta.glob<string>("../../.cache/valley/*.bin", { query: "?url", import: "default", eager: true });
const landscapes = new Map<string, Promise<void>>();
function landscape(view: CityScene, key: string) {
  const running = landscapes.get(key);
  if (running) return running;
  const url = terrainFiles[`../../.cache/valley/distant-${key}.bin`];
  const pending = loadCity(url, loading.signal).then(city => {
    if (!loading.signal.aborted) view.addLandscape(city);
  }).catch((error: unknown) => {
    if (!loading.signal.aborted) console.error(error);
  });
  landscapes.set(key, pending);
  return pending;
}

/** Keep the departure and destination visible throughout a flight. */
function bringNearby(view: CityScene) {
  if (stop.value || opening.value || view.flying() || arriving.value) return;
  const here = view.view();
  for (const { key } of towns) {
    if (landscapes.has(key) || (cities.has(key) && here.distance < 15_000)) continue;
    if (here.distance > 15_000 || distanceToOutline(key, here.x, here.y) < here.distance * 1.5) void landscape(view, key);
  }
  if (here.distance >= valleyDistance) return;
  const route = miniature.value ? [miniature.value.town, ...(miniature.value.nearby ?? [])] : riding.value?.path.within.map(([, , place]) => timetable.value?.towns[place] ?? first.key) ?? [];
  const keep = residentTowns(here, narrow.value, cities, town.value, route);
  for (const key of keep) if (!arrivals.has(key)) void bring(key);
  if (!cities.has(town.value)) return;
  const remaining = new Map(atlases.value);
  for (const [key, city] of cities) {
    if (keep.has(key)) continue;
    view.removeTown(city);
    cities.delete(key);
    arrivals.delete(key);
    remaining.delete(key);
    if (key === first.key) pastReady = undefined;
    if (hovered.value?.town === key) hovered.value = undefined;
  }
  if (remaining.size !== atlases.value.size) {
    atlases.value = remaining;
    streets = [...cities.values()].flatMap(streetsOf);
    measureNames();
  }
}
function streetsOf(city: City) {
  const [left, north] = city.offset;
  return city.streets.map(([name, x, y, dx, dy]): Street => [name, x + left, y + north, dx, dy]);
}
/** Loads a town once and puts it on the map. */
function bring(key: string) {
  const running = arrivals.get(key);
  if (running) return running;
  const arrival = settle(key).catch((error: unknown) => {
    arrivals.delete(key);
    if (!loading.signal.aborted) console.error(error);
  });
  arrivals.set(key, arrival);
  return arrival;
}
async function settle(key: string) {
  const next = towns.find((each) => each.key === key);
  if (!next || cities.has(key)) return;
  const [city, arrived] = await Promise.all([loadCity(next.model, loading.signal), next.atlas()]);
  if (loading.signal.aborted || !scene.value) return;
  scene.value.addTown(city, arrived);
  cities.set(key, city);
  streets.push(...streetsOf(city));
  atlases.value = new Map([...atlases.value, [key, arrived]]);
  measureNames();
  showBuildings();
}

const busTags = useTemplateRef<HTMLButtonElement[]>("busTags");
const timetable = shallowRef<Timetable>();
const plan = shallowRef<Plan>();
const riding = shallowRef<Trip>();
const ride = shallowRef({ following: false, gone: false, speed: 0, stoppedAt: undefined as string | undefined, elapsed: 0, metres: 0 });
const driving = ref<string[]>([]);
const dayLines = computed(() => plan.value?.lines(town.value) ?? []);
const lines = computed(() => {
  const minute = hour.value * 60;
  return dayLines.value.map(({ name, rail, trips }) => ({
    name, rail,
    now: driving.value.filter((line) => line === name).length,
    // After the last bus of the day, the first one is next.
    next: trips.find((trip) => trip.minute > minute) ?? trips[0],
  }));
});
const departures = computed(() => {
  const here = selected.value;
  if (!here || !timetable.value || !plan.value) return [];
  const rail = here.kind === "Train station";
  const name = rail ? here.name : here.kind === "Bus stop" ? stopAt(timetable.value, here.x, here.y) : undefined;
  return name ? plan.value.departures(name, hour.value * 60, 6, rail) : [];
});

const { openOnly, statusOf, available, parser, failed: hoursFailed } = useHours(
  today, hour, () => Boolean(query.value.trim() || category.value || selected.value?.hours),
);
const availableHere = computed(() => available(places.value));
const counts = computed(() => Object.fromEntries(keys.map((key) => [key, availableHere.value.filter((p) => p.category === key).length])));
const filtering = computed(() => Boolean(query.value.trim() || category.value || openOnly.value));
const results = computed(() => (filtering.value ? searchPlaces(availableHere.value, query.value, category.value) : []));
function streetMatches(key: string) {
  if (state.value !== "ready" || !atlases.value.has(key) || category.value || openOnly.value) return [];
  return searchStreets(cities.get(key), query.value, atlases.value.get(key)?.districts);
}
const locationDot = useTemplateRef("locationDot");
const { position, pending, notice, clearNotice, locate, sortByDistance, distanceFromMe, byDistance, projectLocation } = useLocation(
  async (key) => {
    await bring(key);
    return cities.get(key);
  },
  (key, { x, y }) => {
    getOff();
    opening.value = false;
    selected.value = undefined;
    town.value = key;
    remember();
    scene.value?.fly({ x, y, distance: 620, tilt: 50 });
  },
);
watch(position, () => scene.value?.render(), { flush: "post" });
const rows = computed(() => {
  if (filtering.value) return searchRows(byDistance(results.value), streetMatches(town.value), query.value);
  return sortByDistance.value ? byDistance(places.value).slice(0, 20) : suggestions.value;
});
const resultList = useTemplateRef("resultList");
const resultMessage = computed(() => {
  if (openOnly.value && !parser.value) return hoursFailed.value
    ? tr("Opening hours unavailable", "Öffnungszeiten nicht verfügbar")
    : tr("Checking hours…", "Öffnungszeiten werden geprüft…");
  if (!filtering.value) return "";
  const count = rows.value.length;
  return count ? `${count} ${count === 1 ? tr("result", "Treffer") : tr("results", "Treffer")}`
    : tr("Nothing found. Try another word or category.", "Nichts gefunden. Versuche ein anderes Wort oder eine andere Kategorie.");
});
/** The same search in the neighbouring towns that are already here. */
const elsewhere = computed(() =>
  towns.flatMap(({ key, name }) => {
    if (!filtering.value || key === town.value) return [];
    const count = searchPlaces(available(atlases.value.get(key)?.places ?? []), query.value, category.value).length + streetMatches(key).length;
    return count ? { key, name, count } : [];
  }),
);
const shown = computed(() => {
  if (stop.value || opening.value) return new Set<Place>();
  const list = filtering.value ? results.value : places.value;
  return new Set(selected.value ? [...list, selected.value] : list);
});
const nearby = computed(() => {
  const here = selected.value;
  if (!here) return [];
  return available(allPlaces.value)
    .filter((place) => place !== here)
    .map((place) => ({ place, metres: Math.hypot(place.x - here.x, place.y - here.y) }))
    .toSorted((a, b) => a.metres - b.metres)
    .slice(0, 4);
});
const where = (place: Place) => place.address ?? (place.near && `${tr("near", "Nähe")} ${place.near}`);
const host = (url: string) => new URL(url).hostname.replace("www.", "");
const color = (place: Place) => ({ "--c": categories[place.category].color });

const widths = new Map<string, number>();
function measureNames() {
  widths.clear();
  const context = document.createElement("canvas").getContext("2d");
  if (context) context.font = '600 13px "IBM Plex Sans Variable", sans-serif';
  for (const place of allPlaces.value) {
    const name = displayName(place);
    widths.set(place.id, Math.min(230, context?.measureText(name).width ?? name.length * 7) + 48);
  }
}
watch(language, () => {
  measureNames();
  updatePins();
}, { flush: "post" });

function rank(place: Place) {
  if (place === selected.value) return -3;
  if (place === hovered.value) return -2;
  const landmark = landmarks.value.indexOf(place.id);
  if (landmark >= 0) return landmark;
  return 10 + keys.indexOf(place.category);
}

/** Writes street names along their streets once the visitor is close enough to read them. */
function updateStreets(view: CityScene) {
  // Most of these streets carry their names only since the town exists.
  const named = !stop.value || year.value >= 1960;
  const { x, y, distance } = view.view();
  const spots: { x: number; y: number }[] = [];
  const near = distance > 1500 || !named ? [] : streets.filter((street) => Math.hypot(street[1] - x, street[2] - y) < distance * 0.9);
  near.sort((a, b) => Math.hypot(a[1] - x, a[2] - y) - Math.hypot(b[1] - x, b[2] - y));
  for (const element of roadNames.value ?? []) {
    let spot: { x: number; y: number; angle: number; name: string } | undefined;
    while (near.length && !spot) {
      const [name, sx, sy, dx, dy] = near.shift() ?? ["", 0, 0, 1, 0];
      const [a, b] = [-15, 15].map((step) => view.project(sx + dx * step, sy + dy * step, 0));
      const [px, py] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      if (!a.visible || !b.visible || spots.some((other) => Math.hypot(other.x - px, (other.y - py) * 2) < 130)) continue;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      spot = { x: px, y: py, name, angle: Math.abs(angle) > Math.PI / 2 ? angle + Math.PI : angle };
      spots.push(spot);
    }
    element.hidden = !spot;
    if (!spot) continue;
    element.textContent = spot.name;
    element.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px) translate(-50%, -50%) rotate(${spot.angle.toFixed(3)}rad)`;
  }
}

/** Names the summits once the camera looks far enough up to see them. */
function updatePeaks(view: CityScene) {
  const { tilt, distance } = view.view();
  const low = tilt < 24 && distance < valleyDistance;
  const taken: number[] = [];
  peaks.value.forEach((peak, i) => {
    const name = peakNames.value?.[i];
    if (!name) return;
    const point = view.projectPeak(peak);
    name.hidden = !low || !point.visible || taken.some((x) => Math.abs(x - point.x) < 105);
    if (name.hidden) return;
    taken.push(point.x);
    name.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) translate(-50%, -100%)`;
  });
}
function updateFlag(view: CityScene) {
  const spot = stop.value?.spot;
  if (!flag.value || !spot) return;
  const point = view.project(spot.x, spot.y, 0);
  if (below.value && stop.value?.below) {
    const deep = view.projectBelow(spot.x, spot.y, stop.value.below.depth);
    below.value.hidden = !deep.visible;
    below.value.style.transform = `translate(${deep.x.toFixed(1)}px, ${deep.y.toFixed(1)}px) translate(44px, -50%)`;
  }
  flag.value.hidden = !point.visible;
  flag.value.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) translate(-50%, -100%)`;
}

/** Line numbers above the buses. The timetable decides which ones are on the road. */
function updateBuses(view: CityScene, height: number) {
  const list = view.buses();
  const names = list.map(({ trip }) => trip.line);
  if (names.join() !== driving.value.join()) driving.value = names;
  if (riding.value) {
    const { key } = riding.value;
    const bus = list.find(({ trip }) => trip.key === key);
    const following = view.following() === key;
    const speed = Math.round((bus?.speed ?? 0) * 3.6);
    // Keep animation in the scene. The panel only needs whole seconds and km/h.
    const elapsed = Math.floor((bus?.elapsed ?? 0) * 60) / 60;
    const previous = ride.value;
    if (previous.following !== following || previous.gone !== !bus || previous.speed !== speed ||
        previous.stoppedAt !== bus?.stoppedAt || previous.elapsed !== elapsed) {
      ride.value = { following, gone: !bus, speed, stoppedAt: bus?.stoppedAt, elapsed, metres: bus?.metres ?? 0 };
    }
  }
  const wanted = !miniature.value && view.view().distance < valleyDistance && !opening.value && !openOnly.value && (!filtering.value || category.value === "transport");
  // Reserve a label for the passenger’s own vehicle even on busy routes.
  const active = riding.value && list.find(bus => bus.trip === riding.value);
  const labelled = active ? [active, ...list.filter(bus => bus !== active)] : list;
  busTags.value?.forEach((tag, i) => {
    const bus = wanted ? labelled[i] : undefined;
    const point = bus && view.project(bus.x, bus.y, 0);
    tag.hidden = !point?.visible;
    if (!bus || !point?.visible) return;
    tag.dataset.trip = bus.trip.key;
    tag.classList.toggle("on", bus.trip === riding.value);
    tag.classList.toggle("rail", bus.trip.rail);
    tag.classList.toggle("express", isExpress(bus.trip.line));
    if (tag.textContent !== bus.trip.line) tag.textContent = bus.trip.line;
    const aboveRoof = bus === active && !bus.trip.rail ? height * 5 / point.distance : 0;
    const lift = Math.min(46, 9000 / point.distance) + aboveRoof;
    tag.style.transform = `translate(${point.x.toFixed(1)}px, ${(point.y - lift).toFixed(1)}px) translate(-50%, -100%)`;
  });
}
function board(trip: Trip | undefined) {
  endScene();
  if (!trip) return;
  opening.value = false;
  selected.value = category.value = undefined;
  openOnly.value = false;
  query.value = "";
  inspection.value = undefined;
  riding.value = trip;
  boardedAt = rideLink(trip, today.value, hour.value);
  expanded.value = false;
  remember();
  // The bus may cross into a town that is not here yet.
  for (const [, , place] of trip.path.within) void bring(timetable.value?.towns[place] ?? first.key);
  scene.value?.follow(trip.key);
}
function boardTag(event: MouseEvent) {
  if (!(event.currentTarget instanceof HTMLElement)) return;
  const { trip } = event.currentTarget.dataset;
  board(timetable.value?.trips.find((each) => each.key === trip));
}
/** Boards a bus of a line. Pressed again, it takes the next one. With none on the road, the clock moves to the next trip. */
function boardLine({ name, next }: { name: string; next: { trip: Trip; minute: number } }) {
  const running = (scene.value?.buses() ?? []).filter(({ trip }) => trip.line === name);
  if (running.length) {
    const current = running.findIndex(({ trip }) => trip === riding.value);
    board(running[(current + 1) % running.length].trip);
    return;
  }
  setHour(((next.minute + 0.3) / 60) % 24);
  void nextTick(() => board(next.trip));
}
function getOff() {
  endScene();
  inspection.value = undefined;
  riding.value = undefined;
  scene.value?.follow(undefined);
}

function updatePins() {
  const view = scene.value;
  if (!view || !root.value) return;
  const { clientWidth, clientHeight } = root.value;
  const obstacles = [...root.value.querySelectorAll(":scope > :is(.panel, .tools, .credits, .clock, .status)")]
    .map(element => element.getBoundingClientRect())
    .filter(box => box.width && box.height);
  if (!choice && !saver.value && struggling(performance.now(), view.flying() && !document.hidden)) saver.value = true;
  if (miniature.value && !paused.value && !arriving.value) {
    sceneTime.value = Math.min(miniature.value.duration, Math.floor((performance.now() - started) / 1000));
  }
  const camera = view.view();
  townMenu.value?.update(camera);
  const { heading: turn, distance } = camera;
  heading.value = turn;
  updateStreets(view);
  updatePeaks(view);
  updateFlag(view);
  updateBuses(view, clientHeight);
  projectLocation(view, locationDot.value);
  // The panel follows the camera from town to town.
  const here = view.townHere();
  if (here && !miniature.value && !arriving.value && !stop.value && distance < valleyDistance) {
    // Older models already contain some of the adjacent forest and floodplain.
    const inside = distanceToOutline(town.value, camera.x, camera.y) === 0;
    if (!inside) town.value = [...cities].find(([, city]) => city === here)?.[0] ?? town.value;
  }
  bringNearby(view);
  const close = new Set(nearby.value.map(({ place }) => place));
  const spoken = (place: Place) =>
    place === selected.value || place === hovered.value || close.has(place) || filtering.value;
  // Every place that fits shows its icon. Names wait for landmarks, a search or a closer look.
  const quiet = (place: Place) => Boolean(selected.value) && !spoken(place);
  const nameless = (place: Place) => !spoken(place) && distance > 2600 && !landmarks.value.includes(place.id);
  // Vue does not keep these elements in the order of the list, so each one carries its place.
  const markers = (pins.value ?? []).flatMap((pin) => {
    const place = placeById.value.get(pin.dataset.id ?? "");
    if (!place) return [];
    const point = view.project(place.x, place.y, place.top + 1);
    const visible = !miniature.value && distance < valleyDistance && point.visible && shown.value.has(place) &&
      !(ride.value.following && riding.value && !riding.value.rail && distance < 80);
    pin.hidden = !visible;
    if (!visible) return [];
    const chosen = place === selected.value;
    if (chosen && pin.dataset.state !== "label") pin.dataset.state = "label";
    return [{
      pin, x: point.x, y: point.y - 12, z: point.distance, selected: chosen,
      width: chosen ? pin.offsetWidth : widths.get(place.id) ?? 100,
      height: chosen ? pin.offsetHeight : 30,
      rank: rank(place), quiet: quiet(place), nameless: nameless(place),
      named: !filtering.value && landmarks.value.includes(place.id),
    }];
  });
  declutter(markers, clientWidth, clientHeight, obstacles).forEach(({ mode, x, y, flip }, i) => {
    const { pin, z, selected: chosen } = markers[i];
    if (pin.dataset.state !== mode) pin.dataset.state = mode;
    pin.classList.toggle("flip", flip);
    if (chosen) pin.style.setProperty("--stem", `${markers[i].x - x}px`);
    pin.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    pin.style.zIndex = chosen ? "50000" : String((mode === "dot" ? 0 : 20000) + Math.max(0, 19000 - Math.round(z)));
  });
  names.value?.forEach((name) => {
    const district = districts.value[Number(name.dataset.n)];
    if (!district) return;
    const point = view.project(district.x, district.y, district.ground + 60);
    const reach = { town: [1800, 40000], suburb: [1500, 12000], village: [900, 9000], water: [500, 9000] }[district.size] ?? [600, 4500];
    name.hidden = distance >= valleyDistance || !point.visible || distance < reach[0] || distance > reach[1];
    name.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) translate(-50%, -50%)`;
  });
}

function showBuildings() {
  const list = inspection.value ? [] : selected.value ? [selected.value] : results.value;
  const colors = new Map<City, Map<number, string>>();
  const tint = (key: string, building: number | undefined, color: string) => {
    const city = cities.get(key);
    if (!city || building === undefined) return;
    const tints = colors.get(city) ?? new Map<number, string>();
    colors.set(city, tints.set(building, color));
  };
  for (const place of list) tint(place.town, place.building, categories[place.category].color);
  if (inspection.value) tint(inspection.value.town, inspection.value.building, "#ffd166");
  tint(first.key, stop.value?.building, "#ffb347");
  scene.value?.highlight(colors, selected.value || inspection.value ? 0.3 : Number(filtering.value) * 0.7);
}
/** Gelting lies four kilometres west. A lone shop there should not shrink the map of the town. */
function core(list: Place[]) {
  const middle = list.filter((place) => place.town !== "geretsried" || place.x > -1500);
  return middle.length ? middle : list;
}
function frame(list: Place[]) {
  const view = scene.value;
  if (!list.length || !view || !root.value || !panel.value) return;
  const { heading } = home();
  const turn = (heading * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  // Measure the group along the screen: across, and away from the viewer.
  const across = core(list).map((p) => p.x * cos - p.y * sin);
  const away = core(list).map((p) => p.x * sin + p.y * cos);
  const [left, right, low, high] = [Math.min(...across), Math.max(...across), Math.min(...away), Math.max(...away)];
  const [u, v] = [(left + right) / 2, (low + high) / 2];
  const { clientWidth, clientHeight } = root.value;
  const free = narrow.value
    ? { width: clientWidth - 120, height: clientHeight - panel.value.offsetHeight - 90 }
    : { width: clientWidth - panel.value.offsetWidth - 220, height: clientHeight - 160 };
  const tilt = 46;
  const reach = Math.max((right - left) / free.width, ((high - low) * Math.sin((tilt * Math.PI) / 180)) / free.height);
  view.fly({
    x: u * cos + v * sin,
    y: v * cos - u * sin,
    distance: Math.min(9000, Math.max(650, reach * clientHeight * 1.6)),
    tilt,
    heading,
  });
}
const { share, announce, feedback } = useShare();
let boardedAt: ReturnType<typeof rideLink> | undefined;
function selection() {
  const trip = riding.value;
  const snapshot = trip && (ride.value.gone ? boardedAt : rideLink(trip, today.value, hour.value));
  return {
    town: selected.value?.town ?? town.value,
    lang: language.value,
    place: selected.value?.id,
    category: category.value,
    open: openOnly.value ? "1" : undefined,
    story: stop.value?.id,
    ride: snapshot?.ride,
    at: snapshot?.at,
  };
}
function shareSelection() {
  const title = selected.value ? displayName(selected.value)
    : riding.value ? `${riding.value.line} → ${riding.value.to}` : document.title;
  void share(selection(), title);
}
function remember() {
  // A choice made while downloading supersedes the original deep link.
  linkedPlace = "";
  linkedRide = undefined;
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(selection())) {
    if (value && !(key === "town" && value === first.key)) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(history.state, "", url);
}
function select(place: Place) {
  opening.value = false;
  getOff();
  town.value = place.town;
  selected.value = place;
  search.value?.blur();
  remember();
  scene.value?.fly({ x: place.x, y: place.y, distance: 460, tilt: 36 });
  void nextTick(() => {
    panel.value?.scrollTo({ top: 0 });
    title.value?.focus({ preventScroll: true });
  });
}
// Only explicit town choices belong in the trail. Panning and bus rides
// can cross the same boundary repeatedly.
const previousTowns = ref<string[]>([]);
const hasDetail = computed(() => Boolean(miniature.value || inspection.value || riding.value || selected.value || filtering.value));
const canGoBack = computed(() => Boolean(stop.value) || hasDetail.value || previousTowns.value.length > 0 || town.value !== first.key);
function headerBack() {
  if (stop.value) return leave();
  if (hasDetail.value) return back();
  void travel(previousTowns.value.pop() ?? first.key, false);
  void nextTick(() => {
    if (!canGoBack.value) panel.value?.querySelector("select")?.focus({ preventScroll: true });
  });
}

/** Travels to another town. A search or category stays on, so the same question gets the answer over there. */
async function travel(key: string, record = true) {
  if (record && town.value !== key) previousTowns.value.push(town.value);
  getOff();
  selected.value = undefined;
  town.value = key;
  remember();
  arriving.value = cities.has(key) || (!scene.value && key === first.key) ? "" : info.value.name;
  if (!scene.value) return;
  await bring(key);
  // Only the latest destination can clear the pending arrival.
  if (town.value !== key) return;
  arriving.value = "";
  if (!cities.has(key)) return;
  if (results.value.length) frame(results.value);
  else scene.value.fly(home(), 3200);
}
watch(filtering, value => { if (value) endScene(); });
watch(parser, () => {
  if (openOnly.value && !selected.value) frame(results.value);
});
function toggleOpen() {
  endScene();
  opening.value = false;
  openOnly.value = !openOnly.value;
  remember();
  if (filtering.value) frame(results.value);
  else scene.value?.fly(home());
}
function choose(key: Category) {
  getOff();
  selected.value = undefined;
  query.value = "";
  category.value = category.value === key ? undefined : key;
  remember();
  if (filtering.value) frame(results.value);
  else scene.value?.fly(home());
}
function restoreFocus(selector: string) {
  const button = panel.value?.querySelector<HTMLButtonElement>(selector);
  if (button?.getClientRects().length) button.focus();
  else if (narrow.value && !expanded.value) sheetHandle.value?.focus();
  else search.value?.focus();
}
function back() {
  if (miniature.value) return endScene();
  if (inspection.value) {
    inspection.value = undefined;
    expanded.value = filtering.value;
    canvas.value?.focus({ preventScroll: true });
  } else if (riding.value) {
    const line = riding.value.line;
    getOff();
    void nextTick(() => restoreFocus(`[data-line="${CSS.escape(line)}"]`));
    scene.value?.fly(home());
  } else if (selected.value) {
    const id = selected.value.id;
    selected.value = undefined;
    void nextTick(() => restoreFocus(`[data-result="${CSS.escape(id)}"]`));
    if (results.value.length) frame(results.value);
  } else {
    if (resultList.value?.contains(document.activeElement)) search.value?.focus();
    query.value = "";
    category.value = undefined;
    openOnly.value = false;
    scene.value?.fly(home());
  }
  remember();
}

let growth = 0;
/** Runs the years while the text is read: quickly to the first one, then at an even pace to the last. */
function moveYears([from, to]: [number, number], reading: number) {
  cancelAnimationFrame(growth);
  if (calm.value) {
    year.value = to;
    return;
  }
  const [origin, start] = [Math.max(1930, year.value), performance.now()];
  const first = Math.max(1930, from);
  const step = (now: number) => {
    const arriving = Math.min(1, Math.max(0, (now - start) / (flightTime * 0.7)));
    const growing = Math.min(1, Math.max(0, (now - start - flightTime * 0.8) / (reading * 0.75)));
    if (arriving < 1) year.value = origin + (first - origin) * arriving;
    else year.value = from + (to - from) * growing;
    if (growing < 1) growth = requestAnimationFrame(step);
  };
  growth = requestAnimationFrame(step);
}
let pastReady: Promise<void> | undefined;
/** The past is a separate download, for visitors who press play. */
function addHistory(view: CityScene) {
  const city = cities.get(first.key);
  if (!city) return;
  pastReady ??= loadPast(historyUrl, loading.signal).then((data) => {
    if (loading.signal.aborted || cities.get(first.key) !== city) return;
    view.addPast(city, data);
    view.setYear(year.value);
  }, (error: unknown) => {
    if (cities.get(first.key) === city) pastReady = undefined;
    if (!loading.signal.aborted) console.error(error);
  });
}
function setYear(value: number) {
  cancelAnimationFrame(growth);
  playing.value = false;
  year.value = value;
}
function visit(index: number) {
  getOff();
  town.value = first.key;
  story.value = index;
  selected.value = category.value = undefined;
  openOnly.value = false;
  query.value = "";
  remember();
  const { view, light, years } = stops[index];
  if (scene.value) addHistory(scene.value);
  const { rise, set } = daylight(today.value);
  // On a phone the panel covers the lower half, so the camera looks higher to keep the Alps in sight.
  const phone = view.depth
    ? { x: -900, distance: view.distance * 1.75, depth: view.depth - 550 }
    : { distance: view.distance * 1.3, tilt: view.tilt < 12 ? 5 : view.tilt };
  scene.value?.fly(narrow.value ? { ...view, ...phone } : view, flightTime);
  scene.value?.drift(0.8);
  moveSun(rise + (set - rise) * light);
  moveYears(years, readingTime(stops[index]));
  void nextTick(() => panel.value?.scrollTo({ top: 0 }));
}
function play() {
  playing.value = !calm.value;
  visit(0);
}
function leave() {
  story.value = undefined;
  void nextTick(() => restoreFocus(".teaser"));
  playing.value = false;
  remember();
  scene.value?.drift(0);
  scene.value?.fly(home(), 2600);
  moveSun();
  moveYears([present, present], 1000);
}
function chooseResult(row: Place | StreetResult) {
  if ("id" in row) return select(row);
  opening.value = false;
  query.value = "";
  expanded.value = false;
  remember();
  if (row.district) scene.value?.fly({ x: row.x, y: row.y, distance: 1500, tilt: 38 });
  else scene.value?.fly({ x: row.x, y: row.y, distance: 420, tilt: 42 });
  canvas.value?.focus({ preventScroll: true });
}

function searchFirst(event: KeyboardEvent) {
  if (!event.isComposing && query.value.trim() && rows.value[0]) chooseResult(rows.value[0]);
}

// Move native focus so screen readers announce the same buttons as Tab does.
function moveResult(event: KeyboardEvent) {
  if (event.isComposing || !filtering.value || !resultList.value) return;
  const buttons = Array.from(resultList.value.querySelectorAll("button"));
  if (!buttons.length) return;
  event.preventDefault();
  const current = buttons.findIndex((button) => button === event.target);
  const next = event.key === "ArrowDown" ? current + 1 : current === -1 ? buttons.length - 1 : current - 1;
  (buttons[next] ?? search.value)?.focus();
}

watch(query, (text) => {
  if (!text.trim()) return;
  getOff();
  selected.value = undefined;
  remember();
});
watch([results, selected, inspection, stop], showBuildings);
watch([info, language], ([{ name }]) => setPageLanguage(name), { immediate: true });
// Move the camera once typing pauses, not on every letter.
watch(refDebounced(query, 450), (text) => {
  if (text.trim() && !selected.value && !inspection.value) frame(results.value);
});
watch([shown, hovered, peaks], () => scene.value?.render());
watch(year, (value) => scene.value?.setYear(value >= present ? 9999 : value));
watch(today, (date) => {
  scene.value?.setDay(date);
  if (!timetable.value) return;
  plan.value = createPlan(timetable.value, date);
  scene.value?.setPlan(plan.value);
});
watch(hour, (value) => {
  scene.value?.setHour(value);
  if (!miniature.value) scene.value?.setSun(sunAt(atHour(today.value, value)));
});

const tap = buildingTap();
function beginTap(event: PointerEvent) {
  playing.value = opening.value = false;
  // Dragging a pin forwards a synthetic pointerdown for map controls only.
  if (event.isTrusted) tap.down(event);
  else tap.cancel();
}
function inspect(event?: PointerEvent) {
  if (clean.value || stop.value || (event && !tap.up(event))) return;
  const hit = scene.value?.pickBuilding(event);
  if (!hit) return;
  const key = [...cities].find(([, city]) => city === hit.city)?.[0];
  if (!key) return;
  const building = inspectBuilding(key, hit, allPlaces.value, streets);
  if (building.inside.length === 1) return select(building.inside[0]);
  getOff();
  opening.value = false;
  selected.value = undefined;
  town.value = key;
  inspection.value = building;
  expanded.value = true;
  remember();
  scene.value?.fly({ x: hit.x, y: hit.y, distance: Math.min(350, scene.value.view().distance), tilt: 42 });
  void nextTick(() => {
    panel.value?.scrollTo({ top: 0 });
    buildingTitle.value?.focus({ preventScroll: true });
  });
}

// Pins cover much of the map, so a scroll or drag that starts on one has to move the map underneath.
let press: PointerEvent | undefined;
function passWheel(event: WheelEvent) {
  event.preventDefault();
  canvas.value?.dispatchEvent(new WheelEvent("wheel", event));
}
function passDrag(event: PointerEvent) {
  if (press?.pointerId !== event.pointerId) return;
  if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < 6) return;
  // The map captures the pointer from here on, so letting go does not click the pin.
  canvas.value?.dispatchEvent(new PointerEvent("pointerdown", press));
  press = undefined;
}

let linkedPlace = "";
let linkedRide: URLSearchParams | undefined;
async function restoreRide(view: CityScene, params: URLSearchParams) {
  const feed = timetable.value;
  const match = feed && resolveRide(feed, params);
  if (!feed || !match) {
    announce(tr("This ride is unavailable in the current timetable.", "Diese Fahrt ist im aktuellen Fahrplan nicht verfügbar."));
    remember();
    return;
  }
  await Promise.all(match.trip.path.within.map(([, , n]) => bring(feed.towns[n])));
  if (loading.signal.aborted || linkedRide !== params) return;
  today.value = match.day;
  setHour(match.hour);
  await nextTick();
  // Refresh the visible vehicles even when the shared hour equals the current clock.
  view.setHour(match.hour);
  board(match.trip);
}
const loading = new AbortController();
function mapKey(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (["+", "=", "-"].includes(event.key)) {
    event.preventDefault();
    scene.value?.zoom(event.key === "-" ? 2.2 : 0.45);
  }
  if (event.key.startsWith("Arrow")) playing.value = opening.value = false;
}
const mapMessage = computed(() => {
  const name = info.value.name;
  if (state.value === "failed") return tr("The 3D view could not start here. Search still works.", "Die 3D-Ansicht konnte nicht gestartet werden. Die Suche funktioniert weiterhin.");
  if (state.value === "loading" || arriving.value) {
    if (arriving.value === "the whole valley") return tr("Loading the whole valley…", "Das ganze Tal wird geladen…");
    return tr(`Loading ${name}…`, `${name} wird geladen…`);
  }
  return tr(`Map of ${name} ready.`, `Karte von ${name} bereit.`);
});
const downloaded = ref(0);
const total = ref(0);
function progress(bytes: number, size: number) {
  downloaded.value = bytes;
  total.value = size;
}
async function addDetails(view: CityScene, city: City) {
  try {
    const data = await loadDetails(detailsUrl, loading.signal);
    if (loading.signal.aborted || cities.get(first.key) !== city) return;
    refineCity(city, data);
    view.refine(city);
    showBuildings();
  } catch (error) {
    if (!loading.signal.aborted) console.error(error);
  }
}
async function start() {
  if (!canvas.value || !root.value) return;
  try {
    // Three.js and the city load together, after the panel is already usable.
    const [{ createScene }, city] = await Promise.all([import("./scene"), loadCity(landscapeUrl, loading.signal, progress)]);
    if (loading.signal.aborted) return;
    const view = createScene(canvas.value, city, firstAtlas, updatePins, saver.value);
    scene.value = view;
    cities.set(first.key, city);
    arrivals.set(first.key, Promise.resolve());
    streets = [...city.streets];
    measureNames();
    resize();
    if (liveClock.value) returnToNow();
    view.setSun(sunAt(atHour(today.value, hour.value)));
    view.setHour(hour.value);
    view.setDay(today.value);
    void addMountains(view);
    transit = addBuses(view);
    void addDetails(view, city);
    const linked = selected.value || filtering.value || linkedRide;
    // The first look goes south along the Isar to the Alps. Then the camera rises over the town.
    view.fly(linked ? home() : { x: 1000, y: -300, distance: 2300, tilt: 8, heading: 188 }, 0);
    showBuildings();
    state.value = "ready";
    // Let the first interactive frame paint before loading the miniature world.
    requestAnimationFrame(() => {
      if (!loading.signal.aborted) void view.loadScenes().catch(error => console.error(error));
    });
    // A link can lead straight into another town.
    if (arriving.value) await bring(town.value);
    if (linkedRide) await transit;
    if (linkedPlace) selected.value = findPlace(linkedPlace);
    if (story.value !== undefined) visit(story.value);
    else if (selected.value) select(selected.value);
    else if (linkedRide) await restoreRide(view, linkedRide);
    else if (filtering.value) frame(results.value);
    else if (arriving.value) view.fly(home(), 3200);
    else {
      opening.value = !calm.value;
      setTimeout(() => (opening.value = false), 3600);
      view.fly(home(), 6000);
    }
    // The flight is on its way, so the panel no longer jumps back to the town below the camera.
    arriving.value = "";
  } catch (error) {
    if (loading.signal.aborted) return;
    console.error(error);
    state.value = "failed";
  }
}
/** Frame the entire valley without constructing every building and tree. */
async function showValley() {
  const view = scene.value;
  if (!view) return;
  getOff();
  selected.value = category.value = undefined;
  openOnly.value = false;
  query.value = "";
  arriving.value = "the whole valley";
  await Promise.all(towns.map(({ key }) => landscape(view, key)));
  if (arriving.value !== "the whole valley" || loading.signal.aborted) return;
  arriving.value = "";
  remember();
  view.showValley();
}
/** The map works without its backdrop, so a failed download only leaves the horizon empty. */
async function addMountains(view: CityScene) {
  try {
    const alps = await loadAlps(alpsUrl, loading.signal);
    view.addAlps(alps, today.value);
    peaks.value = alps.peaks;
  } catch (error) {
    if (!loading.signal.aborted) console.error(error);
  }
}
async function addBuses(view: CityScene) {
  try {
    timetable.value = await loadTimetable(busesUrl, loading.signal);
    plan.value = createPlan(timetable.value, today.value);
    view.setPlan(plan.value);
  } catch (error) {
    if (!loading.signal.aborted) console.error(error);
  }
}
function resize() {
  if (!root.value || !panel.value) return;
  root.value.style.setProperty("--sheet-space", narrow.value ? `${panel.value.offsetHeight}px` : "0px");
  scene.value?.resize(root.value.clientWidth, root.value.clientHeight);
  scene.value?.setInset(
    clean.value ? { left: 0, bottom: 0 } : narrow.value ? { left: 0, bottom: panel.value.offsetHeight } : { left: panel.value.offsetWidth + 16, bottom: 0 },
  );
}
useResizeObserver([root, panel], resize);
watch(clean, (hidden) => {
  if (hidden) playing.value = false;
  resize();
  viewToggle.value?.focus({ preventScroll: true });
}, { flush: "post" });
watch(clockOpen, () => scene.value?.render(), { flush: "post" });
useEventListener("keydown", (event) => {
  if (event.defaultPrevented || (event.target instanceof Element && event.target.closest("dialog[open]"))) return;
  if (event.key === "Escape" && clean.value) {
    clean.value = false;
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (event.key.toLowerCase() === "h" && !event.repeat && state.value === "ready" &&
      !(event.target instanceof HTMLElement && event.target.matches("input, select, textarea, [contenteditable]"))) {
    clean.value = !clean.value;
    return;
  }
  if (clean.value) return;
  if (event.key === "Escape") {
    if (narrow.value && expanded.value && !stop.value) {
      expanded.value = false;
      sheetHandle.value?.focus();
    } else (stop.value ? leave : back)();
  }
  if (event.key === "/" && !(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
    expanded.value = true;
    void nextTick(() => search.value?.focus());
  }
});
onMounted(() => {
  const params = new URLSearchParams(location.search);
  const key = params.get("category");
  category.value = keys.find((k) => k === key);
  openOnly.value = params.get("open") === "1";
  expanded.value = filtering.value;
  linkedPlace = params.get("place") ?? "";
  if (params.has("ride")) linkedRide = params;
  selected.value = findPlace(linkedPlace);
  const wanted = params.get("town") ?? "";
  town.value = linkedPlace ? townOf(linkedPlace).key : (towns.find((each) => each.key === wanted)?.key ?? town.value);
  if (town.value !== first.key) arriving.value = info.value.name;
  const chapter = stops.findIndex((each) => each.id === params.get("story"));
  if (chapter >= 0) story.value = chapter;
  void start();
});
onBeforeUnmount(() => {
  clearTimeout(sceneTimer);
  loading.abort();
  cancelAnimationFrame(growth);
  scene.value?.dispose();
});
</script>

<template>
  <div ref="root" class="city-map" :class="{ clean }">
    <p class="sr-only" role="status" aria-atomic="true">{{ mapMessage }}</p>
    <canvas ref="canvas" role="application" :tabindex="state === 'ready' ? 0 : -1" :aria-label="tr(`3D map of ${info.name}. Arrow keys move the map.`, `3D-Karte von ${info.name}. Mit den Pfeiltasten die Karte bewegen.`)" :class="{ ready: state === 'ready' }" @dblclick="scene?.zoom(0.45)" @pointerdown="beginTap"
      @pointermove="tap.move" @pointercancel="tap.cancel" @pointerup="inspect" @keydown.enter.prevent="inspect()"
      @keydown="mapKey"
      :aria-description="tr('Shift and arrows rotate or tilt. Plus and minus zoom. Enter inspects the centre. Slash opens search.', 'Umschalt und Pfeiltasten drehen oder neigen die Karte. Plus und Minus zoomen. Eingabe erkundet die Mitte. Schrägstrich öffnet die Suche.')" />
    <div v-if="!miniature && weather && (weather.conditions === 'snow' || weather.conditions === 'rain')" aria-hidden="true"
      class="precipitation" :class="[weather.conditions, { still: saver }]" />
    <!-- The panel lists the same places for keyboards and screen readers. -->
    <div
      class="markers"
      aria-hidden="true"
      @wheel="passWheel"
      @pointerdown="press = $event"
      @pointermove="passDrag"
      @pointerup="press = undefined"
      @pointercancel="press = undefined"
    >
      <span v-if="position && !stop" ref="locationDot" class="location-dot" hidden />
      <span v-for="n in 40" :key="n" ref="roadNames" class="road" hidden />
      <span v-for="peak in peaks" :key="peak[0]" ref="peakNames" class="peak" hidden>{{ peak[0] }}<small>{{ peak[1] }} m</small></span>
      <button v-for="n in 30" :key="n" ref="busTags" class="bus" tabindex="-1" hidden @click="boardTag" />
      <span v-if="stop?.spot" ref="flag" class="flag">{{ stop.when }}</span>
      <span v-if="stop?.below" ref="below" class="below">{{ stop.below.text }}</span>
      <span v-for="(district, n) in districts" :key="n" ref="names" :data-n="n" class="district" :class="district.size" hidden @click="scene?.fly({ x: district.x, y: district.y, distance: 1500, tilt: 38 })">{{ district.name }}</span>
      <button
        v-for="place in places"
        :key="place.id"
        ref="pins"
        :data-id="place.id"
        class="pin"
        :class="{ on: place === selected }"
        :style="color(place)"
        tabindex="-1"
        hidden
        @click="select(place)"
        @pointerenter="hovered = place"
        @pointerleave="hovered = undefined"
      >
        <i><CityIcon :name="place.category" /></i><b>{{ displayName(place) }}</b>
      </button>
    </div>

    <section ref="panel" class="panel" :class="{ compact: narrow && !expanded && !stop, preview: selected || riding }" :aria-label="tr('Find a place', 'Ort suchen')">
      <SheetHandle v-if="narrow && !stop" ref="sheetHandle" v-model="expanded" />
      <header>
        <button v-if="canGoBack" class="icon" :aria-label="tr('Back', 'Zurück')" @click="headerBack"><CityIcon name="back" /></button>
        <div>
          <h1>{{ info.name }}</h1>
          <p>{{ town === first.key ? tr("My town in 3D", "Meine Stadt in 3D") : tr("Next door in 3D", "Nachbarort in 3D") }}<template v-if="places.length"> · {{ places.length }} {{ places.length === 1 ? tr("place", "Ort") : tr("places", "Orte") }}</template></p>
        </div>
        <button class="icon language" :aria-label="tr('Switch to German', 'Auf Englisch wechseln')"
          :title="tr('Deutsch', 'English')" @click="language = language === 'en' ? 'de' : 'en'">
          {{ tr("DE", "EN") }}
        </button>
      </header>
      <StoryTour v-if="story !== undefined" v-model:playing="playing" :index="story" :flight="flightTime" @visit="visit" @leave="leave" />
      <template v-else>
      <div class="towns">
        <TownMenu ref="townMenu" :towns="towns" :current="town" @travel="travel" />
        <button :aria-label="tr('Whole valley', 'Ganzes Tal')" :title="tr('Whole valley', 'Ganzes Tal')" @click="showValley"><CityIcon name="valley" /></button>
      </div>
      <label class="search">
        <CityIcon name="search" />
        <input
          ref="search"
          v-model="query"
          aria-keyshortcuts="/"
          :aria-controls="resultList ? 'map-results' : undefined"
          @focus="expanded = true"
          type="text"
          autocomplete="off"
          :placeholder="tr('Schwimmbad, gym, Apotheke…', 'Schwimmbad, Fitness, Apotheke…')"
          :aria-label="tr('Search places', 'Orte suchen')"
          @keydown.enter="searchFirst"
          @keydown.up="moveResult"
          @keydown.down="moveResult"
        />
        <button v-if="query" :aria-label="tr('Clear search', 'Suche löschen')" @click="query = ''; search?.focus()"><CityIcon name="close" /></button>
      </label>

      <Miniatures v-if="!riding && !inspection && !selected && !filtering" :active="miniature"
        :time="sceneTime" :paused="paused" @seek="seekScene"
        :busy="state !== 'ready' || !!arriving" @choose="chooseScene" @end="endScene" />

      <BusRide v-if="riding" :trip="riding" :minute="hour * 60" v-bind="ride" @leave="back" @follow="board(riding)">
        <BusLines :lines="lines" :current="riding.line" @board="boardLine" />
      </BusRide>
      <article v-else-if="inspection" class="details" style="--c: #ffd166">
        <button class="return" @click="back"><CityIcon name="back" />{{ tr("Back to map", "Zurück zur Karte") }}</button>
        <div class="lead">
          <i class="badge"><CityIcon name="city" /></i>
          <div>
            <h2 ref="buildingTitle" tabindex="-1">{{ tr("In this building", "In diesem Gebäude") }}</h2>
            <p v-if="inspection.nearest">{{ tr("Near", "Nähe") }} {{ inspection.nearest }}</p>
          </div>
        </div>
        <ul v-if="inspection.inside.length" class="list">
          <li v-for="place in inspection.inside" :key="place.id">
            <button :style="color(place)" @click="select(place)">
              <i class="badge"><CityIcon :name="place.category" /></i>
              <span><b>{{ displayName(place) }}</b><small>{{ kindLabel(place.kind) }}</small></span>
            </button>
          </li>
        </ul>
        <p v-else class="note">{{ tr("No places listed in this building.", "Für dieses Gebäude sind keine Orte eingetragen.") }}</p>
      </article>
      <article v-else-if="selected" class="details" :style="color(selected)">
        <button class="return" @click="back"><CityIcon name="back" />{{ filtering ? tr("Results", "Ergebnisse") : tr("Overview", "Übersicht") }}</button>
        <div class="lead">
          <i class="badge"><CityIcon :name="selected.category" /></i>
          <div>
            <h2 ref="title" tabindex="-1">{{ displayName(selected) }}</h2>
            <p>{{ kindLabel(selected.kind) }}</p>
          </div>
        </div>
        <ul class="facts">
          <li v-if="where(selected)"><CityIcon name="pin" />{{ where(selected) }}</li>
          <li>
            <CityIcon name="clock" />
            <span>
              <strong :class="{ 'is-open': statusOf(selected).open }">{{ statusOf(selected).text }}</strong>
              <span v-for="rule in openingHours(selected.hours ?? '')" :key="rule">{{ rule }}</span>
            </span>
          </li>
          <li v-if="selected.phone"><CityIcon name="phone" /><a :href="`tel:${selected.phone.replaceAll(/[^+\d]/g, '')}`">{{ selected.phone }}</a></li>
          <li v-if="selected.website">
            <CityIcon name="globe" /><a :href="selected.website" target="_blank" rel="noopener noreferrer">{{ host(selected.website) }}</a>
          </li>
        </ul>
        <div class="actions">
          <a class="primary" :href="`https://www.google.com/maps/dir/?api=1&destination=${selected.lat},${selected.lon}`" target="_blank" rel="noopener noreferrer"><CityIcon name="route" />{{ tr("Directions", "Route") }}</a>
          <a :href="`https://www.openstreetmap.org/${selected.osm}`" target="_blank" rel="noopener noreferrer"><CityIcon name="external" />OpenStreetMap</a>
        </div>
        <PlaceSource :place="selected" />
        <template v-if="departures.length">
          <h3>{{ selected.kind === "Train station" ? tr("Next trains", "Nächste Züge") : tr("Next buses", "Nächste Busse") }}</h3>
          <p class="note">{{ tr("Scheduled departures, without delays.", "Planmäßige Abfahrten ohne Verspätungen.") }}</p>
          <ul class="calls">
            <li v-for="{ trip, minute } in departures" :key="trip.key"><time>{{ clock(minute / 60) }}</time><b class="line" :class="{ express: isExpress(trip.line), rail: trip.rail }">{{ trip.line }}</b>{{ trip.to }}</li>
          </ul>
        </template>
        <h3>{{ tr("Nearby", "In der Nähe") }}</h3>
        <ul class="list">
          <li v-for="{ place, metres } in nearby" :key="place.id">
            <button :style="color(place)" @click="select(place)">
              <i class="badge"><CityIcon :name="place.category" /></i>
              <span><b>{{ displayName(place) }}</b><small>{{ kindLabel(place.kind) }}</small></span>
              <small>{{ Math.round(metres / 10) * 10 }} m</small>
            </button>
          </li>
        </ul>
      </article>

      <template v-else>
        <div class="chips" role="group" :aria-label="tr('Categories', 'Kategorien')">
          <button style="--c: #6ddf7c" :aria-pressed="openOnly" @click="toggleOpen">
            <CityIcon name="clock" />{{ tr("Open now", "Jetzt geöffnet") }}
          </button>
          <button v-for="key in keys" :key="key" :style="{ '--c': categories[key].color }" :aria-pressed="category === key" @click="choose(key)">
            <CityIcon :name="key" />{{ tr(categories[key].label, categories[key].german) }}<small>{{ counts[key] }}</small>
          </button>
        </div>
        <button v-if="position" class="distance-sort" :aria-pressed="sortByDistance" @click="sortByDistance = !sortByDistance">
          <CityIcon name="locate" />{{ tr("Nearest to me", "In meiner Nähe") }}
        </button>
        <p :class="resultMessage ? 'count' : 'sr-only'" role="status" aria-atomic="true">{{ resultMessage }}</p>
        <p v-if="elsewhere.length" class="elsewhere">
          <button v-for="each in elsewhere" :key="each.key" @click="travel(each.key)">{{ each.count }} in {{ each.name }}</button>
        </p>
        <template v-if="!filtering && !sortByDistance">
          <button v-if="town === first.key" class="teaser" @click="play">
            <i class="badge"><CityIcon name="start" /></i>
            <span><b>{{ tr("Play the story of Geretsried", "Die Geschichte von Geretsried starten") }}</b><small>{{ tr("1083 to today", "1083 bis heute") }} · {{ stops.length }} {{ tr("stops", "Stationen") }} · {{ minutes }} min</small></span>
          </button>
          <h3 v-if="lines.length">{{ tr("Ride along", "Mitfahren") }} · {{ driving.length }} {{ tr("in service", "unterwegs") }}</h3>
          <BusLines v-if="lines.length" :lines="lines" @board="boardLine" />
          <h3 v-if="suggestions.length">{{ tr("Start here", "Hier starten") }}</h3>
        </template>
        <button v-if="rows.length && state === 'ready'" class="skip-controls" @click="viewToggle?.focus()">{{ tr("Skip to map controls", "Zur Kartensteuerung springen") }}</button>
        <ul id="map-results" ref="resultList" class="list" :class="{ idle: !filtering && !sortByDistance }" @keydown.up="moveResult" @keydown.down="moveResult">
          <li v-for="place in rows" :key="'id' in place ? place.id : (place.district ? 'district-' : 'street-') + place.name">
            <button v-if="!('id' in place)" style="--c: #a9b6cb" @click="chooseResult(place)">
              <i class="badge"><CityIcon name="route" /></i>
              <span><b>{{ place.name }}</b><small>{{ place.district ? tr("Map label", "Kartenbeschriftung") : tr("Street", "Straße") }} · {{ info.name }}</small></span>
            </button>
            <button v-else :data-result="place.id" :style="color(place)" @click="select(place)" @pointerenter="hovered = place" @pointerleave="hovered = undefined">
              <i class="badge"><CityIcon :name="place.category" /></i>
              <span>
                <b>{{ displayName(place) }}</b>
                <small v-if="!place.unnamed">{{ [kindLabel(place.kind), where(place)].filter(Boolean).join(" · ") }}</small>
                <small v-if="filtering" :class="{ 'is-open': statusOf(place).open }">{{ statusOf(place).text }}</small>
              </span>
              <small v-if="position">{{ Math.round(distanceFromMe(place)) }} m</small>
            </button>
          </li>
        </ul>
      </template>
      </template>
    </section>

    <div class="tools" role="group" :aria-label="tr('Map controls', 'Kartensteuerung')">
      <button ref="viewToggle" class="view-toggle" :disabled="state !== 'ready'" :aria-label="toggleLabel"
        :title="`${toggleLabel} (H)`" aria-keyshortcuts="H" @click="clean = !clean">
        <CityIcon :name="clean ? 'restore' : 'hide'" />
      </button>
      <button v-if="!stop" class="locate" :disabled="state !== 'ready' || pending" :aria-pressed="!!position"
        :aria-label="tr('Show my location', 'Meinen Standort anzeigen')" :title="tr('Show my location', 'Meinen Standort anzeigen')" @click="locate">
        <CityIcon name="locate" />
      </button>
      <button :aria-label="tr('Share', 'Teilen')" :title="tr('Share', 'Teilen')" @click="shareSelection"><CityIcon name="share" /></button>
      <button class="battery" :aria-pressed="saver" :aria-label="tr('Battery saver', 'Energiesparmodus')" :title="tr('Battery saver', 'Energiesparmodus')" @click="toggleSaver"><CityIcon name="battery" /></button>
      <button v-if="!miniature" class="time" :aria-label="tr('Time of day', 'Uhrzeit')" :aria-expanded="clockOpen" @click="clockOpen = !clockOpen"><CityIcon name="clock" /></button>
      <button :aria-label="tr('Face north', 'Nach Norden ausrichten')" @click="scene?.fly({ heading: 0 }, 700)">
        <svg viewBox="0 0 24 24" aria-hidden="true" class="needle" :style="{ rotate: `${-heading}deg` }"><path d="M12 2.5 16 12H8Z" /><path d="M12 21.5 8 12h8Z" /></svg>
      </button>
      <button :aria-label="tr('Zoom in', 'Vergrößern')" @click="scene?.zoom(0.45)"><CityIcon name="plus" /></button>
      <button :aria-label="tr('Zoom out', 'Verkleinern')" @click="scene?.zoom(2.2)"><CityIcon name="minus" /></button>
    </div>

    <TimeMachine v-if="stop && state === 'ready'" :model-value="year" @update:model-value="setYear" />
    <SunClock v-if="state === 'ready' && !miniature" :class="{ open: clockOpen, spare: stop }" :day="today" :model-value="hour" @update:model-value="setHour" @now="returnToNow">
      <button v-if="liveClock && !stop" class="weather" :aria-pressed="weatherOn"
        :aria-label="tr('Current weather', 'Aktuelles Wetter')" @click="weatherOn = !weatherOn">
        <span aria-live="polite">{{ weather ? weatherLabel(weather) : weatherFailed ? tr("Unavailable", "Nicht verfügbar") : weatherOn ? "…" : tr("Weather", "Wetter") }}</span>
      </button>
    </SunClock>

    <p v-if="feedback" class="status share-status" role="status">{{ feedback }}</p>
    <div v-if="notice" class="status location-status" role="status">
      {{ notice }}
      <button v-if="!pending" :aria-label="tr('Dismiss', 'Schließen')" @click="clearNotice"><CityIcon name="close" /></button>
    </div>
    <p v-if="arriving && state === 'ready'" class="status" aria-hidden="true">{{ tr(`Loading ${arriving}…`, arriving === "the whole valley" ? "Das ganze Tal wird geladen…" : `${arriving} wird geladen…`) }}</p>
    <p v-if="state !== 'ready'" class="status" aria-hidden="true">
      <template v-if="state === 'loading'">
        {{ downloaded && downloaded === total ? tr("Drawing the map…", "Karte wird gezeichnet…") : tr("Loading Geretsried…", "Geretsried wird geladen…") }}
        <progress aria-hidden="true" :value="total ? downloaded : undefined" :max="total || 1" />
        <span aria-hidden="true">{{ total ? Math.floor(downloaded * 100 / total) + "%" : Math.floor(downloaded / 1024) + " KiB" }}</span>
      </template>
      <template v-else>{{ tr("The 3D view could not start here. Search still works.", "Die 3D-Ansicht konnte nicht gestartet werden. Die Suche funktioniert weiterhin.") }}</template>
    </p>
    <details class="credits" @toggle="scene?.render()">
      <summary>© OpenStreetMap · Bayerische Vermessungsverwaltung · Copernicus</summary>
      <p>{{ tr("Places and streets", "Orte und Straßen") }} © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> {{ tr("contributors", "Mitwirkende") }}.</p>
      <p>{{ tr("Buildings and terrain", "Gebäude und Gelände") }}: <a href="https://geodaten.bayern.de/opengeodata/" target="_blank" rel="noopener noreferrer">Bayerische Vermessungsverwaltung</a>, CC BY 4.0.</p>
      <p>
        {{ tr("Buses and trains", "Busse und Bahnen") }}: <a href="https://www.mvv-muenchen.de/service-hilfe/mvv-content-fuer-entwickler" target="_blank" rel="noopener noreferrer">Münchner Verkehrs- und Tarifverbund GmbH (MVV)</a>, CC BY,
        {{ tr("feed", "Stand") }} {{ timetable?.version }}. {{ tr("They follow the timetable, not live positions. The people are made up.", "Die Fahrzeuge fahren nach Fahrplan. Es gibt keine Echtzeitdaten. Die Menschen sind frei erfunden.") }}
      </p>
      <p>{{ tr("Weather data", "Wetterdaten") }} © <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>,
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.</p>
      <p>{{ tr("Building ages", "Gebäudealter") }}: Statistisches Bundesamt, <a href="https://www.zensus2022.de/" target="_blank" rel="noopener noreferrer">Zensus 2022</a>, dl-de/by-2-0. {{ tr("Right for a block, estimated for a single house.", "Angaben je Häuserblock, für einzelne Gebäude geschätzt.") }}</p>
      <p>
        {{ tr(`Mountains, drawn ${lift} times taller than life: produced using`, `Berge mit ${lift}-fach überhöhter Darstellung, erstellt mit`) }} <a href="https://registry.opendata.aws/copernicus-dem/" target="_blank" rel="noopener noreferrer">Copernicus WorldDEM-30</a> © DLR e.V. 2010–2014 {{ tr("and", "und") }}
        © Airbus Defence and Space GmbH 2014–2018
        {{ tr("provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.", "bereitgestellt im Rahmen von COPERNICUS durch die Europäische Union und die ESA. Alle Rechte vorbehalten. Die gesetzlich oder durch Übertragung für das Copernicus-Programm zuständigen Organisationen übernehmen keine Haftung für die Nutzung des Copernicus WorldDEM-30.") }}
      </p>
    </details>
  </div>
</template>
