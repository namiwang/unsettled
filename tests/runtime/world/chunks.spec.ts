import { describe, expect, it } from "vitest";

import { createWorld, Terrain, WORLD_CHUNK_SIZE } from "../../../src/runtime/world";

describe("world chunks", () => {
  it("maps fixed 32×32 chunks with clipped edge bounds", () => {
    const terrain = new Terrain({ width: 70, height: 65 });
    expect(terrain.chunks.chunkSize).toBe(WORLD_CHUNK_SIZE);
    expect(terrain.chunks.columns).toBe(3);
    expect(terrain.chunks.rows).toBe(3);
    expect(terrain.chunks.chunkAt(2, 2)).toMatchObject({
      id: 8,
      minX: 64,
      minY: 64,
      maxX: 70,
      maxY: 65,
    });
  });

  it("marks and drains only the chunk touched by a tile edit", () => {
    const terrain = new Terrain({ width: 70, height: 65 });
    terrain.clearDirtyChunks();
    terrain.set(33, 2, 3);

    expect(terrain.drainDirtyChunks().map((chunk) => chunk.id)).toEqual([1]);
    expect(terrain.drainDirtyChunks()).toEqual([]);
    terrain.set(33, 2, 3);
    expect(terrain.drainDirtyChunks()).toEqual([]);
  });

  it("bumps dirty revision for repeated marks even while the dirty bit remains set", () => {
    const terrain = new Terrain({ width: 70, height: 65 });
    terrain.clearDirtyChunks();
    terrain.markTileDirty(33, 2);
    const firstRevision = terrain.chunks.revision;
    terrain.markTileDirty(33, 2);

    expect(terrain.chunks.dirtyChunks().map((chunk) => chunk.id)).toEqual([1]);
    expect(terrain.chunks.revision).toBe(firstRevision + 1);
    expect(terrain.chunks.dirtyChunksWithRevisions()).toEqual([
      expect.objectContaining({ id: 1, revision: firstRevision + 1 }),
    ]);
  });

  it("exposes world.markTileDirty and clears generation-time dirtiness", () => {
    const world = createWorld({ width: 70, height: 65, seed: 12n });
    expect(world.drainDirtyTerrainChunks()).toEqual([]);

    world.markTileDirty(64, 64);
    expect(world.drainDirtyTerrainChunks().map((chunk) => chunk.id)).toEqual([8]);
  });
});
