import { expect, it } from "vitest";
import { overview } from "./overview";
import { towns } from "./towns";

it("includes a selectable outline and a centre for every built town", () => {
  const { regions } = overview(towns);
  expect(regions.map(region => region.key)).toEqual(towns.map(town => town.key));
  for (const region of regions) {
    expect(region.points.split(" ").length).toBeGreaterThan(3);
    expect(region.top).toBeGreaterThan(0);
    expect(region.top).toBeLessThan(1);
    expect(region.left).toBeGreaterThan(0);
    expect(region.left).toBeLessThan(1);
  }
});

it("shows camera movement at equal scale with north up", () => {
  const { project } = overview(towns);
  const a = project(100, 800);
  const b = project(1100, 1800);
  expect(a.y).toBeGreaterThan(b.y);
  expect(b.x - a.x).toBeCloseTo(a.y - b.y);
});
