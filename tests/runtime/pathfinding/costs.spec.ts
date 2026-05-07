import { describe, expect, it } from "vitest";

import { findPath } from "../../../src/runtime/pathfinding";
import { COST_MARSH, createCostGrid, Terrain } from "../../../src/runtime/world";

describe("terrain-weighted costs", () => {
  it("prefers a grass detour over a marsh strip", () => {
    const costGrid = createCostGrid(new Terrain({ width: 5, height: 3 }));
    costGrid.setCostForSyntheticEdit(1, 1, COST_MARSH);
    costGrid.setCostForSyntheticEdit(2, 1, COST_MARSH);
    costGrid.setCostForSyntheticEdit(3, 1, COST_MARSH);
    const result = findPath(costGrid, { x: 0, y: 1 }, { x: 4, y: 1 }, { maxNodes: 100 });
    expect(result.found).toBe(true);
    expect(result.points.some((point) => point.x === 2 && point.y === 1)).toBe(false);
  });
});
