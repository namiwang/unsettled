import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
} from "three";

import type { InterpolatedPositionBuffer } from "../../../runtime/sim";
import { compareEntityChunkDrawOrder, pointInCullBounds, type TileCullBounds } from "../../culling";
import type { RenderSnapshotView } from "../../snapshot-decoder";
import type { RendererFrameInput } from "../../types";
import { DEFAULT_SEASON_MOOD, type SeasonMood, tintHexColorForMood } from "../lighting/season-mood";
import { setThreePickEntries, type ThreeEntityPickEntry } from "./pickable";

export const CITIZEN_MESH_CAPACITY = 2_500;

const CITIZEN_CHILD = "#7ba7d7";
const CITIZEN_ADULT = "#6f6f6f";
const CITIZEN_ELDER = "#8b9091";
const CITIZEN_DEAD = "#45484a";

const PROFESSION_PALETTE = [
  "#6f6f6f",
  "#c98f55",
  "#7aa65d",
  "#5993b8",
  "#b86f8f",
  "#c1a24d",
  "#7f6fb8",
  "#5fae9d",
  "#b85f5f",
  "#8f7b55",
] as const;

const DEFAULT_PROFESSION = "profession.laborer";

export interface CitizenMeshDebugInfo {
  readonly capacity: number;
  readonly visibleCount: number;
  readonly skippedCulled: number;
  readonly skippedAtHome: number;
  readonly skippedOverCapacity: number;
  readonly drawCalls: number;
}

export interface RenderCitizen {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly prevTileX: number;
  readonly prevTileY: number;
  readonly lifeStage?: "child" | "adult" | "elder" | "dead";
  readonly professionId?: string | null;
  readonly atHome?: boolean;
}

export interface CitizenTilePosition {
  readonly x: number;
  readonly y: number;
}

export class CitizenMesh {
  readonly mesh: InstancedMesh<BoxGeometry, MeshLambertMaterial>;
  readonly object: InstancedMesh<BoxGeometry, MeshLambertMaterial>;

  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private readonly pickEntries: ThreeEntityPickEntry[] = [];
  private debugInfo: CitizenMeshDebugInfo = {
    capacity: CITIZEN_MESH_CAPACITY,
    visibleCount: 0,
    skippedCulled: 0,
    skippedAtHome: 0,
    skippedOverCapacity: 0,
    drawCalls: 0,
  };

  constructor(capacity = CITIZEN_MESH_CAPACITY) {
    const geometry = new BoxGeometry(1, 1, 1);
    geometry.name = "citizen-low-poly-box";
    const material = new MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    material.name = "citizen-instanced";
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.name = "citizens";
    mesh.count = 0;
    mesh.frustumCulled = true;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh = mesh;
    this.object = mesh;
    this.debugInfo = { ...this.debugInfo, capacity };
    setThreePickEntries(mesh, this.pickEntries);
  }

