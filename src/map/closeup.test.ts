import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";
import { decodeCity } from "./city";
import { createBenches, createLife } from "./life";
import { firstAtlas } from "./towns";
import { createWorld } from "./world";

const city = decodeCity(Uint8Array.from(gunzipSync(readFileSync(new URL("../data/towns/geretsried.bin", import.meta.url)))).buffer);
const hall = { x: 53, y: 252, distance: 150 };

it("draws nearby mapped benches at ground level and culls the rest", () => {
  const { mesh, show } = createBenches(city, firstAtlas.benches);
  show(hall.x, hall.y);
  const local = firstAtlas.benches.filter(([x, y]) => Math.hypot(x - hall.x, y - hall.y) <= 800);
  expect(local.length).toBeGreaterThan(0);
  expect(local.length).toBeLessThan(firstAtlas.benches.length);
  expect(mesh.count).toBe(local.length);
  const placement = new Matrix4();
  mesh.getMatrixAt(0, placement);
  const [x, y] = local[0];
  const seat = new Vector3().setFromMatrixPosition(placement);
  expect(seat.x).toBeCloseTo(x);
  expect(seat.z).toBeCloseTo(-y);
  expect(seat.y).toBeCloseTo(city.heightAt(x, y));
  show(5000, 5000);
  expect(mesh.count).toBe(0);
});

it("keeps the midday town centre quieter than a crowd and clears it in saver mode", () => {
  const world = createWorld();
  world.add(city);
  const life = createLife(world, 600, { value: 0 });
  life.settle(city, firstAtlas.places);
  const atNoon = life.walk(hall, 12, 0, true);
  expect(atNoon).toBeGreaterThan(0);
  expect(atNoon).toBeLessThan(160);
  expect(life.walk(hall, 3, 0, true)).toBeLessThan(atNoon);
  expect(life.walk(hall, 12, 0, false)).toBe(0);
  life.remove(city);
  expect(life.walk(hall, 12, 0, true)).toBe(0);
  life.dispose();
});
