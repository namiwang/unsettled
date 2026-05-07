import { DEBUG_OVERLAYS, isOverlayEnabled } from "../../../ui/debug/overlays";
import { TILE_SIZE } from "../../constants";
import type { RendererFrameInput } from "../../types";

export function drawStuckOverlay(ctx: CanvasRenderingContext2D, input: RendererFrameInput): void {
  if (!isOverlayEnabled(input.overlays, DEBUG_OVERLAYS.stuckIndicators)) return;
  const citizens = input.runtime?.sim.getCitizens() ?? [];
  ctx.save();
  ctx.font = '12px ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const citizen of citizens) {
    if (citizen.ticksAtLastTile < 4 && citizen.stuckCount === 0) continue;
    const screenX =
      (citizen.tileX * TILE_SIZE + TILE_SIZE / 2 - input.camera.x) * input.camera.zoom;
    const screenY = (citizen.tileY * TILE_SIZE - input.camera.y) * input.camera.zoom - 6;
    ctx.fillStyle =
      citizen.stuckCount >= 3 ? "#d65a5a" : citizen.ticksAtLastTile >= 8 ? "#e48a4a" : "#e0b35a";
    ctx.fillText(citizen.stuckCount >= 3 ? "x" : "!", screenX, screenY);
  }
  ctx.restore();
}
