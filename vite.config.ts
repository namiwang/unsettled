import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin, transformWithEsbuild } from "vite";

import { contentValidatePlugin } from "./vite/plugins/content-validate";

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8"),
) as { version: string; dependencies?: Record<string, string> };

const ECS_VERSION = (pkg.dependencies?.["@esengine/ecs-framework"] ?? "unknown").replace(
  /^[\^~]/,
  "",
);

// Vite config for the `unsettled` SPA. The HTML entry is index.html beside this file.
export default defineConfig(({ mode }) => {
  loadEnv(mode, process.cwd(), "");
  return {
    publicDir: "public",
    plugins: [react(), contentValidatePlugin(), serviceWorkerPlugin()],
    define: {
      __ENGINE_VERSION__: JSON.stringify(pkg.version),
      __ECS_FRAMEWORK_VERSION__: JSON.stringify(ECS_VERSION),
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
    build: {
      outDir: fileURLToPath(new URL("./dist", import.meta.url)),
      emptyOutDir: true,
      target: "es2022",
      sourcemap: false,
    },
    server: {
      port: 5173,
      strictPort: false,
      open: false,
    },
  };
});

function serviceWorkerPlugin(): Plugin {
  return {
    name: "unsettled-service-worker",
    apply: "build",
    async generateBundle() {
      const sourcePath = fileURLToPath(new URL("./src/sw/index.ts", import.meta.url));
      const source = readFileSync(sourcePath, "utf8");
      const compiled = await transformWithEsbuild(source, sourcePath, {
        loader: "ts",
        target: "es2022",
        format: "iife",
      });
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: compiled.code,
      });
    },
  };
}