  update(
    snapshot: RenderSnapshotView,
    input: RendererFrameInput | null,
    mood: SeasonMood = DEFAULT_SEASON_MOOD,
    cullBounds: TileCullBounds | null = null,
  ): void {
    const citizens = snapshot.citizens as readonly RenderCitizen[];
    const alpha = input?.runtime?.paused() ? 1 : (input?.tickAlpha ?? 1);
    const workerPositions = input?.runtime?.getInterpolatedPositions?.(alpha) ?? null;
    let count = 0;
    let skippedCulled = 0;
    let skippedAtHome = 0;
    let skippedOverCapacity = 0;
    this.pickEntries.length = 0;

    const drawCandidates: RenderCitizen[] = [];
    for (const citizen of citizens) {
      if (citizen.atHome) {
        skippedAtHome += 1;
        continue;
      }

      const position = citizenTilePosition(citizen, alpha, workerPositions);
      if (!pointInCullBounds(cullBounds, Math.floor(position.x), Math.floor(position.y))) {
        skippedCulled += 1;
        continue;
      }
      drawCandidates.push(citizen);
    }
    const terrainChunks = snapshot.terrainChunks;
    drawCandidates.sort((left, right) =>
      terrainChunks
        ? compareEntityChunkDrawOrder(left, right, terrainChunks)
        : left.tileY + left.tileX - (right.tileY + right.tileX) || left.id - right.id,
    );

    for (const citizen of drawCandidates) {
      if (count >= this.mesh.instanceMatrix.count) {
        skippedOverCapacity += 1;
        continue;
      }
      const position = citizenTilePosition(citizen, alpha, workerPositions);
      const height = citizenHeight(citizen);
      const width = citizenWidth(citizen);
      this.dummy.position.set(position.x, height / 2 + 0.04, position.y);
      this.dummy.scale.set(width, height, width);
      this.dummy.rotation.set(0, citizenFacingRadians(citizen), 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(count, this.dummy.matrix);
      this.color.set(tintHexColorForMood(citizenColorHex(citizen), mood, "citizen"));
      this.mesh.setColorAt(count, this.color);
      this.pickEntries[count] = {
        kind: "citizen",
        id: citizen.id,
        tileX: Math.floor(position.x),
        tileY: Math.floor(position.y),
      };
      count += 1;
    }

    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.computeBoundingSphere();
    setThreePickEntries(this.mesh, this.pickEntries);
    this.debugInfo = {
      capacity: this.mesh.instanceMatrix.count,
      visibleCount: count,
      skippedCulled,
      skippedAtHome,
      skippedOverCapacity,
      drawCalls: count > 0 ? 1 : 0,
    };
  }

  getDebugInfo(): CitizenMeshDebugInfo {
    return { ...this.debugInfo };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export function citizenTilePosition(
  citizen: RenderCitizen,
  alpha: number,
  workerPositions: InterpolatedPositionBuffer | null,
): CitizenTilePosition {
  const workerIndex = workerPositions?.indexByCitizenId.get(citizen.id);
  if (workerPositions && workerIndex !== undefined && workerIndex < workerPositions.count) {
    return {
      x: (workerPositions.positions[workerIndex * 2] ?? citizen.tileX) + 0.5,
      y: (workerPositions.positions[workerIndex * 2 + 1] ?? citizen.tileY) + 0.5,
    };
  }
  const clamped = Math.min(1, Math.max(0, alpha));
  return {
    x: citizen.prevTileX * (1 - clamped) + citizen.tileX * clamped + 0.5,
    y: citizen.prevTileY * (1 - clamped) + citizen.tileY * clamped + 0.5,
  };
}

export function citizenColorHex(
  citizen: Pick<RenderCitizen, "lifeStage" | "professionId">,
): string {
  if (citizen.lifeStage === "child") return CITIZEN_CHILD;
  if (citizen.lifeStage === "elder") return CITIZEN_ELDER;
  if (citizen.lifeStage === "dead") return CITIZEN_DEAD;
  const professionId = citizen.professionId ?? DEFAULT_PROFESSION;
  if (professionId === DEFAULT_PROFESSION) return CITIZEN_ADULT;
  return (
    PROFESSION_PALETTE[professionHash(professionId) % PROFESSION_PALETTE.length] ?? CITIZEN_ADULT
  );
}

function citizenHeight(citizen: RenderCitizen): number {
  if (citizen.lifeStage === "child") return 0.52;
  if (citizen.lifeStage === "elder") return 0.68;
  if (citizen.lifeStage === "dead") return 0.12;
  return 0.76;
}

function citizenWidth(citizen: RenderCitizen): number {
  if (citizen.lifeStage === "child") return 0.24;
  if (citizen.lifeStage === "dead") return 0.42;
  return 0.32;
}

function citizenFacingRadians(citizen: RenderCitizen): number {
  const dx = citizen.tileX - citizen.prevTileX;
  const dy = citizen.tileY - citizen.prevTileY;
  if (dx === 0 && dy === 0) return 0;
  return Math.atan2(dx, dy);
}

function professionHash(professionId: string): number {
  let hash = 0;
  for (let index = 0; index < professionId.length; index += 1) {
    hash = (Math.imul(hash, 31) + professionId.charCodeAt(index)) >>> 0;
  }
  return hash;
}
