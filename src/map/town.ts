import { DataTexture, Group, InstancedMesh, Mesh, MeshStandardMaterial, RGFormat, Vector3, type CanvasTexture, type Color, type IUniform } from "three";
import { present } from "./history";
import { createBenches } from "./life";
import type { Atlas } from "./places";
import type { City } from "./city";
import { createGround, type Patch, type Theme } from "./ground";
import { buildings, plinth, roads, terrain, trees, wilderness } from "./meshes";

export interface Shared {
  uniforms: Record<"uNight" | "uDim" | "uRise" | "uYear", IUniform<number>> & Record<string, IUniform>;
  lampUniforms: Record<string, IUniform>;
  treeStep: number;
  anisotropy: number;
  textureSize: number;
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
  const soilUniforms = {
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
      .replace("#include <common>", `#include <common>\nvarying vec2 vGround;\nuniform sampler2D uDetail;\nuniform sampler2D uDetailNight;\nuniform sampler2D uMapNight;\nuniform float uNight;\nuniform vec3 uPatch;\n${wilderness}`)
      .replace(
        "#include <map_fragment>",
        `vec3 soil = mix(texture2D(map, vMapUv).rgb, texture2D(uMapNight, vMapUv).rgb, uNight);
        if (uPatch.z > 0.0) {
          vec2 spot = (vGround - uPatch.xy) / uPatch.z;
          vec3 near = mix(texture2D(uDetail, spot + 0.5).rgb, texture2D(uDetailNight, spot + 0.5).rgb, uNight);
          soil = mix(near, soil, smoothstep(0.42, 0.49, max(abs(spot.x), abs(spot.y))));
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
  let houses = buildings(city, uniforms, shops);
  let years: Uint16Array | undefined;
  const streets = roads(city, lampUniforms, pastUniforms);
  const makeForest = () => trees(city, treeStep, uniforms);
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
      houses = buildings(city, uniforms, shops);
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
