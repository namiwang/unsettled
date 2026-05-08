import { describe, expect, it } from "vitest";

import type { BuildingDef, ContentBundle, ResourceDef } from "../../../src/engine/content/schema";
import { createBuildingCatalog, createBuildingRegistry } from "../../../src/runtime/buildings";
import { workYieldModifier } from "../../../src/runtime/jobs";
import { createResourceCatalog } from "../../../src/runtime/resources";
import { COST_GRASS, CostGrid } from "../../../src/runtime/world";

const RESOURCES: ResourceDef[] = [
  resource("resource.log", "Log", ["Wood", "Construction"]),
  resource("resource.plank", "Planks", ["Wood", "Construction"]),
  resource("resource.iron_ore", "Iron Ore", ["Iron", "Construction"]),
  resource("resource.firewood", "Firewood", ["Fuel", "WoodFuel"]),
  resource("resource.tool", "Tool", ["Tool"]),
];

const BUILDINGS: BuildingDef[] = [
  recipeBuilding("building.sawmill", "Sawmill", "recipe.planks_from_logs", [{ resource: "resource.log", count: 2 }], [{ resource: "resource.plank", count: 4 }], 60, "profession.woodcutter", ["Wood", "Construction"]),
  recipeBuilding("building.blacksmith", "Blacksmith", "recipe.tools_from_iron_firewood", [{ resource: "resource.iron_ore", count: 1 }, { resource: "resource.firewood", count: 1 }], [{ resource: "resource.tool", count: 1 }], 90, "profession.blacksmith", ["Iron", "Fuel", "WoodFuel", "Tool"]),
  recipeBuilding("building.toolmaker", "Toolmaker", "recipe.tools_from_planks_iron", [{ resource: "resource.plank", count: 2 }, { resource: "resource.iron_ore", count: 1 }], [{ resource: "resource.tool", count: 1 }], 90, "profession.toolmaker", ["Wood", "Construction", "Iron", "Tool"]),
];

const CONTENT: ContentBundle = {
  contentVersion: "0.13.3",
  resources: RESOURCES,
  buildings: BUILDINGS,
  professions: [],
};

