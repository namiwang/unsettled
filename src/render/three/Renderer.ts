import { type BufferGeometry, Mesh, type MeshLambertMaterial, type WebGLRenderer } from "three";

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
import { pickTerrainTile } from "./picking";
import { createThreeRafGate, type ThreeRafGate } from "./raf";
import { createThreeScene, type ThreeSceneGraph } from "./scene";
import { createTerrainMaterial } from "./terrain/material";
import {
  buildTerrainMeshGeometry,
  terrainMeshBufferBytes,
  updateTerrainMeshColors,
} from "./terrain/MeshBuilder";
import { normalizeSeasonIndex, type SeasonIndex } from "./terrain/season";

export class ThreeRenderer implements Renderer {
  readonly kind = "three" as const;
  private readonly camera = new ThreeCameraController();
  private readonly snapshot = createEmptyRenderSnapshot();
  private readonly walkStats = createRenderSnapshotWalkStats();
  private readonly rafGate: ThreeRafGate = createThreeRafGate();
  private graph: ThreeSceneGraph | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private terrainMesh: Mesh<BufferGeometry, MeshLambertMaterial> | null = null;
  private terrainCells: Uint8Array | null = null;
  private terrainWidth = 0;
  private terrainHeight = 0;
  private terrainSeason: SeasonIndex = 0;
  private currentSeason: SeasonIndex = 0;
  private terrainBufferBytes = 0;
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
    this.currentSeason = seasonIndexFromFrame(input);
    this.render(updateRenderSnapshotFromFrame(input, this.snapshot));
    const graph = this.graph;
    if (!graph || !this.rafGate.active()) return;
    this.camera.sync(graph.camera, input.camera, this.surface);
    graph.renderer.render(graph.scene, graph.camera);
  }

  render(snapshot: RenderSnapshotView): void {
    walkRenderSnapshot(snapshot, this.walkStats);
    this.syncTerrain(snapshot);
  }

  pick(input: RendererPickInput) {
    const graph = this.graph;
    if (!graph) return null;
    this.currentSeason = seasonIndexFromFrame(input.frame);
    const snapshot = updateRenderSnapshotFromFrame(input.frame, this.snapshot);
    this.render(snapshot);
    if (!this.terrainMesh || !snapshot.terrain) return null;
    this.camera.sync(graph.camera, input.frame.camera, input.frame.surface);
    return pickTerrainTile({
      screenX: input.screenX,
      screenY: input.screenY,
      surface: input.frame.surface,
      camera: graph.camera,
      terrainMesh: this.terrainMesh,
      width: snapshot.width,
      height: snapshot.height,
      terrain: snapshot.terrain,
    });
  }

  getLastSnapshotStats(): RenderSnapshotWalkStats {
    return { ...this.walkStats };
  }

  getTerrainDebugInfo():
    | {
        readonly width: number;
        readonly height: number;
        readonly season: SeasonIndex;
        readonly bufferBytes: number;
      }
    | null {
    if (!this.terrainMesh) return null;
    return {
      width: this.terrainWidth,
      height: this.terrainHeight,
      season: this.terrainSeason,
      bufferBytes: this.terrainBufferBytes,
    };
  }

  dispose(): void {
    const canvas = this.canvas;
    if (canvas) {
      canvas.removeEventListener("webglcontextlost", this.onContextLost);
      canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
      this.canvas = null;
    }
    this.clearTerrainMesh();
    disposeRenderer(this.graph?.renderer ?? null);
    this.graph = null;
    this.rafGate.resume();
  }

  private syncTerrain(snapshot: RenderSnapshotView): void {
    const graph = this.graph;
    const terrain = snapshot.terrain;
    if (!graph || !terrain || snapshot.width <= 0 || snapshot.height <= 0) {
      this.clearTerrainMesh();
      return;
    }

    const rebuild =
      this.terrainMesh === null ||
      this.terrainCells !== terrain ||
      this.terrainWidth !== snapshot.width ||
      this.terrainHeight !== snapshot.height;

    if (rebuild) {
      this.clearTerrainMesh();
      const built = buildTerrainMeshGeometry({
        width: snapshot.width,
        height: snapshot.height,
        terrain,
        season: this.currentSeason,
      });
      const mesh = new Mesh(built.geometry, createTerrainMaterial());
      mesh.name = "terrain";
      mesh.frustumCulled = false;
      graph.scene.add(mesh);
      this.terrainMesh = mesh;
      this.terrainCells = terrain;
      this.terrainWidth = snapshot.width;
      this.terrainHeight = snapshot.height;
      this.terrainSeason = this.currentSeason;
      this.terrainBufferBytes = built.bufferBytes;
      return;
    }

    const mesh = this.terrainMesh;
    if (!mesh) return;
    if (this.terrainSeason !== this.currentSeason) {
      updateTerrainMeshColors(mesh.geometry, {
        width: snapshot.width,
        height: snapshot.height,
        terrain,
        season: this.currentSeason,
      });
      this.terrainSeason = this.currentSeason;
      this.terrainBufferBytes = terrainMeshBufferBytes(mesh.geometry);
    }
  }

  private clearTerrainMesh(): void {
    const mesh = this.terrainMesh;
    if (!mesh) return;
    this.graph?.scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    this.terrainMesh = null;
    this.terrainCells = null;
    this.terrainWidth = 0;
    this.terrainHeight = 0;
    this.terrainSeason = 0;
    this.terrainBufferBytes = 0;
  }
}

function disposeRenderer(renderer: WebGLRenderer | null): void {
  if (!renderer) return;
  renderer.dispose();
  renderer.forceContextLoss();
}

interface CalendarLike {
  readonly season?: unknown;
  readonly seasonIndex?: unknown;
  readonly month?: unknown;
}

interface RuntimeWithCalendar {
  readonly season?: unknown;
  getCalendar?(): CalendarLike;
}

function seasonIndexFromFrame(input: RendererFrameInput): SeasonIndex {
  const sim = input.runtime?.sim as unknown as RuntimeWithCalendar | undefined;
  const calendar = sim?.getCalendar?.();
  if (calendar?.seasonIndex !== undefined) return normalizeSeasonIndex(calendar.seasonIndex);
  if (calendar?.season !== undefined) return normalizeSeasonIndex(calendar.season);
  if (typeof calendar?.month === "number") {
    return normalizeSeasonIndex(Math.trunc((calendar.month - 1) / 3));
  }
  return normalizeSeasonIndex(sim?.season);
}
