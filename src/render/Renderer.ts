import type { RendererFrameInput } from "./types";

export interface Renderer {
  init(ctx: CanvasRenderingContext2D): void;
  resize(width: number, height: number, dpr: number): void;
  frame(now: DOMHighResTimeStamp, input: RendererFrameInput): void;
  dispose(): void;
}
