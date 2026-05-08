import { describe, expect, it } from "vitest";

import type { PickedTile } from "../../../src/render/picking";
import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import type { RenderCitizen } from "../../../src/render/three/entities/CitizenMesh";
import { resolveSelectionTarget, SelectionLayer } from "../../../src/render/three/SelectionLayer";
import type { RendererFrameInput } from "../../../src/render/types";
import type { BuildingSnapshot } from "../../../src/runtime/sim";
import type { ResourceNodeSnapshot } from "../../../src/runtime/world";

describe("three selection layer", () => {
  it("resolves selected citizens and buildings to crisp marker bounds", () => {
    const snapshot = snapshotForSelection({
      citizens: [citizenAt(1, 4, 5)],
      buildings: [buildingAt(8, 7, 3, 3, 2)],
    });

    expect(
      resolveSelectionTarget(snapshot, frameInput({ selectedCitizenIds: [1] })),
    ).toMatchObject({ kind: "citizen", id: 1, w: 0.7, h: 0.7 });
    expect(resolveSelectionTarget(snapshot, frameInput({ selectedBuildingId: 8 }))).toEqual({
      kind: "building",
      id: 8,
      x: 7,
      z: 3,
      w: 3,
      h: 2,
    });
  });

  it("highlights picked resource entities without changing selected ids", () => {
    const snapshot = snapshotForSelection({
      resourceNodes: [nodeAt(12, 2, 9)],
    });
    const picked: PickedTile = {
      x: 2,
      y: 9,
      tileId: 146,
      terrainId: 0,
      terrainName: "grass",
      entity: { kind: "resource-node", id: 12, tileX: 2, tileY: 9 },
    };

    const target = resolveSelectionTarget(snapshot, frameInput({ picked }));
    expect(target).toMatchObject({ kind: "resource-node", id: 12, x: 2.15, z: 9.15 });
  });

  it("updates a visible wire marker for the active target", () => {
    const layer = new SelectionLayer();
    try {
      layer.update(
        snapshotForSelection({ buildings: [buildingAt(8, 7, 3, 3, 2)] }),
        frameInput({ selectedBuildingId: 8 }),
      );

      expect(layer.object.visible).toBe(true);
      expect(layer.object.scale.x).toBeGreaterThan(3);
      expect(layer.object.scale.z).toBeGreaterThan(2);
      expect(layer.getDebugInfo().target?.kind).toBe("building");
    } finally {
      layer.dispose();
    }
  });
});

function frameInput(options: {
  readonly selectedCitizenIds?: readonly number[];
  readonly selectedBuildingId?: number | null;
  readonly picked?: PickedTile | null;
}): RendererFrameInput {
  return {
    runtime: null,
    camera: { x: 0, y: 0, zoom: 1 },
    surface: { width: 384, height: 384, dpr: 1, bufferWidth: 384, bufferHeight: 384 },
    overlays: 0,
    hover: null,
    picked: options.picked ?? null,
    selectedCitizenIds: options.selectedCitizenIds ?? [],
    selectedBuildingId: options.selectedBuildingId ?? null,
    tickAlpha: 1,
    pathOverlayHeld: false,
    placementGhost: null,
  };
}

function citizenAt(id: number, tileX: number, tileY: number): RenderCitizen {
  return {
    id,
    tileX,
    tileY,
    prevTileX: tileX,
    prevTileY: tileY,
    lifeStage: "adult",
    professionId: "profession.laborer",
    atHome: false,
  };
}

function buildingAt(id: number, x: number, y: number, w: number, h: number): BuildingSnapshot {
  return {
    id,
    defId: "building.market",
    name: "Market",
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

function nodeAt(id: number, tileX: number, tileY: number): ResourceNodeSnapshot {
  return {
    id,
    kind: "tree",
    tileX,
    tileY,
    hits: 6,
    maxHits: 6,
    dropResource: "resource.log",
    dropCount: 1,
    createdTick: 0,
    matureTick: null,
  };
}

function snapshotForSelection(input: {
  readonly citizens?: readonly RenderCitizen[];
  readonly buildings?: readonly BuildingSnapshot[];
  readonly resourceNodes?: readonly ResourceNodeSnapshot[];
}): RenderSnapshotView {
  return {
    tick: 1,
    width: 16,
    height: 16,
    terrain: new Uint8Array(16 * 16),
    citizens: input.citizens ?? [],
    resourceNodes: input.resourceNodes ?? [],
    looseItems: [],
    stockpiles: [],
    buildings: input.buildings ?? [],
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}
