import type { World } from "../world";
import type { Miniature } from "./types";
import { createFire } from "./fire";
import { createTraffic } from "./traffic";
import { createPassengers } from "./passengers";
import { createMarket } from "./market";
import { createFarm } from "./farm";
import { createRiver } from "./river";
import { createSport } from "./sport";
import { createOutings } from "./outings";

export function createMiniatures(world: World): Miniature[] {
  return [
    // Traffic reads the engine position from the drill before choosing whether to yield.
    createFire(world),
    createTraffic(world),
    createPassengers(world),
    createMarket(world),
    createFarm(world),
    createRiver(world),
    createSport(world),
    createOutings(world),
  ];
}
