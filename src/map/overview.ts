import shapes from "../data/overview.json";
import type { TownInfo } from "./towns";

const outlines: Record<string, { centre: number[]; edge: number[][] }> = shapes;

/** Both axes use the same scale. The models count northwards, SVG counts down. */
export function overview(towns: TownInfo[]) {
  const width = 300;
  const height = 320;
  const west = Math.min(...towns.map(t => t.area[0]));
  const south = Math.min(...towns.map(t => t.area[1]));
  const east = Math.max(...towns.map(t => t.area[2]));
  const north = Math.max(...towns.map(t => t.area[3]));
  const scale = Math.min((width - 48) / (east - west), (height - 44) / (north - south));
  function project(x: number, y: number) {
    return {
      x: width / 2 + (x - (west + east) / 2) * scale,
      y: height / 2 - (y - (north + south) / 2) * scale,
    };
  }
  const regions = towns.map(({ key, name }) => {
    const { centre, edge } = outlines[key];
    const points = edge.map(([x, y]) => {
      const point = project(x, y);
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    }).join(" ");
    const point = project(centre[0], centre[1]);
    return { key, name, points, left: point.x / width, top: point.y / height };
  });
  return { regions, project, width, height };
}
