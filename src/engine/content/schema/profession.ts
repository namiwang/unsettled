import { z } from "zod";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

export const ProfessionDefSchema = z
  .object({
    id: IdSchema,
    schemaVersion: SchemaVersionSchema,
    contentVersion: ContentVersionSchema,
    name: z.string().min(1),
    extends: IdSchema.optional(),
    fallbackToLaborer: z.boolean().default(true),
    deprecated: z.boolean().optional(),
  })
  .strict();

export type ProfessionDef = z.infer<typeof ProfessionDefSchema>;
