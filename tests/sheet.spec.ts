import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });

test("the phone panel opens and closes by tap, keyboard and drag", async ({ page }) => {
  await page.goto("/?lang=en");
  const panel = page.getByRole("region", { name: "Find a place" });
  const expand = page.getByRole("button", { name: "Expand panel" });
  const collapse = page.getByRole("button", { name: "Collapse panel" });
  await expect(expand).toBeVisible();
  expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(844 / 4);
  await expect(page.getByLabel("Search places")).toBeInViewport();
  await expect(page.getByRole("combobox", { name: "Town" })).toBeInViewport();
  await expand.tap();
  await expect(page.getByRole("group", { name: "Categories" })).toBeVisible();
  await collapse.press("Enter");
  await expand.press("ArrowUp");
  await collapse.press("ArrowDown");
  await expect(expand).toBeVisible();
  for (const [handle, shift] of [[expand, -100], [collapse, 100]] as const) {
    const { x, y, width, height } = (await handle.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2, y + height / 2 + shift, { steps: 6 });
    await page.mouse.up();
    await expect(shift < 0 ? collapse : expand).toBeVisible();
  }
});

test("choosing a place leaves its directions and the map visible", async ({ page }) => {
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  await page.getByLabel("Search places").fill("Schwimmbad");
  await page.getByRole("button", { name: /Hallenbad/ }).click();
  await expect(page.getByRole("button", { name: "Expand panel" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Hallenbad/ })).toBeInViewport();
  await expect(page.getByRole("link", { name: "Directions" })).toBeInViewport({ ratio: 1 });
  const panel = page.getByRole("region", { name: "Find a place" });
  const pin = page.locator(".pin.on");
  await expect(pin).toBeVisible();
  // The head of the pin is above the ground point at the centre of the unobstructed view.
  await expect.poll(async () => {
    const mapHeight = (await panel.boundingBox())!.y;
    const rect = (await pin.boundingBox())!;
    return Math.abs(rect.y + rect.height - mapHeight / 2);
  }).toBeLessThan(80);
});
