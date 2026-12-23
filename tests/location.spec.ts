import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test("asks only after a click and sorts the list locally until switched off", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {
      value: {
        getCurrentPosition(success: PositionCallback) {
          document.body.dataset.located = "true";
          success({ coords: { latitude: 47.87441, longitude: 11.46494 } } as GeolocationPosition);
        },
      },
    });
  });
  await page.goto("/?lang=en");
  await page.locator("canvas.ready").waitFor();
  await expect(page.locator("body")).not.toHaveAttribute("data-located");
  const button = page.getByRole("button", { name: "Show my location" });
  await button.click();
  await expect(page.locator(".location-dot")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Nearest to me" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("listitem").first()).toContainText("Rathaus Geretsried");
  const distances = (await page.locator(".list button > small").allTextContents()).map(text => parseInt(text, 10));
  // Published coordinates are rounded to five decimal places.
  expect(distances[0]).toBeLessThanOrEqual(1);
  expect(distances.length).toBeGreaterThan(1);
  expect(distances).toEqual(distances.toSorted((a, b) => a - b));
  await button.click();
  await expect(page.locator(".location-dot")).toHaveCount(0);
  const local = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]));
  expect([...requests, local].join(" ")).not.toMatch(/47\.87441|11\.46494/);
});

test("names the nearest town outside the valley", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 48.137, longitude: 11.575 });
  await page.goto("/?lang=en");
  await page.getByRole("button", { name: "Show my location" }).click();
  await expect(page.getByText(/nearest town is Wolfratshausen/)).toBeVisible();
  await expect(page.locator(".location-dot")).toHaveCount(0);
});
