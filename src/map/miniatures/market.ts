import {
  BoxGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry,
  InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Vector3,
} from "three";
import type { World } from "../world";
import type { Frame, Miniature } from "./types";

// The two rows run parallel to the path through Karl-Lederer-Platz. The
// mapped pin (134.9,305.9) is near the north end of the market.
const centre = { x: 135, y: 301 };
const turn = -Math.PI / 6;
const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", weekday: "short", month: "short" });
const coat = [0xbc4441, 0x136b67, 0xf6a027, 0x245890, 0x833e61, 0x648738];
const harvest = [0xe44423, 0xa2c84b, 0xffc448, 0x5b8943, 0x802647, 0xeb8b27];
const cream = 0xfff1cf, wood = 0x965731, charcoal = 0x222935;
function ease(v: number) {
  const x = Math.max(0, Math.min(1, v));
  return x * x * (3 - 2 * x);
}

// ProCit and Stadt Geretsried both specify Tuesday 07:30–12:30.
// https://www.procitgeretsried.de/wochenmarkt-in-geretsried/
// https://www.geretsried.de/stadt-information-2023---2024.pdf#page=7
// The 15 minutes either side and the accelerated visitor scene are staged.
function timing(frame: Frame, tuesday: boolean) {
  if (frame.action?.id === "market" || frame.action?.id === "advent" || frame.action?.id === "festival") return frame.action.elapsed;
  if (!tuesday || frame.hour < 7.25 || frame.hour >= 12.75) return;
  if (frame.hour < 7.5) return (frame.hour - 7.25) * 40;
  if (frame.hour < 12.5) return 10 + (frame.hour - 7.5) * 6.4;
  return 42 + (frame.hour - 12.5) * 40;
}

