import type { BuildingDemolishResult, BuildingRegistry, BuildingSnapshot } from "../buildings";
import { TICKS_PER_DAY } from "../calendar";
import type { CostGrid, ResourceNodeRegistry, Terrain } from "../world";
import { terrainCost, TILE_FOREST, TILE_GRASS, TILE_WATER } from "../world";

export const TORNADO_WARNING_LEAD_TICKS = Math.max(1, Math.trunc(TICKS_PER_DAY / 2));
export const DEFAULT_TORNADO_WIDTH = 2;
export const DEFAULT_TORNADO_SEVERITY = 7;
export const MAX_TORNADO_REPORTS = 8;

export interface TornadoTriggerInput {
  readonly startX?: number | undefined;
  readonly startY?: number | undefined;
  readonly endX?: number | undefined;
  readonly endY?: number | undefined;
  readonly width?: number | undefined;
  readonly severity?: number | undefined;
  readonly targetTick?: number | undefined;
}

export interface TornadoEventSnapshot {
  readonly id: number;
  readonly targetTick: number;
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
  readonly width: number;
  readonly severity: number;
}

export interface TornadoDamageReportSnapshot {
  readonly id: number;
  readonly tick: number;
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
  readonly width: number;
  readonly severity: number;
  readonly damagedTiles: number;
  readonly damagedBuildings: number;
  readonly damagedBuildingIds: readonly number[];
  readonly uprootedNodes: number;
  readonly destroyedBuildings: number;
}

export interface TornadoStateSnapshot {
  readonly nextTornadoId: number;
  readonly scheduled: readonly TornadoEventSnapshot[];
  readonly reports: readonly TornadoDamageReportSnapshot[];
}

export interface TornadoUpdateContext {
  readonly tick: number;
  readonly terrain: Terrain;
  readonly costGrid: CostGrid;
  readonly markTileDirty?: (tileX: number, tileY: number) => void;
  readonly nodes: Pick<ResourceNodeRegistry, "getAtTile" | "remove">;
  readonly buildings: Pick<BuildingRegistry, "damageForRepair" | "getAtTile" | "get" | "setStatus">;
}

export interface TornadoUpdateResult {
  readonly activated: readonly TornadoEventSnapshot[];
  readonly reports: readonly TornadoDamageReportSnapshot[];
  readonly destroyedBuildings: readonly BuildingDemolishResult[];
}

export const EMPTY_TORNADO_STATE: TornadoStateSnapshot = {
  nextTornadoId: 1,
  scheduled: [],
  reports: [],
};

interface TornadoTile {
  readonly x: number;
  readonly y: number;
  readonly distance: number;
  readonly severity: number;
}

interface NormalizedTornadoTrigger {
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
  readonly width: number;
  readonly severity: number;
  readonly targetTick: number;
}

export class TornadoState {
  private nextTornadoId = 1;
  private scheduled: TornadoEventSnapshot[] = [];
  private reports: TornadoDamageReportSnapshot[] = [];

  constructor(snapshot: TornadoStateSnapshot | null | undefined = EMPTY_TORNADO_STATE) {
    this.restore(snapshot);
  }

  schedule(
    input: TornadoTriggerInput,
    terrain: Terrain,
    currentTick: number,
  ): TornadoEventSnapshot {
    const normalized = normalizeTornadoTrigger(input, terrain, currentTick);
    const event: TornadoEventSnapshot = {
      id: this.nextTornadoId++,
      targetTick: normalized.targetTick,
      startX: normalized.startX,
      startY: normalized.startY,
      endX: normalized.endX,
      endY: normalized.endY,
      width: normalized.width,
      severity: normalized.severity,
    };
    this.scheduled = [...this.scheduled, event].sort(compareTornadoEvents);
    return { ...event };
  }

