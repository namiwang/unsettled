/**
 * Content validation — Phase 6.1
 *
 * Re-exports the engine's Effect Schema validators with a friendlier
 * sync API for use in the dev-only content editor (/dev/validate).
 *
 * Production code should use parseBundleEffect from engine/content/validate.
 */

import { Schema } from "effect";

import {
  BuildingDefSchema,
  ProfessionDefSchema,
  ResourceDefSchema,
  TraderDefSchema,
} from "../engine/content/schema";
import type { ContentLoadError } from "../engine/content/types";
import {
  decodeContent,
  parseBundleEffect,
  type ParseBundleInput,
} from "../engine/content/validate";

export type { ContentLoadError };

export type ContentSchemaType = "building" | "resource" | "profession" | "trader";

export const SCHEMA_TYPES: readonly ContentSchemaType[] = [
  "building",
  "resource",
  "profession",
  "trader",
];

export const SCHEMA_LABELS: Record<ContentSchemaType, string> = {
  building: "Building",
  resource: "Resource",
  profession: "Profession",
  trader: "Trader",
};

const SINGLE_SCHEMAS: Record<ContentSchemaType, Schema.Schema<unknown, unknown>> = {
  building: BuildingDefSchema as Schema.Schema<unknown, unknown>,
  resource: ResourceDefSchema as Schema.Schema<unknown, unknown>,
  profession: ProfessionDefSchema as Schema.Schema<unknown, unknown>,
  trader: TraderDefSchema as Schema.Schema<unknown, unknown>,
};

const ARRAY_SCHEMAS: Record<ContentSchemaType, Schema.Schema<unknown, unknown>> = {
  building: Schema.Array(BuildingDefSchema) as Schema.Schema<unknown, unknown>,
  resource: Schema.Array(ResourceDefSchema) as Schema.Schema<unknown, unknown>,
  profession: Schema.Array(ProfessionDefSchema) as Schema.Schema<unknown, unknown>,
  trader: Schema.Array(TraderDefSchema) as Schema.Schema<unknown, unknown>,
};

/**
 * Validate a single content definition or an array of definitions.
 * Returns an array of errors (empty = valid).
 */
export function validateContent(
  schemaType: ContentSchemaType,
  value: unknown,
): ContentLoadError[] {
  // Try single first, then array
  const singleResult = decodeContent(
    SINGLE_SCHEMAS[schemaType] as Schema.Schema<unknown, unknown, never>,
    value,
    schemaType + ".json",
  );
  if (singleResult._tag === "Right") return [];

  const arrayResult = decodeContent(
    ARRAY_SCHEMAS[schemaType] as Schema.Schema<unknown, unknown, never>,
    value,
    schemaType + ".json",
  );
  if (arrayResult._tag === "Right") return [];

  // Return the single-object errors as they're more readable for one item
  return singleResult._tag === "Left" ? singleResult.left : [];
}

/**
 * Parse raw JSON text into a validated content object.
 * Returns { ok: true, value } or { ok: false, errors }.
 */
export function parseContentJson(
  schemaType: ContentSchemaType,
  jsonText: string,
): { ok: true; value: unknown } | { ok: false; errors: ContentLoadError[]; parseError?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [],
      parseError: err instanceof Error ? err.message : "Invalid JSON",
    };
  }

  const errors = validateContent(schemaType, parsed);
  if (errors.length === 0) return { ok: true, value: parsed };
  return { ok: false, errors };
}

/**
 * Validate a full content bundle (for batch import validation).
 */
export async function validateBundle(input: ParseBundleInput): Promise<ContentLoadError[]> {
  const { Effect } = await import("effect");
  return Effect.runPromise(
    parseBundleEffect(input).pipe(
      Effect.match({
        onFailure: (errors) => errors,
        onSuccess: () => [] as ContentLoadError[],
      }),
    ),
  );
}

/**
 * Format a JSON string with 2-space indentation.
 * Returns the formatted string, or the original if parsing fails.
 */
export function formatJson(jsonText: string): string {
  try {
    return JSON.stringify(JSON.parse(jsonText), null, 2);
  } catch {
    return jsonText;
  }
}
