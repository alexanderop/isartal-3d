import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Points,
  ShaderMaterial,
  Vector3,
  type IUniform,
} from "three";
import type { City } from "./city";
import { present } from "./history";

/**
Stable pseudo-random number between 0 and 1.
*/
const noise = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function terrain(city: City, material: MeshStandardMaterial) {
  const { columns, rows, step, width, depth, unit } = city;
  const rim = city.section("rim");
  const extra = rim.length / 3;
  const grid = columns * rows;
  const position = new Float32Array((grid + extra) * 3);
  const normal = new Float32Array(position.length);
  const uv = new Float32Array((grid + extra) * 2);
  const put = (n: number, x: number, y: number, z: number) => {
    position.set([x, z, -y], n * 3);
    const reach = step * 0.8;
    const east = city.heightAt(x + reach, y) - city.heightAt(x - reach, y);
    const north = city.heightAt(x, y + reach) - city.heightAt(x, y - reach);
    const length = Math.hypot(east, north, 2 * reach);
    normal.set([-east / length, (2 * reach) / length, north / length], n * 3);
    uv.set([x / width + 0.5, y / depth + 0.5], n * 2);
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const [x, y] = [i * step - width / 2, j * step - depth / 2];
      put(j * columns + i, x, y, city.heightAt(x, y));
    }
  }
  for (let n = 0; n < extra; n++) {
    put(grid + n, rim[n] * unit, rim[extra + n] * unit, rim[2 * extra + n] * unit);
  }
  const cells = city.section("cells");
  const index: number[] = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const cell = j * (columns - 1) + i;
      if (!((cells[cell >> 3] >> (cell & 7)) & 1)) continue;
      const a = j * columns + i;
      index.push(a, a + 1, a + columns, a + 1, a + columns + 1, a + columns);
    }
  }
  for (let n = 0; n < extra; n++) index.push(grid + n);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

/**
The cut edge of the model: layers of soil down to a flat base.
*/
export function plinth(city: City) {
  const edge = city.section("edge");
  const count = edge.length / 3;
  const layers = [
    { depth: 0, color: "#6f7350" },
    { depth: 5, color: "#5d4c40" },
    { depth: 6, color: "#4a4052" },
    { depth: 40, color: "#3b3650" },
    { depth: 41, color: "#302c48" },
  ];
  const floor = -90;
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const levels = layers.length + 1;
  for (let n = 0; n < count; n++) {
    const [x, y, z] = [edge[n], edge[count + n], edge[2 * count + n]].map((v) => v * city.unit);
    for (const layer of [...layers, { depth: z - floor, color: "#1a1c30" }]) {
      position.push(x, z - layer.depth, -y);
      color.push(...new Color(layer.color));
    }
    if (n === count - 1 || city.edgeEnds?.includes(n + 1)) continue;
    for (let k = 0; k < levels - 1; k++) {
      const a = n * levels + k;
      index.push(a, a + 1, a + levels, a + 1, a + levels + 1, a + levels);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 1 }));
}

export interface Buildings {
  mesh: Mesh;
  buildingAt: (vertex: number) => number;
  /**
  Tints buildings by number and fades the others by `dim`, from 0 to 1.
  */
  highlight: (colors: Map<number, Color>, dim: number) => void;
  /**
  Gives every building the year it appeared.
  */
  setYears: (years: Uint16Array) => void;
}

/*
Land the town had not reached yet. Zero in the map means it never was forest.
*/
export const wilderness = /* glsl */ `
  uniform sampler2D uLand;
  uniform float uYear;
  float wild(vec2 place) {
    float since = texture2D(uLand, place).r * 255.0 + 1900.0;
    return step(1920.0, since) * smoothstep(-1.5, 1.0, since - uYear);
  }
  float meadow(vec2 place) {
    float since = texture2D(uLand, place).g * 255.0 + 1900.0;
    return step(1920.0, since) * smoothstep(-1.5, 1.0, since - uYear);
  }
`;

// A close tracking camera often passes behind a house. Fade only
// the foreground in the sightline to the vehicle. View space is centred on
// the orbit target even with the off-centre projection beside the panel.
const rideVisibility = `
  if (uRideDistance > 0.0 && vViewPosition.z < uRideDistance) {
    vec2 atBus = vViewPosition.xy * uRideDistance / max(0.1, vViewPosition.z);
    float edge = length(atBus / vec2(7.7, 5.2));
    float keep = smoothstep(0.98, 1.65, edge);
    float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
    if (noise >= keep) discard;
  }
`;

