import type { BuildingSnapshot } from "../../runtime/sim";
import { TILE_SIZE } from "../constants";
import type { RendererFrameInput } from "../types";
import type { VisibleTileRange } from "./TileRenderer";

const ROAD_FILL = "rgba(126, 100, 64, 0.85)";
const BUILT_FILL = "#8a5d3b";
const BLUEPRINT_FILL = "rgba(201, 169, 110, 0.18)";
const STATE_FILLS: Record<BuildingSnapshot["state"], string> = {
  blueprint: BLUEPRINT_FILL,
  "under-construction-25": "rgba(177, 132, 75, 0.42)",
  "under-construction-50": "rgba(177, 132, 75, 0.58)",
  "under-construction-75": "rgba(177, 132, 75, 0.74)",
  built: BUILT_FILL,
};

export function drawBuildingLayer(
  ctx: CanvasRenderingContext2D,
  input: RendererFrameInput,
  range: VisibleTileRange,
): void {
  const sim = input.runtime?.sim as unknown as { getBuildings?: () => readonly BuildingSnapshot[] };
  const buildings = sim?.getBuildings?.() ?? [];
  if (buildings.length === 0) return;
  ctx.save();
  for (const building of buildings) {
    if (!buildingVisible(building, range)) continue;
    drawBuilding(ctx, input, building);
  }
  ctx.restore();
}

function drawBuilding(ctx: CanvasRenderingContext2D, input: RendererFrameInput, building: BuildingSnapshot): void {
  const screenX = (building.x * TILE_SIZE - input.camera.x) * input.camera.zoom;
  const screenY = (building.y * TILE_SIZE - input.camera.y) * input.camera.zoom;
  const width = building.w * TILE_SIZE * input.camera.zoom;
  const height = building.h * TILE_SIZE * input.camera.zoom;
  const isRoad = building.defId.includes("road");
  ctx.fillStyle = isRoad ? ROAD_FILL : STATE_FILLS[building.state];
  ctx.strokeStyle = building.state === "built" ? "rgba(48, 33, 22, 0.9)" : "rgba(241, 212, 138, 0.92)";
  ctx.lineWidth = Math.max(1, input.camera.zoom);
  ctx.fillRect(screenX, screenY, Math.max(1, width), Math.max(1, height));
  ctx.strokeRect(screenX + 0.5, screenY + 0.5, Math.max(1, width - 1), Math.max(1, height - 1));
  if (!isRoad && building.state !== "built") drawProgress(ctx, screenX, screenY, width, height, building.progress);
  if (building.state === "built" && building.capacity > 0) drawOccupants(ctx, screenX, screenY, width, height, building);
}

function drawProgress(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  screenY: number,
  width: number,
  height: number,
  progress: number,
): void {
  const barHeight = Math.max(3, Math.min(8, height * 0.08));
  const y = screenY + height - barHeight - 3;
  ctx.fillStyle = "rgba(13, 15, 18, 0.7)";
  ctx.fillRect(screenX + 4, y, Math.max(1, width - 8), barHeight);
  ctx.fillStyle = "#e0b35a";
  ctx.fillRect(screenX + 4, y, Math.max(1, (width - 8) * (progress / 100)), barHeight);
}

function drawOccupants(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  screenY: number,
  width: number,
  height: number,
  building: BuildingSnapshot,
): void {
  if (building.occupants <= 0) return;
  const radius = Math.max(2, Math.min(5, width * 0.04));
  ctx.fillStyle = "#f1d48a";
  for (let index = 0; index < building.occupants; index++) {
    const offsetX = 8 + index * radius * 2.4;
    const x = screenX + Math.min(width - radius - 4, offsetX);
    const y = screenY + height - radius - 6;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function buildingVisible(building: BuildingSnapshot, range: VisibleTileRange): boolean {
  return !(
    building.x > range.endX ||
    building.y > range.endY ||
    building.x + building.w - 1 < range.startX ||
    building.y + building.h - 1 < range.startY
  );
}
