import { Either, Schema } from "effect";
import { unzipSync } from "fflate";

import {
  type BuildingDef,
  BuildingDefSchema,
  type ProfessionDef,
  ProfessionDefSchema,
  type ResourceDef,
  ResourceDefSchema,
} from "../../engine/content/schema";
import type { ContentLoadError } from "../../engine/content/types";
import { decodeContent } from "../../engine/content/validate";
import type { PersistenceAdapter } from "../../engine/persistence";
import { parseScenarioManifestJson, type ScenarioManifest } from "../../runtime/scenario";
import {
  type ContentRegistry,
  mergeContentPackIntoRegistry,
  validateContentPackMerge,
} from "../registry";
import { type PackManifest, parsePackManifestJson } from "../schema/pack";
import {
  type ContentPackConflictOptions,
  normalizePackConflictResolutions,
} from "./conflicts";
import type {
  LoadedContentPack,
  PackAtlasAsset,
  PackConflictResolution,
  PackContentDefinitions,
} from "./types";

const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

const JSON_EXTENSION = ".json";
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const EXECUTABLE_EXTENSIONS = new Set([
  ".bat",
  ".cmd",
  ".com",
  ".cjs",
  ".dll",
  ".dylib",
  ".exe",
  ".html",
  ".js",
  ".mjs",
  ".msi",
  ".ps1",
  ".sh",
  ".so",
  ".svg",
  ".ts",
  ".tsx",
  ".wasm",
]);

export interface PackLoaderLimits {
  readonly maxZipBytes: number;
  readonly maxUnpackedBytes: number;
  readonly maxFileBytes: number;
  readonly maxFiles: number;
}

export const DEFAULT_PACK_LOADER_LIMITS: PackLoaderLimits = {
  maxZipBytes: 2 * 1024 * 1024,
  maxUnpackedBytes: 8 * 1024 * 1024,
  maxFileBytes: 2 * 1024 * 1024,
  maxFiles: 64,
};

export interface PackLoadOptions {
  readonly limits?: Partial<PackLoaderLimits>;
}

export type PackLoadResult =
  | { readonly ok: true; readonly pack: LoadedContentPack }
  | { readonly ok: false; readonly errors: ContentLoadError[] };

export interface PackInstallOptions extends PackLoadOptions {
  readonly adapter: PersistenceAdapter;
  readonly registry?: ContentRegistry;
  readonly packs?: readonly LoadedContentPack[];
  readonly conflictResolutions?: readonly PackConflictResolution[];
}

export type PackInstallResult = PackLoadResult;

class PackValidationException extends Error {
  constructor(readonly errors: ContentLoadError[]) {
    super(errors.map((error) => `${error.path}: ${error.message}`).join("; "));
    this.name = "PackValidationException";
  }
}

type JsonFileResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly errors: ContentLoadError[] };

type TextFileResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly errors: ContentLoadError[] };

type DecodeArrayResult<T> =
  | { readonly ok: true; readonly values: readonly T[] }
  | { readonly ok: false; readonly errors: ContentLoadError[] };

export function loadContentPackZip(
  zipBytes: Uint8Array,
  options: PackLoadOptions = {},
): PackLoadResult {
  const limits = resolveLimits(options.limits);
  if (zipBytes.byteLength === 0) {
    return errorResult("zip", "pack ZIP is empty");
  }
  if (zipBytes.byteLength > limits.maxZipBytes) {
    return errorResult(
      "zip",
      `pack ZIP is ${zipBytes.byteLength} bytes; limit is ${limits.maxZipBytes} bytes`,
    );
  }

  const unpacked = unpackZip(zipBytes, limits);
  if (!unpacked.ok) return { ok: false, errors: unpacked.errors };

  return loadContentPackFiles(unpacked.files, {
    byteLength: zipBytes.byteLength,
    unpackedByteLength: unpacked.unpackedByteLength,
  });
}