/*
Walls, roofs and windows come from the surface direction, so 11,000 buildings share one material.
*/
const facade = /* glsl */ `
  vec3 facing = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
  float up = abs(facing.y);
  float roof = smoothstep(0.2, 0.3, up);
  float seed = vShape.y;
  float height = vLocal.y;
  vec3 plaster = mix(vec3(0.66, 0.63, 0.56), vec3(0.62, 0.48, 0.29), step(0.74, fract(seed * 7.0)) * 0.7);
  plaster = mix(plaster, vec3(0.45, 0.53, 0.55), step(0.88, fract(seed * 13.0)) * 0.7);
  float use = floor(vLook.a * 255.0 + 0.5);
  float plain = step(0.5, use) * step(use, 1.5);
  float church = step(1.5, use) * step(use, 2.5);
  float commercial = step(2.5, use);
  plaster = mix(plaster, vec3(0.27, 0.20, 0.14), plain * step(0.5, fract(seed * 17.0)) * 0.8);
  plaster = mix(plaster, vec3(0.80, 0.78, 0.71), church);
  // The photo already holds sunlight, so its colours are deepened before ours is added.
  vec3 cover = pow(vLook.rgb, vec3(2.2));
  cover = max(vec3(0.012), mix(vec3(dot(cover, vec3(0.3, 0.6, 0.1))), cover, 1.75) * 0.6);

  // Whole half degrees keep every pixel of a wall on the same window grid.
  float turn = floor(atan(facing.x, -facing.z) * 114.6 + 0.5) / 114.6;
  vec2 along = vec2(cos(turn), sin(turn));
  vec2 bay = mix(mix(vec2(2.7, 2.9), vec2(4.2, 3.6), commercial), vec2(5.0, 11.0), church);
  vec2 cell = vec2(dot(vLocal.xz, along), height - 0.4) / bay;
  vec2 opening = mix(mix(vec2(0.21, 0.24), vec2(0.40, 0.2), commercial), vec2(0.12, 0.26), church);
  vec2 pane = abs(fract(cell) - vec2(0.5, 0.52)) - opening;
  vec2 blur = fwidth(cell);
  float window = smoothstep(blur.y, -blur.y, pane.y) * smoothstep(blur.x, -blur.x, pane.x);
  float detail = 1.0 - smoothstep(0.35, 0.9, max(blur.x, blur.y));
  window = mix(0.2, window, detail) * (1.0 - roof) * step(0.0, height) * (1.0 - plain);
  vec2 room = floor(cell);
  float lit = step(0.55, fract(sin(dot(room, vec2(12.9898, 78.233)) + seed * 91.7) * 43758.5453));
  lit = mix(0.45, lit, detail);
  // Stagger wake-up, homecoming and bedtime. A few night owls stay up
  // past midnight. Seed households by floor and pairs of adjacent rooms.
  float modern = step(${present + 1}.0, uYear);
  float household = fract(dot(floor(room / vec2(2.0, 1.0)), vec2(0.38197, 0.61803)) + seed * 31.7);
  float wake = 5.2 + household * 3.0;
  float home = 15.0 + fract(household * 5.7) * 4.7;
  float sleepAt = 20.7 + fract(household * 7.1) * 4.4;
  float morning = smoothstep(wake, wake + 0.1, uHour) * (1.0 - smoothstep(wake + 1.6, wake + 1.8, uHour));
  float evening = smoothstep(home, home + 0.1, uHour) + 1.0 - smoothstep(1.1, 1.2, uHour);
  float lateHour = uHour + 24.0 * (1.0 - step(2.0, uHour));
  float awake = morning + evening * (1.0 - smoothstep(sleepAt, sleepAt + 0.08, lateHour));
  lit *= mix(1.0, mix(0.08, awake, detail), modern * (1.0 - church));
  float shopLight = 0.0;

  // Only the ground floor gets doors and shopfronts. Use metres from the
  // wall base so the sidewalk and the threshold meet on sloping terrain.
  if (height >= 0.0 && height < 3.2 && roof < 0.01 && plain + church < 0.5 && detail > 0.0) {
    float store = step(3.5, use);
    float span = dot(vLocal.xz, along) + seed * 5.0;
    float across = abs(fract(span / 12.0 + 0.5) - 0.5) * 12.0;
    float aa = max(0.03, blur.x * bay.x * 0.55);
    float door = (1.0 - smoothstep(0.56 - aa, 0.56 + aa, across)) * (1.0 - smoothstep(2.15 - aa, 2.15 + aa, height));
    float trim = smoothstep(0.42 - aa, 0.42 + aa, across) + step(2.0, height);
    vec3 timber = mix(vec3(0.22, 0.09, 0.04), vec3(0.04, 0.13, 0.14), step(0.5, seed));
    vec3 entrance = mix(timber, vec3(0.065), clamp(trim, 0.0, 1.0));
    float glass = step(0.96, height) * step(height, 1.86) * step(across, 0.36);
    float frame = abs(fract(span / 1.6) - 0.5) * 1.6;
    float displayPane = (1.0 - smoothstep(0.72 - aa, 0.72 + aa, frame)) * smoothstep(0.25, 0.4, height) * (1.0 - smoothstep(2.45, 2.55, height));
    float fascia = smoothstep(2.5, 2.58, height) * (1.0 - smoothstep(2.97, 3.06, height));
    vec3 signColor = mix(vec3(0.53, 0.10, 0.045), vec3(0.03, 0.28, 0.25), step(0.5, seed));
    plaster = mix(plaster, mix(vec3(0.20, 0.21, 0.21), signColor, fascia), store * detail);
    plaster = mix(plaster, entrance, door * detail);
    window = mix(window, mix(mix(window, displayPane, store), glass, door), detail);
    // A staged daily routine, independent of the verified hours in the place panel.
    float starts = 7.0 + 2.0 * seed;
    float ends = 18.0 + 2.0 * fract(seed * 13.0);
    float trading = smoothstep(starts, starts + 0.12, uHour) * (1.0 - smoothstep(ends, ends + 0.12, uHour));
    float shutter = store * modern * detail * displayPane * (1.0 - door) * step(2.55 * trading, height);
    plaster = mix(plaster, vec3(0.24, 0.27, 0.29) * (0.9 + 0.1 * cos(height * 42.0)), shutter);
    window *= 1.0 - shutter;
    shopLight = modern * trading * store * detail;
    lit = mix(lit, 0.82 * mix(1.0, trading, modern), store * detail);
  }

  plaster = mix(plaster, vTint.rgb, vTint.a * 0.8);
  cover = mix(cover, vec3(0.73, 0.79, 0.86), uPalette.z * smoothstep(0.48, 0.95, up) * (0.75 + 0.20 * seed));
  cover = mix(cover, vTint.rgb, vTint.a * mix(0.8, 0.65, uNight));
  vec3 wall = mix(plaster, vec3(0.09, 0.12, 0.17), window * 0.72);
  wall *= mix(0.62, 1.0, smoothstep(-1.0, 5.0, height));
  vec3 surfaceColor = mix(wall, cover, roof);
  surfaceColor = mix(surfaceColor, surfaceColor * uNightTint, uNight);
  vec3 faded = mix(vec3(dot(surfaceColor, vec3(0.33))), vec3(0.30, 0.33, 0.40), 0.35) * mix(0.95, 0.7, uNight);
  surfaceColor = mix(surfaceColor, faded, uDim * (1.0 - vTint.a));
  diffuseColor.rgb = surfaceColor;
  // At dusk every room has its own moment to switch the light on.
  float moment = mix(0.5, fract(lit + sin(dot(room, vec2(39.35, 11.13)) + seed * 47.3) * 9631.7), detail) * 0.8;
  float lamp = max(0.26 * shopLight, smoothstep(moment, moment + 0.2, uNight));
  vec3 glow = window * lit * vec3(1.0, 0.62, 0.26) * lamp * mix(3.4, 1.6, detail) * (1.0 - uDim * 0.75 * (1.0 - vTint.a));
  glow += vTint.rgb * vTint.a * (0.42 - 0.38 * dot(vTint.rgb, vec3(0.3, 0.6, 0.1)));
`;

