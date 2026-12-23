export interface Marker {
  x: number;
  y: number;
  /**
  Width of the pin with its name, in pixels.
  */
  width: number;
  /**
  Lower goes first when two markers want the same spot.
  */
  rank: number;
  /**
  Stays a dot even when there is room.
  */
  quiet?: boolean;
  /**
  Never spells out its name, to keep the view calm.
  */
  nameless?: boolean;
  /**
  Claims room for its name before other pins settle.
  */
  named?: boolean;
}
export type MarkerState = "label" | "pin" | "dot";

const PIN = 32;
const HEIGHT = 34;

/**
Gives each marker the most detail that fits without covering a more important one.
*/
export function declutter(markers: Marker[]): MarkerState[] {
  const taken: [left: number, right: number, top: number, bottom: number][] = [];
  const claim = (y: number, left: number, right: number) => {
    const top = y - HEIGHT;
    if (taken.some((t) => left < t[1] && right > t[0] && top < t[3] && y > t[2])) return false;
    taken.push([left, right, top, y]);
    return true;
  };
  const states: MarkerState[] = markers.map(() => "dot");
  const order = markers
    .map((marker, i) => ({ ...marker, i, left: marker.x - PIN / 2 }))
    .filter((marker) => !marker.quiet)
    .toSorted((a, b) => a.rank - b.rank);
  const landmarks = order.filter((marker) => marker.named);
  for (const { i, y, left, width } of landmarks) {
    if (claim(y, left, left + width)) states[i] = "label";
  }
  // Then pins: seeing every place beats reading a few names.
  for (const { i, y, left } of order) {
    if (states[i] === "dot" && claim(y, left, left + PIN)) states[i] = "pin";
  }
  for (const { i, y, left, width, nameless } of order) {
    if (!nameless && states[i] === "pin" && claim(y, left + PIN + 1, left + width)) states[i] = "label";
  }
  return states;
}
