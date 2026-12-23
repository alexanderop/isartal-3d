import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createPlan, readTimetable } from "./buses";
import { resolveRide, rideLink, shareLink } from "./share";

const feed = readTimetable(JSON.parse(readFileSync(new URL("../data/buses.json", import.meta.url), "utf8")));

it("shares the selected town in the deployment subdirectory, without leaking private URL data", () => {
  const selection = { town: "bad-toelz", lang: "de", place: "bad-toelz-kurpark-bad-toelz", category: "play", open: "1" } as const;
  const url = new URL(shareLink("https://example.org/isartal-3d/?lat=55&lon=55#private", selection, true));
  expect(url.pathname).toBe("/isartal-3d/bad-toelz-de.html");
  expect(Object.fromEntries(url.searchParams)).toEqual(selection);
  expect(url.hash).toBe("");
});

it("recovers a moving trip at its Berlin date and time after a timetable reorder", () => {
  const date = new Date(feed.first + 8.5 * 86_400_000);
  const hour = 12 + 48 / 3600;
  const { trip } = createPlan(feed, date).buses(hour * 60)[0];
  const link = new URLSearchParams(rideLink(trip, date, hour));
  const reordered = { ...feed, trips: feed.trips.toReversed().map((entry, n) => ({ ...entry, key: String(n) })) };
  const shared = resolveRide(reordered, link);
  expect(shared?.trip.key).not.toBe(trip.key);
  expect(shared?.trip.calls).toEqual(trip.calls);
  expect(shared?.trip.line).toBe(trip.line);
  expect(shared?.hour).toBeCloseTo(hour);
  expect(resolveRide(feed, new URLSearchParams("ride=unknown&at=tomorrow"))).toBeUndefined();
  link.set("ride", "no longer on the timetable");
  expect(resolveRide(feed, link)).toBeUndefined();
});
