import { expect, test } from "@playwright/test";

test.use({ locale: "de-AT", reducedMotion: "reduce" });

test("starts in the browser language and preserves the shared selection across language changes", async ({ page }) => {
  await page.goto("/?place=rathaus-geretsried");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page).toHaveTitle(/Geretsried.*Isartals/);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", /Entdecke Geretsried/);
  await expect(page.getByRole("heading", { name: "Rathaus Geretsried" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Route", exact: true })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Uhrzeit" })).toBeVisible();
  await expect(page).toHaveURL(/lang=de/);
  await page.getByRole("button", { name: "Auf Englisch wechseln" }).click();
  await expect(page).toHaveURL(/lang=en/);
  await expect(page).toHaveURL(/place=rathaus-geretsried/);
  await expect(page.getByRole("link", { name: "Directions" })).toBeVisible();
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Isar Valley map/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Switch to German" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rathaus Geretsried" })).toBeVisible();
});
