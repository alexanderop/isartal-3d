import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from "three";
import { carriage, type Bus, type Plan } from "../buses";
import type { World } from "../world";
import type { Frame, Miniature } from "./types";

type Point = { x: number; y: number };
type Pose = Point & { angle: number };

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mix = (a: Point, b: Point, f: number) => ({ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) });
function offset(at: Pose, forward: number, right: number) {
  const c = Math.cos(at.angle), s = Math.sin(at.angle);
  return { x: at.x + c * forward + s * right, y: at.y + s * forward - c * right };
}

// OSM footways around the station building, in the shared map coordinates.
// The bus feed has one stop for the whole interchange. Stage the transfer
// at the northern bay rather than in the middle of Sauerlacher Straße.
function path(points: [number, number][]) {
  const legs = points.slice(1).map(([x, y], i) => {
    const [a, b] = points[i];
    return { start: { x: a, y: b }, end: { x, y }, size: Math.hypot(x - a, y - b), angle: Math.atan2(y - b, x - a) };
  });
  const length = legs.reduce((sum, part) => sum + part.size, 0);
  function position(progress: number): Pose {
    let along = clamp(progress) * length;
    for (const leg of legs) {
      if (along <= leg.size) return { ...mix(leg.start, leg.end, along / leg.size), angle: leg.angle };
      along -= leg.size;
    }
    const last = legs[legs.length - 1];
    return { ...last.end, angle: last.angle };
  }
  return (progress: number): Pose => {
    const radius = Math.min(3 / length, clamp(progress), 1 - clamp(progress));
    const centre = position(progress);
    if (!radius) return centre;
    const before = position(progress - radius);
    const after = position(progress + radius);
    return {
      ...mix(centre, mix(before, after, 0.5), 0.5),
      angle: Math.atan2(after.y - before.y, after.x - before.x),
    };
  };
}
const walk = path([[-2921, 4631], [-2923, 4624], [-2939, 4623], [-2942, 4602], [-2946, 4571], [-2933, 4570], [-2935, 4559]]);
const exit = path([[-2940, 4553], [-2939.4, 4558], [-2940.5, 4562], [-2944, 4566], [-2948, 4570], [-2948, 4576], [-2944, 4618]]);

/** Pick a genuine pair on the current service day, including after timetable refreshes. */
function connection(plan: Plan) {
  const lines = plan.lines("wolfratshausen");
  const trains = lines.find(line => line.name === "S7")?.trips ?? [];
  const coaches = lines.find(line => line.name === "X970")?.trips ?? [];
  const arrivals = trains.map(({ trip }) => trip).filter(trip => trip.calls.at(-1)?.name === "Wolfratshausen");
  arrivals.sort((a, b) => Math.abs(a.start - 670) - Math.abs(b.start - 670));
  for (const train of arrivals) {
    const arrival = train.start + train.calls[train.calls.length - 1].minutes;
    for (const { trip: coach } of coaches) {
      if (!coach.to.includes("Bad Tölz")) continue;
      const call = coach.calls.find(stop => stop.name === "Wolfratshausen");
      if (!call) continue;
      const wait = coach.start + call.minutes - arrival;
      if (wait >= 3 && wait <= 60) return { train, coach, call };
    }
  }
}

const coats = [0xe06b35, 0x348ab7, 0xf6be42, 0x28a38a, 0xb44c74, 0x9a8dd8];
const skin = [0xe2ad83, 0x975e43, 0xefbd92, 0xcd8e66];

