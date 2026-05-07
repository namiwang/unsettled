import { describe, expect, it } from "vitest";

import { createResourceNodeRegistry, createWorld, TILE_FOREST } from "../../../src/runtime/world";

describe("resource nodes", () => {
  it("spawns one tree for every forest tile", () => {
    const world = createWorld({ seed: 42n, width: 64, height: 64 });
    const nodes = createResourceNodeRegistry(world);
    let forestTiles = 0;
    world.terrain.forEach((_tileX, _tileY, terrainId) => {
      if (terrainId === TILE_FOREST) forestTiles += 1;
    });
    expect(nodes.countByKind("tree")).toBe(forestTiles);
  });

  it("is deterministic for a fixed seed", () => {
    const first = createResourceNodeRegistry(createWorld({ seed: 7n, width: 64, height: 64 }));
    const second = createResourceNodeRegistry(createWorld({ seed: 7n, width: 64, height: 64 }));
    expect(second.all()).toEqual(first.all());
    expect(first.countByKind("berryBush")).toBeGreaterThan(0);
  });
});
