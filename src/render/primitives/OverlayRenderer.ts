import { DEFAULT_BUCKET_SIZE } from "../../runtime/world";
import { DEBUG_OVERLAYS, isOverlayEnabled } from "../../ui/debug/overlays";
import type { Camera } from "../camera";
import { terrainName } from "../colors";
import { TILE_SIZE } from "../constants";
import type { HoverTile, TileMapSize } from "../picking";
import type { RendererFrameInput } from "../types";
import { drawCostGridOverlay } from "./overlays/costGrid";
import { drawPathOverlay } from "./overlays/paths";
import { drawStuckOverlay } from "./overlays/stuck";
import type { VisibleTileRange } from "./TileRenderer";

export function drawDebugOverlays(
  ctx: CanvasRenderingContext2D,
  input: RendererFrameInput,
  map: TileMapSize,
  range: VisibleTileRange,
): void {
  drawCostGridOverlay(ctx, input, range);
  if (isOverlayEnabled(input.overlays, DEBUG_OVERLAYS.grid)) {
    drawGrid(ctx, input.camera, range);
  }
  if (isOverlayEnabled(input.overlays, DEBUG_OVERLAYS.spatialBuckets)) {
    drawSpatialBuckets(ctx, input.camera, map);
  }
  if (isOverlayEnabled(input.overlays, DEBUG_OVERLAYS.hoverLabel)) {
    drawHoverLabel(ctx, input.hover);
  }
  drawPathOverlay(ctx, input);
  drawStuckOverlay(ctx, input);
}

function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera, range: VisibleTileRange): void {
  ctx.save();
  ctx.strokeStyle = "rgba(230, 238, 245, 0.15)";
  ctx.lineWidth = 1;
  ctx.beginPath();

  for (let x = range.startX; x <= range.endX + 1; x++) {
    const screenX = Math.round((x * TILE_SIZE - camera.x) * camera.zoom) + 0.5;
    const top = Math.floor((range.startY * TILE_SIZE - camera.y) * camera.zoom);
    const bottom = Math.ceil(((range.endY + 1) * TILE_SIZE - camera.y) * camera.zoom);
    ctx.moveTo(screenX, top);
    ctx.lineTo(screenX, bottom);
  }

  for (let y = range.startY; y <= range.endY + 1; y++) {
    const screenY = Math.round((y * TILE_SIZE - camera.y) * camera.zoom) + 0.5;
    const left = Math.floor((range.startX * TILE_SIZE - camera.x) * camera.zoom);
    const right = Math.ceil(((range.endX + 1) * TILE_SIZE - camera.x) * camera.zoom);
    ctx.moveTo(left, screenY);
    ctx.lineTo(right, screenY);
  }

  ctx.stroke();
  ctx.restore();
}

function drawSpatialBuckets(ctx: CanvasRenderingContext2D, camera: Camera, map: TileMapSize): void {
  ctx.save();
  ctx.strokeStyle = "rgba(201, 169, 110, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();

  for (let x = 0; x <= map.width; x += DEFAULT_BUCKET_SIZE) {
    const screenX = Math.round((x * TILE_SIZE - camera.x) * camera.zoom) + 0.5;
    const top = Math.floor(-camera.y * camera.zoom);
    const bottom = Math.ceil((map.height * TILE_SIZE - camera.y) * camera.zoom);
    ctx.moveTo(screenX, top);
    ctx.lineTo(screenX, bottom);
  }

  for (let y = 0; y <= map.height; y += DEFAULT_BUCKET_SIZE) {
    const screenY = Math.round((y * TILE_SIZE - camera.y) * camera.zoom) + 0.5;
    const left = Math.floor(-camera.x * camera.zoom);
    const right = Math.ceil((map.width * TILE_SIZE - camera.x) * camera.zoom);
    ctx.moveTo(left, screenY);
    ctx.lineTo(right, screenY);
  }

  ctx.stroke();
  ctx.restore();
}

function drawHoverLabel(ctx: CanvasRenderingContext2D, hover: HoverTile | null): void {
  if (hover === null) return;
  const text = `(${hover.x}, ${hover.y}) ${terrainName(hover.terrainId)}`;
  const x = hover.screenX + 12;
  const y = hover.screenY + 18;

  ctx.save();
  ctx.font = '11px ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace';
  ctx.textBaseline = "top";
  const width = Math.ceil(ctx.measureText(text).width) + 10;
  ctx.fillStyle = "rgba(13, 15, 18, 0.86)";
  ctx.fillRect(x - 5, y - 4, width, 20);
  ctx.strokeStyle = "rgba(230, 238, 245, 0.18)";
  ctx.strokeRect(x - 5, y - 4, width, 20);
  ctx.fillStyle = "#d6dde4";
  ctx.fillText(text, x, y);
  ctx.restore();
}
