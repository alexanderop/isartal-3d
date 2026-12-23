import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: "reduce" });

test("battery saver changes map resolution and remembers the choice", async ({ page }) => {
  await page.goto("/?lang=en");
  const map = page.locator("canvas.ready");
  const battery = page.getByRole("button", { name: "Battery saver" });
  await expect(map).toBeVisible();
  if (await battery.getAttribute("aria-pressed") === "true") await battery.click();
  await expect.poll(() => map.evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBeGreaterThan(390);
  await battery.click();
  await expect(battery).toHaveAttribute("aria-pressed", "true");
  await expect(map).toHaveAttribute("width", "390");
  await page.reload();
  await expect(battery).toHaveAttribute("aria-pressed", "true");
  await expect(map).toHaveAttribute("width", "390");
});
