import { expect, it } from "vitest";
import { declutter } from "./labels";

const rink = { x: 180, y: 170, width: 210, rank: -3, selected: true };
const controls = [
  { left: 12, right: 270, top: 8, bottom: 42 },
  { left: 292, right: 344, top: 16, bottom: 311 },
  { left: 0, right: 360, top: 321, bottom: 844 },
];

it("gives a selected name priority over even a landmark and slides it out from under the zoom buttons", () => {
  const [chosen, other] = declutter([rink, { ...rink, selected: false, named: true, rank: 0 }], 360, 844, controls);
  expect(chosen.mode).toBe("label");
  expect(chosen.flip ? chosen.x + 15 : chosen.x - 15 + rink.width).toBeLessThan(292);
  expect(other.mode).toBe("dot");
});

it("opens names towards the middle and honours space already reserved on that side", () => {
  const [right, left] = declutter([
    { x: 360, y: 400, width: 208, rank: 1, named: true },
    { x: 20, y: 400, width: 196, rank: 2 },
  ], 390, 844, []);
  expect(right).toMatchObject({ mode: "label", flip: true });
  expect(left.mode).not.toBe("label");
});

it("fits a wrapped name between the credits and the expanded sheet", () => {
  const [chosen] = declutter([{ ...rink, y: 85, height: 90, width: 255 }], 360, 844, controls);
  expect(chosen.mode).toBe("label");
  expect(chosen.y - 90).toBeGreaterThan(42);
  expect(chosen.y).toBeLessThan(321);
});
