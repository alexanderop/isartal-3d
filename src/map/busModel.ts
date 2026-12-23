import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color,
  CylinderGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, SRGBColorSpace, type IUniform,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { isExpress, type Bus } from "./buses";
import type { World } from "./world";

const capacity = 8;
const radius = 0.48;
const axles = [-3, 3];
const rubber = "#15191e";
const frame = "#101921";
const paint = "#f4f6f3";
const glass = "#304955";
const silver = "#b9c3c6";

/** A 12 m low-floor bus, local +X forward, +Z towards the right-hand kerb.
 * All moving parts share a draw call. Each vertex carries a finish and the
 * direction in which its door slides, or zero for fixed bodywork. */
function body() {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], uv: number[] = [], parts: number[] = [];
  let slide = 0;
  const add = (geometry: BufferGeometry, color: string, finish = 0) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const tone = new Color(color);
    positions.push(...flat.attributes.position.array);
    normals.push(...flat.attributes.normal.array);
    uv.push(...flat.attributes.uv.array);
    for (let i = 0; i < flat.attributes.position.count; i++) {
      colors.push(tone.r, tone.g, tone.b);
      parts.push(finish, slide);
    }
    if (flat !== geometry) flat.dispose();
    geometry.dispose();
  };
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, finish = 0, round = 0) {
    const geometry = round ? new RoundedBoxGeometry(w, h, d, 1, round) : new BoxGeometry(w, h, d);
    add(geometry.translate(x, y, z), color, finish);
  }
  function disk(x: number, y: number, z: number, r: number, depth: number, color: string, finish = 0) {
    add(new CylinderGeometry(r, r, depth, 24).rotateX(Math.PI / 2).translate(x, y, z), color, finish);
  }

  // Ivory panels, wraparound glazing, skirt in the route colour.
  box(0, 0.84, 0, 12, 1.01, 2.5, paint, 0, 0.14);
  box(0, 0.54, 0, 12.02, 0.4, 2.51, paint, 5, 0.1);
  box(0, 1.16, 0, 12.01, 0.09, 2.51, paint, 5);
  box(0, 2.04, 0, 11.99, 1.64, 2.52, frame, 0, 0.16);
  box(0, 2.91, 0, 11.94, 0.22, 2.5, paint, 0, 0.1);
  box(-0.75, 3.11, 0, 4.65, 0.24, 1.75, "#d1d9db", 0, 0.1);
  for (const x of [-2, -0.8]) {
    add(new CylinderGeometry(0.46, 0.46, 0.024, 24).translate(x, 3.23, 0), "#525f66");
    add(new CylinderGeometry(0.13, 0.13, 0.025, 16).translate(x, 3.25, 0), silver);
    for (let i = 0; i < 4; i++) add(new BoxGeometry(0.9, 0.018, 0.032).rotateY(i * Math.PI / 4).translate(x, 3.244, 0), silver);
  }
  for (const x of [-4.6, 3.45]) box(x, 3.04, 0, 0.85, 0.08, 0.95, silver);
  for (const side of [-1, 1]) {
    for (const x of axles) {
      // Wheel wells, sidewalls, rims and the rotating pattern of wheel bolts.
      disk(x, radius + 0.08, side * 1.246, 0.56, 0.04, frame);
      disk(x, radius, side * 1.12, radius, 0.32, rubber);
      disk(x, radius, side * 1.29, 0.316, 0.035, silver);
      disk(x, radius, side * 1.31, 0.234, 0.018, "#566370");
      disk(x, radius, side * 1.323, 0.129, 0.045, silver);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        box(x + 0.19 * Math.cos(a), radius + 0.19 * Math.sin(a), side * 1.325, 0.055, 0.055, 0.02, silver, 6);
      }
    }
    // A row of seat backs and grab rails seen through the tinted windows.
    const windows = side > 0 ? [-4.86, -3.1, -1.34, 1.85, 3.47] : [-4.86, -3.1, -1.34, 0.42, 2.18, 3.94, 5.3];
    for (const x of windows) {
      const width = x > 5 ? 0.94 : side > 0 && x > 3 ? 1.45 : 1.67;
      box(x, 2.025, side * 1.258, width, 1.28, 0.022, glass, 1);
      box(x, 2.47, side * 1.272, width, 0.042, 0.015, frame);
      if (x > 4) continue;
      for (const dx of [-0.48, 0.25]) box(x + dx, 1.52, side * 1.272, 0.19, 0.29, 0.009, "#263944");
      box(x + 0.54, 1.92, side * 1.272, 0.033, 1.06, 0.01, "#716e55");
    }
    for (const x of [-5.4, -1.9, 2.05, 4.22]) box(x, 0.62, side * 1.266, 0.14, 0.065, 0.03, "#ffaa31", 2);
    for (let i = 0; i < 5; i++) box(-4.9, 0.82 + i * 0.065, side * 1.253, 1.28, 0.032, 0.024, "#394450");
    box(5.77, 2.61, side * 1.39, 0.1, 0.08, 0.57, frame);
    box(5.77, 2.34, side * 1.61, 0.17, 0.53, 0.22, frame, 0, 0.055);
    box(5.68, 2.34, side * 1.61, 0.02, 0.4, 0.16, silver);
    box(6, 0.88, side * 0.89, 0.04, 0.23, 0.57, frame);
    box(6.03, 0.89, side * 0.89, 0.04, 0.126, 0.41, "#fff5dc", 2);
    box(-6, 0.94, side * 1.035, 0.04, 0.49, 0.19, frame);
    box(-6.03, 0.9, side * 1.035, 0.035, 0.31, 0.145, "#ed1c27", 3);
    box(-6.03, 1.105, side * 1.035, 0.035, 0.065, 0.145, "#ff9426", 2);
  }

  // Windscreen with two wipers, destination strips and rear engine grille.
  box(5.99, 1.92, 0, 0.025, 1.29, 2.21, glass, 1);
  box(-5.99, 2, 0, 0.025, 1.16, 2.21, glass, 1);
  for (const z of [-0.52, 0.52]) add(new BoxGeometry(0.032, 0.04, 0.83).rotateX(-0.17).translate(6.017, 1.46, z), frame);
  box(-6, 2.67, 0, 0.03, 0.082, 1.05, "#dc1425", 3);
  for (const end of [-1, 1]) {
    box(end * 6.01, 0.51, 0, 0.025, 0.12, 0.54, paint);
    for (let i = 0; i < 4; i++) box(end * 6.01, 0.81 + i * 0.079, 0, 0.025, 0.042, 1.1, frame);
  }
  add(new PlaneGeometry(2.17, 0.33).rotateY(Math.PI / 2).translate(6.015, 2.685, 0), paint, 4);
  add(new PlaneGeometry(1.88, 0.35).translate(2.64, 2.5, 1.29), paint, 4);
  add(new PlaneGeometry(0.66, 0.32).rotateY(-Math.PI / 2).translate(-6.016, 2.37, 0), paint, 7);

  // The revealed step stays fixed as the two glazed leaves slide outwards.
  for (const x of [0.26, 5.01]) {
    box(x, 1.485, 1.288, 1.5, 2.31, 0.045, frame);
    box(x, 1.64, 1.312, 1.3, 1.78, 0.016, glass, 1);
    box(x, 0.63, 1.313, 1.32, 0.26, 0.014, "#525f61");
    box(x, 0.4, 1.32, 1.33, 0.095, 0.055, "#f7ba38", 2);
    for (const direction of [-1, 1]) {
      box(x + direction * 0.59, 1.49, 1.32, 0.047, 2, 0.05, "#eeb947");
      slide = direction;
      box(x + slide * 0.36, 1.49, 1.352, 0.717, 2.24, 0.06, frame);
      box(x + slide * 0.36, 1.49, 1.39, 0.57, 2.02, 0.026, glass, 8);
      box(x + slide * 0.36, 1.19, 1.408, 0.6, 0.06, 0.02, frame);
      slide = 0;
    }
  }

  const model = new BufferGeometry();
  for (const [name, values, width] of [
    ["position", positions, 3], ["normal", normals, 3], ["color", colors, 3], ["uv", uv, 2], ["part", parts, 2],
  ] as const) model.setAttribute(name, new BufferAttribute(new Float32Array(values), width));
  return model;
}

