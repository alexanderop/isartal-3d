import { expect, test } from "@playwright/test";

test("inspects the town hall at the camera target and chooses a place inside", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?lang=en&place=rathaus-geretsried");
  const map = page.locator("canvas.ready");
  await map.waitFor();
  await map.press("Enter");
  await expect(page.getByRole("heading", { name: "In this building" })).toBeVisible();
  await page.getByRole("button", { name: /Rathaus Geretsried/ }).click();
  await expect(page.getByRole("heading", { name: "Rathaus Geretsried" })).toBeVisible();
});

test.describe("touch map", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

  test("opens the building when its roof is tapped below the pin", async ({ page }) => {
    await page.goto("/?lang=en&place=rathaus-geretsried");
    await page.locator("canvas.ready").waitFor();
    await expect(page.locator(".pin.on")).toBeVisible();
    const sheet = await page.getByRole("region", { name: "Find a place" }).boundingBox();
    await page.touchscreen.tap(235, Math.round(sheet!.y / 2) - 13);
    await expect(page.getByRole("heading", { name: "In this building" })).toBeVisible();
  });
});
