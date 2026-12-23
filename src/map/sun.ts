const place = { lat: 47.862, lon: 11.473 };
const rad = Math.PI / 180;
const hour = 3_600_000;

export interface Sun {
  /**
  Degrees above the horizon.
  */
  altitude: number;
  /**
  Compass direction in degrees.
  */
  azimuth: number;
}

/**
Where the sun stands over Geretsried, to about a tenth of a degree (Astronomical Almanac, low precision).
*/
export function sunAt(date: Date): Sun {
  const days = date.getTime() / 86_400_000 - 10957.5;
  const mean = (357.528 + 0.9856003 * days) * rad;
  const ecliptic = (280.46 + 0.9856474 * days + 1.915 * Math.sin(mean) + 0.02 * Math.sin(2 * mean)) * rad;
  const tilt = (23.439 - 0.0000004 * days) * rad;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
  const turn = (280.46062 + 360.98564737 * days + place.lon) * rad - ascension;
  const lat = place.lat * rad;
  const altitude = Math.asin(Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(turn));
  const azimuth = Math.atan2(-Math.sin(turn), Math.tan(declination) * Math.cos(lat) - Math.sin(lat) * Math.cos(turn));
  return { altitude: altitude / rad, azimuth: (azimuth / rad + 360) % 360 };
}

const berlin = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
Hours since midnight on a clock in Geretsried, wherever the visitor is.
*/
export function localHour(date: Date) {
  const [hours, minutes] = berlin.format(date).split(":").map(Number);
  return hours + minutes / 60;
}

/** On a clock-change day, the target can have a different UTC offset from the reference. */
export function atHour(day: Date, hours: number) {
  const midnight = day.getTime() - day.getSeconds() * 1000 - day.getMilliseconds() - localHour(day) * hour;
  const guess = new Date(midnight + Math.round(hours * hour));
  const minute = Math.floor(Math.round(hours * hour) / 60_000);
  const difference = minute - Math.round(localHour(guess) * 60);
  const correction = ((difference + 2160) % 1440) - 720;
  if (!correction) return guess;
  const adjusted = new Date(guess.getTime() + correction * 60_000);
  // A spring-forward gap has no matching instant. Prefer the later of the two.
  return Math.round(localHour(adjusted) * 60) === minute || adjusted > guess ? adjusted : guess;
}
export function clock(hours: number) {
  const minutes = Math.round(hours * 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
Local hours of sunrise and sunset, to the minute.
*/
export function daylight(day: Date) {
  const up = Array.from({ length: 1440 }, (_, minute) => minute / 60).filter((h) => sunAt(atHour(day, h)).altitude > -0.833);
  return { rise: up[0], set: up[up.length - 1] };
}
