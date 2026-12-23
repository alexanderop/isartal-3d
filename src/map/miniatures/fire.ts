import {
  BoxGeometry, CatmullRomCurve3, Color, CylinderGeometry, Group, InstancedMesh,
  Matrix4, MeshBasicMaterial, MeshStandardMaterial, Vector3,
} from "three";
import type { World } from "../world";
import type { Miniature } from "./types";

// Feuerwache Süd, Jeschkenstraße 30. Trace the exit past the front of
// building 10043, the two lanes of road 1624 and the courtyard off 2281.
// The practice target is fictional and stands clear of the houses.
const route = (points: number[][]) => new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)));
const outward = route([
  [1936.4, -2249.7], [1932.8, -2259.7], [1927, -2275], [1923, -2280],
  [1919.8, -2280.7], [1903.4, -2276.1], [1888, -2272.7], [1885, -2270], [1887.6, -2263.8],
]);
const homeward = route([
  [1887.6, -2263.8], [1890, -2258.5], [1892.6, -2256.8], [1895, -2259.6],
  [1892.8, -2267.8], [1894.6, -2275.7], [1903.4, -2279.1], [1919.8, -2283.7],
  [1933, -2288.8], [1941, -2289], [1945, -2281], [1947, -2267],
  [1944, -2260], [1938, -2258], [1934, -2260], [1932, -2265.3],
]);
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

/** The engine finishes the loop on the apron and reverses into its bay. */
export function drillPosition(seconds: number) {
  const away = seconds < 26;
  const path = away ? outward : homeward;
  const t = ease(away ? (seconds - 2) / 11 : (seconds - 26) / 12);
  const position = path.getPointAt(t);
  const tangent = path.getTangentAt(t);
  if (seconds >= 38) position.lerp(outward.getPointAt(0), ease((seconds - 38) / 3));
  return { x: position.x, y: position.y, heading: Math.atan2(tangent.y, tangent.x) };
}

