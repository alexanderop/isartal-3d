/* Reads data/buses.json, written by tools/buses.py from the MVV timetable.
 * Positions are interpolated from the timetable, not live tracking. */
/**
Part of a route inside one town, by its position in `towns`.
*/
type Stretch = [from: number, to: number, town: number];
interface Feed {
  version: string;
  /**
  Keys of the towns, in the order the numbers below refer to.
  */
  towns: string[];
  first: string;
  /**
  One digit per day since `first`: 1 when the service runs.
  */
  services: string[];
  words: string[];
  lines: [name: string, color: string, text: string][];
  paths: { points: number[]; within: Stretch[] }[];
  patterns: [path: number, stops: [name: number, metres: number, minutes: number, town: number, arrival?: number][]][];
  trips: [pattern: number, line: number, headsign: number, service: number, start: number][];
}
interface Path {
  x: Float64Array;
  y: Float64Array;
  /**
  Metres walked at each point.
  */
  length: Float64Array;
  within: Stretch[];
}
interface Call {
  name: string;
  metres: number;
  minutes: number;
  /**
  Position in `towns`, or -1 outside the map.
  */
  town: number;
  /**
  Minutes with a fraction, because several stops can share one minute of the timetable.
  */
  exact: number;
  arrival?: number;
}
export interface Trip {
  key: string;
  line: string;
  rail: boolean;
  color: string;
  text: string;
  to: string;
  start: number;
  service: string;
  path: Path;
  calls: Call[];
}
export interface Timetable {
  version: string;
  towns: string[];
  first: number;
  trips: Trip[];
  /**
  Where each stop in town lies, by its timetable name.
  */
  stops: Map<string, { x: number; y: number }>;
}
export interface Bus {
  trip: Trip;
  x: number;
  y: number;
  /**
  Driving direction in radians, counted from east to north.
  */
  angle: number;
  /**
  Minutes since the trip started.
  */
  elapsed: number;
  metres: number;
}

const day = 86_400_000;

function unpackPath({ points, within }: Feed["paths"][number]): Path {
  const count = points.length / 2;
  const [x, y, length] = [new Float64Array(count), new Float64Array(count), new Float64Array(count)];
  let [a, b] = [0, 0];
  for (let n = 0; n < count; n++) {
    a += points[n * 2];
    b += points[n * 2 + 1];
    x[n] = a / 5;
    y[n] = b / 5;
    if (n) length[n] = length[n - 1] + Math.hypot(x[n] - x[n - 1], y[n] - y[n - 1]);
  }
  return { x, y, length, within };
}

/**
The spot some metres along a path, on the right-hand side of the road.
*/
function along({ x, y, length }: Path, metres: number, lane = 0) {
  let [low, high] = [0, length.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (length[middle] <= metres) low = middle;
    else high = middle;
  }
  const size = length[high] - length[low] || 1;
  const part = Math.min(1, Math.max(0, (metres - length[low]) / size));
  const [dx, dy] = [(x[high] - x[low]) / size, (y[high] - y[low]) / size];
  return { x: x[low] + (x[high] - x[low]) * part + dy * lane, y: y[low] + (y[high] - y[low]) * part - dx * lane };
}

export function readTimetable(feed: Feed): Timetable {
  const paths = feed.paths.map((path) => unpackPath(path));
  const stops = new Map<string, { x: number; y: number }>();
  const patterns = feed.patterns.map(([path, list]) => {
    const calls = list.map(([name, metres, minutes, town, arrival], n): Call => {
      const same = list.filter((other) => other[2] === minutes);
      const exact = minutes + same.indexOf(list[n]) / same.length;
      return { name: feed.words[name], metres, minutes, town, exact, arrival };
    });
    // Bus bays can share a name with the adjacent railway station.
    for (const { name, metres, town, arrival } of calls) {
      if (arrival === undefined && town >= 0 && !stops.has(name)) stops.set(name, along(paths[path], metres));
    }
    return { path: paths[path], calls };
  });
  const trips = feed.trips.map(([pattern, line, headsign, service, start], n): Trip => {
    const [name, color, text] = feed.lines[line];
    return { key: String(n), line: name, rail: patterns[pattern].calls[0].arrival !== undefined, color, text, to: feed.words[headsign], start, service: feed.services[service], ...patterns[pattern] };
  });
  return { version: feed.version, towns: feed.towns, first: Date.parse(feed.first), trips, stops };
}

