export interface Marker {
  x: number;
  y: number;
  width: number;
  /** Only the selected name wraps to multiple lines. */
  height?: number;
  /** Lower goes first when two markers want the same spot. */
  rank: number;
  quiet?: boolean;
  nameless?: boolean;
  named?: boolean;
  selected?: boolean;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface Layout {
  mode: "label" | "pin" | "dot";
  x: number;
  y: number;
  flip: boolean;
}

const margin = 7;
const radius = 15;
const overlap = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
When neither side of the roof has enough room for the name, slide the
selected label just past the nearest obstruction, keeping its stem on the roof.
*/
function slide(marker: Marker, screen: Box, blocked: Box[]) {
  const { x, y, width, height = 30 } = marker;
  const lefts = [x - radius, x + radius - width];
  const bottoms = [y];
  for (const box of blocked) {
    lefts.push(box.left - width, box.right);
    bottoms.push(box.top, box.bottom + height);
  }
  let best: Box | undefined;
  let cost = Infinity;
  for (const l of lefts) for (const b of bottoms) {
    const left = Math.max(screen.left, Math.min(screen.right - width, l));
    const bottom = Math.max(screen.top + height, Math.min(screen.bottom, b));
    const rect = { left, right: left + width, top: bottom - height, bottom };
    const shift = Math.min(Math.abs(left + radius - x), Math.abs(rect.right - radius - x)) + 2 * Math.abs(bottom - y);
    if (shift < cost && !blocked.some(box => overlap(rect, box))) {
      best = rect;
      cost = shift;
    }
  }
  return best;
}

/** Give the selected place, landmarks, icons and other labels space in that order. */
export function declutter(markers: Marker[], width: number, height: number, controls: Box[]): Layout[] {
  const screen = { left: margin, right: width - margin, top: margin, bottom: height - margin };
  const taken = controls.map(({ left, right, top, bottom }) =>
    ({ left: left - margin, right: right + margin, top: top - margin, bottom: bottom + margin }));
  const result: Layout[] = markers.map(({ x, y }) => ({ x, y, mode: "dot", flip: false }));
  const order = markers.map((_, i) => i).filter(i => !markers[i].quiet).sort((a, b) => markers[a].rank - markers[b].rank);
  function claim(i: number, label: boolean, slot = taken.length) {
    const marker = markers[i];
    const { x, y, height = 30 } = marker;
    const size = label ? marker.width : radius * 2;
    const fits = (box: Box) => box.left >= screen.left && box.top >= screen.top &&
      box.right <= screen.right && box.bottom <= screen.bottom && !taken.some((other, index) => index !== slot && overlap(box, other));
    const candidate = (left: number) => ({ left, right: left + size, top: y - height, bottom: y });
    const right = candidate(x - radius);
    const left = candidate(x + radius - size);
    const box = fits(right) ? right : label && fits(left) ? left : marker.selected ? slide(marker, screen, taken) : undefined;
    if (!box) return false;
    const flip = label && x > (box.left + box.right) / 2;
    result[i] = { mode: label ? "label" : "pin", x: flip ? box.right - radius : box.left + radius, y: box.bottom, flip };
    taken[slot] = { left: box.left - 4, right: box.right + 4, top: box.top - 4, bottom: box.bottom + 4 };
    return true;
  }
  for (const i of order) if (markers[i].selected) claim(i, true);
  for (const i of order) if (!markers[i].selected && markers[i].named) claim(i, true);
  const icons = new Map<number, number>();
  for (const i of order) {
    if (result[i].mode !== "dot" || markers[i].selected) continue;
    if (claim(i, false)) icons.set(i, taken.length - 1);
  }
  for (const [i, slot] of icons) {
    if (markers[i].nameless) continue;
    // The label replaces its own icon, but must still clear all the others.
    claim(i, true, slot);
  }
  return result;
}
