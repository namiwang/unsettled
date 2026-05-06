import type { World } from "../../runtime/world";
import { decodeSnapshot } from "./decode";
import { encodeSnapshot } from "./encode";
import { type SnapshotState } from "./format";
import { hashSnapshot } from "./hash";

export { decodeSnapshot, SnapshotDecodeError } from "./decode";
export { encodeSnapshot } from "./encode";
export {
  SNAPSHOT_MAGIC,
  SNAPSHOT_MAGIC_BYTES,
  SNAPSHOT_VERSION,
  type SnapshotState,
} from "./format";
export { hashSnapshot } from "./hash";

export interface SimSnapshotInput {
  tick: number;
  contentVersion: string;
  world: World;
}

export interface SimSnapshot {
  bytes: Uint8Array;
  hash: string;
  state: SnapshotState;
}

/**
 * Encode + hash in one step. Used by the dev panel, save layer (phase
 * 2.4), and the replay harness (phase 1.4). Pure: same input ⇒ identical
 * `bytes` and `hash`.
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
  return { bytes, hash: hashSnapshot(bytes), state };
}

/** decode a snapshot byte stream; throws `SnapshotDecodeError` on mismatch */
export function loadSnapshot(bytes: Uint8Array): SnapshotState {
  return decodeSnapshot(bytes);
}
