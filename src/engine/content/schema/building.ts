import { Schema } from "effect";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

const NonNegativeIntSchema = Schema.Number.pipe(Schema.int(), Schema.nonNegative());
const PositiveIntSchema = Schema.Number.pipe(Schema.int(), Schema.positive());

/**
 * Building composition. All sub-blocks are optional — a minimal building can
 * declare only id + footprint and still validate (see data-model.md).
 */
const FootprintSchema = Schema.Struct({
  w: PositiveIntSchema,
  h: PositiveIntSchema,
  placeBitmap: Schema.optional(Schema.String),
});

const BuildRequirementSchema = Schema.Struct({
  resource: IdSchema,
  count: PositiveIntSchema,
});

const BuildSchema = Schema.Struct({
  workRequired: Schema.optionalWith(NonNegativeIntSchema, { default: () => 0 }),
  buildRequirement: Schema.optionalWith(Schema.Array(BuildRequirementSchema), {
    default: () => [],
  }),
});

const WorkSchema = Schema.Struct({
  default: Schema.optionalWith(NonNegativeIntSchema, { default: () => 0 }),
  min: Schema.optionalWith(NonNegativeIntSchema, { default: () => 0 }),
  max: Schema.optionalWith(NonNegativeIntSchema, { default: () => 0 }),
  allowCountChange: Schema.optional(Schema.Boolean),
});

const StorageSchema = Schema.Struct({
  flags: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
  volumeLimit: Schema.optionalWith(NonNegativeIntSchema, { default: () => 0 }),
});

export const BuildingDefSchema = Schema.Struct({
  id: IdSchema,
  schemaVersion: SchemaVersionSchema,
  contentVersion: ContentVersionSchema,
  name: Schema.NonEmptyString,
  extends: Schema.optional(IdSchema),
  footprint: Schema.optional(FootprintSchema),
  build: Schema.optional(BuildSchema),
  work: Schema.optional(WorkSchema),
  storage: Schema.optional(StorageSchema),
  tags: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
  deprecated: Schema.optional(Schema.Boolean),
});

export type BuildingDef = typeof BuildingDefSchema.Type;
