import { expect, it } from "vitest";
import { language } from "./locale";
import { mapTime, openingAt } from "./opening";
import { towns } from "./towns";

const at = (day: string, minute = 600) => mapTime(new Date(day), minute);

it("uses the Berlin calendar day and the chosen minute, including split shifts", () => {
  const onMonday = "2026-07-05T22:30:00Z";
  const rules = "Mo 08:00-12:00,14:00-18:00";
  expect(openingAt(rules, at(onMonday, 479))).toEqual({ open: false, text: "Closed, opens at 08:00" });
  expect(openingAt(rules, at(onMonday, 480))).toEqual({ open: true, text: "Open until 12:00" });
  expect(openingAt(rules, at(onMonday, 720)).text).toBe("Closed, opens at 14:00");
  expect(openingAt(rules, at(onMonday, 840)).text).toBe("Open until 18:00");
});

it("respects Bavarian public holidays and excludes Augsburg's local holiday", () => {
  for (const date of ["2026-01-06", "2026-06-04", "2026-08-15", "2026-11-01"]) {
    expect(openingAt("08:00-20:00; PH off", at(date)).open).toBe(false);
  }
  expect(openingAt("08:00-20:00; PH off", at("2026-08-08")).open).toBe(true);
});

it("keeps unknown hours out of open results without calling them closed", () => {
  expect(openingAt(undefined, at("2026-01-07")).text).toBe("No opening hours listed");
  for (const rule of ['"by appointment"', "not a schedule", "unknown"]) {
    expect(openingAt(rule, at("2026-01-07"))).toEqual({ open: false, text: "Hours uncertain" });
  }
});

it("labels overnight opening and permanent opening in the chosen language", () => {
  try {
    language.value = "de";
    expect(openingAt("24/7", at("2026-07-05"))).toEqual({ open: true, text: "Geöffnet" });
    expect(openingAt("18:00-02:00", at("2026-07-05", 1200)).text).toMatch(/^Geöffnet bis Mo.* 02:00$/);
  } finally {
    language.value = "en";
  }
});

it("handles the published opening hours without losing most of the data", async () => {
  const all = (await Promise.all(towns.map(town => town.atlas()))).flatMap(atlas => atlas.places).filter(p => p.hours);
  const time = at("2026-11-16");
  const uncertain = all.filter(p => openingAt(p.hours, time).text === "Hours uncertain");
  expect(uncertain.length).toBeLessThan(all.length * 0.1);
});
