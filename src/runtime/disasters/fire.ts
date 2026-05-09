import type { Rng } from "../../engine/rng";
import type { BuildingDemolishResult, BuildingRegistry, BuildingSnapshot } from "../buildings";
import { TICKS_PER_DAY } from "../calendar";
import type { NotificationCenter } from "../citizens";
import type { CostGrid, ResourceNodeRegistry, Terrain } from "../world";
import { terrainCost, TILE_FOREST, TILE_GRASS, TILE_WATER } from "../world";

export const FIRE_MAX_INTENSITY = 10;
export const FIRE_MIN_INTENSITY = 0;
export const FIRE_SPREAD_CHANCE = 0.25;
export const FIRE_BUCKET_REDUCTION = 3;
export const FIRE_DAMAGE_INTERVAL_TICKS = 4;
export const FIRE_WIND_STABLE_TICKS = Math.max(1, Math.round(TICKS_PER_DAY / 24));

export const FIRE_IGNITION_CAUSES = ["lightning", "hearth", "spread", "test"] as const;
export type FireIgnitionCause = (typeof FIRE_IGNITION_CAUSES)[number];

export interface FireSnapshot {
  readonly id: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly intensity: number;
  readonly startedTick: number;
  readonly updatedTick: number;
  readonly cause: FireIgnitionCause;
  readonly buildingId: number | null;
}

export interface FireWindSnapshot {
  readonly dx: number;
  readonly dy: number;
  readonly stableUntilTick: number;
}

export interface FireStateSnapshot {
  readonly nextFireId: number;
  readonly activeFires: readonly FireSnapshot[];
  readonly wind: FireWindSnapshot;
}

export interface FireIgnitionInput {
  readonly tileX: number;
  readonly tileY: number;
  readonly tick: number;
  readonly intensity?: number | undefined;
  readonly cause?: FireIgnitionCause | undefined;
  readonly buildingId?: number | null | undefined;
}

export interface FireUpdateContext {
  readonly tick: number;
  readonly rng: Rng;
  readonly terrain: Terrain;
  readonly costGrid: CostGrid;
  readonly markTileDirty?: (tileX: number, tileY: number) => void;
  readonly nodes: Pick<ResourceNodeRegistry, "getAtTile" | "remove">;
  readonly buildings: Pick<BuildingRegistry, "damageByFire" | "getAtTile" | "setStatus">;
  readonly notifications?: NotificationCenter | null;
}

export interface FireUpdateResult {
  readonly spread: readonly FireSnapshot[];
  readonly extinguished: readonly FireSnapshot[];
  readonly destroyedBuildings: readonly BuildingDemolishResult[];
}

export interface FireBucketResult {
  readonly fire: FireSnapshot | null;
  readonly extinguished: FireSnapshot | null;
}

export interface WaterAccessTile {
  readonly waterTileX: number;
  readonly waterTileY: number;
  readonly accessTileX: number;
  readonly accessTileY: number;
  readonly distance: number;
}

export const EMPTY_FIRE_STATE: FireStateSnapshot = {
  nextFireId: 1,
  activeFires: [],
  wind: { dx: 0, dy: -1, stableUntilTick: 0 },
};

const WIND_DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

