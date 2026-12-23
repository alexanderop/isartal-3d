import { expect, test, type Page } from "@playwright/test";

const heading = (page: Page) => page.locator(".panel h1");
async function open(page: Page, query = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/${query}`);
  await page.locator("canvas.ready").waitFor();
  return errors;
}
const setClock = (page: Page, hour: string) => page.getByRole("slider", { name: "Time of day" }).fill(hour);

test("finds a place and opens it", async ({ page }) => {
  const errors = await open(page);
  await page.getByLabel("Search places").fill("Schwimmbad");
  await page.getByRole("button", { name: /Hallenbad/ }).click();
  await expect(page.getByRole("heading", { name: /Hallenbad/ })).toBeVisible();
  await expect(page).toHaveURL(/place=interkommunales-hallenbad/);
  expect(errors).toEqual([]);
});

test("loads a neighbour only when the visitor travels there", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => {
    const town = /assets\/([a-z-]+?)-[\w-]{8}\.bin/.exec(request.url())?.[1];
    if (town) loaded.push(town);
  });
  const errors = await open(page);
  await page.waitForTimeout(7000);
  expect(loaded).not.toContain("bad-toelz");
  await page.getByRole("combobox", { name: "Town", exact: true }).selectOption("bad-toelz");
  await expect(heading(page)).toHaveText("Bad Tölz");
  await expect.poll(() => loaded).toContain("bad-toelz");
  await expect(page.getByText("Hacker-Pschorr-Arena").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("rides along on the express bus", async ({ page }) => {
  await open(page, "?town=bad-toelz");
  await expect(heading(page)).toHaveText("Bad Tölz");
  await setClock(page, "12.5");
  await page.getByRole("button", { name: /Express bus X970/ }).click();
  const ride = page.getByRole("article", { name: "Bus" });
  await expect(ride).toContainText("Express bus");
  await expect(ride).toContainText(/Estimated speed\s*\d+ km\/h/);
  await expect(ride).toContainText(/To stop|Departure/);
  await expect(page.locator(".bus.on")).toBeVisible();
});

test("tells the story and returns to the present", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /Play the story/ }).click();
  await expect(page.getByRole("heading", { name: "Two farms and a chapel" })).toBeVisible();
  await page.getByRole("button", { name: "Next stop" }).click();
  await expect(page.getByRole("heading", { name: "Factories hidden in the forest" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Search places")).toBeVisible();
});
