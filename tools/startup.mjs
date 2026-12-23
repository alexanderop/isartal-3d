// Run after pnpm build. Serve text compressed as on GitHub Pages, with a cold cache.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";

const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};
const root = resolve("dist");
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const file = resolve(root, path === "/" ? "index.html" : "." + path);
  const bytes = file.startsWith(root + sep) && await readFile(file).catch(() => undefined);
  if (!bytes) return res.writeHead(404).end();
  const type = types[extname(file)] ?? "application/octet-stream";
  const compress = type.startsWith("text/") || type === "application/json";
  if (compress) res.setHeader("Content-Encoding", "gzip");
  const body = compress ? gzipSync(bytes) : bytes;
  res.writeHead(200, { "Content-Type": type, "Content-Length": body.length });
  res.end(body);
});

const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
  page.on("pageerror", console.error);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: "commit" });
  await page.waitForFunction(() => document.querySelector("#landscape")?.naturalWidth);
  const still = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now()))));
  await page.waitForFunction(() => {
    const bar = document.querySelector(".status progress");
    return bar && bar.value > 0 && bar.value < bar.max;
  }, undefined, { timeout: 8000 });
  await page.waitForFunction(() => {
    const canvas = document.querySelector("canvas.ready");
    return canvas && getComputedStyle(canvas).opacity === "1";
  });
  const map = await page.evaluate(() => performance.now());
  console.log(`390×844, 1.6 Mbit/s, 150 ms RTT, 4× CPU slowdown. Still ${Math.round(still)} ms, interactive 3D map ${Math.round(map)} ms`);
  if (still > 3000 || map >= 8000) process.exitCode = 1;
} finally {
  server.close();
  await browser.close();
}
