import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Color, DoubleSide,
  Group, InstancedMesh, Matrix4, MeshStandardMaterial, SphereGeometry, Vector3,
} from "three";
import type { World } from "../world";
import type { Miniature } from "./types";

const white = 0xfffcdf;
const navy = 0x20364a;
const timber = 0x9d542d;
const shirts = [0x219898, 0xee5642, 0xffb52b, 0x4f78ca, 0xf6ebd6, 0xbb4470];

// The Isar flows north-west at the Floßlände. The launch begins just off the
// bank, then approaches the centreline of the water polygons on both models.
function channel(y: number, lane: number) {
  const away = Math.max(0, y - 4950);
  const x = -1514 - 0.34 * (y - 4950) + lane - (lane ? 0 : 14 * Math.exp(-away / 38));
  return { x, y };
}

function lake(phase: number) {
  return { x: -9403 + 25 * Math.sin(phase), y: -3100 + 152 * Math.cos(phase) };
}

function sailcloth() {
  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  triangle.computeVertexNormals();
  return triangle;
}

export function createRiver(world: World): Miniature {
  const group = new Group();
  const surface = new MeshStandardMaterial({ roughness: 0.83, flatShading: true });
  function batch(geometry: BufferGeometry, capacity: number, material = surface) {
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  }
  const box = batch(new BoxGeometry(), 300);
  const round = batch(new CylinderGeometry(0.5, 0.5, 1, 10).rotateZ(Math.PI / 2), 80);
  const oval = batch(new SphereGeometry(0.5, 12, 8), 192);
  const sail = batch(sailcloth(), 24, new MeshStandardMaterial({ side: DoubleSide }));
  const pools = [box, round, oval, sail];
  const base = new Matrix4(), local = new Matrix4(), rotation = new Matrix4();
  const scale = new Vector3(), color = new Color();

  // Local +X is the bow. Fit the keel to both ends of the terrain grid so
  // a long raft clears the small gradients in the surveyed river surface.
  function afloat(x: number, y: number, heading: number, half: number, t: number) {
    const dx = half * Math.cos(heading), dy = half * Math.sin(heading);
    const front = world.heightAt(x + dx, y + dy);
    const back = world.heightAt(x - dx, y - dy);
    const level = Math.max(world.heightAt(x, y), (front + back) / 2);
    base.makeRotationY(heading).multiply(rotation.makeRotationZ(Math.atan2(front - back, 2 * half)));
    base.multiply(rotation.makeRotationX(Math.sin(t * 1.4) * 0.016));
    base.setPosition(x, level + 0.035 + Math.cos(t * 2.3) * 0.025, -y);
  }
  function part(mesh: InstancedMesh, tone: number, x: number, y: number, z: number,
                w: number, h: number, d: number, roll = 0, yaw = 0, pitch = 0) {
    local.makeRotationY(yaw);
    if (roll) local.multiply(rotation.makeRotationX(roll));
    if (pitch) local.multiply(rotation.makeRotationZ(pitch));
    local.scale(scale.set(w, h, d)).setPosition(x, y, z).premultiply(base);
    mesh.setMatrixAt(mesh.count, local);
    mesh.setColorAt(mesh.count++, color.setHex(tone));
  }
  function wake(stern: number, beam: number, t: number, amount: number) {
    for (const side of [-1, 1]) for (let i = 0; i < 7; i++) {
      const f = (t * 0.53 + i / 7) % 1;
      const size = (1 - f) * amount;
      const z = side * (beam + f * 1.6 + Math.sin(i * 3.8) * 0.16);
      part(oval, i % 2 ? 0xa2e1de : 0xe7fff9, -stern - f * 6, 0.035, z, 1.28 * size, 0.05, 0.23 * size, 0, side * 0.29);
    }
  }

  function rider(x: number, y: number, z: number, i: number, t: number, waving: boolean) {
    const skin = i % 3 === 1 ? 0xb5734e : 0xf3bd93;
    part(box, shirts[i % shirts.length], x, y + 0.31, z, 0.32, 0.62, 0.43);
    part(oval, skin, x, y + 0.77, z, 0.31, 0.36, 0.31);
    part(oval, i % 3 ? 0x593929 : navy, x - 0.03, y + 0.88, z, 0.34, 0.19, 0.34);
    if (waving) {
      const turn = 0.6 + 0.59 * Math.sin(t * 5 + i);
      const side = z > 0 ? 1 : -1;
      part(box, skin, x, y + 0.58 + 0.29 * Math.cos(turn), z + side * (0.25 + 0.29 * Math.sin(turn)),
        0.12, 0.64, 0.12, side * turn);
    }
  }

  function raft(y: number, t: number, speed: number) {
    const spot = channel(y, 0);
    const ahead = channel(y + 1, 0);
    afloat(spot.x, y, Math.atan2(1, ahead.x - spot.x), 7, t);
    for (let n = -7; n <= 7; n++) {
      const length = 14.5 - Math.abs(n) * 0.14;
      part(round, n % 2 ? 0xad6931 : 0xcf8c46, 0, 0.08, n * 0.36, length, 0.355, 0.355);
      part(round, 0xf9cd89, length / 2, 0.08, n * 0.36, 0.02, 0.29, 0.29);
    }
    for (const x of [-5.8, -2.6, 2.6, 5.8]) part(box, timber, x, 0.29, 0, 0.21, 0.12, 5.32);
    // Opposing benches, shared table and a striped shelter at the stern.
    part(box, 0xf3bf76, 1.8, 1.08, 0, 4.9, 0.12, 0.81);
    for (const side of [-1, 1]) {
      part(box, 0xb77339, 1.8, 0.73, side * 1.04, 5.2, 0.12, 0.43);
      for (const x of [-4.6, -1.5]) part(box, timber, x, 1.53, side * 1.68, 0.11, 2.38, 0.11);
      for (const x of [-0.3, 3.9]) {
        part(box, timber, x, 0.48, side * 1.04, 0.17, 0.5, 0.35);
        part(box, timber, x, 0.67, side * 0.29, 0.17, 0.77, 0.17);
      }
      for (let i = 0; i < 5; i++) {
        const x = i * 1.03 - 0.23;
        rider(x, 0.79, side * 1.04, i + (side + 1), t, i % 3 === 0);
        part(box, navy, x, 0.64, side * 0.75, 0.34, 0.19, 0.58);
        part(box, navy, x, 0.47, side * 0.54, 0.34, 0.39, 0.17);
      }
    }
    for (let i = 0; i < 9; i++) {
      part(box, i % 2 ? white : 0x307baf, -4.85 + 0.45 * i, 2.75, 0, 0.46, 0.11, 3.94);
    }
    for (const end of [-1, 1]) {
      // The long steering oars swing around their pivots.
      const yaw = 0.2 * Math.sin(t * 1.7 + end);
      const pivot = end * 6;
      rider(end * 5.32, 1.06, 0.24, 2, t, false);
      for (const side of [-1, 1]) part(box, navy, end * 5.32, 0.67, 0.24 + side * 0.13, 0.16, 0.8, 0.17);
      part(box, timber, pivot, 0.77, 0, 0.17, 1.03, 0.17);
      part(round, 0x7d4924, pivot + end * 1.57 * Math.cos(yaw), 0.84, -end * 1.57 * Math.sin(yaw),
        6.4, 0.13, 0.13, 0, yaw, -end * 0.27);
      part(box, 0xde9541, pivot + end * 4.1 * Math.cos(yaw), 0.13, -end * 4.1 * Math.sin(yaw),
        1.4, 0.12, 0.46, 0, yaw, -end * 0.27);
    }
    wake(6.7, 2.5, t, speed);
    return spot;
  }

  function kayak(y: number, lane: number, t: number, i: number) {
    const spot = channel(y, lane);
    if (!world.cityAt(spot.x, spot.y)) return;
    afloat(spot.x, y, 1.9, 2, t);
    part(oval, i % 2 ? 0xffb717 : 0xe94334, 0, 0.07, 0, 4.2, 0.52, 0.88);
    part(oval, navy, 0, 0.29, 0, 1.2, 0.13, 0.62);
    rider(0, 0.28, 0, i, t, false);
    const roll = 0.59 * Math.cos(t * 3);
    const yaw = 0.53 * Math.sin(t * 3);
    part(box, navy, 0.27, 0.76, 0, 0.061, 0.061, 2.65, roll, yaw);
    for (const side of [-1, 1]) {
      const length = 1.25 * side * Math.cos(roll);
      part(box, white, 0.27 + Math.sin(yaw) * length, 0.76 - 1.25 * side * Math.sin(roll), Math.cos(yaw) * length, 0.23, 0.069, 0.46, roll, yaw);
    }
    wake(1.7, 0.35, t, 0.58);
  }

  // Keep the bathing group close to the shore by the Seekiosk Alpenblick,
  // east of the sailing circuit. The leading swimmer sets a leisurely pace.
  function bathers(t: number) {
    const y = -2998 + t * 0.72;
    for (let i = 0; i < 3; i++) {
      const phase = t * 3.4 + i * 2;
      const skin = i === 1 ? 0xb77650 : 0xe9b38e;
      afloat(-9359 - i * 2.45, y - i * 1.75, Math.PI / 2, 0.65, t + i);
      const lift = 0.055 * Math.cos(phase);
      part(oval, shirts[i], -0.07, 0.025, 0, 0.85, 0.25, 0.4);
      part(oval, skin, 0.4, 0.16 + lift, 0, 0.32, 0.38, 0.31);
      part(oval, shirts[i + 1], 0.35, 0.25 + lift, 0, 0.32, 0.23, 0.34);
      for (const side of [-1, 1]) {
        // Breaststroke and the small ripples left by each kick.
        const sweep = 0.82 * (1 - Math.cos(phase));
        part(oval, skin, 0.21 + 0.31 * Math.cos(sweep), 0.05, side * (0.18 + 0.31 * Math.sin(sweep)),
          0.68, 0.11, 0.13, 0, -side * sweep);
        part(oval, skin, -0.72, 0.025, side * 0.18, 0.72, 0.12, 0.13, 0, side * sweep * 0.18);
        for (let n = 0; n < 3; n++) {
          const f = (phase / (2 * Math.PI) + n / 3) % 1;
          part(oval, 0xb6edec, -0.72 - f * 1.5, 0.04, side * (0.3 + f * 0.64),
            0.56 * (1 - f), 0.04, 0.085, 0, side * 0.45);
        }
      }
    }
    // A bather floats in a striped ring closer to the beach.
    afloat(-9355 + Math.sin(t * 0.22) * 0.5, -2988 + Math.cos(t * 0.32), 2.9 + t * 0.08, 0.7, t);
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      part(oval, i % 4 < 2 ? white : 0xff6942, 0.58 * Math.sin(a), 0.13, 0.58 * Math.cos(a),
        0.41, 0.29, 0.32, 0, a);
    }
    rider(0, -0.12, 0, 3, t, true);
    return { x: -9359, y };
  }

  function yacht(phase: number, i: number, t: number) {
    const at = lake(phase);
    afloat(at.x, at.y, Math.atan2(-152 * Math.sin(phase), 25 * Math.cos(phase)), 3.9, t);
    part(oval, navy, 0, 0.07, 0, 8.5, 1.45, 2.48);
    part(oval, white, 0, 0.31, 0, 8.55, 1.13, 2.49);
    part(box, white, -0.21, 0.92, 0, 2.95, 0.79, 1.65);
    part(box, navy, -0.21, 1.08, 0, 2.56, 0.28, 1.68);
    part(box, timber, 0.42, 5.8, 0, 0.11, 10.1, 0.11);
    part(sail, white, 0.34, 1.75, 0, 3.82, 8.76, 1, 0, Math.PI - 0.25);
    part(sail, shirts[i], 0.34, 1.76, 0.015, 3.82, 1.29, 1, 0, Math.PI - 0.25);
    part(sail, i % 2 ? 0xff9742 : 0x4ea6be, 0.57, 1.12, 0, 3.39, 7.59, 1, 0, 0.27);
    rider(-2.48, 0.79, 0, i, t, false);
    wake(3.55, 0.77, t, 0.94);
    return at;
  }

  return {
    group,
    update(frame) {
      for (const mesh of pools) mesh.count = 0;
      const { action, seconds, view, hour } = frame;
      const month = frame.date.getUTCMonth() + 1;
      const ambient = month >= 5 && month <= 9 && !action && !frame.saver && !frame.reduced && hour >= 7 && hour < 20 && view.distance < 1250;
      const launch = action?.id === "raft";
      const sailing = action?.id === "sail";

      if (launch || (ambient && Math.hypot(view.x + 1570, view.y - 5150) < 730)) {
        const t = launch ? action.elapsed : seconds % 245;
        const drift = Math.max(0, t - 3);
        const along = drift < 5 ? drift * drift * 0.3 : 3 * drift - 7.5;
        const y = 4950 + along;
        if (y < 5450 && world.cityAt(channel(y, 0).x, y)) {
          const spot = raft(y, t, Math.min(1, drift / 5));
          if (launch) frame.focus = spot;
        }
        // Faster kayaks use the east channel to pass the raft.
        for (let i = 0; i < 3; i++) {
          const north = 4910 + (launch ? 29 + t * 3.6 + i * 19 : (seconds * 3.6 + i * 184) % 530);
          kayak(north, 7 + i * 3, t + i, i);
        }
      }

      if ((sailing || (ambient && Math.hypot(view.x + 9403, view.y + 3100) < 670)) && world.cityAt(-9403, -3100)) {
        const t = sailing ? action.elapsed : seconds;
        for (let i = 0; i < 5; i++) {
          const location = yacht(1.17 + i * 2 * Math.PI / 5 + t * 0.021, i, t);
          if (sailing && i === 0) frame.focus = location;
        }
      }

      const swimming = action?.id === "swim";
      if ((swimming || (ambient && view.distance < 230 && Math.hypot(view.x + 9359, view.y + 2988) < 225))
          && world.cityAt(-9359, -2988)) {
        const spot = bathers(swimming ? action.elapsed : seconds % 42);
        if (swimming) frame.focus = spot;
      }

      let active = false;
      for (const mesh of pools) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        active = true;
      }
      return active;
    },
  };
}
