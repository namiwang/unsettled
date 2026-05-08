import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { Effect, Either } from "effect";
import type { Plugin } from "vite";

import { parsePackManifest } from "../../src/content/schema/pack";
import type { ContentLoadError } from "../../src/engine/content/types";
import {
  collectContentResults,
  parseBundleEffect,
  type ParseBundleInput,
} from "../../src/engine/content/validate";

interface Options {
  /** absolute or project-root-relative path to the content bundle dir. */
  bundleDir?: string;
  /** absolute or project-root-relative path whose children are dev pack dirs. */
  devPackDir?: string;
}

/**
 * Build-time content validator. Runs once at config resolution and on
 * change; rejects bad bundles or dev pack manifests with a concise error per
 * offending field.
 *
 * Mirrors the boot-time validator in src/engine/content/loader.ts for base
 * content. Dev packs are manifest-only until the ZIP loader lands.
 */
export function contentValidatePlugin(options: Options = {}): Plugin {
  const bundleDir = options.bundleDir ?? "content/base";
  const devPackDir = options.devPackDir ?? "content/packs";
  let projectRoot = process.cwd();

  return {
    name: "unsettled:content-validate",
    enforce: "pre",
    configResolved(cfg) {
      // root is the index.html dir, which is also the project/content root.
      projectRoot = cfg.root;
    },
    async buildStart() {
      const errors = [
        ...(await runValidation(resolve(projectRoot, bundleDir))),
        ...(await runDevPackValidation(resolve(projectRoot, devPackDir))),
      ];
      if (errors.length > 0) {
        const formatted = errors.map((e) => `  ${e.path}: ${e.message}`).join("\n");
        this.error(
          `[content-validate] ${errors.length} content/dev-pack error(s):\n${formatted}`,
        );
      }
    },
    configureServer(server) {
      // Re-validate when content/ files change in dev so authors see the
      // failure immediately rather than waiting for boot.
      const watch = resolve(projectRoot, bundleDir);
      const packWatch = resolve(projectRoot, devPackDir);
      server.watcher.add(watch);
      server.watcher.add(packWatch);
      server.watcher.on("change", async (file) => {
        const isBaseContent = file.startsWith(watch);
        const isDevPack = file.startsWith(packWatch);
        if (!isBaseContent && !isDevPack) return;
        const errors = isDevPack ? await runDevPackValidation(packWatch) : await runValidation(watch);
        if (errors.length > 0) {
          server.config.logger.error(
            `[content-validate] errors in ${isDevPack ? devPackDir : bundleDir}:\n${errors
              .map((e) => `  ${e.path}: ${e.message}`)
              .join("\n")}`,
          );
        } else {
          server.config.logger.info(`[content-validate] ${isDevPack ? devPackDir : bundleDir} ok`);
        }
      });
    },
  };
}

export async function runDevPackValidation(dir: string): Promise<ContentLoadError[]> {
  let manifests: string[];
  try {
    manifests = await listDevPackManifests(dir);
  } catch (err) {
    return [toValidationError(dir, err)];
  }

  const results = await Promise.all(manifests.map((file) => readAndValidatePackManifest(file)));
  return results.flat();
}

async function runValidation(dir: string) {
  return Effect.runPromise(runValidationEffect(dir));
}

function runValidationEffect(dir: string): Effect.Effect<ContentLoadError[]> {
  return Effect.gen(function* () {
    const [manifest, resources, buildings, professions, traders] = yield* Effect.all(
      [
        readJsonEither(dir, "manifest.json"),
        readJsonEither(dir, "resources.json"),
        readJsonEither(dir, "buildings.json"),
        readJsonEither(dir, "professions.json"),
        readJsonEither(dir, "traders.json"),
      ],
      { concurrency: "unbounded" },
    );

    const input = collectContentResults<ParseBundleInput>({
      manifest,
      resources,
      buildings,
      professions,
      traders,
    });
    if (Either.isLeft(input)) return input.left;

    return yield* parseBundleEffect(input.right).pipe(
      Effect.match({
        onFailure: (errors) => errors,
        onSuccess: () => [],
      }),
    );
  });
}

function readJsonEither(dir: string, file: string) {
  return Effect.either(readJson(resolve(dir, file)));
}

async function listDevPackManifests(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return [];
    throw err;
  });

  return entries
    .flatMap((entry) => {
      if (entry.isFile() && entry.name === "pack.json") return [resolve(dir, entry.name)];
      if (entry.isDirectory()) return [resolve(dir, entry.name, "pack.json")];
      return [];
    })
    .sort();
}

async function readAndValidatePackManifest(file: string): Promise<ContentLoadError[]> {
  const parsed = await Effect.runPromise(Effect.either(readJson(file)));
  if (Either.isLeft(parsed)) return parsed.left;

  const decoded = parsePackManifest(parsed.right, relativeName(file));
  if (Either.isRight(decoded)) return [];
  return decoded.left;
}

function readJson(file: string): Effect.Effect<unknown, ContentLoadError[]> {
  return Effect.tryPromise({
    try: async () => JSON.parse(await readFile(file, "utf8")) as unknown,
    catch: (err) => [toValidationError(file, err)],
  });
}

function toValidationError(file: string, err: unknown): ContentLoadError {
  const message = err instanceof Error ? err.message : String(err);
  return { path: relativeName(file), message };
}

function relativeName(file: string): string {
  const idx = file.indexOf("content/");
  return idx >= 0 ? file.slice(idx) : file;
}
