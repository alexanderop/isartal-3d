import type { Group } from "three";
import type { Bus, Plan } from "../buses";
import type { City } from "../city";
import type { Atlas } from "../places";
import type { View } from "../scene";

export interface Frame {
  view: View;
  hour: number;
  /** Seconds since local midnight including fractions, from the map clock. */
  seconds: number;
  date: Date;
  night: number;
  saver: boolean;
  reduced: boolean;
  buses: Bus[];
  plan?: Plan;
  /** Optional visitor-triggered simulation with elapsed time in seconds. */
  action?: { id: string; elapsed: number };
  /** Set by the fire drill before the traffic update. */
  emergency?: { x: number; y: number };
  /** Optional tracking point for a visitor-triggered scene. */
  focus?: { x: number; y: number };
}

export interface Miniature {
  group: Group;
  add?(city: City, atlas: Atlas): void;
  remove?(city: City): void;
  /** Return true when nearby activity needs another frame. */
  update(frame: Frame): boolean;
}
