import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { decodeCity, type City, type Header } from "../src/map/city.ts";
import towns from "../src/data/towns.json" with { type: "json" };

/** Distant terrain uses the town format with a coarser grid and no 3D objects.
 * Keep the original edge for clipping and the original offset for replacement. */
export function landscape(city: City) {
  const step = city.step * 5;
  const columns = Math.ceil(city.width / step) + 1;
  const rows = Math.ceil(city.depth / step) + 1;
  const heights = new Int16Array(rows * columns);
  for (let j = 0; j < rows; j++) {
    let previous = 0;
    for (let i = 0; i < columns; i++) {
      const z = Math.round(city.heightAt((i - (columns - 1) / 2) * step, (j - (rows - 1) / 2) * step) * 10);
      heights[j * columns + i] = z - previous;
      previous = z;
    }
  }

  const { unit, areas, offset, edgeEnds, chunk } = city;
  const header: Header = { step, columns, rows, unit, areas, offset, edgeEnds, chunk, streets: [], marks: [], sections: {} };
  const sections = {
    heights,
    cells: new Uint8Array(Math.ceil((rows - 1) * (columns - 1) / 8)).fill(255),
    rim: new Int16Array(),
    edge: city.section("edge"),
    areaRings: city.section("areaRings"),
    areaPoints: city.section("areaPoints"),
    roads: city.section("roads"),
    roadPoints: city.section("roadPoints"),
    buildingOrigins: city.section("buildingOrigins"),
  };
  const parts: Buffer[] = [];
  let length = 0;
  for (const [name, values] of Object.entries(sections)) {
    const data = Buffer.alloc(Math.ceil(values.byteLength / 4) * 4);
    data.set(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
    header.sections[name] = [length, values.length, values instanceof Int16Array ? "i2" : values instanceof Uint16Array ? "u2" : "u1"];
    parts.push(data);
    length += data.length;
  }
  const json = Buffer.from(JSON.stringify(header));
  const head = Buffer.alloc(4 + Math.ceil(json.length / 4) * 4, " ");
  head.writeUInt32LE(head.length - 4);
  head.set(json, 4);
  return gzipSync(Buffer.concat([head, ...parts]));
}

export function buildValley() {
  mkdirSync(".cache/valley", { recursive: true });
  for (const { key } of towns) {
    const path = `src/data/towns/${key}.bin`;
    if (!existsSync(path)) continue;
    const city = decodeCity(Uint8Array.from(gunzipSync(readFileSync(path))).buffer);
    writeFileSync(`.cache/valley/distant-${key}.bin`, landscape(city));
  }
}
