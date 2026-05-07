import type { Renderer } from "./Renderer";
import type { RendererFrameInput } from "./types";

export interface RenderFrameSample {
  rafNow: DOMHighResTimeStamp;
  frameMs: number;
  renderMs: number;
  simMs: number;
}

export interface RenderLoop {
  start(): void;
  stop(): void;
  running(): boolean;
}

export interface RenderLoopOptions {
  renderer: Renderer;
  getFrameInput: (rafNow: DOMHighResTimeStamp) => RendererFrameInput;
  onFrame?: (sample: RenderFrameSample) => void;
  requestFrame?: (cb: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
  now?: () => number;
}

export function createRenderLoop(options: RenderLoopOptions): RenderLoop {
  const requestFrame = options.requestFrame ?? requestAnimationFrame;
  const cancelFrame = options.cancelFrame ?? cancelAnimationFrame;
  let handle: number | null = null;
  let lastRafNow: number | null = null;

  const readNow = (): number => (options.now ? options.now() : performance.now());

  const tick: FrameRequestCallback = (rafNow) => {
    if (handle === null) return;
    const input = options.getFrameInput(rafNow);
    const start = readNow();
    options.renderer.frame(rafNow, input);
    const renderMs = Math.max(0, readNow() - start);
    const frameMs = lastRafNow === null ? 0 : Math.max(0, rafNow - lastRafNow);
    lastRafNow = rafNow;
    options.onFrame?.({
      rafNow,
      frameMs,
      renderMs,
      simMs: input.runtime?.getStats().simMs ?? 0,
    });
    handle = requestFrame(tick);
  };

  return {
    start(): void {
      if (handle !== null) return;
      lastRafNow = null;
      handle = requestFrame(tick);
    },
    stop(): void {
      if (handle === null) return;
      cancelFrame(handle);
      handle = null;
      lastRafNow = null;
    },
    running(): boolean {
      return handle !== null;
    },
  };
}
