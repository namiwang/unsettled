import type { World } from "../../runtime/world";
import { decodeSnapshot } from "./decode";
import { encodeSnapshot } from "./encode";
import { type SnapshotState } from "./format";

export { decodeSnapshot, SnapshotDecodeError } from "./decode";
export { encodeSnapshot } from "./encode";
export {
  SNAPSHOT_MAGIC,
  SNAPSHOT_MAGIC_BYTES,
  SNAPSHOT_VERSION,
  type SnapshotState,
} from "./format";

export interface SimSnapshotInput {
  tick: number;
  contentVersion: string;
  world: World;
}

export interface SimSnapshot {
  bytes: Uint8Array;
  state: SnapshotState;
}

/**
 * Encode the current sim state in one step. Used by the dev panel and the
 * future save layer (phase 2.4). Pure: same input ⇒ identical `bytes`.
 *
 * The codec stays sim-pure so save/load can layer on a checksum and
 * migration runner in phase 2.4 without touching this module.
 */
export function takeSnapshot(input: SimSnapshotInput): SimSnapshot {
  const state: SnapshotState = {
    tick: input.tick,
    seed: input.world.seed,
    contentVersion: input.contentVersion,
    width: input.world.terrain.width,
    height: input.world.terrain.height,
    terrain: input.world.terrain.cells,
    entityCount: 0,
  };
  const bytes = encodeSnapshot(state);
  return { bytes, state };
}

/** decode a snapshot byte stream; throws `SnapshotDecodeError` on mismatch */
export function loadSnapshot(bytes: Uint8Array): SnapshotState {
  return decodeSnapshot(bytes);
}
