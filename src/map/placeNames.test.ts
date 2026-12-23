import { describe, expect, it } from "vitest";
import { language } from "./locale";
import { displayName, readAtlas, searchPlaces } from "./places";
import { towns } from "./towns";

describe("unnamed places", () => {
  it.each(towns)("keeps every OSM name and distinguishes unnamed sites in $name", async (town) => {
    const { places } = await town.atlas();
    const generated = places.filter(place => place.unnamed);
    if (!town.nature) expect(generated.length).toBeGreaterThan(0);
    for (const place of generated) expect(displayName(place)).toContain(place.address ?? place.near);
    expect(new Set(generated.map(displayName)).size).toBe(generated.length);
    for (const place of places.filter(place => !place.unnamed)) expect(displayName(place)).toBe(place.name);
  });

  it("counts adjacent pitches once, preserving links, distant sites and real names", () => {
    const court = { unnamed: true, court: true, name: "Tennis court", kind: "Tennis court", category: "sport",
      near: "Jahnstraße", x: 0, y: 0, top: 0, lat: 0, lon: 0 };
    const { places } = readAtlas("town", { districts: [], placesUpdated: "2026-12-23", places: [
      { ...court, id: "one", osm: "way/1" },
      { ...court, id: "two", osm: "way/2", x: 25 },
      { ...court, id: "club", osm: "way/3", court: false },
      { ...court, id: "other", osm: "way/4", x: 500 },
      { ...court, id: "real", osm: "way/5", unnamed: false },
    ] });
    expect(places).toHaveLength(3);
    expect(places[0].aliases).toEqual(["two", "club"]);
    expect(displayName(places[0])).toBe("Tennis court Jahnstraße · A × 2");
    expect(displayName(places[1])).toBe("Tennis court Jahnstraße · B");
    try {
      language.value = "de";
      expect(displayName(places[0])).toBe("Tennisplatz Jahnstraße · A × 2");
      expect(displayName(places[2])).toBe("Tennis court");
      expect(searchPlaces(places, "Tennisplatz Jahnstraße")).toHaveLength(3);
    } finally {
      language.value = "en";
    }
  });
});
