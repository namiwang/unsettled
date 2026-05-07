import type { Renderer } from "../Renderer";
import type { RendererFrameInput } from "../types";

const BACKGROUND = "#101418";

export class BackgroundRenderer implements Renderer {
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 1;
  private height = 1;
  private dpr = 1;

  init(ctx: CanvasRenderingContext2D): void {
    this.ctx = ctx;
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
  }

  frame(_now: DOMHighResTimeStamp, _input: RendererFrameInput): void {
    if (!this.ctx) return;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.fillStyle = BACKGROUND;
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  dispose(): void {
    this.ctx = null;
  }
}
