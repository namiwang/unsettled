import { Schema } from "effect";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";
import { RawMaterialFlagSchema, RawMaterialSubFlagSchema } from "./flags";

const PositiveIntSchema = Schema.Number.pipe(Schema.int(), Schema.positive());
const NonEmptyFlagsSchema = Schema.Array(RawMaterialFlagSchema).pipe(Schema.minItems(1));

export const ResourceDefSchema = Schema.Struct({
  id: IdSchema,
  schemaVersion: SchemaVersionSchema,
  contentVersion: ContentVersionSchema,
  name: Schema.NonEmptyString,
  extends: Schema.optional(IdSchema),
  flags: NonEmptyFlagsSchema,
  subFlags: Schema.optionalWith(Schema.Array(RawMaterialSubFlagSchema), { default: () => [] }),
  stackSize: Schema.optionalWith(PositiveIntSchema, { default: () => 50 }),
  weight: Schema.optionalWith(Schema.Number.pipe(Schema.nonNegative()), { default: () => 1 }),
  deprecated: Schema.optional(Schema.Boolean),
});

export type ResourceDef = typeof ResourceDefSchema.Type;
export {
  isRawMaterialFlag,
  RAW_MATERIAL_FLAGS,
  RAW_MATERIAL_SUB_FLAGS,
  type RawMaterialFlag,
  RawMaterialFlagSchema,
  type RawMaterialSubFlag,
  RawMaterialSubFlagSchema,
} from "./flags";
