import { expect, it } from "vitest";
import { overview } from "./overview";
import { homeOf, towns } from "./towns";

it("includes selectable outlines and distinct numbered badges for every area", () => {
  const { regions, width, height, project } = overview(towns);
  expect(regions.map(region => region.key)).toEqual(towns.map(town => town.key));
  for (const { polygons, badge } of regions) {
    expect(polygons.length).toBeGreaterThan(0);
    for (const points of polygons) expect(points.split(" ").length).toBeGreaterThan(2);
    expect(badge.x).toBeGreaterThan(10);
    expect(badge.x).toBeLessThan(width - 10);
    expect(badge.y).toBeGreaterThan(10);
    expect(badge.y).toBeLessThan(height - 10);
    for (const town of towns) for (const phone of [true, false]) {
      const home = homeOf(town, phone);
      const point = project(home.x, home.y);
      expect(Math.hypot(point.x - badge.x, point.y - badge.y)).toBeGreaterThanOrEqual(25);
    }
    for (const other of regions) {
      if (other.badge === badge) continue;
      expect(Math.hypot(badge.x - other.badge.x, badge.y - other.badge.y)).toBeGreaterThan(22);
    }
  }
});

it("shows camera movement at equal scale with north up", () => {
  const { project } = overview(towns);
  const a = project(100, 800);
  const b = project(1100, 1800);
  expect(a.y).toBeGreaterThan(b.y);
  expect(b.x - a.x).toBeCloseTo(a.y - b.y);
});
