import { describe, expect, it } from "vitest";

import { compareEntityChunkDrawOrder, visibleChunksForBounds } from "../../src/render/culling";
import { createChunkGrid } from "../../src/runtime/world";

describe("render chunk culling", () => {
  it("returns chunks intersecting the camera tile AABB in stable id order", () => {
    const chunks = createChunkGrid({ width: 96, height: 96 });
    const visible = visibleChunksForBounds({
      chunks,
      bounds: { minX: 31, minY: 31, maxX: 65, maxY: 65 },
    });
    expect(visible.map((chunk) => chunk.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("sorts entity buckets deterministically across chunk borders", () => {
    const chunks = createChunkGrid({ width: 96, height: 96 });
    const entities = [
      { id: 8, tileX: 33, tileY: 0 },
      { id: 4, tileX: 31, tileY: 31 },
      { id: 2, tileX: 32, tileY: 0 },
      { id: 1, tileX: 0, tileY: 32 },
      { id: 3, tileX: 31, tileY: 31 },
    ];
    entities.sort((left, right) => compareEntityChunkDrawOrder(left, right, chunks));
    expect(entities.map((entity) => entity.id)).toEqual([3, 4, 2, 8, 1]);
  });
});
