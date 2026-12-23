import {
  BoxGeometry, Color, ConeGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial,
  SphereGeometry, TorusGeometry, Vector3, type BufferGeometry,
} from "three";
import type { World } from "../world";
import type { Miniature } from "./types";

type Pose = { x: number; y: number; angle: number };
function route(id: string, start: number, speed: number, points: [number, number][]) {
  let length = 0;
  const legs = points.slice(1).map(([x, y], i) => {
    const [a, b] = points[i];
    const distance = Math.hypot(x - a, y - b);
    length += distance;
    return { x, y, angle: Math.atan2(y - b, x - a), end: length };
  });
  function at(metres: number, side = 0): Pose {
    const distance = Math.max(0, Math.min(length, metres));
    const leg = legs.find(l => l.end >= distance) ?? legs[legs.length - 1];
    const c = Math.cos(leg.angle), s = Math.sin(leg.angle);
    return {
      x: leg.x + (distance - leg.end) * c + side * s,
      y: leg.y + (distance - leg.end) * s - side * c,
      angle: leg.angle,
    };
  }
  return { id, start, speed, at, length, middle: at(length / 2) };
}

// OSM ways in shared map metres. The parties and their timings are fictional.
const paths = [
  // Blomberghaus, ways 32277125 and 103834867
  route("hike", 8, 1.18, [[3025.5,-15108],[3041.3,-15110.7],[3046.5,-15116],[3046.3,-15125.4],
    [3050.7,-15134.6],[3055.6,-15141.2],[3058.1,-15143.8],[3049.1,-15142.5],[3039.6,-15141.7],[3033.4,-15141.9]]),
  // Kräutererlebnispark, way 660767258
  route("park", 9, 1.12, [[7.5,-13796.4],[16.4,-13793.8],[17.8,-13793.3],[28.1,-13789.7],[34.6,-13786.9],
    [37.4,-13786.2],[49.1,-13782.9],[59.8,-13779.6],[63.8,-13778.2],[66.9,-13776],[69.1,-13772.2]]),
  // Marktstraße pedestrian zone, way 8608376
  route("stroll", 25, 1.24, [[7527.6,-12119.1],[7552.1,-12117],[7593,-12114],[7627.1,-12106.7],[7646.6,-12102.9],[7659.2,-12104.4]]),
  // Access to Klosterplatz, way 221625120
  route("wedding", 1.5, 0.94, [[9920.1,-2172.7],[9921.5,-2186.6],[9921.4,-2196.9]]),
  // Shared cycle and foot path north of Egling, way 1073059455
  route("cycle", 13, 4.55, [[2836.6,6130.6],[2799.8,6181.5],[2782.3,6204.7],[2767.7,6232.1],[2752.9,6264.5],[2734.2,6318.6]]),
];
const coats = [0xcb3b35, 0x228e87, 0xe9a530, 0x377ac9, 0x9357a3, 0xf07943, 0xfef5db, 0x20344a];
const dark = 0x202c38, white = 0xfff8ee, brown = 0x93562d;

