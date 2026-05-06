import { parseReplayFixture, type ReplayFixture } from "./format";
import { type ReplayResult, runReplay, type RunReplayOptions } from "./runner";

export interface ReplayCheck {
  ok: boolean;
  /** xxhash64 hex digest the runner produced */
  actual: string;
  /** xxhash64 hex digest the fixture asserts */
  expected: string;
  /** how many ticks the run advanced the sim */
  ticks: number;
  /** human-friendly reason if `ok` is false */
  reason?: string;
}

/**
 * Validates a fixture document, runs it, and compares the runner's hash
 * against `expected.hash`. Returns a structured result so test
 * frameworks can format the diff however they like.
 */
export function runFixture(
  fixture: unknown,
  options: RunReplayOptions = {},
): ReplayCheck {
  const parsed = parseReplayFixture(fixture);
  const result = runReplay(parsed, options);
  const ok = result.hash === parsed.expected.hash;
  return {
    ok,
    actual: result.hash,
    expected: parsed.expected.hash,
    ticks: result.ticks,
    ...(ok ? {} : { reason: `hash mismatch after ${result.ticks} ticks` }),
  };
}

export type { ReplayFixture, ReplayResult };
