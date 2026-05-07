import { describe, expect, it } from "vitest";

import {
  COST_GRASS,
  COST_IMPASSABLE,
  COST_MARSH,
  createCostGrid,
  Terrain,
  TILE_GRASS,
  TILE_MARSH,
  TILE_WATER,
} from "../../../src/runtime/world";

describe("cost grid", () => {
  it("maps terrain ids to integer movement costs", () => {
    const terrain = new Terrain({ width: 3, height: 1 });
    terrain.set(0, 0, TILE_GRASS);
    terrain.set(1, 0, TILE_WATER);
    terrain.set(2, 0, TILE_MARSH);
    const grid = createCostGrid(terrain);
    expect(grid.get(0, 0)).toBe(COST_GRASS);
    expect(grid.get(1, 0)).toBe(COST_IMPASSABLE);
    expect(grid.get(2, 0)).toBe(COST_MARSH);
  });

  it("increments version on synthetic edits", () => {
    const grid = createCostGrid(new Terrain({ width: 2, height: 2 }));
    expect(grid.version).toBe(0);
    grid.setCostForSyntheticEdit(1, 1, COST_IMPASSABLE);
    expect(grid.version).toBe(1);
    grid.setCostForSyntheticEdit(1, 1, COST_IMPASSABLE);
    expect(grid.version).toBe(1);
  });
});
