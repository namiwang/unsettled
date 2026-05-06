import { Schema } from "effect";

const ID_PATTERN = /^[a-z][a-z0-9_]*\.[a-z0-9_]+(?:\.[a-z0-9_]+)*$/;
const CONTENT_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/**
 * Stable, namespaced ids: `<type>.<name>` (lower snake_case).
 * Schemas are structural only — no game logic lives here.
 */
export const IdSchema = Schema.String.pipe(
  Schema.minLength(3),
  Schema.filter((id) => ID_PATTERN.test(id) || "id must be `<type>.<name>` lowercase snake_case"),
);

export const SchemaVersionSchema = Schema.Number.pipe(Schema.int(), Schema.nonNegative());
export const ContentVersionSchema = Schema.String.pipe(
  Schema.filter(
    (contentVersion) =>
      CONTENT_VERSION_PATTERN.test(contentVersion) ||
      "contentVersion must be semver-shaped (e.g. 0.1.0)",
  ),
);
