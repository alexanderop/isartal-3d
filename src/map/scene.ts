import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Raycaster,
  Vector2,
  Scene,
  Spherical,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { lift, type Alps, type Peak } from "./alps";
import type { Frame, Miniature } from "./miniatures/types";
import type { Bus, Plan } from "./buses";
import type { City } from "./city";
import { present, type Past } from "./history";
import type { Atlas } from "./places";
import { quality } from "./quality";
import { createLife } from "./life";
import { createAlps } from "./mountains";
import { createLoop, createPast, landTexture } from "./past";
import { createSky, lightDirection, weatherLook, type Look } from "./sky";
import type { Weather } from "./weather";
import { atHour, sunAt, type Sun } from "./sun";
import { createCloseup, createTown, type Town } from "./town";
import { distantGround } from "./ground";
import { terrain } from "./meshes";
import { valleyBounds, valleyDistance } from "./overview";
import { towns as destinations } from "./towns";
import { createWorld } from "./world";

export interface View {
  x: number;
  y: number;
  /**
  Metres from the camera to the ground point.
  */
  distance: number;
  /**
  Degrees above the horizon.
  */
  tilt: number;
  /**
  Compass direction the camera looks at, in degrees.
  */
  heading: number;
  /**
  Metres below the ground to look at.
  */
  depth?: number;
}
export interface Projected {
  x: number;
  y: number;
  distance: number;
  visible: boolean;
}

