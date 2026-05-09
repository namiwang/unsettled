import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import { defineConfig } from "vitest/config";

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8"),
) as { version: string; dependencies?: Record<string, string> };

const ECS_VERSION = (pkg.dependencies?.["@esengine/ecs-framework"] ?? "unknown").replace(
  /^[\^~]/,
  "",
);

export default defineConfig({
  define: {
    __ENGINE_VERSION__: JSON.stringify(pkg.version),
    __ECS_FRAMEWORK_VERSION__: JSON.stringify(ECS_VERSION),
  },
  test: {
    environment: "happy-dom",
    globals: false,
    // The full suite is reliable serially; multiple Vitest workers intermittently
    // hit an IPC timeout while reporting task updates in this app.
    pool: "forks",
    maxWorkers: 1,
    minWorkers: 1,
    include: ["tests/**/*.spec.{ts,tsx}"],
    exclude: ["tests/browser/**", "node_modules/**", "dist/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.{ts,tsx}"],
    },
    reporters: process.env.CI ? ["default", "junit"] : ["default"],
    outputFile: { junit: "./reports/vitest-junit.xml" },
  },
  resolve: {
    alias: {
      "@engine": fileURLToPath(new URL("./src/engine", import.meta.url)),
      "@runtime": fileURLToPath(new URL("./src/runtime", import.meta.url)),
      "@render": fileURLToPath(new URL("./src/render", import.meta.url)),
      "@ui": fileURLToPath(new URL("./src/ui", import.meta.url)),
      "@audio": fileURLToPath(new URL("./src/audio", import.meta.url)),
      "@content": fileURLToPath(new URL("./src/content", import.meta.url)),
      "@common": fileURLToPath(new URL("./src/common", import.meta.url)),
    },
  },
});