export function createMarket(world: World): Miniature {
  const group = new Group();
  const paint = new MeshStandardMaterial({ flatShading: true });
  const panels = new InstancedMesh(new BoxGeometry(), paint, 720);
  const fruit = new InstancedMesh(new IcosahedronGeometry(0.5), paint, 280);
  const wheels = new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 12).rotateZ(Math.PI / 2), paint, 8);
  const fir = new InstancedMesh(new ConeGeometry(0.5, 1, 8), paint, 3);
  const bulbs = new InstancedMesh(new IcosahedronGeometry(0.5), new MeshBasicMaterial(), 164);
  const batches = [panels, fruit, wheels, fir, bulbs];
  group.add(...batches);
  for (const mesh of batches) mesh.frustumCulled = false;
  const base = new Matrix4(), pose = new Matrix4(), size = new Vector3(), color = new Color();
  function place(x: number, z: number, angle = 0) {
    const east = centre.x + x * Math.cos(turn) + z * Math.sin(turn);
    const north = centre.y + x * Math.sin(turn) - z * Math.cos(turn);
    base.makeRotationY(turn + angle).setPosition(east, world.heightAt(east, north) + 0.36, -north);
  }
  function part(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, mesh: InstancedMesh = panels, roll = 0) {
    pose.makeRotationZ(roll).scale(size.set(w, h, d)).setPosition(x, y, z).premultiply(base);
    mesh.setMatrixAt(mesh.count, pose);
    mesh.setColorAt(mesh.count++, color.setHex(tint));
  }
  function person(x: number, z: number, yaw: number, tint: number, stride: number, bag = false, lift = 0) {
    place(x, z, yaw);
    base.elements[13] += lift;
    for (const s of [-1, 1]) {
      part(s * stride * 0.14, 0.38, s * 0.12, 0.19, 0.76, 0.17, charcoal, panels, s * stride * 0.38);
      part(-s * stride * 0.1, 1.06, s * 0.25, 0.14, 0.58, 0.14, tint, panels, -s * stride * 0.25);
    }
    part(0, 1.06, 0, 0.36, 0.75, 0.44, tint);
    part(0.025, 1.58, 0, 0.34, 0.38, 0.34, 0xe7b08a, fruit);
    part(-0.02, 1.72, 0, 0.36, 0.15, 0.37, wood);
    if (bag) part(0, 0.6, 0.37, 0.43, 0.42, 0.24, 0xd9ab75);
  }

  function stall(index: number, open: number, time: number, festive: boolean, simple: boolean) {
    const side = index % 2 ? 1 : -1;
    const x = side * 4.65, z = (Math.floor(index / 2) - 1) * 5.4;
    const tint = festive ? (index % 2 ? 0x276049 : 0xb63228) : coat[index];
    place(x, z);
    const height = 0.28 + 2.12 * open;
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) part(s * 1.14, height / 2, t * 1.89, 0.074, height, 0.074, wood);
      for (let i = 0; i < 10; i++) {
        const stripe = i % 2 ? cream : tint;
        part(s * 0.77, height + 0.28, i * 0.44 - 1.98, 1.66, 0.09, 0.445, stripe, panels, -s * 0.35);
        part(s * 1.54, height - 0.1, i * 0.44 - 1.98, 0.06, 0.23, 0.445, stripe);
      }
    }
    if (open < 0.5) return;
    part(-side, 0.43, 0, 0.89, 0.86, 3.92, tint);
    part(-side, 0.88, 0, 1, 0.12, 4.05, wood);
    for (let i = 0; i < 4; i++) {
      const row = i - 1.5;
      part(-side, 1, row, 0.77, 0.21, 0.9, 0xd89757);
      if (simple) part(-side, 1.15, row, 0.66, 0.18, 0.79, harvest[(i + index) % 6]);
      else for (let n = 0; n < 9; n++) {
        part(-side + ((n % 3) - 1) * 0.21, 1.16, row + (Math.floor(n / 3) - 1) * 0.25,
          0.24, 0.25, 0.26, harvest[(i + index) % 6], fruit);
      }
    }
    if (festive) for (let i = 0; i < 10; i++) {
      part(-side * 1.57, height - 0.25, i * 0.44 - 1.98, 0.125, 0.16, 0.125, 0xffc669, bulbs);
    }
    person(x, z + Math.sin(index + time * 0.73) * 0.57, side === 1 ? Math.PI : 0, cream, 0);
  }

  function van(time: number) {
    place(8.42, -4 - 9 * (1 - ease(time / 4)) - 9 * ease((time - 48) / 4));
    part(0, 1.33, -0.75, 2.15, 2.04, 3.73, cream);
    part(0, 0.84, 1.77, 2.04, 1.04, 1.65, 0x31705e);
    part(0, 1.63, 1.65, 1.94, 0.72, 1.35, 0x273c49);
    part(0, 2.06, 1.65, 2.04, 0.14, 1.55, cream);
    part(0, 0.68, 2.6, 1.19, 0.24, 0.1, charcoal);
    for (const s of [-1, 1]) {
      part(s * 1.08, 1.31, -0.72, 0.02, 0.45, 3.7, 0x31705e);
      part(s * 0.81, 0.82, 2.61, 0.29, 0.26, 0.09, cream);
      for (const z of [-1.57, 1.61]) {
        part(s * 0.96, 0.39, z, 0.38, 0.78, 0.78, charcoal, wheels);
        part(s * 1.15, 0.39, z, 0.04, 0.42, 0.42, 0xb8c0bb, wheels);
      }
    }
  }

  function dogWalk(t: number) {
    const z = Math.sin(t * 0.105) * 8;
    const step = Math.sin(z * 5);
    const angle = Math.atan2(-Math.cos(t * 0.105), -Math.sin(t * 0.105) * 0.06);
    const x = 0.47 * Math.cos(t * 0.105);
    person(x, z, angle, 0xda8532, step);
    place(x, z, angle);
    part(0.52, 0.63, 0.27, 1.09, 0.035, 0.035, charcoal, panels, -0.35);
    part(1.25, 0.37, 0.26, 0.71, 0.34, 0.3, 0xa36938);
    part(1.54, 0.59, 0.26, 0.32, 0.34, 0.34, 0xc07d49);
    part(1.72, 0.56, 0.26, 0.13, 0.13, 0.19, charcoal);
    part(0.83, 0.56, 0.26, 0.43, 0.09, 0.1, 0xb46a32, panels, -0.75);
    for (const s of [-1, 1]) for (const foot of [-1, 1]) {
      part(1.26 + 0.24 * s, 0.15, 0.26 + foot * 0.092, 0.1, 0.31, 0.1, wood, panels, s * foot * step * 0.5);
    }
  }

  function christmasTree() {
    place(3.2, -8.97);
    part(0, 0.55, 0, 0.33, 1.1, 0.33, wood);
    for (let i = 0; i < 3; i++) part(0, 1.55 + i * 0.92, 0, 3.3 - i * 0.66, 2.5, 3.3 - i * 0.66, 0x155a3e, fir);
    for (let i = 0; i < 30; i++) {
      const r = (31 - i) / 23;
      part(Math.sin(i) * r, 0.7 + i * 0.12, Math.cos(i) * r, 0.15, 0.15, 0.15, i % 2 ? 0xffbe38 : 0xff6642, bulbs);
    }
    part(0, 4.63, 0, 0.4, 0.4, 0.4, 0xffdb73, bulbs);
  }

  function starArches(time: number) {
    for (const z of [-7.8, 7.8]) {
      place(0, z);
      for (const side of [-1, 1]) {
        part(2.85 * side, 1.42, 0, 0.15, 2.84, 0.15, 0x184932);
        part(1.425 * side, 3.28, 0, 3.05, 0.23, 0.23, 0x184932, panels, -side * 0.31);
      }
      for (let i = -12; i <= 12; i++) {
        const x = i * 0.236;
        const tint = Math.sin(i * 0.65 + time * 2) > 0.55 ? cream : 0xffae38;
        part(x, 3.73 - Math.abs(x) * 0.32, 0.13, 0.15, 0.16, 0.15, tint, bulbs);
      }
      for (let i = 0; i < 4; i++) {
        const length = i % 2 ? 0.91 : 1.38;
        part(0, 3.76, 0.24, length, 0.16, 0.12, 0xffdc58, bulbs, i * Math.PI / 4);
      }
      part(0, 3.76, 0.27, 0.41, 0.41, 0.27, cream, bulbs);
    }
  }

  // A visitor-triggered concert. Reuse the market batches and the cleared
  // aisle for four couples, with the band looking south down the square.
  function festival(t: number) {
    const blue = 0x2182cb, gold = 0xffb52c;
    const beat = t * Math.PI * 3;
    place(0, -5.6);
    part(0, 0.3, 0, 8, 0.6, 3.2, wood);
    part(0, 0.61, 0, 8.1, 0.1, 3.3, 0xd89553);
    for (let i = 0; i < 16; i++) {
      const x = (i - 7.5) * 0.5;
      part(x, 1.94, -1.5, 0.5, 2.64, 0.14, i % 2 ? blue : cream);
      part(x, 0.33, 1.61, 0.5, 0.53, 0.05, i % 2 ? cream : blue);
      part(x, 3.4, -1.5, 0.19, 0.19, 0.19, Math.sin(beat + i) > 0 ? gold : cream, bulbs);
    }
    for (const side of [-1, 1]) {
      part(side * 3.42, 1.35, 0.82, 0.76, 1.38, 0.68, charcoal);
      for (const y of [1.12, 1.69]) part(side * 3.42, y, 1.16, 0.48, 0.48, 0.09, 0x46505c, fruit);
    }
    for (const i of [-1, 0, 1]) {
      const sway = Math.sin(beat / 2 + i);
      person(i * 2 + sway * 0.09, -5.55, -Math.PI / 2, cream, 0.18 * sway, false, 0.66);
      part(0, 1.85, 0, 0.57, 0.07, 0.56, 0x234d41);
      part(0, 1.96, 0, 0.37, 0.18, 0.36, 0x234d41);
      for (const s of [-1, 1]) part(0.21, 1.06, s * 0.26, 0.46, 0.13, 0.14, cream, panels, 0.22);
      if (i === -1) {
        part(0.42, 0.92, 0, 0.52, 0.46, 0.8, 0xa92e26);
        part(0.42, 1.17, 0, 0.56, 0.05, 0.84, cream);
        for (const s of [-1, 1]) part(0.47, 1.3, s * 0.23, 0.58, 0.05, 0.05, wood, panels, 0.52 * s * Math.sin(beat));
      } else if (i === 0) {
        const bellows = 0.69 + 0.16 * sway;
        part(0.32, 1.16, 0, 0.34, 0.52, bellows, 0xa52426);
        for (let k = -3; k <= 3; k++) part(0.5, 1.16, bellows * k / 8, 0.04, 0.51, 0.03, charcoal);
        part(0.51, 1.16, bellows / 2, 0.04, 0.52, 0.12, cream);
      } else {
        part(0.55, 1.5, 0, 0.94, 0.09, 0.1, gold);
        part(0.5, 1.33, 0, 0.49, 0.09, 0.1, gold);
        part(0.94, 1.5, 0, 0.26, 0.44, 0.44, gold, wheels);
        part(1.08, 1.5, 0, 0.04, 0.34, 0.34, wood, wheels);
      }
    }

    for (const side of [-1, 1]) {
      place(side * 6.35, 0);
      for (const end of [-1, 1]) part(0, 2, end * 6, 0.08, 4, 0.08, wood);
      for (let i = 0; i <= 24; i++) {
        const z = i * 0.5 - 6, y = 3.2 + 0.8 * (z / 6) ** 2;
        part(0, y, z, 0.04, 0.04, 0.52, charcoal);
        part(0, y - 0.13, z, 0.18, 0.24, 0.18, i % 2 ? 0x81d8ff : 0xffc762, bulbs);
      }
      for (let j = 0; j < 3; j++) {
        place(4.82 * side, j * 3.65 - 2);
        part(0, 0.82, 0, 0.85, 0.09, 3, 0xd98b38);
        for (const s of [-1, 1]) {
          part(s * 0.78, 0.46, 0, 0.36, 0.08, 3, 0xd98b38);
          part(0, 0.42, s * 1.18, 0.67, 0.8, 0.1, 0x275747);
          for (const end of [-1, 1]) part(s * 0.78, 0.21, end * 1.18, 0.28, 0.44, 0.1, 0x275747);
          for (let k = -1; k <= 1; k++) {
            if ((k + j) * side * s === 2) continue;
            const z = k * 0.95;
            part(s * 0.78, 0.84, z, 0.38, 0.68, 0.44, coat[(j * 2 + k + 1) % coat.length]);
            part(s * 0.76, 1.35, z, 0.37, 0.39, 0.37, 0xe7b08a, fruit);
            part(s * 0.78, 1.48, z, 0.36, 0.16, 0.37, wood);
            part(s * 0.55, 0.56, z, 0.53, 0.16, 0.36, charcoal);
            const lift = 0.23 * Math.max(0, Math.sin(t * 1.3 + k + j * 2 + s)) ** 6;
            part(s * 0.51, 0.96 + lift / 2, z, 0.53, 0.13, 0.14, cream, panels, -s * lift * 2);
            part(s * 0.26, 1 + lift, z, 0.17, 0.25, 0.17, gold);
            part(s * 0.26, 1.14 + lift, z, 0.18, 0.05, 0.18, cream);
          }
        }
      }
    }
    for (let i = 0; i < 4; i++) {
      const ang = i + t * (i % 2 ? 1.6 : -1.6);
      const x = (i % 2 ? 1.7 : -1.7) + Math.cos(t + i) * 0.5;
      const z = i < 2 ? -0.5 : 3.4;
      for (const s of [-1, 1]) {
        person(x + Math.cos(ang) * s * 0.56, z - Math.sin(ang) * s * 0.56,
          ang + (s === 1 ? Math.PI : 0), s === 1 ? coat[i] : cream, Math.sin(beat) * s);
        for (const hand of [-1, 1]) part(0.29, 1.15, hand * 0.23, 0.58, 0.12, 0.13, cream);
        if (s === 1) part(0, 0.71, 0, 0.87, 0.78, 0.87, coat[i], fruit);
      }
    }
  }

  let previousDate: Date | undefined;
  let tuesday = false, december = false;
  return {
    group,
    update(frame) {
      group.visible = false;
      if (frame.view.distance > 950 || Math.hypot(frame.view.x - centre.x, frame.view.y - centre.y) > 700) return false;
      if (frame.date !== previousDate) {
        const day = weekday.format(frame.date);
        tuesday = day.includes("Tue");
        december = day.includes("Dec");
        previousDate = frame.date;
      }
      const time = timing(frame, tuesday);
      if (time === undefined || time > 52 || !world.cityAt(centre.x, centre.y)) return false;
      group.visible = true;
      for (const mesh of batches) mesh.count = 0;
      if (frame.action?.id === "festival") festival(time);
      else {
        const advent = frame.action?.id === "advent";
        const festive = advent || december;
        const t = advent || frame.action?.id === "market" ? time : frame.seconds;
        van(time);
        for (let i = 0; i < 6; i++) {
          const open = ease((time - 1 - i) / 3) * ease((51 - time - i) / 3);
          if (open > 0) stall(i, open, t, festive, frame.saver || frame.view.distance > 160);
        }
        if (time >= 8 && time <= 44) {
          dogWalk(t);
          const arrival = ease((time - 8) / 7) * ease((44 - time) / 7);
          for (let i = 0; i < 12; i++) {
            const side = i % 2 ? 1 : -1;
            const row = (Math.floor(i / 2) % 3 - 1) * 5.4;
            const approach = Math.cos(t * 0.61 + i * 1.8);
            const z = row + (i < 6 ? -1 : 1) + 0.64 * Math.sin(t * 0.58 + i);
            const entry = 1.52 * row + (i < 6 ? -2.05 : 2.05);
            const walking = (time > 26 ? 1 : -1) * Math.sign(entry) * (1 - arrival) * Math.PI / 2;
            person(side * (2.12 + 0.56 * approach), entry + (z - entry) * arrival, side > 0 ? walking : Math.PI - walking,
              coat[(i + 2) % 6], Math.sin(t * 4 + i) * (1 - arrival * 0.8), i % 3 === 1);
          }
        }
        if (festive) {
          christmasTree();
          starArches(t);
        }
      }
      for (const mesh of batches) if (mesh.count) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return true;
    },
  };
}
