import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { InstancedMesh } from "three";
import { expect, it } from "vitest";
import { decodeCity, type City } from "../city";
import { createWorld } from "../world";
import { createRiver } from "./river";
import type { Frame } from "./types";

function model(key: string) {
  const packed = readFileSync(new URL("../../data/towns/" + key + ".bin", import.meta.url));
  return decodeCity(Uint8Array.from(gunzipSync(packed)).buffer);
}

// Check against the same even-odd rings that paint the terrain.
function water(city: City, east: number, north: number) {
  const x = (east - city.offset[0]) / city.unit, y = (north - city.offset[1]) / city.unit;
  const rings = city.section("areaRings");
  const points = city.section("areaPoints");
  const total = points.length / 2;
  let inside = false, first = 0;
  for (let n = 0; n < rings.length / 3; n++) {
    const end = first + rings[n + 2 * rings.length / 3];
    if (city.areas[rings[n]] === "water") {
      for (let i = first, j = end - 1; i < end; j = i++) {
        const a = points[total + i], b = points[total + j];
        if ((a > y) !== (b > y) && x < (points[j] - points[i]) * (y - a) / (b - a) + points[i]) inside = !inside;
      }
    }
    first = end;
  }
  return inside;
}

const world = createWorld();
for (const town of ["wolfratshausen", "pupplinger-au", "muensing"]) world.add(model(town));
const noon: Frame = {
  view: { x: -1528, y: 4950, distance: 45, tilt: 29, heading: 305 },
  date: new Date("2026-07-14"), hour: 12, seconds: 43200,
  night: 0, saver: false, reduced: false, buses: [],
};

it.each([["raft", 45], ["sail", 40], ["swim", 30]] as const)("keeps %s on mapped water for its whole journey", (id, duration) => {
  const river = createRiver(world);
  const positions = [];
  for (let elapsed = 0; elapsed <= duration; elapsed++) {
    const state: Frame = { ...noon, action: { id, elapsed } };
    expect(river.update(state)).toBe(true);
    const { x, y } = state.focus!;
    positions.push([x, y]);
    if (id === "swim") expect(x).toBeGreaterThan(-9378 + 15);
    expect(water(world.cityAt(x, y)!, x, y)).toBe(true);
    for (const mesh of river.group.children) {
      if (!(mesh instanceof InstancedMesh)) continue;
      expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
      expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    }
  }
  expect(positions.at(-1)).not.toEqual(positions[0]);
});

it("clears ambient boats when leaving the water or saving battery", () => {
  const river = createRiver(world);
  expect(river.update(noon)).toBe(true);
  expect(river.update({ ...noon, date: new Date("2026-01-15") })).toBe(false);
  expect(river.update({ ...noon, saver: true })).toBe(false);
  expect(river.update({ ...noon, reduced: true })).toBe(false);
  expect(river.update({ ...noon, view: { ...noon.view, distance: 5000 } })).toBe(false);
  expect(river.group.children.every(mesh => !mesh.visible)).toBe(true);
});
