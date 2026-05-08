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
}

export interface HoverTile extends PickedTile {
  screenX: number;
  screenY: number;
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
