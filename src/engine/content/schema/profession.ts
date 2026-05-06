import { Schema } from "effect";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

export const ProfessionDefSchema = Schema.Struct({
  id: IdSchema,
  schemaVersion: SchemaVersionSchema,
  contentVersion: ContentVersionSchema,
  name: Schema.NonEmptyString,
  extends: Schema.optional(IdSchema),
  fallbackToLaborer: Schema.optionalWith(Schema.Boolean, { default: () => true }),
  deprecated: Schema.optional(Schema.Boolean),
});

export type ProfessionDef = typeof ProfessionDefSchema.Type;
