/*
Reads data/history.bin, written by tools/history.py. Same map space as city.ts.
*/

export interface Past {
  columns: number;
  rows: number;
  /**
  When each of today's buildings appeared, in the order of city.bin.
  */
  years: Uint16Array;
  /**
  Two years per patch of land, counted from 1900: when its forest was cleared, and when its meadow was built on. Zero means never.
  */
  land: Uint8Array;
  /**
  Felled trees in columns: x and y in half metres, height, year.
  */
  trees: Int16Array;
  /**
  Vanished buildings in columns: x and y in half metres, length, width, angle in thousandths, kind, first and last year.
  */
  buildings: Int16Array;
}
/**
Later than every year in the data, so everything of today stands.
*/
export const present = 2026;

export function decodePast(buffer: ArrayBuffer): Past {
  const length = new DataView(buffer).getUint32(0, true);
  const header: { columns: number; rows: number; sections: Record<string, [offset: number, size: number]> } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 4, length)),
  );
  const start = (name: string) => 4 + length + header.sections[name][0];
  const size = (name: string) => header.sections[name][1];
  return {
    columns: header.columns,
    rows: header.rows,
    years: new Uint16Array(buffer, start("years"), size("years")),
    land: new Uint8Array(buffer, start("land"), size("land")),
    trees: new Int16Array(buffer, start("trees"), size("trees")),
    buildings: new Int16Array(buffer, start("past"), size("past")),
  };
}

export async function loadPast(url: string, signal: AbortSignal): Promise<Past> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`History data: ${response.status}`);
  return decodePast(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

/*
Residents of the municipality, from the table in the German Wikipedia article.
*/
const census = [
  [1950, 3236],
  [1961, 7341],
  [1970, 16222],
  [1991, 21924],
  [2002, 23332],
  [2015, 24392],
  [2024, 25997],
];
/**
Residents in a year, estimated between two counts. The municipality exists since 1950.
*/
export function residents(year: number) {
  if (year < census[0][0]) return undefined;
  const next = census.findIndex(([counted]) => counted > year);
  if (next === -1) return Math.round(census[census.length - 1][1] / 100) * 100;
  const [[from, low], [to, high]] = [census[next - 1], census[next]];
  return Math.round((low + ((high - low) * (year - from)) / (to - from)) / 100) * 100;
}