export async function loadTimetable(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Timetable: ${response.status}`);
  const feed: Feed = await response.json();
  return readTimetable(feed);
}

const berlinDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", dateStyle: "short" });
/**
Position of a date in the feed. Dates outside it borrow the nearest covered week, so weekdays stay right.
*/
function feedDay({ first, trips }: Timetable, date: Date) {
  const size = trips[0]?.service.length ?? 0;
  let index = Math.round((Date.parse(berlinDay.format(date)) - first) / day);
  if (index >= size) index -= 7 * Math.ceil((index - size + 1) / 7);
  if (index < 0) index += 7 * Math.ceil(-index / 7);
  return index;
}
/**
Trips of a day with their start in minutes after its midnight, including last night's late ones.
*/
function tripsOn(timetable: Timetable, date: Date) {
  const index = feedDay(timetable, date);
  return timetable.trips.flatMap((trip) => {
    const found = [];
    if (trip.service[index] === "1") found.push({ trip, start: trip.start });
    if (trip.service[index - 1] === "1" && trip.start + (trip.calls.at(-1)?.minutes ?? 0) >= 1440) found.push({ trip, start: trip.start - 1440 });
    return found;
  });
}

/**
Metres driven after some minutes. A bus waits briefly at each stop, then pulls away and brakes.
*/
function driven(calls: Call[], elapsed: number) {
  const next = calls.findIndex((call) => call.exact > elapsed);
  if (next <= 0) return undefined;
  const [from, to] = [calls[next - 1], calls[next]];
  // Trains may spend several minutes at a platform between arrival and departure.
  const time = (to.arrival ?? to.exact) - from.exact;
  if (elapsed >= from.exact + time) return to.metres;
  const wait = to.arrival === undefined ? Math.min(0.25, time * 0.2) : 0;
  const part = Math.max(0, (elapsed - from.exact - wait) / (time - wait));
  return from.metres + (to.metres - from.metres) * (part * 0.6 + part * part * (3 - 2 * part) * 0.4);
}

/** Position a carriage on the curve, without the road lane offset. */
export function carriage(path: Path, metres: number) {
  const ahead = along(path, metres + 5);
  const behind = along(path, metres - 5);
  return { ...along(path, metres), angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x) };
}

const onMap = ({ path }: Trip, metres = -1, town?: number) => path.within.some(([from, to, at]) => metres >= from && metres <= to && (town === undefined || at === town));

/**
The day's plan, so that a frame only has to place the few buses on the road.
*/
export function createPlan(timetable: Timetable, date: Date) {
  const list = tripsOn(timetable, date);
  /**
  The minute a bus drives onto the map, to a quarter of a minute.
  */
  const enters = ({ trip, start }: (typeof list)[number], town: number) => {
    const end = trip.calls[trip.calls.length - 1].exact;
    let elapsed = 0;
    while (elapsed < end && !onMap(trip, driven(trip.calls, elapsed), town)) elapsed += 0.25;
    return start + elapsed;
  };
  return {
    /**
    Every line that stops in a town that day, express buses first, with its trips in the order they drive onto the map.
    */
    lines(key: string) {
      const town = timetable.towns.indexOf(key);
      if (town < 0) return []; // -1 marks stops outside the map in older feeds.
      const local = list.filter(({ trip }) => trip.calls.some((call) => call.town === town));
      const trains = new Set(local.filter(({ trip }) => trip.rail).map(({ trip }) => trip.line));
      const names = [...new Set(local.map(({ trip }) => trip.line))].toSorted((a, b) =>
        Number(trains.has(b)) - Number(trains.has(a)) || Number(isExpress(b)) - Number(isExpress(a)) || a.localeCompare(b),
      );
      return names.map((name) => ({
        name,
        rail: trains.has(name),
        trips: local
          .filter(({ trip }) => trip.line === name)
          .map((entry) => ({ trip: entry.trip, minute: enters(entry, town) }))
          .toSorted((a, b) => a.minute - b.minute),
      }));
    },
    buses(minute: number): Bus[] {
      return list.flatMap(({ trip, start }) => {
        const metres = driven(trip.calls, minute - start);
        if (metres === undefined || trip.path.within.every(([from, to]) => !(metres >= from && metres <= to))) return [];
        const spot = carriage(trip.path, metres);
        if (!trip.rail) Object.assign(spot, along(trip.path, metres, 1.7));
        return { trip, ...spot, metres, elapsed: minute - start };
      });
    },
    /**
    Buses that leave a stop soon. The last stop of a trip is an arrival, so it does not count.
    */
    departures(name: string, minute: number, count: number, rail = false) {
      return list
        .filter(({ trip }) => trip.rail === rail)
        .flatMap(({ trip, start }) =>
          trip.calls.slice(0, -1).flatMap((call) => (call.name === name && start + call.minutes >= Math.floor(minute) ? { trip, minute: start + call.minutes } : [])),
        )
        .toSorted((a, b) => a.minute - b.minute)
        .slice(0, count);
    },
  };
}
export type Plan = ReturnType<typeof createPlan>;

/**
The timetable names of a stop on the map. Both directions can carry slightly different spots.
*/
export function stopAt({ stops }: Timetable, x: number, y: number) {
  let best: { name: string; far: number } | undefined;
  for (const [name, spot] of stops) {
    const far = Math.hypot(spot.x - x, spot.y - y);
    if (far < (best?.far ?? 90)) best = { name, far };
  }
  return best?.name;
}
export const isExpress = (line: string) => line.startsWith("X");
/**
"Geretsried, Rathaus B11" reads better without the town. Names like "Gelting, Am Bach" lose nothing on a map either.
*/
export const shortStop = (name: string) => name.replace(/^[^,]+, /, "");