  update(context: TornadoUpdateContext): TornadoUpdateResult {
    const tick = normalizeTick(context.tick);
    const due = this.scheduled.filter((event) => event.targetTick <= tick);
    if (due.length === 0) return { activated: [], reports: [], destroyedBuildings: [] };

    this.scheduled = this.scheduled.filter((event) => event.targetTick > tick);
    const reports: TornadoDamageReportSnapshot[] = [];
    const destroyedBuildings: BuildingDemolishResult[] = [];
    for (const event of due.sort(compareTornadoEvents)) {
      const result = applyTornadoDamage(event, context, tick);
      reports.push(result.report);
      destroyedBuildings.push(...result.destroyedBuildings);
    }
    this.reports = [...this.reports, ...reports]
      .sort(compareTornadoReports)
      .slice(-MAX_TORNADO_REPORTS);
    return {
      activated: due.map((event) => ({ ...event })),
      reports: reports.map((report) => ({ ...report })),
      destroyedBuildings,
    };
  }

  scheduledEvents(): readonly TornadoEventSnapshot[] {
    return this.scheduled.map((event) => ({ ...event }));
  }

  recentReports(): readonly TornadoDamageReportSnapshot[] {
    return this.reports.map((report) => ({ ...report }));
  }

  snapshot(): TornadoStateSnapshot {
    return {
      nextTornadoId: this.nextTornadoId,
      scheduled: this.scheduledEvents(),
      reports: this.recentReports(),
    };
  }

  restore(snapshot: TornadoStateSnapshot | null | undefined): void {
    const normalized = normalizeTornadoStateSnapshot(snapshot);
    this.scheduled = normalized.scheduled.map((event) => ({ ...event }));
    this.reports = normalized.reports.map((report) => ({ ...report }));
    this.nextTornadoId = Math.max(
      normalized.nextTornadoId,
      this.scheduled.reduce((maxId, event) => Math.max(maxId, event.id), 0) + 1,
      this.reports.reduce((maxId, report) => Math.max(maxId, report.id), 0) + 1,
    );
  }

  clear(): void {
    this.nextTornadoId = 1;
    this.scheduled = [];
    this.reports = [];
  }
}

export function createTornadoState(
  snapshot: TornadoStateSnapshot | null | undefined = EMPTY_TORNADO_STATE,
): TornadoState {
  return new TornadoState(snapshot);
}

export function normalizeTornadoStateSnapshot(
  snapshot: TornadoStateSnapshot | null | undefined,
): TornadoStateSnapshot {
  if (!snapshot) return EMPTY_TORNADO_STATE;
  const scheduled = [...(snapshot.scheduled ?? [])]
    .map(normalizeTornadoEvent)
    .filter((event): event is TornadoEventSnapshot => event !== null)
    .sort(compareTornadoEvents);
  const reports = [...(snapshot.reports ?? [])]
    .map(normalizeTornadoReport)
    .filter((report): report is TornadoDamageReportSnapshot => report !== null)
    .sort(compareTornadoReports)
    .slice(-MAX_TORNADO_REPORTS);
  return {
    nextTornadoId: Math.max(
      normalizeU32(snapshot.nextTornadoId, 1),
      scheduled.reduce((maxId, event) => Math.max(maxId, event.id), 0) + 1,
      reports.reduce((maxId, report) => Math.max(maxId, report.id), 0) + 1,
    ),
    scheduled,
    reports,
  };
}

export function tornadoWarningMessage(event: TornadoEventSnapshot): string {
  return (
    "Tornado warning: path " +
    event.startX +
    "," +
    event.startY +
    " → " +
    event.endX +
    "," +
    event.endY
  );
}

export function tornadoDamageReportMessage(report: TornadoDamageReportSnapshot): string {
  return (
    "Tornado crossed " +
    report.damagedTiles +
    " tiles; " +
    report.damagedBuildings +
    " building" +
    (report.damagedBuildings === 1 ? "" : "s") +
    " damaged"
  );
}

