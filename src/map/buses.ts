/* Reads data/buses.json, written by tools/buses.py from the MVV timetable.
 * Positions are interpolated from the timetable, not live tracking. */
import { approach, opening, travel, type Approach } from "./busMotion";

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
  patterns: [path: number, stops: [name: number, metres: number, minutes: number, town: number, arrival?: number][], rail: boolean][];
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
  Simulated departure in minutes from the first stop. Published minutes remain unchanged.
  */
  exact: number;
  arrival?: number;
  approach?: Approach;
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
  /** Metres per second. */
  speed: number;
  braking: boolean;
  /** Fraction of door travel, from closed to fully open. */
  doors: number;
  stoppedAt?: string;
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

function segmentAt(length: Float64Array, metres: number) {
  let [low, high] = [0, length.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (length[middle] <= metres) low = middle;
    else high = middle;
  }
  return low;
}

function along({ x, y, length }: Path, metres: number) {
  const low = segmentAt(length, metres);
  const high = low + 1;
  const size = length[high] - length[low] || 1;
  const part = Math.min(1, Math.max(0, (metres - length[low]) / size));
  return { x: x[low] + (x[high] - x[low]) * part, y: y[low] + (y[high] - y[low]) * part };
}

export function readTimetable(feed: Feed): Timetable {
  const paths = feed.paths.map((path) => unpackPath(path));
  const stops = new Map<string, { x: number; y: number }>();
  const patterns = feed.patterns.map(([index, list, rail]) => {
    const path = paths[index];
    const point = (metres: number) => along(path, metres);
    const calls: Call[] = [];
    for (const [name, metres, minutes, town, arrival] of list) {
      const call: Call = { name: feed.words[name], metres, minutes, town, exact: minutes, arrival };
      const previous = calls.at(-1);
      if (!rail && previous) {
        call.approach = approach(point, previous, call);
        call.exact = call.approach.departure;
      }
      calls.push(call);
      // Bus bays can share a name with the adjacent railway station.
      if (!rail && town >= 0 && !stops.has(call.name)) stops.set(call.name, point(metres));
    }
    return { path, calls, rail };
  });
  const trips = feed.trips.map(([pattern, line, headsign, service, start], n): Trip => {
    const [name, color, text] = feed.lines[line];
    return { key: String(n), line: name, color, text, to: feed.words[headsign], start, service: feed.services[service], ...patterns[pattern] };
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
    if (trip.service[index - 1] === "1" && trip.start + (trip.calls.at(-1)?.exact ?? 0) >= 1440) found.push({ trip, start: trip.start - 1440 });
    return found;
  });
}

/** Sample a shared profile without integrating frame by frame. */
function driven(calls: Call[], elapsed: number) {
  if (elapsed < 0 || elapsed >= calls[calls.length - 1].exact) return;
  const next = calls.findIndex((call) => call.exact > elapsed);
  const [from, to] = [calls[next - 1], calls[next]];
  const leg = to.approach;
  const arrival = leg?.arrival ?? to.arrival ?? to.exact;
  if (elapsed >= arrival) {
    const doors = leg ? opening((elapsed - arrival) * 60, (to.exact - elapsed) * 60) : 0;
    return { metres: to.metres, speed: 0, braking: false, stoppedAt: to.name, doors };
  }
  if (leg) {
    const { distance, speed, braking } = travel(leg, (elapsed - from.exact) * 60);
    return { metres: from.metres + distance, speed, braking, doors: 0 };
  }
  // Trains follow the published arrival and departure times at each platform.
  const time = arrival - from.exact;
  const part = (elapsed - from.exact) / time;
  const metres = from.metres + (to.metres - from.metres) * (part * 0.6 + part * part * (3 - 2 * part) * 0.4);
  const speed = (to.metres - from.metres) * (0.6 + 2.4 * part * (1 - part)) / (time * 60);
  return { metres, speed, braking: part > 0.5, doors: 0 };
}

/** Position a carriage on the curve, without the road lane offset. */
export function carriage(path: Path, metres: number) {
  const ahead = along(path, metres + 5);
  const behind = along(path, metres - 5);
  return { ...along(path, metres), angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x) };
}

/**
Average the road heading over the length of the bus before applying the lane
offset. Averaging angles instead of vectors keeps a smooth turn even where
GTFS doubles back on exactly the same road at a terminus.
*/
function roadPosition(path: Path, metres: number) {
  const { x, y, length } = path;
  const last = length[length.length - 1];
  const start = Math.max(0, metres - 6);
  const end = Math.min(last, metres + 6);
  let angle = 0;
  let previous = 0;
  for (let i = segmentAt(length, start); i + 1 < length.length && length[i] < end; i++) {
    const heading = Math.atan2(y[i + 1] - y[i], x[i + 1] - x[i]);
    const change = heading - previous;
    const turn = Math.atan2(Math.sin(change), Math.cos(change));
    // For ambiguous U-turns always turn left, towards the opposing lane.
    previous += turn < -Math.PI + 0.15 ? turn + 2 * Math.PI : turn;
    angle += previous * (Math.min(end, length[i + 1]) - Math.max(start, length[i]));
  }
  angle /= end - start || 1;
  const span = Math.max(0, Math.min(4, metres, last - metres));
  const front = along(path, metres + span);
  const rear = along(path, metres - span);
  const centre = along(path, metres);
  return {
    x: (front.x + 2 * centre.x + rear.x) / 4 + 1.7 * Math.sin(angle),
    y: (front.y + 2 * centre.y + rear.y) / 4 - 1.7 * Math.cos(angle),
    angle,
  };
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
    while (elapsed < end && !onMap(trip, driven(trip.calls, elapsed)?.metres, town)) elapsed += 0.25;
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
        const state = driven(trip.calls, minute - start);
        if (!state || !onMap(trip, state.metres)) return [];
        const spot = trip.rail ? carriage(trip.path, state.metres) : roadPosition(trip.path, state.metres);
        return { trip, ...spot, ...state, elapsed: minute - start };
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
export const shortStop = (name: string) => {
  const local = name.replace(/^[^,]+, /, "");
  return /^(Abzw\.?|Bahnhof|Rathaus|Ortsmitte|Kirche|Schule)$/i.test(local) ? name : local;
};
