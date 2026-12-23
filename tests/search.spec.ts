import { expect, test } from "@playwright/test";

test("searches a residential street by keyboard and flies to its label", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  const search = page.getByLabel("Search places");
  await search.fill("Achenseeweg");
  const street = page.getByRole("button", { name: /Achenseeweg Street/ });
  await expect(street).toHaveCount(1);
  await search.press("ArrowDown");
  await expect(street).toBeFocused();
  await street.press("ArrowUp");
  await expect(search).toBeFocused();
  await search.press("Enter");
  await expect(page.locator(".road:visible").filter({ hasText: "Achenseeweg" }).first()).toBeInViewport();
  await search.fill("Schwimbad");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /Hallenbad/ })).toBeVisible();
});
