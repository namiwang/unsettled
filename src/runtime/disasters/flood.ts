import type { BuildingRegistry, BuildingSnapshot } from "../buildings";
import { TICKS_PER_DAY } from "../calendar";
import type { Terrain } from "../world";
import { TILE_MARSH, TILE_SAND, TILE_WATER } from "../world";

export const DEFAULT_FLOOD_DURATION_DAYS = 5;
export const MAX_FLOOD_REPORTS = 8;

export interface FloodTriggerInput {
  readonly durationDays?: number | undefined;
  readonly minX?: number | undefined;
  readonly minY?: number | undefined;
  readonly maxX?: number | undefined;
  readonly maxY?: number | undefined;
}

export interface FloodTileSnapshot {
  readonly tileX: number;
  readonly tileY: number;
  readonly startedTick: number;
  readonly endTick: number;
}

export interface FloodReportSnapshot {
  readonly id: number;
  readonly tick: number;
  readonly endTick: number;
  readonly floodedTiles: number;
  readonly ruinedCrops: number;
  readonly ruinedCropBuildingIds: readonly number[];
}

export interface FloodStatusSnapshot {
  readonly active: boolean;
  readonly floodedTiles: number;
  readonly endTick: number | null;
  readonly daysRemaining: number;
}

export interface FloodStateSnapshot {
  readonly nextFloodId: number;
  readonly floodedTiles: readonly FloodTileSnapshot[];
  readonly reports: readonly FloodReportSnapshot[];
}

export interface FloodContext {
  readonly tick: number;
  readonly terrain: Terrain;
  readonly buildings: Pick<
    BuildingRegistry,
    "all" | "setCropPhase" | "setProductionProgress" | "setStatus"
  >;
}

export interface FloodUpdateResult {
  readonly endedTiles: readonly FloodTileSnapshot[];
}

export const EMPTY_FLOOD_STATE: FloodStateSnapshot = {
  nextFloodId: 1,
  floodedTiles: [],
  reports: [],
};

export class FloodState {
  private nextFloodId = 1;
  private readonly tilesByKey = new Map<string, FloodTileSnapshot>();
  private reports: FloodReportSnapshot[] = [];

  constructor(snapshot: FloodStateSnapshot | null | undefined = EMPTY_FLOOD_STATE) {
    this.restore(snapshot);
  }

  trigger(input: FloodTriggerInput, context: FloodContext): FloodReportSnapshot {
    const tick = normalizeTick(context.tick);
    const durationDays = Math.max(
      1,
      Math.min(30, normalizeU32(input.durationDays ?? DEFAULT_FLOOD_DURATION_DAYS, DEFAULT_FLOOD_DURATION_DAYS)),
    );
    const endTick = tick + durationDays * TICKS_PER_DAY;
    const candidates = floodCandidateTiles(context.terrain, input);

    for (const tile of candidates) {
      const key = tileKey(tile.x, tile.y);
      const existing = this.tilesByKey.get(key);
      this.tilesByKey.set(key, {
        tileX: tile.x,
        tileY: tile.y,
        startedTick: existing?.startedTick ?? tick,
        endTick: Math.max(existing?.endTick ?? 0, endTick),
      });
    }

    const ruinedCropBuildingIds = ruinFloodedCrops(context.buildings, candidates);
    const report: FloodReportSnapshot = {
      id: this.nextFloodId++,
      tick,
      endTick,
      floodedTiles: candidates.length,
      ruinedCrops: ruinedCropBuildingIds.length,
      ruinedCropBuildingIds,
    };
    this.reports = [...this.reports, report].sort(compareFloodReports).slice(-MAX_FLOOD_REPORTS);
    return { ...report };
  }

  update(tick: number): FloodUpdateResult {
    const currentTick = normalizeTick(tick);
    const endedTiles: FloodTileSnapshot[] = [];
    for (const [key, tile] of [...this.tilesByKey.entries()].sort((left, right) =>
      left[0].localeCompare(right[0]),
    )) {
      if (currentTick < tile.endTick) continue;
      endedTiles.push({ ...tile });
      this.tilesByKey.delete(key);
    }
    return { endedTiles };
  }

