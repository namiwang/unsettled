import { describe, expect, it, vi } from "vitest";

import { createCamera } from "../../src/render/camera";
import { TILE_SIZE } from "../../src/render/constants";
import { drawAgents } from "../../src/render/primitives/agents";
import type { RendererFrameInput } from "../../src/render/types";

function mockContext(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D;
}

describe("agent primitive rendering", () => {
  it("lerps between previous and current tile positions", () => {
    const ctx = mockContext();
    const input: RendererFrameInput = {
      runtime: {
        paused: () => false,
        sim: {
          getCitizens: () => [
            {
              id: 1,
              name: "Ada",
              ageYears: 2,
              tileX: 2,
              tileY: 1,
              prevTileX: 1,
              prevTileY: 1,
              state: 1,
              facing: 1,
              pathStep: 0,
              targetTileX: 2,
              targetTileY: 1,
              stuckCount: 0,
              ticksAtLastTile: 0,
              path: new Uint8Array(0),
            },
          ],
        },
      } as never,
      camera: createCamera(),
      surface: { width: 200, height: 200, dpr: 1, bufferWidth: 200, bufferHeight: 200 },
      overlays: 0,
      hover: null,
      picked: null,
      selectedCitizenIds: [],
      tickAlpha: 0.5,
      pathOverlayHeld: false,
      placementGhost: null,
    };
    drawAgents(ctx, input);
    expect(ctx.arc).toHaveBeenCalledWith(
      TILE_SIZE * 1.5 + TILE_SIZE / 2,
      TILE_SIZE * 1 + TILE_SIZE / 2,
      expect.any(Number),
      0,
      Math.PI * 2,
    );
  });

  it("draws a selection ring for selected citizens", () => {
    const ctx = mockContext();
    const input: RendererFrameInput = {
      runtime: {
        paused: () => true,
        sim: {
          getCitizens: () => [
            {
              id: 7,
              name: "Gale",
              ageYears: 2,
              tileX: 3,
              tileY: 3,
              prevTileX: 3,
              prevTileY: 3,
              state: 0,
              facing: 7,
              pathStep: 0,
              targetTileX: 3,
              targetTileY: 3,
              stuckCount: 0,
              ticksAtLastTile: 0,
              path: new Uint8Array(0),
            },
          ],
        },
      } as never,
      camera: createCamera(),
      surface: { width: 200, height: 200, dpr: 1, bufferWidth: 200, bufferHeight: 200 },
      overlays: 0,
      hover: null,
      picked: null,
      selectedCitizenIds: [7],
      tickAlpha: 0,
      pathOverlayHeld: false,
      placementGhost: null,
    };
    drawAgents(ctx, input);
    expect(ctx.stroke).toHaveBeenCalledTimes(1);
  });

  it("draws a cold shiver ring for selected cold citizens", () => {
    const ctx = mockContext();
    const input: RendererFrameInput = {
      runtime: {
        paused: () => true,
        sim: {
          getCitizens: () => [
            {
              id: 8,
              name: "Pax",
              ageYears: 2,
              tileX: 4,
              tileY: 4,
              prevTileX: 4,
              prevTileY: 4,
              state: 0,
              facing: 7,
              pathStep: 0,
              targetTileX: 4,
              targetTileY: 4,
              stuckCount: 0,
              ticksAtLastTile: 0,
              hunger: 17,
              cold: 12,
              path: new Uint8Array(0),
            },
          ],
        },
      } as never,
      camera: createCamera(),
      surface: { width: 200, height: 200, dpr: 1, bufferWidth: 200, bufferHeight: 200 },
      overlays: 0,
      hover: null,
      picked: null,
      selectedCitizenIds: [8],
      tickAlpha: 0,
      pathOverlayHeld: false,
      placementGhost: null,
    };
    drawAgents(ctx, input);
    expect(ctx.stroke).toHaveBeenCalledTimes(2);
    expect(ctx.setLineDash).toHaveBeenCalledWith(expect.arrayContaining([expect.any(Number)]));
  });
});
