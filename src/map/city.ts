/* Reads data/<town>.bin, written by tools/town.py.
 *
 * Each town counts metres from its own middle: x east, y north, z up from its lowest ground.
 * `offset` moves it onto the shared map, which starts in Geretsried. See world.ts.
 * The scene turns that into three.js space (x, z, -y). */

type Numbers = Uint8Array | Uint16Array | Int16Array;
/**
A named street: anchor point and direction.
*/
export type Street = [name: string, x: number, y: number, dx: number, dy: number];
/**
A pitch whose lines get painted: centre, angle in radians, length and width in metres.
*/
export type Mark = [sport: string, x: number, y: number, angle: number, length: number, width: number];
export interface Header {
  unit: number;
  edgeEnds?: number[];
  step: number;
  chunk: number;
  columns: number;
  rows: number;
  areas: string[];
  streets: Street[];
  marks: Mark[];
  offset?: [x: number, y: number, z: number];
  sections: Record<string, [offset: number, length: number, type: "u1" | "u2" | "i2"]>;
}
const arrays = { u1: Uint8Array, u2: Uint16Array, i2: Int16Array };

export interface City extends Omit<Header, "sections" | "offset"> {
  offset: [x: number, y: number, z: number];
  width: number;
  depth: number;
  section: (name: string) => Numbers;
  heightAt: (x: number, y: number) => number;
  /**
  Whether the model has ground here. `reach` also accepts spots that many cells away from it.
  */
  covers: (x: number, y: number, reach?: number) => boolean;
}

function readSections(buffer: ArrayBuffer) {
  const length = new DataView(buffer).getUint32(0, true);
  const parsed: Header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const { sections, ...header } = parsed;
  const section = (name: string) => {
    const [offset, size, type] = sections[name];
    return new arrays[type](buffer, 4 + length + offset, size);
  };
  return { header, section, sections };
}

export function decodeCity(buffer: ArrayBuffer): City {
  const { header, section } = readSections(buffer);
  const { columns, rows, step } = header;
  // Each row holds the step from its western neighbour.
  const heights = Int16Array.from(section("heights"));
  for (let n = 0; n < heights.length; n++) if (n % columns) heights[n] += heights[n - 1];
  const width = (columns - 1) * step;
  const depth = (rows - 1) * step;
  const cells = section("cells");
  const solid = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= columns - 1 || j >= rows - 1) return false;
    const cell = j * (columns - 1) + i;
    return Boolean((cells[cell >> 3] >> (cell & 7)) & 1);
  };
  const at = (i: number, j: number) => heights[j * columns + i] / 10;
  return {
    ...header,
    offset: header.offset ?? [0, 0, 0],
    covers(x, y, reach = 0) {
      const [i, j] = [Math.floor((x + width / 2) / step), Math.floor((y + depth / 2) / step)];
      for (let a = i - reach; a <= i + reach; a++) for (let b = j - reach; b <= j + reach; b++) if (solid(a, b)) return true;
      return false;
    },
    width,
    depth,
    section,
    // Follows the two triangles of each terrain cell, so roads and places sit on the rendered ground.
    heightAt(x, y) {
      const u = Math.min(columns - 1.001, Math.max(0, (x + width / 2) / step));
      const v = Math.min(rows - 1.001, Math.max(0, (y + depth / 2) / step));
      const i = Math.floor(u);
      const j = Math.floor(v);
      const s = u - i;
      const t = v - j;
      const b = at(i + 1, j);
      const c = at(i, j + 1);
      if (s + t <= 1) {
        const a = at(i, j);
        return a + s * (b - a) + t * (c - a);
      }
      const d = at(i + 1, j + 1);
      return d + (1 - s) * (c - d) + (1 - t) * (b - d);
    },
  };
}

type Progress = (loaded: number, total: number) => void;

async function download(url: string, signal: AbortSignal, progress?: Progress) {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`City data: ${response.status}`);
  const total = Number(response.headers.get("content-length"));
  let loaded = 0;
  const bytes = progress ? response.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      loaded += chunk.byteLength;
      progress(loaded, total);
      controller.enqueue(chunk);
    },
  })) : response.body;
  return new Response(bytes.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

export async function loadCity(url: string, signal: AbortSignal, progress?: Progress): Promise<City> {
  return decodeCity(await download(url, signal, progress));
}

/** Replace just the buildings and trees, preserving the shared city identity and terrain. */
export function refineCity(city: City, data: ArrayBuffer) {
  const { section, sections } = readSections(data);
  const original = city.section;
  city.section = (name) => sections[name] ? section(name) : original(name);
}

export async function loadDetails(url: string, signal: AbortSignal) {
  return download(url, signal);
}
