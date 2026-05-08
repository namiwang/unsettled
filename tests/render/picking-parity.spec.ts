import "./three/mockThree";

import { describe, expect, it, vi } from "vitest";

import { createCamera } from "../../src/render/camera";
import { TILE_SIZE } from "../../src/render/constants";
import { tileToScreen } from "../../src/render/picking";
import { TileRenderer } from "../../src/render/primitives/TileRenderer";
import { ThreeRenderer } from "../../src/render/three/Renderer";
import type { RendererFrameInput, RenderSurface } from "../../src/render/types";
import type { SimRuntime } from "../../src/runtime/sim";
import { Terrain, TILE_FOREST, TILE_GRASS, TILE_WATER } from "../../src/runtime/world";
import { resetThreeMock } from "./three/mockThree";

const MATRIX_SIZE = 16;
const SURFACE: RenderSurface = {
  width: MATRIX_SIZE * TILE_SIZE,
  height: MATRIX_SIZE * TILE_SIZE,
  dpr: 1,
  bufferWidth: MATRIX_SIZE * TILE_SIZE,
  bufferHeight: MATRIX_SIZE * TILE_SIZE,
};

describe("primitive/three picking parity", () => {
  it("returns identical tile-id values for a 256-click matrix", () => {
    resetThreeMock();
    const terrain = createMatrixTerrain();
    const primitive = new TileRenderer();
    const three = new ThreeRenderer();
    const input = frameInputForTerrain(terrain);
    try {
      expect(primitive.mount(mockCanvas())).toBe(true);
      expect(three.mount(document.createElement("canvas"))).toBe(true);
      primitive.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.frame(0, input);
      expect(three.getTerrainDebugInfo()).toMatchObject({
        width: MATRIX_SIZE,
        height: MATRIX_SIZE,
        season: 1,
      });

      let checked = 0;
      for (let tileY = 0; tileY < MATRIX_SIZE; tileY += 1) {
        for (let tileX = 0; tileX < MATRIX_SIZE; tileX += 1) {
          const screen = tileToScreen(tileX, tileY, input.camera);
          const screenX = screen.x + TILE_SIZE / 2;
          const screenY = screen.y + TILE_SIZE / 2;
          const primitivePick = primitive.pick({ screenX, screenY, frame: input });
          const threePick = three.pick({ screenX, screenY, frame: input });
          expect(threePick?.tileId).toBe(primitivePick?.tileId);
          checked += 1;
        }
      }
      expect(checked).toBe(256);
    } finally {
      primitive.dispose();
      three.dispose();
    }
  });
});

function createMatrixTerrain(): Terrain {
  const terrain = new Terrain({ width: MATRIX_SIZE, height: MATRIX_SIZE });
  for (let tileY = 0; tileY < MATRIX_SIZE; tileY += 1) {
    for (let tileX = 0; tileX < MATRIX_SIZE; tileX += 1) {
      const terrainId =
        (tileX + tileY) % 11 === 0
          ? TILE_WATER
          : (tileX * 3 + tileY) % 7 === 0
            ? TILE_FOREST
            : TILE_GRASS;
      terrain.set(tileX, tileY, terrainId);
    }
  }
  return terrain;
}

function frameInputForTerrain(terrain: Terrain): RendererFrameInput {
  return {
    runtime: runtimeForTerrain(terrain),
    camera: createCamera(),
    surface: SURFACE,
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

function runtimeForTerrain(terrain: Terrain): SimRuntime {
  return {
    sim: {
      getWorld: () => ({ terrain }),
      getCalendar: () => ({ season: "Summer" }),
      getCitizens: () => [],
      getResourceNodes: () => [],
      getLooseItems: () => [],
      getStockpiles: () => [],
      getBuildings: () => [],
    },
    getTick: () => 0,
    getTickAlpha: () => 1,
    getStats: () => ({ tick: 0, tps: 0, speed: 1, paused: false, simMs: 0 }),
    paused: () => false,
  } as unknown as SimRuntime;
}

function mockCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  vi.spyOn(canvas, "getContext").mockImplementation((contextId) =>
    contextId === "2d" ? mockContext() : null,
  );
  return canvas;
}

function mockContext(): CanvasRenderingContext2D {
  return {
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 24 })),
    setLineDash: vi.fn(),
    imageSmoothingEnabled: true,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
  } as unknown as CanvasRenderingContext2D;
}
