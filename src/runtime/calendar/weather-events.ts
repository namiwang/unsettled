import type { Rng } from "../../engine/rng";
import { type BuildingSnapshot } from "../buildings";
import {
  calendarFromTick,
  type Season,
  seasonIndexForMonth,
  TICKS_PER_DAY,
  TICKS_PER_MONTH,
} from "../calendar";
import type { NotificationCenter, NotificationSeverity } from "../citizens/notifications";
import {
  createEventScheduler,
  type ScheduledEventSnapshot,
} from "../scheduler";
import { BUILDING_CROP_FIELD } from "../survival";

export const WEATHER_EVENT_KINDS = ["storm", "drought", "hail"] as const;
export type WeatherEventKind = (typeof WEATHER_EVENT_KINDS)[number];

export interface WeatherEventSnapshot {
  readonly id: number;
  readonly kind: WeatherEventKind;
  readonly startTick: number;
  readonly endTick: number;
  readonly seasonKey: number;
}

export interface WeatherCropDamageSnapshot {
  readonly buildingId: number;
  readonly yieldPercent: number;
}

export interface WeatherStateSnapshot {
  readonly scheduler: readonly ScheduledEventSnapshot[];
  readonly activeEvents: readonly WeatherEventSnapshot[];
  readonly cropDamage: readonly WeatherCropDamageSnapshot[];
  readonly lastRolledSeasonKey: number;
}

export interface WeatherEventUpdateResult {
  readonly activated: readonly WeatherEventSnapshot[];
  readonly ended: readonly WeatherEventSnapshot[];
}

export interface WeatherEventUpdateInput {
  readonly tick: number;
  readonly rng?: Rng;
  readonly rollSeed?: bigint;
  readonly notifications?: NotificationCenter | null;
  readonly cropBuildings?: readonly CropBuildingSnapshot[];
  readonly rollSeasonalEvents?: boolean;
}

export type CropBuildingSnapshot = Pick<
  BuildingSnapshot,
  "id" | "defId" | "cropPhase" | "deliveryTileX" | "deliveryTileY"
>;

export const WEATHER_EVENT_SCHEDULER_KIND = "weatherEvent";
export const STORM_DURATION_TICKS = TICKS_PER_DAY * 3;
export const HAIL_DURATION_TICKS = TICKS_PER_DAY;
export const DROUGHT_TEMPERATURE_MODIFIER_C = 5;
export const DROUGHT_CROP_YIELD_MULTIPLIER = 0.5;
export const HAIL_CROP_YIELD_PERCENT = 80;

const TICKS_PER_SEASON = TICKS_PER_MONTH * 3;
const MIN_WEATHER_CROP_YIELD_MULTIPLIER = 0.5;
const FIRST_AUTOMATIC_WEATHER_SEASON_KEY = 4;

const SEASONAL_WEATHER_CHANCES: Record<
  Season,
  readonly { readonly kind: WeatherEventKind; readonly probability: number }[]
> = {
  Spring: [
    { kind: "storm", probability: 0.1 },
    { kind: "drought", probability: 0.06 },
    { kind: "hail", probability: 0.08 },
  ],
  Summer: [
    { kind: "storm", probability: 0.08 },
    { kind: "drought", probability: 0.14 },
    { kind: "hail", probability: 0.08 },
  ],
  Autumn: [
    { kind: "storm", probability: 0.12 },
    { kind: "drought", probability: 0.08 },
    { kind: "hail", probability: 0.06 },
  ],
  Winter: [
    { kind: "storm", probability: 0.14 },
    { kind: "drought", probability: 0.03 },
    { kind: "hail", probability: 0.07 },
  ],
};

export const EMPTY_WEATHER_STATE: WeatherStateSnapshot = {
  scheduler: [],
  activeEvents: [],
  cropDamage: [],
  lastRolledSeasonKey: -1,
};

export class WeatherEventState {
  private scheduler = createEventScheduler();
  private activeEvents: WeatherEventSnapshot[] = [];
  private cropDamage = new Map<number, number>();
  private lastRolledSeasonKey = -1;

  constructor(snapshot: WeatherStateSnapshot | null | undefined = EMPTY_WEATHER_STATE) {
    this.restore(snapshot);
  }

  update(input: WeatherEventUpdateInput): WeatherEventUpdateResult {
    const tick = normalizeTick(input.tick);
    const ended = this.pruneExpired(tick);
    if (input.rollSeasonalEvents !== false && (input.rng || input.rollSeed !== undefined)) {
      this.rollSeason(tick, input.rng, input.rollSeed);
    }

    const activated: WeatherEventSnapshot[] = [];
    for (const due of this.scheduler.due(tick)) {
      const event = this.activate(due, input.cropBuildings ?? [], input.notifications ?? null);
      if (event) activated.push(event);
    }

    this.pruneCropDamage(input.cropBuildings);
    return { activated, ended };
  }

