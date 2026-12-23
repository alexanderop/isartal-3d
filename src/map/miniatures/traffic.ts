import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, InstancedMesh,
  Matrix4, MeshBasicMaterial, MeshStandardMaterial, TorusGeometry, Vector3,
} from "three";
import type { City } from "../city";
import type { World } from "../world";
import type { Miniature } from "./types";

type Point = { x: number; y: number };
type Node = Point & { links: Link[]; signal?: number };
interface Link {
  to: Node;
  reverse?: Link;
  onward?: Link;
  used?: boolean;
  kind: number;
  width: number;
}
type Sample = Point & { at: number; width: number; kind: number };
interface Road {
  points: Sample[];
  length: number;
  centre: Sample;
  seed: number;
  light?: { at: number; phase: number };
}

const period = 32;
const mod = (x: number, n: number) => ((x % n) + n) % n;
const random = (seed: number) => mod(Math.sin(seed * 129.19) * 3171.3, 1);
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Join straight continuations of OSM ways, allowing a car to cross a junction
 * even if the road changes name or type. Do not reverse single lanes or use
 * pedestrian ways. Four-way junctions are simulated signals, not an inventory. */
function roads(city: City) {
  const packed = city.section("roads"), xy = city.section("roadPoints");
  const count = packed.length / 3, total = xy.length / 2;
  const nodes = new Map<number, Node>();
  function node(i: number) {
    const x = xy[i], y = xy[total + i];
    const id = x * 65536 + y;
    let found = nodes.get(id);
    if (!found) {
      found = { x: x * city.unit + city.offset[0], y: y * city.unit + city.offset[1], links: [] };
      nodes.set(id, found);
    }
    return found;
  }
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const end = cursor + packed[2 * count + i];
    const kind = packed[i] & 7, width = packed[count + i] / 10;
    if (kind <= 2 && !(packed[i] & 24) && width >= 4.5) {
      for (let j = cursor + 1; j < end; j++) {
        const a = node(j - 1), b = node(j);
        if (a === b) continue;
        const ab: Link = { to: b, kind, width };
        const ba: Link = { to: a, kind, width, reverse: ab };
        ab.reverse = ba;
        a.links.push(ab);
        b.links.push(ba);
      }
    }
    cursor = end;
  }

  const starts: Link[] = [];
  for (const here of nodes.values()) {
    const spare = here.links.slice();
    while (spare.length > 1) {
      let best = -0.5, first = -1, second = -1;
      for (const [i, a] of spare.entries()) for (let j = i + 1; j < spare.length; j++) {
        const b = spare[j];
        const cosine = ((a.to.x - here.x) * (b.to.x - here.x) + (a.to.y - here.y) * (b.to.y - here.y)) /
          (gap(here, a.to) * gap(here, b.to));
        if (cosine < best) {
          best = cosine;
          first = i;
          second = j;
        }
      }
      if (first < 0) break;
      const b = spare.splice(second, 1)[0], a = spare.splice(first, 1)[0];
      a.reverse!.onward = b;
      b.reverse!.onward = a;
    }
    starts.push(...spare);
    if (!spare.length && here.links.length === 4 && here.links.some(link => link.kind < 2)) {
      here.signal = Math.floor(random(here.x + here.y) * period);
    }
  }

  const result: Road[] = [];
  for (const start of starts) {
    if (start.used) continue;
    const points: Sample[] = [];
    const lights: { at: number; phase: number }[] = [];
    let at = 0;
    for (let link: Link | undefined = start; link && !link.used; link = link.onward) {
      const here = link.reverse!.to;
      link.used = link.reverse!.used = true;
      points.push({ x: here.x, y: here.y, at, width: link.width, kind: link.kind });
      if (here.signal !== undefined) {
        const first = here.links[0];
        const phase = here.signal + (link === first || first.reverse!.onward === link ? 0 : period / 2);
        lights.push({ at, phase });
      }
      at += gap(here, link.to);
      if (!link.onward) points.push({ x: link.to.x, y: link.to.y, at, width: link.width, kind: link.kind });
    }
    if (at < 75) continue;
    const controls = lights.filter(light => light.at > 28 && at - light.at > 28);
    // Each corridor uses its junction as the clock origin. Split halfway to
    // adjacent lights so a red signal never receives another light's stream.
    for (let i = 0; i < Math.max(1, controls.length); i++) {
      const light = controls[i];
      const left = i ? (light.at + controls[i - 1].at) / 2 : 0;
      const right = i + 1 < controls.length ? (light.at + controls[i + 1].at) / 2 : at;
      const length = right - left;
      const path = [sample(points, left), ...points.filter(p => p.at > left && p.at < right), sample(points, right)]
        .map(p => ({ ...p, at: p.at - left }));
      const centre = sample(path, light ? light.at - left : length / 2);
      result.push({ points: path, length, centre, seed: centre.x * 17 + centre.y,
        light: light && { at: light.at - left, phase: light.phase } });
    }
  }
  return result;
}

