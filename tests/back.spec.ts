import { expect, test } from "@playwright/test";

test("the header goes back through visited towns and stays on the map at home", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?lang=de&town=bad-toelz");
  await page.locator("canvas.ready").waitFor();
  const header = page.locator(".panel > header");
  const back = header.getByRole("button", { name: "Zurück", exact: true });
  const town = page.getByRole("combobox", { name: "Ort", exact: true });

  await town.selectOption("egling");
  await expect(header.getByRole("heading", { name: "Egling" })).toBeVisible();
  await back.click();
  await expect(town).toHaveValue("bad-toelz");
  await expect(page).toHaveURL(/town=bad-toelz/);

  await back.click();
  await expect(town).toHaveValue("geretsried");
  await expect(page).toHaveURL("/?lang=de");
  await expect(back).toBeHidden();
  await expect(header.getByRole("link", { name: /Zurück/ })).toHaveCount(0);
});