export function createOutings(world: World): Miniature {
  const group = new Group();
  const material = new MeshStandardMaterial({ roughness: 0.85 });
  function batch(geometry: BufferGeometry, count: number) {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  }
  const box = batch(new BoxGeometry(), 220);
  const ball = batch(new SphereGeometry(0.5, 10, 7), 64);
  const wheel = batch(new TorusGeometry(0.34, 0.034, 6, 20), 8);
  const dress = batch(new ConeGeometry(0.44, 1.28, 12), 1);
  const meshes = [box, ball, wheel, dress];
  const base = new Matrix4(), pose = new Matrix4(), scale = new Vector3(), color = new Color();
  function place({ x, y, angle }: Pose, size = 1) {
    base.makeRotationY(angle).scale(scale.setScalar(size)).setPosition(x, world.heightAt(x, y) + 0.09, -y);
  }
  function part(tint: number, x: number, y: number, z: number, w: number, h: number, d: number, turn = 0, mesh = box) {
    pose.makeRotationZ(turn).scale(scale.set(w, h, d)).setPosition(x, y, z).premultiply(base);
    mesh.setMatrixAt(mesh.count, pose);
    mesh.setColorAt(mesh.count++, color.setHex(tint));
  }
  function rod(tint: number, a: number, b: number, x: number, y: number, z: number, width: number) {
    part(tint, (a + x) / 2, (b + y) / 2, z, Math.hypot(x - a, y - b), width, width, Math.atan2(y - b, x - a));
  }
  function person(at: Pose, i: number, stride: number, role = "") {
    place(at, role === "child" ? 0.71 : 1);
    const coat = coats[i % coats.length], skin = i % 3 === 1 ? 0xb77b5b : 0xeeb591;
    const seated = role === "seat", cycling = role === "cycle";
    const hip = seated ? 0.55 : cycling ? 0.94 : 0.8;
    const lean = cycling ? 0.18 : 0;
    part(coat, lean / 2, hip + 0.31, 0, 0.35, 0.65, 0.43, -lean * 1.6);
    part(skin, lean, hip + 0.79, 0, 0.31, 0.35, 0.31, 0, ball);
    part(cycling ? coat : i % 2 ? brown : dark, lean - 0.025, hip + 0.9, 0, 0.36, 0.23, 0.36, 0, ball);
    for (const side of [-1, 1]) {
      const z = side * 0.115, step = stride * side;
      if (cycling || seated) {
        const pedal = cycling ? 0.35 + step * 0.17 : 0.06;
        rod(dark, 0, hip, 0.38, pedal + 0.38, z, 0.15);
        rod(dark, 0.38, pedal + 0.38, cycling ? 0.17 : 0.36, pedal, z, 0.14);
      } else {
        rod(dark, 0, hip, step * 0.3, 0.05, z, 0.16);
      }
      const hand = cycling ? 0.61 : role === "photo" ? 0.27 : -step * 0.23;
      const level = role === "photo" ? 1.57 : cycling ? 1.07 : hip - 0.02;
      rod(coat, lean, hip + 0.55, hand, level, side * 0.26, 0.13);
      part(skin, hand, level, side * 0.26, 0.14, 0.14, 0.14, 0, ball);
      if (role === "hike") rod(dark, hand, level, hand - 0.22, 0.02, side * 0.3, 0.038);
    }
    if (role === "hike") {
      part(coats[(i + 2) % coats.length], -0.25, 1.1, 0, 0.26, 0.62, 0.43);
      part(dark, -0.25, 1.4, 0, 0.2, 0.2, 0.57, 0, ball);
      part(brown, 0, 1.72, 0, 0.56, 0.06, 0.54, 0, ball);
    } else if (role === "photo") {
      part(dark, 0.27, 1.57, 0, 0.16, 0.21, 0.43);
      part(0x5782ac, 0.38, 1.57, 0, 0.14, 0.16, 0.16, 0, ball);
    } else if (role === "bride") {
      part(white, 0, 0.66, 0, 1, 1, 1, 0, dress);
      part(white, -0.23, 1.43, 0, 0.13, 0.62, 0.36, 0.3);
      for (let n = -1; n <= 1; n++) part(n ? 0xe25578 : white, 0.29, 1.09, n * 0.11, 0.18, 0.2, 0.18, 0, ball);
    } else if (cycling) {
      for (const x of [-0.39, 0.69]) {
        part(dark, x, 0.38, 0, 1, 1, 1, 0, wheel);
        rod(coat, x, 0.38, x < 0 ? 0 : 0.55, 0.87, 0, 0.055);
      }
      rod(coat, -0.39, 0.38, 0.15, 0.35, 0, 0.055);
      rod(coat, 0, 0.87, 0.15, 0.35, 0, 0.055);
      rod(coat, 0.15, 0.35, 0.55, 0.87, 0, 0.055);
      rod(dark, 0.55, 0.87, 0.61, 1.07, 0, 0.05);
      part(dark, 0.61, 1.07, 0, 0.05, 0.05, 0.59);
    }
  }
  function dog(at: Pose, t: number) {
    place(at);
    part(brown, 0, 0.43, 0, 0.77, 0.33, 0.31, 0, ball);
    part(white, 0.33, 0.63, 0, 0.35, 0.35, 0.29, 0, ball);
    part(dark, 0.51, 0.62, 0, 0.12, 0.1, 0.14);
    part(brown, -0.44, 0.57, 0.09 * Math.sin(t * 11), 0.38, 0.08, 0.09, -0.72);
    for (const side of [-1, 1]) {
      part(brown, 0.28, 0.63, side * 0.15, 0.14, 0.24, 0.07);
      for (const x of [-0.23, 0.23]) part(brown, x, 0.18, side * 0.1, 0.09, 0.36, 0.09, x * side * Math.sin(t * 11) * 2);
    }
  }
  function bench(x: number, y: number) {
    const at = { x, y, angle: -1.26 };
    place(at);
    for (const side of [-1, 1]) part(dark, 0, 0.24, side * 0.77, 0.36, 0.48, 0.07);
    part(brown, 0, 0.47, 0, 0.49, 0.1, 2.05);
    for (const h of [0.71, 0.93]) part(brown, -0.24, h, 0, 0.08, 0.18, 2.05);
    person(at, 4, 0, "seat");
  }

  return {
    group,
    update(frame) {
      for (const mesh of meshes) mesh.count = 0;
      for (const path of paths) {
        const { id, start, speed, middle, at } = path;
        const active = frame.action?.id === id;
        if (!active && (frame.action || frame.saver || frame.reduced || frame.hour < 8 || frame.hour >= 19 ||
          frame.view.distance > 260 || Math.hypot(frame.view.x - middle.x, frame.view.y - middle.y) > 250)) continue;
        if (!world.cityAt(middle.x, middle.y)) continue;
        const t = frame.action?.elapsed ?? frame.seconds % (id === "wedding" ? 900 : (path.length - start) / speed);
        if (id === "wedding" && t > 26) continue;
        const walking = id !== "wedding" || t < 11 || t > 17;
        const distance = start + speed * (id === "wedding" ? t - Math.min(6, Math.max(0, t - 11)) : t);
        if (active) frame.focus = at(distance);
        const stride = (i: number) => walking ? Math.sin(t * 6 + i) : 0;
        if (id === "cycle" || id === "hike") {
          for (let i = 0; i < 4; i++) person(at(distance - i * (id === "cycle" ? 3.2 : 1.65)), i, stride(i), id);
        } else if (id === "park") {
          // OSM bench nodes 12279159244, 12279159246 and 12279159247.
          bench(27.1, -13788.6);
          bench(47.5, -13780.6);
          bench(57, -13777.6);
          person(at(distance, 0.23), 2, stride(0));
          person(at(distance + 1.5, -0.2), 3, stride(2), "child");
          dog(at(distance + 3 + Math.sin(t), 0.29), t);
        } else if (id === "stroll") {
          for (let i = 0; i < 14; i++) {
            const spot = at((distance + i * 19) % path.length, (i % 5 - 2) * 0.78);
            person(spot, i, stride(i), i % 4 === 3 ? "child" : "");
          }
          person({ ...at(41, 2.8), angle: Math.PI / 2 }, 3, 0, "photo");
          dog(at(distance + 1.3, -1.5), t);
        } else {
          person(at(distance, -0.41), 6, stride(0), "bride");
          person(at(distance, 0.41), 7, stride(1));
          const aside = Math.max(0, Math.min(1, (t - 17) / 2));
          person({ ...at(17, aside * 1.7), angle: Math.PI / 2 * (1 - aside) }, 2, 0, "photo");
          for (let i = 0; i < 10; i++) {
            const side = i % 2 ? 1 : -1;
            person({ ...at(7 + Math.floor(i / 2) * 1.4, side * 1.46), angle: side > 0 ? 0 : Math.PI },
              i, 0, i < 2 ? "child" : "");
          }
          if (!walking) {
            place(at(distance));
            for (let i = 0; i < 48; i++) {
              const f = ((t - 11) / 2 + i * 0.37) % 1;
              part(coats[i % 7], Math.sin(i * 3.1) * 1.8, 3.8 - f * f * 3.7, Math.cos(i * 7 + f) * 1.6, 0.1, 0.04, 0.08, i + f * 6);
            }
          }
        }
      }
      for (const mesh of meshes) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return box.count > 0;
    },
  };
}
