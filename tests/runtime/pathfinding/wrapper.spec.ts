import { describe, expect, it } from "vitest";

import { findPath, packPathDirections } from "../../../src/runtime/pathfinding";
import { COST_IMPASSABLE, createCostGrid, Terrain } from "../../../src/runtime/world";

function grid(width: number, height: number) {
  return createCostGrid(new Terrain({ width, height }));
}

describe("pathfinding wrapper", () => {
  it("finds deterministic packed 8-way paths", () => {
    const costGrid = grid(5, 5);
    const first = findPath(costGrid, { x: 0, y: 0 }, { x: 4, y: 4 }, { maxNodes: 200 });
    const second = findPath(costGrid, { x: 0, y: 0 }, { x: 4, y: 4 }, { maxNodes: 200 });
    expect(first.found).toBe(true);
    expect(Array.from(first.path)).toEqual(Array.from(second.path));
    expect(first.path).toEqual(packPathDirections(first.points));
  });

  it("fails cleanly for blocked targets", () => {
    const costGrid = grid(3, 3);
    costGrid.setCostForSyntheticEdit(2, 2, COST_IMPASSABLE);
    const result = findPath(costGrid, { x: 0, y: 0 }, { x: 2, y: 2 }, { maxNodes: 100 });
    expect(result.found).toBe(false);
    expect(result.path.length).toBe(0);
  });

  it("prevents diagonal corner cutting", () => {
    const costGrid = grid(2, 2);
    costGrid.setCostForSyntheticEdit(1, 0, COST_IMPASSABLE);
    costGrid.setCostForSyntheticEdit(0, 1, COST_IMPASSABLE);
    const result = findPath(costGrid, { x: 0, y: 0 }, { x: 1, y: 1 }, { maxNodes: 20 });
    expect(result.found).toBe(false);
  });
});
