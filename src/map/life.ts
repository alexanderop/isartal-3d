import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Vector3,
  type IUniform,
} from "three";
import { carriage, isExpress, type Bus } from "./buses";
import { createBusModel } from "./busModel";
import type { City } from "./city";
import type { Bench } from "./places";
import type { World } from "./world";

interface Part {
  size: [x: number, y: number, z: number];
  at: [x: number, y: number, z: number];
  color: string;
  /**
  How strongly it shines at night, or how a limb swings.
  */
  extra?: number;
}
/**
Joins coloured boxes and a soft dark patch below them. Shadows are drawn once and stand still, so moving things bring their own.
*/
function assemble(parts: Part[], shade: [width: number, depth: number]) {
  const [position, normal, color, extra]: number[][] = [[], [], [], []];
  const add = (geometry: BufferGeometry, tone: string, value: number) => {
    const flat = geometry.toNonIndexed();
    position.push(...flat.attributes.position.array);
    normal.push(...flat.attributes.normal.array);
    for (let n = 0; n < flat.attributes.position.count; n++) {
      color.push(...new Color(tone));
      extra.push(value);
    }
    geometry.dispose();
    flat.dispose();
  };
  for (const { size, at, color: tone, extra: value = 0 } of parts) add(new BoxGeometry(...size).translate(...at), tone, value);
  add(new CircleGeometry(0.5, 12).rotateX(-Math.PI / 2).scale(shade[0], 1, shade[1]).translate(0, 0.03, 0), shade[0] > 2 ? "#0b0d10" : "#2c3128", 0);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
  geometry.setAttribute("extra", new BufferAttribute(new Float32Array(extra), 1));
  return geometry;
}

