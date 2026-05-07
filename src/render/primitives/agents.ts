import { TILE_SIZE } from "../constants";
import type { RendererFrameInput } from "../types";

export const CITIZEN_COLOR = "#6f6f6f";
export const CITIZEN_SELECTED = "#f1d48a";

export function drawAgents(ctx: CanvasRenderingContext2D, input: RendererFrameInput): void {
  const citizens = readCitizens(input);
  if (citizens.length === 0) return;
  const selected = new Set(input.selectedCitizenIds);
  const alpha = input.runtime?.paused() ? 1 : input.tickAlpha;

  ctx.save();
  for (const citizen of citizens) {
    const center = citizenCenter(
      citizen.prevTileX,
      citizen.prevTileY,
      citizen.tileX,
      citizen.tileY,
      alpha,
    );
    const screenX = (center.x - input.camera.x) * input.camera.zoom;
    const screenY = (center.y - input.camera.y) * input.camera.zoom;
    const radius = TILE_SIZE * 0.35 * input.camera.zoom;

    ctx.beginPath();
    ctx.fillStyle = CITIZEN_COLOR;
    ctx.arc(screenX, screenY, Math.max(2, radius), 0, Math.PI * 2);
    ctx.fill();

    if (selected.has(citizen.id)) {
      ctx.beginPath();
      ctx.strokeStyle = CITIZEN_SELECTED;
      ctx.lineWidth = Math.max(1, 2 * input.camera.zoom);
      ctx.arc(screenX, screenY, Math.max(3, radius + 4 * input.camera.zoom), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function citizenCenter(
  prevTileX: number,
  prevTileY: number,
  tileX: number,
  tileY: number,
  alpha: number,
): { x: number; y: number } {
  const clamped = Math.min(1, Math.max(0, alpha));
  const worldX = (prevTileX * (1 - clamped) + tileX * clamped) * TILE_SIZE + TILE_SIZE / 2;
  const worldY = (prevTileY * (1 - clamped) + tileY * clamped) * TILE_SIZE + TILE_SIZE / 2;
  return { x: worldX, y: worldY };
}

interface RenderCitizen {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly prevTileX: number;
  readonly prevTileY: number;
}

function readCitizens(input: RendererFrameInput): readonly RenderCitizen[] {
  const sim = input.runtime?.sim as unknown as { getCitizens?: () => readonly RenderCitizen[] };
  return sim.getCitizens?.() ?? [];
}