  active(tick: number | null = null): readonly FloodTileSnapshot[] {
    const currentTick = tick === null ? null : normalizeTick(tick);
    return Array.from(this.tilesByKey.values())
      .filter((tile) => currentTick === null || currentTick < tile.endTick)
      .sort(compareFloodTiles)
      .map((tile) => ({ ...tile }));
  }

  getAtTile(tileX: number, tileY: number, tick: number | null = null): FloodTileSnapshot | null {
    const tile = this.tilesByKey.get(tileKey(normalizeU16(tileX), normalizeU16(tileY)));
    if (!tile) return null;
    if (tick !== null && normalizeTick(tick) >= tile.endTick) return null;
    return { ...tile };
  }

  recentReports(): readonly FloodReportSnapshot[] {
    return this.reports.map((report) => ({ ...report }));
  }

  status(tick: number): FloodStatusSnapshot {
    const currentTick = normalizeTick(tick);
    const active = this.active(currentTick);
    const endTick = active.reduce<number | null>(
      (max, tile) => (max === null ? tile.endTick : Math.max(max, tile.endTick)),
      null,
    );
    return {
      active: active.length > 0,
      floodedTiles: active.length,
      endTick,
      daysRemaining:
        endTick === null ? 0 : Math.max(1, Math.ceil((endTick - currentTick) / TICKS_PER_DAY)),
    };
  }

  snapshot(): FloodStateSnapshot {
    return {
      nextFloodId: this.nextFloodId,
      floodedTiles: this.active(null),
      reports: this.recentReports(),
    };
  }

  restore(snapshot: FloodStateSnapshot | null | undefined): void {
    const normalized = normalizeFloodStateSnapshot(snapshot);
    this.tilesByKey.clear();
    for (const tile of normalized.floodedTiles) this.tilesByKey.set(tileKey(tile.tileX, tile.tileY), { ...tile });
    this.reports = normalized.reports.map((report) => ({ ...report }));
    this.nextFloodId = Math.max(
      normalized.nextFloodId,
      this.reports.reduce((maxId, report) => Math.max(maxId, report.id), 0) + 1,
    );
  }

  clear(): void {
    this.nextFloodId = 1;
    this.tilesByKey.clear();
    this.reports = [];
  }
}

export function createFloodState(
  snapshot: FloodStateSnapshot | null | undefined = EMPTY_FLOOD_STATE,
): FloodState {
  return new FloodState(snapshot);
}

export function normalizeFloodStateSnapshot(
  snapshot: FloodStateSnapshot | null | undefined,
): FloodStateSnapshot {
  if (!snapshot) return EMPTY_FLOOD_STATE;
  const floodedTiles = [...(snapshot.floodedTiles ?? [])]
    .map(normalizeFloodTile)
    .filter((tile): tile is FloodTileSnapshot => tile !== null)
    .sort(compareFloodTiles);
  const reports = [...(snapshot.reports ?? [])]
    .map(normalizeFloodReport)
    .filter((report): report is FloodReportSnapshot => report !== null)
    .sort(compareFloodReports)
    .slice(-MAX_FLOOD_REPORTS);
  return {
    nextFloodId: Math.max(
      normalizeU32(snapshot.nextFloodId, 1),
      reports.reduce((maxId, report) => Math.max(maxId, report.id), 0) + 1,
    ),
    floodedTiles,
    reports,
  };
}

export function floodStatusText(status: FloodStatusSnapshot): string | null {
  if (!status.active) return null;
  return "Flood " + status.floodedTiles + " tiles " + status.daysRemaining + "d";
}

export function floodReportMessage(report: FloodReportSnapshot): string {
  return (
    "Flood inundated " +
    report.floodedTiles +
    " low tiles; " +
    report.ruinedCrops +
    " crop field" +
    (report.ruinedCrops === 1 ? "" : "s") +
    " ruined"
  );
}

export function isFloodProneTile(terrain: Terrain, tileX: number, tileY: number): boolean {
  if (!terrain.inBounds(tileX, tileY)) return false;
  const terrainId = terrain.get(tileX, tileY);
  if (terrainId === TILE_WATER) return false;
  if (terrainId === TILE_SAND || terrainId === TILE_MARSH) return true;
  for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      if (offsetX === 0 && offsetY === 0) continue;
      const neighborX = tileX + offsetX;
      const neighborY = tileY + offsetY;
      if (!terrain.inBounds(neighborX, neighborY)) continue;
      if (terrain.get(neighborX, neighborY) === TILE_WATER) return true;
    }
  }
  return false;
}

