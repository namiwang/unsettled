import { describe, expect, it } from "vitest";

import buildingsJson from "../../../content/base/buildings.json";
import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import {
  BuildingMeshes,
  buildingStateVisual,
  missingBuildingMeshTypes,
  registeredBuildingMeshTypes,
} from "../../../src/render/three/entities/BuildingMeshes";
import type { BuildingSnapshot } from "../../../src/runtime/sim";

describe("three building meshes", () => {
  it("covers every building definition through phase 4.5", () => {
    const contentDefIds = buildingsJson.map((building) => building.id).sort();
    expect(missingBuildingMeshTypes(contentDefIds)).toEqual([]);
    expect(registeredBuildingMeshTypes()).toEqual(expect.arrayContaining(contentDefIds));
  });

  it("uses visible construction-state variants", () => {
    expect(
      buildingStateVisual(buildingAt(1, "building.timber_cottage", 0, 0, { state: "blueprint" })),
    ).toMatchObject({ label: "foundation", heightScale: 0.1 });
    expect(
      buildingStateVisual(
        buildingAt(2, "building.timber_cottage", 0, 0, { state: "under-construction-50" }),
      ),
    ).toMatchObject({ label: "framing", heightScale: 0.55 });
    expect(
      buildingStateVisual(buildingAt(3, "building.timber_cottage", 0, 0, { state: "built" })),
    ).toMatchObject({ label: "complete", heightScale: 1, color: "#8a5d3b" });
  });

  it("batches one instanced draw per active building type", () => {
    const meshes = new BuildingMeshes();
    try {
      meshes.update(
        snapshotWithBuildings([
          buildingAt(1, "building.timber_cottage", 1, 1, { w: 2, h: 2, state: "built" }),
          buildingAt(2, "building.timber_cottage", 4, 1, {
            w: 2,
            h: 2,
            state: "under-construction-75",
          }),
          buildingAt(3, "building.market", 7, 1, { w: 4, h: 4, state: "built" }),
          buildingAt(4, "building.crop_field", 1, 6, {
            w: 4,
            h: 4,
            state: "built",
            cropPhase: "harvestable",
          }),
        ]),
      );

      const debug = meshes.getDebugInfo();
      expect(debug.buildingCount).toBe(4);
      expect(debug.activeTypeCount).toBe(3);
      expect(debug.drawCalls).toBe(3);
      expect(meshes.getMeshForType("building.timber_cottage")?.count).toBe(2);
    } finally {
      meshes.dispose();
    }
  });
});

function buildingAt(
  id: number,
  defId: string,
  x: number,
  y: number,
  overrides: Partial<BuildingSnapshot> = {},
): BuildingSnapshot {
  const w = overrides.w ?? 2;
  const h = overrides.h ?? 2;
  return {
    id,
    defId,
    name: overrides.name ?? defId,
    x,
    y,
    rotation: overrides.rotation ?? 0,
    w,
    h,
    state: overrides.state ?? "built",
    progress: overrides.progress ?? 100,
    laborDone: overrides.laborDone ?? 0,
    laborRequired: overrides.laborRequired ?? 0,
    capacity: overrides.capacity ?? 0,
    occupants: overrides.occupants ?? 0,
    occupantIds: overrides.occupantIds ?? [],
    householdId: overrides.householdId ?? null,
    overcrowded: overrides.overcrowded ?? false,
    workerCapacity: overrides.workerCapacity ?? 0,
    assignedWorkers: overrides.assignedWorkers ?? 0,
    internalInventory: overrides.internalInventory ?? [],
    internalCapacity: overrides.internalCapacity ?? 0,
    recipe: overrides.recipe ?? null,
    stockBreakdown: overrides.stockBreakdown ?? [],
    fuelOnHand: overrides.fuelOnHand ?? 0,
    fuelCapacity: overrides.fuelCapacity ?? 0,
    productionProgress: overrides.productionProgress ?? 0,
    cropPhase: overrides.cropPhase ?? null,
    radius: overrides.radius ?? 0,
    cutWithinRadius: overrides.cutWithinRadius ?? false,
    status: overrides.status ?? null,
    deliveryTileX: overrides.deliveryTileX ?? x,
    deliveryTileY: overrides.deliveryTileY ?? y,
    footprintTiles:
      overrides.footprintTiles ??
      Array.from({ length: w * h }, (_unused, index) => ({
        x: x + (index % w),
        y: y + Math.trunc(index / w),
      })),
    buildCost: overrides.buildCost ?? [],
    reservations: overrides.reservations ?? [],
  };
}

function snapshotWithBuildings(buildings: readonly BuildingSnapshot[]): RenderSnapshotView {
  return {
    tick: 1,
    width: 32,
    height: 32,
    terrain: new Uint8Array(32 * 32),
    citizens: [],
    resourceNodes: [],
    looseItems: [],
    stockpiles: [],
    buildings,
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}
