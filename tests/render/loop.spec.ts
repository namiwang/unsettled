import { describe, expect, it, vi } from "vitest";

import { createRenderLoop } from "../../src/render/loop";
import type { Renderer } from "../../src/render/Renderer";
import type { RendererFrameInput } from "../../src/render/types";

const frameInput: RendererFrameInput = {
  runtime: null,
  camera: { x: 0, y: 0, zoom: 1 },
  surface: { width: 100, height: 100, dpr: 1, bufferWidth: 100, bufferHeight: 100 },
  overlays: 0,
  hover: null,
  picked: null,
  selectedCitizenIds: [],
  tickAlpha: 1,
  pathOverlayHeld: false,
  placementGhost: null,
};

function fakeRenderer(): Renderer {
  return {
    kind: "primitive",
    mount: vi.fn(() => true),
    resize: vi.fn(),
    frame: vi.fn(),
    render: vi.fn(),
    pick: vi.fn(() => null),
    dispose: vi.fn(),
  };
}

describe("render loop", () => {
  it("drives renderer frames through RAF and reports durations", () => {
    const renderer = fakeRenderer();
    const callbacks = new Map<number, FrameRequestCallback>();
    let nextHandle = 0;
    const requestFrame = vi.fn((cb: FrameRequestCallback) => {
      nextHandle += 1;
      callbacks.set(nextHandle, cb);
      return nextHandle;
    });
    const cancelFrame = vi.fn((handle: number) => callbacks.delete(handle));
    const times = [10, 12, 20, 25];
    const onFrame = vi.fn();

    const loop = createRenderLoop({
      renderer,
      getFrameInput: () => frameInput,
      requestFrame,
      cancelFrame,
      now: () => times.shift() ?? 25,
      onFrame,
    });

    loop.start();
    callbacks.get(1)?.(100);
    callbacks.get(2)?.(116.67);

    expect(renderer.frame).toHaveBeenCalledTimes(2);
    expect(onFrame).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ frameMs: 0, renderMs: 2 }),
    );
    expect(onFrame).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ frameMs: expect.closeTo(16.67, 2), renderMs: 5 }),
    );

    loop.stop();
    expect(cancelFrame).toHaveBeenCalledWith(3);
    expect(loop.running()).toBe(false);
  });

  it("does not double-start", () => {
    const renderer = fakeRenderer();
    const requestFrame = vi.fn(() => 1);
    const loop = createRenderLoop({
      renderer,
      getFrameInput: () => frameInput,
      requestFrame,
      cancelFrame: vi.fn(),
      now: () => 0,
    });
    loop.start();
    loop.start();
    expect(requestFrame).toHaveBeenCalledTimes(1);
  });
});