/** One draw call for every bench in the close-up, with wooden slats and iron legs. */
export function createBenches(city: City, seats: Bench[]) {
  const shape = assemble([
    ...[-0.18, 0, 0.18].map((z): Part => ({ size: [1.85, 0.07, 0.15], at: [0, 0.46, z], color: "#b87640" })),
    ...[0.66, 0.85].map((y): Part => ({ size: [1.85, 0.16, 0.06], at: [0, y, -0.22], color: "#a16037" })),
    ...[-0.68, 0.68].flatMap((x): Part[] => [
      { size: [0.09, 0.65, 0.38], at: [x, 0.1, 0], color: "#34383c" },
      { size: [0.06, 0.6, 0.06], at: [x, 0.59, -0.27], color: "#34383c" },
    ]),
  ], [1.95, 0.86]);
  const mesh = new InstancedMesh(shape, new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), seats.length);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const matrix = new Matrix4();
  const [left, north] = city.offset;
  let previousX = Infinity;
  let previousY = Infinity;
  function show(x: number, y: number) {
    if (Math.hypot(previousX - x, previousY - y) < 120) return;
    previousX = x;
    previousY = y;
    mesh.count = 0;
    for (const [east, northing, bearing] of seats) {
      if (Math.hypot(east - x, northing - y) > 800) continue;
      const [u, v] = [east - left, northing - north];
      // OSM bearings run clockwise from north. Without one, align the seat to the nearest named street.
      let angle = Math.PI - (bearing ?? 0) * Math.PI / 180;
      if (bearing === null) {
        let nearest = Infinity;
        for (const [, sx, sy, dx, dy] of city.streets) {
          const distance = (sx - u) ** 2 + (sy - v) ** 2;
          if (distance >= nearest) continue;
          nearest = distance;
          angle = Math.atan2(dy, dx);
        }
      }
      matrix.makeRotationY(angle).setPosition(u, city.heightAt(u, v), -v);
      mesh.setMatrixAt(mesh.count++, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, show };
}

const glass = { color: "#141c26", extra: 1 };
const busShape = () =>
  assemble(
    [
      { size: [12, 2.5, 2.5], at: [0, 1.75, 0], color: "#ffffff" },
      { size: [11.4, 0.12, 2.3], at: [0, 3.05, 0], color: "#c9ced4" },
      { size: [10.6, 1.05, 2.56], at: [-0.3, 2.15, 0], ...glass },
      { size: [0.1, 1.5, 2.2], at: [6, 2, 0], ...glass },
      { size: [0.1, 0.3, 2], at: [6.04, 2.85, 0], color: "#ffb347", extra: 2 },
      { size: [0.1, 0.25, 0.4], at: [6.03, 0.9, 0.9], color: "#fff6da", extra: 3 },
      { size: [0.1, 0.25, 0.4], at: [6.03, 0.9, -0.9], color: "#fff6da", extra: 3 },
      { size: [0.1, 0.3, 0.3], at: [-6.03, 1, 1], color: "#c01818", extra: 2 },
      { size: [0.1, 0.3, 0.3], at: [-6.03, 1, -1], color: "#c01818", extra: 2 },
      { size: [1, 1, 2.56], at: [3.6, 0.5, 0], color: "#15171b" },
      { size: [1, 1, 2.56], at: [-3.2, 0.5, 0], color: "#15171b" },
    ],
    [14, 4.4],
  );
const coachShape = () =>
  assemble(
    [
      { size: [19, 3.2, 2.9], at: [0, 2.2, 0], color: "#ffffff" },
      { size: [18, 0.3, 2.7], at: [0, 3.95, 0], color: "#bac2d0" },
      { size: [18.4, 1.1, 2.96], at: [0, 2.5, 0], ...glass },
      { size: [19.1, 1.35, 2.5], at: [0, 2.5, 0], ...glass },
      ...[-7, 7].flatMap((x): Part[] => [
        { size: [2, 2.7, 3], at: [x, 2, 0], color: "#dddfe2" },
        { size: [1.6, 1, 3.05], at: [x, 2.5, 0], ...glass },
        { size: [2.4, 0.7, 2.6], at: [x, 0.4, 0], color: "#15171b" },
      ]),
    ],
    [21, 4.5],
  );
const personShape = () =>
  assemble(
    [
      { size: [0.17, 0.85, 0.17], at: [0, 0.43, 0.1], color: "#2a3040", extra: 1 },
      { size: [0.17, 0.85, 0.17], at: [0, 0.43, -0.1], color: "#2a3040", extra: -1 },
      { size: [0.26, 0.62, 0.42], at: [0, 1.15, 0], color: "#ffffff" },
      { size: [0.13, 0.6, 0.12], at: [0, 1.13, 0.28], color: "#e4e4e4", extra: -0.8 },
      { size: [0.13, 0.6, 0.12], at: [0, 1.13, -0.28], color: "#e4e4e4", extra: 0.8 },
      { size: [0.23, 0.26, 0.22], at: [0, 1.62, 0], color: "#e8b48f" },
      { size: [0.25, 0.1, 0.24], at: [-0.02, 1.77, 0], color: "#3c2a1e" },
    ],
    [0.62, 0.62],
  );
const clothes = ["#d9483b", "#2f6fb5", "#e9b63b", "#3f8f5f", "#f0efe9", "#7a4fa3", "#26303f", "#e07b39", "#4fb0b8", "#b8436f"].map((tone) => new Color(tone));

const random = (n: number) => {
  const s = Math.sin(n * 91.17 + 47.3) * 43758.5453;
  return s - Math.floor(s);
};

/*
Share of people out and about, by hour of the day.
*/
const outdoors = [0.04, 0.02, 0.01, 0.01, 0.02, 0.08, 0.25, 0.6, 0.8, 0.75, 0.85, 0.95, 1, 0.95, 0.9, 0.95, 1, 1, 0.9, 0.65, 0.45, 0.3, 0.18, 0.09];
function activity(hour: number) {
  const from = Math.floor(hour) % 24;
  return outdoors[from] + (outdoors[(from + 1) % 24] - outdoors[from]) * (hour % 1);
}

interface Walk {
  /**
  Corner points with the metres walked to reach them.
  */
  points: [x: number, y: number, metres: number][];
  side: number;
}
/**
A short residential street is usually quiet. Even a shopping street has only a few walkers per block.
*/
function findWalks(city: City, spots: { x: number; y: number }[]) {
  const [lines, points] = [city.section("roads"), city.section("roadPoints")];
  const [count, total] = [lines.length / 3, points.length / 2];
  const walks: Walk[] = [];
  let cursor = 0;
  for (let n = 0; n < count; n++) {
    const [kind, half, size] = [lines[n] & 7, lines[count + n] / 20, lines[2 * count + n]];
    const path: Walk["points"] = [];
    for (let i = cursor; i < cursor + size; i++) {
      const [x, y] = [points[i] * city.unit + city.offset[0], points[total + i] * city.unit + city.offset[1]];
      const [lastX, lastY, metres] = path.at(-1) ?? [x, y, 0];
      path.push([x, y, metres + Math.hypot(x - lastX, y - lastY)]);
    }
    cursor += size;
    const length = path[path.length - 1][2];
    if (kind === 0 || kind === 5 || length < 25) continue;
    const [x, y] = path[path.length >> 1];
    const popular = spots.filter((spot) => Math.abs(spot.x - x) < 130 && Math.abs(spot.y - y) < 130).length;
    const amount = (length / 100) * (0.2 + Math.min(12, popular) * 0.18);
    for (let k = 0; k < amount - random(n); k++) {
      const side = kind === 4 ? (random(n + k) - 0.5) * half : (random(n + k) > 0.5 ? 1 : -1) * (half + 0.7);
      walks.push({ points: path, side });
    }
  }
  return walks;
}

export function createLife(world: World, crowd: number, night: IUniform<number>) {
  const uTime = { value: 0 };
  const paint = (head: string, body: string, glow: string) => {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uTime, uNight: night });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\nattribute float extra;\nvarying float vExtra;\nuniform float uTime;\n${head}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\nvExtra = extra;\n${body}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vExtra;\nuniform float uNight;")
        .replace("#include <emissivemap_fragment>", glow);
    };
    return material;
  };
  const buses = new InstancedMesh(
    busShape(),
    paint("", "", "totalEmissiveRadiance += uNight * (step(0.5, vExtra) * step(vExtra, 1.5) * vec3(1.0, 0.8, 0.5) * 0.9 + step(1.5, vExtra) * diffuseColor.rgb * 2.5);"),
    40,
  );
  const coaches = new InstancedMesh(coachShape(), buses.material, 24);
  const people = new InstancedMesh(
    personShape(),
    paint(
      "attribute float stride;",
      // Legs swing around the hip, arms around the shoulder.
      "float swing = sin(uTime * 6.2 + stride) * extra;\ntransformed.x += swing * ((position.y > 0.86 ? 1.43 : 0.86) - position.y) * 0.55;",
      "totalEmissiveRadiance += diffuseColor.rgb * uNight * 0.35;",
    ),
    crowd,
  );
  const stride = new Float32Array(crowd);
  people.geometry.setAttribute("stride", new InstancedBufferAttribute(stride, 1));
  const group = new Group();
  // Allocate the detailed geometry and sign texture on the first close ride.
  let detailed: ReturnType<typeof createBusModel> | undefined;
  function showBus(bus: Bus) {
    if (!detailed) {
      detailed = createBusModel(world, night);
      group.add(detailed.mesh);
    }
    return detailed.add(bus);
  }
  for (const mesh of [buses, coaches, people]) {
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
  }
  const walks = new Map<City, Walk[]>();
  const [matrix, size, color] = [new Matrix4(), new Vector3(), new Color()];
  const put = (mesh: InstancedMesh, slot: number, x: number, y: number, lift: number, angle: number, scale: number) => {
    matrix.makeRotationY(angle).scale(size.setScalar(scale)).setPosition(x, world.heightAt(x, y) + lift, -y);
    mesh.setMatrixAt(slot, matrix);
  };

  /**
  Where someone is after some seconds: up and down the same street, turning at its ends.
  */
  function stroll({ points, side }: Walk, n: number, seconds: number) {
    const length = points[points.length - 1][2];
    const lap = (seconds * (1.05 + random(n) * 0.5) + random(n * 3) * length * 2) % (length * 2);
    const [metres, way] = lap < length ? [lap, 1] : [2 * length - lap, -1];
    const next = Math.max(1, points.findIndex((point) => point[2] >= metres));
    const [[ax, ay, from], [bx, by, to]] = [points[next - 1], points[next]];
    const part = (metres - from) / (to - from || 1);
    const [dx, dy] = [(bx - ax) / (to - from || 1), (by - ay) / (to - from || 1)];
    return { x: ax + (bx - ax) * part - dy * side, y: ay + (by - ay) * part + dx * side, angle: Math.atan2(dy * way, dx * way) };
  }

  return {
    group,
    /**
    Lets people walk the streets of another town.
    */
    settle(city: City, spots: { x: number; y: number }[]) {
      walks.set(city, findWalks(city, spots));
    },
    remove(city: City) {
      walks.delete(city);
    },
    drive(list: Bus[], at: { x: number; y: number; distance: number }) {
      const { distance } = at;
      // From afar a bus is a speck, so it grows like the houses do.
      const scale = Math.min(4.5, Math.max(1, distance / 650));
      buses.count = coaches.count = 0;
      if (detailed) detailed.mesh.count = 0;
      for (const bus of list) {
        if (bus.trip.rail) {
          // Follow the track separately for each car, including around bends.
          const path = bus.trip.path;
          const middle = Math.max(20, Math.min(path.length[path.length.length - 1] - 20, bus.metres));
          for (const offset of [-20, 0, 20]) {
            if (coaches.count >= coaches.instanceMatrix.count) break;
            const car = carriage(path, middle + offset);
            put(coaches, coaches.count, car.x, car.y, 0.4, car.angle, 1);
            coaches.setColorAt(coaches.count++, color.set(bus.trip.line.startsWith("S") ? "#ee393c" : "#488bcb"));
          }
        } else if (distance < 420 && Math.hypot(bus.x - at.x, bus.y - at.y) < 480 && showBus(bus)) {
          continue;
        } else if (buses.count < buses.instanceMatrix.count) {
          put(buses, buses.count, bus.x, bus.y, 0.5, bus.angle, scale);
          buses.setColorAt(buses.count++, color.set(isExpress(bus.trip.line) ? "#e8871e" : "#2b7f9c"));
        }
      }
      detailed?.update();
      for (const mesh of [buses, coaches]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
    walk(at: { x: number; y: number; distance: number }, hour: number, seconds: number, enabled: boolean) {
      if (!enabled) {
        people.count = 0;
        return 0;
      }
      uTime.value = seconds % 1000;
      const [reach, share] = [Math.min(620, 160 + at.distance * 0.75), activity(hour)];
      const scale = Math.min(1.45, Math.max(1, at.distance / 300));
      let slot = 0;
      if (at.distance < 1300) {
        for (const paths of walks.values()) for (const [n, walk] of paths.entries()) {
          if (slot === crowd) break;
          const [x, y, metres] = walk.points[walk.points.length >> 1];
          if (random(n * 7) > share || Math.hypot(x - at.x, y - at.y) > reach + metres) continue;
          const spot = stroll(walk, n, seconds);
          if (Math.hypot(spot.x - at.x, spot.y - at.y) > reach) continue;
          put(people, slot, spot.x, spot.y, 0.35, spot.angle, scale * (random(n * 5) < 0.16 ? 0.66 : 0.94 + random(n * 11) * 0.12));
          people.setColorAt(slot, clothes[Math.floor(random(n * 13) * clothes.length)]);
          stride[slot++] = random(n * 17) * 6.28;
        }
      }
      people.count = slot;
      people.instanceMatrix.needsUpdate = true;
      people.geometry.attributes.stride.needsUpdate = true;
      if (people.instanceColor) people.instanceColor.needsUpdate = true;
      return slot;
    },
    dispose() {
      detailed?.dispose();
      buses.dispose();
      coaches.dispose();
      people.dispose();
    },
  };
}
