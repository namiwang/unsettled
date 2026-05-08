import { Schema } from "effect";

import { BuildingDefSchema } from "./building";
import { ContentVersionSchema, SchemaVersionSchema } from "./common";
import { ProfessionDefSchema } from "./profession";
import { ResourceDefSchema } from "./resource";
import { TraderDefSchema } from "./trader";

/**
 * Manifest = the root content document. The bundle on disk is split across
 * `manifest.json` (this) plus per-type files referenced via `files`. The
 * loader merges them into a `ContentBundle` shaped like this object.
 */
const ContentFilesSchema = Schema.Struct({
  resources: Schema.optional(Schema.Array(Schema.String)),
  buildings: Schema.optional(Schema.Array(Schema.String)),
  professions: Schema.optional(Schema.Array(Schema.String)),
  traders: Schema.optional(Schema.Array(Schema.String)),
});

export const ManifestSchema = Schema.Struct({
  contentVersion: ContentVersionSchema,
  schemaVersions: Schema.Struct({
    resource: SchemaVersionSchema,
    building: SchemaVersionSchema,
    profession: SchemaVersionSchema,
    trader: Schema.optional(SchemaVersionSchema),
  }),
  files: Schema.optionalWith(ContentFilesSchema, {
    default: () => ({}),
  }),
});

export type Manifest = typeof ManifestSchema.Type;

export const ContentBundleSchema = Schema.Struct({
  contentVersion: ContentVersionSchema,
  resources: Schema.optionalWith(Schema.Array(ResourceDefSchema), { default: () => [] }),
  buildings: Schema.optionalWith(Schema.Array(BuildingDefSchema), { default: () => [] }),
  professions: Schema.optionalWith(Schema.Array(ProfessionDefSchema), { default: () => [] }),
  traders: Schema.optional(Schema.Array(TraderDefSchema)),
});

export type ContentBundle = typeof ContentBundleSchema.Type;

export { BuildingDefSchema, ProfessionDefSchema, ResourceDefSchema, TraderDefSchema };
export type { BuildingDef } from "./building";
export {
  isRawMaterialFlag,
  RAW_MATERIAL_FLAGS,
  RAW_MATERIAL_SUB_FLAGS,
  RawMaterialFlagSchema,
  RawMaterialSubFlagSchema,
} from "./flags";
export type { ProfessionDef } from "./profession";
export type { RawMaterialFlag, RawMaterialSubFlag, ResourceDef } from "./resource";
export type { TraderDef, TraderGoodDef } from "./trader";
