import type { Terrain } from "../runtime/world";
import type { Camera } from "./camera";
import { terrainName } from "./colors";
import { TILE_SIZE } from "./constants";

export interface TileMapSize {
  width: number;
  height: number;
}

export interface TilePoint {
  x: number;
  y: number;
}

export interface PickedTile extends TilePoint {
  tileId: number;
  terrainId: number;
  terrainName: string;
  entity?: PickedEntity;
}

export interface HoverTile extends PickedTile {
  screenX: number;
  screenY: number;
}

export type PickedEntityKind =
  | "citizen"
  | "building"
  | "resource-node"
  | "loose-item"
  | "stockpile";

export interface PickedEntity {
  readonly kind: PickedEntityKind;
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
}

export function screenToTile(
  screenX: number,
  screenY: number,
  camera: Camera,
  dpr: number,
  map: TileMapSize,
  tileSize = TILE_SIZE,
): TilePoint | null {
  const zoomDpr = camera.zoom * dpr;
  const worldX = (screenX * dpr + camera.x * zoomDpr) / zoomDpr;
  const worldY = (screenY * dpr + camera.y * zoomDpr) / zoomDpr;
  const x = Math.floor(worldX / tileSize);
  const y = Math.floor(worldY / tileSize);
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  return { x, y };
}

export function tileToScreen(
  x: number,
  y: number,
  camera: Camera,
  tileSize = TILE_SIZE,
): TilePoint {
  return {
    x: (x * tileSize - camera.x) * camera.zoom,
    y: (y * tileSize - camera.y) * camera.zoom,
  };
}

export function pickTile(
  screenX: number,
  screenY: number,
  camera: Camera,
  dpr: number,
  terrain: Terrain,
): PickedTile | null {
  const tile = screenToTile(screenX, screenY, camera, dpr, terrain);
  if (tile === null) return null;
  const tileId = tile.y * terrain.width + tile.x;
  const terrainId = terrain.cells[tileId] as number;
  return {
    ...tile,
    tileId,
    terrainId,
    terrainName: terrainName(terrainId),
  };
}

interface EntityPickRuntime {
  readonly sim?: EntityPickProjection;
  paused?(): boolean;
  getInterpolatedPositions?(alpha: number): InterpolatedPositionBufferLike | null;
}

interface EntityPickProjection {
  getCitizens?(): readonly EntityPickCitizen[];
  getBuildingAtTile?(tileX: number, tileY: number): EntityPickBuilding | null;
  getResourceNodeAtTile?(tileX: number, tileY: number): EntityPickResourceNode | null;
  getLooseItemsAtTile?(tileX: number, tileY: number): readonly EntityPickLooseItem[];
  getStockpileAtTile?(tileX: number, tileY: number): EntityPickStockpile | null;
}

interface EntityPickFrame {
  readonly runtime: EntityPickRuntime | null;
  readonly camera: Camera;
  readonly tickAlpha: number;
}

interface InterpolatedPositionBufferLike {
  readonly count: number;
  readonly positions: Float32Array;
  readonly indexByCitizenId: ReadonlyMap<number, number>;
}

interface EntityPickCitizen {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly prevTileX: number;
  readonly prevTileY: number;
  readonly lifeStage?: "child" | "adult" | "elder" | "dead";
  readonly atHome?: boolean;
}

