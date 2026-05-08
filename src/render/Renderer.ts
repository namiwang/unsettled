import type { PickedTile } from "./picking";
import type { RenderSnapshotView } from "./snapshot-decoder";
import type { RendererFrameInput } from "./types";

export type RendererKind = "primitive" | "three";

export const RENDERER_DEFAULT: RendererKind = "primitive";

export interface RendererPickInput {
  readonly screenX: number;
  readonly screenY: number;
  readonly frame: RendererFrameInput;
}

export interface Renderer {
  readonly kind: RendererKind;
  mount(canvas: HTMLCanvasElement): boolean;
  resize(width: number, height: number, dpr: number): void;
  frame(now: DOMHighResTimeStamp, input: RendererFrameInput): void;
  render(snapshot: RenderSnapshotView): void;
  pick(input: RendererPickInput): PickedTile | null;
  dispose(): void;
}
