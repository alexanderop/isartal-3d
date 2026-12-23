import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  // Each test renders a WebGL scene. Keep enough GPU memory for the second tab.
  workers: 2,
  use: {
    baseURL: "http://localhost:4391",
    launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
  },
  webServer: { command: "pnpm preview", url: "http://localhost:4391", reuseExistingServer: false },
});
