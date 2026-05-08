import { describe, expect, it } from "vitest";

import {
  buildTerrainMeshGeometry,
  terrainMeshBufferBytes,
} from "../../../src/render/three/terrain/MeshBuilder";
import { terrainColorForSeason } from "../../../src/render/three/terrain/season";
import { TILE_FOREST, TILE_GRASS, TILE_WATER } from "../../../src/runtime/world";

describe("three terrain mesh builder", () => {
  it("builds one indexed BufferGeometry with per-tile vertex colors", () => {
    const terrain = new Uint8Array([TILE_GRASS, TILE_WATER, TILE_FOREST, TILE_GRASS]);
    const built = buildTerrainMeshGeometry({ width: 2, height: 2, terrain, season: 0 });

    expect(built.vertexCount).toBe(16);
    expect(built.indexCount).toBe(24);
    expect(built.geometry.getAttribute("position").count).toBe(16);
    expect(built.geometry.getAttribute("color").count).toBe(16);
    expect(built.geometry.getIndex()?.count).toBe(24);

    const positions = built.geometry.getAttribute("position").array as Float32Array;
    expect(Array.from(positions.slice(0, 12)).filter((_value, index) => index % 3 !== 1)).toEqual([
      0, 0, 1, 0, 0, 1, 1, 1,
    ]);

    const colors = built.geometry.getAttribute("color").array as Float32Array;
    const grass = terrainColorForSeason(TILE_GRASS, 0);
    const water = terrainColorForSeason(TILE_WATER, 0);
    expect(Array.from(colors.slice(0, 3))).toEqual(grass.map((component) => expect.closeTo(component)));
    expect(Array.from(colors.slice(12, 15))).toEqual(
      water.map((component) => expect.closeTo(component)),
    );
  });

  it("keeps a 256² terrain under the phase GPU-buffer budget", () => {
    const width = 256;
    const height = 256;
    const terrain = new Uint8Array(width * height);
    for (let index = 0; index < terrain.length; index += 1) {
      terrain[index] =
        index % 13 === 0 ? TILE_WATER : index % 7 === 0 ? TILE_FOREST : TILE_GRASS;
    }

    const built = buildTerrainMeshGeometry({ width, height, terrain, season: 1 });

    expect(built.vertexCount).toBe(width * height * 4);
    expect(built.indexCount).toBe(width * height * 6);
    expect(built.geometry.getIndex()?.array).toBeInstanceOf(Uint32Array);
    expect(built.bufferBytes).toBe(terrainMeshBufferBytes(built.geometry));
    expect(built.bufferBytes).toBeLessThan(25 * 1024 * 1024);
  });
});
