import { describe, expect, it } from "vitest";
import { searchPlaces, searchRows, searchStreets } from "./places";
import { firstAtlas } from "./towns";

describe("search suggestions", () => {
  it.each([
    ["Schwimbad", "Swimming pool"],
    ["Apoteke", "Pharmacy"],
    ["Backerei", "Bakery"],
    ["Apotheke", "Pharmacy"],
    ["Apothkee", "Pharmacy"],
  ])("recognises %s", (query, expected) => {
    expect(searchPlaces(firstAtlas.places, query)[0].kind).toBe(expected);
  });

  it("ranks the exact name before partial names or spelling corrections", () => {
    const list = ["Alte Apotheke", "Apotheke", "Apoteke"].map((name) => ({ ...firstAtlas.places[0], name }));
    expect(searchPlaces(list, "Apotheke").map(({ name }) => name)).toEqual(["Apotheke", "Alte Apotheke", "Apoteke"]);
  });

  it("offers one street per name, at the town offset, before its addresses", () => {
    const streets = searchStreets({
      streets: [["Hauptstraße", 10, 20, 1, 0], ["Hauptstraße", 30, 40, 1, 0], ["Hauptstraße West", 45, 50, 1, 0]],
      offset: [1000, -500, 60],
    }, "Hauptstrasse");
    expect(streets).toHaveLength(2);
    expect(streets[0]).toEqual({ name: "Hauptstraße", x: 1030, y: -460 });
    const shop = { ...firstAtlas.places[0], name: "Shop", address: "Hauptstraße 1" };
    expect(searchRows([shop], streets, "Hauptstraße")[0]).toEqual(streets[0]);
  });
});
