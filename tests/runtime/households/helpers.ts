import { expect } from "vitest";

import type { BuildingDef, ContentBundle, RawMaterialFlag, ResourceDef } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import { COST_GRASS, TILE_GRASS } from "../../../src/runtime/world";

export const HOUSEHOLD_CONTENT_VERSION = "0.10.0";
export const COTTAGE_ID = "building.test_cottage";

export function householdContent(capacity = 4): ContentBundle {
  return {
    contentVersion: HOUSEHOLD_CONTENT_VERSION,
    resources: [resource("resource.log", "Log", ["Wood", "Construction"])],
    buildings: [cottage(capacity)],
    professions: [],
  };
}

export function createHouseholdSim(options: {
  readonly seed?: bigint;
  readonly citizenCount?: number;
  readonly capacity?: number;
} = {}): Sim {
  const sim = createSim({
    seed: options.seed ?? 7n,
    width: 48,
    height: 48,
    citizenCount: options.citizenCount ?? 4,
    contentBundle: householdContent(options.capacity ?? 4),
    autonomousJobs: false,
    defaultStockpile: false,
  });
  sim.getWorld().terrain.forEach((tileX, tileY) => sim.getWorld().terrain.set(tileX, tileY, TILE_GRASS));
  sim.getWorld().costGrid.cells.fill(COST_GRASS);
  return sim;
}

export function placeCottage(sim: Sim): ReturnType<Sim["getBuildings"]>[number] {
  const site = findBuildSite(sim);
  expect(sim.commandPlaceBuilding({ defId: COTTAGE_ID, x: site.x, y: site.y, rotation: 0 })).toBe(true);
  const building = sim.getBuildings().find((candidate) => candidate.defId === COTTAGE_ID);
  expect(building).toBeDefined();
  return building!;
}

export function assignHomes(sim: Sim): void {
  sim.tickOnce();
}

export function runTicks(sim: Sim, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) sim.tickOnce();
}

export function runUntil(sim: Sim, predicate: () => boolean, maxTicks: number): void {
  for (let tick = 0; tick < maxTicks; tick += 1) {
    if (predicate()) return;
    sim.tickOnce();
  }
  expect(predicate()).toBe(true);
}

function findBuildSite(sim: Sim): { readonly x: number; readonly y: number } {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  for (let radius = 1; radius < 20; radius += 1) {
    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const x = citizen!.tileX + offsetX;
        const y = citizen!.tileY + offsetY;
        if (sim.validateBuildingPlacement({ defId: COTTAGE_ID, x, y, rotation: 0 }).ok) return { x, y };
      }
    }
  }
  throw new Error("no cottage site found");
}

function cottage(capacity: number): BuildingDef {
  return {
    id: COTTAGE_ID,
    schemaVersion: 1,
    contentVersion: HOUSEHOLD_CONTENT_VERSION,
    name: "Test Cottage",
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
    build: { workRequired: 0, buildRequirement: [] },
    capacity,
    depth: 1,
    decorationOffsets: [],
    tags: ["housing"],
  };
}

function resource(id: string, name: string, flags: readonly RawMaterialFlag[]): ResourceDef {
  return {
    id,
    schemaVersion: 1,
    contentVersion: HOUSEHOLD_CONTENT_VERSION,
    name,
    flags: [...flags],
    subFlags: [],
    stackSize: 100,
    weight: 1,
  };
}