import type { Street } from "./city";
import type { Place } from "./places";

export function inspectBuilding(town: string, hit: { building: number; x: number; y: number }, places: Place[], streets: Street[]) {
  const inside = places.filter(place => place.town === town && place.building === hit.building);
  let nearest: string | undefined;
  let distance = Infinity;
  for (const [name, x, y] of streets) {
    const metres = Math.hypot(hit.x - x, hit.y - y);
    if (metres < distance) {
      nearest = name;
      distance = metres;
    }
  }
  return { town, building: hit.building, inside, nearest };
}

/** Any excursion, including a drag back to the original point, cancels the tap. */
export function buildingTap() {
  type Pointer = Pick<PointerEvent, "pointerId" | "clientX" | "clientY" | "button" | "isPrimary">;
  let start: Pointer | undefined;
  function move(event: Pointer) {
    if (start && (event.pointerId !== start.pointerId || Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) >= 6)) start = undefined;
  }
  return {
    down(event: Pointer) {
      start = event.isPrimary && event.button === 0 ? event : undefined;
    },
    move,
    up(event: Pointer) {
      move(event);
      const tapped = Boolean(start);
      start = undefined;
      return tapped;
    },
    cancel() {
      start = undefined;
    },
  };
}
