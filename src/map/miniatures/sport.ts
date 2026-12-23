import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshStandardMaterial, SphereGeometry } from "three";
import type { World } from "../world";
import type { Frame, Miniature } from "./types";

type Site = { x: number; y: number; angle: number };
// Pitch marks from the Geretsried model. The tennis club's grouped hardcourt
// polygon has no individual marks. Align its practice court with the long edge.
const pitch = { x: 790.68, y: -274.44, angle: 2.11 };
const practice = { x: 758.32, y: -221.45, angle: 0.51 };
const club = { x: 783.3, y: 1113, angle: 1.22 };
const arena = { x: 1139, y: -296, angle: 2.23 };
const white = 0xfffcf4, blue = 0x1262e7, red = 0xe32728, yellow = 0xffd12c, black = 0x142137;
function position({ x, y, angle }: Site, u: number, v: number) {
  return { x: x + u * Math.cos(angle) - v * Math.sin(angle), y: y + u * Math.sin(angle) + v * Math.cos(angle) };
}

// Each attack ends with a save and the keeper kicking back towards midfield.
// Times in seconds, positions in pitch metres, then arc height and height at contact.
const passes = [
  [0, 0, 0, 0.35, 0.25], [2, 9, 10, 2.6, 0.25], [5, 20, -14, 0.14, 0.25],
  [8, 31, -7, 0.55, 0.25], [10, 40, 3, 0.85, 0.25], [11, 49.5, 2.4, 0.5, 1.39],
  [12.5, 46, 1, 0.15, 0.25], [14, 46, 1, 6, 0.25], [18, 0, 0, 0, 0.25],
];
export function footballAt(t: number) {
  const local = t % 18;
  const side = t % 36 < 18 ? 1 : -1;
  const i = passes.findIndex(([time]) => time > local);
  const [start, x, y, arc, z] = passes[i - 1];
  const [end, targetX, targetY, , targetZ] = passes[i];
  const amount = (local - start) / (end - start);
  const blend = (from: number, to: number) => from + amount * (to - from);
  return {
    x: side * blend(x, targetX), y: side * blend(y, targetY), z: blend(z, targetZ) + 4 * arc * amount * (1 - amount),
    side, local,
  };
}

const shots = [-2.7, 2.1, 2.8, -1.6, 1.2, -2.9];
const bounce = 0.77;
export function rallyAt(seconds: number) {
  const n = Math.floor(seconds / 1.6);
  const t = seconds / 1.6 - n;
  const side = n % 2 ? 1 : -1;
  const first = shots[n % shots.length], last = shots[(n + 1) % shots.length];
  const u = t < bounce ? t / bounce : (t - bounce) / (1 - bounce);
  return {
    x: 11 * side * (1 - 2 * t), y: first + t * (last - first),
    z: 0.13 + (t < bounce ? 1 - u + 6.7 * u * (1 - u) : u + 0.75 * u * (1 - u)),
    n, t, side,
  };
}