/** One shared sign atlas. Stable slots avoid re-rasterising LED text as buses move. */
function signs() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = capacity * 80;
  const context = canvas.getContext("2d")!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const labels: string[] = [];
  function write(index: number, { line, to }: Bus["trip"]) {
    const label = line + " " + to;
    if (labels[index] === label) return;
    labels[index] = label;
    const top = index * 80;
    context.fillStyle = "#0a110e";
    context.fillRect(0, top, 512, 80);
    context.fillStyle = "#ffb838";
    context.font = "bold 63px monospace";
    context.textAlign = "center";
    context.fillText(line, 72, top + 61, 128);
    context.font = "bold 49px sans-serif";
    context.textAlign = "left";
    context.fillText(to, 149, top + 56, 353);
    texture.needsUpdate = true;
  }
  return { texture, write };
}

/** The scene caches its sun shadows. A soft contact patch must travel with the bus. */
function contactShadow() {
  const shape = new PlaneGeometry(14, 4.4, 28, 12).rotateX(-Math.PI / 2).translate(0, 0.07, 0);
  const position = shape.attributes.position;
  const colors = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const x = Math.max(0, Math.abs(position.getX(i)) - 5.2);
    const z = Math.max(0, Math.abs(position.getZ(i)) - 0.8);
    colors[i * 4 + 3] = 0.58 * Math.max(0, 1 - Math.hypot(x, z) / 1.4);
  }
  shape.setAttribute("color", new BufferAttribute(colors, 4));
  const shadow = new InstancedMesh(shape, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }), capacity);
  shadow.frustumCulled = false;
  shadow.count = 0;
  return shadow;
}

