import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { landscape } from "../../tools/valley";
import { createPlan, readTimetable, stopAt } from "./buses";
import { decodeCity } from "./city";
import { decodePast, residents } from "./history";
import { distanceToOutline } from "./overview";
import { declutter } from "./labels";
import { readAtlas, searchPlaces } from "./places";
import { atHour, daylight, sunAt } from "./sun";
import { stops } from "./tour";
import { distanceTo, first, homeOf, townOf, towns } from "./towns";
import { createWorld } from "./world";

const file = (name: string) => readFileSync(new URL(`../data/${name}`, import.meta.url));
const everyTown = towns.map(({ key }) => ({
  key,
  city: decodeCity(Uint8Array.from(gunzipSync(file(`towns/${key}.bin`))).buffer),
  places: readAtlas(key, JSON.parse(file(`towns/${key}.json`).toString())).places,
}));
const [{ city, places }] = everyTown;

const kinds = (query: string) => [...new Set(searchPlaces(places, query).map((place) => place.kind))];

describe("finding a place", () => {
  it.each([
    ["Schwimmbad", "Swimming pool"],
    ["Apotheke", "Pharmacy"],
    ["Zahnarzt", "Dentist"],
    ["Bäcker", "Bakery"],
    ["gym", "Gym"],
    ["Bushaltestelle", "Bus stop"],
  ])("puts the right kind first for %s", (query, kind) => {
    expect(searchPlaces(places, query)[0].kind).toBe(kind);
  });

  it("does not answer a specific word with the whole category", () => {
    expect(kinds("Apotheke")).toEqual(["Pharmacy"]);
    expect(kinds("Schwimmbad")).toEqual(["Swimming pool"]);
  });
});

describe.each(everyTown)("map of $key", ({ key, city, places }) => {
  const [left, north] = city.offset;

  it("preserves the outline and elevation samples on the distant terrain", () => {
    const compressed = landscape(city);
    const small = decodeCity(Uint8Array.from(gunzipSync(compressed)).buffer);
    expect(compressed.length).toBeLessThan(file(`towns/${key}.bin`).length);
    expect(small.columns * small.rows).toBeLessThan(city.columns * city.rows / 20);
    expect(small.offset).toEqual(city.offset);
    expect(small.edgeEnds).toEqual(city.edgeEnds);
    const edge = city.section("edge");
    expect(small.section("edge").every((value, i) => value === edge[i])).toBe(true);
    const x = small.step * Math.floor(small.columns / 2) - small.width / 2;
    const y = small.step * Math.floor(small.rows / 2) - small.depth / 2;
    expect(Math.abs(small.heightAt(x, y) - city.heightAt(x, y))).toBeLessThan(0.1);
  });

  it("ships places and buildings from the same build", () => {
    const [counts, origins] = [city.section("buildingCounts"), city.section("buildingOrigins")];
    const total = counts.length / 2;
    const linked = places.filter((place) => place.building !== undefined);
    if (!towns.find(town => town.key === key)?.nature) expect(linked.length).toBeGreaterThan(places.length / 4);
    expect(linked.every(({ building }) => building !== undefined && building >= 0 && building < total)).toBe(true);
    // A stale list would point at unrelated houses across town.
    const far = linked.filter(({ x, y, building = 0 }) => Math.hypot(origins[building] * city.unit + left - x, origins[total + building] * city.unit + north - y) > 250);
    expect(far.map((place) => place.name)).toEqual([]);
  });

  it("gives its places names no other town uses", () => {
    if (key !== "geretsried") expect(places.filter(({ id }) => !id.startsWith(`${key}-`))).toEqual([]);
  });
});

