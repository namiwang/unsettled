import { createStreams, type Streams } from "./streams";

export { foldU64ToU32, splitmix64 } from "./splitmix64";
export { createRngStream, type RngStream } from "./stream";
export { STREAM_NAMES, type StreamName, type Streams } from "./streams";

/**
 * Sole entry point for the 7-stream PRNG. Pass a `bigint` world seed; you
 * receive a frozen object mapping every stream name to an independent
 * `RngStream`. Reseeding from the same value reproduces every output.
 */
export function createRng(seed: bigint): Streams {
  return createStreams(seed);
}