const FOUR_WAY_NEIGHBORS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export class FireState {
  private nextFireId = 1;
  private readonly firesById = new Map<number, FireSnapshot>();
  private wind: FireWindSnapshot = { ...EMPTY_FIRE_STATE.wind };

  constructor(snapshot: FireStateSnapshot | null | undefined = EMPTY_FIRE_STATE) {
    this.restore(snapshot);
  }

  ignite(input: FireIgnitionInput): FireSnapshot | null {
    const tileX = normalizeU16(input.tileX);
    const tileY = normalizeU16(input.tileY);
    const tick = normalizeTick(input.tick);
    const intensity = clampIntensity(input.intensity ?? 6);
    if (intensity <= FIRE_MIN_INTENSITY) return null;

    const existing = this.getAtTile(tileX, tileY);
    if (existing) {
      const next: FireSnapshot = {
        ...existing,
        intensity: Math.max(existing.intensity, intensity),
        updatedTick: tick,
        buildingId: input.buildingId ?? existing.buildingId,
      };
      this.firesById.set(next.id, next);
      return { ...next };
    }

    const fire: FireSnapshot = {
      id: this.nextFireId++,
      tileX,
      tileY,
      intensity,
      startedTick: tick,
      updatedTick: tick,
      cause: normalizeIgnitionCause(input.cause),
      buildingId: input.buildingId ?? null,
    };
    this.firesById.set(fire.id, fire);
    return { ...fire };
  }

  update(context: FireUpdateContext): FireUpdateResult {
    const fires = this.active();
    if (fires.length === 0) {
      return { spread: [], extinguished: [], destroyedBuildings: [] };
    }

    const tick = normalizeTick(context.tick);
    this.ensureWind(tick, context.rng);

    const spread: FireSnapshot[] = [];
    const extinguished: FireSnapshot[] = [];
    const destroyedBuildings: BuildingDemolishResult[] = [];

    for (const fire of fires) {
      const current = this.firesById.get(fire.id);
      if (!current) continue;
      if (current.intensity <= FIRE_MIN_INTENSITY) {
        this.firesById.delete(current.id);
        extinguished.push(current);
        continue;
      }

      const damaged = this.applyTileDamage(current, context);
      if (damaged.destroyedBuildings.length > 0) {
        destroyedBuildings.push(...damaged.destroyedBuildings);
      }

      const grownIntensity =
        tick > current.startedTick && tick % 8 === 0
          ? clampIntensity(current.intensity + 1)
          : current.intensity;
      const refreshed: FireSnapshot = {
        ...current,
        intensity: grownIntensity,
        updatedTick: tick,
        buildingId: damaged.buildingId,
      };
      this.firesById.set(refreshed.id, refreshed);

      if (context.rng.chance(FIRE_SPREAD_CHANCE)) {
        const target = this.chooseSpreadTarget(refreshed, context, context.rng);
        if (target) {
          const ignited = this.ignite({
            tileX: target.tileX,
            tileY: target.tileY,
            tick,
            intensity: Math.max(1, refreshed.intensity - 2),
            cause: "spread",
            buildingId: target.buildingId,
          });
          if (ignited) spread.push(ignited);
        }
      }
    }

    return { spread, extinguished, destroyedBuildings };
  }

  applyBucket(fireId: number, tick: number, amount = FIRE_BUCKET_REDUCTION): FireBucketResult {
    const current = this.firesById.get(Math.max(0, Math.trunc(fireId)));
    if (!current) return { fire: null, extinguished: null };
    const normalizedTick = normalizeTick(tick);
    const reducedIntensity = clampIntensity(current.intensity - Math.max(1, Math.trunc(amount)));
    const nextIntensity =
      current.buildingId !== null &&
      normalizedTick - current.startedTick < FIRE_DAMAGE_INTERVAL_TICKS
        ? Math.max(1, reducedIntensity)
        : reducedIntensity;
    const next: FireSnapshot = {
      ...current,
      intensity: nextIntensity,
      updatedTick: normalizedTick,
    };
    if (nextIntensity <= FIRE_MIN_INTENSITY) {
      this.firesById.delete(current.id);
      return { fire: null, extinguished: next };
    }
    this.firesById.set(next.id, next);
    return { fire: { ...next }, extinguished: null };
  }

  get(fireId: number): FireSnapshot | null {
    const fire = this.firesById.get(Math.max(0, Math.trunc(fireId)));
    return fire ? { ...fire } : null;
  }

  getAtTile(tileX: number, tileY: number): FireSnapshot | null {
    const x = normalizeU16(tileX);
    const y = normalizeU16(tileY);
    for (const fire of this.active()) {
      if (fire.tileX === x && fire.tileY === y) return fire;
    }
    return null;
  }

  active(): FireSnapshot[] {
    return Array.from(this.firesById.values())
      .filter((fire) => fire.intensity > FIRE_MIN_INTENSITY)
      .sort(compareFires)
      .map((fire) => ({ ...fire }));
  }

  snapshot(): FireStateSnapshot {
    return {
      nextFireId: this.nextFireId,
      activeFires: this.active(),
      wind: { ...this.wind },
    };
  }

  restore(snapshot: FireStateSnapshot | null | undefined): void {
    const normalized = normalizeFireStateSnapshot(snapshot);
    this.firesById.clear();
    for (const fire of normalized.activeFires) this.firesById.set(fire.id, { ...fire });
    this.nextFireId = Math.max(
      normalized.nextFireId,
      normalized.activeFires.reduce((maxId, fire) => Math.max(maxId, fire.id), 0) + 1,
    );
    this.wind = { ...normalized.wind };
  }

  clear(): void {
    this.nextFireId = 1;
    this.firesById.clear();
    this.wind = { ...EMPTY_FIRE_STATE.wind };
  }

  findNearestWaterAccess(
    terrain: Terrain,
    costGrid: CostGrid,
    target: { readonly x: number; readonly y: number },
  ): WaterAccessTile | null {
    let best: WaterAccessTile | null = null;
    for (let tileY = 0; tileY < terrain.height; tileY += 1) {
      for (let tileX = 0; tileX < terrain.width; tileX += 1) {
        if (terrain.get(tileX, tileY) !== TILE_WATER) continue;
        for (const offset of FOUR_WAY_NEIGHBORS) {
          const accessTileX = tileX + (offset[0] ?? 0);
          const accessTileY = tileY + (offset[1] ?? 0);
          if (!costGrid.isWalkable(accessTileX, accessTileY)) continue;
          const distance = Math.abs(accessTileX - target.x) + Math.abs(accessTileY - target.y);
          const candidate = {
            waterTileX: tileX,
            waterTileY: tileY,
            accessTileX,
            accessTileY,
            distance,
          };
          if (!best || compareWaterAccess(candidate, best) < 0) best = candidate;
        }
      }
    }
    return best;
  }

  private ensureWind(tick: number, rng: Rng): void {
    if (tick < this.wind.stableUntilTick) return;
    const direction = WIND_DIRECTIONS[rng.range(0, WIND_DIRECTIONS.length - 1)] ?? [0, -1];
    this.wind = {
      dx: direction[0] ?? 0,
      dy: direction[1] ?? -1,
      stableUntilTick: tick + FIRE_WIND_STABLE_TICKS,
    };
  }

  private applyTileDamage(
    fire: FireSnapshot,
    context: FireUpdateContext,
  ): {
    readonly buildingId: number | null;
    readonly destroyedBuildings: readonly BuildingDemolishResult[];
  } {
    const destroyedBuildings: BuildingDemolishResult[] = [];
    const building = context.buildings.getAtTile(fire.tileX, fire.tileY);
    let buildingId = building?.id ?? fire.buildingId;
    if (
      building &&
      isFlammableBuilding(building) &&
      context.tick > fire.startedTick &&
      context.tick % FIRE_DAMAGE_INTERVAL_TICKS === 0
    ) {
      const damage = fireDamageForIntensity(fire.intensity);
      const result = context.buildings.damageByFire(building.id, damage);
      if (result?.destroyed) {
        destroyedBuildings.push(result.destroyed);
        buildingId = null;
      } else if (result?.building) {
        buildingId = result.building.id;
        context.buildings.setStatus(result.building.id, "burning");
      }
    }

    const node = context.nodes.getAtTile(fire.tileX, fire.tileY);
    if (node && isBurnableNodeKind(node.kind)) {
      context.nodes.remove(node.id);
      if (context.terrain.inBounds(fire.tileX, fire.tileY)) {
        const terrainId = context.terrain.get(fire.tileX, fire.tileY);
        if (terrainId === TILE_FOREST) {
          context.terrain.set(fire.tileX, fire.tileY, TILE_GRASS);
          context.markTileDirty?.(fire.tileX, fire.tileY);
          if (!building) {
            context.costGrid.setCostForSyntheticEdit(
              fire.tileX,
              fire.tileY,
              terrainCost(TILE_GRASS),
            );
          }
        }
      }
    }

    return { buildingId, destroyedBuildings };
  }

  private chooseSpreadTarget(
    fire: FireSnapshot,
    context: FireUpdateContext,
    rng: Rng,
  ): { readonly tileX: number; readonly tileY: number; readonly buildingId: number | null } | null {
    const candidates: {
      readonly tileX: number;
      readonly tileY: number;
      readonly buildingId: number | null;
      readonly weight: number;
    }[] = [];
    let totalWeight = 0;

    for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        if (offsetX === 0 && offsetY === 0) continue;
        const tileX = fire.tileX + offsetX;
        const tileY = fire.tileY + offsetY;
        if (!context.terrain.inBounds(tileX, tileY)) continue;
        if (this.getAtTile(tileX, tileY)) continue;
        const flammability = flammabilityAt(context, tileX, tileY);
        if (flammability <= 0) continue;
        const windAlignment = offsetX * this.wind.dx + offsetY * this.wind.dy;
        const windScale = windAlignment > 0 ? 4 : windAlignment === 0 ? 2 : 1;
        const weight = flammability * windScale;
        const building = context.buildings.getAtTile(tileX, tileY);
        candidates.push({ tileX, tileY, buildingId: building?.id ?? null, weight });
        totalWeight += weight;
      }
    }

    if (candidates.length === 0 || totalWeight <= 0) return null;
    let roll = rng.range(1, totalWeight);
    for (const candidate of candidates) {
      roll -= candidate.weight;
      if (roll <= 0) return candidate;
    }
    return candidates[candidates.length - 1] ?? null;
  }
}

