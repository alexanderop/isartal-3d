import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { decodeCity } from "../city";
import { createWorld } from "../world";
import { createFire, drillPosition } from "./fire";
import type { Frame } from "./types";

it("drives out of the south station, stops for the drill and returns without jumping", () => {
  const route = Array.from({ length: 391 }, (_, i) => drillPosition(2 + i / 10));
  const jumps = route.slice(1).map(({ x, y }, i) => Math.hypot(x - route[i].x, y - route[i].y));
  expect(Math.max(...jumps)).toBeLessThan(1.7);
  expect(drillPosition(19)).toEqual(drillPosition(23));
  expect(drillPosition(19).x).toBeCloseTo(1887.6);
  expect(route.at(-1)?.x).toBeCloseTo(route[0].x);
  expect(route.at(-1)?.y).toBeCloseTo(route[0].y);
});

it("signals the drill to traffic only while the truck is outside, including after a time jump", () => {
  const world = createWorld();
  const raw = readFileSync(new URL("../../data/towns/geretsried.bin", import.meta.url));
  const city = decodeCity(Uint8Array.from(gunzipSync(raw)).buffer);
  world.add(city);
  const fire = createFire(world);
  function at(elapsed: number) {
    const frame: Frame = {
      action: { id: "fire", elapsed }, view: { x: 1935, y: -2253, distance: 80, heading: 18, tilt: 37 },
      buses: [], date: new Date(), hour: 12, seconds: 43200, night: 0, reduced: false, saver: false,
    };
    fire.update(frame);
    return frame.emergency;
  }
  expect(at(0)).toBeUndefined();
  const truck = at(8);
  expect(truck).toBeDefined();
  expect(at(42)).toBeUndefined();
  expect(at(8)).toEqual(truck);
  world.remove(city);
  expect(at(8)).toBeUndefined();
  expect(fire.group.visible).toBe(false);
});
