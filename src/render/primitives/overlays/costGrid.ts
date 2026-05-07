import { COST_IMPASSABLE } from "../../../runtime/world";
import { DEBUG_OVERLAYS, isOverlayEnabled } from "../../../ui/debug/overlays";
import { TILE_SIZE } from "../../constants";
import type { RendererFrameInput } from "../../types";
import type { VisibleTileRange } from "../TileRenderer";

export function drawCostGridOverlay(
  ctx: CanvasRenderingContext2D,
  input: RendererFrameInput,
  range: VisibleTileRange,
): void {
  if (!isOverlayEnabled(input.overlays, DEBUG_OVERLAYS.costGrid)) return;
  const costGrid = input.runtime?.sim.getWorld().costGrid;
  if (!costGrid) return;
  ctx.save();
  for (let tileY = range.startY; tileY <= range.endY; tileY++) {
    for (let tileX = range.startX; tileX <= range.endX; tileX++) {
      const cost = costGrid.get(tileX, tileY);
      ctx.fillStyle = costColor(cost);
      ctx.fillRect(
        Math.floor((tileX * TILE_SIZE - input.camera.x) * input.camera.zoom),
        Math.floor((tileY * TILE_SIZE - input.camera.y) * input.camera.zoom),
        Math.ceil(TILE_SIZE * input.camera.zoom),
        Math.ceil(TILE_SIZE * input.camera.zoom),
      );
    }
  }
  ctx.restore();
}

export function costColor(cost: number): string {
  if (cost === COST_IMPASSABLE) return "rgba(70, 12, 16, 0.48)";
  if (cost <= 70) return "rgba(70, 177, 91, 0.28)";
  if (cost <= 120) return "rgba(204, 198, 74, 0.24)";
  if (cost <= 180) return "rgba(221, 132, 56, 0.3)";
  return "rgba(204, 44, 44, 0.36)";
}
