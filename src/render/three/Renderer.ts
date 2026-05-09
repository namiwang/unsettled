import {
  type BufferGeometry,
  Color,
  Group,
  Mesh,
  type MeshLambertMaterial,
  type WebGLRenderer,
} from "three";

import { type ChunkCoord, type ChunkGrid, createChunkGrid } from "../../runtime/world";
import { tileCullBounds, visibleChunksForBounds } from "../culling";
import type { Renderer, RendererPickInput } from "../Renderer";
import {
  createEmptyRenderSnapshot,
  createRenderSnapshotWalkStats,
  type RenderSnapshotView,
  type RenderSnapshotWalkStats,
  type RenderTerrainChunk,
  updateRenderSnapshotFromFrame,
  walkRenderSnapshot,
} from "../snapshot-decoder";
import type { RendererFrameInput } from "../types";
import { ThreeAudioEventMapper } from "./audio-events";
import { ThreeCameraController } from "./Camera";
import { BuildingMeshes, type BuildingMeshesDebugInfo } from "./entities/BuildingMeshes";
import { CitizenMesh, type CitizenMeshDebugInfo } from "./entities/CitizenMesh";
import { type ResourceMeshDebugInfo, ResourceMeshes } from "./entities/ResourceMeshes";
import { type DayCycleSample, sampleDayCycle } from "./lighting/day-cycle";
import { blendHexColors, type SeasonMood, seasonMoodForSeason } from "./lighting/season-mood";
import {
  type BlobShadowDebugInfo,
  BlobShadowLayer,
  configureObjectShadowFlags,
  configureRendererShadowMaps,
  configureSunShadowMap,
  DEFAULT_SHADOW_QUALITY,
  type ShadowQuality,
} from "./lighting/shadows";
import { applySunLighting } from "./lighting/sun";
import { pickEntityOrTerrain } from "./picking";
import { createThreeRafGate, type ThreeRafGate } from "./raf";
import { createThreeScene, type ThreeSceneGraph } from "./scene";
import { SelectionLayer, type SelectionLayerDebugInfo } from "./SelectionLayer";
import { buildTerrainHeightMap, type TerrainHeightMap } from "./terrain/heightmap";
import { createTerrainMaterial } from "./terrain/material";
import {
  buildTerrainChunkMeshGeometry,
  terrainMeshBufferBytes,
  updateTerrainChunkMeshColors,
} from "./terrain/MeshBuilder";
import { normalizeSeasonIndex, type SeasonIndex } from "./terrain/season";
import { type WeatherLayerDebugInfo, WeatherParticleLayer } from "./weather/WeatherLayer";

interface TerrainChunkMesh {
  readonly chunk: ChunkCoord;
  readonly mesh: Mesh<BufferGeometry, MeshLambertMaterial>;
  bufferBytes: number;
}

