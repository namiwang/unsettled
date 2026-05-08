import { type BufferGeometry, type Mesh, type PerspectiveCamera, Raycaster, Vector2 } from "three";

import { terrainName } from "../colors";
import type { PickedTile } from "../picking";
import type { RenderSurface } from "../types";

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

export function pickTerrainTile(input: TerrainRaycastInput): PickedTile | null {
  if (
    input.surface.width <= 0 ||
    input.surface.height <= 0 ||
    input.screenX < 0 ||
    input.screenY < 0 ||
    input.screenX > input.surface.width ||
    input.screenY > input.surface.height
  ) {
    return null;
  }

  const ndc = new Vector2(
    (input.screenX / input.surface.width) * 2 - 1,
    -(input.screenY / input.surface.height) * 2 + 1,
  );
  const raycaster = new Raycaster();
  raycaster.setFromCamera(ndc, input.camera);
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
