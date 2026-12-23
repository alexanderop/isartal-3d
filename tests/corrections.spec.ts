import { expect, test } from "@playwright/test";
import atlas from "../src/data/towns/bad-toelz.json" with { type: "json" };

test("offers an OSM note at the selected place and dates the town data", async ({ page }) => {
  const park = atlas.places.find(p => p.id === "bad-toelz-kurpark-bad-toelz");
  if (!park) throw new Error("Missing Kurpark");
  await page.goto(`/?place=${park.id}&lang=en`);
  const report = page.getByRole("link", { name: "Something wrong?" });
  await expect(report).toHaveAttribute("href", `https://www.openstreetmap.org/note/new#map=19/${park.lat}/${park.lon}`);
  await expect(page.getByText(/We import corrections monthly/)).toBeVisible();
  await expect(page.locator("time[datetime]")).toHaveAttribute("datetime", atlas.placesUpdated);
  await page.getByRole("button", { name: "Switch to German" }).click();
  await expect(page.getByRole("link", { name: "Stimmt etwas nicht?" })).toBeVisible();
});
