import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import type { Plugin } from "vite";

import { parseBundle } from "../../src/engine/content/validate";

interface Options {
  /** absolute or project-root-relative path to the content bundle dir. */
  bundleDir?: string;
}

/**
 * Build-time content validator. Runs once at config resolution and on
 * change; rejects bad bundles with a concise error per offending field.
 *
 * Mirrors the boot-time validator in src/engine/content/loader.ts so a bad
 * mod pack catches the same way at boot.
 */
export function contentValidatePlugin(options: Options = {}): Plugin {
  const bundleDir = options.bundleDir ?? "content/base";
  let projectRoot = process.cwd();

  return {
    name: "unsettled:content-validate",
    enforce: "pre",
    configResolved(cfg) {
      // root is the index.html dir, which is also the project/content root.
      projectRoot = cfg.root;
    },
    async buildStart() {
      const errors = await runValidation(resolve(projectRoot, bundleDir));
      if (errors.length > 0) {
        const formatted = errors.map((e) => `  ${e.path}: ${e.message}`).join("\n");
        this.error(
          `[content-validate] ${errors.length} content error(s) in ${bundleDir}:\n${formatted}`,
        );
      }
    },
    configureServer(server) {
      // Re-validate when content/ files change in dev so authors see the
      // failure immediately rather than waiting for boot.
      const watch = resolve(projectRoot, bundleDir);
      server.watcher.add(watch);
      server.watcher.on("change", async (file) => {
        if (!file.startsWith(watch)) return;
        const errors = await runValidation(watch);
        if (errors.length > 0) {
          server.config.logger.error(
            `[content-validate] errors in ${bundleDir}:\n${errors
              .map((e) => `  ${e.path}: ${e.message}`)
              .join("\n")}`,
          );
        } else {
          server.config.logger.info(`[content-validate] ${bundleDir} ok`);
        }
      });
    },
  };
}

async function runValidation(dir: string) {
  const [manifest, resources, buildings, professions] = await Promise.all([
    readJson(resolve(dir, "manifest.json")),
    readJson(resolve(dir, "resources.json")),
    readJson(resolve(dir, "buildings.json")),
    readJson(resolve(dir, "professions.json")),
  ]);

  const collected = [
    ...manifest.errors,
    ...resources.errors,
    ...buildings.errors,
    ...professions.errors,
  ];
  if (collected.length > 0) return collected;

  const result = parseBundle({
    manifest: manifest.value,
    resources: resources.value,
    buildings: buildings.value,
    professions: professions.value,
  });
  if (result.ok) return [];
  return result.errors;
}

async function readJson(file: string) {
  try {
    const raw = await readFile(file, "utf8");
    return { value: JSON.parse(raw) as unknown, errors: [] as { path: string; message: string }[] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { value: null, errors: [{ path: relativeName(file), message }] };
  }
}

function relativeName(file: string): string {
  const idx = file.indexOf("content/");
  return idx >= 0 ? file.slice(idx) : file;
}