function floodCandidateTiles(
  terrain: Terrain,
  input: FloodTriggerInput,
): readonly { readonly x: number; readonly y: number }[] {
  const minX = clampTile(input.minX ?? 0, terrain.width);
  const minY = clampTile(input.minY ?? 0, terrain.height);
  const maxX = clampTile(input.maxX ?? terrain.width - 1, terrain.width);
  const maxY = clampTile(input.maxY ?? terrain.height - 1, terrain.height);
  const left = Math.min(minX, maxX);
  const right = Math.max(minX, maxX);
  const top = Math.min(minY, maxY);
  const bottom = Math.max(minY, maxY);
  const candidates: { x: number; y: number }[] = [];
  for (let tileY = top; tileY <= bottom; tileY += 1) {
    for (let tileX = left; tileX <= right; tileX += 1) {
      if (isFloodProneTile(terrain, tileX, tileY)) candidates.push({ x: tileX, y: tileY });
    }
  }
  return candidates;
}

function ruinFloodedCrops(
  buildings: Pick<BuildingRegistry, "all" | "setCropPhase" | "setProductionProgress" | "setStatus">,
  floodedTiles: readonly { readonly x: number; readonly y: number }[],
): readonly number[] {
  const flooded = new Set(floodedTiles.map((tile) => tileKey(tile.x, tile.y)));
  const ruined: number[] = [];
  for (const building of buildings.all()) {
    if (!isStandingCrop(building)) continue;
    if (!building.footprintTiles.some((tile) => flooded.has(tileKey(tile.x, tile.y)))) continue;
    buildings.setCropPhase(building.id, "fallow");
    buildings.setProductionProgress(building.id, 0);
    buildings.setStatus(building.id, "flood ruined crops");
    ruined.push(building.id);
  }
  return ruined.sort((left, right) => left - right);
}

function isStandingCrop(building: Pick<BuildingSnapshot, "cropPhase">): boolean {
  return (
    building.cropPhase === "planted" ||
    building.cropPhase === "growing" ||
    building.cropPhase === "harvestable"
  );
}

function normalizeFloodTile(tile: FloodTileSnapshot): FloodTileSnapshot | null {
  const endTick = normalizeTick(tile.endTick);
  const startedTick = normalizeTick(tile.startedTick);
  if (endTick <= startedTick) return null;
  return {
    tileX: normalizeU16(tile.tileX),
    tileY: normalizeU16(tile.tileY),
    startedTick,
    endTick,
  };
}

function normalizeFloodReport(report: FloodReportSnapshot): FloodReportSnapshot | null {
  const id = normalizeU32(report.id, 0);
  if (id <= 0) return null;
  const ruinedCropBuildingIds = [...(report.ruinedCropBuildingIds ?? [])]
    .map((buildingId) => normalizeU32(buildingId, 0))
    .filter((buildingId) => buildingId > 0)
    .sort((left, right) => left - right);
  return {
    id,
    tick: normalizeTick(report.tick),
    endTick: normalizeTick(report.endTick),
    floodedTiles: normalizeU32(report.floodedTiles, 0),
    ruinedCrops: ruinedCropBuildingIds.length,
    ruinedCropBuildingIds,
  };
}

function compareFloodTiles(left: FloodTileSnapshot, right: FloodTileSnapshot): number {
  return left.tileY - right.tileY || left.tileX - right.tileX;
}

function compareFloodReports(left: FloodReportSnapshot, right: FloodReportSnapshot): number {
  return left.tick - right.tick || left.id - right.id;
}

function tileKey(tileX: number, tileY: number): string {
  return tileX + ":" + tileY;
}

function clampTile(value: number, dimension: number): number {
  const max = Math.max(0, dimension - 1);
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(value)));
}

function normalizeU16(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(0xffff, Math.max(0, Math.trunc(value)));
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}

function normalizeU32(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(0xffffffff, Math.max(0, Math.trunc(value))) >>> 0;
}
