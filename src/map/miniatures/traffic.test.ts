import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Color, InstancedMesh, Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";
import { decodeCity } from "../city";
import { firstAtlas } from "../towns";
import { createWorld } from "../world";
import { createTraffic, indicatorSide } from "./traffic";
import type { Frame } from "./types";

it("queues cars, lets them cross in turn and clears the road for the fire engine", () => {
  const world = createWorld();
  const raw = readFileSync(new URL("../../data/towns/geretsried.bin", import.meta.url));
  const city = decodeCity(Uint8Array.from(gunzipSync(raw)).buffer);
  world.add(city);
  const traffic = createTraffic(world);
  traffic.add?.(city, firstAtlas);
  const view = { x: 495.8, y: 50.6, distance: 125, heading: 35, tilt: 47 };
  const frame: Frame = { view, hour: 12, seconds: 43200, date: new Date(), night: 0, saver: false, reduced: false, buses: [] };
  function vehicles(after: number, emergency?: Frame["emergency"]) {
    traffic.update({ ...frame, seconds: frame.seconds + after, emergency });
    return traffic.group.children.flatMap(mesh => {
      if (!(mesh instanceof InstancedMesh) || !["car", "truck", "van"].includes(mesh.name)) return [];
      return Array.from({ length: mesh.count }, (_, i) => {
        const pose = new Matrix4();
        mesh.getMatrixAt(i, pose);
        return new Vector3().setFromMatrixPosition(pose);
      });
    }).filter(p => Math.hypot(p.x - view.x, p.z + view.y) < 24);
  }
  const stopped = vehicles(0);
  expect(traffic.group.getObjectByName("post")).toMatchObject({ count: 4 });
  expect(stopped).toHaveLength(4);
  expect(vehicles(3)).toEqual(stopped);
  expect(vehicles(8)).not.toEqual(stopped);
  expect(vehicles(0, view)).not.toEqual(stopped);
  expect(vehicles(0)).toEqual(stopped);

  function amberLights(after: number) {
    const cars = vehicles(after, view);
    const color = new Color(), pose = new Matrix4(), lamp = new Vector3();
    const counts = cars.map(() => 0);
    for (const mesh of traffic.group.children) {
      if (!(mesh instanceof InstancedMesh) || mesh.name !== "lights") continue;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getColorAt(i, color);
        if (color.getHex() !== 0xffaf0c) continue;
        mesh.getMatrixAt(i, pose);
        lamp.setFromMatrixPosition(pose);
        const car = cars.findIndex(p => p.distanceTo(lamp) < 4.3);
        if (car >= 0) counts[car]++;
      }
    }
    return counts;
  }
  expect(amberLights(0.5)).toEqual([4, 4, 4, 4]);
  expect(amberLights(0)).toEqual([0, 0, 0, 0]);
  traffic.remove?.(city);
  expect(traffic.update(frame)).toBe(false);
});

it("signals on the approaching side of a bend in either direction and cancels after the turn", () => {
  const points = [
    { x: 0, y: 0, at: 0 }, { x: 40, y: 0, at: 40 }, { x: 70, y: 40, at: 90 },
  ].map(p => ({ ...p, width: 6, kind: 1 }));
  const road = { points, length: 90 };
  expect(indicatorSide(road, 10, 1)).toBe(0);
  expect(indicatorSide(road, 24, 1)).toBe(-1);
  expect(indicatorSide(road, 40, 1)).toBe(-1);
  expect(indicatorSide(road, 48, 1)).toBe(0);
  expect(indicatorSide(road, 55, -1)).toBe(1);
  expect(indicatorSide(road, 32, -1)).toBe(0);
});
