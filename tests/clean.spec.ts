import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`clean view keeps credits and restores the current place at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/?lang=en&place=rathaus-geretsried");
    const hide = page.getByRole("button", { name: "Hide controls" });
    const restore = page.getByRole("button", { name: "Show controls" });
    const place = page.getByRole("heading", { name: "Rathaus Geretsried" });
    await hide.click();
    await expect(restore).toBeVisible();
    await expect(place).toBeHidden();
    await expect(page.locator(".markers")).toBeHidden();
    await expect(page.locator(".credits summary")).toBeInViewport();
    await restore.click();
    await expect(place).toBeVisible();
    await page.keyboard.press("h");
    await expect(restore).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(place).toBeVisible();
    await expect(page).toHaveURL(/place=rathaus-geretsried/);
    await page.keyboard.press("h");
    await page.keyboard.press("h");
    await expect(hide).toBeVisible();
  });
}
