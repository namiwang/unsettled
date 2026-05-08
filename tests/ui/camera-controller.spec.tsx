import { act, createElement, type MutableRefObject, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type Camera,
  createCamera,
  edgeScrollVelocity,
  type WorldPixelBounds,
} from "../../src/render/camera";
import type { RenderSurface } from "../../src/render/types";
import { CameraController } from "../../src/ui/input/CameraController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nativeRequestAnimationFrame = window.requestAnimationFrame;
const nativeCancelAnimationFrame = window.cancelAnimationFrame;
const DEFAULT_SURFACE: RenderSurface = {
  width: 200,
  height: 100,
  dpr: 1,
  bufferWidth: 200,
  bufferHeight: 100,
};
const DEFAULT_BOUNDS: WorldPixelBounds = { width: 2_000, height: 2_000 };

const mountedRoots: Root[] = [];
let frameCallbacks = new Map<number, FrameRequestCallback>();
let nextFrameHandle = 0;
let requestAnimationFrameMock: ReturnType<typeof vi.fn>;
let cancelAnimationFrameMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  frameCallbacks = new Map();
  nextFrameHandle = 0;
  requestAnimationFrameMock = vi.fn((callback: FrameRequestCallback): number => {
    nextFrameHandle += 1;
    frameCallbacks.set(nextFrameHandle, callback);
    return nextFrameHandle;
  });
  cancelAnimationFrameMock = vi.fn((handle: number): void => {
    frameCallbacks.delete(handle);
  });
  Object.defineProperty(window, "requestAnimationFrame", {
    configurable: true,
    writable: true,
    value: requestAnimationFrameMock,
  });
  Object.defineProperty(window, "cancelAnimationFrame", {
    configurable: true,
    writable: true,
    value: cancelAnimationFrameMock,
  });
});

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  Object.defineProperty(window, "requestAnimationFrame", {
    configurable: true,
    writable: true,
    value: nativeRequestAnimationFrame,
  });
  Object.defineProperty(window, "cancelAnimationFrame", {
    configurable: true,
    writable: true,
    value: nativeCancelAnimationFrame,
  });
});

describe("CameraController edge scroll", () => {
  it("pans the shared camera while the pointer rests near a canvas edge", async () => {
    const { canvas, camera } = await mountController({
      camera: { x: 500, y: 500, zoom: 1 },
    });

    dispatchPointer(canvas, "pointermove", { clientX: 199, clientY: 50 });
    expect(requestAnimationFrameMock).toHaveBeenCalledTimes(1);

    await runAnimationFrames(16.67);

    expect(camera.x).toBeGreaterThan(500);
    expect(camera.y).toBe(500);
  });

  it("does not pan or start a timer when the pointer is away from the edge", async () => {
    const { canvas, camera } = await mountController({
      camera: { x: 500, y: 500, zoom: 1 },
    });

    dispatchPointer(canvas, "pointermove", { clientX: 100, clientY: 50 });
    await runAnimationFrames(16.67);

    expect(requestAnimationFrameMock).not.toHaveBeenCalled();
    expect(camera).toEqual({ x: 500, y: 500, zoom: 1 });
  });

  it("cancels pending edge-scroll when the pointer leaves the canvas", async () => {
    const { canvas, camera } = await mountController({
      camera: { x: 500, y: 500, zoom: 1 },
    });

    dispatchPointer(canvas, "pointermove", { clientX: 199, clientY: 50 });
    expect(frameCallbacks.size).toBe(1);

    dispatchPointer(canvas, "pointerleave", { clientX: 201, clientY: 50 });
    await runAnimationFrames(16.67);

    expect(cancelAnimationFrameMock).toHaveBeenCalledTimes(1);
    expect(camera).toEqual({ x: 500, y: 500, zoom: 1 });
  });

  it("treats coordinates outside the viewport as inactive", () => {
    expect(edgeScrollVelocity({ x: -1, y: 50 }, DEFAULT_SURFACE)).toEqual({ x: 0, y: 0 });
    expect(edgeScrollVelocity({ x: 201, y: 50 }, DEFAULT_SURFACE)).toEqual({ x: 0, y: 0 });
    expect(edgeScrollVelocity({ x: 100, y: 101 }, DEFAULT_SURFACE)).toEqual({ x: 0, y: 0 });
  });
});

async function mountController(options: {
  camera?: Camera;
  surface?: RenderSurface;
  bounds?: WorldPixelBounds;
}): Promise<{ canvas: HTMLCanvasElement; camera: Camera }> {
  const canvas = document.createElement("canvas");
  const surface = options.surface ?? DEFAULT_SURFACE;
  vi.spyOn(canvas, "getBoundingClientRect").mockImplementation(() => rectForSurface(surface));
  document.body.appendChild(canvas);

  const canvasRef: RefObject<HTMLCanvasElement | null> = { current: canvas };
  const cameraRef: MutableRefObject<Camera> = {
    current: options.camera ?? createCamera(),
  };
  const surfaceRef: MutableRefObject<RenderSurface> = { current: surface };
  const getWorldBounds = () => options.bounds ?? DEFAULT_BOUNDS;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(
      createElement(CameraController, {
        canvasRef,
        cameraRef,
        surfaceRef,
        getWorldBounds,
      }),
    );
    await settle();
  });

  return { canvas, camera: cameraRef.current };
}

function rectForSurface(surface: RenderSurface): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width: surface.width,
    height: surface.height,
    right: surface.width,
    bottom: surface.height,
    toJSON: () => ({}),
  } as DOMRect;
}

function dispatchPointer(
  target: HTMLElement,
  type: string,
  init: PointerEventInit & Pick<MouseEventInit, "clientX" | "clientY">,
): void {
  const eventInit: PointerEventInit = {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    button: 0,
    buttons: 0,
    ...init,
  };
  const event =
    typeof PointerEvent === "function"
      ? new PointerEvent(type, eventInit)
      : (new MouseEvent(type, eventInit) as PointerEvent);
  target.dispatchEvent(event);
}

async function runAnimationFrames(now: number): Promise<void> {
  await act(async () => {
    const pending = Array.from(frameCallbacks.values());
    frameCallbacks.clear();
    for (const callback of pending) callback(now);
    await settle();
  });
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}