export function createScene(canvas: HTMLCanvasElement, city: City, atlas: Atlas, onFrame: () => void, saver: boolean) {
  const small = Math.min(screen.width, screen.height) < 700;
  let detail = quality(saver, small);
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, detail.pixelRatio));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 5, 90000);
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.zoomToCursor = true;
  controls.zoomSpeed = 1.8;
  controls.minDistance = 22;
  controls.maxDistance = 180_000;
  controls.maxPolarAngle = MathUtils.degToRad(84);
  controls.screenSpacePanning = false;
  controls.listenToKeyEvents(canvas);
  controls.keyPanSpeed = 40;

  const uniforms = {
    uNight: { value: 0 },
    uHour: { value: 12 },
    uSeason: { value: 1 },
    uDim: { value: 0 },
    uRideDistance: { value: 0 },
    // From afar, real houses are specks. They grow with distance and shrink back to true height up close.
    uRise: { value: 1 },
    uNightTint: { value: new Color("#4a5c96") },
    uYear: { value: 9999 },
  };
  const lampUniforms = { uPixels: { value: 1 } };
  const shared = {
    uniforms,
    lampUniforms,
    treeStep: detail.treeStep,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    textureSize: Math.min(small ? 2048 : 4096, renderer.capabilities.maxTextureSize),
  };
  const closeup = createCloseup();
  const world = createWorld();
  const towns: Town[] = [];
  const atlases = new Map<City, Atlas>();
  let miniatures: Miniature[] = [];
  let loadingScenes: Promise<void> | undefined;
  let disposed = false;
  let action: { id: string; start: number; paused?: number; date: Date; hour: number } | undefined;
  let trackAction = false;
  let day = new Date();
  function loadScenes() {
    loadingScenes ??= import("./miniatures/index").then(({ createMiniatures }) => {
      if (disposed) return;
      miniatures = createMiniatures(world);
      for (const item of miniatures) {
        for (const [model, places] of atlases) item.add?.(model, places);
        scene.add(item.group);
      }
      render();
    }).catch(error => {
      loadingScenes = undefined;
      throw error;
    });
    return loadingScenes;
  }
  const bounds = valleyBounds(destinations);
  const distant = new Map<string, ReturnType<typeof terrain>>();
  const identity = (city: City) => city.offset.join(",");
  // Both representations share a position, so only one can ever be drawn.
  function showTerrain(distance: number) {
    const presentDay = !historyTown || uniforms.uYear.value > present;
    for (const mesh of distant.values()) mesh.visible = presentDay;
    for (const town of towns) {
      const backdrop = distant.get(identity(town.city));
      town.group.visible = presentDay ? !backdrop || distance < valleyDistance : town === historyTown;
      if (backdrop && town.group.visible) backdrop.visible = false;
    }
  }
  function addTown(next: City, atlas: Atlas) {
    const town = createTown(next, shared, closeup, atlas);
    world.add(next);
    towns.push(town);
    life.settle(next, atlas.places);
    atlases.set(next, atlas);
    for (const item of miniatures) item.add?.(next, atlas);
    if (sunlight) town.setNight(sunlight.look.night);
    shadowed.setX(Infinity);
    scene.add(town.group);
    render();
  }

  const sun = new DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(detail.shadow);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.6;
  const fill = new HemisphereLight();
  scene.add(sun, sun.target, fill);

  const sky = createSky();
  scene.add(sky.dome);
  // The same sky again, for reflections only.
  const mirror = createSky();
  const skyScene = new Scene();
  skyScene.add(mirror.dome);
  const pmrem = new PMREMGenerator(renderer);
  const fog = new Fog("#000", 1, 2);
  scene.fog = fog;

  let reflections: WebGLRenderTarget | undefined;
  let mountains: ReturnType<typeof createAlps> | undefined;
  let weather: Weather | undefined;
  let sunlight: { sun: Sun; look: Look; direction: Vector3 } | undefined;
  const reflected: Sun = { altitude: Infinity, azimuth: 0 };
  let drifting = 0;
  let depth = 0;
  let historyTown: Town | undefined;
  let past: ReturnType<typeof createPast> | undefined;
  let loop: ReturnType<typeof createLoop> | undefined;
  let shadowYear = 9999;
  const life = createLife(world, small ? 80 : 160, uniforms.uNight);
  scene.add(life.group);
  let plan: Plan | undefined;
  let onRoad: Bus[] = [];
  let followed: string | undefined;
  let autoTurn = false;
  let lastFollow = 0;
  // Look back at the front and passenger doors from the kerb side.
  const rideHeading = (bus: Bus) => (90 - MathUtils.radToDeg(bus.angle) + (bus.trip.rail ? 28 : -125) + 360) % 360;
  // The hour on the map, and the moment it was set. From there it runs on in real time.
  const clock = { hour: 12, set: performance.now() };
  let pulse: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let flight: { from: View; to: View; start: number; duration: number } | undefined;
  let inset = { left: 0, bottom: 0 };
  let size = { width: 1, height: 1 };
  const shadowed = new Vector3(Infinity, 0, 0);
  let shadowRadius = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  addTown(city, atlas);

  const view = (): View => {
    const { x, z } = controls.target;
    const turn = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    return {
      x,
      y: -z,
      distance: turn.radius,
      tilt: 90 - MathUtils.radToDeg(turn.phi),
      heading: (-MathUtils.radToDeg(turn.theta) + 360) % 360,
      depth,
    };
  };
  const place = ({ x, y, distance, tilt, heading, depth: below = 0 }: View) => {
    depth = below;
    controls.target.set(x, world.heightAt(x, y) - depth, -y);
    camera.position
      .setFromSpherical(new Spherical(distance, MathUtils.degToRad(90 - tilt), MathUtils.degToRad(-heading)))
      .add(controls.target);
    camera.lookAt(controls.target);
  };

  function updateShadow() {
    const { distance } = view();
    const radius = MathUtils.clamp(distance * 0.95, 160, 7000);
    const moved = shadowed.distanceTo(controls.target) > shadowRadius * 0.12;
    if (!moved && Math.abs(radius / shadowRadius - 1) < 0.12) return;
    shadowed.copy(controls.target);
    shadowRadius = radius;
    const direction = sunlight?.direction ?? new Vector3(0, 1, 0);
    sun.target.position.copy(shadowed);
    sun.position.copy(shadowed).addScaledVector(direction, 7000);
    Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 500, far: 14000 });
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
  }

  /**
  Sharpens the ground of the town in the middle of the picture. Trees of towns beyond the haze take a rest.
  */
  function updateTowns() {
    const here = view();
    const middle = world.cityAt(here.x, here.y);
    for (const { city: each, forest, focus } of towns) {
      focus(each === middle ? here : undefined);
      const away = Math.hypot(each.offset[0] - here.x, each.offset[1] - here.y) - Math.max(each.width, each.depth) / 2;
      forest.visible = away < 5000 + here.distance * 0.5;
    }
  }

  /**
  Reflections change slowly, so they are redrawn only once the sun has clearly moved.
  */
  function updateReflections() {
    if (!sunlight || Math.abs(sunlight.sun.altitude - reflected.altitude) + Math.abs(sunlight.sun.azimuth - reflected.azimuth) / 4 < 1.5) return;
    Object.assign(reflected, sunlight.sun);
    mirror.set(sunlight.look, sunlight.sun, weather?.clouds);
    const next = pmrem.fromScene(skyScene);
    scene.environment = next.texture;
    reflections?.dispose();
    reflections = next;
  }

  function keepInside() {
    const { target } = controls;
    const { left, right, south, north } = bounds;
    const x = MathUtils.clamp(target.x, left, right);
    const z = MathUtils.clamp(target.z, -north, -south);
    const lift = world.heightAt(x, -z) - depth;
    const shift = new Vector3(x - target.x, lift - target.y, z - target.z);
    if (shift.lengthSq() < 1e-4) return;
    target.add(shift);
    camera.position.add(shift);
  }

  function advance({ from, to, start, duration }: NonNullable<typeof flight>, now: number) {
    const progress = MathUtils.clamp((now - start) / duration, 0, 1);
    const eased = progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
    const turn = ((to.heading - from.heading + 540) % 360) - 180;
    // Rise on long trips so the town stays readable on the way.
    const arc = Math.sin(Math.PI * eased) * Math.hypot(to.x - from.x, to.y - from.y) * 0.35;
    place({
      x: MathUtils.lerp(from.x, to.x, eased),
      y: MathUtils.lerp(from.y, to.y, eased),
      distance: Math.exp(MathUtils.lerp(Math.log(from.distance), Math.log(to.distance), eased)) + arc,
      tilt: MathUtils.lerp(from.tilt, to.tilt, eased),
      heading: from.heading + turn * eased,
      depth: MathUtils.lerp(from.depth ?? 0, to.depth ?? 0, eased),
    });
    if (progress === 1) flight = undefined;
    return true;
  }

  function updateLoop(now: number) {
    if (!loop) return;
    loop.group.visible = depth > 1;
    loop.uniforms.uShown.value = MathUtils.smoothstep(depth, 200, 1400);
    loop.uniforms.uTime.value = now / 1000;
  }

  /**
  Keeps the followed bus in the middle, also while the camera is still on its way.
  */
  function follow(now: number) {
    const bus = onRoad.find(({ trip }) => trip.key === followed);
    if (!bus) {
      followed = undefined;
      return;
    }
    const seconds = MathUtils.clamp((now - lastFollow) / 1000, 0, 0.1);
    lastFollow = now;
    if (flight) {
      Object.assign(flight.to, { x: bus.x, y: bus.y });
      if (autoTurn) flight.to.heading = rideHeading(bus);
      return;
    }
    if (autoTurn) {
      const current = view();
      const turn = ((rideHeading(bus) - current.heading + 540) % 360) - 180;
      // Ease into bends and limit angular speed through tight turns.
      const change = MathUtils.clamp(turn * (1 - Math.exp(-3 * seconds)), -55 * seconds, 55 * seconds);
      place({ ...current, x: bus.x, y: bus.y, heading: current.heading + change });
      return;
    }
    const shift = new Vector3(bus.x, world.heightAt(bus.x, bus.y) - depth, -bus.y).sub(controls.target);
    controls.target.add(shift);
    camera.position.add(shift);
  }
  /**
  Buses in the towns that have been loaded.
  */
  const busesAt = (hour: number) => (plan?.buses(hour * 60) ?? []).filter((bus) => world.cityAt(bus.x, bus.y));
  /**
  Moves buses and people. Returns the milliseconds until they need the next picture, or nothing if none is due.
  */
  function live(now: number) {
    const shown = uniforms.uYear.value > present;
    life.group.visible = shown;
    for (const item of miniatures) item.group.visible = shown;
    if (!shown) {
      uniforms.uRideDistance.value = 0;
      onRoad = [];
      return undefined;
    }
    const playback = action && { id: action.id, elapsed: action.paused ?? Math.max(0, (now - action.start) / 1000) };
    const date = action?.date ?? day;
    const hour = action && playback ? action.hour + playback.elapsed / 3600 : clock.hour + (now - clock.set) / 3_600_000;
    uniforms.uHour.value = hour;
    uniforms.uSeason.value = date.getMonth() + 1;
    if (playback?.id === "seasons") {
      const t = Math.min(48, playback.elapsed);
      uniforms.uSeason.value = 1 + t / 4;
      uniforms.uHour.value = 6 + t / 3;
      const preview = new Date(day);
      preview.setMonth(0, 15 + Math.floor(t * 365 / 48));
      api.setSun(sunAt(atHour(preview, uniforms.uHour.value)), false);
    }
    onRoad = busesAt(hour);
    if (followed) follow(now);
    const here = view();
    const sample: Frame = {
      view: here, date, hour, seconds: hour * 3600, night: uniforms.uNight.value,
      plan, saver: !detail.people, reduced: reduced.matches,
      buses: action?.id === "transfer" ? [...onRoad] : onRoad,
      action: playback,
    };
    let active = false;
    for (const item of miniatures) {
      if (item.update(sample)) active = true;
    }
    const focus = sample.focus ?? (action?.id === "fire" ? sample.emergency ?? { x: 1937, y: -2254 } : undefined);
    if (action && trackAction && focus && !flight && !followed) {
      const shift = new Vector3(focus.x, world.heightAt(focus.x, focus.y) - depth, -focus.y).sub(controls.target);
      controls.target.add(shift);
      camera.position.add(shift);
    }
    // Give the selected vehicle the first detailed slot at busy stations.
    const passenger = followed ? onRoad.find(bus => bus.trip.key === followed) : undefined;
    const closeup = (passenger && !passenger.trip.rail) || (action && trackAction);
    uniforms.uRideDistance.value = closeup && !flight && here.distance < 90 ? here.distance : 0;
    life.drive(passenger ? [passenger, ...onRoad.filter(bus => bus !== passenger)] : sample.buses, here);
    const people = life.walk(here, hour, now / 1000, detail.people);
    if (action && action.paused === undefined) return reduced.matches || sample.saver ? 50 : 33;
    return pace(people > 0 || Boolean(followed) || here.distance < 2500, active || people + onRoad.length > 0);
  }
  /**
  Thirty pictures a second up close. From afar, a few are enough and save battery.
  */
  function pace(close: boolean, busy: boolean) {
    if (!busy || reduced.matches) return undefined;
    return close ? 33 : 160;
  }

  let last = 0;
  /**
  Circles the current target slowly while a visitor reads.
  */
  function drift(now: number) {
    const step = Math.min(50, now - last) / 1000;
    const here = view();
    place({ ...here, heading: here.heading + drifting * step });
    return true;
  }
  function move(now: number) {
    if (flight) return advance(flight, now);
    return drifting ? drift(now) : controls.update();
  }

  function draw(now: number) {
    frame = 0;
    const moving = move(now);
    last = now;
    const due = live(now);
    if (!flight) keepInside();
    const { distance } = view();
    camera.near = Math.max(2, distance / 60);
    camera.far = Math.max(90000, distance + 65000);
    const visibility = weather ? { fog: 0.13, snow: 0.32, rain: 0.5, clouds: 0.85, clear: 1 }[weather.conditions] : 1;
    fog.near = (distance * 1.1 + 900) * visibility;
    fog.far = distance * (1.25 + visibility * 1.35) + 9000 * visibility;
    camera.updateProjectionMatrix();
    uniforms.uRise.value = MathUtils.mapLinear(MathUtils.clamp(distance, 900, 5000), 900, 5000, 1, 2.3);
    sky.dome.position.copy(camera.position);
    sky.dome.scale.setScalar(camera.near * 4);
    updateLoop(now);
    updateShadow();
    updateReflections();
    // Painting takes a few milliseconds, so it waits until a flight lands.
    if (!flight) updateTowns();
    showTerrain(distance);
    if (mountains) mountains.mesh.visible = distance < valleyDistance;
    renderer.render(scene, camera);
    onFrame();
    clearTimeout(pulse);
    if (moving) {
      render();
      return;
    }
    // Account for drawing time instead of waiting a whole frame interval after it.
    if (due) pulse = setTimeout(render, Math.max(0, due - (performance.now() - now)));
  }
  function render() {
    frame ||= requestAnimationFrame(draw);
  }
  controls.addEventListener("change", render);
  controls.addEventListener("start", () => {
    flight = undefined;
    trackAction = false;
    drifting = 0;
    render();
  });
  canvas.addEventListener("keydown", (event) => {
    if (!event.key.startsWith("Arrow")) return;
    flight = undefined;
    trackAction = false;
    drifting = 0;
    autoTurn = false;
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) followed = undefined;
    render();
  });
  // Moving the map by hand ends the ride. Turning and zooming do not.
  canvas.addEventListener("pointerdown", (event) => {
    autoTurn = false;
    if (event.button === 0) followed = undefined;
  });

  function applyView() {
    const { width, height } = size;
    // Shift the picture so the target sits in the part of the screen the panel leaves free.
    camera.aspect = width / height;
    camera.setViewOffset(width, height, -inset.left / 2, inset.bottom / 2, width, height);
    render();
  }

  function toScreen(x: number, y: number, z: number): Projected {
    const point = new Vector3(x, z, -y);
    const distance = point.distanceTo(camera.position);
    point.project(camera);
    return {
      x: ((point.x + 1) / 2) * size.width,
      y: ((1 - point.y) / 2) * size.height,
      distance,
      visible: point.z < 1 && Math.abs(point.x) < 1.05 && Math.abs(point.y) < 1.1,
    };
  }

  const api = {
    view,
    render,
    pickBuilding(point?: { clientX: number; clientY: number }) {
      // Enter picks the point at the centre of the unobstructed map.
      const bounds = canvas.getBoundingClientRect();
      const x = point ? point.clientX - bounds.left : (size.width + inset.left) / 2;
      const y = point ? point.clientY - bounds.top : (size.height - inset.bottom) / 2;
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(2 * x / size.width - 1, 1 - 2 * y / size.height), camera);
      // Terrain hides buildings on the far side of a hill.
      const surfaces = towns.filter(t => t.group.visible).flatMap(t => [t.houses.mesh, t.land]);
      const [hit] = ray.intersectObjects(surfaces, false);
      if (!hit?.face) return;
      const town = towns.find(t => t.houses.mesh === hit.object);
      if (!town) return;
      return { city: town.city, building: town.houses.buildingAt(hit.face.a), x: hit.point.x, y: -hit.point.z };
    },
    setSaver(enabled: boolean) {
      detail = quality(enabled, small);
      shared.treeStep = detail.treeStep;
      for (const town of towns) town.setTreeStep(detail.treeStep);
      sun.shadow.mapSize.setScalar(detail.shadow);
      shadowed.setX(Infinity);
      renderer.setPixelRatio(Math.min(devicePixelRatio, detail.pixelRatio));
      api.resize(size.width, size.height);
    },
    resize(width: number, height: number) {
      size = { width, height };
      renderer.setSize(width, height, false);
      lampUniforms.uPixels.value = (height * renderer.getPixelRatio()) / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)));
      applyView();
    },
    setInset(next: typeof inset) {
      inset = next;
      applyView();
    },
    fly(to: Partial<View>, duration = 1700) {
      const from = view();
      const target = { ...from, depth: 0, ...to };
      if (!duration || reduced.matches) {
        flight = undefined;
        place(target);
        render();
        return;
      }
      flight = { from, to: target, start: performance.now(), duration };
      render();
    },
    zoom(factor: number) {
      const { distance } = view();
      api.fly({ distance: MathUtils.clamp(distance * factor, controls.minDistance, controls.maxDistance), depth }, 350);
    },
    /**
    Degrees per second to circle the target, or 0 to stand still.
    */
    drift(speed: number) {
      drifting = reduced.matches ? 0 : speed;
      render();
    },
    loadScenes,
    setDay(date: Date) { day = date; },
    playScene(id?: string, seconds = 0, hold = false) {
      // A replay has its own clock. Closing it restores the visitor's time and date.
      if (id) {
        const date = new Date(day);
        if (["swim", "sail", "raft", "farm", "festival", "football", "tennis", "cycle"].includes(id)) date.setMonth(6, 15);
        if (id === "advent") date.setMonth(11, 15);
        const hour = id === "market" ? 10 : id === "festival" ? 17 : id === "advent" ? 16 : 12;
        action = { id, date, hour, start: performance.now() - seconds * 1000, paused: hold ? seconds : undefined };
        api.setSun(sunAt(atHour(date, hour)));
      } else {
        action = undefined;
        api.setSun(sunAt(atHour(day, clock.hour)));
      }
      trackAction = Boolean(action);
      render();
    },
    setPlan(next: Plan) {
      plan = next;
      render();
    },
    setHour(hour: number) {
      Object.assign(clock, { hour, set: performance.now() });
      onRoad = busesAt(hour);
      render();
    },
    buses: () => onRoad,
    follow(key: string | undefined) {
      followed = key;
      const bus = onRoad.find(({ trip }) => trip.key === key);
      autoTurn = Boolean(bus && !bus.trip.rail && !reduced.matches);
      if (bus) {
        const framing = bus.trip.rail ? { distance: 105, tilt: 30 } : {
          distance: Math.max(32, 24 * size.height / size.width), tilt: 23, depth: -1.6,
        };
        api.fly({ x: bus.x, y: bus.y, heading: rideHeading(bus), ...framing });
      }
    },
    following: () => followed,
    addTown,
    addLandscape(city: City) {
      const map = distantGround(city, small ? 512 : 1024);
      const land = terrain(city, new MeshStandardMaterial({ map, alphaTest: 0.35 }));
      const [x, y, z] = city.offset;
      land.position.set(x, z, -y);
      distant.set(identity(city), land);
      scene.add(land);
      render();
    },
    showValley() {
      const { left, right, south, north } = bounds;
      const tilt = 65;
      const radians = MathUtils.degToRad(tilt);
      const depth = north - south;
      // The near edge is closer to the lens. Fit it clear of the panel too.
      const pixels = size.height / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)));
      const padding = size.width <= 760 ? 1.3 : 1.12;
      const distance = depth / 2 * Math.cos(radians) + padding * pixels * Math.max(
        (right - left) / Math.max(1, size.width - inset.left),
        depth * Math.sin(radians) / Math.max(1, size.height - inset.bottom),
      );
      api.fly({ x: (left + right) / 2, y: (south + north) / 2, distance: Math.min(distance, controls.maxDistance), heading: 0, tilt }, 3200);
    },
    removeTown(target: City) {
      const index = towns.findIndex((town) => town.city === target);
      if (index < 0 || towns.length === 1) return;
      const [town] = towns.splice(index, 1);
      if (town === historyTown) {
        historyTown = undefined;
        past = undefined;
        loop = undefined;
      }
      world.remove(target);
      life.remove(target);
      atlases.delete(target);
      for (const item of miniatures) item.remove?.(target);
      scene.remove(town.group);
      town.dispose();
      shadowed.setX(Infinity);
      render();
    },
    refine(target: City) {
      towns.find((town) => town.city === target)?.refine();
      shadowed.setX(Infinity);
      render();
    },
    /**
    The town in the middle of the picture, once the camera has arrived.
    */
    flying: () => Boolean(flight),
    townHere: () => (flight ? undefined : world.cityAt(controls.target.x, -controls.target.z)),
    addPast(target: City, data: Past) {
      historyTown = towns.find((town) => town.city === target);
      if (!historyTown) return;
      historyTown.setYears(data.years);
      historyTown.setLand(landTexture(data));
      past = createPast(target, data, small ? 2 : 1, uniforms);
      past.visible = false;
      loop = createLoop(target, -2130, -90);
      historyTown.group.add(past, loop.group);
    },
    /**
    Shows the town as it stood in a year.
    */
    setYear(year: number) {
      uniforms.uYear.value = year;
      if (past) past.visible = year < 2025;
      // Redrawing every shadow is the costly part, so it waits until houses have visibly moved.
      if (Math.abs(year - shadowYear) > 0.6) {
        shadowYear = year;
        shadowed.setX(Infinity);
      }
      render();
    },
    addAlps(data: Alps, day: Date) {
      mountains = createAlps(data, day);
      if (sunlight) mountains.set(sunlight.look, sunlight.direction);
      scene.add(mountains.mesh);
      render();
    },
    setWeather(report?: Weather) {
      weather = report;
      reflected.altitude = Infinity;
      if (sunlight) api.setSun(sunlight.sun);
    },
    setSun(position: Sun, redraw = true) {
      const look = weatherLook(position.altitude, weather);
      const direction = lightDirection(position);
      // A quarter of a degree is less than the eye catches, and shadows are the costly part.
      if (!sunlight || sunlight.direction.angleTo(direction) > 0.004) shadowed.setX(Infinity);
      sunlight = { sun: position, look, direction };
      uniforms.uNight.value = look.night;
      for (const town of towns) town.setNight(look.night);
      sun.color.copy(look.light);
      sun.intensity = look.power;
      fill.color.copy(look.fillSky);
      fill.groundColor.copy(look.fillGround);
      fill.intensity = look.fill;
      fog.color.copy(look.horizon).lerp(look.below, 0.45);
      sky.set(look, position, weather?.clouds);
      mountains?.set(look, direction);
      scene.environmentIntensity = look.environment;
      if (redraw) render();
    },
    /**
    Tints buildings, given per town, and fades all others.
    */
    highlight(colors: Map<City, Map<number, string>>, dim: number) {
      for (const { city: each, highlight } of towns) highlight(new Map([...(colors.get(each) ?? [])].map(([id, color]) => [id, new Color(color)])), dim);
      render();
    },
    /**
    Screen position of a roof or treetop, on buildings as tall as they are drawn.
    */
    project(x: number, y: number, top: number) {
      const ground = world.heightAt(x, y);
      return toScreen(x, y, ground + Math.max(0, top - ground) * uniforms.uRise.value);
    },
    /**
    Screen position of a spot deep under the ground.
    */
    projectBelow: (x: number, y: number, metres: number) => toScreen(x, y, world.heightAt(x, y) - metres),
    projectPeak: (peak: Peak) => toScreen(peak[2], peak[3], peak[4] * lift),
    dispose() {
      cancelAnimationFrame(frame);
      clearTimeout(pulse);
      disposed = true;
      for (const item of miniatures) item.group.traverse(object => {
        if (object instanceof InstancedMesh) object.dispose();
      });
      life.dispose();
      controls.dispose();
      scene.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        object.geometry.dispose();
        for (const material of [object.material].flat()) material.dispose();
      });
      for (const land of distant.values()) land.material.map?.dispose();
      for (const town of towns) town.dispose();
      for (const texture of [closeup.textures.day, closeup.textures.night]) texture?.dispose();
      reflections?.dispose();
      mirror.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
  return api;
}
export type CityScene = ReturnType<typeof createScene>;
