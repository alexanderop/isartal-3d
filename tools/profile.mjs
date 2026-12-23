/** Run against pnpm preview. These are desktop browser measurements, even with a phone viewport. */
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:4391/";
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  for (const width of [390, 1440]) {
    const phone = width === 390;
    const page = await browser.newPage({
      viewport: { width, height: phone ? 844 : 900 },
      deviceScaleFactor: phone ? 2 : 1,
      isMobile: phone,
      hasTouch: phone,
    });
    const cdp = await page.context().newCDPSession(page);
    const errors = [];
    page.on("pageerror", error => errors.push(error));
    // Count frames drawn to the canvas. Counting requestAnimationFrame alone
    // would report the screen refresh rate even when the map is standing still.
    await page.addInitScript(() => {
      const clear = WebGL2RenderingContext.prototype.clear;
      window.mapFrames = 0;
      WebGL2RenderingContext.prototype.clear = function (...args) {
        if (this.canvas.matches?.("canvas.ready") && !this.getParameter(this.FRAMEBUFFER_BINDING)) window.mapFrames++;
        return clear.apply(this, args);
      };
    });
    await page.goto(new URL("?lang=en&place=rathaus-geretsried", base).href);
    await page.waitForSelector("canvas.ready");
    await page.locator(".clock input").evaluate(input => {
      input.value = "12.5";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForTimeout(3300);
    const fps = await page.evaluate(async () => {
      const start = performance.now();
      window.mapFrames = 0;
      await new Promise(resolve => setTimeout(resolve, 5000));
      return window.mapFrames * 1000 / (performance.now() - start);
    });
    console.log(`${width}px, town hall at 12:30, ${fps.toFixed(1)} rendered frames/s`);
    await page.goto(new URL("?lang=en", base).href);
    await page.waitForSelector("canvas.ready");
    const menu = page.getByRole("combobox", { name: "Town", exact: true });
    const keys = await menu.locator("option").evaluateAll(options => options.map(o => o.value));
    for (let pass = 1; pass <= 2; pass++) {
      for (const key of [...keys.slice(1), keys[0]]) {
        await menu.selectOption(key);
        await page.waitForTimeout(5000);
        if (await menu.inputValue() !== key) throw new Error(`Camera did not reach ${key}`);
      }
      await cdp.send("HeapProfiler.collectGarbage");
      const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
      console.log(`Tour ${pass}, JS heap ${(usedSize / 1e6).toFixed(1)} MB, backing storage ${(backingStorageSize / 1e6).toFixed(1)} MB`);
    }
    await page.close();
    if (errors.length) throw new AggregateError(errors);
  }
} finally {
  await browser.close();
}