function applyTornadoDamage(
  event: TornadoEventSnapshot,
  context: TornadoUpdateContext,
  tick: number,
): {
  readonly report: TornadoDamageReportSnapshot;
  readonly destroyedBuildings: readonly BuildingDemolishResult[];
} {
  const tiles = tornadoPathTiles(event, context.terrain);
  const buildingDamage = new Map<number, number>();
  let uprootedNodes = 0;
  const destroyedBuildings: BuildingDemolishResult[] = [];

  for (const tile of tiles) {
    const building = context.buildings.getAtTile(tile.x, tile.y);
    if (building && isTornadoDamageableBuilding(building)) {
      buildingDamage.set(
        building.id,
        Math.max(buildingDamage.get(building.id) ?? 0, tile.severity),
      );
    }

    const node = context.nodes.getAtTile(tile.x, tile.y);
    if (node) {
      const removed = context.nodes.remove(node.id);
      if (removed) uprootedNodes += 1;
    }

    if (context.terrain.get(tile.x, tile.y) === TILE_FOREST) {
      context.terrain.set(tile.x, tile.y, TILE_GRASS);
      context.markTileDirty?.(tile.x, tile.y);
      if (!building) {
        context.costGrid.setCostForSyntheticEdit(tile.x, tile.y, terrainCost(TILE_GRASS));
      }
    }
  }

  const damagedBuildingIds: number[] = [];
  for (const [buildingId, severity] of [...buildingDamage.entries()].sort(
    (left, right) => left[0] - right[0],
  )) {
    const result = context.buildings.damageForRepair(buildingId, {
      severity,
      status: "tornado damaged",
    });
    if (result?.destroyed) destroyedBuildings.push(result.destroyed);
    if (result?.building) {
      damagedBuildingIds.push(result.building.id);
      context.buildings.setStatus(result.building.id, "tornado damaged");
    }
  }

  return {
    report: {
      id: event.id,
      tick,
      startX: event.startX,
      startY: event.startY,
      endX: event.endX,
      endY: event.endY,
      width: event.width,
      severity: event.severity,
      damagedTiles: tiles.length,
      damagedBuildings: damagedBuildingIds.length,
      damagedBuildingIds,
      uprootedNodes,
      destroyedBuildings: destroyedBuildings.length,
    },
    destroyedBuildings,
  };
}

function tornadoPathTiles(event: TornadoEventSnapshot, terrain: Terrain): TornadoTile[] {
  const tiles: TornadoTile[] = [];
  const minX = Math.max(0, Math.floor(Math.min(event.startX, event.endX) - event.width - 1));
  const maxX = Math.min(
    terrain.width - 1,
    Math.ceil(Math.max(event.startX, event.endX) + event.width + 1),
  );
  const minY = Math.max(0, Math.floor(Math.min(event.startY, event.endY) - event.width - 1));
  const maxY = Math.min(
    terrain.height - 1,
    Math.ceil(Math.max(event.startY, event.endY) + event.width + 1),
  );
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (terrain.get(x, y) === TILE_WATER) continue;
      const distance = distanceToSegment(
        x + 0.5,
        y + 0.5,
        event.startX,
        event.startY,
        event.endX,
        event.endY,
      );
      if (distance > event.width) continue;
      tiles.push({ x, y, distance, severity: tornadoSeverityAtDistance(event, distance) });
    }
  }
  return tiles.sort((left, right) => left.y - right.y || left.x - right.x);
}

function tornadoSeverityAtDistance(event: TornadoEventSnapshot, distance: number): number {
  const width = Math.max(1, event.width);
  const curve = Math.max(0, 1 - distance / (width + 1));
  return Math.max(1, Math.min(10, Math.ceil(event.severity * curve)));
}

