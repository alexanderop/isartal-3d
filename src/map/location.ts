import { computed, onScopeDispose, ref, shallowRef } from "vue";
import type { City } from "./city";
import { tr } from "./locale";
import type { Place } from "./places";
import type { CityScene } from "./scene";
import { distanceTo, homeOf, towns } from "./towns";

type Point = { x: number; y: number };

/**
 * Local quadratic fit to tools/town.py's to_utm(lon, lat) minus ORIGIN.
 * Least squares on a 0.01° grid extending 0.24° each way from the town.
 * Maximum grid error is 12 cm. Never extrapolate it to a distant visitor.
 */
export function onMap(latitude: number, longitude: number): Point | undefined {
  const u = longitude - 11.46;
  const v = latitude - 47.87;
  if (Math.abs(u) > 0.24 || Math.abs(v) > 0.24) return;
  return {
    x: -300.108 + 74775.642 * u - 3540.869 * v - 2.791 * u * u - 28.202 * v * v - 1440.888 * u * v,
    y: -248.911 + 2382.442 * u + 111133.128 * v + 484.745 * u * u + 7.935 * v * v - 8.298 * u * v,
  };
}

/** For visitors outside the valley, compare great-circle distances to the town centres. */
export function nearestTown(latitude: number, longitude: number) {
  const rad = Math.PI / 180;
  const distance = (town: typeof towns[number]) => {
    const { x, y } = homeOf(town, false);
    // Invert the linear part of the local projection for the town centres.
    const east = x + 300.108;
    const north = y + 248.911;
    const determinant = 74775.642 * 111133.128 + 3540.869 * 2382.442;
    const lat = 47.87 + (74775.642 * north - 2382.442 * east) / determinant;
    const lon = 11.46 + (111133.128 * east + 3540.869 * north) / determinant;
    return Math.sin((latitude - lat) * rad / 2) ** 2 +
      Math.cos(latitude * rad) * Math.cos(lat * rad) * Math.sin((longitude - lon) * rad / 2) ** 2;
  };
  return towns.toSorted((a, b) => distance(a) - distance(b))[0];
}

export function useLocation(load: (key: string) => Promise<City | undefined>, focus: (town: string, point: Point) => void) {
  const position = shallowRef<Point>();
  const pending = ref(false);
  const sortByDistance = ref(false);
  const outside = ref("");
  const failure = ref<"denied" | "unavailable">();
  const notice = computed(() => {
    if (pending.value) return tr("Finding your location…", "Standort wird ermittelt…");
    if (outside.value) return tr(`You're outside the map. The nearest town is ${outside.value}.`, `Du bist außerhalb der Karte. Der nächste Ort ist ${outside.value}.`);
    if (failure.value === "denied") return tr("Location access is blocked. Allow it in your browser to try again.", "Standortzugriff blockiert. Erlaube den Zugriff im Browser.");
    if (failure.value) return tr("Location unavailable. Please try again.", "Standort nicht verfügbar. Bitte erneut versuchen.");
    return "";
  });
  let active = true;
  onScopeDispose(() => { active = false; });
  function clearNotice() {
    failure.value = undefined;
    outside.value = "";
  }
  async function locate() {
    if (pending.value) return;
    clearNotice();
    if (position.value) {
      position.value = undefined;
      sortByDistance.value = false;
      return;
    }
    pending.value = true;
    try {
      // One explicit fix. Neither the coordinates nor the distances enter a link, request or storage.
      const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 12000, enableHighAccuracy: true }),
      );
      if (!active) return;
      const point = onMap(coords.latitude, coords.longitude);
      if (point) {
        for (const town of towns) {
          if (distanceTo(town, point.x, point.y) > 0) continue;
          const city = await load(town.key);
          if (!active) return;
          if (!city) {
            failure.value = "unavailable";
            return;
          }
          if (!city.covers(point.x - city.offset[0], point.y - city.offset[1])) continue;
          position.value = point;
          sortByDistance.value = true;
          focus(town.key, point);
          return;
        }
      }
      outside.value = nearestTown(coords.latitude, coords.longitude).name;
    } catch (error) {
      failure.value = error && typeof error === "object" && "code" in error && error.code === 1 ? "denied" : "unavailable";
    } finally {
      pending.value = false;
    }
  }
  function distanceFromMe(place: Point) {
    const me = position.value;
    return me ? Math.hypot(place.x - me.x, place.y - me.y) : 0;
  }
  function byDistance(list: Place[]) {
    return sortByDistance.value ? list.toSorted((a, b) => distanceFromMe(a) - distanceFromMe(b)) : list;
  }
  function projectLocation(view: CityScene, dot: HTMLElement | null) {
    if (!dot || !position.value) return;
    const point = view.project(position.value.x, position.value.y, 0);
    dot.hidden = !point.visible;
    dot.style.transform = `translate(${point.x}px, ${point.y}px)`;
  }
  return { position, pending, notice, clearNotice, locate, sortByDistance, distanceFromMe, byDistance, projectLocation };
}