function sample(points: Sample[], at: number) {
  let lo = 0, hi = points.length - 1;
  while (hi > lo + 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].at <= at) lo = mid;
    else hi = mid;
  }
  const a = points[lo], b = points[hi];
  const t = (at - a.at) / (b.at - a.at);
  return { at, kind: a.kind, width: a.width + t * (b.width - a.width), x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

function heading(road: Pick<Road, "points" | "length">, at: number, direction: number) {
  const a = sample(road.points, Math.max(0, at - 2)), b = sample(road.points, Math.min(road.length, at + 2));
  return Math.atan2((b.y - a.y) * direction, (b.x - a.x) * direction);
}

// Read the approach as well as the road ahead so the signal stays on through
// the apex. Positive map rotation turns left, towards local negative Z.
export function indicatorSide(road: Pick<Road, "points" | "length">, at: number, direction: number) {
  const bearing = (offset: number) => heading(road, Math.max(0, Math.min(road.length, at + direction * offset)), direction);
  const delta = bearing(20) - bearing(-4);
  return Math.cos(delta) > Math.cos(Math.PI / 6) ? 0 : -Math.sign(Math.sin(delta));
}

// The opposing streams start sixteen seconds apart. Each pair waits in
// single file, pulls away in order and clears the junction before amber.
function progress(seconds: number, slot: number, speed: number) {
  const line = -10 - 10 * slot;
  const elapsed = seconds < 0 ? seconds + 7 - slot * 1.8 : seconds - slot * 1.8;
  const time = Math.max(0, seconds < 0 ? -elapsed : elapsed);
  const ramp = Math.min(4, time);
  return line + Math.sign(seconds) * speed * (ramp * ramp / 8 + time - ramp);
}

type Kind = "car" | "van" | "truck" | "bike" | "post";
/** Single vertex-coloured geometry per vehicle type, with +X forward. */
function model(kind: Kind) {
  const position: number[] = [], normal: number[] = [], colors: number[] = [];
  function part(shape: BufferGeometry, x: number, y: number, z: number, paint: string) {
    const flat = shape.translate(x, y, z).toNonIndexed();
    const color = new Color(paint);
    position.push(...flat.attributes.position.array);
    normal.push(...flat.attributes.normal.array);
    for (let i = 0; i < flat.attributes.position.count; i++) colors.push(color.r, color.g, color.b);
    flat.dispose();
    shape.dispose();
  }
  const box = (x: number, y: number, z: number, l: number, h: number, w: number, color: string) =>
    part(new BoxGeometry(l, h, w), x, y, z, color);
  const dark = "#19222a", glass = "#55758a", white = "#ffffff";
  if (kind === "post") {
    box(0, 1.4, 0, 0.12, 2.8, 0.12, "#424848");
    box(0, 3.2, 0, 0.33, 1.46, 0.55, dark);
  } else if (kind === "bike") {
    for (const x of [-0.56, 0.56]) part(new TorusGeometry(0.33, 0.045, 4, 12), x, 0.35, 0, dark);
    box(0, 0.54, 0, 1.14, 0.1, 0.09, white);
    box(0.53, 0.72, 0, 0.08, 0.75, 0.08, dark);
    box(0.53, 1.07, 0, 0.08, 0.08, 0.52, dark);
    box(-0.15, 0.68, 0, 0.2, 0.7, 0.35, dark);
    part(new BoxGeometry(0.36, 0.6, 0.43).rotateZ(-0.36), -0.04, 1.17, 0, white);
    box(0.12, 1.59, 0, 0.29, 0.31, 0.28, "#fcdcb1");
    box(0.12, 1.74, 0, 0.34, 0.14, 0.3, white);
    box(0.32, 1.16, 0, 0.5, 0.1, 0.44, dark);
  } else {
    const truck = kind === "truck", van = kind === "van";
    const half = truck ? 3.85 : van ? 2.65 : 2.17;
    const width = truck ? 2.37 : 1.86;
    const height = truck ? 1.38 : van ? 1.04 : 0.82;
    box(0, height / 2 + 0.23, 0, half * 2, height - 0.2, width, white);
    if (truck || van) {
      box(-1, truck ? 2.04 : 1.42, 0, half * 2 - 2.12, truck ? 2.6 : 1.9, width + 0.07, "#eeeeee");
      box(half - 0.95, height + 0.46, 0, 1.83, 0.87, width - 0.12, glass);
      box(half - 1, height + 0.99, 0, 1.95, 0.23, width, white);
    } else {
      const cabin = new BoxGeometry(2.94, 0.62, 1.76);
      const points = cabin.attributes.position;
      for (let n = 0; n < points.count; n++) if (points.getY(n) > 0) points.setX(n, points.getX(n) * 0.64 - 0.12);
      part(cabin, -0.1, 1.2, 0, glass);
      box(-0.22, 1.55, 0, 1.96, 0.1, 1.7, white);
      box(-0.2, 1.19, 0, 0.11, 0.63, 1.77, white);
    }
    box(half, 0.57, 0, 0.07, 0.26, width * 0.55, dark);
    for (const side of [-1, 1]) for (const axle of [-1, 1]) {
      const radius = truck ? 0.48 : 0.34;
      const x = axle * (half - 0.86);
      part(new CylinderGeometry(radius, radius, 0.24, 10).rotateX(Math.PI / 2), x, radius, side * (width / 2 - 0.07), dark);
      part(new CylinderGeometry(radius * 0.61, radius * 0.61, 0.25, 10).rotateX(Math.PI / 2), x, radius, side * (width / 2 - 0.07), "#acb4b8");
    }
  }
  const geometry = new BufferGeometry();
  for (const [key, values] of [["position", position], ["normal", normal], ["color", colors]] as const) {
    geometry.setAttribute(key, new BufferAttribute(new Float32Array(values), 3));
  }
  return geometry;
}

const paints = ["#eef3f6", "#a9b5b6", "#326fa2", "#b54339", "#bab7ae", "#6f7a8a", "#dca64b", "#577d72"];
export function createTraffic(world: World): Miniature {
  const group = new Group();
  const routes = new Map<City, Road[]>();
  const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true });
  function batch(kind: Kind, max: number) {
    const mesh = new InstancedMesh(model(kind), material, max);
    mesh.name = kind;
    mesh.receiveShadow = true;
    return mesh;
  }
  const fleet = { car: batch("car", 90), van: batch("van", 32), truck: batch("truck", 24), bike: batch("bike", 36), post: batch("post", 32) };
  const lights = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial({ toneMapped: false }), 128 * 8 + 32 * 4);
  lights.name = "lights";
  const meshes = [...Object.values(fleet), lights];
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
  }
  const pose = new Matrix4(), tilt = new Matrix4(), local = new Matrix4(), size = new Vector3(), color = new Color();
  function lamp(x: number, y: number, z: number, paint: string, w: number, h: number, depth = 0.08) {
    if (lights.count >= lights.instanceMatrix.count) return;
    local.makeTranslation(x, y, z).scale(size.set(depth, h, w)).premultiply(pose);
    lights.setMatrixAt(lights.count, local);
    lights.setColorAt(lights.count++, color.set(paint));
  }
  return {
    group,
    add(city) { routes.set(city, roads(city)); },
    remove(city) { routes.delete(city); },
    update({ view, seconds, night, saver, buses, emergency }) {
      group.visible = view.distance < (saver ? 950 : 1850);
      if (!group.visible) return false;
      for (const mesh of meshes) mesh.count = 0;
      const radius = Math.max(130, Math.min(view.distance * 1.65, saver ? 440 : 950));
      let vehicles = 0;
      const max = saver ? 48 : 128;
      function draw(road: Road, at: number, direction: number, seed: number, braking: boolean, bicycle = false) {
        if (at < 0 || at > road.length || vehicles >= max) return;
        const p = sample(road.points, at);
        if (gap(view, p) > radius) return;
        const a = heading(road, at, direction), dx = Math.cos(a), dy = Math.sin(a);
        const choice = random(seed);
        const kind = bicycle ? "bike" : choice < 0.14 && road.centre.width >= 6 ? "truck" : choice < 0.3 ? "van" : "car";
        const mesh = fleet[kind];
        if (mesh.count === mesh.instanceMatrix.count) return;
        const yieldToEngine = emergency ? Math.max(0, Math.min(1, (52 - gap(p, emergency)) / 32)) : 0;
        const lane = bicycle ? p.width / 2 - 0.24 : Math.min(p.width / 4, 1.78) + yieldToEngine * 1.5;
        const x = p.x + dy * lane, y = p.y - dx * lane;
        // A scheduled vehicle reserves the lane through its stop.
        if (buses.some(bus => !bus.trip.rail && Math.abs(bus.x - x) < 11 && Math.abs(bus.y - y) < 11 &&
            Math.abs((bus.x - x) * dy - (bus.y - y) * dx) < 2.45)) return;
        const front = world.heightAt(x + dx, y + dy), rear = world.heightAt(x - dx, y - dy);
        const lift = 0.5 - p.kind * 0.05;
        const fade = Math.min(1, at / 9, (road.length - at) / 9);
        pose.makeRotationY(a).multiply(tilt.makeRotationZ(Math.atan2(front - rear, 2)));
        pose.scale(size.setScalar(fade)).setPosition(x, (front + rear) / 2 + lift, -y);
        mesh.setMatrixAt(mesh.count, pose);
        mesh.setColorAt(mesh.count++, color.set(paints[Math.floor(random(seed + 11) * paints.length)]));
        vehicles++;
        if (bicycle) {
          if (night > 0.35) lamp(0.56, 1.06, 0, "#ffe8ac", 0.15, 0.15);
          return;
        }
        const half = kind === "truck" ? 3.85 : kind === "van" ? 2.65 : 2.17;
        const flashing = seconds % 0.85 < 0.4;
        const turn = flashing && !yieldToEngine ? indicatorSide(road, at, direction) : 0;
        for (const side of [-1, 1]) {
          lamp(half, 0.68, side * 0.69, night > 0.35 ? "#fff6ca" : "#b9c9d3", 0.31, 0.16);
          lamp(-half, 0.68, side * 0.69, braking || yieldToEngine ? "#ff3319" : night > 0.35 ? "#da2314" : "#811911", 0.31, 0.16);
          if (flashing && (yieldToEngine || turn === side)) {
            for (const end of [-half, half]) lamp(end, 0.68, side * 0.91, "#ffaf0c", 0.14, 0.17, 0.12);
          }
        }
      }

      // Emit traffic at regular intervals on the shared clock, including when
      // arriving directly by link or scrubbing backwards through a red light.
      for (const paths of routes.values()) for (const road of paths) {
        if (gap(view, road.centre) > radius + road.length) continue;
        const { light, length, seed } = road;
        for (const direction of [1, -1]) {
          const phase = mod(seconds + (light?.phase ?? random(seed) * period), period);
          const origin = light?.at ?? length / 2;
          const speed = [13.5, 10.6, 7.6][road.points[0].kind];
          if (light && gap(view, road.centre) < radius && fleet.post.count < fleet.post.instanceMatrix.count) {
            const at = origin - 6 * direction;
            const p = sample(road.points, at);
            const a = heading(road, at, direction);
            const x = p.x + Math.sin(a) * (p.width / 2 + 0.4), y = p.y - Math.cos(a) * (p.width / 2 + 0.4);
            pose.makeRotationY(a).setPosition(x, world.heightAt(x, y), -y);
            fleet.post.setMatrixAt(fleet.post.count++, pose);
            // The horizontal stop bar leaves a six metre clearance to the crossing.
            const lift = 0.5 - p.kind * 0.05;
            const lane = p.width / 4;
            const surface = world.heightAt(p.x + Math.sin(a) * lane, p.y - Math.cos(a) * lane);
            lamp(-0.1, surface - world.heightAt(x, y) + lift + 0.025, -lane - 0.4,
              night > 0.5 ? "#72738b" : "#e4e6ed", lane * 1.8, 0.045, 0.37);
            lamp(-0.19, 3.63, 0, phase >= 14 ? "#ff2710" : "#451716", 0.42, 0.37, 0.2);
            lamp(-0.19, 3.2, 0, (phase >= 12 && phase < 14) || phase >= 31 ? "#ffb000" : "#473717", 0.42, 0.37, 0.2);
            lamp(-0.19, 2.77, 0, phase < 12 ? "#00ef84" : "#143d34", 0.42, 0.37, 0.2);
          }
          if (vehicles >= max) continue;
          if (light) {
            for (let slot = 0; slot < (night > 0.75 ? 1 : 2); slot++) {
              const first = Math.ceil((-length / speed - phase - 10) / period);
              for (let k = first; k * period + phase < length / speed + 10; k++) {
                const t = k * period + phase;
                const at = origin + direction * progress(t, slot, speed);
                draw(road, at, direction, seed + direction * 7 + slot + k * 31 - Math.floor((seconds + light.phase) / period) * 31, t >= -11 && t < slot * 1.8);
              }
            }
          } else {
            const stride = speed * (road.points[0].kind < 2 ? 11 : 27);
            const distance = seconds * speed + random(seed + direction) * stride;
            for (let i = Math.floor(distance / stride); i >= (distance - length) / stride; i--) {
              const at = distance - stride * i;
              if (night < 0.8 || i % 3 === 0) draw(road, direction > 0 ? at : length - at, direction, seed + i * direction, false);
            }
            if (road.points[0].kind > 0 && night < 0.8 && view.distance < 700) {
              const at = mod(seconds * 4.3 + random(seed + direction * 5) * 275, 275);
              for (let x = at; x < length; x += 275) draw(road, direction > 0 ? x : length - x, direction, seed * direction, false, true);
            }
          }
        }
      }
      for (const mesh of meshes) if (mesh.count) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return vehicles > 0 || fleet.post.count > 0;
    },
  };
}