export function createBusModel(world: World, night: IUniform<number>) {
  const boards = signs();
  const geometry = body();
  const motion = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  geometry.setAttribute("motion", motion);
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.46 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uNight: night, board: { value: boards.texture } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec2 part;
        attribute vec4 motion;
        varying vec2 vBoard;
        varying float vFinish;
        varying float vBrake;
        varying vec2 vGlass;`)
      .replace("#include <color_vertex>", `#include <color_vertex>
        vFinish = part.x;
        vBrake = motion.y;
        vGlass = vec2(position.x + position.z, position.y);
        vBoard = vec2(uv.x * (part.x == 7.0 ? 0.28 : 1.0), 1.0 - (float(gl_InstanceID) + 0.97 - uv.y * 0.94) / ${capacity}.0);
        if (part.x == 5.0) vColor.rgb = mix(vec3(0.012, 0.22, 0.32), vec3(0.92, 0.24, 0.018), motion.w);`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        transformed.x += part.y * motion.x * 0.665;
        if (part.x == 6.0) {
          vec2 axle = vec2(sign(position.x) * 3.0, ${radius});
          float c = cos(motion.z), s = sin(motion.z);
          transformed.xy = axle + mat2(c, -s, s, c) * (position.xy - axle);
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D board;
        uniform float uNight;
        varying vec2 vBoard;
        varying float vFinish;
        varying float vBrake;
        varying vec2 vGlass;`)
      .replace("#include <emissivemap_fragment>", `
        if (abs(vFinish - 1.0) < 0.5 || vFinish > 7.5) {
          float sky = smoothstep(1.45, 2.65, vGlass.y);
          float glint = smoothstep(0.82, 1.0, cos(vGlass.x * 2.0 - vGlass.y));
          diffuseColor.rgb *= 0.6 + sky;
          totalEmissiveRadiance += mix(vec3(0.018, 0.034, 0.052) * sky * (1.0 + glint),
            vec3(0.34, 0.22, 0.09) * (vFinish > 7.5 ? 0.29 : 0.84 + sky * 0.4), uNight);
        } else if (vFinish > 1.5 && vFinish < 2.5) {
          totalEmissiveRadiance += diffuseColor.rgb * (0.32 + uNight * 3.0);
        } else if (vFinish > 2.5 && vFinish < 3.5) {
          totalEmissiveRadiance += diffuseColor.rgb * (uNight * 0.52 + vBrake * 3.7);
        } else if (abs(vFinish - 4.0) < 0.5 || vFinish > 6.5) {
          diffuseColor.rgb = vec3(0.0);
          totalEmissiveRadiance = texture2D(board, vBoard).rgb * 1.5;
        }`);
  };
  const mesh = new InstancedMesh(geometry, material, capacity);
  const shadow = contactShadow();
  mesh.add(shadow);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  const matrix = new Matrix4();
  const incline = new Matrix4();
  function add(bus: Bus) {
    if (mesh.count === capacity) return false;
    const slot = mesh.count++;
    boards.write(slot, bus.trip);
    motion.setXYZW(slot, bus.doors, Number(bus.braking || bus.speed === 0), (bus.metres / radius) % (2 * Math.PI), Number(isExpress(bus.trip.line)));
    const dx = Math.cos(bus.angle) * 3, dy = Math.sin(bus.angle) * 3;
    const front = world.heightAt(bus.x + dx, bus.y + dy);
    const rear = world.heightAt(bus.x - dx, bus.y - dy);
    // The main roads sit 45–50 cm above the terrain. Use both axles on hills.
    matrix.makeRotationY(bus.angle).multiply(incline.makeRotationZ(Math.atan2(front - rear, 6)));
    matrix.setPosition(bus.x, (front + rear) / 2 + 0.49, -bus.y);
    mesh.setMatrixAt(slot, matrix);
    shadow.setMatrixAt(slot, matrix);
    return true;
  }
  return {
    mesh,
    add,
    update() {
      shadow.count = mesh.count;
      if (!mesh.count) return;
      shadow.instanceMatrix.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      motion.needsUpdate = true;
    },
    dispose() {
      boards.texture.dispose();
      shadow.dispose();
      mesh.dispose();
    },
  };
}
