import { describe, expect, it, vi } from "vitest";

import { createRng } from "../../src/engine/rng";
import { createCamera } from "../../src/render/camera";
import { assertKnownTerrainIds } from "../../src/render/colors";
import { TileRenderer, visibleTileRange } from "../../src/render/primitives/TileRenderer";
import type { RendererFrameInput } from "../../src/render/types";
import { generateTerrain, Terrain, TILE_GRASS, TILE_WATER } from "../../src/runtime/world";

function mockContext(): CanvasRenderingContext2D {
  return {
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 24 })),
    imageSmoothingEnabled: true,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textBaseline: "alphabetic",
  } as unknown as CanvasRenderingContext2D;
}

function mockCanvas(ctx: CanvasRenderingContext2D): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  vi.spyOn(canvas, "getContext").mockReturnValue(ctx);
  return canvas;
}

describe("tile renderer", () => {
  it("has colors for every generated terrain id", () => {
    const terrain = generateTerrain(createRng(42n), { width: 64, height: 64 });
    expect(() => assertKnownTerrainIds(new Set(terrain.cells))).not.toThrow();
  });

  it("clips tile iteration to the visible range", () => {
    const range = visibleTileRange(
      { x: 24, y: 48, zoom: 1 },
      { width: 96, height: 96 },
      { width: 64, height: 64 },
    );
    expect(range).toEqual({ startX: 0, endX: 5, startY: 1, endY: 6 });
  });

  it("draws terrain cells as fillRect calls", () => {
    const terrain = new Terrain({ width: 2, height: 2 });
    terrain.set(0, 0, TILE_GRASS);
    terrain.set(1, 0, TILE_WATER);
    terrain.set(0, 1, TILE_WATER);
    terrain.set(1, 1, TILE_GRASS);
    const ctx = mockContext();
    const renderer = new TileRenderer();
    expect(renderer.mount(mockCanvas(ctx))).toBe(true);
    renderer.resize(48, 48, 1);
    const input: RendererFrameInput = {
      runtime: {
        sim: { getWorld: () => ({ terrain }) },
        getStats: () => ({ simMs: 0 }),
      } as never,
      camera: createCamera(),
      surface: { width: 48, height: 48, dpr: 1, bufferWidth: 48, bufferHeight: 48 },
      overlays: 0,
      hover: null,
      picked: null,
      selectedCitizenIds: [],
      tickAlpha: 1,
      pathOverlayHeld: false,
      placementGhost: null,
    };
    renderer.frame(0, input);
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 48, 48);
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 24, 24);
    expect(ctx.fillRect).toHaveBeenCalledWith(24, 24, 24, 24);
  });
});
