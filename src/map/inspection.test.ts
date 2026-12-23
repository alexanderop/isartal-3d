import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Raycaster, Vector3 } from "three";
import { expect, it } from "vitest";
import { decodeCity } from "./city";
import { buildingTap, inspectBuilding } from "./inspection";
import { buildings } from "./meshes";
import { first, firstAtlas } from "./towns";

const city = decodeCity(Uint8Array.from(gunzipSync(readFileSync(new URL("../data/towns/geretsried.bin", import.meta.url)))).buffer);
const houses = buildings(city, { uRise: { value: 1.3 } });

it("picks the town hall roof on the shipped mesh and lists its places", () => {
  const x = 53.4;
  const y = 252.5;
  const [hit] = new Raycaster(new Vector3(x, 500, -y), new Vector3(0, -1, 0)).intersectObject(houses.mesh);
  expect(hit.face).toBeDefined();
  const building = houses.buildingAt(hit.face!.a);
  const result = inspectBuilding(first.key, { x, y, building }, firstAtlas.places, city.streets);
  expect(result.inside.map(p => p.id)).toContain("rathaus-geretsried");
  expect(result.inside.length).toBeGreaterThan(1);
});

it("distinguishes towns with matching building numbers and finds a street without inventing an address", () => {
  const hit = { x: 8, y: 0, building: 5390 };
  const labels = city.streets.slice(0, 2);
  const place = firstAtlas.places.find(p => p.id === "rathaus-geretsried")!;
  expect(inspectBuilding(first.key, hit, [place], labels).inside).toEqual([place]);
  const result = inspectBuilding("elsewhere", hit, [place], [["A", 0, 0, 0, 1], ["B", 10, 0, 1, 0]]);
  expect(result.inside).toEqual([]);
  expect(result.nearest).toBe("B");
});

it("ignores drags back to the same point, pinches, cancellations and secondary clicks", () => {
  const tap = buildingTap();
  const down = { clientX: 2, clientY: 3, pointerId: 1, button: 0, isPrimary: true };
  tap.down(down);
  tap.move({ ...down, clientY: 12 });
  expect(tap.up(down)).toBe(false);
  tap.down(down);
  tap.down({ ...down, pointerId: 2, isPrimary: false });
  expect(tap.up(down)).toBe(false);
  tap.down(down);
  tap.cancel();
  expect(tap.up(down)).toBe(false);
  tap.down({ ...down, button: 2 });
  expect(tap.up(down)).toBe(false);
  tap.down(down);
  expect(tap.up({ ...down, clientY: 4 })).toBe(true);
});