  scheduleEvent(kind: WeatherEventKind, targetTick: number): ScheduledEventSnapshot {
    return this.scheduler.schedule(WEATHER_EVENT_SCHEDULER_KIND, targetTick, kind);
  }

  getActiveEvents(tick: number | null = null): readonly WeatherEventSnapshot[] {
    const currentTick = tick === null ? null : normalizeTick(tick);
    return this.activeEvents
      .filter(
        (event) =>
          currentTick === null || (event.startTick <= currentTick && currentTick < event.endTick),
      )
      .sort(compareWeatherEvents)
      .map((event) => ({ ...event }));
  }

  isFishingBlocked(tick: number | null = null): boolean {
    return this.getActiveEvents(tick).some((event) => event.kind === "storm");
  }

  temperatureModifierC(tick: number | null = null): number {
    return this.getActiveEvents(tick).some((event) => event.kind === "drought")
      ? DROUGHT_TEMPERATURE_MODIFIER_C
      : 0;
  }

  cropYieldModifier(buildingId: number, tick: number | null = null): number {
    let modifier = 1;
    if (this.getActiveEvents(tick).some((event) => event.kind === "drought")) {
      modifier *= DROUGHT_CROP_YIELD_MULTIPLIER;
    }
    const hailPercent = this.cropDamage.get(Math.max(0, Math.trunc(buildingId)));
    if (hailPercent !== undefined) modifier *= hailPercent / 100;
    return Math.max(MIN_WEATHER_CROP_YIELD_MULTIPLIER, modifier);
  }

  clearCropDamage(buildingId: number): void {
    this.cropDamage.delete(Math.max(0, Math.trunc(buildingId)));
  }

  snapshot(): WeatherStateSnapshot {
    return {
      scheduler: this.scheduler.snapshot(),
      activeEvents: this.activeEvents.map((event) => ({ ...event })).sort(compareWeatherEvents),
      cropDamage: Array.from(this.cropDamage.entries())
        .map(([buildingId, yieldPercent]) => ({ buildingId, yieldPercent }))
        .sort((left, right) => left.buildingId - right.buildingId),
      lastRolledSeasonKey: this.lastRolledSeasonKey,
    };
  }

  restore(snapshot: WeatherStateSnapshot | null | undefined): void {
    const normalized = normalizeWeatherStateSnapshot(snapshot);
    this.scheduler = createEventScheduler(normalized.scheduler);
    this.activeEvents = normalized.activeEvents.map((event) => ({ ...event }));
    this.cropDamage = new Map(
      normalized.cropDamage.map((entry) => [entry.buildingId, entry.yieldPercent]),
    );
    this.lastRolledSeasonKey = normalized.lastRolledSeasonKey;
  }

  private rollSeason(tick: number, rng: Rng | undefined, rollSeed: bigint | undefined): void {
    const seasonKey = seasonKeyForTick(tick);
    if (seasonKey === this.lastRolledSeasonKey) return;
    this.lastRolledSeasonKey = seasonKey;
    if (seasonKey < FIRST_AUTOMATIC_WEATHER_SEASON_KEY) return;
    const season = calendarFromTick(tick).season;
    const kind = rng
      ? rollSeasonWeatherEvent(rng, season)
      : rollSeasonWeatherEventForSeed(rollSeed ?? 0n, seasonKey, season);
    if (kind) this.scheduleEvent(kind, tick);
  }

  private activate(
    scheduled: ScheduledEventSnapshot,
    cropBuildings: readonly CropBuildingSnapshot[],
    notifications: NotificationCenter | null,
  ): WeatherEventSnapshot | null {
    if (scheduled.kind !== WEATHER_EVENT_SCHEDULER_KIND) return null;
    const kind = normalizeWeatherEventKind(scheduled.payload);
    if (!kind) return null;
    const startTick = normalizeTick(scheduled.targetTick);
    const seasonKey = seasonKeyForTick(startTick);
    const event: WeatherEventSnapshot = {
      id: scheduled.id,
      kind,
      startTick,
      endTick: startTick + weatherEventDurationTicks(kind, startTick),
      seasonKey,
    };
    if (!this.activeEvents.some((active) => active.id === event.id)) {
      this.activeEvents = [...this.activeEvents, event].sort(compareWeatherEvents);
    }
    const damagedCrops = kind === "hail" ? this.damageStandingCrops(cropBuildings) : 0;
    emitWeatherNotification(notifications, event, damagedCrops, firstDamagedCrop(cropBuildings));
    return event;
  }

