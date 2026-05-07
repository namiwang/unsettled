import { TILE_SIZE } from "../constants";
import type { RendererFrameInput } from "../types";

const VALID_FILL = "rgba(109, 191, 120, 0.22)";
const VALID_STROKE = "rgba(109, 191, 120, 0.95)";
const INVALID_FILL = "rgba(214, 90, 90, 0.22)";
const INVALID_STROKE = "rgba(214, 90, 90, 0.95)";

export function drawPlacementGhostLayer(ctx: CanvasRenderingContext2D, input: RendererFrameInput): void {
  const ghost = input.placementGhost;
  if (!ghost) return;
  ctx.save();
  ctx.fillStyle = ghost.valid ? VALID_FILL : INVALID_FILL;
  ctx.strokeStyle = ghost.valid ? VALID_STROKE : INVALID_STROKE;
  ctx.lineWidth = Math.max(1, 2 * input.camera.zoom);
  const dashed = ctx as CanvasRenderingContext2D & { setLineDash?: (segments: number[]) => void };
  dashed.setLineDash?.([Math.max(4, 6 * input.camera.zoom), Math.max(3, 4 * input.camera.zoom)]);
  for (const tile of ghost.footprintTiles) {
    const screenX = (tile.x * TILE_SIZE - input.camera.x) * input.camera.zoom;
    const screenY = (tile.y * TILE_SIZE - input.camera.y) * input.camera.zoom;
    const size = TILE_SIZE * input.camera.zoom;
    ctx.fillRect(screenX, screenY, size, size);
    ctx.strokeRect(screenX + 0.5, screenY + 0.5, Math.max(1, size - 1), Math.max(1, size - 1));
  }
  dashed.setLineDash?.([]);
  if (!ghost.valid && ghost.reason && ghost.footprintTiles[0]) {
    drawReason(ctx, input, ghost.footprintTiles[0].x, ghost.footprintTiles[0].y, ghost.reason);
  }
  ctx.restore();
}

function drawReason(
  ctx: CanvasRenderingContext2D,
  input: RendererFrameInput,
  tileX: number,
  tileY: number,
  reason: string,
): void {
  const screenX = (tileX * TILE_SIZE - input.camera.x) * input.camera.zoom;
  const screenY = (tileY * TILE_SIZE - input.camera.y) * input.camera.zoom;
  ctx.font = '11px ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace';
  const width = Math.ceil(ctx.measureText(reason).width) + 10;
  ctx.fillStyle = "rgba(13, 15, 18, 0.86)";
  ctx.fillRect(screenX + 8, screenY + 8, width, 20);
  ctx.fillStyle = "#f0c2c2";
  ctx.fillText(reason, screenX + 13, screenY + 13);
}
