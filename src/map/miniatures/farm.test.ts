import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { decodeCity } from "../city";
import { createWorld } from "../world";
import { createFarm, tractorAt } from "./farm";
import type { Frame } from "./types";

it("mows successive rows in opposite directions and returns clear of the pasture fence", () => {
  expect(tractorAt(4.5)).toEqual({ x: 0, y: -7, heading: 0 });
  expect(tractorAt(16.5).x).toBeCloseTo(0);
  expect(tractorAt(16.5)).toMatchObject({ y: -1, heading: Math.PI });
  expect(tractorAt(60)).toEqual(tractorAt(0));
  const path = Array.from({ length: 601 }, (_, i) => tractorAt(i / 10));
  const jumps = path.slice(1).map(({ x, y }, i) => Math.hypot(x - path[i].x, y - path[i].y));
  expect(Math.max(...jumps)).toBeLessThan(0.39);
  expect(Math.min(...path.map(point => point.y))).toBeGreaterThan(-10);
});

it("respects seasons, replay and the removal of the local model", () => {
  const raw = readFileSync(new URL("../../data/towns/koenigsdorf.bin", import.meta.url));
  const city = decodeCity(Uint8Array.from(gunzipSync(raw)).buffer);
  const world = createWorld();
  world.add(city);
  const farm = createFarm(world);
  const noon: Frame = {
    view: { x: 1096, y: -8930, distance: 93, heading: 12, tilt: 44 },
    buses: [], date: new Date(2026, 6, 12), hour: 12, seconds: 43200, night: 0, reduced: false, saver: false,
  };
  expect(farm.update(noon)).toBe(true);
  const winter = { ...noon, date: new Date(2026, 0, 12) };
  expect(farm.update(winter)).toBe(false);
  const replay = { ...winter, action: { id: "farm", elapsed: 32 } };
  expect(farm.update(replay)).toBe(true);
  expect(farm.group.visible).toBe(true);
  world.remove(city);
  expect(farm.update(replay)).toBe(false);
  expect(farm.group.visible).toBe(false);
});
