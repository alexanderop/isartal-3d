import { DataTexture, Group, InstancedMesh, Mesh, MeshStandardMaterial, RGFormat, Vector3, type CanvasTexture, type Color, type IUniform } from "three";
import { present } from "./history";
import { createBenches } from "./life";
import type { Atlas } from "./places";
import type { City } from "./city";
import { createGround, type Patch, type Theme } from "./ground";
import { buildings, plinth, roads, terrain, trees, wilderness } from "./meshes";

export interface Shared {
  uniforms: Record<"uNight" | "uDim" | "uRise" | "uYear" | "uSeason" | "uHour", IUniform<number>> & Record<string, IUniform>;
  lampUniforms: Record<string, IUniform>;
  treeStep: number;
  anisotropy: number;
  textureSize: number;
}

// x = spring blossom, y = autumn colour, z = frost. Summer uses the original
// survey colours. December wraps continuously into January during the tour.
export function seasonalPalette(month: number, year: number, target = new Vector3()) {
  if (year <= present) return target.set(0, 0, 0);
  const peak = (distance: number, width: number) => {
    const t = Math.max(0, 1 - distance / width);
    return t * t * (3 - 2 * t);
  };
  return target.set(peak(Math.abs(month - 4.4), 1.8), peak(Math.abs(month - 10.3), 2), peak(Math.min(month - 1, 13 - month), 2.4));
}

const themes = ["day", "night"] as const;
/**
Up close, a second texture covers just the visible blocks at about half a metre per pixel. The towns share it, because only one is looked at.
*/
export interface Closeup {
  textures: Partial<Record<Theme, CanvasTexture<HTMLCanvasElement>>>;
  painted: Record<Theme, boolean>;
  patch: Patch;
  owner?: object;
}
export const createCloseup = (): Closeup => ({ textures: {}, painted: { day: false, night: false }, patch: { x: 0, y: 0, width: 1000, depth: 1000 } });

