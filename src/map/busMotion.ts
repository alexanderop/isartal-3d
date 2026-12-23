type Point = { x: number; y: number };
export interface Approach {
  step: number;
  speeds: Float32Array;
  seconds: Float32Array;
  arrival: number;
  departure: number;
}

// Simulation assumptions in metres and seconds. Use the same profile when a
// visitor scrubs the clock backwards or opens a ride at an arbitrary time.
const acceleration = 1.35;
const deceleration = 1.8;
const lateral = 2.0;

/**
Precompute one leg per timetable pattern. Sample the curve, then work forwards
from rest and backwards from the next stop to see which speeds are reachable.
*/
export function approach(
  point: (metres: number) => Point,
  from: { metres: number; exact: number },
  to: { metres: number; minutes: number; arrival?: number },
): Approach {
  const distance = to.metres - from.metres;
  // Closely spaced stops suggest urban streets. These are estimates, not posted limits.
  const cruise = (distance < 650 ? 50 : distance < 1000 ? 60 : 80) / 3.6;
  const count = Math.max(2, Math.ceil(distance / 10));
  const step = distance / count;
  const speeds = new Float32Array(count + 1);
  const seconds = new Float32Array(count + 1);
  let a = point(from.metres);
  let b = point(from.metres + step);
  for (let i = 1; i < count; i++) {
    const c = point(from.metres + (i + 1) * step);
    // Difference of consecutive unit tangents ≈ distance / turn radius.
    const bend = Math.hypot(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y);
    const corner = lateral * step * step / Math.max(bend, 0.001);
    speeds[i] = Math.sqrt(Math.min(cruise ** 2, corner, speeds[i - 1] ** 2 + 2 * acceleration * step));
    a = b;
    b = c;
  }
  for (let i = count - 1; i > 0; i--) {
    speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i + 1] ** 2 + 2 * deceleration * step));
  }

  // GTFS often gives only a single minute for arrival and departure. Keep
  // explicit layovers and estimate a short boarding window at ordinary stops.
  const available = (to.minutes - from.exact) * 60;
  const dwell = Math.min(12, Math.max(6, available * 0.15));
  const target = to.arrival === undefined ? available - dwell : (to.arrival - from.exact) * 60;
  // Lower the cruising speed to fit the running time, retaining the acceleration
  // and braking ramps. When the timetable is impossible, depart late and let
  // subsequent legs recover the time. Never jump between simultaneous stops.
  let low = 0;
  let high = cruise;
  for (let pass = 0; pass < 10 && distance > 0; pass++) {
    const limit = (low + high) / 2;
    let time = 0;
    for (let i = 1; i <= count; i++) {
      time += 2 * step / (Math.min(limit, speeds[i - 1]) + Math.min(limit, speeds[i]));
    }
    if (time > target) low = limit;
    else high = limit;
  }
  let duration = 0;
  if (distance > 0) {
    for (let i = 1; i <= count; i++) {
      speeds[i] = Math.min(high, speeds[i]);
      duration += 2 * step / (speeds[i - 1] + speeds[i]);
      seconds[i] = duration;
    }
  }
  const arrival = from.exact + duration / 60;
  const departure = Math.max(to.minutes, arrival + 6 / 60);
  return { step, speeds, seconds, arrival, departure };
}

/** Distance and speed within the current constant-acceleration interval. */
export function travel({ seconds, speeds, step }: Approach, time: number) {
  let low = 0;
  let high = seconds.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (seconds[middle] <= time) low = middle;
    else high = middle;
  }
  const rate = (speeds[high] - speeds[low]) / (seconds[high] - seconds[low]);
  const elapsed = time - seconds[low];
  const speed = Math.max(0, speeds[low] + rate * elapsed);
  return { distance: low * step + (speeds[low] + speed) * elapsed / 2, speed, braking: rate < -0.1 };
}

/** Pause for the bus to settle, then slide the doors shut before pulling away. */
export function opening(secondsIn: number, secondsLeft: number) {
  const part = Math.max(0, Math.min(1, (Math.min(secondsIn, secondsLeft) - 0.5) / 1.2));
  return part * part * (3 - 2 * part);
}
