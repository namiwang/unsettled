import { BoxGeometry, Mesh, MeshBasicMaterial } from "three";

import type { LooseItemSnapshot } from "../../runtime/items";
import type { BuildingSnapshot } from "../../runtime/sim";
import type { ResourceNodeSnapshot } from "../../runtime/world";
import type { StockpileZoneSnapshot } from "../../runtime/zones";
import type { PickedEntity } from "../picking";
import type { RenderSnapshotView } from "../snapshot-decoder";
import type { RendererFrameInput } from "../types";
import { citizenTilePosition, type RenderCitizen } from "./entities/CitizenMesh";

export interface SelectionTarget {
  readonly kind: PickedEntity["kind"];
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly h: number;
}

export interface SelectionLayerDebugInfo {
  readonly visible: boolean;
  readonly target: SelectionTarget | null;
}

export class SelectionLayer {
  readonly object: Mesh<BoxGeometry, MeshBasicMaterial>;

  private debugInfo: SelectionLayerDebugInfo = { visible: false, target: null };

  constructor() {
    const geometry = new BoxGeometry(1, 1, 1);
    geometry.name = "selection-marker-geometry";
    const material = new MeshBasicMaterial({
      color: "#f1d48a",
      wireframe: true,
      depthTest: false,
    });
    material.name = "selection-marker-material";
    this.object = new Mesh(geometry, material);
    this.object.name = "selection-highlight";
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  update(snapshot: RenderSnapshotView, input: RendererFrameInput | null): void {
    const target = resolveSelectionTarget(snapshot, input);
    if (!target) {
      this.object.visible = false;
      this.debugInfo = { visible: false, target: null };
      return;
    }

    const padding = target.kind === "building" || target.kind === "stockpile" ? 0.12 : 0.18;
    this.object.visible = true;
    this.object.position.set(target.x + target.w / 2, 0.12, target.z + target.h / 2);
    this.object.scale.set(target.w + padding, 0.18, target.h + padding);
    this.object.updateMatrix();
    this.debugInfo = { visible: true, target };
  }

  getDebugInfo(): SelectionLayerDebugInfo {
    return {
      visible: this.debugInfo.visible,
      target: this.debugInfo.target ? { ...this.debugInfo.target } : null,
    };
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

export function resolveSelectionTarget(
  snapshot: RenderSnapshotView,
  input: RendererFrameInput | null,
): SelectionTarget | null {
  const selectedBuildingId = input?.selectedBuildingId ?? snapshot.selectedBuildingId;
  if (selectedBuildingId !== null && selectedBuildingId !== undefined) {
    const building = (snapshot.buildings as readonly BuildingSnapshot[]).find(
      (candidate) => candidate.id === selectedBuildingId,
    );
    if (building) return targetForBuilding(building);
  }

  const selectedCitizenId = (input?.selectedCitizenIds ?? snapshot.selectedCitizenIds)[0];
  if (selectedCitizenId !== undefined) {
    const citizen = (snapshot.citizens as readonly RenderCitizen[]).find(
      (candidate) => candidate.id === selectedCitizenId,
    );
    if (citizen && !citizen.atHome) {
      const alpha = input?.runtime?.paused() ? 1 : (input?.tickAlpha ?? 1);
      const workerPositions = input?.runtime?.getInterpolatedPositions?.(alpha) ?? null;
      const position = citizenTilePosition(citizen, alpha, workerPositions);
      return {
        kind: "citizen",
        id: citizen.id,
        x: position.x - 0.35,
        z: position.y - 0.35,
        w: 0.7,
        h: 0.7,
      };
    }
  }

  const pickedEntity = input?.picked?.entity;
  if (!pickedEntity || pickedEntity.kind === "citizen" || pickedEntity.kind === "building") {
    return null;
  }
  return targetForPickedResource(snapshot, pickedEntity);
}

function targetForBuilding(building: BuildingSnapshot): SelectionTarget {
  return {
    kind: "building",
    id: building.id,
    x: building.x,
    z: building.y,
    w: building.w,
    h: building.h,
  };
}

function targetForPickedResource(
  snapshot: RenderSnapshotView,
  entity: PickedEntity,
): SelectionTarget | null {
  if (entity.kind === "resource-node") {
    const node = (snapshot.resourceNodes as readonly ResourceNodeSnapshot[]).find(
      (candidate) => candidate.id === entity.id,
    );
    if (!node) return null;
    return {
      kind: entity.kind,
      id: entity.id,
      x: node.tileX + 0.15,
      z: node.tileY + 0.15,
      w: 0.7,
      h: 0.7,
    };
  }
  if (entity.kind === "loose-item") {
    const item = (snapshot.looseItems as readonly LooseItemSnapshot[]).find(
      (candidate) => candidate.id === entity.id,
    );
    if (!item) return null;
    return {
      kind: entity.kind,
      id: entity.id,
      x: item.tileX + 0.2,
      z: item.tileY + 0.2,
      w: 0.6,
      h: 0.6,
    };
  }
  if (entity.kind === "stockpile") {
    const stockpile = (snapshot.stockpiles as readonly StockpileZoneSnapshot[]).find(
      (candidate) => candidate.id === entity.id,
    );
    if (!stockpile) return null;
    return {
      kind: entity.kind,
      id: entity.id,
      x: stockpile.x,
      z: stockpile.y,
      w: stockpile.w,
      h: stockpile.h,
    };
  }
  return null;
}
