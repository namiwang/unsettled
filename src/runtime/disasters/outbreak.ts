import { TICKS_PER_DAY } from "../calendar";
import { createEventScheduler, type ScheduledEventSnapshot } from "../scheduler";

export const OUTBREAK_EVENT_SCHEDULER_KIND = "diseaseOutbreak";
export const OUTBREAK_DURATION_TICKS = TICKS_PER_DAY * 30;
export const OUTBREAK_CONTAGION_RADIUS_MULTIPLIER = 2;
export const OUTBREAK_CONTAGION_PULSE_TICKS = TICKS_PER_DAY;
export const OUTBREAK_CONTAGION_PROBABILITY = 0.2;

export interface OutbreakEventSnapshot {
  readonly id: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly sourceCitizenId: number | null;
}

export interface OutbreakStateSnapshot {
  readonly scheduler: readonly ScheduledEventSnapshot[];
  readonly activeOutbreaks: readonly OutbreakEventSnapshot[];
  readonly lastActivatedTick: number | null;
}

export interface OutbreakUpdateResult {
  readonly activated: readonly OutbreakEventSnapshot[];
  readonly ended: readonly OutbreakEventSnapshot[];
}

export interface OutbreakStatusSnapshot {
  readonly active: boolean;
  readonly activeCount: number;
  readonly scheduledCount: number;
  readonly startTick: number | null;
  readonly endTick: number | null;
  readonly daysRemaining: number;
  readonly contagionRadiusMultiplier: number;
  readonly lastActivatedTick: number | null;
}

export const EMPTY_OUTBREAK_STATE: OutbreakStateSnapshot = {
  scheduler: [],
  activeOutbreaks: [],
  lastActivatedTick: null,
};

export class OutbreakState {
  private scheduler = createEventScheduler();
  private activeOutbreaks: OutbreakEventSnapshot[] = [];
  private lastActivatedTick: number | null = null;

  constructor(snapshot: OutbreakStateSnapshot | null | undefined = EMPTY_OUTBREAK_STATE) {
    this.restore(snapshot);
  }

  scheduleOutbreak(
    targetTick: number,
    sourceCitizenId: number | null = null,
  ): ScheduledEventSnapshot {
    return this.scheduler.schedule(
      OUTBREAK_EVENT_SCHEDULER_KIND,
      targetTick,
      sourceCitizenId === null ? null : String(normalizeU32(sourceCitizenId, 0)),
    );
  }

  update(tick: number): OutbreakUpdateResult {
    const currentTick = normalizeTick(tick);
    const ended = this.pruneExpired(currentTick);
    const activated: OutbreakEventSnapshot[] = [];
    for (const scheduled of this.scheduler.due(currentTick)) {
      const event = this.activate(scheduled);
      if (event) activated.push(event);
    }
    return { activated, ended };
  }

  isActive(tick: number): boolean {
    const currentTick = normalizeTick(tick);
    return this.activeOutbreaks.some(
      (event) => event.startTick <= currentTick && currentTick < event.endTick,
    );
  }

  active(tick: number | null = null): readonly OutbreakEventSnapshot[] {
    const currentTick = tick === null ? null : normalizeTick(tick);
    return this.activeOutbreaks
      .filter(
        (event) =>
          currentTick === null || (event.startTick <= currentTick && currentTick < event.endTick),
      )
      .sort(compareOutbreakEvents)
      .map((event) => ({ ...event }));
  }

  status(tick: number): OutbreakStatusSnapshot {
    const currentTick = normalizeTick(tick);
    const active = this.active(currentTick);
    const first = active[0] ?? null;
    const lastEndTick = active.reduce((max, event) => Math.max(max, event.endTick), 0);
    return {
      active: active.length > 0,
      activeCount: active.length,
      scheduledCount: this.scheduler.snapshot().length,
      startTick: first?.startTick ?? null,
      endTick: active.length > 0 ? lastEndTick : null,
      daysRemaining:
        active.length > 0 ? Math.max(1, Math.ceil((lastEndTick - currentTick) / TICKS_PER_DAY)) : 0,
      contagionRadiusMultiplier: active.length > 0 ? OUTBREAK_CONTAGION_RADIUS_MULTIPLIER : 1,
      lastActivatedTick: this.lastActivatedTick,
    };
  }

  snapshot(): OutbreakStateSnapshot {
    return {
      scheduler: this.scheduler.snapshot(),
      activeOutbreaks: this.activeOutbreaks
        .map((event) => ({ ...event }))
        .sort(compareOutbreakEvents),
      lastActivatedTick: this.lastActivatedTick,
    };
  }

