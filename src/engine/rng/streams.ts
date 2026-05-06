import { foldU64ToU32, splitmix64 } from "./splitmix64";
import { createRngStream, type RngStream } from "./stream";

/**
 * Stream names are part of the determinism contract — see
 * notes/tech/runtime/determinism.md. Order is fixed: SplitMix64 derives
 * stream seeds in this exact sequence, so adding a new stream at the end
 * does not perturb existing streams' outputs.
 *
 * `cosmetic` is renderer/UI only; it is **not** part of the snapshot or
 * replay hash and may diverge across replays.
 */
export const STREAM_NAMES = [
  "world",
  "weather",
  "births",
  "events",
  "jobs",
  "ai",
  "cosmetic",
] as const;

export type StreamName = (typeof STREAM_NAMES)[number];

export type Streams = Readonly<Record<StreamName, RngStream>>;

export function createStreams(seed: bigint): Streams {
  const mix = splitmix64(seed);
  const streams = {} as Record<StreamName, RngStream>;
  for (const name of STREAM_NAMES) {
    streams[name] = createRngStream(foldU64ToU32(mix.next()));
  }
  return Object.freeze(streams);
}
