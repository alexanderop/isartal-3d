import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial } from "three";
import type { World } from "../world";
import type { Miniature } from "./types";

// Centres of clear patches in the shipped farmland, meadow and forest polygons.
// The animals, machinery and glider are illustrative, not tracked vehicles.
const field = { x: 1096, y: -8930 };
const paddock = { x: -6973, y: -6945 };
const clearing = { x: 2345, y: -747 };
const white = 0xfff6df, black = 0x292a2b, red = 0xd93624, straw = 0xebb859;
const rowLength = 34;
const straight = 9;
const rowTime = 12;

/** Four passes with semicircular headland turns. The outside lane returns
 * the tractor to the first row without ever crossing the pasture fence. */
export function tractorAt(seconds: number) {
  const t = seconds % 60;
  const row = Math.min(3, Math.floor(t / rowTime));
  const along = t - row * rowTime;
  const sign = row % 2 ? -1 : 1;
  const y = row * 6 - 7;
  if (along <= straight) return { x: sign * (rowLength * along / straight - 17), y, heading: sign > 0 ? 0 : Math.PI };
  if (row < 3) {
    const turn = Math.PI * (along - straight) / (rowTime - straight);
    return { x: sign * (17 + 3 * Math.sin(turn)), y: y + 3 * (1 - Math.cos(turn)), heading: sign > 0 ? turn : Math.PI - turn };
  }
  // Two quarter circles separated by the 6 m lane along the western edge.
  const turn = Math.PI / 2 * Math.min(1, (along - 9) / 6);
  if (along < 15) return { x: -17 - 6 * Math.sin(turn), y: 5 + 6 * Math.cos(turn), heading: Math.PI + turn };
  if (along < 18) return { x: -23, y: 5 - (along - 15) * 2, heading: -Math.PI / 2 };
  const last = Math.PI / 2 * (along - 18) / 6;
  return { x: -17 - 6 * Math.cos(last), y: -1 - 6 * Math.sin(last), heading: last - Math.PI / 2 };
}

