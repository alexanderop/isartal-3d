import { CanvasTexture, SRGBColorSpace } from "three";
import type { City } from "./city";
import { paintCourts } from "./courts";

export type Theme = "day" | "night";
/*
One flat colour per land use, laid on in the order the data ships them.
*/
const paint: Record<string, [day: string, night: string]> = {
  residential: ["#7f9160", "#1c2738"],
  industrial: ["#98968c", "#222b3d"],
  farmland: ["#b5a970", "#1f2a35"],
  meadow: ["#86a255", "#1a2a35"],
  scrub: ["#7f9660", "#182833"],
  forest: ["#40593a", "#12212a"],
  park: ["#86ab62", "#1b2f38"],
  cemetery: ["#7d9a68", "#1b2d37"],
  parking: ["#8b8e92", "#2a3346"],
  shingle: ["#d3cdbd", "#37435a"],
  playground: ["#d5b57c", "#3a3a48"],
  pitch: ["#6fae5b", "#1d3f41"],
  hardcourt: ["#c26f4e", "#43313f"],
  track: ["#c4694c", "#4a323f"],
  water: ["#2f7f97", "#0f4a6b"],
};
const court = { day: "#ffffffb0", night: "#c9d8ff50", width: 0.3 };
const outlines: Record<string, typeof court | undefined> = {
  pitch: court,
  hardcourt: court,
  track: court,
  water: { day: "#cfd9c060", night: "#2c6f8f60", width: 2.5 },
};
const halo = {
  day: { color: "#2b331f12", widths: [14, 9, 6, 3] },
  night: { color: "#ffa65a22", widths: [44, 30, 18, 9] },
};
const base = { day: "#8c9c62", night: "#1a2634" };

export interface Patch {
  x: number;
  y: number;
  width: number;
  depth: number;
}

interface Layer {
  area: string;
  path: Path2D;
}
function fillLayer(context: CanvasRenderingContext2D, { area, path }: Layer, theme: Theme) {
  context.fillStyle = paint[area][theme === "day" ? 0 : 1];
  context.fill(path, "evenodd");
  const outline = outlines[area];
  if (!outline) return;
  context.strokeStyle = outline[theme];
  context.lineWidth = outline.width;
  context.stroke(path);
}

/**
Traces every land use once, so repainting a patch only fills finished paths.
*/
export function createGround(city: City, anisotropy: number) {
  const layers = traceAreas(city);
  const footprints = traceFootprints(city);
  const everything: Patch = { x: 0, y: 0, width: city.width, depth: city.depth };

  function surface(patch: Patch, size: number, background: string, canvas = document.createElement("canvas")) {
    const scale = size / Math.max(patch.width, patch.depth);
    const width = Math.round(scale * patch.width);
    const height = Math.round(scale * patch.depth);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not available");
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    context.setTransform(scale, 0, 0, -scale, width / 2 - patch.x * scale, height / 2 + patch.y * scale);
    return { canvas, context };
  }
  function texture(canvas: HTMLCanvasElement) {
    const result = new CanvasTexture(canvas);
    result.anisotropy = anisotropy;
    return result;
  }

  return {
    paint(theme: Theme, size: number, patch = everything, reuse?: CanvasTexture<HTMLCanvasElement>) {
      const { canvas, context } = surface(patch, size, base[theme], reuse?.image);
      for (const layer of layers) fillLayer(context, layer, theme);
      paintCourts(context, city.marks, theme === "day" ? "#ffffffc8" : "#c9d8ff60");
      // By day the ground darkens around walls. By night the windows warm it.
      context.strokeStyle = halo[theme].color;
      for (const width of halo[theme].widths) {
        context.lineWidth = width;
        context.stroke(footprints);
      }
      if (reuse) {
        reuse.needsUpdate = true;
        return reuse;
      }
      const result = texture(canvas);
      result.colorSpace = SRGBColorSpace;
      return result;
    },
    /**
    Roughness lives in the green channel: matte land, glossy water.
    */
    gloss(size: number) {
      const { canvas, context } = surface(everything, size, "#00ff00");
      context.fillStyle = "#003000";
      for (const { area, path } of layers) if (area === "water") context.fill(path, "evenodd");
      return texture(canvas);
    },
  };
}

