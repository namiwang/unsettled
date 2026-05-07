import type { World } from "../../runtime/world";
import { decodeSnapshot } from "./decode";
import { encodeSnapshot } from "./encode";
import { EMPTY_RUNTIME_STATE, type SnapshotCitizen, type SnapshotRuntimeState, type SnapshotState } from "./format";

export { decodeSnapshot, SnapshotDecodeError } from "./decode";
export { encodeSnapshot } from "./encode";
export {
  EMPTY_RUNTIME_STATE,
  SNAPSHOT_MAGIC,
  SNAPSHOT_MAGIC_BYTES,
  SNAPSHOT_VERSION,
  type SnapshotCitizen,
  type SnapshotRuntimeState,
  type SnapshotState,
} from "./format";

export interface SimSnapshotInput {
  tick: number;
  contentVersion: string;
  world: World;
  citizens?: readonly SnapshotCitizen[];
  runtime?: SnapshotRuntimeState;
}

export interface SimSnapshot {
  bytes: Uint8Array;
  state: SnapshotState;
}

export function takeSnapshot(input: SimSnapshotInput): SimSnapshot {
  const citizens: readonly SnapshotCitizen[] = input.citizens ?? [];
  const state: SnapshotState = {
    tick: input.tick,
    seed: input.world.seed,
    contentVersion: input.contentVersion,
    width: input.world.terrain.width,
    height: input.world.terrain.height,
    terrain: input.world.terrain.cells,
    entityCount: citizens.length,
    citizens,
    runtime: input.runtime ?? EMPTY_RUNTIME_STATE,
  };
  const bytes = encodeSnapshot(state);
  return { bytes, state };
}

export function loadSnapshot(bytes: Uint8Array): SnapshotState {
  return decodeSnapshot(bytes);
}
