import { Schema } from "effect";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

const PositiveIntSchema = Schema.Number.pipe(Schema.int(), Schema.positive());

/**
 * Mirrors `RawMaterialFlags` from the kit (see notes/tech/data/data-model.md).
 * Phase 1 keeps the set lean; later phases extend it as recipes need.
 */
export const RawMaterialFlagSchema = Schema.Literal(
  "Wood",
  "Stone",
  "Iron",
  "Tool",
  "Fuel",
  "WoodFuel",
  "CoalFuel",
  "Health",
  "Clothing",
  "Textile",
  "Alcohol",
  "Edible",
  "Protein",
  "Fruit",
  "Vegetable",
  "Grain",
  "Custom0",
  "Custom1",
  "Custom2",
  "Custom3",
  "Custom4",
  "Custom5",
  "Custom6",
  "Custom7",
  "Custom8",
  "Custom9",
);

export type RawMaterialFlag = typeof RawMaterialFlagSchema.Type;

export const ResourceDefSchema = Schema.Struct({
  id: IdSchema,
  schemaVersion: SchemaVersionSchema,
  contentVersion: ContentVersionSchema,
  name: Schema.NonEmptyString,
  flags: Schema.optionalWith(Schema.Array(RawMaterialFlagSchema), { default: () => [] }),
  stackSize: Schema.optionalWith(PositiveIntSchema, { default: () => 50 }),
  weight: Schema.optionalWith(Schema.Number.pipe(Schema.nonNegative()), { default: () => 1 }),
  deprecated: Schema.optional(Schema.Boolean),
});

export type ResourceDef = typeof ResourceDefSchema.Type;
