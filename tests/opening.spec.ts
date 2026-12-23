import { expect, test } from "@playwright/test";

test("combines open places with a category and follows the map clock", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  await page.getByRole("button", { name: /Food & drink/ }).click();
  const clock = page.getByRole("slider", { name: "Time of day" });
  await clock.fill("12");
  await page.getByRole("button", { name: "Open now" }).click();
  const cafe = page.getByRole("list").getByRole("button", { name: /Amormio Gelati/ });
  await expect(cafe).toContainText("Open until 22:00");
  await expect(page.getByRole("button", { name: /Food & drink/ })).toHaveAttribute("aria-pressed", "true");
  await clock.fill("6");
  await expect(cafe).toHaveCount(0);
  await page.getByRole("button", { name: "Open now" }).click();
  await expect(cafe).toContainText("Closed, opens at 09:00");
  await cafe.click();
  await expect(page.getByText("Closed, opens at 09:00", { exact: true })).toBeVisible();
});
