import { Schema } from "effect";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

const JobKindSchema = Schema.Literal(
  "chop",
  "haul",
  "gather",
  "eat",
  "buildHaul",
  "labor",
  "buildingHaul",
  "workplaceWork",
  "buildingGather",
  "eatFromBuilding",
  "treat",
  "bucketBrigade",
);

const AgeRequirementSchema = Schema.Literal("child", "adult", "elder");

const YieldModifierSchema = Schema.Struct({
  base: Schema.Number.pipe(Schema.nonNegative()),
  withTool: Schema.optional(Schema.Number.pipe(Schema.nonNegative())),
});

export const ProfessionDefSchema = Schema.Struct({
  id: IdSchema,
  schemaVersion: SchemaVersionSchema,
  contentVersion: ContentVersionSchema,
  name: Schema.NonEmptyString,
  extends: Schema.optional(IdSchema),
  jobs: Schema.optionalWith(Schema.Array(JobKindSchema), { default: () => [] }),
  tool: Schema.optional(Schema.Literal("tool")),
  yield: Schema.optionalWith(YieldModifierSchema, {
    default: () => ({ base: 1.0 }),
  }),
  requiredAge: Schema.optionalWith(AgeRequirementSchema, { default: () => "adult" }),
  fallbackToLaborer: Schema.optionalWith(Schema.Boolean, { default: () => true }),
  deprecated: Schema.optional(Schema.Boolean),
});

export type ProfessionDef = typeof ProfessionDefSchema.Type;
export type JobKind = typeof JobKindSchema.Type;
export type AgeRequirement = typeof AgeRequirementSchema.Type;
