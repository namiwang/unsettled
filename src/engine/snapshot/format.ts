/**
 * Snapshot binary layout (little-endian throughout):
 *
 *   magic         : 4 bytes ASCII "USIM"
 *   snapshotVer   : u16
 *   tick          : u32
 *   seed          : u64 (low u32 then high u32)
 *   contentVer    : u16 length + utf8 bytes
 *   width         : u32
 *   height        : u32
 *   terrainBytes  : width × height × u8
 *   entityCount   : u32 (always 0 in v0.1.3 — agents land in 1.4)
 *
 * Versioning policy: bump `SNAPSHOT_VERSION` for any layout change. Phase
 * 2.4 introduces a migration runner; until then, decode rejects any
 * mismatch outright.
 */

export const SNAPSHOT_MAGIC = new Uint8Array([0x55, 0x53, 0x49, 0x4d]); // "USIM"
export const SNAPSHOT_MAGIC_BYTES = 4;
export const SNAPSHOT_VERSION = 1;

export interface SnapshotState {
  tick: number;
  seed: bigint;
  contentVersion: string;
  width: number;
  height: number;
  terrain: Uint8Array;
  /** placeholder — populated from phase 1.4 when agents come online */
  entityCount: number;
}
