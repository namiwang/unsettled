import { describe, expect, it } from "vitest";

import type { ContentBundle } from "../../../src/engine/content/schema";
import { createBuildingCatalog, createBuildingRegistry, validateBuildingPlacement } from "../../../src/runtime/buildings";
import { COST_GRASS,COST_IMPASSABLE, createCostGrid, Terrain, TILE_GRASS, TILE_WATER } from "../../../src/runtime/world";
import { createResourceNodeRegistry } from "../../../src/runtime/world";
import { createStockpileRegistry } from "../../../src/runtime/zones";

const CONTENT: ContentBundle = {
  contentVersion: "0.6.8",
  resources: [],
  buildings: [
    {
      id: "building.timber_cottage",
      schemaVersion: 1,
      contentVersion: "0.6.8",
      name: "Timber Cottage",
      footprint: {
        w: 2,
        h: 2,
        tiles: [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ],
        allowedTerrain: ["grass", "forest"],
      },
      build: { workRequired: 200, buildRequirement: [{ resource: "resource.log", count: 8 }] },
      capacity: 4,
      depth: 2,
      decorationOffsets: [],
      tags: ["housing"],
    },
  ],
  professions: [],
};

describe("building placement validation", () => {
  it("rejects water, stockpile overlap, building overlap, and landlocked sites", () => {
    const catalog = createBuildingCatalog(CONTENT);
    const terrain = new Terrain({ width: 8, height: 8 });
    for (let tileY = 0; tileY < 8; tileY++) {
      for (let tileX = 0; tileX < 8; tileX++) terrain.set(tileX, tileY, TILE_GRASS);
    }
    terrain.set(1, 1, TILE_WATER);
    const costGrid = createCostGrid(terrain);
    const stockpiles = createStockpileRegistry(8, 8);
    expect(stockpiles.create({ x: 5, y: 5, w: 2, h: 2 })).not.toBeNull();
    const world = { seed: 1n, terrain, costGrid, rng: null, spatial: null } as never;
    const resourceNodes = createResourceNodeRegistry(world);
    const buildings = createBuildingRegistry(catalog);

    expect(
      validateBuildingPlacement(
        { defId: "building.timber_cottage", x: 1, y: 1, rotation: 0 },
        { catalog, terrain, costGrid, buildings, stockpiles, resourceNodes },
      ),
    ).toMatchObject({ ok: false, code: "terrain-blocked" });

    expect(
      validateBuildingPlacement(
        { defId: "building.timber_cottage", x: 5, y: 5, rotation: 0 },
        { catalog, terrain, costGrid, buildings, stockpiles, resourceNodes },
      ),
    ).toMatchObject({ ok: false, code: "obstacle" });

    expect(buildings.create({ defId: "building.timber_cottage", x: 3, y: 3, rotation: 0 }, costGrid)).not.toBeNull();
    expect(
      validateBuildingPlacement(
        { defId: "building.timber_cottage", x: 3, y: 3, rotation: 0 },
        { catalog, terrain, costGrid, buildings, stockpiles, resourceNodes },
      ),
    ).toMatchObject({ ok: false, code: "obstacle" });

    for (let tileY = 0; tileY < 8; tileY++) {
      for (let tileX = 0; tileX < 8; tileX++) costGrid.setCostForSyntheticEdit(tileX, tileY, COST_IMPASSABLE);
    }
    for (const [tileX, tileY] of [
      [0, 2],
      [1, 2],
      [0, 3],
      [1, 3],
    ] as const) {
      costGrid.setCostForSyntheticEdit(tileX, tileY, COST_GRASS);
    }
    expect(
      validateBuildingPlacement(
        { defId: "building.timber_cottage", x: 0, y: 2, rotation: 0 },
        { catalog, terrain, costGrid, buildings, stockpiles, resourceNodes },
      ),
    ).toMatchObject({ ok: false, code: "landlocked" });
  });
});