export function createSport(world: World): Miniature {
  const group = new Group();
  const material = new MeshStandardMaterial({ roughness: 0.85 });
  const boxes = new InstancedMesh(new BoxGeometry(), material, 680);
  const balls = new InstancedMesh(new SphereGeometry(1, 12, 8), material, 4);
  const base = new Matrix4(), local = new Matrix4(), color = new Color();
  group.add(boxes, balls);
  boxes.frustumCulled = balls.frustumCulled = false;
  group.visible = false;

  function place(site: Site, u: number, v: number, angle = 0, lift = 0) {
    const { x, y } = position(site, u, v);
    base.makeRotationY(site.angle + angle).setPosition(x, world.heightAt(x, y) + lift, -y);
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, tint: number) {
    local.makeScale(w, h, d).setPosition(x, y, z).premultiply(base);
    boxes.setMatrixAt(boxes.count, local);
    boxes.setColorAt(boxes.count++, color.setHex(tint));
  }
  function ball(radius: number, tint: number) {
    local.makeScale(radius, radius, radius).premultiply(base);
    balls.setMatrixAt(balls.count, local);
    balls.setColorAt(balls.count++, color.setHex(tint));
  }
  function person(shirt: number, stride: number, skin: number, trousers = white) {
    box(0, 1.17, 0, 0.36, 0.7, 0.53, shirt);
    box(0, 1.71, 0, 0.34, 0.38, 0.33, skin);
    box(-0.02, 1.91, 0, 0.38, 0.11, 0.36, black);
    for (const sign of [-1, 1]) {
      box(sign * stride, 0.46, sign * 0.14, 0.2, 0.79, 0.21, trousers);
      box(sign * stride + 0.05, 0.085, sign * 0.14, 0.32, 0.16, 0.22, black);
      box(-sign * stride, 1.22, sign * 0.33, 0.16, 0.55, 0.16, shirt);
    }
  }

  function football(seconds: number, frame: Frame) {
    const play = footballAt(seconds);
    if (frame.action?.id === "football") frame.focus = position(pitch, play.x * 0.84, play.y * 0.45);
    for (const side of [-1, 1]) {
      place(pitch, side * 50.65, 0);
      for (const post of [-1, 1]) box(0, 1.23, post * 3.66, 0.15, 2.48, 0.15, white);
      box(0, 2.44, 0, 0.15, 0.16, 7.45, white);
      for (let i = -7; i <= 7; i++) box(side * 1.5, 1.06, i * 0.5, 0.045, 2.12, 0.045, white);
      for (let i = 1; i <= 5; i++) box(side * 1.5, i * 0.42, 0, 0.045, 0.045, 7.1, white);
      const saving = side === play.side && play.local > 10;
      const save = saving ? Math.min(1, play.local - 10, (18 - play.local) / 4) : 0;
      const forward = saving ? Math.max(0, Math.min(1, (play.local - 11) / 1.5, (18 - play.local) / 4)) : 0;
      place(pitch, side * (49.5 - 4.1 * forward), side * (2.4 * save - 1.4 * forward), side > 0 ? Math.PI : 0);
      person(side > 0 ? yellow : 0x48bf77, save * 0.21, 0xe0a375, black);
      if (saving && play.local < 12.5) box(0.24, 1.45, 0, 0.22, 0.18, 1.42, white);

      for (let i = 0; i < 10; i++) {
        const channel = i < 4 ? i * 12 - 18 : (i - 4) % 3 * 16 - 16;
        const line = i < 4 ? 29 : i < 7 ? 8 : -9;
        let x = line * side + play.x * 0.38 + Math.sin(seconds * 0.74 + i) * 2;
        let y = channel + play.y * 0.24 + Math.cos(seconds + i) * 1.8;
        if (i === 6) {
          const center = Math.max(0, 1 - Math.min(play.local, 18 - play.local) / 4);
          x += (side * 0.55 - x) * center;
          y += (side * 0.4 - y) * center;
        }
        if (side === -play.side && i >= 7) {
          const t = play.local;
          const weight = Math.min(1, t / [2, 5, 9][i - 7], (18 - t) / 7);
          const target = [[9, 10], [20 + Math.min(11, Math.max(0, t - 5) * 11 / 3), -14 + Math.min(7, Math.max(0, t - 5) * 7 / 3)], [40, 3]][i - 7];
          x += (play.side * (target[0] - 0.55) - x) * weight;
          y += (play.side * target[1] - y) * weight;
        }
        place(pitch, x, y, Math.atan2(play.y - y, play.x - x));
        person(side < 0 ? red : blue, Math.sin(seconds * 8 + i) * 0.22, i % 3 ? 0xf2bc87 : 0x965c42);
      }
    }
    place(pitch, play.x, play.y, 0, play.z);
    ball(0.29, white);
  }

  function tennis(site: Site, seconds: number) {
    const shot = rallyAt(seconds);
    const scale = site === practice ? 24.54 / 27 : 1;
    place(site, 0, 0, 0, 0.08);
    if (site === club) {
      for (const side of [-1, 1]) {
        for (const line of [4.1, 5.5]) box(0, 0.08, side * line, 23.8, 0.04, 0.09, white);
        box(11.9 * side, 0.08, 0, 0.09, 0.04, 11, white);
        box(6.4 * side, 0.08, 0, 0.09, 0.04, 8.2, white);
      }
      box(0, 0.08, 0, 12.8, 0.04, 0.09, white);
    }
    for (let i = -15; i <= 15; i++) box(0, 0.54, i * 0.4, 0.04, 0.96, 0.038, black);
    for (let i = 1; i <= 4; i++) box(0, 0.21 * i, 0, 0.04, 0.04, 12, black);
    box(0, 1.04, 0, 0.075, 0.09, 12.16, white);
    for (const side of [-1, 1]) {
      const receive = side === shot.side ? 0 : 1;
      const index = (shot.n + shots.length - receive) % shots.length;
      const movement = (shot.t + receive) / 2;
      const y = shots[index] + (shots[(index + 2) % shots.length] - shots[index]) * (1 - Math.cos(movement * Math.PI)) / 2;
      place(site, side * 11.6 * scale, y - 0.4, side > 0 ? Math.PI : 0);
      person(side > 0 ? red : blue, Math.sin(seconds * 7) * 0.16, 0xf2bc87);
      const contact = Math.cos(movement * 2 * Math.PI);
      box(0.6, 1.19, side * contact * 0.45, 0.55, 0.09, 0.09, black);
      box(0.9, 1.19, side * contact * 0.45, 0.09, 0.56, 0.42, white);
    }
    place(site, shot.x * scale, shot.y, 0, shot.z + 0.12);
    ball(0.15, 0xe4ff0d);
  }

  // The ice is indoors. Fans walk from the car park towards the rink entrance.
  function fans(seconds: number) {
    for (let i = 0; i < 16; i++) {
      const t = (seconds * 1.08 + i * 1.54) % 23;
      place(arena, t - 13, i % 3 * 1.3 - 1.3, 0, 0.21);
      person(i % 3 ? 0x16478f : white, 0.16 * Math.sin(t * 5), i % 2 ? 0xf2bc87 : 0x965c42, black);
      box(0, 1.52, 0, 0.49, 0.18, 0.61, i % 3 ? white : blue);
      if (i % 5 === 0) {
        box(0, 2.1, 0.46, 0.055, 2.25, 0.055, white);
        box(-0.58, 2.8, 0.46 + 0.12 * Math.sin(t * 4), 1.15, 0.69, 0.07, blue);
      }
    }
  }

  return {
    group,
    update(frame) {
      const { action, hour, seconds, view, saver } = frame;
      const near = (site: Site) => view.distance < (saver ? 380 : 850) &&
        Math.hypot(view.x - site.x, view.y - site.y) < view.distance + 60 && world.cityAt(site.x, site.y);
      const daytime = hour >= 9 && hour < 19;
      boxes.count = balls.count = 0;
      if (near(pitch) && (daytime || action?.id === "football")) football(action?.id === "football" ? action.elapsed : seconds, frame);
      if (near(club) && (daytime || action?.id === "tennis")) tennis(club, action?.id === "tennis" ? action.elapsed : seconds);
      if (near(practice) && daytime) tennis(practice, seconds);
      if (near(arena) && ((hour >= 17 && hour < 20) || action?.id === "fans")) fans(action?.id === "fans" ? action.elapsed : seconds);
      group.visible = boxes.count > 0;
      if (!group.visible) return false;
      for (const mesh of [boxes, balls]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return true;
    },
  };
}
