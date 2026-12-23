import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

for (const [station, line] of [["bad-toelz-bad-toelz-2", "RB 56"], ["wolfratshausen-wolfratshausen", "S7"]]) {
  test(`shows ${line} departures and boards the train`, async ({ page }) => {
    await page.goto(`/?lang=en&place=${station}`);
    await page.getByRole("slider", { name: "Time of day" }).fill("12.5");
    await expect(page.getByRole("heading", { name: "Next trains" })).toBeVisible();
    await expect(page.locator(".calls").first()).toContainText(line);
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(`Train ${line},`) }).click();
    const ride = page.getByRole("article", { name: "Train" });
    await expect(ride.getByRole("heading", { name: "Next stops" })).toBeVisible();
    await expect(ride).toContainText("Delays are not included");
    await expect(page.locator(".bus.on")).toContainText(line);
  });
}
