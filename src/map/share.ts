import { onScopeDispose, ref } from "vue";
import { createPlan, type Timetable, type Trip } from "./buses";
import { tr, type Language } from "./locale";
import { atHour, localHour } from "./sun";

interface Selection {
  town: string;
  lang: Language;
  place?: string;
  category?: string;
  open?: string;
  story?: string;
  ride?: string;
  at?: string;
}

// Trip keys are row numbers that can change with each monthly timetable.
const signature = (trip: Trip) => [trip.line, trip.start, trip.calls[0].name, trip.to].join("|");

export function rideLink(trip: Trip, day: Date, hour: number) {
  const minute = Math.floor(hour * 60);
  const at = atHour(day, minute / 60).getTime() + Math.round((hour * 60 - minute) * 60_000);
  return { ride: signature(trip), at: String(at) };
}

export function resolveRide(feed: Timetable, params: URLSearchParams) {
  const stamp = params.get("at") ?? "";
  const ride = params.get("ride");
  if (!ride || !/^\d{13}$/.test(stamp)) return;
  const day = new Date(Number(stamp));
  const hour = localHour(day) + day.getSeconds() / 3600 + day.getMilliseconds() / 3_600_000;
  const bus = createPlan(feed, day).buses(hour * 60).find(({ trip }) => signature(trip) === ride);
  return bus && { trip: bus.trip, hour, day };
}

export function shareLink(base: string, selection: Selection, preview: boolean) {
  // Start fresh so coordinates, free text and unrelated parameters never leave this browser.
  const link = new URL(preview ? `./${selection.town}-${selection.lang}.html` : "./", base);
  for (const [key, value] of Object.entries(selection)) if (value) link.searchParams.set(key, value);
  return link.href;
}

export function useShare() {
  const feedback = ref("");
  let timeout: ReturnType<typeof setTimeout>;
  function announce(message: string) {
    clearTimeout(timeout);
    feedback.value = message;
    timeout = setTimeout(() => (feedback.value = ""), 3000);
  }
  onScopeDispose(() => clearTimeout(timeout));

  async function share(selection: Selection, title: string) {
    const url = shareLink(location.href, selection, import.meta.env.PROD);
    if (navigator.share && navigator.maxTouchPoints > 0) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      announce(tr("Link copied", "Link kopiert"));
    } catch {
      window.prompt(tr("Copy this link", "Diesen Link kopieren"), url);
    }
  }

  return { share, announce, feedback };
}
