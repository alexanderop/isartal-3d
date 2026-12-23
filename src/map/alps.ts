/*
Reads data/alps.bin, written by tools/alps.py. Same map space as city.ts.
*/

export type Peak = [name: string, metres: number, x: number, y: number, z: number];
interface Header {
  columns: number;
  rows: number;
  step: number;
  left: number;
  south: number;
  /**
  Metres above sea level at z = 0.
  */
  base: number;
  peaks: Peak[];
}
export interface Alps extends Header {
  heights: Int16Array;
}
/**
Twenty kilometres of air flatten a mountain more than the eye expects, so they stand taller than life.
*/
export const lift = 1.7;

function decodeAlps(buffer: ArrayBuffer): Alps {
  const length = new DataView(buffer).getUint32(0, true);
  const header: Header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const heights = Int16Array.from(new Int16Array(buffer, 4 + length));
  for (let n = 0; n < heights.length; n++) if (n % header.columns) heights[n] += heights[n - 1];
  return { ...header, heights };
}

export async function loadAlps(url: string, signal: AbortSignal): Promise<Alps> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`Alps data: ${response.status}`);
  return decodeAlps(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