export function createPassengers(world: World): Miniature {
  const group = new Group();
  const figures = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 48 * 9);
  figures.count = 0;
  figures.frustumCulled = false;
  figures.receiveShadow = true;
  group.add(figures);
  const local = new Matrix4(), root = new Matrix4(), scale = new Vector3(), color = new Color();
  function person(spot: Pose, seed: number, stride: number, size: number) {
    if (figures.count + 9 > figures.instanceMatrix.count) return;
    root.makeRotationY(spot.angle).scale(scale.setScalar(size)).setPosition(spot.x, world.heightAt(spot.x, spot.y) + 0.47, -spot.y);
    function part(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, angle = 0) {
      local.makeRotationZ(angle).scale(scale.set(w, h, d)).setPosition(x, y, z).premultiply(root);
      figures.setMatrixAt(figures.count, local);
      figures.setColorAt(figures.count++, color.setHex(tint));
    }
    const coat = coats[seed % coats.length];
    const swing = 0.45 * stride;
    for (const side of [-1, 1]) {
      part(swing * side * 0.38, 0.41, side * 0.105, 0.17, 0.82, 0.17, 0x283244, swing * side);
      part(-swing * side * 0.28, 1.09, side * 0.263, 0.12, 0.6, 0.12, coat, -swing * side);
    }
    part(0, 1.1, 0, 0.31, 0.67, 0.42, coat);
    part(0, 1.58, 0, 0.25, 0.31, 0.26, skin[seed % skin.length]);
    part(-0.02, 1.73, 0, 0.28, 0.11, 0.29, seed % 2 ? 0x4a2d22 : 0x191b21);
    part(-0.21, 1.14, 0, 0.16, 0.44, 0.34, 0x383c46);
    part(-0.3, 1.09, 0, 0.04, 0.07, 0.25, 0xf5c873);
  }

  function queue(at: Pose, seconds: number, boarding: number, count: number, seed: number, size: number) {
    const door = offset(at, 5, 1.23);
    for (let i = 0; i < count; i++) {
      const t = clamp(boarding * (count + 1) / (i + 2));
      if (t >= 1) continue;
      const spot = mix(offset(at, 5 - i * 0.9, 3.1 + (i % 2) * 0.35), door, t);
      const angle = Math.atan2(door.y - spot.y, door.x - spot.x);
      person({ ...spot, angle }, seed + i, t > 0 ? Math.sin(seconds * 8 + i) : 0, size);
    }
  }

  let previous: Plan | undefined;
  let pair: ReturnType<typeof connection>;
  function transfer(frame: Frame, time: number) {
    if (frame.plan !== previous) {
      previous = frame.plan;
      pair = frame.plan && connection(frame.plan);
    }
    if (!pair) return;
    const { train, coach, call } = pair;
    const rolling = clamp((time - 30) / 8);
    const bus = exit(rolling ** 2);
    const track = train.path;
    // life.ts keeps the head carriage on the last 20 m of track.
    const arrival = 1 - clamp(time / 5);
    const metres = track.length[track.length.length - 1] - 20 - 42 * arrival ** 2;
    const parked = exit(0);
    // Keep scheduled vehicles outside the staged interchange on their own journeys.
    for (let i = frame.buses.length - 1; i >= 0; i--) {
      const vehicle = frame.buses[i];
      if (Math.hypot(vehicle.x + 2936, vehicle.y - 4605) < 125) frame.buses.splice(i, 1);
    }
    frame.buses.unshift(
      { ...bus, trip: coach, metres: call.metres + Math.hypot(bus.x - parked.x, bus.y - parked.y),
        speed: rolling * 16, doors: clamp(29.8 - time), braking: false, elapsed: call.exact + (time - 30) / 60 },
      { ...carriage(track, metres), trip: train, metres, speed: arrival * 16.8, braking: true, doors: 0, elapsed: train.calls[train.calls.length - 1].exact },
    );
    for (let i = 0; i < 4; i++) {
      const t = time - 5 - i * 0.5;
      if (t < 0 || t >= 22) continue;
      const spot = walk(t / 18);
      const door = offset(parked, 5, 1.22);
      const point = mix(spot, door, clamp((t - 18) / 4));
      const angle = t < 18 ? spot.angle : Math.atan2(door.y - spot.y, door.x - spot.x);
      person({ ...point, angle }, i, Math.sin(t * 11), 1.16);
    }
    frame.focus = mix(walk((time - 6) / 18), bus, clamp((time - 24) / 4));
  }

  function waiting(bus: Bus, seconds: number) {
    if (bus.trip.rail) return;
    const call = bus.trip.calls.find(stop => stop.exact > bus.elapsed);
    if (!call?.approach || call.town < 0 || call === bus.trip.calls.at(-1)) return;
    const until = (call.approach.arrival - bus.elapsed) * 60;
    if (until > 30) return;
    const at = bus.stoppedAt ? bus : carriage(bus.trip.path, call.metres);
    const bay = bus.stoppedAt ? bus : { ...offset(at, 0, 1.7), angle: at.angle };
    if (!world.cityAt(bay.x, bay.y)) return;
    const seed = Number(bus.trip.key) + Math.round(call.metres);
    const count = 1 + seed % 3;
    const duration = Math.min(5, (call.exact - call.approach.arrival) * 60 - 3);
    const boarding = clamp((-until - 1.5) / duration);
    queue(bay, seconds, boarding, count, seed, 1);
  }

  return {
    group,
    update(frame) {
      figures.count = 0;
      const staged = frame.action?.id === "transfer" ? frame.action : undefined;
      if (staged) transfer(frame, staged.elapsed);
      if (!frame.saver && frame.view.distance < 480) {
        for (const bus of frame.buses) {
          if (staged && Math.hypot(bus.x + 2936, bus.y - 4605) < 125) continue;
          if (Math.hypot(bus.x - frame.view.x, bus.y - frame.view.y) < 360) waiting(bus, frame.seconds);
        }
      }
      figures.instanceMatrix.needsUpdate = true;
      if (figures.instanceColor) figures.instanceColor.needsUpdate = true;
      return Boolean(staged) || figures.count > 0;
    },
  };
}