export function createFarm(world: World): Miniature {
  const group = new Group();
  const material = new MeshStandardMaterial({ roughness: 0.9 });
  const boxes = new InstancedMesh(new BoxGeometry(), material, 520);
  const rounds = new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 16).rotateX(Math.PI / 2), material, 60);
  group.add(boxes, rounds);
  group.visible = false;
  boxes.frustumCulled = rounds.frustumCulled = false;
  const frame = new Matrix4(), local = new Matrix4(), color = new Color();
  function place(x: number, y: number, heading = 0, altitude = 0) {
    frame.makeRotationY(heading).setPosition(x, world.heightAt(x, y) + altitude, -y);
  }
  function part(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, mesh: InstancedMesh = boxes) {
    local.makeScale(w, h, d).setPosition(x, y, z).premultiply(frame);
    mesh.setMatrixAt(mesh.count, local);
    mesh.setColorAt(mesh.count++, color.setHex(tint));
  }

  function tractor(t: number) {
    const { x, y, heading } = tractorAt(t);
    place(field.x + x, field.y + y, heading, 0.04);
    part(0, 0.96, 0, 4.1, 0.55, 1.64, black);
    part(1.12, 1.47, 0, 2.34, 0.71, 1.52, red);
    part(2.31, 1.46, 0, 0.06, 0.54, 1.18, black);
    part(-0.88, 2.05, 0, 1.82, 1.59, 1.7, 0x427083);
    part(-0.88, 2.93, 0, 2.04, 0.19, 1.93, red);
    part(0.42, 2.27, 0.6, 0.14, 1.38, 0.15, black);
    part(-1.5, 3.17, -0.75, 0.26, 0.3, 0.26, 0xff8e00);
    for (const side of [-1, 1]) {
      for (const post of [-1.72, -0.04]) part(post, 2.25, side * 0.85, 0.12, 1.32, 0.12, black);
      part(-1.19, 1.81, side * 1.08, 1.77, 0.14, 0.65, red);
      part(2.35, 1.62, side * 0.58, 0.07, 0.18, 0.27, white);
      for (const axle of [-1.22, 1.36]) {
        const r = axle < 0 ? 0.86 : 0.54;
        part(axle, r, side * 1.08, 2 * r, 2 * r, 0.58, black, rounds);
        part(axle, r, side * 1.39, r, r, 0.08, 0xd9d3bb, rounds);
      }
    }
    part(-2.39, 0.55, 0, 1.23, 0.23, 0.6, black);
    part(-3.06, 0.47, 0, 1.09, 0.44, 5.85, 0xe7be29);
    part(-3.11, 0.75, 0, 0.24, 0.15, 5.7, red);
  }

  function harvest(t: number) {
    // Short strips follow the slope. The implement trails the tractor by 3 m.
    for (let row = 0; row < 4; row++) {
      const harvested = (t - row * rowTime) * rowLength / straight - 3;
      for (let n = 0; n < 17; n++) {
        const cut = harvested >= n * 2 + 1;
        const x = (row % 2 ? -1 : 1) * (n * 2 - 16);
        const y = field.y - 7 + row * 6;
        place(field.x + x, y);
        part(0, -0.09, 0, 2.014, cut ? 0.52 : 0.83, 5.94, cut ? 0xc3ac59 : 0x93aa48);
        if (cut) part(0, 0.23, 0, 2.02, 0.18, 0.56, straw);
      }
    }
    for (let i = 0; i < 7; i++) {
      place(field.x + 23 + Math.sin(i * 3.4) * 2, field.y + i * 4 - 9, i * 1.7);
      part(0, 0.91, 0, 1.87, 1.87, 1.9, straw, rounds);
      for (const side of [-1, 1]) part(0, 0.91, side * 0.97, 1.3, 1.3, 0.05, 0xcf963e, rounds);
    }
    for (let i = 0; i <= 16; i++) {
      place(field.x - 24 + i * 3, field.y - 13);
      part(0, 0.66, 0, 0.15, 1.4, 0.15, 0x654332);
      if (i < 16) for (const h of [0.55, 1.05]) part(1.5, h, 0, 3.02, 0.14, 0.09, 0xb69064);
    }
    tractor(t);
  }

  function graze(kind: "cow" | "horse" | "deer", x: number, y: number, t: number, i: number) {
    const cow = kind === "cow", deer = kind === "deer";
    const coat = cow ? white : [0x9d5428, 0x633116, 0xb9773c][i % 3];
    const phase = i * 4.29 + t * 0.22;
    const reach = deer ? 0.62 : cow ? 0.88 : 1.16;
    const head = reach + 0.3 + 0.4 * Math.sin(phase);
    const stride = 0.16 * Math.sin(t * 3 + i) * Math.cos(phase);
    place(x + Math.sin(phase), y + Math.cos(phase), i * 4.29 + Math.sin(phase) * 0.4);
    part(0, reach + 0.19, 0, 1.95 * reach, 0.79 * reach, 0.77 * reach, coat);
    part(reach, head, 0, 0.63 * reach, 0.65 * reach, 0.52 * reach, coat);
    part(1.37 * reach, head, 0, 0.58 * reach, 0.42 * reach, 0.42 * reach, coat);
    part(-reach, reach, 0, 0.12, cow || deer ? 0.46 : 1.04, 0.14, deer ? white : black);
    for (const sign of [-1, 1]) {
      part(reach, head + reach * 0.36, sign * reach * 0.24, 0.1, 0.2, 0.12, coat);
      for (const leg of [-1, 1]) part(leg * reach * 0.65 + sign * leg * stride, reach * 0.47, sign * reach * 0.25, 0.15, reach * 0.95, 0.14, coat);
    }
    if (cow) {
      part(-0.47, reach + 0.22, 0, 0.56, 0.7, 0.72, black);
      part(0.49, reach + 0.32, 0.11, 0.45, 0.49, 0.48, black);
    }
    if (kind === "horse") part(0.78, head + 0.15, 0, 0.26, 0.64, 0.14, black);
  }

  function glider(t: number) {
    const a = t * Math.PI / 12;
    place(field.x + Math.cos(a) * 49, field.y + 31 + Math.sin(a) * 49, a + Math.PI / 2, 26);
    part(0, 0, 0, 7.3, 0.42, 0.43, white);
    part(2.1, 0.19, 0, 1.93, 0.48, 0.65, 0x225779);
    part(1, 0, 0, 0.8, 0.13, 14.8, white);
    part(-3.41, 0.54, 0, 0.59, 1.07, 0.14, white);
    part(-3.41, 1.05, 0, 0.55, 0.11, 3.15, white);
    for (const side of [-1, 1]) part(1, 0, side * 7.24, 0.82, 0.15, 0.55, red);
  }

  return {
    group,
    update({ action, view, seconds, hour, saver, date }) {
      const active = action?.id === "farm";
      const summer = date.getMonth() >= 4 && date.getMonth() <= 8;
      const near = ({ x, y }: typeof field) => view.distance < (saver ? 420 : 900) &&
        Math.hypot(view.x - x, view.y - y) < view.distance + 95 && world.cityAt(x, y);
      boxes.count = rounds.count = 0;
      if ((active || (summer && hour >= 7 && hour < 19)) && near(field)) {
        const t = active ? Math.min(48, action.elapsed) : seconds;
        harvest(t % 60);
        for (let i = 0; i < 9; i++) graze("cow", field.x - 16 + i * 4, field.y - 17 - i % 3 * 3, t, i);
        glider(t);
      }
      if ((action?.id === "horses" || (hour >= 7 && hour < 19)) && near(paddock)) {
        for (let i = 0; i < 5; i++) graze("horse", paddock.x - 10 + i * 5, paddock.y + Math.sin(i * 3.89) * 6, action?.id === "horses" ? action.elapsed : seconds, i);
      }
      if (near(clearing)) {
        for (let i = 0; i < 4; i++) graze("deer", clearing.x - 5 + i * 3, clearing.y + Math.sin(i * 2.1) * 3, action?.id === "deer" ? action.elapsed : seconds, i);
      }
      group.visible = boxes.count > 0;
      if (!group.visible) return false;
      for (const mesh of [boxes, rounds]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return true;
    },
  };
}
