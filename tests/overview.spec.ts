import { expect, test } from "@playwright/test";

test("the valley picker on a phone navigates to the same towns as the list", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  const menu = page.getByRole("combobox", { name: "Town", exact: true });
  const button = page.getByRole("button", { name: "Town map", exact: true });
  const names = await menu.locator("option").allTextContents();
  await button.click();
  const overview = page.getByRole("dialog", { name: "Town map" });
  await expect(overview.getByText("Camera position")).toBeVisible();
  for (const name of names) {
    await expect(overview.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await overview.getByRole("button", { name: "Bad Tölz" }).click();
  await expect(overview).toBeHidden();
  await expect(menu).toHaveValue("bad-toelz");
  await expect(page).toHaveURL(/town=bad-toelz/);
});

test("keeps a forest destination on shared terrain and returns from the valley to a village", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/?town=wolfratshauser-forst&lang=en");
  await page.locator("canvas.ready").waitFor();
  const menu = page.getByRole("combobox", { name: "Town", exact: true });
  await expect(menu).toHaveValue("wolfratshauser-forst");
  await page.getByRole("button", { name: "Whole valley" }).click();
  await expect(page.getByText("Loading the whole valley…").first()).toBeHidden();
  await menu.selectOption("muensing");
  await expect(page).toHaveURL(/town=muensing/);
  await page.reload();
  await page.locator("canvas.ready").waitFor();
  await expect(menu).toHaveValue("muensing");
  await page.locator(".sheet-handle").click();
  await expect(page.getByRole("heading", { name: "Münsing", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
