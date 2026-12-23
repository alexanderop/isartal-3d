import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { InstancedMesh } from "three";
import { expect, it } from "vitest";
import { createPlan, readTimetable } from "../buses";
import { decodeCity } from "../city";
import { createWorld } from "../world";
import { createPassengers } from "./passengers";
import type { Frame } from "./types";

const data = (file: string) => readFileSync(new URL("../../data/" + file, import.meta.url));
const timetable = readTimetable(JSON.parse(data("buses.json").toString()));
const day = new Date(timetable.first + 8 * 86400000 + 12 * 3600000);
const plan = createPlan(timetable, day);

function passengers() {
  const world = createWorld();
  world.add(decodeCity(Uint8Array.from(gunzipSync(data("towns/wolfratshausen.bin"))).buffer));
  const scene = createPassengers(world);
  const figures = scene.group.children.find(child => child instanceof InstancedMesh)!;
  return { scene, figures };
}

function frame(minute: number): Frame {
  return {
    view: { x: -2921, y: 4630, distance: 45, tilt: 49, heading: 110 },
    hour: minute / 60, seconds: minute * 60, night: 0, date: day,
    plan, buses: plan.buses(minute), saver: false, reduced: false,
  };
}

it("replays the transfer at the station and closes the bus doors before departure", () => {
  const { scene, figures } = passengers();
  function show(elapsed: number) {
    const state = frame(670);
    state.action = { id: "transfer", elapsed };
    state.saver = true;
    scene.update(state);
    const [coach, train] = state.buses;
    expect(coach.trip.line).toBe("X970");
    expect(train.trip.line).toBe("S7");
    expect(state.focus).toBeDefined();
    return { coach, focus: state.focus, count: figures.count };
  }
  const station = show(10);
  expect(station.count).toBeGreaterThan(0);
  expect(station.coach.doors).toBe(1);
  const boarded = show(29);
  expect(boarded.count).toBe(0);
  expect(boarded.coach.speed).toBe(0);
  const leaving = show(33);
  expect(leaving.coach.doors).toBe(0);
  expect(leaving.coach.y).toBeGreaterThan(station.coach.y);
  expect(show(10).focus).toEqual(station.focus);
});

it("boards a real service at its timed stop and clears waiting passengers in battery saver", () => {
  const { scene, figures } = passengers();
  const coach = plan.lines("wolfratshausen").find(line => line.name === "X970")!.trips[0].trip;
  const call = coach.calls.find(stop => stop.name === "Wolfratshausen")!;
  const state = frame(coach.start + call.approach!.arrival + 0.01);
  state.buses = state.buses.filter(bus => bus.trip === coach);
  expect(state.buses[0].stoppedAt).toBe(call.name);
  scene.update(state);
  expect(figures.count).toBeGreaterThan(0);
  state.saver = true;
  scene.update(state);
  expect(figures.count).toBe(0);
});

it("can stage the connection throughout a full service week", () => {
  const { scene } = passengers();
  for (let offset = 0; offset < 7; offset++) {
    const date = new Date(day.getTime() + offset * 86400000);
    const state: Frame = { ...frame(670), date, plan: createPlan(timetable, date), action: { id: "transfer", elapsed: 10 } };
    scene.update(state);
    expect(state.focus, date.toISOString()).toBeDefined();
  }
});
