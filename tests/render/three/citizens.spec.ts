import { describe, expect, it } from "vitest";

import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import {
  CITIZEN_MESH_CAPACITY,
  citizenColorHex,
  CitizenMesh,
  citizenTilePosition,
  type RenderCitizen,
} from "../../../src/render/three/entities/CitizenMesh";
import type { RendererFrameInput } from "../../../src/render/types";

describe("three citizen mesh", () => {
  it("interpolates from the same previous/current tile data as primitives", () => {
    const citizen = citizenAt(7, 5, 3, { prevTileX: 1, prevTileY: 1 });

    expect(citizenTilePosition(citizen, 0, null)).toEqual({ x: 1.5, y: 1.5 });
    expect(citizenTilePosition(citizen, 0.5, null)).toEqual({ x: 3.5, y: 2.5 });
    expect(citizenTilePosition(citizen, 1, null)).toEqual({ x: 5.5, y: 3.5 });
  });

  it("uses worker interpolation positions when available", () => {
    const citizen = citizenAt(7, 5, 3, { prevTileX: 1, prevTileY: 1 });
    const workerPositions = {
      tick: 4,
      count: 1,
      positions: new Float32Array([2.25, 4.75]),
      indexByCitizenId: new Map([[7, 0]]),
    };

    expect(citizenTilePosition(citizen, 0.5, workerPositions)).toEqual({ x: 2.75, y: 5.25 });
  });

  it("keeps scale-target citizen instancing capacity with stable color cues", () => {
    const mesh = new CitizenMesh();
    try {
      const citizens = Array.from({ length: CITIZEN_MESH_CAPACITY + 5 }, (_unused, index) =>
        citizenAt(index + 1, index % 32, Math.floor(index / 32), {
          lifeStage: index === 0 ? "child" : index === 1 ? "elder" : "adult",
          professionId: index === 2 ? "profession.blacksmith" : "profession.laborer",
        }),
      );
      mesh.update(snapshotWithCitizens(citizens), frameInput());

      const debug = mesh.getDebugInfo();
      expect(debug.visibleCount).toBe(CITIZEN_MESH_CAPACITY);
      expect(debug.skippedOverCapacity).toBe(5);
      expect(debug.drawCalls).toBe(1);
      expect(citizenColorHex(citizens[0] ?? citizenAt(1, 0, 0))).toBe("#7ba7d7");
      expect(citizenColorHex(citizens[1] ?? citizenAt(2, 0, 0))).toBe("#8b9091");
      expect(citizenColorHex(citizens[2] ?? citizenAt(3, 0, 0))).not.toBe("#6f6f6f");
    } finally {
      mesh.dispose();
    }
  });

  it("skips at-home citizens without reallocating the mesh", () => {
    const mesh = new CitizenMesh();
    try {
      mesh.update(
        snapshotWithCitizens([
          citizenAt(1, 1, 1),
          citizenAt(2, 2, 2, { atHome: true }),
          citizenAt(3, 3, 3),
        ]),
        frameInput(),
      );
      expect(mesh.getDebugInfo()).toMatchObject({
        visibleCount: 2,
        skippedAtHome: 1,
        drawCalls: 1,
      });
    } finally {
      mesh.dispose();
    }
  });

  it("culls citizens outside the camera tile bounds before filling instances", () => {
    const mesh = new CitizenMesh();
    try {
      mesh.update(
        snapshotWithCitizens([citizenAt(1, 2, 2), citizenAt(2, 40, 40)]),
        frameInput(),
        undefined,
        { minX: 0, minY: 0, maxX: 8, maxY: 8 },
      );
      expect(mesh.getDebugInfo()).toMatchObject({
        visibleCount: 1,
        skippedCulled: 1,
        skippedOverCapacity: 0,
      });
    } finally {
      mesh.dispose();
    }
  });
});

function citizenAt(
  id: number,
  tileX: number,
  tileY: number,
  overrides: Partial<RenderCitizen> = {},
): RenderCitizen {
  return {
    id,
    tileX,
    tileY,
    prevTileX: overrides.prevTileX ?? tileX,
    prevTileY: overrides.prevTileY ?? tileY,
    lifeStage: overrides.lifeStage ?? "adult",
    professionId: overrides.professionId ?? "profession.laborer",
    atHome: overrides.atHome ?? false,
  };
}

function snapshotWithCitizens(citizens: readonly RenderCitizen[]): RenderSnapshotView {
  return {
    tick: 1,
    width: 16,
    height: 16,
    terrain: new Uint8Array(16 * 16),
    citizens,
    resourceNodes: [],
    looseItems: [],
    stockpiles: [],
    buildings: [],
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}

function frameInput(): RendererFrameInput {
  return {
    runtime: null,
    camera: { x: 0, y: 0, zoom: 1 },
    surface: { width: 384, height: 384, dpr: 1, bufferWidth: 384, bufferHeight: 384 },
    overlays: 0,
    hover: null,
    picked: null,
    selectedCitizenIds: [],
    selectedBuildingId: null,
    tickAlpha: 0.5,
    pathOverlayHeld: false,
    placementGhost: null,
  };
}
