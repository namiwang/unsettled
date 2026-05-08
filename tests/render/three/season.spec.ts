import { describe, expect, it } from "vitest";

import {
  buildTerrainMeshGeometry,
  updateTerrainMeshColors,
} from "../../../src/render/three/terrain/MeshBuilder";
import {
  normalizeSeasonIndex,
  terrainColorForSeason,
} from "../../../src/render/three/terrain/season";
import { TILE_GRASS } from "../../../src/runtime/world";

describe("three terrain seasons", () => {
  it("normalizes sim calendar season values", () => {
    expect(normalizeSeasonIndex("Spring")).toBe(0);
    expect(normalizeSeasonIndex("Summer")).toBe(1);
    expect(normalizeSeasonIndex("Autumn")).toBe(2);
    expect(normalizeSeasonIndex("Winter")).toBe(3);
    expect(normalizeSeasonIndex(2)).toBe(2);
  });

  it("applies distinct renderer-side color tints", () => {
    const seasons = [0, 1, 2, 3] as const;
    const colors = seasons.map((season) => terrainColorForSeason(TILE_GRASS, season).join(","));
    expect(new Set(colors).size).toBe(4);
  });

  it("updates an existing color attribute when the season changes", () => {
    const terrain = new Uint8Array([TILE_GRASS]);
    const built = buildTerrainMeshGeometry({ width: 1, height: 1, terrain, season: 0 });
    const color = built.geometry.getAttribute("color") as {
      readonly array: Float32Array;
      readonly version: number;
    };
    const before = Array.from(color.array.slice(0, 3));
    const versionBefore = color.version;

    updateTerrainMeshColors(built.geometry, { width: 1, height: 1, terrain, season: 3 });

    const after = Array.from(color.array.slice(0, 3));
    expect(after).not.toEqual(before);
    expect(color.version).toBeGreaterThan(versionBefore);
  });
});