export class ThreeRenderer implements Renderer {
  readonly kind = "three" as const;
  private readonly camera = new ThreeCameraController();
  private readonly snapshot = createEmptyRenderSnapshot();
  private readonly walkStats = createRenderSnapshotWalkStats();
  private readonly rafGate: ThreeRafGate = createThreeRafGate();
  private graph: ThreeSceneGraph | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private terrainMesh: Group | null = null;
  private readonly terrainChunkMeshes = new Map<number, TerrainChunkMesh>();
  private readonly rendererDirtyTerrainChunks = new Set<number>();
  private terrainHeightMap: TerrainHeightMap | null = null;
  private fallbackTerrainChunks: ChunkGrid | null = null;
  private terrainCells: Uint8Array | null = null;
  private terrainWidth = 0;
  private terrainHeight = 0;
  private terrainSeason: SeasonIndex = 0;
  private terrainDirtyRevision = -1;
  private currentSeason: SeasonIndex = 0;
  private terrainBufferBytes = 0;
  private terrainVisibleChunks = 0;
  private terrainRebuiltChunksLastFrame = 0;
  private citizenMesh: CitizenMesh | null = null;
  private buildingMeshes: BuildingMeshes | null = null;
  private resourceMeshes: ResourceMeshes | null = null;
  private selectionLayer: SelectionLayer | null = null;
  private shadowLayer: BlobShadowLayer | null = null;
  private weatherLayer: WeatherParticleLayer | null = null;
  private shadowQuality: ShadowQuality = DEFAULT_SHADOW_QUALITY;
  private lastLightingDebug: ThreeLightingDebugInfo | null = null;
  private readonly audioEvents = new ThreeAudioEventMapper();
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
    const graph = this.graph;
    if (!graph) return false;
    this.canvas = canvas;
    this.initializeEntityLayers(graph);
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
    const snapshot = updateRenderSnapshotFromFrame(input, this.snapshot);
    walkRenderSnapshot(snapshot, this.walkStats);
    this.audioEvents.update(snapshot, input);
    this.syncScene(snapshot, input);
    const graph = this.graph;
    if (!graph || !this.rafGate.active()) return;
    this.camera.sync(graph.camera, input.camera, this.surface);
    graph.renderer.render(graph.scene, graph.camera);
  }

  render(snapshot: RenderSnapshotView): void {
    walkRenderSnapshot(snapshot, this.walkStats);
    this.syncScene(snapshot, null);
  }

  pick(input: RendererPickInput) {
    const graph = this.graph;
    if (!graph) return null;
    this.currentSeason = seasonIndexFromFrame(input.frame);
    const snapshot = updateRenderSnapshotFromFrame(input.frame, this.snapshot);
    walkRenderSnapshot(snapshot, this.walkStats);
    this.syncScene(snapshot, input.frame);
    if (!this.terrainMesh || !snapshot.terrain) return null;
    this.camera.sync(graph.camera, input.frame.camera, input.frame.surface);
    return pickEntityOrTerrain({
      screenX: input.screenX,
      screenY: input.screenY,
      surface: input.frame.surface,
      camera: graph.camera,
      terrainMesh: this.terrainMesh,
      width: snapshot.width,
      height: snapshot.height,
      terrain: snapshot.terrain,
      entityObjects: [
        ...(this.citizenMesh ? [this.citizenMesh.object] : []),
        ...(this.buildingMeshes?.pickableObjects() ?? []),
        ...(this.resourceMeshes?.pickableObjects() ?? []),
      ],
    });
  }

  getLastSnapshotStats(): RenderSnapshotWalkStats {
    return { ...this.walkStats };
  }

  getTerrainDebugInfo(): {
    readonly width: number;
    readonly height: number;
    readonly season: SeasonIndex;
    readonly bufferBytes: number;
    readonly chunks: number;
    readonly visibleChunks: number;
    readonly rebuiltChunksLastFrame: number;
  } | null {
    if (!this.terrainMesh) return null;
    return {
      width: this.terrainWidth,
      height: this.terrainHeight,
      season: this.terrainSeason,
      bufferBytes: this.terrainBufferBytes,
      chunks: this.terrainChunkMeshes.size,
      visibleChunks: this.terrainVisibleChunks,
      rebuiltChunksLastFrame: this.terrainRebuiltChunksLastFrame,
    };
  }

  getEntityDebugInfo(): {
    readonly citizens: CitizenMeshDebugInfo;
    readonly buildings: BuildingMeshesDebugInfo;
    readonly resources: ResourceMeshDebugInfo;
    readonly selection: SelectionLayerDebugInfo;
    readonly shadows: BlobShadowDebugInfo;
    readonly weather: WeatherLayerDebugInfo;
    readonly drawCalls: number;
  } | null {
    if (
      !this.citizenMesh ||
      !this.buildingMeshes ||
      !this.resourceMeshes ||
      !this.selectionLayer ||
      !this.shadowLayer ||
      !this.weatherLayer
    ) {
      return null;
    }
    const citizens = this.citizenMesh.getDebugInfo();
    const buildings = this.buildingMeshes.getDebugInfo();
    const resources = this.resourceMeshes.getDebugInfo();
    const selection = this.selectionLayer.getDebugInfo();
    const shadows = this.shadowLayer.getDebugInfo();
    const weather = this.weatherLayer.getDebugInfo();
    return {
      citizens,
      buildings,
      resources,
      selection,
      shadows,
      weather,
      drawCalls:
        this.terrainVisibleChunks +
        shadows.drawCalls +
        weather.drawCalls +
        citizens.drawCalls +
        buildings.drawCalls +
        resources.drawCalls +
        (selection.visible ? 1 : 0),
    };
  }

  getLightingDebugInfo(): ThreeLightingDebugInfo | null {
    return this.lastLightingDebug ? { ...this.lastLightingDebug } : null;
  }

  getWeatherDebugInfo(): WeatherLayerDebugInfo | null {
    return this.weatherLayer?.getDebugInfo() ?? null;
  }

  dispose(): void {
    const canvas = this.canvas;
    if (canvas) {
      canvas.removeEventListener("webglcontextlost", this.onContextLost);
      canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
      this.canvas = null;
    }
    this.clearTerrainMesh();
    this.disposeEntityLayers();
    disposeRenderer(this.graph?.renderer ?? null);
    this.graph = null;
    this.rafGate.resume();
    this.audioEvents.reset();
  }

  private syncScene(snapshot: RenderSnapshotView, input: RendererFrameInput | null): void {
    const mood = this.syncLighting(snapshot, input);
    this.syncTerrain(snapshot, input);
    this.syncEntityLayers(snapshot, input, mood);
    this.syncShadowQuality(snapshot);
    this.syncWeather(snapshot, input);
  }

  private syncTerrain(snapshot: RenderSnapshotView, input: RendererFrameInput | null): void {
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
      const group = new Group();
      group.name = "terrain-chunks";
      graph.scene.add(group);
      this.terrainMesh = group;
      this.terrainCells = terrain;
      this.terrainWidth = snapshot.width;
      this.terrainHeight = snapshot.height;
      this.terrainSeason = this.currentSeason;
      this.terrainHeightMap = buildTerrainHeightMap({
        width: snapshot.width,
        height: snapshot.height,
        terrain,
      });
      for (const chunk of this.resolveTerrainChunks(snapshot).allChunks()) {
        this.rendererDirtyTerrainChunks.add(chunk.id);
      }
      this.terrainDirtyRevision = snapshot.terrainChunks?.revision ?? -1;
    }

    const group = this.terrainMesh;
    if (!group) return;
    const chunks = this.resolveTerrainChunks(snapshot);
    const dirtyChunks = this.consumeSnapshotDirtyTerrainChunks(snapshot);
    if (dirtyChunks.length > 0) {
      this.terrainHeightMap = buildTerrainHeightMap({
        width: snapshot.width,
        height: snapshot.height,
        terrain,
      });
      for (const chunk of dirtyChunks) this.rendererDirtyTerrainChunks.add(chunk.id);
    }

    const cullBounds = input
      ? tileCullBounds({
          camera: input.camera,
          surface: input.surface,
          mapWidth: snapshot.width,
          mapHeight: snapshot.height,
        })
      : null;
    const visibleChunks = visibleChunksForBounds({ bounds: cullBounds, chunks });
    const visibleIds = new Set(visibleChunks.map((chunk) => chunk.id));
    for (const entry of this.terrainChunkMeshes.values()) {
      entry.mesh.visible = visibleIds.has(entry.chunk.id);
    }

    let rebuiltChunks = 0;
    const seasonChanged = this.terrainSeason !== this.currentSeason;
    if (seasonChanged) {
      for (const chunkId of this.terrainChunkMeshes.keys()) {
        this.rendererDirtyTerrainChunks.add(chunkId);
      }
    }
    for (const chunk of visibleChunks) {
      const existing = this.terrainChunkMeshes.get(chunk.id);
      if (!existing || this.rendererDirtyTerrainChunks.has(chunk.id)) {
        this.rebuildTerrainChunk(group, terrain, chunks, chunk);
        this.rendererDirtyTerrainChunks.delete(chunk.id);
        rebuiltChunks += 1;
        continue;
      }
      existing.mesh.visible = true;
      if (seasonChanged) {
        updateTerrainChunkMeshColors(existing.mesh.geometry, {
          width: snapshot.width,
          height: snapshot.height,
          terrain,
          season: this.currentSeason,
          chunk,
        });
        existing.bufferBytes = terrainMeshBufferBytes(existing.mesh.geometry);
      }
    }

    if (seasonChanged) {
      this.terrainSeason = this.currentSeason;
    }
    this.terrainBufferBytes = terrainBufferBytes(this.terrainChunkMeshes);
    this.terrainVisibleChunks = visibleChunks.length;
    this.terrainRebuiltChunksLastFrame = rebuiltChunks;
  }

  private clearTerrainMesh(): void {
    const mesh = this.terrainMesh;
    if (mesh) {
      this.graph?.scene.remove(mesh);
      mesh.clear();
    }
    for (const entry of this.terrainChunkMeshes.values()) {
      entry.mesh.geometry.dispose();
      entry.mesh.material.dispose();
    }
    this.terrainChunkMeshes.clear();
    this.rendererDirtyTerrainChunks.clear();
    this.terrainMesh = null;
    this.terrainHeightMap = null;
    this.fallbackTerrainChunks = null;
    this.terrainCells = null;
    this.terrainWidth = 0;
    this.terrainHeight = 0;
    this.terrainSeason = 0;
    this.terrainDirtyRevision = -1;
    this.terrainBufferBytes = 0;
    this.terrainVisibleChunks = 0;
    this.terrainRebuiltChunksLastFrame = 0;
  }

  private resolveTerrainChunks(snapshot: RenderSnapshotView): ChunkGrid {
    const chunkSize = snapshot.terrainChunks?.chunkSize;
    if (
      !this.fallbackTerrainChunks ||
      this.fallbackTerrainChunks.width !== snapshot.width ||
      this.fallbackTerrainChunks.height !== snapshot.height ||
      (chunkSize !== undefined && this.fallbackTerrainChunks.chunkSize !== chunkSize)
    ) {
      this.fallbackTerrainChunks = createChunkGrid({
        width: snapshot.width,
        height: snapshot.height,
        ...(chunkSize !== undefined ? { chunkSize } : {}),
      });
    }
    return this.fallbackTerrainChunks;
  }

  private consumeSnapshotDirtyTerrainChunks(
    snapshot: RenderSnapshotView,
  ): readonly RenderTerrainChunk[] {
    const terrainChunks = snapshot.terrainChunks;
    if (!terrainChunks || terrainChunks.revision === this.terrainDirtyRevision) return [];
    const previousRevision = this.terrainDirtyRevision;
    this.terrainDirtyRevision = terrainChunks.revision;
    return terrainChunks.dirtyChunks.filter(
      (chunk) =>
        Number.isInteger(chunk.id) &&
        chunk.id >= 0 &&
        chunk.id < terrainChunks.count &&
        chunk.minX >= 0 &&
        chunk.minY >= 0 &&
        chunk.maxX <= snapshot.width &&
        chunk.maxY <= snapshot.height &&
        chunk.maxX >= chunk.minX &&
        chunk.maxY >= chunk.minY &&
        Number.isInteger(chunk.revision) &&
        chunk.revision > previousRevision,
    );
  }

  private rebuildTerrainChunk(
    group: Group,
    terrain: Uint8Array,
    chunks: ChunkGrid,
    chunk: ChunkCoord,
  ): void {
    const old = this.terrainChunkMeshes.get(chunk.id);
    if (old) {
      group.remove(old.mesh);
      old.mesh.geometry.dispose();
      old.mesh.material.dispose();
    }
    if (!this.terrainHeightMap) {
      this.terrainHeightMap = buildTerrainHeightMap({
        width: this.terrainWidth,
        height: this.terrainHeight,
        terrain,
      });
    }
    const built = buildTerrainChunkMeshGeometry({
      width: this.terrainWidth,
      height: this.terrainHeight,
      terrain,
      season: this.currentSeason,
      heightMap: this.terrainHeightMap,
      chunk,
    });
    const mesh = new Mesh(built.geometry, createTerrainMaterial());
    mesh.name = `terrain-chunk-${chunk.chunkX}-${chunk.chunkY}`;
    mesh.frustumCulled = true;
    mesh.receiveShadow = this.shadowQuality === "maps";
    mesh.visible = true;
    group.add(mesh);
    this.terrainChunkMeshes.set(chunk.id, {
      chunk: chunks.chunk(chunk.id),
      mesh,
      bufferBytes: built.bufferBytes,
    });
  }

  private initializeEntityLayers(graph: ThreeSceneGraph): void {
    this.disposeEntityLayers();
    this.shadowLayer = new BlobShadowLayer();
    this.weatherLayer = new WeatherParticleLayer();
    this.resourceMeshes = new ResourceMeshes();
    this.buildingMeshes = new BuildingMeshes();
    this.citizenMesh = new CitizenMesh();
    this.selectionLayer = new SelectionLayer();
    graph.scene.add(this.shadowLayer.object);
    graph.scene.add(this.weatherLayer.object);
    graph.scene.add(this.resourceMeshes.object);
    graph.scene.add(this.buildingMeshes.object);
    graph.scene.add(this.citizenMesh.object);
    graph.scene.add(this.selectionLayer.object);
  }

  private syncEntityLayers(
    snapshot: RenderSnapshotView,
    input: RendererFrameInput | null,
    mood: SeasonMood,
  ): void {
    if (!this.graph) return;
    const cullBounds = input
      ? tileCullBounds({
          camera: input.camera,
          surface: input.surface,
          mapWidth: snapshot.width,
          mapHeight: snapshot.height,
        })
      : null;
    this.resourceMeshes?.update(snapshot, mood, cullBounds);
    this.buildingMeshes?.update(snapshot, mood, cullBounds);
    this.citizenMesh?.update(snapshot, input, mood, cullBounds);
    this.shadowLayer?.update(snapshot, input, this.shadowQuality, cullBounds);
    this.selectionLayer?.update(snapshot, input);
  }

  private disposeEntityLayers(): void {
    if (this.graph) {
      if (this.shadowLayer) this.graph.scene.remove(this.shadowLayer.object);
      if (this.weatherLayer) this.graph.scene.remove(this.weatherLayer.object);
      if (this.resourceMeshes) this.graph.scene.remove(this.resourceMeshes.object);
      if (this.buildingMeshes) this.graph.scene.remove(this.buildingMeshes.object);
      if (this.citizenMesh) this.graph.scene.remove(this.citizenMesh.object);
      if (this.selectionLayer) this.graph.scene.remove(this.selectionLayer.object);
    }
    this.shadowLayer?.dispose();
    this.weatherLayer?.dispose();
    this.resourceMeshes?.dispose();
    this.buildingMeshes?.dispose();
    this.citizenMesh?.dispose();
    this.selectionLayer?.dispose();
    this.shadowLayer = null;
    this.weatherLayer = null;
    this.resourceMeshes = null;
    this.buildingMeshes = null;
    this.citizenMesh = null;
    this.selectionLayer = null;
  }

  private syncLighting(snapshot: RenderSnapshotView, input: RendererFrameInput | null): SeasonMood {
    const graph = this.graph;
    const mood = seasonMoodForSeason(this.currentSeason);
    const shadowQuality = input?.shadowQuality ?? this.shadowQuality;
    this.shadowQuality = shadowQuality;
    const day = sampleDayCycle({ tick: renderLightingTick(snapshot, input) });
    if (graph) {
      applySunLighting(graph.lighting, day, mood);
      const background = blendHexColors(day.skyColor, mood.skyTint, 0.28);
      graph.scene.background = new Color(background);
      graph.renderer.setClearColor(background, 1);
      configureRendererShadowMaps(graph.renderer, shadowQuality);
      configureSunShadowMap(
        graph.lighting.sunLight,
        shadowQuality,
        Math.max(snapshot.width, snapshot.height, 32),
      );
    }
    this.lastLightingDebug = lightingDebugInfo(day, mood, shadowQuality);
    return mood;
  }

  private syncWeather(snapshot: RenderSnapshotView, input: RendererFrameInput | null): void {
    this.weatherLayer?.update(snapshot, input, this.currentSeason);
  }

  private syncShadowQuality(snapshot: RenderSnapshotView): void {
    const graph = this.graph;
    if (!graph) return;
    configureRendererShadowMaps(graph.renderer, this.shadowQuality);
    configureSunShadowMap(
      graph.lighting.sunLight,
      this.shadowQuality,
      Math.max(snapshot.width, snapshot.height, 32),
    );
    if (this.terrainMesh) {
      configureObjectShadowFlags(this.terrainMesh, this.shadowQuality, {
        cast: false,
        receive: true,
      });
    }
    if (this.citizenMesh) {
      configureObjectShadowFlags(this.citizenMesh.object, this.shadowQuality, {
        cast: true,
        receive: true,
      });
    }
    if (this.buildingMeshes) {
      configureObjectShadowFlags(this.buildingMeshes.object, this.shadowQuality, {
        cast: true,
        receive: true,
      });
    }
    if (this.resourceMeshes) {
      configureObjectShadowFlags(this.resourceMeshes.object, this.shadowQuality, {
        cast: true,
        receive: false,
      });
    }
  }
}