/**
One town: its ground, houses, streets and trees, standing at its place on the shared map.
*/
export function createTown(city: City, { uniforms, lampUniforms, treeStep, anisotropy, textureSize }: Shared, closeup: Closeup, atlas: Atlas) {
  const [left, north, up] = city.offset;
  const ground = createGround(city, anisotropy);
  // Two metres per pixel are enough from afar. Smaller towns get by with a smaller picture.
  const size = Math.min(textureSize, Math.max(city.width, city.depth) < 6000 ? 2048 : 4096);
  const gloss = ground.gloss(2048);
  const day = ground.paint("day", size);
  let dark: typeof day | undefined;
  for (const theme of themes) closeup.textures[theme] ??= ground.paint(theme, 2048, closeup.patch);

  const nowhere = new DataTexture(new Uint8Array(2), 1, 1, RGFormat);
  nowhere.needsUpdate = true;
  const pastUniforms = { uYear: uniforms.uYear, uLand: { value: nowhere } };
  const palette = new Vector3();
  const uPalette = {
    get value() { return seasonalPalette(uniforms.uSeason.value, uniforms.uYear.value, palette); },
  };
  const townUniforms = { ...uniforms, uPalette };
  const soilUniforms = {
    uPalette,
    uDetail: { value: closeup.textures.day },
    uDetailNight: { value: closeup.textures.night },
    uMapNight: { value: day },
    uPatch: { value: new Vector3(0, 0, 0) },
    uNight: uniforms.uNight,
    ...pastUniforms,
  };
  const soil = new MeshStandardMaterial({ map: day, roughnessMap: gloss, roughness: 1 });
  soil.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, soilUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = vec2(position.x, -position.z);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vGround;\nuniform sampler2D uDetail;\nuniform sampler2D uDetailNight;\nuniform sampler2D uMapNight;\nuniform float uNight;\nuniform vec3 uPatch;\nuniform vec3 uPalette;\n${wilderness}`)
      .replace(
        "#include <map_fragment>",
        `vec3 turf = texture2D(map, vMapUv).rgb;
        vec3 soil = mix(turf, texture2D(uMapNight, vMapUv).rgb, uNight);
        if (uPatch.z > 0.0) {
          vec2 spot = (vGround - uPatch.xy) / uPatch.z;
          vec3 nearTurf = texture2D(uDetail, spot + 0.5).rgb;
          vec3 near = mix(nearTurf, texture2D(uDetailNight, spot + 0.5).rgb, uNight);
          float edge = smoothstep(0.42, 0.49, max(abs(spot.x), abs(spot.y)));
          soil = mix(near, soil, edge);
          turf = mix(nearTurf, turf, edge);
        }
        // Use the day palette to identify vegetation even after dark. Leave
        // water, paved surfaces and painted court lines in their own colours.
        float green = smoothstep(0.01, 0.06, turf.g - turf.b) * smoothstep(-0.15, 0.0, turf.g - turf.r);
        float nearFlowers = 1.0 - smoothstep(0.08, 0.25, length(fwidth(vGround)));
        if (green > 0.0) {
          soil *= mix(vec3(1.0), vec3(1.38, 0.91, 0.68), green * uPalette.y);
          soil *= mix(vec3(1.0), vec3(1.06, 1.16, 1.02), green * uPalette.x);
          vec3 frost = mix(vec3(0.70, 0.77, 0.83), vec3(0.04, 0.065, 0.11), uNight);
          soil = mix(soil, frost, green * uPalette.z * 0.85);
          if (nearFlowers * uPalette.x > 0.0) {
            vec2 field = vGround * 1.4;
            float seed = fract(sin(dot(floor(field), vec2(15.7, 86.9))) * 4173.83);
            vec2 centre = 0.2 + 0.6 * fract(seed * vec2(7.5, 37.0));
            float flower = 1.0 - smoothstep(0.045, 0.17, length(fract(field) - centre));
            vec3 petals = mix(vec3(0.99, 0.66, 0.08), vec3(1.0, 0.86, 0.87), step(0.7, seed));
            soil = mix(soil, petals, flower * green * nearFlowers * uPalette.x * step(0.5, seed) * (1.0 - uNight));
          }
        }
        // Moss and needles where the forest still stood.
        float speckle = fract(sin(dot(floor(vGround / 3.0), vec2(12.9898, 78.233))) * 43758.5453);
        vec3 moss = mix(vec3(0.045, 0.075, 0.035), vec3(0.09, 0.10, 0.045), speckle) * mix(1.0, 0.25, uNight);
        vec3 grass = mix(vec3(0.17, 0.27, 0.075), vec3(0.21, 0.31, 0.10), speckle) * mix(1.0, 0.25, uNight);
        diffuseColor.rgb *= mix(mix(soil, grass, meadow(vMapUv)), moss, wild(vMapUv));`,
      );
  };
  const shops = new Set(atlas.places.flatMap(({ building, category }) =>
    building !== undefined && ["shop", "grocery", "food"].includes(category) ? [building] : []));
  let seats: ReturnType<typeof createBenches> | undefined;
  let houses = buildings(city, townUniforms, shops);
  let years: Uint16Array | undefined;
  const streets = roads(city, lampUniforms, pastUniforms);
  const makeForest = () => trees(city, treeStep, townUniforms);
  let forest = makeForest();
  const group = new Group();
  group.position.set(left, up, -north);
  const land = terrain(city, soil);
  group.add(land, plinth(city), houses.mesh, streets.mesh, streets.lamps, forest);

  function replaceForest() {
    group.remove(forest);
    forest.traverse((object) => {
      if (!(object instanceof InstancedMesh)) return;
      object.dispose();
      object.geometry.dispose();
      for (const material of [object.material].flat()) material.dispose();
    });
    forest = makeForest();
    group.add(forest);
  }

  return {
    city,
    land,
    get houses() { return houses; },
    setTreeStep(step: number) {
      treeStep = step;
      replaceForest();
    },
    group,
    get forest() { return forest; },
    setYears(values: Uint16Array) {
      years = values;
      houses.setYears(values);
    },
    refine() {
      const previous = houses.mesh;
      houses = buildings(city, townUniforms, shops);
      if (years) houses.setYears(years);
      group.remove(previous);
      previous.geometry.dispose();
      previous.customDepthMaterial?.dispose();
      for (const material of [previous.material].flat()) material.dispose();
      group.add(houses.mesh);
      replaceForest();
    },
    /**
    Tints buildings by number and fades the others.
    */
    highlight: (colors: Map<number, Color>, dim: number) => houses.highlight(colors, dim),
    setLand(texture: DataTexture) {
      pastUniforms.uLand.value.dispose();
      pastUniforms.uLand.value = texture;
    },
    setNight(night: number) {
      if (!dark && night > 0) soilUniforms.uMapNight.value = dark = ground.paint("night", size / 2);
      streets.setNight(night);
    },
    /**
    Paints the blocks around a spot of the shared map, or lets go of the close-up when the camera is far or elsewhere.
    */
    focus(spot: { x: number; y: number; distance: number } | undefined) {
      if (spot && spot.distance < 700 && uniforms.uYear.value > present && atlas.benches.length) {
        if (!seats) {
          seats = createBenches(city, atlas.benches);
          group.add(seats.mesh);
        }
        seats.mesh.visible = true;
        seats.show(spot.x, spot.y);
      } else if (seats) seats.mesh.visible = false;
      const at = soilUniforms.uPatch.value;
      if (!spot || spot.distance > 2200) {
        at.z = 0;
        return;
      }
      const { patch, painted, textures } = closeup;
      const [x, y] = [spot.x - left, spot.y - north];
      const width = Math.max(500, spot.distance * 1.9);
      const moved = Math.abs(width / patch.width - 1) >= 0.3 || Math.hypot(x - patch.x, y - patch.y) >= patch.width * 0.15;
      if (moved || !at.z || closeup.owner !== city) {
        Object.assign(patch, { x, y, width, depth: width });
        Object.assign(painted, { day: false, night: false });
        closeup.owner = city;
        at.set(x, y, width);
      }
      const needed = { day: uniforms.uNight.value < 1, night: uniforms.uNight.value > 0 };
      for (const theme of themes) {
        if (!needed[theme] || painted[theme]) continue;
        ground.paint(theme, 2048, patch, textures[theme]);
        painted[theme] = true;
      }
    },
    dispose() {
      if (closeup.owner === city) closeup.owner = undefined;
      group.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        if (object instanceof InstancedMesh) object.dispose();
        object.customDepthMaterial?.dispose();
        object.geometry.dispose();
        for (const material of [object.material].flat()) material.dispose();
      });
      streets.lamps.geometry.dispose();
      for (const material of [streets.lamps.material].flat()) material.dispose();
      for (const texture of [gloss, day, dark, pastUniforms.uLand.value]) texture?.dispose();
    },
  };
}
export type Town = ReturnType<typeof createTown>;
