import { expect, it } from "vitest";
import { present } from "./history";
import { seasonalPalette } from "./town";

it("returns to the same winter after a tour through blossom, summer green and autumn", () => {
  const palette = (month: number) => seasonalPalette(month, 9999).toArray();
  expect(palette(1)).toEqual([0, 0, 1]);
  expect(palette(4)[0]).toBeGreaterThan(0.8);
  expect(palette(7)).toEqual([0, 0, 0]);
  expect(palette(10)[1]).toBeGreaterThan(0.8);
  expect(palette(12)[2]).toBeGreaterThan(0.5);
  expect(palette(12.99)[2]).toBeCloseTo(1);
  expect(palette(13)).toEqual(palette(1));
});

it("leaves historical ground, foliage and roofs untouched throughout the year", () => {
  for (let month = 1; month <= 12; month++) {
    expect(seasonalPalette(month, present).length()).toBe(0);
  }
});
