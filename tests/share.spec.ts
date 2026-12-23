import { expect, test } from "@playwright/test";

test("copies a place link with a localized town preview and restores the place", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (url: string) => { document.body.dataset.copied = url; },
    } });
  });
  await page.goto("/?town=bad-toelz&place=bad-toelz-kurpark-bad-toelz&lang=de");
  await expect(page.getByRole("heading", { name: "Kurpark Bad Tölz" })).toBeVisible();
  await page.getByRole("button", { name: "Teilen", exact: true }).click();
  await expect(page.getByText("Link kopiert")).toBeVisible();
  const copied = await page.locator("body").getAttribute("data-copied");
  expect(copied).toContain("bad-toelz-de.html");
  const response = await page.goto(copied ?? "");
  expect(await response?.text()).toContain('property="og:title" content="Bad Tölz in 3D – Karte des Isartals"');
  await expect(page.getByRole("heading", { name: "Kurpark Bad Tölz" })).toBeVisible();
});

test("reopens a shared ride at the selected time", async ({ page }) => {
  await page.goto("/?lang=en");
  await page.getByRole("slider", { name: "Time of day" }).fill("12.5");
  await page.getByRole("button", { name: /Express bus X970/ }).click();
  await expect(page).toHaveURL(/ride=X970/);
  const destination = await page.locator(".ride h2").innerText();
  await page.reload();
  await expect(page.locator(".ride h2")).toHaveText(destination);
  await expect(page.locator(".bus.on")).toBeVisible();
});
