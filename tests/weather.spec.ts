import { expect, test } from "@playwright/test";

test("weather uses a fixed town location on request and only with the live clock", async ({ page }) => {
  const requests: string[] = [];
  await page.route("https://api.open-meteo.com/**", async route => {
    requests.push(route.request().url());
    await route.fulfill({ json: { current: { temperature_2m: -3, weather_code: 73, cloud_cover: 95 } } });
  });
  await page.goto("/?lang=en");
  const button = page.getByRole("button", { name: "Current weather" });
  await expect(button).toBeVisible();
  expect(requests).toHaveLength(0);
  await button.click();
  await expect(button).toHaveText("Snow · -3 °C");
  expect(requests[0]).toContain("latitude=47.87&longitude=11.46");
  await expect(page.locator(".precipitation.snow")).toBeVisible();
  await page.getByRole("slider", { name: "Time of day" }).fill("12.5");
  await expect(button).toBeHidden();
  await expect(page.locator(".precipitation")).toHaveCount(0);
  await page.getByRole("button", { name: "Now", exact: true }).click();
  await expect(button).toHaveText("Snow · -3 °C");
  await button.click();
  await expect(page.locator(".precipitation")).toHaveCount(0);
  await page.route("https://api.open-meteo.com/**", route => route.abort());
  await button.click();
  await expect(button).toHaveText("Unavailable");
  await expect(page.locator("canvas.ready")).toBeVisible();
});
