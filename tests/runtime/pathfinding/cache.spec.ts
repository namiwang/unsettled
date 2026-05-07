import { describe, expect, it } from "vitest";

import { PathCache, PathfindingService } from "../../../src/runtime/pathfinding";
import { createCostGrid, Terrain } from "../../../src/runtime/world";

describe("path cache", () => {
  it("returns the same path view on cache hit", () => {
    const cache = new PathCache(2);
    const path = new Uint8Array([1, 1, 3]);
    const result = { found: true, points: [], path, cost: 300, nodesSearched: 4 };
    cache.set(0, 1, 0, result);
    expect(cache.get(0, 1, 0)?.path).toBe(path);
  });

  it("records hits when identical requests resolve in one budget batch", () => {
    const service = new PathfindingService(createCostGrid(new Terrain({ width: 8, height: 8 })));
    service.requestPath(1, { x: 0, y: 0 }, { x: 7, y: 7 }, "command");
    service.requestPath(2, { x: 0, y: 0 }, { x: 7, y: 7 }, "command");
    service.processTick();
    expect(service.diagnostics().cacheHits).toBeGreaterThanOrEqual(1);
  });
});