export function createFireState(snapshot?: FireStateSnapshot | null): FireState {
  return new FireState(snapshot);
}

export function normalizeFireStateSnapshot(
  snapshot: FireStateSnapshot | null | undefined,
): FireStateSnapshot {
  if (!snapshot) return EMPTY_FIRE_STATE;
  const activeFires = [...(snapshot.activeFires ?? [])]
    .map(normalizeFireSnapshot)
    .filter((fire): fire is FireSnapshot => fire !== null)
    .sort(compareFires);
  const nextFireId = Math.max(
    normalizeU32(snapshot.nextFireId, 1),
    activeFires.reduce((maxId, fire) => Math.max(maxId, fire.id), 0) + 1,
  );
  return {
    nextFireId,
    activeFires,
    wind: normalizeWind(snapshot.wind),
  };
}

export function fireAlertMessage(
  fire: FireSnapshot,
  building: Pick<BuildingSnapshot, "id" | "name"> | null,
): string {
  if (building) return building.name + " #" + building.id + " is burning!";
  if (fire.cause === "lightning") return "Lightning sparked a fire at " + tileLabel(fire);
  if (fire.cause === "hearth") return "A hearth accident sparked a fire at " + tileLabel(fire);
  return "Fire sparked at " + tileLabel(fire);
}