export function buildings(city: City, uniforms: Record<string, IUniform>, shops = new Set<number>()): Buildings {
  const counts = city.section("buildingCounts");
  const origins = city.section("buildingOrigins");
  const corners = city.section("buildingVertices");
  const steps = city.section("buildingIndices");
  const amount = counts.length / 2;
  const total = corners.length / 3;
  const position = new Float32Array(corners.length);
  const looks = city.section("buildingLooks");
  const look = new Uint8Array(total * 4);
  // Small numbers: windows measured from the town centre would lose their edges to rounding.
  const anchor = new Float32Array(total * 2);
  const shape = new Float32Array(total * 2);
  const tint = new Uint8Array(total * 4);
  const index = new Uint32Array(steps.length);
  const starts = new Uint32Array(amount + 1);
  let vertex = 0;
  let corner = 0;
  for (let b = 0; b < amount; b++) {
    starts[b] = vertex;
    const shop = shops.has(b);
    const [x, y, z] = [origins[b], origins[amount + b], origins[2 * amount + b]];
    let low = Infinity;
    for (let i = 0; i < counts[b]; i++) {
      const n = vertex + i;
      const up = (z + corners[2 * total + n]) * city.unit;
      position.set([(x + corners[n]) * city.unit, up, -(y + corners[total + n]) * city.unit], n * 3);
      low = Math.min(low, up);
    }
    // The build script sinks walls by two metres. Windows count from the real ground.
    for (let i = 0; i < counts[b]; i++) {
      shape.set([low + 2, noise(b)], (vertex + i) * 2);
      anchor.set([x * city.unit, -y * city.unit], (vertex + i) * 2);
      for (let k = 0; k < 4; k++) look[(vertex + i) * 4 + k] = looks[k * amount + b];
      if (shop) look[(vertex + i) * 4 + 3] = 4;
    }
    let previous = 0;
    for (let i = 0; i < counts[amount + b] * 3; i++) {
      previous += steps[corner];
      index[corner++] = vertex + previous;
    }
    vertex += counts[b];
  }
  starts[amount] = vertex;

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("shape", new BufferAttribute(shape, 2));
  geometry.setAttribute("anchor", new BufferAttribute(anchor, 2));
  geometry.setAttribute("look", new BufferAttribute(look, 4, true));
  geometry.setAttribute("tint", new BufferAttribute(tint, 4, true));
  geometry.setIndex(new BufferAttribute(index, 1));
  // Buildings of the future wait flat under the ground.
  const rise = "float stands = smoothstep(year - 1.5, year, uYear);\ntransformed.y = shape.x + (transformed.y - shape.x) * uRise * stands - 6.0 * (1.0 - stands);";
  const year = new Float32Array(total);
  geometry.setAttribute("year", new BufferAttribute(year, 1));
  const material = new MeshStandardMaterial({ roughness: 0.85, flatShading: true, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uRise;\nuniform float uYear;\nattribute float year;\nattribute vec2 shape;\nattribute vec4 tint;\nattribute vec4 look;\nattribute vec2 anchor;\nvarying vec4 vLook;\nvarying vec2 vShape;\nvarying vec4 vTint;\nvarying vec3 vLocal;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvShape = shape;\nvTint = tint;\nvLook = look;\nvLocal = vec3(position.x - anchor.x, position.y - shape.x, position.z - anchor.y);\n" + rise);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uNight;\nuniform float uDim;\nuniform float uRideDistance;\nuniform vec3 uNightTint;\nuniform float uHour;\nuniform float uYear;\nuniform vec3 uPalette;\nvarying vec4 vLook;\nvarying vec2 vShape;\nvarying vec4 vTint;\nvarying vec3 vLocal;",
      )
      .replace("#include <color_fragment>", rideVisibility + facade)
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += glow;");
  };
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const depth = new MeshDepthMaterial({ side: DoubleSide });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uRise;\nuniform float uYear;\nattribute float year;\nattribute vec2 shape;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + rise);
  };
  mesh.customDepthMaterial = depth;
  // Raycasting must see the same exaggerated heights as the vertex shader.
  const attribute = mesh.getVertexAttribute.bind(mesh);
  mesh.getVertexAttribute = <T extends Parameters<Mesh["getVertexAttribute"]>[2]>(name: string, n: number, target: T): T => {
    attribute(name, n, target);
    if (name === "position") target.y = shape[n * 2] + (target.y - shape[n * 2]) * uniforms.uRise.value;
    return target;
  };
  return {
    mesh,
    buildingAt(vertex) {
      // Vertices of each building occupy one continuous range of this shared mesh.
      let low = 0;
      let high = amount;
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (starts[middle] <= vertex) low = middle;
        else high = middle;
      }
      return low;
    },
    setYears(years) {
      for (let building = 0; building < amount; building++) year.fill(years[building], starts[building], starts[building + 1]);
      geometry.attributes.year.needsUpdate = true;
    },
    highlight(colors, dim) {
      tint.fill(0);
      for (const [building, color] of colors) {
        const rgba = [color.r * 255, color.g * 255, color.b * 255, 255];
        for (let n = starts[building]; n < starts[building + 1]; n++) tint.set(rgba, n * 4);
      }
      geometry.attributes.tint.needsUpdate = true;
      uniforms.uDim.value = dim;
    },
  };
}

