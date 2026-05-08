import type { AudioBus } from "../audio/AudioBus";
import type { SimRuntime } from "../runtime/sim";
import type { PlacementGhost } from "../ui/placement";
import type { Camera, WorldPixelBounds } from "./camera";
import { DEFAULT_MAP_TILES, RENDER_DPR_CAP, TILE_SIZE } from "./constants";
import type { HoverTile, PickedTile } from "./picking";
import type { ShadowQuality } from "./three/lighting/shadows";

export interface RenderSurface {
  width: number;
  height: number;
  dpr: number;
  bufferWidth: number;
  bufferHeight: number;
}

export interface RendererFrameInput {
  runtime: SimRuntime | null;
  camera: Camera;
  surface: RenderSurface;
  overlays: number;
  hover: HoverTile | null;
  picked: PickedTile | null;
  selectedCitizenIds: readonly number[];
  selectedBuildingId?: number | null;
  tickAlpha: number;
  pathOverlayHeld: boolean;
  placementGhost: PlacementGhost | null;
  shadowQuality?: ShadowQuality;
  audioBus?: AudioBus;
  reducedMotion?: boolean;
}

export function effectiveDpr(rawDpr: number): number {
  if (!Number.isFinite(rawDpr) || rawDpr <= 0) return 1;
  return Math.min(RENDER_DPR_CAP, Math.max(1, rawDpr));
}

export function resolveCanvasSize(
  clientWidth: number,
  clientHeight: number,
  rawDpr: number,
): RenderSurface {
  const dpr = effectiveDpr(rawDpr);
  const width = Math.max(1, Math.floor(clientWidth));
  const height = Math.max(1, Math.floor(clientHeight));
  return {
    width,
    height,
    dpr,
    bufferWidth: Math.max(1, Math.floor(width * dpr)),
    bufferHeight: Math.max(1, Math.floor(height * dpr)),
  };
}

export function worldBoundsForRuntime(runtime: SimRuntime | null): WorldPixelBounds {
  const terrain = runtime?.sim.getWorld().terrain;
  return {
    width: (terrain?.width ?? DEFAULT_MAP_TILES) * TILE_SIZE,
    height: (terrain?.height ?? DEFAULT_MAP_TILES) * TILE_SIZE,
  };
}