export async function installContentPackZip(
  zipBytes: Uint8Array,
  options: PackInstallOptions,
): Promise<PackInstallResult> {
  const loaded = loadContentPackZip(zipBytes, options);
  if (!loaded.ok) return loaded;

  return installLoadedContentPack(loaded.pack, options);
}

export async function installLoadedContentPack(
  pack: LoadedContentPack,
  options: PackInstallOptions,
): Promise<PackInstallResult> {
  const packToInstall = withConflictResolutions(pack, options.conflictResolutions);
  const duplicatePack =
    options.packs?.find((existing) => existing.id === packToInstall.id) ??
    (await options.adapter.getPack(packToInstall.id));
  if (duplicatePack) {
    return errorResult(
      `${packToInstall.id}:pack`,
      `pack id ${packToInstall.id} is already installed as ${duplicatePack.name}@${duplicatePack.version}`,
    );
  }

  if (options.registry) {
    const mergeErrors = validateContentPackMerge(
      options.registry,
      packToInstall,
      conflictOptionsForInstall(options),
    );
    if (mergeErrors.length > 0) return { ok: false, errors: mergeErrors };
  }

  try {
    await options.adapter.putPack(packToInstall);
  } catch (error) {
    return errorResult(
      "IndexedDB:packs",
      error instanceof Error ? error.message : "could not persist content pack",
    );
  }

  if (options.registry) {
    const mergeErrors = mergeContentPackIntoRegistry(
      options.registry,
      packToInstall,
      conflictOptionsForInstall(options),
    );
    if (mergeErrors.length > 0) return { ok: false, errors: mergeErrors };
  }

  return { ok: true, pack: packToInstall };
}

function loadContentPackFiles(
  rawFiles: Map<string, Uint8Array>,
  sizes: { readonly byteLength: number; readonly unpackedByteLength: number },
): PackLoadResult {
  const rooted = stripPackRoot(rawFiles);
  if (!rooted.ok) return { ok: false, errors: rooted.errors };
  const files = rooted.files;
  const manifestText = readTextFile(files, "pack.json");
  if (!manifestText.ok) return { ok: false, errors: manifestText.errors };

  const manifestResult = parsePackManifestJson(manifestText.text, "pack.json");
  if (!manifestResult.ok) {
    return {
      ok: false,
      errors:
        manifestResult.errors.length > 0
          ? manifestResult.errors
          : [{ path: "pack.json", message: manifestResult.parseError ?? "invalid pack manifest" }],
    };
  }
  const manifest = manifestResult.value;

  const referenceErrors = validateManifestReferences(files, manifest);
  if (referenceErrors.length > 0) return { ok: false, errors: referenceErrors };

  const content = readPackContent(files, manifest);
  if (!content.ok) return { ok: false, errors: content.errors };

  const atlases = readAtlasAssets(files, manifest);
  if (!atlases.ok) return { ok: false, errors: atlases.errors };

  const pack: LoadedContentPack = {
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    manifest,
    content: content.value,
    atlases: atlases.value,
    byteLength: sizes.byteLength,
    unpackedByteLength: sizes.unpackedByteLength,
    fileCount: files.size,
  };

  return { ok: true, pack };
}

