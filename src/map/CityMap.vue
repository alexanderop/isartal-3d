<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import { refDebounced, useEventListener, useIntervalFn, useMediaQuery, useResizeObserver } from "@vueuse/core";
import BusLines from "./BusLines.vue";
import BusRide from "./BusRide.vue";
import CityIcon from "./CityIcon.vue";
import StoryTour from "./StoryTour.vue";
import SunClock from "./SunClock.vue";
import TimeMachine from "./TimeMachine.vue";
import TownMenu from "./TownMenu.vue";
import { lift, loadAlps, type Peak } from "./alps";
import { createPlan, isExpress, loadTimetable, stopAt, type Plan, type Timetable, type Trip } from "./buses";
import busesUrl from "../data/buses.json?url";
import alpsUrl from "../data/alps.bin?url";
import historyUrl from "../data/history.bin?url";
import { loadPast, present } from "./history";
import { loadCity, type City, type Street } from "./city";
import { declutter } from "./labels";
import { categories, openingHours, searchPlaces, type Atlas, type Category, type Place } from "./places";
import type { CityScene } from "./scene";
import { atHour, clock, daylight, localHour, sunAt } from "./sun";
import { readingTime, stops } from "./tour";
import { distanceTo, first, firstAtlas, homeOf, landmarksOf, townOf, towns } from "./towns";
import "./city.css";

const narrow = useMediaQuery("(max-width: 760px)");
const town = ref(first.key);
const info = computed(() => towns.find(({ key }) => key === town.value) ?? first);
const home = () => homeOf(info.value, narrow.value);
/** Places and districts of the towns that have arrived. */
const atlases = shallowRef(new Map<string, Atlas>([[first.key, firstAtlas]]));
const atlas = computed(() => atlases.value.get(town.value) ?? { places: [], districts: [] });
const places = computed(() => atlas.value.places);
const landmarks = computed(() => landmarksOf(info.value, atlas.value));
const allPlaces = computed(() => [...atlases.value.values()].flatMap((each) => each.places));
const districts = computed(() => [...atlases.value.values()].flatMap((each) => each.districts));
const placeById = computed(() => new Map(allPlaces.value.map((place) => [place.id, place])));
const findPlace = (id: string) => placeById.value.get(id);

const keys = Object.keys(categories) as Category[];
const counts = computed(() => Object.fromEntries(keys.map((key) => [key, places.value.filter((p) => p.category === key).length])));
const suggestions = computed(() => landmarks.value.slice(0, 5).flatMap((id) => findPlace(id) ?? []));

const query = ref("");
const category = ref<Category>();
const selected = shallowRef<Place>();
const hovered = shallowRef<Place>();
const today = new Date();
const hour = ref(localHour(today));
const clockOpen = ref(false);
const story = ref<number>();
const playing = ref(false);
const year = ref(present);
/** The first seconds belong to the landscape. Pins wait until the camera rises over the town. */
const opening = ref(false);
const stop = computed(() => (story.value === undefined ? undefined : stops[story.value]));
const flightTime = 4200;
const minutes = Math.round(stops.reduce((sum, each) => sum + flightTime + readingTime(each), 0) / 60_000);
const calm = useMediaQuery("(prefers-reduced-motion: reduce)");
const state = ref<"loading" | "ready" | "failed">("loading");
const heading = ref(0);

const canvas = useTemplateRef("canvas");
const root = useTemplateRef("root");
const panel = useTemplateRef("panel");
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
let streets: Street[] = [];
const cities = new Map<string, City>();
const arrivals = new Map<string, Promise<void>>();
const arriving = ref("");
/** Loads the towns the camera can nearly see. Phones wait until one is really close. */
function bringNearby(view: CityScene) {
  if (stop.value || opening.value || view.flying()) return;
  const { x, y, distance } = view.view();
  const reach = narrow.value ? 700 : 1500 + distance * 0.15;
  for (const each of towns) if (!arrivals.has(each.key) && distanceTo(each, x, y) < reach) void bring(each.key);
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
  const [left, north] = city.offset;
  cities.set(key, city);
  streets.push(...city.streets.map(([name, x, y, dx, dy]): Street => [name, x + left, y + north, dx, dy]));
  atlases.value = new Map([...atlases.value, [key, arrived]]);
  measureNames();
  scene.value.addTown(city, arrived.places);
  showBuildings();
}

