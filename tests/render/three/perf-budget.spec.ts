import { describe, expect, it } from "vitest";

import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import { BuildingMeshes } from "../../../src/render/three/entities/BuildingMeshes";
import { CitizenMesh, type RenderCitizen } from "../../../src/render/three/entities/CitizenMesh";
import { ResourceMeshes } from "../../../src/render/three/entities/ResourceMeshes";
import { BlobShadowLayer } from "../../../src/render/three/lighting/shadows";
import type { BuildingSnapshot } from "../../../src/runtime/sim";
import type { ResourceNodeSnapshot } from "../../../src/runtime/world";

const BUILDING_TYPES = [
  "building.timber_cottage",
  "building.woodcutter",
  "building.forager",
  "building.fisher",
  "building.forester",
  "building.crop_field",
  "building.sawmill",
  "building.blacksmith",
  "building.toolmaker",
  "building.tailor",
  "building.school",
  "building.chapel",
  "building.brewer",
  "building.market",
  "building.herbalist_hut",
  "building.healer_house",
  "building.granary",
  "building.trader_dock",
] as const;

describe("three entity frame-budget proxy", () => {
  it("keeps 1000 combined entities under the phase 5.3 draw-call and pass budgets", () => {
    const citizens = new CitizenMesh();
    const buildings = new BuildingMeshes();
    const resources = new ResourceMeshes();
    const shadows = new BlobShadowLayer();
    try {
      const snapshot = stressSnapshot();
      citizens.update(snapshot, null);
      buildings.update(snapshot);
      resources.update(snapshot);
      shadows.update(snapshot, null, "blob");

      const citizenDebug = citizens.getDebugInfo();
      const buildingDebug = buildings.getDebugInfo();
      const resourceDebug = resources.getDebugInfo();
      const shadowDebug = shadows.getDebugInfo();
      const drawCalls =
        1 +
        citizenDebug.drawCalls +
        buildingDebug.drawCalls +
        resourceDebug.drawCalls +
        shadowDebug.drawCalls;
      const citizenMs = estimateCitizenPassMs(citizenDebug.visibleCount, citizenDebug.drawCalls);
      const buildingMs = estimateBuildingPassMs(
        buildingDebug.buildingCount,
        buildingDebug.drawCalls,
      );
      const resourceMs = estimateResourcePassMs(
        resourceDebug.resourceNodes + resourceDebug.looseItems + resourceDebug.stockpileBoxes,
        resourceDebug.drawCalls,
      );
      const shadowMs = estimateBlobShadowPassMs(
        shadowDebug.citizenShadows + shadowDebug.buildingShadows,
        shadowDebug.drawCalls,
      );
      const frameMs = 1.5 + citizenMs + buildingMs + resourceMs + shadowMs;

      expect(citizenDebug.visibleCount).toBe(500);
      expect(buildingDebug.buildingCount).toBe(200);
      expect(resourceDebug.resourceNodes).toBe(300);
      expect(shadowDebug.citizenShadows + shadowDebug.buildingShadows).toBe(700);
      expect(drawCalls).toBeLessThan(52);
      expect(citizenMs).toBeLessThan(3);
      expect(buildingMs).toBeLessThan(4);
      expect(shadowMs).toBeLessThan(2);
      expect(frameMs).toBeLessThan(16);
    } finally {
      citizens.dispose();
      buildings.dispose();
      resources.dispose();
      shadows.dispose();
    }
  });
});

function estimateCitizenPassMs(instances: number, drawCalls: number): number {
  return instances * 0.004 + drawCalls * 0.05;
}

function estimateBuildingPassMs(instances: number, drawCalls: number): number {
  return instances * 0.012 + drawCalls * 0.05;
}

function estimateResourcePassMs(instances: number, drawCalls: number): number {
  return instances * 0.004 + drawCalls * 0.05;
}

function estimateBlobShadowPassMs(instances: number, drawCalls: number): number {
  return instances * 0.002 + drawCalls * 0.04;
}

function stressSnapshot(): RenderSnapshotView {
  return {
    tick: 1,
    width: 128,
    height: 128,
    terrain: new Uint8Array(128 * 128),
    citizens: Array.from({ length: 500 }, (_unused, index) => citizenAt(index + 1)),
    resourceNodes: Array.from({ length: 300 }, (_unused, index) => treeAt(index + 1)),
    looseItems: [],
    stockpiles: [],
    buildings: Array.from({ length: 200 }, (_unused, index) => buildingAt(index + 1)),
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}

function citizenAt(id: number): RenderCitizen {
  return {
    id,
    tileX: id % 64,
    tileY: Math.trunc(id / 64),
    prevTileX: id % 64,
    prevTileY: Math.trunc(id / 64),
    lifeStage: id % 9 === 0 ? "elder" : id % 7 === 0 ? "child" : "adult",
    professionId: id % 5 === 0 ? "profession.builder" : "profession.laborer",
    atHome: false,
  };
}

function treeAt(id: number): ResourceNodeSnapshot {
  return {
    id,
    kind: "tree",
    tileX: id % 64,
    tileY: 32 + Math.trunc(id / 64),
    hits: 6,
    maxHits: 6,
    dropResource: "resource.log",
    dropCount: 1,
    createdTick: 0,
    matureTick: null,
  };
}

function buildingAt(id: number): BuildingSnapshot {
  const defId = BUILDING_TYPES[id % BUILDING_TYPES.length] ?? "building.timber_cottage";
  const w = defId === "building.market" || defId === "building.crop_field" ? 4 : 2;
  const h = defId === "building.market" || defId === "building.crop_field" ? 4 : 2;
  const x = (id * 3) % 96;
  const y = 70 + Math.trunc(id / 32) * 5;
  return {
    id,
    defId,
    name: defId,
    x,
    y,
    rotation: 0,
    w,
    h,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 0,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: x,
    deliveryTileY: y,
    footprintTiles: [],
    buildCost: [],
    reservations: [],
  };
}