function terrainBufferBytes(chunks: ReadonlyMap<number, TerrainChunkMesh>): number {
  let bytes = 0;
  for (const entry of chunks.values()) bytes += entry.bufferBytes;
  return bytes;
}

export interface ThreeLightingDebugInfo {
  readonly season: SeasonIndex;
  readonly seasonName: SeasonMood["name"];
  readonly shadowQuality: ShadowQuality;
  readonly dayProgress: number;
  readonly sunElevationRadians: number;
  readonly sunIntensity: number;
  readonly ambientIntensity: number;
  readonly skyColor: string;
}

function disposeRenderer(renderer: WebGLRenderer | null): void {
  if (!renderer) return;
  renderer.dispose();
  renderer.forceContextLoss();
}

function renderLightingTick(
  snapshot: RenderSnapshotView,
  input: RendererFrameInput | null,
): number {
  const baseTick = input?.runtime?.getTick() ?? snapshot.tick;
  return Math.max(0, baseTick + (input?.tickAlpha ?? 0));
}

function lightingDebugInfo(
  day: DayCycleSample,
  mood: SeasonMood,
  shadowQuality: ShadowQuality,
): ThreeLightingDebugInfo {
  return {
    season: mood.season,
    seasonName: mood.name,
    shadowQuality,
    dayProgress: day.progress,
    sunElevationRadians: day.elevationRadians,
    sunIntensity: day.intensity * mood.sunIntensity,
    ambientIntensity: day.ambientIntensity * mood.ambientIntensity,
    skyColor: blendHexColors(day.skyColor, mood.skyTint, 0.28),
  };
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