function traceAreas(city: City) {
  const rings = city.section("areaRings");
  const points = city.section("areaPoints");
  const count = rings.length / 3;
  const total = points.length / 2;
  const layers: Layer[] = [];
  let cursor = 0;
  for (let n = 0; n < count; n++) {
    const area = city.areas[rings[n]];
    const length = rings[2 * count + n];
    let layer = layers.at(-1);
    if (layer?.area !== area) layers.push((layer = { area, path: new Path2D() }));
    for (let i = cursor; i < cursor + length; i++) {
      const [x, y] = [points[i] * city.unit, points[total + i] * city.unit];
      if (i === cursor) layer.path.moveTo(x, y);
      else layer.path.lineTo(x, y);
    }
    layer.path.closePath();
    cursor += length;
  }
  return layers;
}

function traceFootprints(city: City) {
  const origins = city.section("buildingOrigins");
  const counts = city.section("buildingCounts");
  const corners = city.section("buildingVertices");
  const buildings = counts.length / 2;
  const total = corners.length / 3;
  const path = new Path2D();
  let cursor = 0;
  for (let b = 0; b < buildings; b++) {
    // The first two corners always share a roof edge. Their direction squares the box to the house.
    const end = cursor + counts[b];
    const angle = Math.atan2(corners[total + cursor + 1], corners[cursor + 1]);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = cursor; i < end; i++) {
      const [u, v] = [corners[i] * cos + corners[total + i] * sin, corners[total + i] * cos - corners[i] * sin];
      [left, right, low, high] = [Math.min(left, u), Math.max(right, u), Math.min(low, v), Math.max(high, v)];
    }
    cursor = end;
    [[left, low], [right, low], [right, high], [left, high]].forEach(([u, v], i) => {
      const x = (origins[b] + u * cos - v * sin) * city.unit;
      const y = (origins[buildings + b] + u * sin + v * cos) * city.unit;
      if (i) path.lineTo(x, y);
      else path.moveTo(x, y);
    });
    path.closePath();
  }
  return path;
}

/** One small texture for a distant model. Its exact boundary clips the coarse grid.
 * Streets and rooftops are painted into the landscape instead of drawn as meshes. */
export function distantGround(city: City, size: number) {
  const scale = size / Math.max(city.width, city.depth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(city.width * scale);
  canvas.height = Math.round(city.depth * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.setTransform(canvas.width / city.width, 0, 0, -canvas.height / city.depth, canvas.width / 2, canvas.height / 2);
  const edge = city.section("edge");
  const count = edge.length / 3;
  const border = new Path2D();
  let start = 0;
  for (const end of city.edgeEnds ?? [count]) {
    border.moveTo(edge[start] * city.unit, edge[count + start] * city.unit);
    for (let i = start + 1; i < end; i++) border.lineTo(edge[i] * city.unit, edge[count + i] * city.unit);
    border.closePath();
    start = end;
  }
  context.clip(border);
  context.fillStyle = base.day;
  context.fillRect(-city.width / 2, -city.depth / 2, city.width, city.depth);
  for (const layer of traceAreas(city)) fillLayer(context, layer, "day");

  const roads = city.section("roads");
  const points = city.section("roadPoints");
  const lines = roads.length / 3;
  const path = new Path2D();
  let cursor = 0;
  for (let n = 0; n < lines; n++) {
    const end = cursor + roads[2 * lines + n];
    if ((roads[n] & 7) <= 2) {
      path.moveTo(points[cursor] * city.unit, points[points.length / 2 + cursor] * city.unit);
      for (let i = cursor + 1; i < end; i++) path.lineTo(points[i] * city.unit, points[points.length / 2 + i] * city.unit);
    }
    cursor = end;
  }
  context.strokeStyle = "#676b71";
  context.lineWidth = 10;
  context.stroke(path);
  const houses = city.section("buildingOrigins");
  context.fillStyle = "#be9074";
  for (let i = 0; i < houses.length / 3; i++) {
    context.fillRect(houses[i] * city.unit - 7, houses[houses.length / 3 + i] * city.unit - 7, 14, 14);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
