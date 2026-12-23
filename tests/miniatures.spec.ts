import { expect, test } from "@playwright/test";

test("reduced motion waits for play and visitors can scrub, switch towns and leave", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?lang=de");
  await page.locator("canvas.ready").waitFor();
  const launch = page.getByRole("button", { name: "Miniaturwelt" });
  await launch.click();
  const dialog = page.getByRole("dialog", { name: "Miniaturwelt" });
  await dialog.getByRole("button", { name: /Feuerwehrübung/ }).click();
  const time = page.getByRole("slider", { name: "Szenenzeit" });
  await expect(time).toBeEnabled();
  await time.fill("8");
  await page.getByRole("button", { name: "Szene abspielen" }).click();
  await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(8);
  await page.getByRole("button", { name: "Szene pausieren" }).click();
  await time.press("Home");
  await expect(time).toHaveValue("0");
  await page.getByRole("button", { name: /Simulation Feuerwehrübung/ }).click();
  await dialog.getByRole("button", { name: /Floßfahrt/ }).click();
  await expect(time).toBeEnabled();
  await expect(page.getByRole("button", { name: "Szene abspielen" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Ort", exact: true })).toHaveValue("pupplinger-au");
  await page.getByRole("button", { name: "Szene beenden" }).click();
  await expect(launch).toBeVisible();
  await expect(time).toBeHidden();
});

test("phone playback leaves the map visible and restores the clock after the seasons preview", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  await page.getByRole("button", { name: "Miniature world" }).click();
  await page.getByRole("button", { name: /Four seasons/ }).click();
  const slider = page.getByRole("slider", { name: "Scene time" });
  await expect(slider).toBeEnabled();
  await slider.fill("44");
  await expect(slider).toBeInViewport();
  await expect(page.locator(".clock")).toHaveCount(0);
  await page.getByRole("button", { name: "End scene" }).click();
  await expect(page.locator(".clock")).toHaveCount(1);
});
