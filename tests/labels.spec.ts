import { expect, test } from "@playwright/test";

for (const width of [360, 390, 1440]) {
  test(`the selected rink label clears controls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?lang=en&place=heinz-schneider-eisstadion");
    const pin = page.locator(".pin.on");
    const clear = async () => {
      await expect(pin.locator("b")).toBeInViewport({ ratio: 1 });
      await expect.poll(() => pin.evaluate(button => {
        const name = button.querySelector("b")!;
        const box = button.getBoundingClientRect();
        return name.scrollWidth <= name.clientWidth && [...document.querySelectorAll(".tools,.credits,.panel,.clock")].every(control => {
          const obstacle = control.getBoundingClientRect();
          return box.right <= obstacle.left || box.left >= obstacle.right || box.bottom <= obstacle.top || box.top >= obstacle.bottom;
        });
      })).toBe(true);
    };
    await clear();
    if (width < 760) {
      await page.getByRole("button", { name: "Expand panel" }).click();
      await clear();
    }
  });
}
