import type { SnapshotState } from "../engine/snapshot";
import type { ChunkGrid } from "../runtime/world";
import type { RendererFrameInput } from "./types";

const EMPTY_ARRAY: readonly never[] = [];

export interface RenderSnapshotView {
  tick: number;
  width: number;
  height: number;
  terrain: Uint8Array | null;
  terrainChunks?: RenderTerrainChunks | null;
  citizens: readonly unknown[];
  resourceNodes: readonly unknown[];
  looseItems: readonly unknown[];
  stockpiles: readonly unknown[];
  buildings: readonly unknown[];
  selectedCitizenIds: readonly number[];
  selectedBuildingId: number | null;
}

export interface RenderTerrainChunks {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: number;
  readonly columns: number;
  readonly rows: number;
  readonly count: number;
  readonly revision: number;
  readonly dirtyChunks: readonly RenderTerrainChunk[];
}

export interface RenderTerrainChunk {
  readonly id: number;
  readonly chunkX: number;
  readonly chunkY: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly revision: number;
}

export interface RenderSnapshotWalkStats {
  terrainCells: number;
  citizens: number;
  resourceNodes: number;
  looseItems: number;
  stockpiles: number;
  buildings: number;
  checksum: number;
}

export function createEmptyRenderSnapshot(): RenderSnapshotView {
  return {
    tick: 0,
    width: 0,
    height: 0,
    terrain: null,
    terrainChunks: null,
    citizens: EMPTY_ARRAY,
    resourceNodes: EMPTY_ARRAY,
    looseItems: EMPTY_ARRAY,
    stockpiles: EMPTY_ARRAY,
    buildings: EMPTY_ARRAY,
    selectedCitizenIds: EMPTY_ARRAY,
    selectedBuildingId: null,
  };
}

export function createRenderSnapshotWalkStats(): RenderSnapshotWalkStats {
  return {
    terrainCells: 0,
    citizens: 0,
    resourceNodes: 0,
    looseItems: 0,
    stockpiles: 0,
    buildings: 0,
    checksum: 0,
  };
}

export function updateRenderSnapshotFromFrame(
  input: RendererFrameInput,
  out: RenderSnapshotView,
): RenderSnapshotView {
  const sim = input.runtime?.sim;
  const world = sim?.getWorld();
  out.tick = input.runtime?.getTick() ?? 0;
  out.width = world?.terrain.width ?? 0;
  out.height = world?.terrain.height ?? 0;
  out.terrain = world?.terrain.cells ?? null;
  out.terrainChunks = world?.terrain.chunks
    ? copyRenderTerrainChunks(world.terrain.chunks)
    : null;
  out.citizens = sim?.getCitizens() ?? EMPTY_ARRAY;
  out.resourceNodes = sim?.getResourceNodes() ?? EMPTY_ARRAY;
  out.looseItems = sim?.getLooseItems() ?? EMPTY_ARRAY;
  out.stockpiles = sim?.getStockpiles() ?? EMPTY_ARRAY;
  out.buildings = sim?.getBuildings() ?? EMPTY_ARRAY;
  out.selectedCitizenIds = input.selectedCitizenIds;
  out.selectedBuildingId = input.selectedBuildingId ?? null;
  return out;
}

export function copyRenderTerrainChunks(chunks: ChunkGrid): RenderTerrainChunks {
  return {
    width: chunks.width,
    height: chunks.height,
    chunkSize: chunks.chunkSize,
    columns: chunks.columns,
    rows: chunks.rows,
    count: chunks.count,
    revision: chunks.revision,
    dirtyChunks: chunks.dirtyChunksWithRevisions().map((chunk) => ({ ...chunk })),
  };
}

export function updateRenderSnapshotFromSnapshotState(
  snapshot: SnapshotState,
  out: RenderSnapshotView,
): RenderSnapshotView {
  out.tick = snapshot.tick;
  out.width = snapshot.width;
  out.height = snapshot.height;
  out.terrain = snapshot.terrain;
  out.terrainChunks = null;
  out.citizens = snapshot.citizens;
  out.resourceNodes = snapshot.runtime.resourceNodes;
  out.looseItems = snapshot.runtime.looseItems;
  out.stockpiles = snapshot.runtime.stockpiles;
  out.buildings = snapshot.runtime.buildings;
  out.selectedCitizenIds = EMPTY_ARRAY;
  out.selectedBuildingId = null;
  return out;
}

export function walkRenderSnapshot(
  snapshot: RenderSnapshotView,
  out: RenderSnapshotWalkStats,
): RenderSnapshotWalkStats {
  let checksum = snapshot.tick >>> 0;
  const terrain = snapshot.terrain;
  if (terrain) {
    for (let index = 0; index < terrain.length; index += 1) {
      checksum = ((checksum * 33) ^ (terrain[index] ?? 0)) >>> 0;
    }
    out.terrainCells = terrain.length;
  } else {
    out.terrainCells = 0;
  }

  out.citizens = snapshot.citizens.length;
  out.resourceNodes = snapshot.resourceNodes.length;
  out.looseItems = snapshot.looseItems.length;
  out.stockpiles = snapshot.stockpiles.length;
  out.buildings = snapshot.buildings.length;

  checksum = mixCount(checksum, out.citizens);
  checksum = mixCount(checksum, out.resourceNodes);
  checksum = mixCount(checksum, out.looseItems);
  checksum = mixCount(checksum, out.stockpiles);
  checksum = mixCount(checksum, out.buildings);
  checksum = mixCount(checksum, snapshot.selectedCitizenIds.length);
  checksum = mixCount(checksum, snapshot.selectedBuildingId ?? 0);
  out.checksum = checksum >>> 0;
  return out;
}

function mixCount(seed: number, count: number): number {
  return ((seed * 16777619) ^ (count >>> 0)) >>> 0;
}