  private pruneExpired(tick: number): WeatherEventSnapshot[] {
    const ended = this.activeEvents.filter((event) => tick >= event.endTick);
    if (ended.length === 0) return [];
    this.activeEvents = this.activeEvents.filter((event) => tick < event.endTick);
    return ended.sort(compareWeatherEvents);
  }

  private damageStandingCrops(cropBuildings: readonly CropBuildingSnapshot[]): number {
    let damaged = 0;
    for (const building of cropBuildings) {
      if (!isStandingCropField(building)) continue;
      const current = this.cropDamage.get(building.id) ?? 100;
      const next = Math.min(current, HAIL_CROP_YIELD_PERCENT);
      if (next < current) damaged += 1;
      this.cropDamage.set(building.id, next);
    }
    return damaged;
  }

  private pruneCropDamage(cropBuildings: readonly CropBuildingSnapshot[] | undefined): void {
    if (!cropBuildings) return;
    const standing = new Set(
      cropBuildings.filter(isStandingCropField).map((building) => building.id),
    );
    for (const buildingId of Array.from(this.cropDamage.keys())) {
      if (!standing.has(buildingId)) this.cropDamage.delete(buildingId);
    }
  }
}

export function createWeatherEventState(
  snapshot: WeatherStateSnapshot | null | undefined = EMPTY_WEATHER_STATE,
): WeatherEventState {
  return new WeatherEventState(snapshot);
}

export function normalizeWeatherStateSnapshot(
  snapshot: WeatherStateSnapshot | null | undefined,
): WeatherStateSnapshot {
  if (!snapshot) return EMPTY_WEATHER_STATE;
  return {
    scheduler: [...(snapshot.scheduler ?? [])].map(normalizeScheduledEvent).sort(compareScheduled),
    activeEvents: [...(snapshot.activeEvents ?? [])]
      .map(normalizeWeatherEvent)
      .filter((event): event is WeatherEventSnapshot => event !== null)
      .sort(compareWeatherEvents),
    cropDamage: [...(snapshot.cropDamage ?? [])]
      .map(normalizeCropDamage)
      .filter((entry): entry is WeatherCropDamageSnapshot => entry !== null)
      .sort((left, right) => left.buildingId - right.buildingId),
    lastRolledSeasonKey: normalizeSignedInt(snapshot.lastRolledSeasonKey ?? -1),
  };
}

export function rollSeasonWeatherEvent(rng: Rng, season: Season): WeatherEventKind | null {
  return rollSeasonWeatherEventFromRoll(rng.nextFloat01(), season);
}

export function rollSeasonWeatherEventForSeed(
  seed: bigint,
  seasonKey: number,
  season: Season,
): WeatherEventKind | null {
  return rollSeasonWeatherEventFromRoll(seasonRoll01(seed, seasonKey), season);
}

function rollSeasonWeatherEventFromRoll(roll: number, season: Season): WeatherEventKind | null {
  let threshold = 0;
  for (const entry of SEASONAL_WEATHER_CHANCES[season]) {
    threshold += entry.probability;
    if (roll < threshold) return entry.kind;
  }
  return null;
}

export function seasonKeyForTick(tick: number): number {
  const calendar = calendarFromTick(tick);
  return (calendar.year - 1) * 4 + seasonIndexForMonth(calendar.month);
}

export function weatherEventDurationTicks(kind: WeatherEventKind, startTick: number): number {
  if (kind === "storm") return STORM_DURATION_TICKS;
  if (kind === "hail") return HAIL_DURATION_TICKS;
  const seasonKey = seasonKeyForTick(startTick);
  return Math.max(1, (seasonKey + 1) * TICKS_PER_SEASON - normalizeTick(startTick));
}

export function applyWeatherYield(count: number, modifier: number): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0) return 0;
  const modified = Math.floor(normalized * Math.max(0, modifier));
  return modified <= 0 ? 1 : modified;
}

export function weatherEventLabel(kind: WeatherEventKind): string {
  if (kind === "storm") return "Storm";
  if (kind === "drought") return "Drought";
  return "Hail";
}

export function weatherEventEffectSummary(kind: WeatherEventKind): string {
  if (kind === "storm") return "fishing halted";
  if (kind === "drought") return "crops yield 50%, warmer";
  return "standing crops -20%";
}

export function weatherEventsStatusText(
  events: readonly WeatherEventSnapshot[],
  tick: number,
): string | null {
  const active = events
    .filter((event) => event.startTick <= tick && tick < event.endTick)
    .sort(compareWeatherEvents);
  if (active.length === 0) return null;
  return active
    .map((event) => {
      const days = Math.max(1, Math.ceil((event.endTick - tick) / TICKS_PER_DAY));
      return `${weatherEventLabel(event.kind)} ${days}d`;
    })
    .join(" · ");
}

