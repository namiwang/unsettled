import { Schema } from "effect";

/**
 * Replay format — see notes/tech/runtime/determinism.md (Replay format).
 *
 * - `seed` is a decimal string so JSON tooling can round-trip a u64
 *   without precision loss; the runner converts to BigInt.
 * - `engineVersion` captures the `@esengine/*` package set at fixture-
 *   write time; mismatch is an audit finding (phase 1.2) and a build
 *   gate from phase 6.2 onward.
 * - `inputs[].kind` is intentionally open in v0.1.4; phases 2.x add the
 *   typed input set and a per-kind payload schema.
 * - `expected.hash` is the lowercase hex xxhash64 of the snapshot bytes
 *   produced after `expected.ticks` ticks.
 */

export const ReplayInputSchema = Schema.Struct({
  atTick: Schema.Number.pipe(Schema.int(), Schema.nonNegative()),
  kind: Schema.String,
  payload: Schema.Unknown,
});

export const ReplayExpectedSchema = Schema.Struct({
  ticks: Schema.Number.pipe(Schema.int(), Schema.nonNegative()),
  hash: Schema.String.pipe(
    Schema.filter((s) => /^[0-9a-f]{16}$/.test(s) || "hash must be 16 lowercase hex chars"),
  ),
});

export const ReplayFixtureSchema = Schema.Struct({
  seed: Schema.String.pipe(
    Schema.filter((s) => /^-?\d+$/.test(s) || "seed must be a decimal string"),
  ),
  engineVersion: Schema.String,
  contentVersion: Schema.String,
  startedAt: Schema.Number.pipe(Schema.int(), Schema.nonNegative()),
  inputs: Schema.Array(ReplayInputSchema),
  expected: ReplayExpectedSchema,
});

export type ReplayFixture = typeof ReplayFixtureSchema.Type;
export type ReplayInput = typeof ReplayInputSchema.Type;

export function parseReplayFixture(value: unknown): ReplayFixture {
  return Schema.decodeUnknownSync(ReplayFixtureSchema, {
    errors: "all",
    onExcessProperty: "error",
  })(value);
}
