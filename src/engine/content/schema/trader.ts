import { Schema } from "effect";

import { ContentVersionSchema, IdSchema, SchemaVersionSchema } from "./common";

const NonNegativeIntSchema = Schema.Number.pipe(Schema.int(), Schema.nonNegative());
const PositiveIntSchema = Schema.Number.pipe(Schema.int(), Schema.positive());

const TradePriceSchema = Schema.Struct({
  resource: IdSchema,
  count: PositiveIntSchema,
});

const CropUnlockSchema = Schema.Struct({
  id: IdSchema,
  name: Schema.NonEmptyString,
});

export const TraderGoodDefSchema = Schema.Struct({
  id: IdSchema,
  resource: IdSchema,
  count: PositiveIntSchema,
  price: TradePriceSchema,
  unlockCrop: Schema.optional(CropUnlockSchema),
  livestock: Schema.optionalWith(Schema.Boolean, { default: () => false }),
});

export const TraderDefSchema = Schema.Struct({
  id: IdSchema,
  schemaVersion: SchemaVersionSchema,
  contentVersion: ContentVersionSchema,
  name: Schema.NonEmptyString,
  firstArrivalTick: NonNegativeIntSchema,
  arrivalIntervalTicks: PositiveIntSchema,
  stayTicks: PositiveIntSchema,
  stockSize: PositiveIntSchema,
  goods: Schema.Array(TraderGoodDefSchema).pipe(Schema.minItems(1)),
});

export type TraderDef = typeof TraderDefSchema.Type;
export type TraderGoodDef = typeof TraderGoodDefSchema.Type;
