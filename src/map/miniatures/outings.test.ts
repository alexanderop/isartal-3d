import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { InstancedMesh } from "three";
import { expect, it } from "vitest";
import { decodeCity, type City } from "../city";
import { createWorld } from "../world";
import { createOutings } from "./outings";
import type { Frame } from "./types";

function model(town: string) {
  const packed = readFileSync(new URL("../../data/towns/" + town + ".bin", import.meta.url));
  return decodeCity(Uint8Array.from(gunzipSync(packed)).buffer);
}

// Check against the town's quantised OSM geometry, independent of the animation.
function nearPath(city: City, x: number, y: number) {
  const roads = city.section("roads"), p = city.section("roadPoints");
  const count = roads.length / 3, n = p.length / 2;
  const u = (x - city.offset[0]) / city.unit, v = (y - city.offset[1]) / city.unit;
  let start = 0;
  for (let i = 0; i < count; i++) {
    const end = start + roads[2 * count + i];
    if ((roads[i] & 7) >= 3) for (let j = start; j < end - 1; j++) {
      const dx = p[j + 1] - p[j], dy = p[n + j + 1] - p[n + j];
      const a = u - p[j], b = v - p[n + j];
      const t = Math.max(0, Math.min(1, (a * dx + b * dy) / (dx * dx + dy * dy)));
      if (Math.hypot(a - t * dx, b - t * dy) < 1.5) return true;
    }
    start = end;
  }
  return false;
}

const day: Frame = {
  view: { x: 16, y: -13794, distance: 18, tilt: 37, heading: 340 },
  date: new Date("2026-07-14"), hour: 12, seconds: 43200,
  night: 0, saver: false, reduced: false, buses: [],
};

it.each([
  ["hike", "wackersberg", 48], ["stroll", "bad-toelz", 48], ["park", "bad-heilbrunn", 42],
  ["cycle", "egling", 40], ["wedding", "dietramszell", 26],
] as const)("keeps %s on a mapped path throughout the scene", (id, town, duration) => {
  const city = model(town);
  const world = createWorld();
  world.add(city);
  const outings = createOutings(world);
  const positions = [];
  for (let elapsed = 0; elapsed <= duration; elapsed++) {
    const frame: Frame = { ...day, action: { id, elapsed } };
    expect(outings.update(frame)).toBe(true);
    const { x, y } = frame.focus!;
    expect(world.cityAt(x, y)).toBe(city);
    expect(nearPath(city, x, y)).toBe(true);
    positions.push([x, y]);
    for (const mesh of outings.group.children) {
      if (!(mesh instanceof InstancedMesh)) continue;
      expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
      expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    }
  }
  expect(positions.at(-1)).not.toEqual(positions[0]);
  if (id === "wedding") expect(positions[12]).toEqual(positions[16]);
});

it("limits everyday outings to nearby daytime views with animation enabled", () => {
  const world = createWorld();
  const park = model("bad-heilbrunn");
  world.add(park);
  const outings = createOutings(world);
  expect(outings.update(day)).toBe(true);
  for (const config of [{ hour: 23 }, { saver: true }, { reduced: true }, { view: { ...day.view, distance: 500 } }]) {
    expect(outings.update({ ...day, ...config })).toBe(false);
  }
  world.remove(park);
  expect(outings.update(day)).toBe(false);
  expect(outings.group.children.every(mesh => !mesh.visible)).toBe(true);
});
