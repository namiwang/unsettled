import { z } from "zod";

/**
 * Stable, namespaced ids: `<type>.<name>` (lower snake_case).
 * Schemas are structural only — no game logic lives here.
 */
export const IdSchema = z
  .string()
  .min(3)
  .regex(/^[a-z][a-z0-9_]*\.[a-z0-9_]+(?:\.[a-z0-9_]+)*$/, {
    message: "id must be `<type>.<name>` lowercase snake_case",
  });

export const SchemaVersionSchema = z.number().int().nonnegative();
export const ContentVersionSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, {
    message: "contentVersion must be semver-shaped (e.g. 0.1.0)",
  });
