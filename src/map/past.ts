import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DataTexture,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  RGFormat,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
  type IUniform,
  type WebGLProgramParametersWithUniforms,
} from "three";
import type { City } from "./city";
import type { Past } from "./history";
import { solid } from "./meshes";

export function landTexture({ columns, rows, land }: Past) {
  const texture = new DataTexture(land, columns, rows, RGFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/**
Shows each instance only during its own years, for the picture and for its shadow.
*/
function lifetimes(uniforms: Record<string, IUniform>) {
  return (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uYear;\nattribute vec2 life;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed *= smoothstep(life.x - 1.0, life.x + 0.5, uYear) * (1.0 - smoothstep(life.y - 1.0, life.y + 1.5, uYear));");
  };
}
function instances(geometry: BufferGeometry, material: MeshStandardMaterial, count: number, uniforms: Record<string, IUniform>) {
  const mesh = new InstancedMesh(geometry, material, count);
  material.onBeforeCompile = lifetimes(uniforms);
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  depth.onBeforeCompile = lifetimes(uniforms);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = mesh.receiveShadow = true;
  // The instances span the whole town, so a check against one bounding sphere would never help.
  mesh.frustumCulled = false;
  return mesh;
}

function felledTrees(city: City, { trees }: Past, keepEvery: number, uniforms: Record<string, IUniform>) {
  const total = trees.length / 4;
  const count = Math.floor(total / keepEvery);
  const shape = solid([[0.03, 0], [0.03, 0.1], [0.5, 0.14], [0.2, 0.52], [0.34, 0.5], [0, 1]], 5);
  const life = new Float32Array(count * 2);
  const mesh = instances(shape, new MeshStandardMaterial({ roughness: 1, flatShading: true }), count, uniforms);
  const [matrix, size, color] = [new Matrix4(), new Vector3(), new Color()];
  for (let n = 0; n < count; n++) {
    const i = n * keepEvery;
    const [x, y, height] = [trees[i] / 2, trees[total + i] / 2, trees[2 * total + i]];
    const spread = height * (0.36 + (n % 5) * 0.03) * Math.sqrt(keepEvery);
    matrix.makeRotationY(n).scale(size.set(spread, height, spread)).setPosition(x, city.heightAt(x, y) - 0.3, -y);
    mesh.setMatrixAt(n, matrix);
    mesh.setColorAt(n, color.setHSL(0.34 + (n % 7) * 0.006, 0.36, 0.11 + (n % 9) * 0.009));
    life.set([0, trees[3 * total + i]], n * 2);
  }
  shape.setAttribute("life", new InstancedBufferAttribute(life, 2));
  return mesh;
}

/**
A house one metre long, wide and high: walls, then a roof that starts at `eaves` and ends in a ridge of width `ridge`.
*/
function hut(eaves: number, ridge: number, wall: string, roof: string) {
  const [low, high] = [[-0.5, 0.5], [-ridge / 2, ridge / 2]];
  const position: number[] = [];
  const color: number[] = [];
  const face = (tone: string, ...corners: [number, number, number][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      position.push(...corners[k]);
      color.push(...new Color(tone));
    }
  };
  for (const [z, top] of [[low[0], high[0]], [low[1], high[1]]]) {
    const [a, b] = z < 0 ? [0.5, -0.5] : [-0.5, 0.5];
    face(wall, [a, -0.4, z], [b, -0.4, z], [b, eaves, z], [a, eaves, z]);
    face(roof, [a, eaves, z], [b, eaves, z], [b, 1, top], [a, 1, top]);
  }
  for (const x of [-0.5, 0.5]) {
    const [a, b, c, d] = x < 0 ? [low[0], low[1], high[1], high[0]] : [low[1], low[0], high[0], high[1]];
    face(wall, [x, -0.4, a], [x, -0.4, b], [x, eaves, b], [x, eaves, a]);
    face(wall, [x, eaves, a], [x, eaves, b], [x, 1, c], [x, 1, d]);
  }
  face(roof, [-0.5, 1, high[1]], [0.5, 1, high[1]], [0.5, 1, high[0]], [-0.5, 1, high[0]]);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
  geometry.computeVertexNormals();
  return geometry;
}
/*
Timber barracks with flat felt roofs, bunkers under planted earth, and concrete halls, as the period photos show them.
*/
const kinds = [
  { height: 5, shape: () => hut(0.62, 0.02, "#6d5138", "#8d8a80") },
  { height: 7, shape: () => hut(0.28, 0.45, "#8a8880", "#5b7a3c") },
  { height: 9, shape: () => hut(0.94, 0.98, "#a5a196", "#6d7a55") },
];

function vanishedBuildings(city: City, { buildings }: Past, uniforms: Record<string, IUniform>) {
  const total = buildings.length / 8;
  const group = new Group();
  const [matrix, size] = [new Matrix4(), new Vector3()];
  for (const [kind, { height, shape }] of kinds.entries()) {
    const list = Array.from({ length: total }, (_, n) => n).filter((n) => buildings[5 * total + n] === kind);
    const geometry = shape();
    const mesh = instances(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), list.length, uniforms);
    const life = new Float32Array(list.length * 2);
    for (const [slot, n] of list.entries()) {
      const at = (column: number) => buildings[column * total + n];
      const [x, y] = [at(0) / 2, at(1) / 2];
      const tall = Math.min(height, 2.5 + at(3) * 0.3);
      matrix.makeRotationY(at(4) / 1000).scale(size.set(at(2), tall, at(3))).setPosition(x, city.heightAt(x, y), -y);
      mesh.setMatrixAt(slot, matrix);
      life.set([at(6), at(7)], slot * 2);
    }
    geometry.setAttribute("life", new InstancedBufferAttribute(life, 2));
    group.add(mesh);
  }
  return group;
}

export function createPast(city: City, past: Past, keepEvery: number, uniforms: Record<string, IUniform>) {
  const group = new Group();
  group.add(felledTrees(city, past, keepEvery, uniforms), vanishedBuildings(city, past, uniforms));
  return group;
}

/**
The first geothermal loop, true to scale: two wells 4,500 m deep and twelve bores that run 3,300 m sideways.
Which way they run is a guess.
*/
export function createLoop(city: City, x: number, y: number) {
  const top = city.heightAt(x, y);
  const [deep, far] = [-4500, 3300];
  const uniforms = { uTime: { value: 0 }, uShown: { value: 0 } };
  // Opaque, so the faint haze of the mountains is laid over the pipes and cannot cut them.
  const material = new ShaderMaterial({
    toneMapped: false,
    uniforms,
    vertexShader: "varying vec2 vUv; varying float vHeight; void main() { vUv = uv; vHeight = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vHeight; uniform float uTime; uniform float uShown;
      void main() {
        // The wells reach down as the camera dives.
        if (vHeight < -4800.0 * uShown) discard;
        // Cold water goes down and out. It comes back hot.
        vec3 color = mix(mix(vec3(0.02, 0.32, 1.0), vec3(0.55, 0.05, 0.6), smoothstep(0.3, 0.5, vUv.x)), vec3(1.0, 0.2, 0.01), smoothstep(0.48, 0.68, vUv.x));
        float pulse = pow(0.5 + 0.5 * sin((vUv.x * 44.0 - uTime * 2.2)), 3.0);
        gl_FragColor = vec4(color * (0.55 + pulse * 0.6), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const group = new Group();
  for (let n = 0; n < 12; n++) {
    const [side, sink] = [(n % 6) - 2.5, n < 6 ? 0 : -170];
    const point = (along: number, across: number, z: number) => new Vector3(x + along, z, -y + across);
    const path = [
      point(0, 0, top), point(0, 0, deep * 0.5), point(0, side * 6, deep * 0.9), point(230, side * 45, deep + sink), point(far * 0.5, side * 105 - 22, deep + sink),
      point(far, side * 110, deep + sink), point(far * 0.5, side * 105 + 22, deep + sink), point(300, side * 45 + 20, deep + sink), point(90, side * 6, deep * 0.9),
      point(90, 0, deep * 0.5), point(90, 0, top),
    ];
    group.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(path, false, "catmullrom", 0.12), 260, 20, 6), material));
  }
  group.visible = false;
  return { group, uniforms };
}
