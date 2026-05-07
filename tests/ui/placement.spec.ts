import { describe, expect, it } from "vitest";

import type { BuildingDef } from "../../src/engine/content/schema";
import {
  cancelPlacement,
  confirmPlacement,
  footprintTilesForDefinition,
  openBuildMenu,
  rotatePlacement,
  startPlacement,
  updatePlacementHover,
} from "../../src/ui/placement";

const COTTAGE: BuildingDef = {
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
};

describe("placement state", () => {
  it("moves through menu, placing, hover, rotate, confirm, and cancel states", () => {
    const selecting = openBuildMenu({ mode: "idle", defId: null, rotation: 0, hover: null });
    expect(selecting.mode).toBe("selecting");

    const placing = startPlacement(COTTAGE);
    expect(placing).toMatchObject({ mode: "placing", defId: COTTAGE.id, rotation: 0 });

    const rotated = rotatePlacement(placing);
    expect(rotated.rotation).toBe(90);

    const hovered = updatePlacementHover(rotated, 4, 5, { ok: true });
    expect(hovered.hover).toEqual({ x: 4, y: 5, validation: { ok: true } });
    expect(confirmPlacement(hovered).mode).toBe("confirmed");
    expect(cancelPlacement(hovered).mode).toBe("cancelled");
  });

  it("rotates footprint tiles around the anchor deterministically", () => {
    expect(footprintTilesForDefinition(COTTAGE, 10, 20, 0)).toEqual([
      { x: 10, y: 20 },
      { x: 11, y: 20 },
      { x: 10, y: 21 },
      { x: 11, y: 21 },
    ]);
    expect(footprintTilesForDefinition(COTTAGE, 10, 20, 90)).toEqual([
      { x: 10, y: 20 },
      { x: 11, y: 20 },
      { x: 10, y: 21 },
      { x: 11, y: 21 },
    ]);
  });
});