function normalizeTornadoTrigger(
  input: TornadoTriggerInput,
  terrain: Terrain,
  currentTick: number,
): NormalizedTornadoTrigger {
  const defaultY = Math.max(0, Math.min(terrain.height - 1, Math.trunc(terrain.height / 2)));
  const defaultStartX = 0;
  const defaultEndX = Math.max(0, terrain.width - 1);
  return {
    startX: normalizeTile(input.startX ?? defaultStartX, terrain.width),
    startY: normalizeTile(input.startY ?? defaultY, terrain.height),
    endX: normalizeTile(input.endX ?? defaultEndX, terrain.width),
    endY: normalizeTile(input.endY ?? defaultY, terrain.height),
    width: Math.max(
      1,
      Math.min(10, normalizeU32(input.width ?? DEFAULT_TORNADO_WIDTH, DEFAULT_TORNADO_WIDTH)),
    ),
    severity: Math.max(
      1,
      Math.min(
        10,
        normalizeU32(input.severity ?? DEFAULT_TORNADO_SEVERITY, DEFAULT_TORNADO_SEVERITY),
      ),
    ),
    targetTick:
      input.targetTick === undefined
        ? normalizeTick(currentTick + TORNADO_WARNING_LEAD_TICKS)
        : normalizeTick(input.targetTick),
  };
}

function isTornadoDamageableBuilding(building: Pick<BuildingSnapshot, "defId">): boolean {
  return !building.defId.includes("road");
}

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abX = bx - ax;
  const abY = by - ay;
  const abLenSq = abX * abX + abY * abY;
  if (abLenSq <= 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abX + (py - ay) * abY) / abLenSq));
  const nearestX = ax + abX * t;
  const nearestY = ay + abY * t;
  return Math.hypot(px - nearestX, py - nearestY);
}

function normalizeTornadoEvent(event: TornadoEventSnapshot): TornadoEventSnapshot | null {
  const id = normalizeU32(event.id, 0);
  if (id <= 0) return null;
  return {
    id,
    targetTick: normalizeTick(event.targetTick),
    startX: normalizeU16(event.startX),
    startY: normalizeU16(event.startY),
    endX: normalizeU16(event.endX),
    endY: normalizeU16(event.endY),
    width: Math.max(1, Math.min(10, normalizeU32(event.width, DEFAULT_TORNADO_WIDTH))),
    severity: Math.max(1, Math.min(10, normalizeU32(event.severity, DEFAULT_TORNADO_SEVERITY))),
  };
}

function normalizeTornadoReport(
  report: TornadoDamageReportSnapshot,
): TornadoDamageReportSnapshot | null {
  const id = normalizeU32(report.id, 0);
  if (id <= 0) return null;
  const damagedBuildingIds = [...(report.damagedBuildingIds ?? [])]
    .map((buildingId) => normalizeU32(buildingId, 0))
    .filter((buildingId) => buildingId > 0)
    .sort((left, right) => left - right);
  return {
    id,
    tick: normalizeTick(report.tick),
    startX: normalizeU16(report.startX),
    startY: normalizeU16(report.startY),
    endX: normalizeU16(report.endX),
    endY: normalizeU16(report.endY),
    width: Math.max(1, Math.min(10, normalizeU32(report.width, DEFAULT_TORNADO_WIDTH))),
    severity: Math.max(1, Math.min(10, normalizeU32(report.severity, DEFAULT_TORNADO_SEVERITY))),
    damagedTiles: normalizeU32(report.damagedTiles, 0),
    damagedBuildings: damagedBuildingIds.length,
    damagedBuildingIds,
    uprootedNodes: normalizeU32(report.uprootedNodes, 0),
    destroyedBuildings: normalizeU32(report.destroyedBuildings, 0),
  };
}

function compareTornadoEvents(left: TornadoEventSnapshot, right: TornadoEventSnapshot): number {
  return left.targetTick - right.targetTick || left.id - right.id;
}

function compareTornadoReports(
  left: TornadoDamageReportSnapshot,
  right: TornadoDamageReportSnapshot,
): number {
  return left.tick - right.tick || left.id - right.id;
}

function normalizeTile(value: number, dimension: number): number {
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
