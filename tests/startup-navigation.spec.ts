import { expect, test } from "@playwright/test";

test("a town picked during startup supersedes the shared place", async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route("**/landscape-*.bin", async route => {
    await promise;
    await route.continue();
  });
  await page.goto("/?lang=en&place=rathaus-geretsried", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Town", { exact: true }).selectOption("bad-toelz");
  resolve();
  await expect(page.locator("canvas.ready")).toBeVisible();
  await expect(page.getByLabel("Town", { exact: true })).toHaveValue("bad-toelz");
  await expect(page.locator(".panel")).toContainText("Hacker-Pschorr-Arena");
  await expect(page).not.toHaveURL(/place=/);
});
