import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import {
  buildTerrainHeightMap,
  terrainTileHeight,
} from "../../../src/render/three/terrain/heightmap";
import { TILE_FOREST, TILE_GRASS, TILE_WATER } from "../../../src/runtime/world";

describe("three terrain heightmap", () => {
  it("derives visible deterministic elevation from terrain ids", () => {
    const terrain = new Uint8Array([TILE_WATER, TILE_GRASS, TILE_FOREST, TILE_GRASS]);

    const first = buildTerrainHeightMap({ width: 2, height: 2, terrain });
    const second = buildTerrainHeightMap({ width: 2, height: 2, terrain });

    expect(Array.from(first.cornerHeights)).toEqual(Array.from(second.cornerHeights));
    expect(first.cornerHeights.length).toBe(9);
    expect(first.max - first.min).toBeGreaterThan(0.05);
    expect(terrainTileHeight(0, 0, TILE_FOREST)).toBeGreaterThan(
      terrainTileHeight(0, 0, TILE_WATER),
    );
  });

  it("does not draw from the sim RNG or alter snapshot bytes", () => {
    const sim = createSim({ seed: 52n, width: 8, height: 8, citizenCount: 0 });
    try {
      const terrain = sim.getWorld().terrain;
      const rngDrawsBefore = sim.getWorld().rng.drawCount();
      const snapshotBefore = Array.from(sim.takeSnapshot().bytes);

      buildTerrainHeightMap({
        width: terrain.width,
        height: terrain.height,
        terrain: terrain.cells,
      });

      expect(sim.getWorld().rng.drawCount()).toBe(rngDrawsBefore);
      expect(Array.from(sim.takeSnapshot().bytes)).toEqual(snapshotBefore);
    } finally {
      sim.dispose();
    }
  });
});
