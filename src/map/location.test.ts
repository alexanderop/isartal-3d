import { expect, it } from "vitest";
import { nearestTown, onMap } from "./location";
import { towns } from "./towns";

it.each(towns)("projects GPS coordinates within a metre of the original $name model", async town => {
  const { places } = await town.atlas();
  const errors = places.map(place => {
    const point = onMap(place.lat, place.lon)!;
    return Math.hypot(place.x - point.x, place.y - point.y);
  });
  expect(Math.max(...errors)).toBeLessThan(1);
});

it("names the nearest town even when far outside the local projection", () => {
  expect(onMap(48.137, 11.575)).toBeUndefined();
  expect(nearestTown(48.137, 11.575).key).toBe("wolfratshausen");
  expect(nearestTown(47.5, 11.55).key).toBe("bad-toelz");
});
