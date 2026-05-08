import type { WebGLRenderer } from "three";

import type { Renderer, RendererPickInput } from "../Renderer";
import {
  createEmptyRenderSnapshot,
  createRenderSnapshotWalkStats,
  type RenderSnapshotView,
  type RenderSnapshotWalkStats,
  updateRenderSnapshotFromFrame,
  walkRenderSnapshot,
} from "../snapshot-decoder";
import type { RendererFrameInput } from "../types";
import { ThreeCameraController } from "./Camera";
import { createThreeRafGate, type ThreeRafGate } from "./raf";
import { createThreeScene, type ThreeSceneGraph } from "./scene";

export class ThreeRenderer implements Renderer {
  readonly kind = "three" as const;
  private readonly camera = new ThreeCameraController();
  private readonly snapshot = createEmptyRenderSnapshot();
  private readonly walkStats = createRenderSnapshotWalkStats();
  private readonly rafGate: ThreeRafGate = createThreeRafGate();
  private graph: ThreeSceneGraph | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private readonly surface = {
    width: 1,
    height: 1,
    dpr: 1,
    bufferWidth: 1,
    bufferHeight: 1,
  };

  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.rafGate.pause();
  };

  private readonly onContextRestored = () => {
    this.rafGate.resume();
  };

  mount(canvas: HTMLCanvasElement): boolean {
    this.dispose();
    try {
      this.graph = createThreeScene(canvas);
    } catch {
      this.graph = null;
      return false;
    }
    this.canvas = canvas;
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored);
    this.resize(this.surface.width, this.surface.height, this.surface.dpr);
    return true;
  }

  resize(width: number, height: number, dpr: number): void {
    this.surface.width = width;
    this.surface.height = height;
    this.surface.dpr = dpr;
    this.surface.bufferWidth = Math.max(1, Math.floor(width * dpr));
    this.surface.bufferHeight = Math.max(1, Math.floor(height * dpr));
    const graph = this.graph;
    if (!graph) return;
    graph.renderer.setPixelRatio(dpr);
    graph.renderer.setSize(width, height, false);
    graph.camera.aspect = height > 0 ? width / height : 1;
    graph.camera.updateProjectionMatrix();
  }

  frame(_now: DOMHighResTimeStamp, input: RendererFrameInput): void {
    this.render(updateRenderSnapshotFromFrame(input, this.snapshot));
    const graph = this.graph;
    if (!graph || !this.rafGate.active()) return;
    this.camera.sync(graph.camera, input.camera, this.surface);
    graph.renderer.render(graph.scene, graph.camera);
  }

  render(snapshot: RenderSnapshotView): void {
    walkRenderSnapshot(snapshot, this.walkStats);
  }

  pick(_input: RendererPickInput): null {
    return null;
  }

  getLastSnapshotStats(): RenderSnapshotWalkStats {
    return { ...this.walkStats };
  }

  dispose(): void {
    const canvas = this.canvas;
    if (canvas) {
      canvas.removeEventListener("webglcontextlost", this.onContextLost);
      canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
      this.canvas = null;
    }
    disposeRenderer(this.graph?.renderer ?? null);
    this.graph = null;
    this.rafGate.resume();
  }
}

function disposeRenderer(renderer: WebGLRenderer | null): void {
  if (!renderer) return;
  renderer.dispose();
  renderer.forceContextLoss();
}
