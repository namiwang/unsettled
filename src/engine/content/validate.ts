import { type ZodError } from "zod";

import {
  type BuildingDef,
  BuildingDefSchema,
  type ContentBundle,
  type Manifest,
  ManifestSchema,
  type ProfessionDef,
  ProfessionDefSchema,
  type ResourceDef,
  ResourceDefSchema,
} from "./schema";
import type { ContentLoadError } from "./types";

export interface ParsedBundle {
  manifest: Manifest;
  bundle: ContentBundle;
}

/**
 * Pure validator. Used by the Vite plugin (build-time) and the runtime
 * loader (boot-time). Both read JSON elsewhere and hand it to this fn.
 */
export function parseBundle(input: {
  manifest: unknown;
  resources: unknown;
  buildings: unknown;
  professions: unknown;
}): { ok: true; result: ParsedBundle } | { ok: false; errors: ContentLoadError[] } {
  const errors: ContentLoadError[] = [];

  const manifestParsed = ManifestSchema.safeParse(input.manifest);
  if (!manifestParsed.success) {
    errors.push(...zodToErrors(manifestParsed.error, "manifest.json"));
  }

  const resources: ResourceDef[] = [];
  ensureArray(input.resources, "resources.json", errors).forEach((entry, i) => {
    const r = ResourceDefSchema.safeParse(entry);
    if (r.success) resources.push(r.data);
    else errors.push(...zodToErrors(r.error, `resources.json[${i}]`));
  });

  const buildings: BuildingDef[] = [];
  ensureArray(input.buildings, "buildings.json", errors).forEach((entry, i) => {
    const r = BuildingDefSchema.safeParse(entry);
    if (r.success) buildings.push(r.data);
    else errors.push(...zodToErrors(r.error, `buildings.json[${i}]`));
  });

  const professions: ProfessionDef[] = [];
  ensureArray(input.professions, "professions.json", errors).forEach((entry, i) => {
    const r = ProfessionDefSchema.safeParse(entry);
    if (r.success) professions.push(r.data);
    else errors.push(...zodToErrors(r.error, `professions.json[${i}]`));
  });

  if (!manifestParsed.success || errors.length > 0) {
    return { ok: false, errors };
  }

  const manifest = manifestParsed.data;
  const bundle: ContentBundle = {
    contentVersion: manifest.contentVersion,
    resources,
    buildings,
    professions,
  };

  return { ok: true, result: { manifest, bundle } };
}

function ensureArray(value: unknown, file: string, errors: ContentLoadError[]): unknown[] {
  if (Array.isArray(value)) return value;
  errors.push({ path: file, message: "expected an array of definitions" });
  return [];
}

function zodToErrors(err: ZodError, file: string): ContentLoadError[] {
  return err.issues.map((issue) => ({
    path: `${file}${issue.path.length > 0 ? `:${issue.path.join(".")}` : ""}`,
    message: issue.message,
  }));
}
