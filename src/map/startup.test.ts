import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { decodeCity, refineCity } from "./city";

function unpack(file: string) {
  const packed = readFileSync(new URL(`../data/${file}.bin`, import.meta.url));
  return Uint8Array.from(gunzipSync(packed)).buffer;
}

it("keeps every house in place and reconstructs the original model after streaming the details", () => {
  const initial = decodeCity(unpack("landscape"));
  const original = decodeCity(unpack("towns/geretsried"));
  const equal = (name: string) => {
    const bytes = (data: ArrayBufferView) => Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    return bytes(initial.section(name)).equals(bytes(original.section(name)));
  };
  expect(initial.streets).toEqual(original.streets);
  expect(initial.section("buildingCounts").length).toBe(original.section("buildingCounts").length);
  for (const name of ["buildingOrigins", "buildingLooks", "heights", "cells", "roadPoints", "roads", "areaPoints", "areaRings", "edge", "rim"]) {
    expect(equal(name), name).toBe(true);
  }
  expect(initial.section("buildingVertices").length).toBeLessThan(original.section("buildingVertices").length);
  refineCity(initial, unpack("details"));
  for (const name of ["buildingIndices", "buildingCounts", "buildingVertices", "trees", "treeChunks"]) {
    expect(equal(name), name).toBe(true);
  }
});
