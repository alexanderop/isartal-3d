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
    const width = size;
    const height = Math.round((size * patch.depth) / patch.width);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not available");
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    const scale = size / patch.width;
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