export function fireOutMessage(fire: FireSnapshot): string {
  return "Fire at " + tileLabel(fire) + " is out";
}

function flammabilityAt(context: FireUpdateContext, tileX: number, tileY: number): number {
  if (context.terrain.get(tileX, tileY) === TILE_WATER) return 0;

  const building = context.buildings.getAtTile(tileX, tileY);
  if (building) return isFlammableBuilding(building) ? buildingFlammability(building) : 0;

  const node = context.nodes.getAtTile(tileX, tileY);
  if (node) {
    if (node.kind === "tree") return 6;
    if (node.kind === "sapling") return 4;
    if (node.kind === "berryBush" || node.kind === "herb") return 2;
  }

  const terrainId = context.terrain.get(tileX, tileY);
  if (terrainId === TILE_FOREST) return 4;
  if (terrainId === TILE_GRASS) return 1;
  return 0;
}

function isFlammableBuilding(building: Pick<BuildingSnapshot, "defId">): boolean {
  return !building.defId.includes("road");
}

function buildingFlammability(building: Pick<BuildingSnapshot, "defId" | "capacity">): number {
  if (building.capacity > 0 || building.defId.includes("cottage")) return 8;
  if (building.defId.includes("field")) return 3;
  return 6;
}

function isBurnableNodeKind(kind: string): boolean {
  return kind === "tree" || kind === "sapling" || kind === "berryBush" || kind === "herb";
}

function fireDamageForIntensity(intensity: number): number {
  return Math.max(1, Math.ceil(clampIntensity(intensity) / 4));
}

function compareFires(left: FireSnapshot, right: FireSnapshot): number {
  return left.id - right.id;
}

function compareWaterAccess(left: WaterAccessTile, right: WaterAccessTile): number {
  return (
    left.distance - right.distance ||
    left.accessTileY - right.accessTileY ||
    left.accessTileX - right.accessTileX ||
    left.waterTileY - right.waterTileY ||
    left.waterTileX - right.waterTileX
  );
}

function normalizeFireSnapshot(fire: FireSnapshot): FireSnapshot | null {
  const id = normalizeU32(fire.id, 0);
  const intensity = clampIntensity(fire.intensity);
  if (id <= 0 || intensity <= FIRE_MIN_INTENSITY) return null;
  return {
    id,
    tileX: normalizeU16(fire.tileX),
    tileY: normalizeU16(fire.tileY),
    intensity,
    startedTick: normalizeTick(fire.startedTick),
    updatedTick: normalizeTick(fire.updatedTick),
    cause: normalizeIgnitionCause(fire.cause),
    buildingId:
      fire.buildingId === null || fire.buildingId === undefined
        ? null
        : normalizeU32(fire.buildingId, 0) || null,
  };
}

function normalizeWind(wind: FireWindSnapshot | null | undefined): FireWindSnapshot {
  if (!wind) return { ...EMPTY_FIRE_STATE.wind };
  const dx = Math.max(-1, Math.min(1, Math.trunc(wind.dx)));
  const dy = Math.max(-1, Math.min(1, Math.trunc(wind.dy)));
  return {
    dx,
    dy: dx === 0 && dy === 0 ? -1 : dy,
    stableUntilTick: normalizeTick(wind.stableUntilTick),
  };
}

function normalizeIgnitionCause(value: unknown): FireIgnitionCause {
  return typeof value === "string" && FIRE_IGNITION_CAUSES.includes(value as FireIgnitionCause)
    ? (value as FireIgnitionCause)
    : "test";
}

function clampIntensity(value: number): number {
  if (!Number.isFinite(value)) return FIRE_MIN_INTENSITY;
  return Math.max(FIRE_MIN_INTENSITY, Math.min(FIRE_MAX_INTENSITY, Math.trunc(value)));
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}

function normalizeU16(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(0xffff, Math.max(0, Math.trunc(value)));
}

function normalizeU32(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(0xffffffff, Math.max(0, Math.trunc(value))) >>> 0;
}

function tileLabel(fire: Pick<FireSnapshot, "tileX" | "tileY">): string {
  return fire.tileX + "," + fire.tileY;
}