function unpackZip(
  zipBytes: Uint8Array,
  limits: PackLoaderLimits,
):
  | { readonly ok: true; readonly files: Map<string, Uint8Array>; readonly unpackedByteLength: number }
  | { readonly ok: false; readonly errors: ContentLoadError[] } {
  let fileCount = 0;
  let unpackedByteLength = 0;

  try {
    const raw = unzipSync(zipBytes, {
      filter(file) {
        const name = normalizeZipPath(file.name);
        if (isDirectoryPath(name)) return false;
        validateZipEntry(name, file.originalSize, limits);
        fileCount += 1;
        if (fileCount > limits.maxFiles) {
          throw new PackValidationException([
            { path: "zip", message: `pack contains more than ${limits.maxFiles} files` },
          ]);
        }
        unpackedByteLength += file.originalSize;
        if (unpackedByteLength > limits.maxUnpackedBytes) {
          throw new PackValidationException([
            {
              path: "zip",
              message: `pack unpacks to more than ${limits.maxUnpackedBytes} bytes`,
            },
          ]);
        }
        return true;
      },
    });

    const files = new Map<string, Uint8Array>();
    for (const [rawPath, bytes] of Object.entries(raw).sort(([left], [right]) =>
      left.localeCompare(right),
    )) {
      const path = normalizeZipPath(rawPath);
      if (isDirectoryPath(path)) continue;
      files.set(path, bytes);
    }

    if (files.size === 0) {
      return { ok: false, errors: [{ path: "zip", message: "pack ZIP contains no files" }] };
    }

    return { ok: true, files, unpackedByteLength };
  } catch (error) {
    if (error instanceof PackValidationException) {
      return { ok: false, errors: error.errors };
    }
    return {
      ok: false,
      errors: [
        {
          path: "zip",
          message: `could not read pack ZIP: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
}

function validateZipEntry(path: string, originalSize: number, limits: PackLoaderLimits): void {
  const pathError = validateSafePath(path);
  if (pathError) {
    throw new PackValidationException([{ path, message: pathError }]);
  }
  if (originalSize > limits.maxFileBytes) {
    throw new PackValidationException([
      {
        path,
        message: `file is ${originalSize} bytes; per-file limit is ${limits.maxFileBytes} bytes`,
      },
    ]);
  }
  const extension = extensionForPath(path);
  if (EXECUTABLE_EXTENSIONS.has(extension)) {
    throw new PackValidationException([
      { path, message: "executable or script files are not allowed in content packs" },
    ]);
  }
  if (!isAllowedPackFile(path)) {
    throw new PackValidationException([
      { path, message: "only JSON data and declared atlas images are allowed in content packs" },
    ]);
  }
}

function stripPackRoot(
  files: Map<string, Uint8Array>,
):
  | { readonly ok: true; readonly files: Map<string, Uint8Array> }
  | { readonly ok: false; readonly errors: ContentLoadError[] } {
  if (files.has("pack.json")) return { ok: true, files };

  const candidates = [...files.keys()].filter((path) => path.endsWith("/pack.json"));
  if (candidates.length === 0) {
    return { ok: false, errors: [{ path: "pack.json", message: "pack manifest is missing" }] };
  }
  if (candidates.length > 1) {
    return { ok: false, errors: [{ path: "pack.json", message: "multiple pack manifests found" }] };
  }

  const candidate = candidates[0];
  if (candidate === undefined) {
    return { ok: false, errors: [{ path: "pack.json", message: "pack manifest is missing" }] };
  }
  const prefix = candidate.slice(0, -"pack.json".length);
  const stripped = new Map<string, Uint8Array>();
  for (const [path, bytes] of files) {
    if (!path.startsWith(prefix)) {
      return {
        ok: false,
        errors: [{ path, message: `file is outside pack root ${prefix}` }],
      };
    }
    const nextPath = path.slice(prefix.length);
    if (nextPath.length === 0) continue;
    if (stripped.has(nextPath)) {
      return { ok: false, errors: [{ path: nextPath, message: "duplicate path in pack ZIP" }] };
    }
    stripped.set(nextPath, bytes);
  }
  return { ok: true, files: stripped };
}

function validateManifestReferences(
  files: Map<string, Uint8Array>,
  manifest: PackManifest,
): ContentLoadError[] {
  const errors: ContentLoadError[] = [];
  const atlasPaths = new Set(manifest.atlases ?? []);
  const referenced = new Set(["pack.json", ...contentPaths(manifest), ...atlasPaths]);

  for (const path of referenced) {
    if (!files.has(path)) errors.push({ path, message: "referenced file is missing from pack ZIP" });
  }

  for (const path of [...files.keys()].sort()) {
    if (isImagePath(path) && !atlasPaths.has(path)) {
      errors.push({ path, message: "atlas image must be listed in pack.json atlases" });
    } else if (!referenced.has(path) && !isJsonPath(path)) {
      errors.push({ path, message: "file is not listed in pack.json" });
    }
  }

  return errors;
}

function readPackContent(
  files: Map<string, Uint8Array>,
  manifest: PackManifest,
):
  | { readonly ok: true; readonly value: PackContentDefinitions }
  | { readonly ok: false; readonly errors: ContentLoadError[] } {
  const errors: ContentLoadError[] = [];
  const resources: ResourceDef[] = [];
  const buildings: BuildingDef[] = [];
  const professions: ProfessionDef[] = [];
  const scenarios: ScenarioManifest[] = [];

  readDefinitionFiles(files, manifest.content.resources ?? [], ResourceDefSchema, resources, errors);
  readDefinitionFiles(files, manifest.content.buildings ?? [], BuildingDefSchema, buildings, errors);
  readDefinitionFiles(
    files,
    manifest.content.professions ?? [],
    ProfessionDefSchema,
    professions,
    errors,
  );
  readScenarioFiles(files, manifest.content.scenarios ?? [], scenarios, errors);

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      resources,
      buildings,
      professions,
      scenarios,
    },
  };
}

function readDefinitionFiles<T, I>(
  files: Map<string, Uint8Array>,
  paths: readonly string[],
  schema: Schema.Schema<T, I, never>,
  output: T[],
  errors: ContentLoadError[],
): void {
  for (const path of paths) {
    const json = readJsonFile(files, path);
    if (!json.ok) {
      errors.push(...json.errors);
      continue;
    }
    const decoded = decodeDefinitionArray(schema, json.value, path);
    if (!decoded.ok) {
      errors.push(...decoded.errors);
      continue;
    }
    output.push(...decoded.values);
  }
}

function decodeDefinitionArray<T, I>(
  schema: Schema.Schema<T, I, never>,
  value: unknown,
  path: string,
): DecodeArrayResult<T> {
  if (Array.isArray(value)) {
    const decodedArray = decodeContent(Schema.Array(schema), value, path);
    if (Either.isLeft(decodedArray)) return { ok: false, errors: decodedArray.left };
    return { ok: true, values: decodedArray.right };
  }

  const decodedOne = decodeContent(schema, value, path);
  if (Either.isLeft(decodedOne)) return { ok: false, errors: decodedOne.left };
  return { ok: true, values: [decodedOne.right] };
}

function readScenarioFiles(
  files: Map<string, Uint8Array>,
  paths: readonly string[],
  output: ScenarioManifest[],
  errors: ContentLoadError[],
): void {
  for (const path of paths) {
    const json = readJsonFile(files, path);
    if (!json.ok) {
      errors.push(...json.errors);
      continue;
    }
    const entries = Array.isArray(json.value) ? json.value : [json.value];
    for (let index = 0; index < entries.length; index += 1) {
      const parsed = parseScenarioManifestJson(JSON.stringify(entries[index]));
      if (!parsed.ok) {
        errors.push({
          path: `${path}${entries.length > 1 ? `[${index}]` : ""}`,
          message: parsed.error,
        });
        continue;
      }
      output.push(parsed.manifest);
    }
  }
}

function readAtlasAssets(
  files: Map<string, Uint8Array>,
  manifest: PackManifest,
):
  | { readonly ok: true; readonly value: PackAtlasAsset[] }
  | { readonly ok: false; readonly errors: ContentLoadError[] } {
  const errors: ContentLoadError[] = [];
  const assets: PackAtlasAsset[] = [];
  for (const path of manifest.atlases ?? []) {
    const bytes = files.get(path);
    if (!bytes) {
      errors.push({ path, message: "referenced atlas is missing from pack ZIP" });
      continue;
    }
    if (isJsonPath(path)) {
      const json = readJsonFile(files, path);
      if (!json.ok) {
        errors.push(...json.errors);
        continue;
      }
    }
    assets.push({
      path,
      mediaType: mediaTypeForPath(path),
      byteLength: bytes.byteLength,
      bytes,
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: assets };
}

function readJsonFile(files: Map<string, Uint8Array>, path: string): JsonFileResult {
  const text = readTextFile(files, path);
  if (!text.ok) return text;
  try {
    return { ok: true, value: JSON.parse(text.text) as unknown };
  } catch (error) {
    return {
      ok: false,
      errors: [{ path, message: error instanceof Error ? error.message : "invalid JSON" }],
    };
  }
}

function readTextFile(files: Map<string, Uint8Array>, path: string): TextFileResult {
  const bytes = files.get(path);
  if (!bytes) return { ok: false, errors: [{ path, message: "file is missing from pack ZIP" }] };
  try {
    return { ok: true, text: TEXT_DECODER.decode(bytes) };
  } catch (error) {
    return {
      ok: false,
      errors: [
        {
          path,
          message: `file is not valid UTF-8: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
}

function contentPaths(manifest: PackManifest): string[] {
  return [
    ...(manifest.content.resources ?? []),
    ...(manifest.content.buildings ?? []),
    ...(manifest.content.professions ?? []),
    ...(manifest.content.scenarios ?? []),
  ];
}

function resolveLimits(overrides: Partial<PackLoaderLimits> | undefined): PackLoaderLimits {
  return {
    ...DEFAULT_PACK_LOADER_LIMITS,
    ...overrides,
  };
}

function errorResult(path: string, message: string): PackLoadResult {
  return { ok: false, errors: [{ path, message }] };
}

function withConflictResolutions(
  pack: LoadedContentPack,
  resolutions: readonly PackConflictResolution[] | undefined,
): LoadedContentPack {
  const normalized = normalizePackConflictResolutions([
    ...(pack.conflictResolutions ?? []),
    ...(resolutions ?? []),
  ]);
  return normalized.length > 0 ? { ...pack, conflictResolutions: normalized } : pack;
}

function conflictOptionsForInstall(options: PackInstallOptions): ContentPackConflictOptions {
  return {
    ...(options.packs ? { existingPacks: options.packs } : {}),
    ...(options.conflictResolutions ? { conflictResolutions: options.conflictResolutions } : {}),
  };
}

function normalizeZipPath(path: string): string {
  return path.replace(/^\.\//, "");
}

function validateSafePath(path: string): string | null {
  if (path.length === 0) return "path must not be empty";
  if (path.includes("\0")) return "path must not contain NUL bytes";
  if (path.includes("\\")) return "backslash paths are not allowed";
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return "absolute paths are not allowed";
  if (path.includes("//")) return "duplicate path separators are not allowed";
  const parts = path.split("/");
  if (parts.some((part) => part === "..")) return "path traversal is not allowed";
  if (parts.some((part) => part.length === 0 && part !== parts[parts.length - 1])) {
    return "empty path segments are not allowed";
  }
  return null;
}

function isAllowedPackFile(path: string): boolean {
  return isJsonPath(path) || isImagePath(path);
}

function isJsonPath(path: string): boolean {
  return extensionForPath(path) === JSON_EXTENSION;
}

function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.has(extensionForPath(path));
}

function isDirectoryPath(path: string): boolean {
  return path.endsWith("/");
}

function extensionForPath(path: string): string {
  const name = path.toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot) : "";
}

function mediaTypeForPath(path: string): string {
  const extension = extensionForPath(path);
  switch (extension) {
    case ".json":
      return "application/json";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    default:
      return "application/octet-stream";
  }
}