interface RoadStyle {
  day: string;
  night: string;
  lift: number;
}
const roadStyles: RoadStyle[] = [
  { day: "#5d6168", night: "#4a4a5c", lift: 0.5 },
  { day: "#676b71", night: "#454759", lift: 0.45 },
  { day: "#74777b", night: "#3b4054", lift: 0.4 },
  { day: "#8b8b88", night: "#343b4f", lift: 0.32 },
  { day: "#c2b48e", night: "#33404f", lift: 0.25 },
  { day: "#6b5d55", night: "#54506a", lift: 0.6 },
];

/**
Unpacks one number: the kind of road, then a bit for bridges and one for single lanes.
*/
const readRoad = (packed: number) => ({
  kind: packed & 7,
  bridge: Boolean(packed & 8),
  // Only two-way main roads carry a centre line.
  marked: (packed & 7) <= 1 && !(packed & 16),
});

export interface Roads {
  mesh: Mesh;
  lamps: Points;
  setNight: (night: number) => void;
}

/**
Adds a point every nine metres, so a street can follow the ground between its corners.
*/
function densify(points: ArrayLike<number>, from: number, length: number, total: number, unit: number) {
  const path: [number, number][] = [];
  for (let i = from; i < from + length; i++) {
    const [x, y] = [points[i] * unit, points[total + i] * unit];
    const [lastX, lastY] = path.at(-1) ?? [x, y];
    const pieces = Math.ceil(Math.hypot(x - lastX, y - lastY) / 9);
    for (let k = 1; k < pieces; k++) path.push([lastX + ((x - lastX) * k) / pieces, lastY + ((y - lastY) * k) / pieces]);
    path.push([x, y]);
  }
  return path;
}

