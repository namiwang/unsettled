import { describe, expect, it } from "vitest";

import { MAX_PATHS_PER_TICK, PathfindingService } from "../../../src/runtime/pathfinding";
import { createCostGrid, Terrain } from "../../../src/runtime/world";

describe("pathfinding budget queue", () => {
  it("services no more than 16 path requests per tick", () => {
    const service = new PathfindingService(createCostGrid(new Terrain({ width: 8, height: 8 })));
    for (let citizenId = 1; citizenId <= 50; citizenId++) {
      service.requestPath(citizenId, { x: 0, y: 0 }, { x: 7, y: 7 }, "command");
    }
    service.processTick();
    expect(service.diagnostics().servicedThisTick).toBe(MAX_PATHS_PER_TICK);
    expect(service.diagnostics().queueDepth).toBe(34);
    service.processTick();
    service.processTick();
    service.processTick();
    expect(service.diagnostics().queueDepth).toBe(0);
  });
});
