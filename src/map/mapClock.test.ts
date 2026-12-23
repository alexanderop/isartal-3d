import { expect, it } from "vitest";
import { atHour } from "./sun";

it.each([
  ["2026-03-29T00:16:51.300Z", 12.51, "2026-03-29T10:30:36.000Z"],
  ["2026-03-29T00:16:51.300Z", 12.5, "2026-03-29T10:30:00.000Z"],
  ["2026-10-25T00:16:51.300Z", 12.5, "2026-10-25T11:30:00.000Z"],
  ["2026-03-29T19:00:00.000Z", 0, "2026-03-28T23:00:00.000Z"],
  ["2026-10-25T19:00:00.000Z", 0, "2026-10-24T22:00:00.000Z"],
  ["2026-12-24T23:03:59.600Z", 8.25, "2026-12-25T07:15:00.000Z"],
] as const)("sets the Berlin clock from %s to %s", (reference, hour, expected) => {
  expect(atHour(new Date(reference), hour).toISOString()).toBe(expected);
});
