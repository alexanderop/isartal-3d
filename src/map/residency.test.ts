import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { decodeCity } from "./city";
import { residentTowns, towns } from "./towns";
import { createWorld } from "./world";

const loaded = new Map(towns.map((town) => [town.key, town]));
const border = { x: 4000, y: -2500, distance: 500 };

it("keeps fewer models at the junction on a phone", () => {
  expect(residentTowns(border, true, loaded, "geretsried", []).size).toBe(2);
  expect(residentTowns(border, false, loaded, "geretsried", []).size).toBe(3);
});

it("retains a full bus route across a boundary, then evicts distant towns after getting off", () => {
  const centre = { x: 7700, y: -11900, distance: 105 };
  const path = ["bad-toelz", "geretsried", "wolfratshausen"];
  expect(residentTowns(centre, true, loaded, "bad-toelz", path)).toEqual(new Set(path));
  expect(residentTowns(centre, true, loaded, "bad-toelz", [])).toEqual(new Set(["bad-toelz"]));
});

it("uses separate arrival and departure thresholds to avoid thrashing", () => {
  const near = { x: -2600, y: 3990, distance: 600 };
  expect(residentTowns(near, true, new Map(), "wolfratshausen", []).has("geretsried")).toBe(false);
  expect(residentTowns(near, true, loaded, "wolfratshausen", []).has("geretsried")).toBe(true);
});

it("forgets ground, boundaries and old model identities on both rounds of a trip", () => {
  const world = createWorld();
  const model = (key: string) => decodeCity(Uint8Array.from(gunzipSync(
    readFileSync(new URL(`../data/towns/${key}.bin`, import.meta.url)),
  )).buffer);
  world.add(model("bad-toelz"));
  const bounds = world.bounds();
  for (let pass = 0; pass < 2; pass++) {
    const city = model("geretsried");
    world.add(city);
    expect(world.cityAt(53, 252)).toBe(city);
    world.remove(city);
    expect(world.cityAt(53, 252)).toBeUndefined();
    expect(world.bounds()).toEqual(bounds);
  }
});

it("does not fetch a model for an empty corner of its surrounding rectangle", () => {
  const close = { x: 1350, y: -520, distance: 100 };
  expect(residentTowns(close, false, new Map(), "geretsried", [])).toEqual(new Set(["geretsried"]));
});

it("keeps the existing model under the selected forest on phones", () => {
  const forest = { x: 2465, y: -687, distance: 200 };
  expect(residentTowns(forest, true, new Map(), "wolfratshauser-forst", []))
    .toEqual(new Set(["wolfratshauser-forst", "geretsried"]));
});
