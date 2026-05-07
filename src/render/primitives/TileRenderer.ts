import type { Terrain } from "../../runtime/world";
import type { Camera } from "../camera";
import { terrainColor } from "../colors";
import { TILE_SIZE } from "../constants";
import type { Renderer } from "../Renderer";
import type { RendererFrameInput, RenderSurface } from "../types";
import { drawAgents } from "./agents";
import { BackgroundRenderer } from "./BackgroundRenderer";
import { drawBuildingLayer } from "./buildings";
import { drawDebugOverlays } from "./OverlayRenderer";
import { drawPlacementGhostLayer } from "./PlacementGhostLayer";
import { drawResourceLayer } from "./resources";

export interface VisibleTileRange {
  startX: number;
  endX: number;
  startY: number;
  endY: number;
}

const MAP_BACKGROUND = "#101418";

export class TileRenderer implements Renderer {
  private readonly background = new BackgroundRenderer();
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 1;
  private height = 1;
  private dpr = 1;
  dirty = true;

  init(ctx: CanvasRenderingContext2D): void {
    this.ctx = ctx;
    this.background.init(ctx);
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.background.resize(width, height, dpr);
    this.dirty = true;
  }

  markDirty(): void {
    this.dirty = true;
  }

  frame(now: DOMHighResTimeStamp, input: RendererFrameInput): void {
    if (!this.ctx) return;
    const terrain = input.runtime?.sim.getWorld().terrain;
    if (!terrain) {
      this.background.frame(now, input);
      return;
    }

    const surface = {
      ...input.surface,
      width: this.width,
      height: this.height,
      dpr: this.dpr,
    };
    const range = visibleTileRange(input.camera, surface, terrain);
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = MAP_BACKGROUND;
    ctx.fillRect(0, 0, this.width, this.height);
    drawTerrain(ctx, terrain, input.camera, range);
    drawResourceLayer(ctx, input, range);
    drawBuildingLayer(ctx, input, range);
    drawAgents(ctx, input);
    drawPlacementGhostLayer(ctx, input);
    if (import.meta.env.DEV) {
      drawDebugOverlays(ctx, input, terrain, range);
    }
    this.dirty = false;
  }

  dispose(): void {
    this.background.dispose();
    this.ctx = null;
  }
}

export function visibleTileRange(
  camera: Camera,
  surface: Pick<RenderSurface, "width" | "height">,
  terrain: Pick<Terrain, "width" | "height">,
  tileSize = TILE_SIZE,
): VisibleTileRange {
  const left = camera.x;
  const top = camera.y;
  const right = camera.x + surface.width / camera.zoom;
  const bottom = camera.y + surface.height / camera.zoom;
  return {
    startX: clamp(Math.floor(left / tileSize) - 1, 0, terrain.width - 1),
    endX: clamp(Math.ceil(right / tileSize), 0, terrain.width - 1),
    startY: clamp(Math.floor(top / tileSize) - 1, 0, terrain.height - 1),
    endY: clamp(Math.ceil(bottom / tileSize), 0, terrain.height - 1),
  };
}

function drawTerrain(
  ctx: CanvasRenderingContext2D,
  terrain: Terrain,
  camera: Camera,
  range: VisibleTileRange,
): void {
  let activeColor = "";
  for (let y = range.startY; y <= range.endY; y++) {
    const screenTop = Math.floor((y * TILE_SIZE - camera.y) * camera.zoom);
    const screenBottom = Math.ceil(((y + 1) * TILE_SIZE - camera.y) * camera.zoom);
    for (let x = range.startX; x <= range.endX; x++) {
      const id = terrain.get(x, y);
      const color = terrainColor(id);
      if (color !== activeColor) {
        activeColor = color;
        ctx.fillStyle = color;
      }
      const screenLeft = Math.floor((x * TILE_SIZE - camera.x) * camera.zoom);
      const screenRight = Math.ceil(((x + 1) * TILE_SIZE - camera.x) * camera.zoom);
      ctx.fillRect(
        screenLeft,
        screenTop,
        Math.max(1, screenRight - screenLeft),
        Math.max(1, screenBottom - screenTop),
      );
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
