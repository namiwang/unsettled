import {
  type DirectionalLight,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  type Object3D as ThreeObject3D,
  PCFSoftShadowMap,
  PlaneGeometry,
  type WebGLRenderer,
} from "three";

import type { BuildingSnapshot } from "../../../runtime/sim";
import {
  pointInCullBounds,
  rectIntersectsCullBounds,
  type TileCullBounds,
} from "../../culling";
import type { RenderSnapshotView } from "../../snapshot-decoder";
import type { RendererFrameInput } from "../../types";
import {
  CITIZEN_MESH_CAPACITY,
  citizenTilePosition,
  type RenderCitizen,
} from "../entities/CitizenMesh";

export const SHADOW_QUALITIES = ["off", "blob", "maps"] as const;
export type ShadowQuality = (typeof SHADOW_QUALITIES)[number];

export const DEFAULT_SHADOW_QUALITY: ShadowQuality = "blob";
export const SHADOW_QUALITY_STORAGE_KEY = "unsettled.render.three.shadows";
export const BUILDING_BLOB_SHADOW_CAPACITY = 1_024;

export interface BlobShadowDebugInfo {
  readonly quality: ShadowQuality;
  readonly visible: boolean;
  readonly citizenShadows: number;
  readonly buildingShadows: number;
  readonly skippedOverCapacity: number;
  readonly drawCalls: number;
}

interface ShadowStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class BlobShadowLayer {
  readonly object = new Group();

  private readonly dummy = new Object3D();
  private readonly citizenShadows = createBlobShadowMesh(
    "citizen-blob-shadows",
    CITIZEN_MESH_CAPACITY,
    0.23,
  );
  private readonly buildingShadows = createBlobShadowMesh(
    "building-blob-shadows",
    BUILDING_BLOB_SHADOW_CAPACITY,
    0.28,
  );
  private debugInfo: BlobShadowDebugInfo = {
    quality: DEFAULT_SHADOW_QUALITY,
    visible: true,
    citizenShadows: 0,
    buildingShadows: 0,
    skippedOverCapacity: 0,
    drawCalls: 0,
  };

  constructor() {
    this.object.name = "blob-shadows";
    this.object.add(this.buildingShadows);
    this.object.add(this.citizenShadows);
  }

  update(
    snapshot: RenderSnapshotView,
    input: RendererFrameInput | null,
    quality: ShadowQuality = DEFAULT_SHADOW_QUALITY,
    cullBounds: TileCullBounds | null = null,
  ): void {
    if (quality !== "blob") {
      this.setCounts(0, 0);
      this.object.visible = false;
      this.debugInfo = {
        quality,
        visible: false,
        citizenShadows: 0,
        buildingShadows: 0,
        skippedOverCapacity: 0,
        drawCalls: 0,
      };
      return;
    }

    this.object.visible = true;
    const buildingResult = this.writeBuildingShadows(
      snapshot.buildings as readonly BuildingSnapshot[],
      cullBounds,
    );
    const citizenResult = this.writeCitizenShadows(
      snapshot.citizens as readonly RenderCitizen[],
      input,
      cullBounds,
    );
    this.setCounts(buildingResult.count, citizenResult.count);
    this.debugInfo = {
      quality,
      visible: true,
      citizenShadows: citizenResult.count,
      buildingShadows: buildingResult.count,
      skippedOverCapacity: buildingResult.skipped + citizenResult.skipped,
      drawCalls: (buildingResult.count > 0 ? 1 : 0) + (citizenResult.count > 0 ? 1 : 0),
    };
  }

  getDebugInfo(): BlobShadowDebugInfo {
    return { ...this.debugInfo };
  }

  dispose(): void {
    disposeInstancedMesh(this.citizenShadows);
    disposeInstancedMesh(this.buildingShadows);
    this.object.clear();
  }

  private writeBuildingShadows(
    buildings: readonly BuildingSnapshot[],
    cullBounds: TileCullBounds | null,
  ): {
    readonly count: number;
    readonly skipped: number;
  } {
    let count = 0;
    let skipped = 0;
    for (const building of buildings) {
      if (!rectIntersectsCullBounds(cullBounds, building.x, building.y, building.w, building.h)) {
        continue;
      }
      if (count >= this.buildingShadows.instanceMatrix.count) {
        skipped += 1;
        continue;
      }
      this.dummy.position.set(building.x + building.w / 2, 0.035, building.y + building.h / 2);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(Math.max(0.35, building.w * 1.08), 1, Math.max(0.35, building.h * 1.08));
      this.dummy.updateMatrix();
      this.buildingShadows.setMatrixAt(count, this.dummy.matrix);
      count += 1;
    }
    return { count, skipped };
  }

