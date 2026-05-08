export interface ScheduledEventSnapshot {
  readonly id: number;
  readonly kind: string;
  readonly targetTick: number;
  readonly payload: string | null;
}

export class EventScheduler {
  private nextEventId = 1;
  private readonly events = new Map<number, ScheduledEventSnapshot>();

  schedule(
    kind: string,
    targetTick: number,
    payload: string | null = null,
  ): ScheduledEventSnapshot {
    const event: ScheduledEventSnapshot = {
      id: this.nextEventId++,
      kind,
      targetTick: Math.max(0, Math.trunc(targetTick)),
      payload,
    };
    this.events.set(event.id, event);
    return event;
  }

  has(kind: string): boolean {
    for (const event of this.events.values()) {
      if (event.kind === kind) return true;
    }
    return false;
  }

  due(tick: number): ScheduledEventSnapshot[] {
    const currentTick = Math.max(0, Math.trunc(tick));
    const due = this.snapshot().filter((event) => event.targetTick <= currentTick);
    for (const event of due) this.events.delete(event.id);
    return due;
  }

  snapshot(): ScheduledEventSnapshot[] {
    return Array.from(this.events.values()).sort(
      (left, right) => left.targetTick - right.targetTick || left.id - right.id,
    );
  }

  restore(events: readonly ScheduledEventSnapshot[]): void {
    this.events.clear();
    let maxEventId = 0;
    for (const event of [...events].sort((left, right) => left.id - right.id)) {
      const restored: ScheduledEventSnapshot = {
        id: Math.max(1, Math.trunc(event.id)) >>> 0,
        kind: event.kind,
        targetTick: Math.max(0, Math.trunc(event.targetTick)),
        payload: event.payload ?? null,
      };
      this.events.set(restored.id, restored);
      maxEventId = Math.max(maxEventId, restored.id);
    }
    this.nextEventId = maxEventId + 1;
  }
}

export function createEventScheduler(
  events: readonly ScheduledEventSnapshot[] = [],
): EventScheduler {
  const scheduler = new EventScheduler();
  scheduler.restore(events);
  return scheduler;
}
