import { Schema } from "effect";

import { BuildingDefSchema } from "./building";
import { ContentVersionSchema, SchemaVersionSchema } from "./common";
import { ProfessionDefSchema } from "./profession";
import { ResourceDefSchema } from "./resource";

/**
 * Manifest = the root content document. The bundle on disk is split across
 * `manifest.json` (this) plus per-type files referenced via `files`. The
 * loader merges them into a `ContentBundle` shaped like this object.
 */
const ContentFilesSchema = Schema.Struct({
  resources: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
  buildings: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
  professions: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
});

export const ManifestSchema = Schema.Struct({
  contentVersion: ContentVersionSchema,
  schemaVersions: Schema.Struct({
    resource: SchemaVersionSchema,
    building: SchemaVersionSchema,
    profession: SchemaVersionSchema,
  }),
  files: Schema.optionalWith(ContentFilesSchema, {
    default: () => ({ resources: [], buildings: [], professions: [] }),
  }),
});

export type Manifest = typeof ManifestSchema.Type;

export const ContentBundleSchema = Schema.Struct({
  contentVersion: ContentVersionSchema,
  resources: Schema.optionalWith(Schema.Array(ResourceDefSchema), { default: () => [] }),
  buildings: Schema.optionalWith(Schema.Array(BuildingDefSchema), { default: () => [] }),
  professions: Schema.optionalWith(Schema.Array(ProfessionDefSchema), { default: () => [] }),
});

export type ContentBundle = typeof ContentBundleSchema.Type;

export { BuildingDefSchema, ProfessionDefSchema, ResourceDefSchema };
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
