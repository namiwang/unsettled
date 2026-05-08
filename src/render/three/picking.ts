import {
  type BufferGeometry,
  type Mesh,
  type Object3D,
  type PerspectiveCamera,
  Raycaster,
  Vector2,
} from "three";

import { terrainName } from "../colors";
import type { PickedEntity, PickedTile } from "../picking";
import type { RenderSurface } from "../types";
import { threePickEntryForIntersection } from "./entities/pickable";

export interface TerrainRaycastInput {
  readonly screenX: number;
  readonly screenY: number;
  readonly surface: Pick<RenderSurface, "width" | "height">;
  readonly camera: PerspectiveCamera;
  readonly terrainMesh: Mesh<BufferGeometry>;
  readonly width: number;
  readonly height: number;
  readonly terrain: Uint8Array;
}

export interface TerrainTileHit {
  readonly x: number;
  readonly y: number;
  readonly tileId: number;
}

export interface EntityRaycastInput extends TerrainRaycastInput {
  readonly entityObjects: Object3D[];
}

export function pickTerrainTile(input: TerrainRaycastInput): PickedTile | null {
  if (!validScreenPoint(input)) return null;
  const raycaster = raycasterForScreen(input);
  return pickTerrainTileWithRaycaster(input, raycaster);
}

export function pickEntityOrTerrain(input: EntityRaycastInput): PickedTile | null {
  if (!validScreenPoint(input)) return null;
  const raycaster = raycasterForScreen(input);
  const clickedTile = pickTerrainTileWithRaycaster(input, raycaster);
  const entityHits = raycaster.intersectObjects(input.entityObjects, false);
  for (const hit of entityHits) {
    const entry = threePickEntryForIntersection(hit);
    if (!entry) continue;
    return clickedTile ? { ...clickedTile, entity: entityForClickedTile(entry, clickedTile) } : null;
  }
  return clickedTile;
}

function validScreenPoint(input: TerrainRaycastInput): boolean {
  if (
    input.surface.width <= 0 ||
    input.surface.height <= 0 ||
    input.screenX < 0 ||
    input.screenY < 0 ||
    input.screenX > input.surface.width ||
    input.screenY > input.surface.height
  )
    return false;
  return true;
}

function raycasterForScreen(input: TerrainRaycastInput): Raycaster {
  const ndc = new Vector2(
    (input.screenX / input.surface.width) * 2 - 1,
    -(input.screenY / input.surface.height) * 2 + 1,
  );
  const raycaster = new Raycaster();
  raycaster.setFromCamera(ndc, input.camera);
  return raycaster;
}

function pickTerrainTileWithRaycaster(
  input: TerrainRaycastInput,
  raycaster: Raycaster,
): PickedTile | null {
  const hit = raycaster.intersectObject(input.terrainMesh, false)[0];
  if (!hit) return null;

  const tile = terrainPointToTile(hit.point.x, hit.point.z, input.width, input.height);
  if (!tile) return null;
  const terrainId = input.terrain[tile.tileId] ?? 0;
  return {
    x: tile.x,
    y: tile.y,
    tileId: tile.tileId,
    terrainId,
    terrainName: terrainName(terrainId),
  };
}

function entityForClickedTile(entry: PickedEntity, clickedTile: PickedTile): PickedEntity {
  if (entry.kind === "building" || entry.kind === "stockpile") {
    return { ...entry, tileX: clickedTile.x, tileY: clickedTile.y };
  }
  return entry;
}

export function terrainPointToTile(
  worldX: number,
  worldZ: number,
  width: number,
  height: number,
): TerrainTileHit | null {
  const x = Math.floor(worldX);
  const y = Math.floor(worldZ);
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  return { x, y, tileId: y * width + x };
}
