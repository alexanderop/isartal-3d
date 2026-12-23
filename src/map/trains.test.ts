import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createPlan, readTimetable } from "./buses";

const timetable = readTimetable(JSON.parse(readFileSync(new URL("../data/buses.json", import.meta.url), "utf8")));
const plan = createPlan(timetable, new Date(timetable.first + 8.5 * 86_400_000));

describe("scheduled trains", () => {
  it.each([
    ["wolfratshausen", "Wolfratshausen", "S7"],
    ["bad-toelz", "Bad Tölz", "RB 56"],
  ])("rides the line through %s and offers station departures", (town, station, line) => {
    const trains = plan.lines(town).find((entry) => entry.rail && entry.name === line);
    expect(trains).toBeDefined();
    const departures = plan.departures(station, 600, 4, true);
    expect(departures).toHaveLength(4);
    for (const { trip, minute } of departures) {
      expect(trip.line).toBe(line);
      expect(trip.calls.at(-1)?.name).not.toBe(station);
      const train = plan.buses(minute).find((vehicle) => vehicle.trip === trip);
      expect(train?.metres).toBe(trip.calls.find((call) => call.name === station)?.metres);
      expect(trip.path.x.length).toBeGreaterThan(10);
    }
    const ride = trains!.trips.find(({ minute }) => minute >= 600)!;
    expect(plan.buses(ride.minute + 0.3).some(({ trip }) => trip === ride.trip)).toBe(true);
    expect(plan.departures(station, 600, 6).some(({ trip }) => trip.rail)).toBe(false);
  });

  it("waits at Bad Tölz until scheduled departure", () => {
    const { trip, minute } = plan.departures("Bad Tölz", 600, 6, true).find(({ trip }) =>
      trip.calls.some((c) => c.name === "Bad Tölz" && c.arrival !== undefined && c.arrival < c.minutes),
    )!;
    const position = (time: number) => plan.buses(time).find((vehicle) => vehicle.trip === trip)?.metres;
    expect(position(minute - 0.5)).toEqual(position(minute));
    expect(position(minute + 0.5)).toBeGreaterThan(position(minute)!);
  });
});