  restore(snapshot: OutbreakStateSnapshot | null | undefined): void {
    const normalized = normalizeOutbreakStateSnapshot(snapshot);
    this.scheduler = createEventScheduler(normalized.scheduler);
    this.activeOutbreaks = normalized.activeOutbreaks.map((event) => ({ ...event }));
    this.lastActivatedTick = normalized.lastActivatedTick;
  }

  clear(): void {
    this.scheduler = createEventScheduler();
    this.activeOutbreaks = [];
    this.lastActivatedTick = null;
  }

  private activate(scheduled: ScheduledEventSnapshot): OutbreakEventSnapshot | null {
    if (scheduled.kind !== OUTBREAK_EVENT_SCHEDULER_KIND) return null;
    if (this.activeOutbreaks.some((event) => event.id === scheduled.id)) return null;
    const startTick = normalizeTick(scheduled.targetTick);
    const event: OutbreakEventSnapshot = {
      id: normalizeU32(scheduled.id, 1),
      startTick,
      endTick: startTick + OUTBREAK_DURATION_TICKS,
      sourceCitizenId: parseSourceCitizenId(scheduled.payload),
    };
    this.activeOutbreaks = [...this.activeOutbreaks, event].sort(compareOutbreakEvents);
    this.lastActivatedTick = startTick;
    return { ...event };
  }

  private pruneExpired(tick: number): OutbreakEventSnapshot[] {
    const ended = this.activeOutbreaks.filter((event) => tick >= event.endTick);
    if (ended.length === 0) return [];
    this.activeOutbreaks = this.activeOutbreaks.filter((event) => tick < event.endTick);
    return ended.sort(compareOutbreakEvents);
  }
}

export function createOutbreakState(
  snapshot: OutbreakStateSnapshot | null | undefined = EMPTY_OUTBREAK_STATE,
): OutbreakState {
  return new OutbreakState(snapshot);
}

export function normalizeOutbreakStateSnapshot(
  snapshot: OutbreakStateSnapshot | null | undefined,
): OutbreakStateSnapshot {
  if (!snapshot) return EMPTY_OUTBREAK_STATE;
  return {
    scheduler: [...(snapshot.scheduler ?? [])].map(normalizeScheduledEvent).sort(compareScheduled),
    activeOutbreaks: [...(snapshot.activeOutbreaks ?? [])]
      .map(normalizeOutbreakEvent)
      .filter((event): event is OutbreakEventSnapshot => event !== null)
      .sort(compareOutbreakEvents),
    lastActivatedTick:
      snapshot.lastActivatedTick === null || snapshot.lastActivatedTick === undefined
        ? null
        : normalizeTick(snapshot.lastActivatedTick),
  };
}

export function outbreakStatusText(status: OutbreakStatusSnapshot): string | null {
  if (!status.active) return null;
  return "Disease outbreak " + Math.max(1, status.daysRemaining) + "d";
}

function normalizeScheduledEvent(event: ScheduledEventSnapshot): ScheduledEventSnapshot {
  return {
    id: normalizeU32(event.id, 1),
    kind: typeof event.kind === "string" ? event.kind : OUTBREAK_EVENT_SCHEDULER_KIND,
    targetTick: normalizeTick(event.targetTick),
    payload: typeof event.payload === "string" ? event.payload : null,
  };
}

function normalizeOutbreakEvent(event: OutbreakEventSnapshot): OutbreakEventSnapshot | null {
  const id = normalizeU32(event.id, 0);
  if (id <= 0) return null;
  const startTick = normalizeTick(event.startTick);
  const endTick = Math.max(startTick + 1, normalizeTick(event.endTick));
  return {
    id,
    startTick,
    endTick,
    sourceCitizenId:
      event.sourceCitizenId === null || event.sourceCitizenId === undefined
        ? null
        : normalizeU32(event.sourceCitizenId, 0) || null,
  };
}

function parseSourceCitizenId(payload: string | null): number | null {
  if (payload === null || payload.length === 0) return null;
  const parsed = Number(payload);
  const normalized = normalizeU32(parsed, 0);
  return normalized <= 0 ? null : normalized;
}

function compareScheduled(left: ScheduledEventSnapshot, right: ScheduledEventSnapshot): number {
  return left.targetTick - right.targetTick || left.id - right.id;
}

function compareOutbreakEvents(
  left: OutbreakEventSnapshot,
  right: OutbreakEventSnapshot,
): number {
  return left.startTick - right.startTick || left.id - right.id;
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}

function normalizeU32(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(0xffffffff, Math.max(0, Math.trunc(value))) >>> 0;
}
