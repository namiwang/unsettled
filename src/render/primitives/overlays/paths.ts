import { remainingPathPoints } from "../../../runtime/pathfinding";
import { DEBUG_OVERLAYS, isOverlayEnabled } from "../../../ui/debug/overlays";
import { TILE_SIZE } from "../../constants";
import type { RendererFrameInput } from "../../types";

export function drawPathOverlay(ctx: CanvasRenderingContext2D, input: RendererFrameInput): void {
  if (!isOverlayEnabled(input.overlays, DEBUG_OVERLAYS.pathLines)) return;
  if (!input.pathOverlayHeld) return;
  const citizens = input.runtime?.sim.getCitizens() ?? [];
  ctx.save();
  ctx.lineWidth = Math.max(1, input.camera.zoom * 1.25);
  for (const citizen of citizens) {
    if (citizen.state !== 1 || citizen.path.length === 0) continue;
    const points = remainingPathPoints(
      { x: citizen.tileX, y: citizen.tileY },
      citizen.path,
      citizen.pathStep,
    );
    if (points.length <= 1) continue;
    ctx.beginPath();
    ctx.strokeStyle = colorForCitizen(citizen.id);
    points.forEach((point, pointIndex) => {
      const screenX = (point.x * TILE_SIZE + TILE_SIZE / 2 - input.camera.x) * input.camera.zoom;
      const screenY = (point.y * TILE_SIZE + TILE_SIZE / 2 - input.camera.y) * input.camera.zoom;
      if (pointIndex === 0) ctx.moveTo(screenX, screenY);
      else ctx.lineTo(screenX, screenY);
    });
    ctx.stroke();
  }
  ctx.restore();
}

function colorForCitizen(citizenId: number): string {
  const hue = (citizenId * 73) % 360;
  return "hsl(" + hue + " 70% 64% / 0.9)";
}
