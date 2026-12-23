import OpeningHours from "opening_hours";
import { language, tr } from "./locale";

const calendar = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", year: "numeric", month: "numeric", day: "numeric" });
const schedules = new Map<string, OpeningHours | null>();

/** The parser reads local calendar fields. Supply the Berlin wall clock, even for visitors abroad. */
export function mapTime(day: Date, minute: number) {
  const [date, month, year] = calendar.format(day).split("/").map(Number);
  return new Date(year, month - 1, date, 0, minute);
}

function schedule(hours: string, time: Date) {
  // opening_hours includes Augsburg's local 8 August holiday for all of Bayern.
  // Between 2 and 8 August our six-day lookahead contains no Bavarian holidays.
  const august = time.getMonth() === 7 && time.getDate() >= 2 && time.getDate() <= 8 && /\bPH\b/.test(hours);
  const state = august ? undefined : "Bayern";
  const key = `${state}:${hours}`;
  if (!schedules.has(key)) {
    try {
      schedules.set(key, new OpeningHours(hours, { address: { country_code: "de", state } }));
    } catch {
      schedules.set(key, null);
    }
  }
  return schedules.get(key);
}

export function openingAt(hours: string | undefined, time: Date) {
  const unknown = { open: false, text: tr("Hours uncertain", "Öffnungszeiten unklar") };
  if (!hours) return { open: false, text: tr("No opening hours listed", "Keine Öffnungszeiten angegeben") };
  try {
    const iterator = schedule(hours, time)?.getIterator(time);
    if (!iterator || iterator.getUnknown()) return unknown;
    const open = iterator.getState();
    const fallback = { open, text: open ? tr("Open", "Geöffnet") : tr("Closed", "Geschlossen") };
    const limit = new Date(time);
    limit.setDate(limit.getDate() + 6);
    // A changed comment alone need not mean a business has opened or closed.
    while (iterator.advance(limit)) {
      if (iterator.getUnknown()) return fallback;
      if (iterator.getState() === open) continue;
      const next = iterator.getDate();
      const clock = `${String(next.getHours()).padStart(2, "0")}:${String(next.getMinutes()).padStart(2, "0")}`;
      const sameDay = next.toDateString() === time.toDateString();
      const when = sameDay ? clock : `${next.toLocaleDateString(language.value, { weekday: "short" })} ${clock}`;
      const text = open ? tr(`Open until ${when}`, `Geöffnet bis ${when}`)
        : sameDay ? tr(`Closed, opens at ${when}`, `Geschlossen, öffnet um ${when}`)
          : tr(`Closed, opens ${when}`, `Geschlossen, öffnet ${when}`);
      return { open, text };
    }
    return fallback;
  } catch {
    // Invalid OSM expressions must not turn into a definitive "closed".
    return unknown;
  }
}
