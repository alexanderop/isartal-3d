import { germanKinds, kindLabel } from "./kinds";
import { expect, it } from "vitest";
import { initialLanguage, language } from "./locale";
import { stops } from "./tour";

it("honours shared links before the browser preference", () => {
  expect(initialLanguage("?lang=en", "de-AT")).toBe("en");
  expect(initialLanguage("?lang=de", "fr")).toBe("de");
  expect(initialLanguage("?lang=bad", "de-CH")).toBe("de");
  expect(initialLanguage("", "pl")).toBe("en");
});

it("translates every story chapter without changing the route or sources", () => {
  const chapters = () => stops.map(({ title, text, id, sources }) => ({ title, text, id, links: sources.map(s => s.url) }));
  const english = chapters();
  try {
    language.value = "de";
    chapters().forEach(({ title, text, id, links }, index) => {
      expect(title).not.toBe(english[index].title);
      expect(text).not.toBe(english[index].text);
      expect({ id, links }).toEqual({ id: english[index].id, links: english[index].links });
    });
  } finally {
    language.value = "en";
  }
});

it("has a German label for every kind in the published atlases", () => {
  const atlases = import.meta.glob<{ places: { kind: string }[] }>("../data/towns/*.json", { eager: true, import: "default" });
  const kinds = new Set(Object.values(atlases).flatMap(({ places }) => places.map(p => p.kind)));
  expect(kinds.size).toBeGreaterThan(100);
  expect([...kinds].filter(kind => !germanKinds[kind])).toEqual([]);
  expect(kindLabel("Playground")).toBe("Playground");
});
