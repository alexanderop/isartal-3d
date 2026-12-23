import shapes from "../data/overview.json";
import type { TownInfo } from "./towns";

export const valleyDistance = 18_000;
export const outlines: Record<string, { centre: number[]; edge: number[][]; islands?: number[][][] }> = shapes;

/** Several large towns share bounding rectangles. Only the actual outline tells
 * us which side of a valley or river the camera is approaching. */
export function distanceToOutline(key: string, x: number, y: number) {
  const { edge, islands = [] } = outlines[key];
  let nearest = Infinity;
  for (const ring of [edge, ...islands]) {
    let inside = false;
    let [a, b] = ring[ring.length - 1];
    for (const [c, d] of ring) {
      const dx = c - a;
      const dy = d - b;
      if ((b > y) !== (d > y) && x < a + (y - b) * dx / dy) inside = !inside;
      const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
      nearest = Math.min(nearest, (x - a - t * dx) ** 2 + (y - b - t * dy) ** 2);
      [a, b] = [c, d];
    }
    if (inside) return 0;
  }
  return Math.sqrt(nearest);
}

export function valleyBounds(towns: TownInfo[]) {
  return {
    left: Math.min(...towns.map(t => t.area[0])),
    south: Math.min(...towns.map(t => t.area[1])),
    right: Math.max(...towns.map(t => t.area[2])),
    north: Math.max(...towns.map(t => t.area[3])),
  };
}

/** Both axes use the same scale. The models count northwards, SVG counts down. */
export function overview(towns: TownInfo[]) {
  const width = 300;
  const height = 320;
  const { left: west, south, right: east, north } = valleyBounds(towns);
  const scale = Math.min((width - 48) / (east - west), (height - 44) / (north - south));
  function project(x: number, y: number) {
    return {
      x: width / 2 + (x - (west + east) / 2) * scale,
      y: height / 2 - (y - (north + south) / 2) * scale,
    };
  }
  const reserved = towns.flatMap(({ key, home }) => {
    const [x, y] = outlines[key].centre;
    return [project(x, y), ...Object.values(home ?? {}).map(({ x, y }) => project(x, y))];
  });
  const regions = towns.map(({ key, name }) => {
    const { centre, edge, islands = [] } = outlines[key];
    const polygons = [edge, ...islands].map(ring => ring.map(([x, y]) => {
      const point = project(x, y);
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    }).join(" "));
    const point = project(centre[0], centre[1]);
    // Search outwards from the real centre, reserving room for the camera dot.
    let badge = point;
    const outward = Math.atan2(point.y - height / 2, point.x - width / 2);
    const angles = Array.from({ length: 24 }, (_, i) => outward + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 12);
    for (let radius = 26; radius < 150; radius += 4) {
      const free = angles.map(angle => ({ x: point.x + radius * Math.cos(angle), y: point.y + radius * Math.sin(angle) }))
        .find(({ x, y }) => x > 12 && x < width - 12 && y > 12 && y < height - 12 &&
          reserved.every(other => Math.hypot(x - other.x, y - other.y) >= 25));
      if (free) {
        badge = free;
        break;
      }
    }
    reserved.push(badge);
    return { key, name, polygons, point, badge };
  });
  return { regions, project, width, height };
}