function emitWeatherNotification(
  notifications: NotificationCenter | null,
  event: WeatherEventSnapshot,
  damagedCrops: number,
  firstCrop: CropBuildingSnapshot | null,
): void {
  if (!notifications) return;
  notifications.emit({
    kind: "weather-event",
    eventKind: "weather-event",
    severity: weatherSeverity(event.kind),
    tick: event.startTick,
    tileX: firstCrop?.deliveryTileX ?? null,
    tileY: firstCrop?.deliveryTileY ?? null,
    message: weatherNotificationMessage(event.kind, damagedCrops),
  });
}

function weatherSeverity(kind: WeatherEventKind): NotificationSeverity {
  return kind === "drought" ? "orange" : "yellow";
}

function weatherNotificationMessage(kind: WeatherEventKind, damagedCrops: number): string {
  if (kind === "storm") return "Storm brings heavy rain; fishing is halted";
  if (kind === "drought") return "Drought settles in; crop yields are halved";
  if (damagedCrops > 0) {
    return (
      "Hail damaged " + damagedCrops + " crop field" + (damagedCrops === 1 ? "" : "s")
    );
  }
  return "Hail falls, but no standing crops are damaged";
}

function firstDamagedCrop(
  cropBuildings: readonly CropBuildingSnapshot[],
): CropBuildingSnapshot | null {
  return [...cropBuildings].filter(isStandingCropField).sort(compareCropBuildings)[0] ?? null;
}

function isStandingCropField(building: CropBuildingSnapshot): boolean {
  return (
    building.defId === BUILDING_CROP_FIELD &&
    (building.cropPhase === "planted" ||
      building.cropPhase === "growing" ||
      building.cropPhase === "harvestable")
  );
}

function normalizeWeatherEventKind(value: unknown): WeatherEventKind | null {
  return typeof value === "string" && WEATHER_EVENT_KINDS.includes(value as WeatherEventKind)
    ? (value as WeatherEventKind)
    : null;
}

function normalizeScheduledEvent(event: ScheduledEventSnapshot): ScheduledEventSnapshot {
  return {
    id: normalizeU32(event.id, 1),
    kind: typeof event.kind === "string" ? event.kind : WEATHER_EVENT_SCHEDULER_KIND,
    targetTick: normalizeTick(event.targetTick),
    payload: typeof event.payload === "string" ? event.payload : null,
  };
}

function normalizeWeatherEvent(event: WeatherEventSnapshot): WeatherEventSnapshot | null {
  const kind = normalizeWeatherEventKind(event.kind);
  if (!kind) return null;
  const startTick = normalizeTick(event.startTick);
  const endTick = Math.max(startTick + 1, normalizeTick(event.endTick));
  return {
    id: normalizeU32(event.id, 1),
    kind,
    startTick,
    endTick,
    seasonKey: normalizeSignedInt(event.seasonKey),
  };
}

function normalizeCropDamage(
  entry: WeatherCropDamageSnapshot,
): WeatherCropDamageSnapshot | null {
  const buildingId = normalizeU32(entry.buildingId, 0);
  if (buildingId <= 0) return null;
  return {
    buildingId,
    yieldPercent: Math.min(100, Math.max(1, Math.trunc(entry.yieldPercent))),
  };
}

function compareScheduled(left: ScheduledEventSnapshot, right: ScheduledEventSnapshot): number {
  return left.targetTick - right.targetTick || left.id - right.id;
}

function compareWeatherEvents(left: WeatherEventSnapshot, right: WeatherEventSnapshot): number {
  return left.startTick - right.startTick || left.id - right.id;
}

function compareCropBuildings(left: CropBuildingSnapshot, right: CropBuildingSnapshot): number {
  return left.id - right.id;
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}

function seasonRoll01(seed: bigint, seasonKey: number): number {
  const normalizedSeason = BigInt(Math.max(0, Math.trunc(seasonKey)) + 1);
  let value = BigInt.asUintN(64, seed ^ normalizedSeason * 0x9e3779b97f4a7c15n);
  value ^= value >> 30n;
  value = BigInt.asUintN(64, value * 0xbf58476d1ce4e5b9n);
  value ^= value >> 27n;
  value = BigInt.asUintN(64, value * 0x94d049bb133111ebn);
  value ^= value >> 31n;
  return Number((value >> 11n) & ((1n << 53n) - 1n)) / 2 ** 53;
}

function normalizeU32(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(0xffffffff, Math.max(0, Math.trunc(value))) >>> 0;
}

function normalizeSignedInt(value: number): number {
  if (!Number.isFinite(value)) return -1;
  return Math.trunc(value);
}
