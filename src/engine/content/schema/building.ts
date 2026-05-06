import { z } from "zod";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

/**
 * Building composition. All sub-blocks are optional — a minimal building can
 * declare only id + footprint and still validate (see data-model.md).
 */
const FootprintSchema = z
  .object({
    w: z.number().int().positive(),
    h: z.number().int().positive(),
    placeBitmap: z.string().optional(),
  })
  .strict();

const BuildRequirementSchema = z
  .object({
    resource: IdSchema,
    count: z.number().int().positive(),
  })
  .strict();

const BuildSchema = z
  .object({
    workRequired: z.number().int().nonnegative().default(0),
    buildRequirement: z.array(BuildRequirementSchema).default([]),
  })
  .strict();

const WorkSchema = z
  .object({
    default: z.number().int().nonnegative().default(0),
    min: z.number().int().nonnegative().default(0),
    max: z.number().int().nonnegative().default(0),
    allowCountChange: z.boolean().optional(),
  })
  .strict();

const StorageSchema = z
  .object({
    flags: z.array(z.string()).default([]),
    volumeLimit: z.number().int().nonnegative().default(0),
  })
  .strict();

export const BuildingDefSchema = z
  .object({
    id: IdSchema,
    schemaVersion: SchemaVersionSchema,
    contentVersion: ContentVersionSchema,
    name: z.string().min(1),
    extends: IdSchema.optional(),
    footprint: FootprintSchema.optional(),
    build: BuildSchema.optional(),
    work: WorkSchema.optional(),
    storage: StorageSchema.optional(),
    tags: z.array(z.string()).default([]),
    deprecated: z.boolean().optional(),
  })
  .strict();

export type BuildingDef = z.infer<typeof BuildingDefSchema>;
