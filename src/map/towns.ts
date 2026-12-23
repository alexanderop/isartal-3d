import areas from "../data/areas.json";
import list from "../data/towns.json";
import geretsried from "../data/towns/geretsried.json";
import { readAtlas, type Atlas } from "./places";
import { distanceToOutline, outlines } from "./overview";
import type { View } from "./scene";

type Area = [left: number, south: number, right: number, north: number];
interface Entry {
  key: string;
  name: string;
  nature?: boolean;
  home?: { wide: View; phone: View };
  landmarks?: string[];
}
export interface TownInfo extends Entry {
  /**
  The ground, houses and trees.
  */
  model: string;
  area: Area;
  atlas: () => Promise<Atlas>;
}

const models = import.meta.glob<string>("../data/towns/*.bin", { query: "?url", import: "default", eager: true });
const atlases = import.meta.glob<Parameters<typeof readAtlas>[1]>(["../data/towns/*.json", "!../data/towns/geretsried.json"], { import: "default" });
const rectangles: Record<string, number[] | undefined> = areas;

/**
Geretsried comes with the page, so its places can be searched before anything else has loaded.
*/
export const firstAtlas = readAtlas("geretsried", geretsried);

const entries: Entry[] = list;
/**
Towns from data/towns.json that tools/town.py has already built.
*/
export const towns: TownInfo[] = entries.flatMap((entry) => {
  const rectangle = rectangles[entry.key];
  const model = models[`../data/towns/${entry.key}.bin`];
  if (!rectangle || !model) return [];
  const [left, south, right, north] = rectangle;
  const load = atlases[`../data/towns/${entry.key}.json`];
  return { ...entry, model, area: [left, south, right, north], atlas: async () => (load ? readAtlas(entry.key, await load()) : firstAtlas) };
});
export const [first] = towns;

export const townOf = (id: string) => towns.find((town) => town !== first && id.startsWith(`${town.key}-`)) ?? first;

/**
Metres from a spot to the rectangle around a town.
*/
export function distanceTo({ area: [left, south, right, north] }: TownInfo, x: number, y: number) {
  return Math.hypot(Math.max(left - x, 0, x - right), Math.max(south - y, 0, y - north));
}

/**
The first look at a town: the hand-picked one, or an inland point with the Alps behind it.
*/
export function homeOf({ key, home, area: [left, south, right, north] }: TownInfo, phone: boolean): View {
  if (home) return phone ? home.phone : home.wide;
  const size = Math.max(right - left, north - south);
  const [x, y] = outlines[key].centre;
  return { x, y, distance: Math.min(size, 6800) * (phone ? 1.5 : 1.05), tilt: 48, heading: 195 };
}

/* Kinds worth naming from afar, best first. */
const notable = ["Town hall", "Museum", "Swimming pool", "Ice rink", "Library", "Church", "Fire station", "Restaurant"];
/**
Places that always show their name. The first five open the list.
*/
export function landmarksOf({ landmarks }: TownInfo, { places }: Atlas) {
  if (landmarks) return landmarks;
  if (places.length <= 5) return places.map(place => place.id);
  return notable.flatMap((kind) => places.filter((place) => place.kind === kind).slice(0, 2)).slice(0, 7).map((place) => place.id);
}

/**
Keep a buffer outside the loading radius so small pans across a boundary don't
repeatedly build and discard the same model. A ride needs its entire route.
*/
export function residentTowns(
  { x, y, distance }: Pick<View, "x" | "y" | "distance">,
  phone: boolean,
  loaded: ReadonlyMap<string, unknown>,
  current: string,
  route: string[],
) {
  const keep = new Set([current, ...route]);
  const limit = phone ? 2 : 3;
  const reach = Math.min(distance * 0.85 + 50, phone ? 700 : 1500 + distance * 0.15);
  const buffer = phone ? 1100 : 2200;
  const nearby = towns.filter(town => !keep.has(town.key) && distanceTo(town, x, y) < reach + buffer)
    .map(({ key }) => ({ key, away: distanceToOutline(key, x, y) }));
  for (const { key, away } of nearby.sort((a, b) => a.away - b.away)) {
    if (keep.size >= limit) break;
    if (away < reach + (loaded.has(key) ? buffer : 0)) keep.add(key);
  }
  return keep;
}
