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
 *   terrainBytes  : width x height x u8
 *   entityCount   : u32
 *   citizens      : repeated entityCount records:
 *     id          : u32
 *     tile        : u16 x, u16 y
 *     prevTile    : u16 x, u16 y
 *     state       : u8 (0 idle, 1 moving, 2 stuck)
 *     facing      : u8 direction code
 *     pathStep    : u16
 *     targetTile  : u16 x, u16 y
 *     stuck       : u8 count, u8 ticksAtLastTile
 *     pathLen     : u16
 *     pathBytes   : pathLen x u8 direction codes
 *
 * Versioning policy: bump SNAPSHOT_VERSION for any layout change. Phase
 * 2.4 introduces a migration runner; until then, decode rejects any
 * mismatch outright.
 */

export const SNAPSHOT_MAGIC = new Uint8Array([0x55, 0x53, 0x49, 0x4d]); // "USIM"
export const SNAPSHOT_MAGIC_BYTES = 4;
export const SNAPSHOT_VERSION = 2;

export interface SnapshotCitizen {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly prevTileX: number;
  readonly prevTileY: number;
  readonly state: number;
  readonly facing: number;
  readonly pathStep: number;
  readonly targetTileX: number;
  readonly targetTileY: number;
  readonly stuckCount: number;
  readonly ticksAtLastTile: number;
  readonly path: Uint8Array;
}

export interface SnapshotState {
  tick: number;
  seed: bigint;
  contentVersion: string;
  width: number;
  height: number;
  terrain: Uint8Array;
  entityCount: number;
  citizens: readonly SnapshotCitizen[];
}
