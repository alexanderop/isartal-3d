import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { decodeCity } from "../city";
import { createWorld } from "../world";
import { createSport, footballAt, rallyAt } from "./sport";
import type { Frame } from "./types";

it("sends attacks to opposite keepers and returns the ball to midfield", () => {
  expect(footballAt(11)).toMatchObject({ x: 49.5, y: 2.4, z: 1.39 });
  expect(Math.hypot(footballAt(18).x, footballAt(18).y)).toBeCloseTo(0);
  expect(footballAt(29)).toMatchObject({ x: -49.5, y: -2.4, z: 1.39 });
  expect(footballAt(36)).toEqual(footballAt(0));
});

it("clears the tennis net, bounces inside the court and reaches the opposite racket", () => {
  expect(rallyAt(0.8).z).toBeGreaterThan(1.05);
  const bounce = rallyAt(1.6 * 0.77);
  expect(bounce.z).toBeCloseTo(0.13);
  expect(bounce.x).toBeGreaterThan(0);
  expect(bounce.x).toBeLessThan(11.9);
  expect(Math.abs(bounce.y)).toBeLessThan(4.1);
  expect(rallyAt(1.6)).toMatchObject({ x: 11, y: 2.1 });
});

it("replays each sport after hours only while Geretsried is loaded", () => {
  const raw = readFileSync(new URL("../../data/towns/geretsried.bin", import.meta.url));
  const city = decodeCity(Uint8Array.from(gunzipSync(raw)).buffer);
  const world = createWorld();
  world.add(city);
  const sport = createSport(world);
  for (const [id, x, y] of [["football", 790.68, -274.44], ["tennis", 783.3, 1113], ["fans", 1139, -296]] as const) {
    const frame: Frame = {
      view: { x, y, heading: 59, distance: 60, tilt: 45 },
      buses: [], date: new Date(2026, 6, 12), hour: 0, seconds: 0, night: 1, reduced: false, saver: true,
    };
    expect(sport.update(frame)).toBe(false);
    frame.action = { id, elapsed: 11 };
    expect(sport.update(frame)).toBe(true);
    if (id === "football") expect(frame.focus?.y).toBeGreaterThan(y + 30);
    world.remove(city);
    expect(sport.update(frame)).toBe(false);
    world.add(city);
  }
});