describe("the shared map", () => {
  const world = createWorld();
  for (const each of everyTown) world.add(each.city);

  it("stands every place on or above ground, also where a town begins on its neighbour's model", () => {
    const all = everyTown.flatMap((each) => each.places);
    expect(all.filter(({ x, y }) => !world.cityAt(x, y)).map((place) => place.name)).toEqual([]);
    expect(all.filter(({ x, y, top }) => top + 0.5 < world.heightAt(x, y)).map((place) => place.name)).toEqual([]);
  });

  it("leads from Geretsried to both neighbours without a gap or a step", () => {
    // The Isar road to the south and the B 11 to the north, every 25 metres across the border.
    for (const [x0, y0, x1, y1] of [[3500, -1750, 4900, -3900], [-2400, 2700, -2700, 3300]]) {
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 25);
      const walk = Array.from({ length: steps }, (_, n) => [x0 + ((x1 - x0) * n) / steps, y0 + ((y1 - y0) * n) / steps]);
      expect(walk.filter(([x, y]) => !world.cityAt(x, y))).toEqual([]);
      const heights = walk.map(([x, y]) => world.heightAt(x, y));
      expect(Math.max(...heights.slice(1).map((height, n) => Math.abs(height - heights[n])))).toBeLessThan(12);
      expect(new Set(walk.map(([x, y]) => world.cityAt(x, y))).size).toBe(2);
    }
  });
});

describe("declutter", () => {
  it("keeps the more important of two overlapping pins and names it", () => {
    const at = { x: 100, y: 100, width: 120 };
    expect(declutter([{ ...at, rank: 5 }, { ...at, x: 104, rank: 1 }], 400, 600, []).map(pin => pin.mode)).toEqual(["dot", "label"]);
  });
});

describe("the sun over Geretsried", () => {
  const winter = new Date("2026-12-22T11:00:00Z");
  const summer = new Date("2026-06-21T10:00:00Z");

  it.each([
    // Published for Munich, 25 km north-east: 08:01 to 16:23 and 05:13 to 21:17.
    [winter, 8.02, 16.38],
    [summer, 5.22, 21.28],
  ])("rises and sets when the almanac says so on %s", (day, rise, set) => {
    const light = daylight(day);
    expect(Math.abs(light.rise - rise)).toBeLessThan(0.1);
    expect(Math.abs(light.set - set)).toBeLessThan(0.1);
  });

  it("stands in the south at midday, low in winter and high in summer", () => {
    const [low, high] = [sunAt(atHour(winter, 12.25)), sunAt(atHour(summer, 13.25))];
    expect(low.azimuth).toBeCloseTo(180, -1);
    expect(low.altitude).toBeCloseTo(18.7, 0);
    expect(high.altitude).toBeCloseTo(65.6, 0);
  });
});

describe("the story", () => {
  it("keeps every highlighted stop on its building", () => {
    const [counts, origins] = [city.section("buildingCounts"), city.section("buildingOrigins")];
    const near = (building: number, at: { x: number; y: number }) =>
      Math.hypot(origins[building] * city.unit - at.x, origins[counts.length / 2 + building] * city.unit - at.y);
    // Numbers shift when the map is rebuilt, and these stops would light up a stranger's house.
    for (const { building, spot } of stops) if (building !== undefined && spot) expect(near(building, spot)).toBeLessThan(60);
  });
});

describe("the past", () => {
  const past = decodePast(Uint8Array.from(gunzipSync(readFileSync(new URL("../data/history.bin", import.meta.url)))).buffer);
  const standing = (year: number) => past.years.filter((built) => built <= year).length;

  it("dates every building of the current map", () => {
    // history.bin follows the order of city.bin, so both have to come from the same build.
    expect(past.years).toHaveLength(city.section("buildingCounts").length / 2);
  });

  it("shows highlighted buildings by the time their stop begins", () => {
    for (const { building, years } of stops) if (building !== undefined) expect(past.years[building]).toBeLessThanOrEqual(years[1]);
  });

  it("grows from a hamlet to a town", () => {
    expect(standing(1722)).toBeLessThan(10);
    expect(standing(1970)).toBeGreaterThan(10 * standing(1950));
    expect(standing(2026)).toBe(past.years.length);
  });

  it("counts residents only since the municipality exists", () => {
    expect([1949, 1950, 1970, 2026].map(residents)).toEqual([undefined, 3200, 16200, 26000]);
  });
});

