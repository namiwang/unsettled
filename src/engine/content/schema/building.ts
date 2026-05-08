import { Schema } from "effect";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

const NonNegativeIntSchema = Schema.Number.pipe(Schema.int(), Schema.nonNegative());
const PositiveIntSchema = Schema.Number.pipe(Schema.int(), Schema.positive());
const TerrainNameSchema = Schema.Literal("grass", "sand", "forest", "road", "path");

/**
 * Building composition. Sub-blocks stay compact, but Phase 2.2 adds the
 * construction pieces needed by placement, hauling, labor, and homes.
 */
const FootprintSchema = Schema.Struct({
  w: PositiveIntSchema,
  h: PositiveIntSchema,
  placeBitmap: Schema.optional(Schema.String),
  tiles: Schema.optionalWith(Schema.Array(Schema.Array(NonNegativeIntSchema)), {
    default: () => [],
  }),
  allowedTerrain: Schema.optionalWith(Schema.Array(TerrainNameSchema), {
    default: () => ["grass", "forest"],
  }),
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

const RecipeResourceLineSchema = Schema.Struct({
  resource: IdSchema,
  count: PositiveIntSchema,
});

const ProduceSchema = Schema.Struct({
  recipe: IdSchema,
  inputs: Schema.optionalWith(Schema.Array(RecipeResourceLineSchema), { default: () => [] }),
  outputs: Schema.optionalWith(Schema.Array(RecipeResourceLineSchema), { default: () => [] }),
  workTicks: PositiveIntSchema,
  profession: Schema.optional(IdSchema),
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

const DecorationOffsetSchema = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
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
  produce: Schema.optional(ProduceSchema),
  serviceRadius: Schema.optional(NonNegativeIntSchema),
  capacity: Schema.optionalWith(NonNegativeIntSchema, { default: () => 0 }),
  depth: Schema.optionalWith(NonNegativeIntSchema, { default: () => 0 }),
  decorationOffsets: Schema.optionalWith(Schema.Array(DecorationOffsetSchema), {
    default: () => [],
  }),
  tags: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
  deprecated: Schema.optional(Schema.Boolean),
});

export type BuildingDef = typeof BuildingDefSchema.Type;
