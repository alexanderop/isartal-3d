import { onScopeDispose, ref } from "vue";
import { useIntervalFn } from "@vueuse/core";
import { atHour, localHour } from "./sun";

// Match the continuously moving vehicles between clock ticks. Rounding down
// to whole seconds would move a bus back several metres every five seconds.
const preciseHour = (time: Date) => localHour(time) + (time.getSeconds() + time.getMilliseconds() / 1000) / 3600;
const berlinDay = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin" });

/** One clock for the light, timetable, opening hours and weather. */
export function useMapClock(paused: () => boolean, reduced: () => boolean, flightTime: number) {
  const today = ref(new Date());
  const hour = ref(preciseHour(today.value));
  const liveClock = ref(true);
  let glide = 0;
  let offset = 0;

  function tick() {
    const time = new Date(Date.now() + offset);
    if (berlinDay.format(time) !== berlinDay.format(today.value)) today.value = time;
    hour.value = preciseHour(time);
  }
  useIntervalFn(() => {
    if (!paused() && !glide) tick();
  }, 5000);

  function cancel() {
    cancelAnimationFrame(glide);
    glide = 0;
  }
  onScopeDispose(cancel);

  function setHour(value: number) {
    cancel();
    liveClock.value = false;
    offset = atHour(today.value, value).getTime() - Date.now();
    hour.value = value;
  }

  function returnToNow() {
    cancel();
    liveClock.value = true;
    offset = 0;
    tick();
  }

  /** Let the sun travel to another hour while the story camera flies. */
  function moveSun(to?: number) {
    const from = hour.value;
    cancel();
    if (to === undefined) returnToNow();
    else liveClock.value = false;
    const target = to ?? hour.value;
    if (reduced()) {
      hour.value = target;
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / (flightTime * 0.8)));
      hour.value = from + (target - from) * (1 - (1 - progress) ** 2);
      glide = progress < 1 ? requestAnimationFrame(step) : 0;
    };
    glide = requestAnimationFrame(step);
  }

  return { today, hour, liveClock, setHour, returnToNow, moveSun };
}