/**
Streets as ribbons that follow the ground, with bridges spanning their gap.
*/
export function roads(city: City, lampUniforms: Record<string, IUniform>, pastUniforms: Record<string, IUniform>): Roads {
  const place = `vec2(position.x / ${city.width.toFixed(1)} + 0.5, -position.z / ${city.depth.toFixed(1)} + 0.5)`;
  const lines = city.section("roads");
  const points = city.section("roadPoints");
  const count = lines.length / 3;
  const total = points.length / 2;
  const position: number[] = [];
  const kinds: number[] = [];
  const lanes: number[] = [];
  const index: number[] = [];
  const lamps: number[] = [];
  let cursor = 0;
  for (let n = 0; n < count; n++) {
    const { kind, bridge, marked } = readRoad(lines[n]);
    const half = lines[count + n] / 20;
    const path = densify(points, cursor, lines[2 * count + n], total, city.unit);
    cursor += lines[2 * count + n];
    const { lift } = roadStyles[kind];
    const ends = [path[0], path[path.length - 1]].map(([x, y]) => city.heightAt(x, y));
    const start = position.length / 3;
    let walked = noise(n) * 30;
    for (const [i, [x, y]] of path.entries()) {
      const [before, after] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
      const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
      const size = Math.max(0.01, Math.hypot(dx, dy));
      const [sx, sy] = [(-dy / size) * half, (dx / size) * half];
      const deck = bridge ? ends[0] + (i / (path.length - 1)) * (ends[1] - ends[0]) + 0.6 : -Infinity;
      for (const side of [1, -1]) {
        const [px, py] = [x + sx * side, y + sy * side];
        position.push(px, Math.max(deck, city.heightAt(px, py)) + lift, -py);
        kinds.push(kind);
        lanes.push(marked ? side * half : 99, i * 7);
      }
      if (!i) continue;
      const a = start + i * 2;
      index.push(a - 2, a - 1, a, a - 1, a + 1, a);
      walked += Math.hypot(x - before[0], y - before[1]);
      if (kind > 2 || walked <= 34) continue;
      walked = 0;
      const side = lamps.length % 2 ? 1.25 : -1.25;
      lamps.push(x + sx * side, city.heightAt(x, y) + 6, -(y + sy * side));
    }
  }
  const geometry = new BufferGeometry();
  const palette = roadStyles.map((style) => [new Color(style.day), new Color(style.night)]);
  const shade = (night: number) => new BufferAttribute(new Float32Array(kinds.flatMap((kind) => [...palette[kind][night]])), 3);
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("color", shade(0));
  geometry.setAttribute("dark", shade(1));
  geometry.setAttribute("lane", new BufferAttribute(new Float32Array(lanes), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const uNight = { value: 0 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uNight, ...pastUniforms });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uNight;\nattribute vec3 dark;\nattribute vec2 lane;\nvarying vec2 vLane;\nvarying vec2 vPlace;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvLane = lane;\nvColor.rgb = mix(vColor.rgb, dark, uNight);\nvPlace = ${place};`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vLane;\nvarying vec2 vPlace;\n${wilderness}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (max(wild(vPlace), meadow(vPlace)) > 0.5) discard;
        float soft = fwidth(vLane.x);
        float dash = step(fract(vLane.y / 7.0), 0.45) * (1.0 - smoothstep(0.1, 0.12 + soft, abs(vLane.x)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85), dash * 0.8 * (1.0 - smoothstep(0.3, 1.0, soft)));`,
      );
  };
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;

  const glow = new BufferGeometry();
  glow.setAttribute("position", new BufferAttribute(new Float32Array(lamps), 3));
  const points3d = new Points(
    glow,
    new ShaderMaterial({
      uniforms: { ...lampUniforms, uNight, ...pastUniforms },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uPixels;
        uniform float uNight;
        varying float vFade;
        ${wilderness}
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * view;
          float size = uPixels * 13.0 / -view.z;
          gl_PointSize = clamp(size, 4.5, 90.0);
          float moment = 0.3 + fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453) * 0.4;
          vFade = clamp(size / 4.5, 0.65, 1.0) * smoothstep(moment, moment + 0.1, uNight) * (1.0 - wild(${place})) * step(1950.0, uYear);
        }`,
      fragmentShader: /* glsl */ `
        varying float vFade;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float glow = pow(max(0.0, 1.0 - d), 2.6);
          gl_FragColor = vec4(vec3(1.0, 0.66, 0.32) * glow * vFade * 0.75, 1.0);
        }`,
    }),
  );
  points3d.visible = false;
  const setNight = (night: number) => {
    uNight.value = night;
    points3d.visible = night > 0.3;
  };
  return { mesh, lamps: points3d, setNight };
}

export function solid(rings: [radius: number, y: number][], sides: number) {
  const position: number[] = [];
  const point = ([radius, y]: [number, number], k: number) => {
    const angle = (k / sides) * Math.PI * 2;
    return [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
  };
  for (let r = 0; r < rings.length - 1; r++) {
    for (let k = 0; k < sides; k++) {
      const [a, b] = [point(rings[r], k), point(rings[r], k + 1)];
      const [c, d] = [point(rings[r + 1], k), point(rings[r + 1], k + 1)];
      if (rings[r][0]) position.push(...a, ...c, ...b);
      if (rings[r + 1][0]) position.push(...b, ...c, ...d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
Trees as flat x, y, height rows, with its brightness in the aerial photo, grouped by shape and map block.
*/
function groupTrees(city: City, keepEvery: number) {
  const chunks = city.section("treeChunks");
  const data = city.section("trees");
  const count = chunks.length / 3;
  const total = data.length / 4;
  // Four by four tiles share a draw call: few enough calls, small enough to skip off-screen forest.
  const blocks = new Map<string, number[]>();
  let cursor = 0;
  for (let n = 0; n < count; n++) {
    const [column, row, amount] = [chunks[n], chunks[count + n], chunks[2 * count + n]];
    for (let i = cursor; i < cursor + amount; i += keepEvery) {
      const kind = data[2 * total + i] > 63 ? "spruce" : "leafy";
      const key = `${kind}/${column >> 2}/${row >> 2}`;
      let block = blocks.get(key);
      if (!block) blocks.set(key, (block = []));
      block.push(column * city.chunk + data[i] - city.width / 2, row * city.chunk + data[total + i] - city.depth / 2, data[2 * total + i] & 63, data[3 * total + i]);
    }
    cursor += amount;
  }
  return blocks;
}

/**
Every tree the aerial survey found, at its measured height.
*/
export function trees(city: City, keepEvery: number, uniforms: Record<string, IUniform>) {
  const shapes = {
    spruce: solid([[0.03, 0], [0.03, 0.1], [0.5, 0.14], [0.2, 0.52], [0.34, 0.5], [0, 1]], 5),
    leafy: solid([[0.03, 0], [0.03, 0.17], [0.42, 0.32], [0.47, 0.58], [0.3, 0.86], [0, 1]], 7),
  };
  const material = new MeshStandardMaterial({ roughness: 1, flatShading: true });
  for (const [kind, shape] of Object.entries(shapes)) {
    const leaf = new Uint8Array(shape.getAttribute("position").count);
    shape.setAttribute("leaf", new BufferAttribute(leaf.fill(kind === "leafy" ? 1 : 0), 1));
  }
  // The bottom of every tree is its trunk.
  const trunk = "diffuseColor.rgb = mix(vec3(0.13, 0.09, 0.06), diffuseColor.rgb, smoothstep(0.1, 0.2, vHeight));";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform float uRideDistance;
        attribute float leaf;
        uniform vec3 uPalette;
        varying float vHeight;
        varying float vOpacity;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float tone = fract(dot(instanceMatrix[3].xz, vec2(0.1731, 0.437)));
        vec3 autumn = mix(vec3(0.46, 0.075, 0.014), vec3(0.84, 0.46, 0.05), tone);
        vColor.rgb = mix(vColor.rgb, autumn, leaf * uPalette.y * (0.68 + 0.32 * tone));
        vec3 blossom = mix(vec3(0.55, 0.69, 0.14), vec3(1.0, 0.68, 0.74), step(0.80, tone));
        vColor.rgb = mix(vColor.rgb, blossom, leaf * uPalette.x * (0.26 + 0.58 * step(0.80, tone)));
        float snow = smoothstep(0.16, 0.88, position.y) * (0.70 + 0.23 * tone);
        vColor.rgb = mix(vColor.rgb, vec3(0.76, 0.81, 0.88), uPalette.z * snow);
        vHeight = position.y;
        vOpacity = 1.0;
        // Fade whole trees along the line of sight, keeping the crowns intact.
        if (uRideDistance > 0.0) {
          vec3 centre = (modelViewMatrix * instanceMatrix * vec4(0.0, 0.5, 0.0, 1.0)).xyz;
          float width = length(instanceMatrix[0].xyz) * 0.5;
          if (centre.z > -uRideDistance && centre.z < width) {
            float clearance = abs(centre.x) - width - 6.0 * max(0.0, -centre.z) / uRideDistance;
            vOpacity = smoothstep(0.0, 2.5, clearance);
          }
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uNight;\nuniform float uDim;\nvarying float vOpacity;\nvarying float vHeight;")
      .replace(
        "#include <color_fragment>",
        `if (vOpacity < 1.0 && fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) >= vOpacity) discard;
        #include <color_fragment>\n` + trunk + "\ndiffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.32, 0.5, 0.75), uNight);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.4))), uDim * 0.25);",
      );
  };
  const blocks = groupTrees(city, keepEvery);
  const group = new Group();
  const matrix = new Matrix4();
  const color = new Color();
  const size = new Vector3();
  const boost = Math.sqrt(keepEvery);
  for (const [key, block] of blocks) {
    const kind = key.startsWith("spruce") ? "spruce" : "leafy";
    const mesh = new InstancedMesh(shapes[kind], material, block.length / 4);
    for (let n = 0; n < mesh.count; n++) {
      const [x, y, height, light] = block.slice(n * 4, n * 4 + 4);
      const random = noise(x * 3.1 + y);
      const spread = Math.min(height * (kind === "spruce" ? 0.44 : 0.66), 13) * (0.85 + random * 0.35) * boost;
      matrix.makeRotationY(random * 6).scale(size.set(spread, height, spread));
      matrix.setPosition(x, city.heightAt(x, y) - 0.3, -y);
      mesh.setMatrixAt(n, matrix);
      const tone = Math.min(1, Math.max(0, (light - 50) / 90));
      if (kind === "spruce") color.setHSL(0.38 - tone * 0.08, 0.36, 0.1 + tone * 0.1);
      else color.setHSL(0.29 - tone * 0.07, 0.46, 0.13 + tone * 0.17);
      mesh.setColorAt(n, color);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
