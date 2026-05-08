import { Schema } from "effect";

import type { ContentLoadError } from "../../engine/content/types";
import { decodeContent } from "../../engine/content/validate";

const PACK_ID_PATTERN = /^pack\.[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*$/;
const PACK_VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const RELATIVE_PACK_PATH_PATTERN =
  /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\/\/)(?!.*\\)[A-Za-z0-9._/-]+$/;
const JSON_PATH_PATTERN = /\.json$/i;
const ATLAS_PATH_PATTERN = /\.(?:json|png|jpg|jpeg|webp)$/i;

/**
 * Content pack ids are regular content ids scoped to the pack namespace.
 * Examples: `pack.maritime`, `pack.nami.maritime`.
 */
export const PackIdSchema = Schema.String.pipe(
  Schema.minLength(6),
  Schema.filter((id) => PACK_ID_PATTERN.test(id) || "id must be `pack.<name>` lowercase snake_case"),
);

export const PackVersionSchema = Schema.String.pipe(
  Schema.filter(
    (version) => PACK_VERSION_PATTERN.test(version) || "version must be semver (e.g. 1.0.0)",
  ),
);

export const PackRelativePathSchema = Schema.NonEmptyString.pipe(
  Schema.filter(
    (path) =>
      RELATIVE_PACK_PATH_PATTERN.test(path) ||
      "path must be relative to the pack root without '..', duplicate '/', or backslashes",
  ),
);

export const PackContentPathSchema = PackRelativePathSchema.pipe(
  Schema.filter((path) => JSON_PATH_PATTERN.test(path) || "content entries must point to .json files"),
);

export const PackAtlasPathSchema = PackRelativePathSchema.pipe(
  Schema.filter(
    (path) => ATLAS_PATH_PATTERN.test(path) || "atlas entries must point to .json or image files",
  ),
);

const UniqueContentPathArraySchema = Schema.Array(PackContentPathSchema).pipe(
  Schema.filter((paths) => unique(paths) || "content path entries must be unique"),
);

const UniqueAtlasPathArraySchema = Schema.Array(PackAtlasPathSchema).pipe(
  Schema.filter((paths) => unique(paths) || "atlas path entries must be unique"),
);

export const PackContentSchema = Schema.Struct({
  resources: Schema.optional(UniqueContentPathArraySchema),
  buildings: Schema.optional(UniqueContentPathArraySchema),
  professions: Schema.optional(UniqueContentPathArraySchema),
  scenarios: Schema.optional(UniqueContentPathArraySchema),
});

export const PackDependenciesSchema = Schema.Record({
  key: PackIdSchema,
  value: PackVersionSchema,
});

export const PackManifestSchema = Schema.Struct({
  id: PackIdSchema,
  version: PackVersionSchema,
  name: Schema.NonEmptyString,
  dependsOn: Schema.optional(PackDependenciesSchema),
  content: PackContentSchema,
  atlases: Schema.optional(UniqueAtlasPathArraySchema),
});

export type PackContent = typeof PackContentSchema.Type;
export type PackManifest = typeof PackManifestSchema.Type;

export type PackManifestJsonParseResult =
  | { ok: true; value: PackManifest }
  | { ok: false; errors: ContentLoadError[]; parseError?: string };

export function parsePackManifest(value: unknown, file = "pack.json") {
  return decodeContent(PackManifestSchema, value, file);
}

export function parsePackManifestJson(text: string, file = "pack.json"): PackManifestJsonParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (err) {
    return {
      ok: false,
      errors: [],
      parseError: err instanceof Error ? err.message : "Invalid JSON",
    };
  }

  const decoded = parsePackManifest(parsed, file);
  if (decoded._tag === "Right") return { ok: true, value: decoded.right };
  return { ok: false, errors: decoded.left };
}

function unique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}
