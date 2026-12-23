import { expect, it } from "vitest";
import { createPlan, readTimetable } from "./buses";

type Stops = Parameters<typeof readTimetable>[0]["patterns"][number][1];

function route(points: number[], stops: Stops) {
  const feed = readTimetable({
    first: "2026-01-01", version: "fixture", services: ["1111111"], towns: ["village"],
    lines: [["10", "#fff", "#000"]], words: ["Station", "Market", "School"],
    paths: [{ points: points.map(value => value * 5), within: [[0, 10000, 0]] }],
    patterns: [[0, stops, false]], trips: [[0, 0, 2, 0, 600]],
  });
  const plan = createPlan(feed, new Date("2026-01-01T10:00:00Z"));
  return (second: number) => plan.buses(600 + second / 60)[0];
}

it("accelerates from rest, brakes before a scheduled layover and closes its doors before moving", () => {
  const at = route([0, 0, 1000, 0], [[0, 0, 0, 0], [1, 500, 2, 0, 1], [2, 1000, 3, 0]]);
  expect(at(0).speed).toBe(0);
  expect(at(2).speed).toBeLessThan(at(10).speed);
  expect(at(58).braking).toBe(true);
  expect(at(59).speed).toBeLessThan(at(58).speed);
  expect(at(61).doors).toBeGreaterThan(0);
  expect(at(61).doors).toBeLessThan(1);
  expect(at(90)).toMatchObject({ stoppedAt: "Market", speed: 0, metres: 500, doors: 1 });
  expect(at(119.8)).toMatchObject({ metres: 500, doors: 0 });
  expect(at(121).metres).toBeGreaterThan(500);
  expect(at(121).doors).toBe(0);
  expect(at(90).metres).toBe(500);
});

it("slows for a junction and stays in the right lane on both roads", () => {
  const at = route([0, 0, 300, 0, 0, 300], [[0, 0, 0, 0], [1, 600, 1, 0]]);
  const frames = Array.from({ length: 600 }, (_, i) => at(i / 10)).filter(Boolean);
  const approach = frames.find(bus => bus.metres >= 150)!;
  const corner = frames.reduce((best, bus) => Math.abs(bus.metres - 300) < Math.abs(best.metres - 300) ? bus : best);
  const exit = frames.find(bus => bus.metres >= 450)!;
  expect(approach.y).toBeCloseTo(-1.7);
  expect(exit.x).toBeCloseTo(301.7);
  expect(corner.speed).toBeLessThan(approach.speed / 2);
  expect(corner.angle).toBeCloseTo(Math.PI / 4, 1);
});

it("turns smoothly when the recorded route retraces the same road", () => {
  const at = route([0, 0, 300, 0, -300, 0], [[0, 0, 0, 0], [1, 600, 1, 0]]);
  const frames = Array.from({ length: 600 }, (_, i) => at(i / 10)).filter(Boolean);
  const turns = frames.slice(1).map((bus, i) => Math.abs(bus.angle - frames[i].angle));
  expect(Math.max(...turns)).toBeLessThan(0.25);
  expect(frames.at(-1)?.y).toBeCloseTo(1.7);
});

it("keeps a boarding window even when successive stops share a published minute", () => {
  const at = route([0, 0, 2400, 0], [[0, 0, 0, 0], [1, 2000, 0, 0], [2, 2400, 4, 0]]);
  const frames = Array.from({ length: 240 }, (_, i) => at(i));
  expect(Math.max(...frames.map(bus => bus.speed * 3.6))).toBeLessThanOrEqual(80.001);
  expect(frames.filter(bus => bus.stoppedAt === "Market" && bus.doors === 1).length).toBeGreaterThanOrEqual(2);
  expect(frames.at(-1)).toMatchObject({ stoppedAt: "School", metres: 2400 });
  expect(at(0).trip.calls.map(call => call.minutes)).toEqual([0, 0, 4]);
});