describe("production recipes", () => {
  it("sawmill consumes two logs and produces four planks in a content-backed recipe", () => {
    const { buildings, resourceCatalog, buildingId } = createRecipeHarness("building.sawmill");

    expect(buildings.storeInternal(buildingId, "resource.log", 2, resourceCatalog)).toBe(true);
    expect(buildings.completeProductionRecipe(buildingId, resourceCatalog, 1, "planks ready")).toBe(true);

    const snapshot = buildings.get(buildingId)!;
    expect(count(snapshot, "resource.log")).toBe(0);
    expect(count(snapshot, "resource.plank")).toBe(4);
    expect(snapshot.recipe).toMatchObject({ recipeId: "recipe.planks_from_logs", workTicks: 60 });
  });

  it("smith consumes iron and firewood fuel to produce tools", () => {
    const { buildings, resourceCatalog, buildingId } = createRecipeHarness("building.blacksmith");

    expect(buildings.storeInternal(buildingId, "resource.iron_ore", 1, resourceCatalog)).toBe(true);
    expect(buildings.storeInternal(buildingId, "resource.firewood", 1, resourceCatalog)).toBe(true);
    expect(buildings.completeProductionRecipe(buildingId, resourceCatalog, 1, "tools ready")).toBe(true);

    const snapshot = buildings.get(buildingId)!;
    expect(count(snapshot, "resource.iron_ore")).toBe(0);
    expect(count(snapshot, "resource.firewood")).toBe(0);
    expect(count(snapshot, "resource.tool")).toBe(1);
  });

  it("applies missing-tool half-yield to a single-output smith recipe without clamping up", () => {
    const { buildings, resourceCatalog, buildingId } = createRecipeHarness("building.blacksmith");

    expect(buildings.storeInternal(buildingId, "resource.iron_ore", 1, resourceCatalog)).toBe(true);
    expect(buildings.storeInternal(buildingId, "resource.firewood", 1, resourceCatalog)).toBe(true);
    expect(
      buildings.completeProductionRecipe(
        buildingId,
        resourceCatalog,
        workYieldModifier("adult", "missingTool"),
        "tools ready",
      ),
    ).toBe(true);

    const snapshot = buildings.get(buildingId)!;
    expect(workYieldModifier("adult", "missingTool")).toBe(0.5);
    expect(count(snapshot, "resource.iron_ore")).toBe(0);
    expect(count(snapshot, "resource.firewood")).toBe(0);
    expect(count(snapshot, "resource.tool")).toBe(0);
  });

  it("toolmaker uses planks plus iron and exposes recipe inspector fields", () => {
    const { buildings, resourceCatalog, buildingId } = createRecipeHarness("building.toolmaker");

    expect(buildings.storeInternal(buildingId, "resource.plank", 2, resourceCatalog)).toBe(true);
    expect(buildings.storeInternal(buildingId, "resource.iron_ore", 1, resourceCatalog)).toBe(true);
    buildings.setProductionProgress(buildingId, 50);

    const before = buildings.get(buildingId)!;
    expect(before.recipe).toEqual({
      recipeId: "recipe.tools_from_planks_iron",
      inputs: [
        { resourceId: "resource.iron_ore", count: 1 },
        { resourceId: "resource.plank", count: 2 },
      ],
      outputs: [{ resourceId: "resource.tool", count: 1 }],
      workTicks: 90,
      professionId: "profession.toolmaker",
    });
    expect(before.productionProgress).toBe(50);
    expect(count(before, "resource.plank")).toBe(2);
    expect(count(before, "resource.tool")).toBe(0);

    expect(buildings.completeProductionRecipe(buildingId, resourceCatalog, 1, "tools ready")).toBe(true);
    expect(count(buildings.get(buildingId)!, "resource.tool")).toBe(1);
  });
});

function createRecipeHarness(defId: string) {
  const resourceCatalog = createResourceCatalog(CONTENT);
  const buildingCatalog = createBuildingCatalog(CONTENT);
  const buildings = createBuildingRegistry(buildingCatalog, resourceCatalog);
  const grid = new CostGrid({ width: 16, height: 16 }, new Uint8Array(16 * 16).fill(COST_GRASS));
  const created = buildings.create({ defId, x: 4, y: 4, rotation: 0 }, grid);
  expect(created).not.toBeNull();
  expect(created!.state).toBe("built");
  return { buildings, resourceCatalog, buildingId: created!.id };
}

function resource(id: string, name: string, flags: ResourceDef["flags"]): ResourceDef {
  return {
    id,
    schemaVersion: 1,
    contentVersion: "0.13.3",
    name,
    flags,
    subFlags: [],
    stackSize: 50,
    weight: 1,
  };
}

function recipeBuilding(
  id: string,
  name: string,
  recipeId: string,
  inputs: NonNullable<BuildingDef["produce"]>["inputs"],
  outputs: NonNullable<BuildingDef["produce"]>["outputs"],
  workTicks: number,
  profession: string,
  storageFlags: readonly string[],
): BuildingDef {
  return {
    id,
    schemaVersion: 1,
    contentVersion: "0.13.3",
    name,
    footprint: { w: 2, h: 2, tiles: [], allowedTerrain: ["grass", "forest"] },
    build: { workRequired: 0, buildRequirement: [] },
    work: { default: 0, min: 0, max: 1, allowCountChange: true },
    storage: { flags: [...storageFlags], volumeLimit: 20 },
    produce: { recipe: recipeId, inputs, outputs, workTicks, profession },
    capacity: 0,
    depth: 1,
    decorationOffsets: [],
    tags: ["workplace"],
  };
}

function count(building: { readonly internalInventory: readonly { readonly resourceId: string; readonly count: number }[] }, resourceId: string): number {
  return building.internalInventory.find((line) => line.resourceId === resourceId)?.count ?? 0;
}
