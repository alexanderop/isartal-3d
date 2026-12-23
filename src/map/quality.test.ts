import { expect, it } from "vitest";
import { initialSaver, quality, watchFlight } from "./quality";

it("respects explicit choices even on constrained hardware", () => {
  const slow = { hardwareConcurrency: 4 };
  const fast = { hardwareConcurrency: 8 };
  expect(initialSaver(slow)).toBe(true);
  expect(initialSaver(fast)).toBe(false);
  expect(initialSaver({ ...fast, deviceMemory: 2 })).toBe(true);
  expect(initialSaver(fast, "on")).toBe(true);
  expect(initialSaver(slow, "off")).toBe(false);
});

it.each([true, false])("cuts rendering cost on both form factors (phone %s)", (phone) => {
  const standard = quality(false, phone);
  const low = quality(true, phone);
  expect(low.shadow).toBeLessThan(standard.shadow);
  expect(low.pixelRatio).toBeLessThan(standard.pixelRatio);
  expect(low.treeStep).toBeGreaterThan(standard.treeStep);
  expect(low.people).toBe(false);
});

it("reacts to sustained slow motion and ignores pauses and isolated long frames", () => {
  const slow = watchFlight();
  let time = 1000;
  for (let i = 0; i < 50; i++) expect(slow(time += i % 6 ? 16 : 150, true)).toBe(false);
  for (let i = 0; i < 50; i++) expect(slow(time += 160, false)).toBe(false);
  expect(slow(time += 5000, true)).toBe(false);
  for (let i = 0; i < 23; i++) expect(slow(time += 70, true)).toBe(false);
  expect(slow(time + 70, true)).toBe(true);
});
