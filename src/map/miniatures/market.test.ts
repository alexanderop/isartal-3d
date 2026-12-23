import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { InstancedMesh } from "three";
import { expect, it } from "vitest";
import { decodeCity } from "../city";
import { createWorld } from "../world";
import { createMarket } from "./market";

const raw = readFileSync(new URL("../../data/towns/geretsried.bin", import.meta.url));
const city = decodeCity(Uint8Array.from(gunzipSync(raw)).buffer);

function visit() {
  const world = createWorld();
  world.add(city);
  const scene = createMarket(world);
  function at(date: string, hour: number, elapsed?: number, id = "market") {
    scene.update({
      date: new Date(date), hour, seconds: hour * 3600, night: 0, saver: false, reduced: false,
      view: { x: 135, y: 301, distance: 36, heading: 30, tilt: 38 }, buses: [],
      action: elapsed === undefined ? undefined : { id, elapsed },
    });
    if (!scene.group.visible) return 0;
    let count = 0;
    for (const mesh of scene.group.children) {
      if (!(mesh instanceof InstancedMesh)) continue;
      expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
      expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
      count += mesh.count;
    }
    return count;
  }
  return { world, at, scene };
}

it("sets up the Tuesday market, packs up at lunchtime and adds Advent decorations in December", () => {
  const { at } = visit();
  const tuesday = "2026-06-02T09:00:00Z";
  const busy = at(tuesday, 9);
  expect(busy).toBeGreaterThan(0);
  expect(at(tuesday, 7)).toBe(0);
  expect(at(tuesday, 7.3)).toBeLessThan(busy);
  expect(at(tuesday, 12.7)).toBeLessThan(busy);
  expect(at(tuesday, 13)).toBe(0);
  expect(at("2026-06-03T09:00:00Z", 9)).toBe(0);
  expect(at("2026-12-22T09:00:00Z", 9)).toBeGreaterThan(busy);
});

it("can replay the market on Wednesday and clears the scene when the town unloads", () => {
  const { world, at } = visit();
  const show = (elapsed: number) => at("2026-06-03T09:00:00Z", 10, elapsed);
  expect(show(20)).toBeGreaterThan(show(2));
  expect(show(20)).toBeGreaterThan(show(50));
  expect(show(53)).toBe(0);
  world.remove(city);
  expect(show(20)).toBe(0);
});

it("hosts a separate concert with moving dancers and gives the plaza back to the market", () => {
  const { at, scene } = visit();
  const day = "2026-06-02T09:00:00Z";
  const market = at(day, 9);
  const concert = at(day, 9, 0, "festival");
  expect(concert).toBeGreaterThan(0);
  expect(concert).not.toBe(market);
  const panels = scene.group.children[0] as InstancedMesh;
  const snapshot = panels.instanceMatrix.array.slice();
  expect(at(day, 9, 5, "festival")).toBe(concert);
  expect(panels.instanceMatrix.array).not.toEqual(snapshot);
  expect(at(day, 9)).toBe(market);
});

it("replays the decorated Advent market outside market hours without changing the summer scene", () => {
  const { at } = visit();
  const day = "2026-06-03T14:00:00Z";
  const summer = at(day, 16, 20);
  const advent = at(day, 16, 20, "advent");
  expect(advent).toBeGreaterThan(summer);
  expect(advent).toBe(at("2026-12-22T09:00:00Z", 9));
  expect(at(day, 16, 53, "advent")).toBe(0);
  expect(at(day, 16, 20)).toBe(summer);
  expect(at(day, 16)).toBe(0);
});