interface EntityPickBuilding {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

interface EntityPickResourceNode {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
}

interface EntityPickLooseItem {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
}

interface EntityPickStockpile {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

export function attachPickedEntity(
  picked: PickedTile,
  screenX: number,
  screenY: number,
  frame: EntityPickFrame,
): PickedTile {
  const entity = pickEntityAtScreen(picked, screenX, screenY, frame);
  return entity ? { ...picked, entity } : picked;
}

function pickEntityAtScreen(
  picked: PickedTile,
  screenX: number,
  screenY: number,
  frame: EntityPickFrame,
): PickedEntity | null {
  const runtime = frame.runtime;
  const sim = runtime?.sim;
  if (!runtime || !sim) return null;

  const worldX = frame.camera.x + screenX / frame.camera.zoom;
  const worldY = frame.camera.y + screenY / frame.camera.zoom;
  const alpha = runtime.paused?.() ? 1 : frame.tickAlpha;
  const workerPositions = runtime.getInterpolatedPositions?.(alpha) ?? null;
  const citizen = pickCitizen(worldX, worldY, sim.getCitizens?.() ?? [], alpha, workerPositions);
  if (citizen) return citizen;

  const building = sim.getBuildingAtTile?.(picked.x, picked.y);
  if (building) {
    return { kind: "building", id: building.id, tileX: picked.x, tileY: picked.y };
  }

  const resourceNode = sim.getResourceNodeAtTile?.(picked.x, picked.y);
  if (resourceNode) {
    return {
      kind: "resource-node",
      id: resourceNode.id,
      tileX: resourceNode.tileX,
      tileY: resourceNode.tileY,
    };
  }

  const looseItem = [...(sim.getLooseItemsAtTile?.(picked.x, picked.y) ?? [])].sort(
    (leftItem, rightItem) => leftItem.id - rightItem.id,
  )[0];
  if (looseItem) {
    return {
      kind: "loose-item",
      id: looseItem.id,
      tileX: looseItem.tileX,
      tileY: looseItem.tileY,
    };
  }

  const stockpile = sim.getStockpileAtTile?.(picked.x, picked.y);
  if (stockpile) {
    return { kind: "stockpile", id: stockpile.id, tileX: picked.x, tileY: picked.y };
  }

  return null;
}

function pickCitizen(
  worldX: number,
  worldY: number,
  citizens: readonly EntityPickCitizen[],
  alpha: number,
  workerPositions: InterpolatedPositionBufferLike | null,
): PickedEntity | null {
  let bestCitizen: PickedEntity | null = null;
  let bestDistanceSquared = Number.POSITIVE_INFINITY;
  for (const citizen of citizens) {
    if (citizen.atHome) continue;
    const center = citizenCenter(citizen, alpha, workerPositions);
    const radius = TILE_SIZE * (citizen.lifeStage === "child" ? 0.25 : 0.35);
    const dx = worldX - center.x;
    const dy = worldY - center.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared > radius * radius) continue;
    if (
      distanceSquared < bestDistanceSquared ||
      (distanceSquared === bestDistanceSquared && citizen.id < (bestCitizen?.id ?? 0))
    ) {
      bestDistanceSquared = distanceSquared;
      bestCitizen = {
        kind: "citizen",
        id: citizen.id,
        tileX: citizen.tileX,
        tileY: citizen.tileY,
      };
    }
  }
  return bestCitizen;
}

function citizenCenter(
  citizen: EntityPickCitizen,
  alpha: number,
  workerPositions: InterpolatedPositionBufferLike | null,
): TilePoint {
  const workerIndex = workerPositions?.indexByCitizenId.get(citizen.id);
  if (workerPositions && workerIndex !== undefined && workerIndex < workerPositions.count) {
    return {
      x: (workerPositions.positions[workerIndex * 2] ?? citizen.tileX) * TILE_SIZE + TILE_SIZE / 2,
      y:
        (workerPositions.positions[workerIndex * 2 + 1] ?? citizen.tileY) * TILE_SIZE +
        TILE_SIZE / 2,
    };
  }
  const clamped = Math.min(1, Math.max(0, alpha));
  return {
    x: (citizen.prevTileX * (1 - clamped) + citizen.tileX * clamped) * TILE_SIZE + TILE_SIZE / 2,
    y: (citizen.prevTileY * (1 - clamped) + citizen.tileY * clamped) * TILE_SIZE + TILE_SIZE / 2,
  };
}
