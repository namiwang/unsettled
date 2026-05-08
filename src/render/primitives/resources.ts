import type { SimRuntimeProjection } from "../../runtime/sim";
import { TILE_SIZE } from "../constants";
import type { RendererFrameInput } from "../types";
import type { VisibleTileRange } from "./TileRenderer";

const TREE_FILL = "#2f5d3a";
const TREE_STROKE = "#14321f";
const BUSH_FILL = "#67a65d";
const SAPLING_FILL = "#9ecf73";
const HERB_FILL = "#65b78a";
const LOG_FILL = "#9b6a3f";
const BERRY_FILL = "#b84d68";
const STOCKPILE_FILL = "rgba(201, 169, 110, 0.12)";
const STOCKPILE_STROKE = "rgba(241, 212, 138, 0.85)";

export function drawResourceLayer(
  ctx: CanvasRenderingContext2D,
  input: RendererFrameInput,
  range: VisibleTileRange,
): void {
  const sim = input.runtime?.sim;
  if (!sim) return;
  drawStockpiles(ctx, input, range);
  drawNodes(ctx, input, range);
  drawLooseItems(ctx, input, range);
}

function drawStockpiles(ctx: CanvasRenderingContext2D, input: RendererFrameInput, range: VisibleTileRange): void {
  const stockpiles = readResourceProjection(input).getStockpiles?.() ?? [];
  if (stockpiles.length === 0) return;
  ctx.save();
  for (const zone of stockpiles) {
    if (zone.x > range.endX || zone.y > range.endY || zone.x + zone.w < range.startX || zone.y + zone.h < range.startY) {
      continue;
    }
    const screenX = (zone.x * TILE_SIZE - input.camera.x) * input.camera.zoom;
    const screenY = (zone.y * TILE_SIZE - input.camera.y) * input.camera.zoom;
    const width = zone.w * TILE_SIZE * input.camera.zoom;
    const height = zone.h * TILE_SIZE * input.camera.zoom;
    ctx.fillStyle = STOCKPILE_FILL;
    ctx.strokeStyle = STOCKPILE_STROKE;
    ctx.lineWidth = Math.max(1, input.camera.zoom);
    ctx.fillRect(screenX, screenY, width, height);
    ctx.strokeRect(screenX + 0.5, screenY + 0.5, Math.max(1, width - 1), Math.max(1, height - 1));
  }
  ctx.restore();
}

function drawNodes(ctx: CanvasRenderingContext2D, input: RendererFrameInput, range: VisibleTileRange): void {
  const nodes = readResourceProjection(input).getResourceNodes?.() ?? [];
  if (nodes.length === 0) return;
  ctx.save();
  for (const node of nodes) {
    if (!inRange(node.tileX, node.tileY, range)) continue;
    const centerX = (node.tileX * TILE_SIZE + TILE_SIZE / 2 - input.camera.x) * input.camera.zoom;
    const centerY = (node.tileY * TILE_SIZE + TILE_SIZE / 2 - input.camera.y) * input.camera.zoom;
    if (node.kind === "tree") drawTree(ctx, centerX, centerY, input.camera.zoom, node.hits, node.maxHits);
    else if (node.kind === "sapling") drawSapling(ctx, centerX, centerY, input.camera.zoom);
    else if (node.kind === "herb") drawHerb(ctx, centerX, centerY, input.camera.zoom);
    else drawBush(ctx, centerX, centerY, input.camera.zoom);
  }
  ctx.restore();
}

function drawLooseItems(ctx: CanvasRenderingContext2D, input: RendererFrameInput, range: VisibleTileRange): void {
  const items = readResourceProjection(input).getLooseItems?.() ?? [];
  if (items.length === 0) return;
  ctx.save();
  for (const item of items) {
    if (!inRange(item.tileX, item.tileY, range)) continue;
    const centerX = (item.tileX * TILE_SIZE + TILE_SIZE / 2 - input.camera.x) * input.camera.zoom;
    const centerY = (item.tileY * TILE_SIZE + TILE_SIZE / 2 - input.camera.y) * input.camera.zoom;
    const size = Math.max(4, TILE_SIZE * 0.28 * input.camera.zoom);
    ctx.fillStyle = item.resourceId.includes("herb")
      ? HERB_FILL
      : item.resourceId.includes("berry")
        ? BERRY_FILL
        : LOG_FILL;
    ctx.fillRect(centerX - size / 2, centerY - size / 2, size, size);
  }
  ctx.restore();
}

function drawTree(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  zoom: number,
  hits: number,
  maxHits: number,
): void {
  const height = Math.max(7, TILE_SIZE * 0.55 * zoom);
  const width = Math.max(6, TILE_SIZE * 0.45 * zoom);
  const healthScale = Math.max(0.35, hits / Math.max(1, maxHits));
  ctx.beginPath();
  ctx.moveTo(centerX, centerY - height * 0.55 * healthScale);
  ctx.lineTo(centerX - width / 2, centerY + height * 0.35);
  ctx.lineTo(centerX + width / 2, centerY + height * 0.35);
  ctx.closePath();
  ctx.fillStyle = TREE_FILL;
  ctx.strokeStyle = TREE_STROKE;
  ctx.lineWidth = Math.max(1, zoom);
  ctx.fill();
  ctx.stroke();
}

function drawSapling(ctx: CanvasRenderingContext2D, centerX: number, centerY: number, zoom: number): void {
  const height = Math.max(5, TILE_SIZE * 0.32 * zoom);
  const width = Math.max(4, TILE_SIZE * 0.22 * zoom);
  ctx.beginPath();
  ctx.moveTo(centerX, centerY - height * 0.5);
  ctx.lineTo(centerX - width / 2, centerY + height * 0.35);
  ctx.lineTo(centerX + width / 2, centerY + height * 0.35);
  ctx.closePath();
  ctx.fillStyle = SAPLING_FILL;
  ctx.fill();
}

function drawBush(ctx: CanvasRenderingContext2D, centerX: number, centerY: number, zoom: number): void {
  const radius = Math.max(3, TILE_SIZE * 0.2 * zoom);
  ctx.beginPath();
  ctx.fillStyle = BUSH_FILL;
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = BERRY_FILL;
  ctx.arc(centerX + radius * 0.4, centerY - radius * 0.2, Math.max(1.5, radius * 0.28), 0, Math.PI * 2);
  ctx.fill();
}

function drawHerb(ctx: CanvasRenderingContext2D, centerX: number, centerY: number, zoom: number): void {
  const radius = Math.max(2.5, TILE_SIZE * 0.16 * zoom);
  ctx.beginPath();
  ctx.fillStyle = HERB_FILL;
  ctx.moveTo(centerX, centerY - radius * 1.6);
  ctx.lineTo(centerX - radius, centerY + radius);
  ctx.lineTo(centerX + radius, centerY + radius);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = "#d7f2b0";
  ctx.arc(centerX + radius * 0.45, centerY - radius * 0.2, Math.max(1, radius * 0.3), 0, Math.PI * 2);
  ctx.fill();
}

function inRange(tileX: number, tileY: number, range: VisibleTileRange): boolean {
  return tileX >= range.startX && tileX <= range.endX && tileY >= range.startY && tileY <= range.endY;
}

type ResourceProjectionReaders = Partial<
  Pick<SimRuntimeProjection, "getStockpiles" | "getResourceNodes" | "getLooseItems">
>;

function readResourceProjection(input: RendererFrameInput): ResourceProjectionReaders {
  return (input.runtime?.sim as ResourceProjectionReaders | undefined) ?? {};
}