describe("buses", () => {
  const timetable = readTimetable(JSON.parse(readFileSync(new URL("../data/buses.json", import.meta.url), "utf8")));
  const last = new Date(timetable.first + (timetable.trips[0].service.length - 1) * 86_400_000 + 43_200_000);
  const plan = (date: Date) => createPlan(timetable, date);
  const tuesday = new Date(timetable.first + 8 * 86_400_000 + 43_200_000);

  it("does not mistake stops outside the map for towns absent from an older feed", () => {
    expect(plan(tuesday).lines("missing-town")).toEqual([]);
  });

  it("puts each bus at its stop when the timetable says so", () => {
    const today = plan(tuesday);
    const checked = timetable.trips.filter((trip) => trip.service[8] === "1").slice(0, 60).flatMap((trip) =>
      trip.calls.slice(1, -1).filter((call) => call.town >= 0).map((call) => {
        const spot = timetable.stops.get(call.name);
        const bus = today.buses(trip.start + call.exact).find((each) => each.trip === trip);
        // Both directions share a name, and their platforms can lie across a junction.
        return spot && bus ? Math.hypot(bus.x - spot.x, bus.y - spot.y) : 0;
      }),
    );
    expect(checked.length).toBeGreaterThan(200);
    expect(checked.filter((metres) => metres > 250).length / checked.length).toBeLessThan(0.03);
  });

  it("keeps buses moving forward between stops", () => {
    const { trip } = plan(tuesday).buses(12 * 60)[0];
    const track = Array.from({ length: 30 }, (_, n) => plan(tuesday).buses(12 * 60 + n / 60).find((bus) => bus.trip === trip)).filter((bus) => bus !== undefined);
    const jumps = track.slice(1).map((bus, n) => Math.hypot(bus.x - track[n].x, bus.y - track[n].y));
    // 30 metres a second would be 108 km/h.
    expect(Math.max(...jumps)).toBeLessThan(30);
  });

  it("offers every line of the day, express first, and only trips that show up in town", () => {
    const today = plan(tuesday);
    const lines = today.lines("geretsried");
    expect(lines[0].name).toBe("X970");
    expect(lines.map((line) => line.name)).toContain("378");
    // The picker moves the clock to the start of a trip, so its bus has to be there.
    const lost = lines.filter(({ trips }) => today.buses(trips[0].minute + 0.3).every((bus) => bus.trip !== trips[0].trip));
    expect(lost.map((line) => line.name)).toEqual([]);
  });

  it("lists departures in order and leaves out arrivals", () => {
    const list = plan(tuesday).departures("Geretsried, Rathaus B11", 720, 5);
    expect(list).toHaveLength(5);
    expect(list.map((each) => each.minute)).toEqual(list.map((each) => each.minute).toSorted((a, b) => a - b));
    expect(list[0].minute).toBeGreaterThanOrEqual(720);
  });

  it("repeats the matching weekday once the feed has run out", () => {
    const later = new Date(last.getTime() + 21 * 86_400_000);
    expect(plan(later).buses(900).map((bus) => bus.trip.key)).toEqual(plan(last).buses(900).map((bus) => bus.trip.key));
  });

  it("finds the timetable name of nearly every bus stop on the map", () => {
    const stopsOnMap = places.filter((place) => place.kind === "Bus stop");
    const missing = stopsOnMap.filter((place) => !stopAt(timetable, place.x, place.y)).map((place) => place.name);
    expect(missing.length).toBeLessThan(stopsOnMap.length * 0.15);
  });
});

describe("the list of towns", () => {
  it("has built every town it names", () => {
    const listed: { key: string }[] = JSON.parse(file("towns.json").toString());
    expect(towns.map(({ key }) => key)).toEqual(listed.map(({ key }) => key));
  });

  it("knows the ground each model really covers", () => {
    for (const { key, city: built } of everyTown) {
      const town = towns.find((each) => each.key === key) ?? first;
      const [x, y] = built.offset;
      expect(distanceTo(town, x, y)).toBe(0);
      // The rectangle decides when a town loads, so it may not be stale.
      expect(Math.abs(town.area[2] - town.area[0] - built.width)).toBeLessThan(80);
      expect(Math.abs(town.area[3] - town.area[1] - built.depth)).toBeLessThan(80);
    }
  });

  it("looks at the town itself first", () => {
    for (const town of towns) for (const phone of [true, false]) {
      const { x, y } = homeOf(town, phone);
      expect(distanceTo(town, x, y)).toBe(0);
      expect(distanceToOutline(town.key, x, y)).toBe(0);
    }
  });

  it("finds the town of a shared link", () => {
    expect(townOf("bad-toelz-stadtmuseum").key).toBe("bad-toelz");
    expect(townOf("isarau-stadion").key).toBe("geretsried");
  });
});
