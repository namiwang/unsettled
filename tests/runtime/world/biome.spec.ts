import { describe, expect, it } from "vitest";

import {
  applyFaunaYield,
  applyFertilityYield,
  BIOME_CLIMATE_BAND_COLD,
  BIOME_CLIMATE_BAND_TEMPERATE,
  BIOME_CLIMATE_BAND_WARM,
  BiomeMap,
  createWorld,
  generateBiomeMap,
  Terrain,
  TILE_FOREST,
  TILE_GRASS,
  TILE_WATER,
} from "../../../src/runtime/world";

describe("biome map", () => {
  it("stores per-tile climate, fertility, and fauna in Uint8Array side tables", () => {
    const terrain = new Terrain(
      { width: 3, height: 2 },
      new Uint8Array([TILE_GRASS, TILE_FOREST, TILE_WATER, TILE_GRASS, TILE_GRASS, TILE_FOREST]),
    );
    const biome = generateBiomeMap({ seed: 42n, terrain, climateRegion: "temperate" });

    expect(biome.climateBands).toBeInstanceOf(Uint8Array);
    expect(biome.fertility).toBeInstanceOf(Uint8Array);
    expect(biome.fauna).toBeInstanceOf(Uint8Array);
    expect(biome.climateBands.byteLength).toBe(6);
    expect(biome.fertility.byteLength).toBe(6);
    expect(biome.fauna.byteLength).toBe(6);

    for (const band of biome.climateBands) {
      expect([BIOME_CLIMATE_BAND_COLD, BIOME_CLIMATE_BAND_TEMPERATE, BIOME_CLIMATE_BAND_WARM])
        .toContain(band);
    }
    for (const fertility of biome.fertility) expect(fertility).toBeGreaterThanOrEqual(0);
    for (const fertility of biome.fertility) expect(fertility).toBeLessThanOrEqual(10);
    for (const fauna of biome.fauna) expect(fauna).toBeGreaterThanOrEqual(0);
    for (const fauna of biome.fauna) expect(fauna).toBeLessThanOrEqual(10);
  });

  it("is byte-identical for the same seed and climate", () => {
    const first = createWorld({ seed: 1234n, width: 32, height: 32, climateRegion: "continental" });
    const second = createWorld({ seed: 1234n, width: 32, height: 32, climateRegion: "continental" });

    expect(Array.from(first.biome.climateBands)).toEqual(Array.from(second.biome.climateBands));
    expect(Array.from(first.biome.fertility)).toEqual(Array.from(second.biome.fertility));
    expect(Array.from(first.biome.fauna)).toEqual(Array.from(second.biome.fauna));
    expect(first.rng.drawCount()).toBe(2);
    expect(second.rng.drawCount()).toBe(2);
  });

  it("keeps the 256² biome memory budget at three bytes per tile", () => {
    const biome = createWorld({ seed: 9n, width: 256, height: 256 }).biome;
    expect(biome.climateBands.byteLength + biome.fertility.byteLength + biome.fauna.byteLength)
      .toBe(256 * 256 * 3);
  });

  it("scales crop yield from low to high fertility", () => {
    expect(applyFertilityYield(100, 0)).toBe(50);
    expect(applyFertilityYield(100, 5)).toBe(100);
    expect(applyFertilityYield(100, 10)).toBe(150);
  });

  it("scales forage and hunt yield from low to high fauna", () => {
    expect(applyFaunaYield(2, 0)).toBe(1);
    expect(applyFaunaYield(2, 5)).toBe(2);
    expect(applyFaunaYield(2, 10)).toBe(3);
  });

  it("averages fertility and fauna over fields and work radii", () => {
    const biome = new BiomeMap(
      { width: 2, height: 2 },
      {
        climateBands: new Uint8Array([
          BIOME_CLIMATE_BAND_TEMPERATE,
          BIOME_CLIMATE_BAND_TEMPERATE,
          BIOME_CLIMATE_BAND_TEMPERATE,
          BIOME_CLIMATE_BAND_TEMPERATE,
        ]),
        fertility: new Uint8Array([0, 10, 10, 0]),
        fauna: new Uint8Array([0, 10, 10, 0]),
      },
    );

    expect(biome.averageFertility([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toBe(5);
    expect(biome.averageFaunaInRadius(0, 0, 1)).toBeCloseTo(20 / 3);
  });
});
