import { z } from "zod";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

/**
 * Mirrors `RawMaterialFlags` from the kit (see notes/tech/data/data-model.md).
 * Phase 1 keeps the set lean; later phases extend it as recipes need.
 */
export const RawMaterialFlagSchema = z.enum([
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
]);

export type RawMaterialFlag = z.infer<typeof RawMaterialFlagSchema>;

export const ResourceDefSchema = z
  .object({
    id: IdSchema,
    schemaVersion: SchemaVersionSchema,
    contentVersion: ContentVersionSchema,
    name: z.string().min(1),
    flags: z.array(RawMaterialFlagSchema).default([]),
    stackSize: z.number().int().positive().default(50),
    weight: z.number().nonnegative().default(1),
    deprecated: z.boolean().optional(),
  })
  .strict();

export type ResourceDef = z.infer<typeof ResourceDefSchema>;