export function createFire(world: World): Miniature {
  const group = new Group();
  const paint = new MeshStandardMaterial({ roughness: 0.62 });
  const panels = new InstancedMesh(new BoxGeometry(), paint, 150);
  const wheels = new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 16).rotateX(Math.PI / 2), paint, 8);
  const lamps = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 8);
  const water = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial({ transparent: true, opacity: 0.82 }), 70);
  const batches = [panels, wheels, lamps, water];
  group.add(...batches);
  group.visible = false;
  for (const mesh of batches) mesh.frustumCulled = false;
  const base = new Matrix4(), local = new Matrix4(), color = new Color();
  function part(x: number, y: number, z: number, length: number, height: number, width: number, tint: number, mesh: InstancedMesh = panels) {
    local.makeScale(length, height, width).setPosition(x, y, z).premultiply(base);
    mesh.setMatrixAt(mesh.count, local);
    mesh.setColorAt(mesh.count++, color.setHex(tint));
  }
  function place(x: number, y: number, angle: number, lift: number) {
    base.makeRotationY(angle).setPosition(x, world.heightAt(x, y) + lift, -y);
  }
  const red = 0xe22325, white = 0xf5f2e7, yellow = 0xffe235, black = 0x18202b, silver = 0xa2abb5;

  function garage(t: number) {
    const open = ease(t / 1.8) - ease((t - 40) / 2);
    place(1935, -2253.4, 0.345, 0.05);
    part(0, 2.2, 0, 5, 4.4, 0.25, black);
    for (const sign of [-1, 1]) part(sign * 2.6, 2.25, 0, 0.24, 4.5, 0.38, white);
    part(0, 4.55, 0, 5.45, 0.3, 0.45, red);
    if (open < 1) part(0, 2.2 + open * 2.2, 0.18, 4.8, 4.4 * (1 - open), 0.1, silver);
  }
  function engine(t: number, reduced: boolean, { x, y, heading }: ReturnType<typeof drillPosition>) {
    const lift = 0.12 + 0.36 * (1 - ease((y + 2273) / 8));
    place(x, y, heading, lift);
    part(0, 0.68, 0, 7.8, 0.5, 2.35, black);
    part(-1.5, 1.98, 0, 4.9, 2.3, 2.42, red);
    part(2.55, 1.51, 0, 2.85, 1.5, 2.4, red);
    part(2.55, 2.41, 0, 2.85, 0.98, 2.36, 0x21384b);
    part(2.55, 2.98, 0, 2.92, 0.18, 2.45, white);
    part(3.96, 0.8, 0, 0.18, 0.4, 2.5, white);
    part(4, 1.3, 0, 0.1, 0.48, 1.3, black);
    for (const side of [-1, 1]) {
      for (const axle of [-2.4, 2.5]) {
        part(axle, 0.54, side * 1.09, 1.08, 1.08, 0.43, black, wheels);
        part(axle, 0.54, side * 1.32, 0.58, 0.58, 0.045, silver, wheels);
      }
      for (const bay of [-3.1, -1.5, 0.1]) part(bay, 2.13, side * 1.22, 1.46, 1.55, 0.045, silver);
      part(0, 1.23, side * 1.23, 7.87, 0.17, 0.04, yellow);
      part(2.35, 2.4, side * 1.19, 0.15, 1.02, 0.08, red);
      part(-0.75, 3.28, side * 0.4, 6.1, 0.13, 0.1, white);
      part(4.05, 1.28, side * 0.94, 0.06, 0.27, 0.4, 0xfff9c2, lamps);
      const flash = !reduced && side * Math.sin(t * Math.PI * 3) > 0;
      for (const end of [-3.72, 3.42]) {
        part(end, 3.28, side * 0.91, 0.37, 0.31, 0.48, flash ? 0x66edff : 0x0044e8, lamps);
      }
    }
    for (let i = 0; i < 13; i++) part(-3.52 + i * 0.46, 3.28, 0, 0.07, 0.07, 0.8, silver);
  }
  function exercise(t: number, saver: boolean) {
    place(1893, -2266, 0, 0);
    part(0, 0.78, 0, 0.6, 1.56, 1.4, red);
    part(0, 1.05, 0, 0.65, 0.32, 1.43, white);
    const walk = ease((t - 13) / 3) - ease((t - 23) / 3);
    if (walk <= 0) return;
    const x = 1889.1 + 1.8 * walk, y = -2264 - walk;
    for (const side of [-1, 1]) {
      place(x, y + side * 0.52, 0, 0.14);
      part(0, 1.03, 0, 0.42, 0.74, 0.54, black);
      part(0, 0.86, 0, 0.44, 0.11, 0.55, yellow);
      part(0, 1.53, 0, 0.34, 0.32, 0.32, 0xb77b5c);
      part(0, 1.73, 0, 0.46, 0.22, 0.45, yellow);
      for (const leg of [-1, 1]) {
        part(leg * Math.sin(walk * 10) * 0.15, 0.37, leg * 0.15, 0.26, 0.74, 0.23, black);
        part(0.25, 1.16, leg * 0.28, 0.52, 0.19, 0.18, black);
      }
    }
    for (let i = 0; i <= 23; i++) {
      const u = i / 23;
      place(1886 + (x - 1886) * u, -2267.3 + (y + 2267.3) * u - 1.1 * Math.sin(u * Math.PI), 0, 0.4 + u ** 7 * 0.9);
      part(0, 0, 0, 0.28, 0.11, 0.2, yellow);
    }
    if (t < 16 || t >= 23) return;
    const count = saver ? 28 : 64;
    for (let i = 0; i < count; i++) {
      const u = (i / count + t * 1.5) % 1;
      place(x + 0.35 + u * (1893 - x - 0.35), y - u + u * 0.37 * Math.sin(i * 35), 0, 1.36 + u * (2.5 - 2.8 * u));
      part(0, 0, 0, 0.13, 0.12, 0.12, 0x95e3ff, water);
    }
  }

  return {
    group,
    update(frame) {
      const t = frame.action?.id === "fire" ? frame.action.elapsed : 0;
      const active = frame.action?.id === "fire" && t < 42;
      group.visible = (active || (frame.view.distance < 700 && Math.hypot(frame.view.x - 1935, frame.view.y + 2253) < 400))
        && Boolean(world.cityAt(1935, -2253));
      if (!group.visible) return false;
      for (const mesh of batches) mesh.count = 0;
      garage(t);
      if (t >= 2 && t < 41) {
        const enginePosition = drillPosition(t);
        engine(t, frame.reduced, enginePosition);
        frame.emergency = enginePosition;
      }
      if (active) exercise(t, frame.saver);
      for (const mesh of batches) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return active;
    },
  };
}
