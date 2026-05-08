import type { InterpolatedPositionBuffer } from "../../runtime/sim";
import { TILE_SIZE } from "../constants";
import type { RendererFrameInput } from "../types";

export const CITIZEN_COLOR = "#6f6f6f";
export const CITIZEN_SELECTED = "#f1d48a";
const CITIZEN_ELDER = "#8b9091";
const HUNGRY_RING = "#e0b35a";
const STARVING_RING = "#d65a5a";
const COLD_RING = "#9fc9dc";
const HEALTH_GREEN = "#6fbf73";
const HEALTH_YELLOW = "#e0b35a";
const HEALTH_RED = "#d65a5a";
const COLD_SHIVER_THRESHOLD = 12;

export function drawAgents(ctx: CanvasRenderingContext2D, input: RendererFrameInput): void {
  const citizens = readCitizens(input);
  if (citizens.length === 0) return;
  const selected = new Set(input.selectedCitizenIds);
  const alpha = input.runtime?.paused() ? 1 : input.tickAlpha;
  const workerPositions = input.runtime?.getInterpolatedPositions?.(alpha) ?? null;

  ctx.save();
  for (const citizen of citizens) {
    if (citizen.atHome) continue;
    const center = citizenCenter(citizen, alpha, workerPositions);
    const screenX = (center.x - input.camera.x) * input.camera.zoom;
    const screenY = (center.y - input.camera.y) * input.camera.zoom;
    const radius = TILE_SIZE * radiusForCitizen(citizen) * input.camera.zoom;

    ctx.beginPath();
    ctx.fillStyle = citizen.lifeStage === "elder" ? CITIZEN_ELDER : CITIZEN_COLOR;
    ctx.arc(screenX, screenY, Math.max(2, radius), 0, Math.PI * 2);
    ctx.fill();

    if (citizen.hunger >= 18) {
      ctx.beginPath();
      ctx.strokeStyle = citizen.hunger >= 22 ? STARVING_RING : HUNGRY_RING;
      ctx.lineWidth = Math.max(1, 2 * input.camera.zoom);
      ctx.arc(screenX, screenY, Math.max(3, radius + 2 * input.camera.zoom), 0, Math.PI * 2);
      ctx.stroke();
    }

    if (selected.has(citizen.id) && (citizen.cold ?? 0) >= COLD_SHIVER_THRESHOLD) {
      ctx.beginPath();
      ctx.strokeStyle = COLD_RING;
      ctx.lineWidth = Math.max(1, 2 * input.camera.zoom);
      ctx.setLineDash?.([Math.max(2, 3 * input.camera.zoom), Math.max(1, 2 * input.camera.zoom)]);
      ctx.arc(screenX, screenY, Math.max(4, radius + 9 * input.camera.zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash?.([]);
    }

    if (citizen.sick) {
      const pulse = input.runtime ? input.runtime.getTick() % 24 : 0;
      ctx.beginPath();
      ctx.strokeStyle = HEALTH_RED;
      ctx.lineWidth = Math.max(1, (pulse < 12 ? 2 : 3) * input.camera.zoom);
      ctx.setLineDash?.([Math.max(2, 4 * input.camera.zoom), Math.max(1, 2 * input.camera.zoom)]);
      ctx.arc(screenX, screenY, Math.max(5, radius + 12 * input.camera.zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash?.([]);
    }

    if (selected.has(citizen.id)) {
      ctx.beginPath();
      ctx.strokeStyle = healthRingColor(citizen.health ?? 8);
      ctx.lineWidth = Math.max(1, 2 * input.camera.zoom);
      ctx.arc(screenX, screenY, Math.max(3, radius + 5 * input.camera.zoom), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function citizenCenter(
  citizen: RenderCitizen,
  alpha: number,
  workerPositions: InterpolatedPositionBuffer | null,
): { x: number; y: number } {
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
  const worldX =
    (citizen.prevTileX * (1 - clamped) + citizen.tileX * clamped) * TILE_SIZE + TILE_SIZE / 2;
  const worldY =
    (citizen.prevTileY * (1 - clamped) + citizen.tileY * clamped) * TILE_SIZE + TILE_SIZE / 2;
  return { x: worldX, y: worldY };
}

interface RenderCitizen {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly prevTileX: number;
  readonly prevTileY: number;
  readonly hunger: number;
  readonly cold?: number;
  readonly health?: number;
  readonly sick?: boolean;
  readonly atHome?: boolean;
  readonly lifeStage?: "child" | "adult" | "elder" | "dead";
}

function readCitizens(input: RendererFrameInput): readonly RenderCitizen[] {
  const sim = input.runtime?.sim as unknown as { getCitizens?: () => readonly RenderCitizen[] };
  return sim.getCitizens?.() ?? [];
}

function radiusForCitizen(citizen: RenderCitizen): number {
  if (citizen.lifeStage === "child") return 0.25;
  return 0.35;
}

function healthRingColor(health: number): string {
  if (health >= 7) return HEALTH_GREEN;
  if (health >= 4) return HEALTH_YELLOW;
  return HEALTH_RED;
}
