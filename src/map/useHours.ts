import { computed, ref, shallowRef, watch, type Ref } from "vue";
import { language, tr } from "./locale";
import type { Place } from "./places";

type Parser = typeof import("./opening");
type Status = ReturnType<Parser["openingAt"]>;

export function useHours(day: Ref<Date>, hour: Ref<number>, needed: () => boolean) {
  const parser = shallowRef<Parser>();
  const failed = ref(false);
  const openOnly = ref(false);
  watch(() => needed() || openOnly.value, async (active) => {
    if (!active || parser.value) return;
    failed.value = false;
    try {
      parser.value = await import("./opening");
    } catch {
      failed.value = true;
    }
  });

  // Search results, counts and pins reuse one evaluation per rule per map minute.
  const minute = computed(() => Math.floor(hour.value * 60 + 1e-7));
  const lookup = computed(() => {
    const engine = parser.value;
    const time = engine?.mapTime(day.value, minute.value);
    const cache = new Map<string, Status>();
    return (place: Place): Status => {
      if (!place.hours) return { open: false, text: tr("No opening hours listed", "Keine Öffnungszeiten angegeben") };
      if (!engine || !time) return { open: false, text: failed.value ? tr("Hours unavailable", "Öffnungszeiten nicht verfügbar") : tr("Checking hours…", "Öffnungszeiten werden geprüft…") };
      const key = language.value + place.hours;
      const result = cache.get(key) ?? engine.openingAt(place.hours, time);
      cache.set(key, result);
      return result;
    };
  });

  const statusOf = (place: Place) => lookup.value(place);
  const available = (places: Place[]) => openOnly.value ? places.filter(p => statusOf(p).open) : places;
  return { openOnly, statusOf, available, parser, failed };
}
