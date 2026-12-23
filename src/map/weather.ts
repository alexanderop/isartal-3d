import { computed, ref, shallowRef, watch } from "vue";
import { tr } from "./locale";
import type { Place } from "./places";

type Conditions = "clear" | "clouds" | "fog" | "rain" | "snow";
export interface Weather {
  temperature: number;
  conditions: Conditions;
  clouds: number;
}

export function readWeather(data: unknown): Weather | undefined {
  if (!data || typeof data !== "object" || !("current" in data)) return;
  const current = data.current;
  if (!current || typeof current !== "object" || !("temperature_2m" in current) || !("weather_code" in current) || !("cloud_cover" in current)) return;
  const { temperature_2m: temperature, weather_code: code, cloud_cover: cover } = current;
  if (typeof temperature !== "number" || !Number.isFinite(temperature) || Math.abs(temperature) > 90) return;
  if (typeof cover !== "number" || !(cover >= 0 && cover <= 100) || typeof code !== "number") return;
  // WMO codes from https://open-meteo.com/en/docs
  let conditions: Conditions;
  if ([0, 1, 2, 3].includes(code)) conditions = code < 2 ? "clear" : "clouds";
  else if ([45, 48].includes(code)) conditions = "fog";
  else if ([71, 73, 75, 77, 85, 86].includes(code)) conditions = "snow";
  else if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 97, 99].includes(code)) conditions = "rain";
  else return;
  return { temperature, conditions, clouds: cover / 100 };
}

export function weatherLabel(weather: Weather) {
  const name = {
    clear: tr("Clear", "Klar"),
    clouds: tr("Cloudy", "Bewölkt"),
    rain: tr("Rain", "Regen"),
    snow: tr("Snow", "Schnee"),
    fog: tr("Fog", "Nebel"),
  };
  return `${name[weather.conditions]} · ${Math.round(weather.temperature)} °C`;
}

/** Use the public town hall, never a visitor or camera position. */
export function useWeather(active: () => boolean, places: () => Place[]) {
  const enabled = ref(false);
  const weather = shallowRef<Weather>();
  const failed = ref(false);
  const station = computed(() => {
    if (!active() || !enabled.value) return;
    return places().find(place => place.kind === "Town hall" && place.name.startsWith("Rathaus")) ?? places()[0];
  });
  watch(station, (site, _, cleanup) => {
    weather.value = undefined;
    failed.value = false;
    if (!site) return;
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", site.lat.toFixed(2));
    url.searchParams.set("longitude", site.lon.toFixed(2));
    url.searchParams.set("current", "temperature_2m,weather_code,cloud_cover");
    let cancelled = false;
    let controller: AbortController;
    async function refresh() {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(url, { signal: controller.signal, referrerPolicy: "no-referrer", credentials: "omit" });
        const report = response.ok ? readWeather(await response.json()) : undefined;
        if (cancelled || site !== station.value) return;
        weather.value = report;
        failed.value = !report;
      } catch {
        if (cancelled || site !== station.value) return;
        weather.value = undefined;
        failed.value = true;
      } finally {
        clearTimeout(timeout);
      }
    }
    void refresh();
    const timer = setInterval(refresh, 15 * 60_000);
    cleanup(() => {
      cancelled = true;
      clearInterval(timer);
      controller.abort();
    });
  });
  return { enabled, weather, failed };
}
