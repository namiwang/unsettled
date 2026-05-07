import type { World } from "../../runtime/world";
import { decodeSnapshot } from "./decode";
import { encodeSnapshot } from "./encode";
import { type SnapshotCitizen, type SnapshotState } from "./format";

export { decodeSnapshot, SnapshotDecodeError } from "./decode";
export { encodeSnapshot } from "./encode";
export {
  SNAPSHOT_MAGIC,
  SNAPSHOT_MAGIC_BYTES,
  SNAPSHOT_VERSION,
  type SnapshotCitizen,
  type SnapshotState,
} from "./format";

export interface SimSnapshotInput {
  tick: number;
  contentVersion: string;
  world: World;
  citizens?: readonly SnapshotCitizen[];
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
  };
  const bytes = encodeSnapshot(state);
  return { bytes, state };
}

export function loadSnapshot(bytes: Uint8Array): SnapshotState {
  return decodeSnapshot(bytes);
}