  private writeCitizenShadows(
    citizens: readonly RenderCitizen[],
    input: RendererFrameInput | null,
    cullBounds: TileCullBounds | null,
  ): { readonly count: number; readonly skipped: number } {
    const alpha = input?.runtime?.paused() ? 1 : (input?.tickAlpha ?? 1);
    const workerPositions = input?.runtime?.getInterpolatedPositions?.(alpha) ?? null;
    let count = 0;
    let skipped = 0;
    for (const citizen of citizens) {
      if (citizen.atHome) continue;
      if (count >= this.citizenShadows.instanceMatrix.count) {
        skipped += 1;
        continue;
      }
      const position = citizenTilePosition(citizen, alpha, workerPositions);
      if (!pointInCullBounds(cullBounds, Math.floor(position.x), Math.floor(position.y))) continue;
      const scaleX =
        citizen.lifeStage === "dead" ? 0.52 : citizen.lifeStage === "child" ? 0.34 : 0.42;
      const scaleZ =
        citizen.lifeStage === "dead" ? 0.32 : citizen.lifeStage === "child" ? 0.24 : 0.3;
      this.dummy.position.set(position.x, 0.04, position.y);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(scaleX, 1, scaleZ);
      this.dummy.updateMatrix();
      this.citizenShadows.setMatrixAt(count, this.dummy.matrix);
      count += 1;
    }
    return { count, skipped };
  }

  private setCounts(buildingCount: number, citizenCount: number): void {
    this.buildingShadows.count = buildingCount;
    this.citizenShadows.count = citizenCount;
    this.buildingShadows.instanceMatrix.needsUpdate = true;
    this.citizenShadows.instanceMatrix.needsUpdate = true;
    if (buildingCount > 0) this.buildingShadows.computeBoundingSphere();
    if (citizenCount > 0) this.citizenShadows.computeBoundingSphere();
  }
}

export function normalizeShadowQuality(value: unknown): ShadowQuality {
  return typeof value === "string" && SHADOW_QUALITIES.includes(value as ShadowQuality)
    ? (value as ShadowQuality)
    : DEFAULT_SHADOW_QUALITY;
}

export function readStoredShadowQuality(storage: ShadowStorage | null): ShadowQuality {
  if (!storage) return DEFAULT_SHADOW_QUALITY;
  return normalizeShadowQuality(storage.getItem(SHADOW_QUALITY_STORAGE_KEY));
}

export function writeStoredShadowQuality(
  storage: ShadowStorage | null,
  quality: ShadowQuality,
): void {
  if (!storage) return;
  storage.setItem(SHADOW_QUALITY_STORAGE_KEY, normalizeShadowQuality(quality));
}

export function configureRendererShadowMaps(renderer: WebGLRenderer, quality: ShadowQuality): void {
  const shadowMap = (
    renderer as WebGLRenderer & {
      shadowMap?: { enabled: boolean; type?: unknown; autoUpdate?: boolean };
    }
  ).shadowMap;
  if (!shadowMap) return;
  const mapsEnabled = quality === "maps";
  shadowMap.enabled = mapsEnabled;
  shadowMap.type = PCFSoftShadowMap;
  shadowMap.autoUpdate = mapsEnabled;
}

export function configureSunShadowMap(
  sunLight: DirectionalLight,
  quality: ShadowQuality,
  worldSpan: number,
): void {
  const mapsEnabled = quality === "maps";
  sunLight.castShadow = mapsEnabled;
  if (!mapsEnabled) return;

  sunLight.shadow.mapSize.set(512, 512);
  const radius = Math.max(16, worldSpan / 2 + 8);
  const camera = sunLight.shadow.camera;
  camera.left = -radius;
  camera.right = radius;
  camera.top = radius;
  camera.bottom = -radius;
  camera.near = 1;
  camera.far = 220;
  camera.updateProjectionMatrix();
}

export function configureObjectShadowFlags(
  object: ThreeObject3D,
  quality: ShadowQuality,
  options: { readonly cast?: boolean; readonly receive?: boolean } = {},
): void {
  const mapsEnabled = quality === "maps";
  object.traverse((child) => {
    child.castShadow = mapsEnabled && (options.cast ?? true);
    child.receiveShadow = mapsEnabled && (options.receive ?? false);
  });
}

function createBlobShadowMesh(
  name: string,
  capacity: number,
  opacity: number,
): InstancedMesh<PlaneGeometry, MeshBasicMaterial> {
  const geometry = new PlaneGeometry(1, 1, 1, 1);
  geometry.name = `${name}-geometry`;
  geometry.rotateX(-Math.PI / 2);
  const material = new MeshBasicMaterial({
    color: "#172016",
    depthWrite: false,
    opacity,
    transparent: true,
  });
  material.name = `${name}-material`;
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = true;
  mesh.renderOrder = -1;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  return mesh;
}

function disposeInstancedMesh(mesh: InstancedMesh<PlaneGeometry, MeshBasicMaterial>): void {
  mesh.geometry.dispose();
  mesh.material.dispose();
}
