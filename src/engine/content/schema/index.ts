import { z } from "zod";

import { BuildingDefSchema } from "./building";
import { ContentVersionSchema, SchemaVersionSchema } from "./common";
import { ProfessionDefSchema } from "./profession";
import { ResourceDefSchema } from "./resource";

/**
 * Manifest = the root content document. The bundle on disk is split across
 * `manifest.json` (this) plus per-type files referenced via `files`. The
 * loader merges them into a `ContentBundle` shaped like this object.
 */
export const ManifestSchema = z
  .object({
    contentVersion: ContentVersionSchema,
    schemaVersions: z
      .object({
        resource: SchemaVersionSchema,
        building: SchemaVersionSchema,
        profession: SchemaVersionSchema,
      })
      .strict(),
    files: z
      .object({
        resources: z.array(z.string()).default([]),
        buildings: z.array(z.string()).default([]),
        professions: z.array(z.string()).default([]),
      })
      .strict()
      .default({ resources: [], buildings: [], professions: [] }),
  })
  .strict();

export type Manifest = z.infer<typeof ManifestSchema>;

export const ContentBundleSchema = z
  .object({
    contentVersion: ContentVersionSchema,
    resources: z.array(ResourceDefSchema).default([]),
    buildings: z.array(BuildingDefSchema).default([]),
    professions: z.array(ProfessionDefSchema).default([]),
  })
  .strict();

export type ContentBundle = z.infer<typeof ContentBundleSchema>;

export { BuildingDefSchema, ProfessionDefSchema, ResourceDefSchema };
export type { BuildingDef } from "./building";
export type { ProfessionDef } from "./profession";
export type { RawMaterialFlag, ResourceDef } from "./resource";
