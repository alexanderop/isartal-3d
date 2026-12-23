import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

import { buildValley } from "./tools/valley.ts";

if (!process.env.VITEST) buildValley();
export default defineConfig({
  plugins: [vue()],
  // Relative paths work under github.io/isartal-3d/ and on a domain of its own.
  base: "./",
  // Three.js alone is larger than the default warning. It loads after the panel is usable.
  build: { chunkSizeWarningLimit: 800 },
  test: { include: ["src/**/*.test.ts"] },
});
