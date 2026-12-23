import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

async function checkControls(page: Page) {
  const { violations, passes } = await new AxeBuilder({ page })
    .withRules(["button-name", "link-name", "select-name", "summary-name", "label", "aria-input-field-name",
      "aria-hidden-focus", "aria-valid-attr-value", "color-contrast"])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(n => [n.target, n.failureSummary])])).toEqual([]);
  expect(passes.map(({ id }) => id)).toContain("color-contrast");
}

test("keyboard users can find a place, return to its result and board a line", async ({ page }) => {
  await page.goto("/?lang=en");
  const map = page.getByRole("application", { name: /3D map of Geretsried/ });
  await expect(map).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("/");
  const search = page.getByRole("textbox", { name: "Search places" });
  await expect(search).toBeFocused();
  await page.keyboard.type("Hallenbad");
  await expect(page.getByRole("status").filter({ hasText: /result/ })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  const pool = page.getByRole("button", { name: /Interkommunales Hallenbad/ });
  await expect(pool).toBeFocused();
  await expect(pool).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /Hallenbad/ })).toBeFocused();
  await checkControls(page);
  await page.keyboard.press("Escape");
  await expect(pool).toBeFocused();
  await page.keyboard.press("Escape");
  const line = page.getByRole("button", { name: /Express bus X970/ }).first();
  await line.press("Enter");
  await expect(page.getByRole("article", { name: "Bus" }).getByRole("heading").first()).toBeFocused();
  await checkControls(page);
  await page.keyboard.press("Escape");
  await expect(line).toBeFocused();
});

test("announces loading and names the new town in the map description", async ({ page }) => {
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  await checkControls(page);
  const download = Promise.withResolvers<void>();
  await page.route(/bad-toelz[^/]*\.bin(?:\?.*)?$/, async route => {
    await download.promise;
    await route.continue();
  });
  await page.getByRole("combobox", { name: "Town", exact: true }).selectOption("bad-toelz");
  try {
    await expect(page.getByRole("status").filter({ hasText: /Loading Bad Tölz/ })).toBeAttached();
  } finally {
    download.resolve();
  }
  await expect(page.getByRole("application", { name: /3D map of Bad Tölz/ })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /Bad Tölz.*ready/ })).toBeAttached();
});

test("district labels are reachable from the keyboard", async ({ page }) => {
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  await page.keyboard.press("/");
  await page.keyboard.type("Gartenberg");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: /Gartenberg Map label/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("application", { name: /Geretsried/ })).toBeFocused();
});
