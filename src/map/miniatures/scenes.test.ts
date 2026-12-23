import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { decodeCity } from "../city";
import { towns } from "../towns";
import { createWorld } from "../world";
import { visits } from "./scenes";

it("gives every area a visit and places each camera target on terrain loaded for that visit", () => {
  expect(new Set(visits.map(v => v.id)).size).toBe(visits.length);
  expect(new Set(visits.map(v => v.town))).toEqual(new Set(towns.map(t => t.key)));
  const models = new Map(towns.map(({ key }) => {
    const data = readFileSync(new URL(`../../data/towns/${key}.bin`, import.meta.url));
    return [key, decodeCity(Uint8Array.from(gunzipSync(data)).buffer)];
  }));
  for (const { id, view, town, nearby = [] } of visits) {
    const world = createWorld();
    for (const key of [town, ...nearby]) world.add(models.get(key)!);
    expect(world.cityAt(view.x, view.y), id).toBeDefined();
  }
});
