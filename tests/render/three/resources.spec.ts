import { describe, expect, it } from "vitest";

import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import {
  resourceColor,
  ResourceMeshes,
  stockpileVisualBoxCount,
} from "../../../src/render/three/entities/ResourceMeshes";
import type { LooseItemSnapshot } from "../../../src/runtime/items";
import type { ResourceNodeSnapshot } from "../../../src/runtime/world";
import type { StockpileZoneSnapshot } from "../../../src/runtime/zones";

describe("three resource meshes", () => {
  it("instances trees, bushes, logs, and stockpile box stacks", () => {
    const meshes = new ResourceMeshes();
    try {
      meshes.update(
        snapshotWithResources({
          nodes: [
            nodeAt(1, "tree", 1, 1),
            nodeAt(2, "berryBush", 2, 1, { dropResource: "resource.berry" }),
            nodeAt(3, "herb", 3, 1, { dropResource: "resource.herbs" }),
          ],
          looseItems: [{ id: 7, resourceId: "resource.log", count: 4, tileX: 4, tileY: 1 }],
          stockpiles: [
            stockpileAt(9, 5, 1, 2, 1, [
              { resourceId: "resource.log", count: 25 },
              { resourceId: "resource.berry", count: 6 },
            ]),
          ],
        }),
      );

      const debug = meshes.getDebugInfo();
      expect(debug.resourceNodes).toBe(3);
      expect(debug.looseItems).toBe(1);
      expect(debug.stockpiles).toBe(1);
      expect(debug.stockpileBoxes).toBe(4);
      expect(debug.drawCalls).toBeGreaterThanOrEqual(5);
      expect(resourceColor("resource.berry")).toBe("#b84d68");
    } finally {
      meshes.dispose();
    }
  });

  it("keeps 1000 tree/resource nodes inside the instanced capacity proxy", () => {
    const meshes = new ResourceMeshes();
    try {
      const nodes = Array.from({ length: 1_000 }, (_unused, index) =>
        nodeAt(index + 1, "tree", index % 100, Math.trunc(index / 100)),
      );
      meshes.update(snapshotWithResources({ nodes }));

      const debug = meshes.getDebugInfo();
      expect(debug.resourceNodes).toBe(1_000);
      expect(debug.skippedOverCapacity).toBe(0);
      expect(debug.drawCalls).toBe(2);
    } finally {
      meshes.dispose();
    }
  });

  it("maps stockpile quantity to deterministic box counts", () => {
    expect(stockpileVisualBoxCount(0)).toBe(0);
    expect(stockpileVisualBoxCount(1)).toBe(1);
    expect(stockpileVisualBoxCount(25)).toBe(3);
    expect(stockpileVisualBoxCount(100)).toBe(8);
  });
});

function nodeAt(
  id: number,
  kind: ResourceNodeSnapshot["kind"],
  tileX: number,
  tileY: number,
  overrides: Partial<ResourceNodeSnapshot> = {},
): ResourceNodeSnapshot {
  return {
    id,
    kind,
    tileX,
    tileY,
    hits: overrides.hits ?? 6,
    maxHits: overrides.maxHits ?? 6,
    dropResource: overrides.dropResource ?? "resource.log",
    dropCount: overrides.dropCount ?? 1,
    createdTick: overrides.createdTick ?? 0,
    matureTick: overrides.matureTick ?? null,
  };
}

function stockpileAt(
  id: number,
  x: number,
  y: number,
  w: number,
  h: number,
  slots: StockpileZoneSnapshot["slots"],
): StockpileZoneSnapshot {
  return {
    id,
    kind: "stockpile",
    x,
    y,
    w,
    h,
    acceptFlags: ["Wood", "Construction"],
    reservedCount: 0,
    occupancy: slots.filter((slot) => slot.resourceId !== null && slot.count > 0).length,
    slots,
  };
}

function snapshotWithResources(input: {
  readonly nodes?: readonly ResourceNodeSnapshot[];
  readonly looseItems?: readonly LooseItemSnapshot[];
  readonly stockpiles?: readonly StockpileZoneSnapshot[];
}): RenderSnapshotView {
  return {
    tick: 1,
    width: 128,
    height: 128,
    terrain: new Uint8Array(128 * 128),
    citizens: [],
    resourceNodes: input.nodes ?? [],
    looseItems: input.looseItems ?? [],
    stockpiles: input.stockpiles ?? [],
    buildings: [],
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}