const busTags = useTemplateRef<HTMLButtonElement[]>("busTags");
const timetable = shallowRef<Timetable>();
const plan = shallowRef<Plan>();
const riding = shallowRef<Trip>();
const ride = ref({ following: false, gone: false });
const driving = ref<string[]>([]);
const dayLines = computed(() => plan.value?.lines(town.value) ?? []);
const lines = computed(() => {
  const minute = hour.value * 60;
  return dayLines.value.map(({ name, trips }) => ({
    name,
    now: driving.value.filter((line) => line === name).length,
    // After the last bus of the day, the first one is next.
    next: trips.find((trip) => trip.minute > minute) ?? trips[0],
  }));
});
const departures = computed(() => {
  const here = selected.value;
  if (here?.kind !== "Bus stop" || !timetable.value || !plan.value) return [];
  const name = stopAt(timetable.value, here.x, here.y);
  return name ? plan.value.departures(name, hour.value * 60, 6) : [];
});

const filtering = computed(() => Boolean(query.value.trim() || category.value));
const results = computed(() => (filtering.value ? searchPlaces(places.value, query.value, category.value) : []));
/** The same search in the neighbouring towns that are already here. */
const elsewhere = computed(() =>
  towns.flatMap(({ key, name }) => {
    if (!filtering.value || key === town.value) return [];
    const count = searchPlaces(atlases.value.get(key)?.places ?? [], query.value, category.value).length;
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
  return allPlaces.value
    .filter((place) => place !== here)
    .map((place) => ({ place, metres: Math.hypot(place.x - here.x, place.y - here.y) }))
    .toSorted((a, b) => a.metres - b.metres)
    .slice(0, 4);
});
const where = (place: Place) => place.address ?? (place.near && `near ${place.near}`);
const host = (url: string) => new URL(url).hostname.replace("www.", "");
const color = (place: Place) => ({ "--c": categories[place.category].color });

const widths = new Map<string, number>();
function measureNames() {
  const context = document.createElement("canvas").getContext("2d");
  if (context) context.font = '600 13px "IBM Plex Sans Variable", sans-serif';
  for (const { name } of allPlaces.value) widths.set(name, Math.min(230, context?.measureText(name).width ?? name.length * 7) + 48);
}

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
  const low = view.view().tilt < 24;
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
function updateBuses(view: CityScene) {
  const list = view.buses();
  const names = list.map(({ trip }) => trip.line);
  if (names.join() !== driving.value.join()) driving.value = names;
  if (riding.value) {
    const { key } = riding.value;
    ride.value = { following: view.following() === key, gone: !list.some(({ trip }) => trip.key === key) };
  }
  const wanted = !opening.value && (!filtering.value || category.value === "transport");
  busTags.value?.forEach((tag, i) => {
    const bus = wanted ? list[i] : undefined;
    const point = bus && view.project(bus.x, bus.y, 0);
    tag.hidden = !point?.visible;
    if (!bus || !point?.visible) return;
    tag.dataset.trip = bus.trip.key;
    tag.classList.toggle("on", bus.trip === riding.value);
    tag.classList.toggle("express", isExpress(bus.trip.line));
    if (tag.textContent !== bus.trip.line) tag.textContent = bus.trip.line;
    tag.style.transform = `translate(${point.x.toFixed(1)}px, ${(point.y - Math.min(46, 9000 / point.distance)).toFixed(1)}px) translate(-50%, -100%)`;
  });
}
function board(trip: Trip | undefined) {
  if (!trip) return;
  selected.value = category.value = undefined;
  query.value = "";
  riding.value = trip;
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
  cancelAnimationFrame(glide);
  hour.value = ((next.minute + 0.3) / 60) % 24;
  void nextTick(() => board(next.trip));
}
function getOff() {
  riding.value = undefined;
  scene.value?.follow(undefined);
}

function updatePins() {
  const view = scene.value;
  if (!view || !pins.value) return;
  const { heading: turn, distance } = view.view();
  heading.value = turn;
  updateStreets(view);
  updatePeaks(view);
  updateFlag(view);
  updateBuses(view);
  bringNearby(view);
  // The panel follows the camera from town to town.
  const here = view.townHere();
  if (here && !arriving.value && !stop.value) town.value = [...cities].find(([, city]) => city === here)?.[0] ?? town.value;
  const close = new Set(nearby.value.map(({ place }) => place));
  const spoken = (place: Place) =>
    place === selected.value || place === hovered.value || close.has(place) || filtering.value;
  // Every place that fits shows its icon. Names wait for landmarks, a search or a closer look.
  const quiet = (place: Place) => Boolean(selected.value) && !spoken(place);
  const nameless = (place: Place) => !spoken(place) && distance > 2600 && !landmarks.value.includes(place.id);
  // Vue does not keep these elements in the order of the list, so each one carries its place.
  const markers = pins.value.flatMap((pin) => {
    const place = placeById.value.get(pin.dataset.id ?? "");
    if (!place) return [];
    const point = view.project(place.x, place.y, place.top + 1);
    const visible = point.visible && shown.value.has(place);
    pin.hidden = !visible;
    if (!visible) return [];
    return [{ pin, x: point.x, y: point.y - 12, z: point.distance, width: widths.get(place.name) ?? 100, rank: rank(place), quiet: quiet(place), nameless: nameless(place), named: !filtering.value && landmarks.value.includes(place.id) }];
  });
  declutter(markers).forEach((mode, i) => {
    const { pin, x, y, z } = markers[i];
    pin.dataset.state = mode;
    pin.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    pin.style.zIndex = String((mode === "dot" ? 0 : 20000) + Math.max(0, 19000 - Math.round(z)));
  });
  names.value?.forEach((name) => {
    const district = districts.value[Number(name.dataset.n)];
    if (!district) return;
    const point = view.project(district.x, district.y, district.ground + 60);
    const reach = { town: [1800, 40000], suburb: [1500, 12000], village: [900, 9000], water: [500, 9000] }[district.size] ?? [600, 4500];
    name.hidden = !point.visible || distance < reach[0] || distance > reach[1];
    name.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) translate(-50%, -50%)`;
  });
}

function showBuildings() {
  const list = selected.value ? [selected.value] : results.value;
  const colors = new Map<City, Map<number, string>>();
  const tint = (key: string, building: number | undefined, color: string) => {
    const city = cities.get(key);
    if (!city || building === undefined) return;
    const tints = colors.get(city) ?? new Map<number, string>();
    colors.set(city, tints.set(building, color));
  };
  for (const place of list) tint(place.town, place.building, categories[place.category].color);
  tint(first.key, stop.value?.building, "#ffb347");
  scene.value?.highlight(colors, selected.value ? 0.3 : Number(filtering.value) * 0.7);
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
function remember() {
  const url = new URL(location.href);
  for (const [key, value] of [["place", selected.value?.id], ["category", category.value], ["story", stop.value?.id], ["town", town.value === first.key ? undefined : town.value]] as const) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(history.state, "", url);
}
function select(place: Place) {
  getOff();
  selected.value = place;
  search.value?.blur();
  remember();
  scene.value?.fly({ x: place.x, y: place.y, distance: 460, tilt: 36 });
  void nextTick(() => {
    panel.value?.scrollTo({ top: 0 });
    title.value?.focus({ preventScroll: true });
  });
}
/** Travels to another town. A search or category stays on, so the same question gets the answer over there. */
async function travel(key: string) {
  getOff();
  selected.value = undefined;
  town.value = key;
  remember();
  if (!scene.value) return;
  const missing = !cities.has(key);
  if (missing) arriving.value = info.value.name;
  await bring(key);
  arriving.value = "";
  // The visitor may have changed their mind while the town was loading.
  if (town.value !== key) return;
  if (results.value.length) frame(results.value);
  else scene.value.fly(home(), 3200);
}
function choose(key: Category) {
  getOff();
  selected.value = undefined;
  query.value = "";
  category.value = category.value === key ? undefined : key;
  remember();
  if (category.value) frame(results.value);
  else scene.value?.fly(home());
}
function back() {
  if (riding.value) {
    getOff();
    scene.value?.fly(home());
  } else if (selected.value) {
    selected.value = undefined;
    if (results.value.length) frame(results.value);
  } else {
    query.value = "";
    category.value = undefined;
    scene.value?.fly(home());
  }
  remember();
}

let glide = 0;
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
  pastReady ??= loadPast(historyUrl, loading.signal).then((data) => {
    view.addPast(data);
    view.setYear(year.value);
  }, (error: unknown) => {
    pastReady = undefined;
    if (!loading.signal.aborted) console.error(error);
  });
}
function setYear(value: number) {
  cancelAnimationFrame(growth);
  playing.value = false;
  year.value = value;
}
/** Lets the sun travel to another hour while the camera flies. */
function moveSun(to: number) {
  cancelAnimationFrame(glide);
  if (calm.value) {
    hour.value = to;
    return;
  }
  const [from, start] = [hour.value, performance.now()];
  const step = (now: number) => {
    const progress = Math.min(1, Math.max(0, (now - start) / (flightTime * 0.8)));
    hour.value = from + (to - from) * (1 - (1 - progress) ** 2);
    if (progress < 1) glide = requestAnimationFrame(step);
  };
  glide = requestAnimationFrame(step);
}
function visit(index: number) {
  getOff();
  town.value = first.key;
  story.value = index;
  selected.value = category.value = undefined;
  query.value = "";
  remember();
  const { view, light, years } = stops[index];
  if (scene.value) addHistory(scene.value);
  const { rise, set } = daylight(today);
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
  playing.value = false;
  remember();
  scene.value?.drift(0);
  scene.value?.fly(home(), 2600);
  moveSun(localHour(new Date()));
  moveYears([present, present], 1000);
}
function setHour(value: number) {
  cancelAnimationFrame(glide);
  hour.value = value;
}
function searchFirst() {
  if (query.value.trim() && results.value[0]) select(results.value[0]);
}

watch(query, (text) => {
  if (!text.trim()) return;
  getOff();
  selected.value = undefined;
  remember();
});
watch([results, selected, stop], showBuildings);
watch(info, ({ name }) => (document.title = `${name} in 3D`), { immediate: true });
// Move the camera once typing pauses, not on every letter.
watch(refDebounced(query, 450), (text) => {
  if (text.trim() && !selected.value) frame(results.value);
});
watch([shown, hovered, peaks], () => scene.value?.render());
watch(year, (value) => scene.value?.setYear(value >= present ? 9999 : value));
// The clock on the map runs on from wherever it was set.
let set = { hour: hour.value, at: performance.now() };
watch(hour, (value) => {
  set = { hour: value, at: performance.now() };
  scene.value?.setHour(value);
  scene.value?.setSun(sunAt(atHour(today, value)));
});
useIntervalFn(() => {
  if (!stop.value) hour.value = (set.hour + (performance.now() - set.at) / 3_600_000) % 24;
}, 5000);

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
const loading = new AbortController();
async function start() {
  if (!canvas.value || !root.value) return;
  try {
    // Three.js and the city load together, after the panel is already usable.
    const [{ createScene }, city] = await Promise.all([import("./scene"), loadCity(first.model, loading.signal)]);
    if (loading.signal.aborted) return;
    const view = createScene(canvas.value, city, firstAtlas.places, updatePins);
    scene.value = view;
    cities.set(first.key, city);
    arrivals.set(first.key, Promise.resolve());
    streets = [...city.streets];
    measureNames();
    resize();
    view.setSun(sunAt(atHour(today, hour.value)));
    view.setHour(hour.value);
    void addMountains(view);
    void addBuses(view);
    const linked = selected.value || category.value;
    // The first look goes south along the Isar to the Alps. Then the camera rises over the town.
    view.fly(linked ? home() : { x: 1000, y: -300, distance: 2300, tilt: 8, heading: 188 }, 0);
    showBuildings();
    state.value = "ready";
    // A link can lead straight into another town.
    if (arriving.value) await bring(town.value);
    if (linkedPlace) selected.value = findPlace(linkedPlace);
    if (story.value !== undefined) visit(story.value);
    else if (selected.value) select(selected.value);
    else if (category.value) frame(results.value);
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
/** From Wolfratshausen to Bad Tölz in one picture, turned along the longer side of the screen. */
async function showValley() {
  getOff();
  selected.value = category.value = undefined;
  query.value = "";
  arriving.value = cities.size < towns.length ? "the whole valley" : "";
  for (const { key } of towns) await bring(key);
  arriving.value = "";
  remember();
  const [left, south] = [0, 1].map((side) => Math.min(...towns.map(({ area }) => area[side])));
  const [right, north] = [2, 3].map((side) => Math.max(...towns.map(({ area }) => area[side])));
  const size = Math.hypot(right - left, north - south);
  scene.value?.fly({ x: (left + right) / 2, y: (south + north) / 2, tilt: 52, ...(narrow.value ? { distance: size * 1.35, heading: 327 } : { distance: size * 1.2, heading: 57 }) }, 3200);
}
/** The map works without its backdrop, so a failed download only leaves the horizon empty. */
async function addMountains(view: CityScene) {
  try {
    const alps = await loadAlps(alpsUrl, loading.signal);
    view.addAlps(alps, today);
    peaks.value = alps.peaks;
  } catch (error) {
    if (!loading.signal.aborted) console.error(error);
  }
}
async function addBuses(view: CityScene) {
  try {
    timetable.value = await loadTimetable(busesUrl, loading.signal);
    plan.value = createPlan(timetable.value, today);
    view.setPlan(plan.value);
  } catch (error) {
    if (!loading.signal.aborted) console.error(error);
  }
}
function resize() {
  if (!root.value || !panel.value) return;
  scene.value?.resize(root.value.clientWidth, root.value.clientHeight);
  scene.value?.setInset(
    narrow.value ? { left: 0, bottom: panel.value.offsetHeight } : { left: panel.value.offsetWidth + 16, bottom: 0 },
  );
}
useResizeObserver([root, panel], resize);
useEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "Escape") (stop.value ? leave : back)();
  if (event.key === "/" && !(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
    search.value?.focus();
  }
});
onMounted(() => {
  const params = new URLSearchParams(location.search);
  const key = params.get("category");
  category.value = keys.find((k) => k === key);
  linkedPlace = params.get("place") ?? "";
  selected.value = findPlace(linkedPlace);
  const wanted = params.get("town") ?? "";
  town.value = linkedPlace ? townOf(linkedPlace).key : (towns.find((each) => each.key === wanted)?.key ?? town.value);
  if (town.value !== first.key) arriving.value = info.value.name;
  const chapter = stops.findIndex((each) => each.id === params.get("story"));
  if (chapter >= 0) story.value = chapter;
  void start();
});
onBeforeUnmount(() => {
  loading.abort();
  cancelAnimationFrame(glide);
  scene.value?.dispose();
});
</script>

<template>
  <div ref="root" class="city-map">
    <canvas ref="canvas" tabindex="0" aria-label="3D map of Geretsried. Arrow keys move the map." :class="{ ready: state === 'ready' }" @dblclick="scene?.zoom(0.45)" @pointerdown="playing = opening = false" />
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
        <i><CityIcon :name="place.category" /></i><b>{{ place.name }}</b>
      </button>
    </div>

    <section ref="panel" class="panel" aria-label="Find a place">
      <header>
        <a href="https://alexop.dev/lab/" class="icon" aria-label="Back to the Lab on alexop.dev"><CityIcon name="back" /></a>
        <div>
          <h1>{{ info.name }}</h1>
          <p>{{ town === first.key ? "My town in 3D" : "Next door in 3D" }}<template v-if="places.length"> · {{ places.length }} places</template></p>
        </div>
      </header>
      <StoryTour v-if="story !== undefined" v-model:playing="playing" :index="story" :flight="flightTime" @visit="visit" @leave="leave" />
      <template v-else>
      <div class="towns">
        <TownMenu :towns="towns" :current="town" @travel="travel" />
        <button aria-label="Whole valley" title="Whole valley" @click="showValley"><CityIcon name="valley" /></button>
      </div>
      <label class="search">
        <CityIcon name="search" />
        <input
          ref="search"
          v-model="query"
          type="text"
          autocomplete="off"
          placeholder="Schwimmbad, gym, Apotheke…"
          aria-label="Search places"
          @keydown.enter="searchFirst"
        />
        <button v-if="query" aria-label="Clear search" @click="query = ''"><CityIcon name="close" /></button>
      </label>

      <BusRide v-if="riding" :trip="riding" :minute="hour * 60" v-bind="ride" @leave="back" @follow="board(riding)">
        <BusLines :lines="lines" :current="riding.line" @board="boardLine" />
      </BusRide>
      <article v-else-if="selected" class="details" :style="color(selected)">
        <button class="return" @click="back"><CityIcon name="back" />{{ filtering ? "Results" : "Overview" }}</button>
        <div class="lead">
          <i class="badge"><CityIcon :name="selected.category" /></i>
          <div>
            <h2 ref="title" tabindex="-1">{{ selected.name }}</h2>
            <p>{{ selected.kind }}</p>
          </div>
        </div>
        <ul class="facts">
          <li v-if="where(selected)"><CityIcon name="pin" />{{ where(selected) }}</li>
          <li v-if="selected.hours">
            <CityIcon name="clock" />
            <span><span v-for="rule in openingHours(selected.hours)" :key="rule">{{ rule }}</span></span>
          </li>
          <li v-if="selected.phone"><CityIcon name="phone" /><a :href="`tel:${selected.phone.replaceAll(/[^+\d]/g, '')}`">{{ selected.phone }}</a></li>
          <li v-if="selected.website">
            <CityIcon name="globe" /><a :href="selected.website" target="_blank" rel="noopener noreferrer">{{ host(selected.website) }}</a>
          </li>
        </ul>
        <div class="actions">
          <a class="primary" :href="`https://www.google.com/maps/dir/?api=1&destination=${selected.lat},${selected.lon}`" target="_blank" rel="noopener noreferrer"><CityIcon name="route" />Directions</a>
          <a :href="`https://www.openstreetmap.org/${selected.osm}`" target="_blank" rel="noopener noreferrer"><CityIcon name="external" />OpenStreetMap</a>
        </div>
        <template v-if="departures.length">
          <h3>Next buses</h3>
          <ul class="calls">
            <li v-for="{ trip, minute } in departures" :key="trip.key"><time>{{ clock(minute / 60) }}</time><b class="line" :class="{ express: isExpress(trip.line) }">{{ trip.line }}</b>{{ trip.to }}</li>
          </ul>
        </template>
        <h3>Nearby</h3>
        <ul class="list">
          <li v-for="{ place, metres } in nearby" :key="place.id">
            <button :style="color(place)" @click="select(place)">
              <i class="badge"><CityIcon :name="place.category" /></i>
              <span><b>{{ place.name }}</b><small>{{ place.kind }}</small></span>
              <small>{{ Math.round(metres / 10) * 10 }} m</small>
            </button>
          </li>
        </ul>
      </article>

      <template v-else>
        <div class="chips" role="group" aria-label="Categories">
          <button v-for="key in keys" :key="key" :style="{ '--c': categories[key].color }" :aria-pressed="category === key" @click="choose(key)">
            <CityIcon :name="key" />{{ categories[key].label }}<small>{{ counts[key] }}</small>
          </button>
        </div>
        <p v-if="filtering" class="count" role="status">
          {{ results.length ? `${results.length} ${results.length === 1 ? "place" : "places"}` : "Nothing found. Try another word or category." }}
        </p>
        <p v-if="elsewhere.length" class="elsewhere">
          <button v-for="each in elsewhere" :key="each.key" @click="travel(each.key)">{{ each.count }} in {{ each.name }}</button>
        </p>
        <template v-if="!filtering">
          <button v-if="town === first.key" class="teaser" @click="play">
            <i class="badge"><CityIcon name="start" /></i>
            <span><b>Play the story of Geretsried</b><small>1083 to today · {{ stops.length }} stops · {{ minutes }} min</small></span>
          </button>
          <h3 v-if="lines.length">Ride along · {{ driving.length }} {{ driving.length === 1 ? "bus" : "buses" }} on the road</h3>
          <BusLines v-if="lines.length" :lines="lines" @board="boardLine" />
          <h3>Start here</h3>
        </template>
        <ul class="list" :class="{ idle: !filtering }">
          <li v-for="place in filtering ? results : suggestions" :key="place.id">
            <button :style="color(place)" @click="select(place)" @pointerenter="hovered = place" @pointerleave="hovered = undefined">
              <i class="badge"><CityIcon :name="place.category" /></i>
              <span><b>{{ place.name }}</b><small>{{ [place.kind === place.name ? "" : place.kind, where(place)].filter(Boolean).join(" · ") }}</small></span>
            </button>
          </li>
        </ul>
      </template>
      </template>
    </section>

    <div class="tools" role="group" aria-label="Map controls">
      <button class="time" aria-label="Time of day" :aria-expanded="clockOpen" @click="clockOpen = !clockOpen"><CityIcon name="clock" /></button>
      <button aria-label="Face north" @click="scene?.fly({ heading: 0 }, 700)">
        <svg viewBox="0 0 24 24" aria-hidden="true" class="needle" :style="{ rotate: `${-heading}deg` }"><path d="M12 2.5 16 12H8Z" /><path d="M12 21.5 8 12h8Z" /></svg>
      </button>
      <button aria-label="Zoom in" @click="scene?.zoom(0.45)"><CityIcon name="plus" /></button>
      <button aria-label="Zoom out" @click="scene?.zoom(2.2)"><CityIcon name="minus" /></button>
    </div>

    <TimeMachine v-if="stop && state === 'ready'" :model-value="year" @update:model-value="setYear" />
    <SunClock v-if="state === 'ready'" :class="{ open: clockOpen, spare: stop }" :day="today" :model-value="hour" @update:model-value="setHour" />

    <p v-if="arriving" class="status" role="status">Loading {{ arriving }}…</p>
    <p v-if="state !== 'ready'" class="status" role="status">
      {{ state === "loading" ? "Building the town…" : "The 3D view could not start here. Search still works." }}
    </p>
    <details class="credits">
      <summary>© OpenStreetMap · Bayerische Vermessungsverwaltung · Copernicus</summary>
      <p>Places and streets © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors.</p>
      <p>Buildings and terrain: <a href="https://geodaten.bayern.de/opengeodata/" target="_blank" rel="noopener noreferrer">Bayerische Vermessungsverwaltung</a>, CC BY 4.0.</p>
      <p>
        Buses: <a href="https://www.mvv-muenchen.de/service-hilfe/mvv-content-fuer-entwickler" target="_blank" rel="noopener noreferrer">Münchner Verkehrs- und Tarifverbund GmbH (MVV)</a>, CC BY,
        feed {{ timetable?.version }}. They follow the timetable, not live positions. The people are made up.
      </p>
      <p>Building ages: Statistisches Bundesamt, <a href="https://www.zensus2022.de/" target="_blank" rel="noopener noreferrer">Zensus 2022</a>, dl-de/by-2-0. Right for a block, estimated for a single house.</p>
      <p>
        Mountains, drawn {{ lift }} times taller than life: produced using <a href="https://registry.opendata.aws/copernicus-dem/" target="_blank" rel="noopener noreferrer">Copernicus WorldDEM-30</a> © DLR e.V. 2010–2014 and
        © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme
        by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
      </p>
    </details>
  </div>
</template>
