import type { City } from "./city";

/**
All towns on one map. Each keeps its own small coordinates, and this finds the right one for a spot.
*/
export function createWorld() {
  const cities: City[] = [];
  const local = ({ offset }: City, x: number, y: number) => [x - offset[0], y - offset[1]] as const;
  function cityAt(x: number, y: number) {
    // Cells along the cut edge belong to nobody, so the second round looks one cell further.
    for (const reach of [0, 1]) {
      const city = cities.find((each) => each.covers(...local(each, x, y), reach));
      if (city) return city;
    }
    return undefined;
  }
  function nearest(x: number, y: number) {
    const far = ({ offset, width, depth }: City) => Math.hypot(Math.max(0, Math.abs(x - offset[0]) - width / 2), Math.max(0, Math.abs(y - offset[1]) - depth / 2));
    return cities.toSorted((a, b) => far(a) - far(b))[0];
  }
  return {
    add(city: City) {
      cities.push(city);
    },
    remove(city: City) {
      const index = cities.indexOf(city);
      if (index >= 0) cities.splice(index, 1);
    },
    cityAt,
    heightAt(x: number, y: number) {
      const city = cityAt(x, y) ?? nearest(x, y);
      return city.heightAt(...local(city, x, y)) + city.offset[2];
    },
    /**
    The rectangle around every town so far.
    */
    bounds() {
      const side = (pick: (city: City) => number, choose: (...values: number[]) => number) => choose(...cities.map((city) => pick(city)));
      return {
        left: side(({ offset, width }) => offset[0] - width / 2, Math.min),
        right: side(({ offset, width }) => offset[0] + width / 2, Math.max),
        south: side(({ offset, depth }) => offset[1] - depth / 2, Math.min),
        north: side(({ offset, depth }) => offset[1] + depth / 2, Math.max),
      };
    },
  };
}
export type World = ReturnType<typeof createWorld>;
