import { PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { describe, expect, it } from "vitest";

import {
  createEmptyRenderSnapshot,
  updateRenderSnapshotFromFrame,
} from "../../../src/render/snapshot-decoder";
import { createSunLightingRig } from "../../../src/render/three/lighting/sun";
import { ThreeRenderer } from "../../../src/render/three/Renderer";
import type { ThreeSceneGraph } from "../../../src/render/three/scene";
import {
  buildTerrainChunkMeshGeometry,
  buildTerrainMeshGeometry,
  terrainMeshBufferBytes,
} from "../../../src/render/three/terrain/MeshBuilder";
import { terrainColorForSeason } from "../../../src/render/three/terrain/season";
import type { RendererFrameInput } from "../../../src/render/types";
import {
  createChunkGrid,
  Terrain,
  TILE_FOREST,
  TILE_GRASS,
  TILE_WATER,
} from "../../../src/runtime/world";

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
    expect(Array.from(colors.slice(0, 3))).toEqual(
      grass.map((component) => expect.closeTo(component)),
    );
    expect(Array.from(colors.slice(12, 15))).toEqual(
      water.map((component) => expect.closeTo(component)),
    );
  });

  it("keeps a 256² terrain under the phase GPU-buffer budget", () => {
    const width = 256;
    const height = 256;
    const terrain = new Uint8Array(width * height);
    for (let index = 0; index < terrain.length; index += 1) {
      terrain[index] = index % 13 === 0 ? TILE_WATER : index % 7 === 0 ? TILE_FOREST : TILE_GRASS;
    }

    const built = buildTerrainMeshGeometry({ width, height, terrain, season: 1 });

    expect(built.vertexCount).toBe(width * height * 4);
    expect(built.indexCount).toBe(width * height * 6);
    expect(built.geometry.getIndex()?.array).toBeInstanceOf(Uint32Array);
    expect(built.bufferBytes).toBe(terrainMeshBufferBytes(built.geometry));
    expect(built.bufferBytes).toBeLessThan(25 * 1024 * 1024);
  });

  it("builds a clipped chunk geometry without retessellating the full map", () => {
    const width = 70;
    const height = 65;
    const terrain = new Uint8Array(width * height).fill(TILE_GRASS);
    const chunks = createChunkGrid({ width, height });
    const chunk = chunks.chunkAt(2, 2);

    const built = buildTerrainChunkMeshGeometry({ width, height, terrain, season: 0, chunk });

    expect(chunk.maxX - chunk.minX).toBe(6);
    expect(chunk.maxY - chunk.minY).toBe(1);
    expect(built.vertexCount).toBe(6 * 1 * 4);
    expect(built.indexCount).toBe(6 * 1 * 6);
  });

  it("syncs renderer-owned dirty chunk snapshots without draining sim terrain chunks", () => {
    const terrain = new Terrain({ width: 70, height: 65 });
    terrain.clearDirtyChunks();
    terrain.set(33, 2, TILE_WATER);
    const dirtyBefore = terrain.chunks.dirtyChunks().map((chunk) => chunk.id);
    expect(dirtyBefore).toEqual([1]);

    const snapshot = updateRenderSnapshotFromFrame(frameForTerrain(terrain), createEmptyRenderSnapshot());
    expect(snapshot.terrainChunks).not.toBe(terrain.chunks);
    expect(snapshot.terrainChunks).not.toHaveProperty("drainDirtyChunks");

    const renderer = new ThreeRenderer();
    attachFakeGraph(renderer);
    try {
      renderer.render(snapshot);
      expect(terrain.chunks.dirtyChunks().map((chunk) => chunk.id)).toEqual(dirtyBefore);
    } finally {
      renderer.dispose();
    }
  });
});

function frameForTerrain(terrain: Terrain): RendererFrameInput {
  return {
    runtime: {
      getTick: () => 0,
      sim: {
        getWorld: () => ({ terrain }),
        getCitizens: () => [],
        getResourceNodes: () => [],
        getLooseItems: () => [],
        getStockpiles: () => [],
        getBuildings: () => [],
      },
    } as unknown as RendererFrameInput["runtime"],
    camera: { x: 0, y: 0, zoom: 1 },
    surface: { width: 800, height: 600, dpr: 1, bufferWidth: 800, bufferHeight: 600 },
    overlays: 0,
    hover: null,
    picked: null,
    selectedCitizenIds: [],
    selectedBuildingId: null,
    tickAlpha: 1,
    pathOverlayHeld: false,
    placementGhost: null,
  };
}

function attachFakeGraph(renderer: ThreeRenderer): void {
  const scene = new Scene();
  const graph: ThreeSceneGraph = {
    scene,
    camera: new PerspectiveCamera(),
    lighting: createSunLightingRig(scene),
    renderer: {
      shadowMap: {},
      setClearColor: () => undefined,
      dispose: () => undefined,
      forceContextLoss: () => undefined,
    } as unknown as WebGLRenderer,
  };
  (renderer as unknown as { graph: ThreeSceneGraph }).graph = graph;
}
