import type { SurvivalEventKind, WarningKind } from "../survival";

export type CitizenNotificationKind =
  | "agent-stuck"
  | "path-failed"
  | "hungry"
  | "starving"
  | "homeless"
  | "cold"
  | "low-food"
  | "low-fuel"
  | "idle-workers"
  | "blocked-storage"
  | "no-fuel"
  | "season-change"
  | "building-complete"
  | "sapling-matured"
  | "citizen-spawned"
  | "citizen-died"
  | "housing-full"
  | "wedding"
  | "pregnancy"
  | "birth"
  | "merchant-arrived"
  | "merchant-left"
  | "trade-complete"
  | "trade-failed"
  | "sick"
  | "no-herbs"
  | "weather-event"
  | "fire"
  | "tornado"
  | "flood"
  | "outbreak"
  | "quarantine";

export type NotificationSeverity = "info" | "yellow" | "orange" | "red";

export interface CitizenNotification {
  readonly id: number;
  readonly kind: CitizenNotificationKind;
  readonly eventKind: SurvivalEventKind | "system";
  readonly warningKind: WarningKind | null;
  readonly severity: NotificationSeverity;
  readonly citizenId: number | null;
  readonly buildingId: number | null;
  readonly fireId?: number | null | undefined;
  readonly tileX: number | null;
  readonly tileY: number | null;
  readonly tick: number;
  readonly message: string;
}

export interface NotificationInput {
  readonly kind: CitizenNotificationKind;
  readonly citizenId?: number | null;
  readonly buildingId?: number | null;
  readonly fireId?: number | null | undefined;
  readonly tileX?: number | null;
  readonly tileY?: number | null;
  readonly tick: number;
  readonly message: string;
  readonly eventKind?: SurvivalEventKind | "system";
  readonly warningKind?: WarningKind | null;
  readonly severity?: NotificationSeverity;
}

export interface NotificationSnoozeSnapshot {
  readonly warningKind: WarningKind;
  readonly untilDay: number;
}

const MAX_NOTIFICATIONS = 200;

export class NotificationCenter {
  private nextNotificationId = 1;
  private readonly notifications: CitizenNotification[] = [];
  private readonly snoozedWarnings = new Map<WarningKind, number>();

  emit(input: NotificationInput): CitizenNotification {
    const notification: CitizenNotification = {
      id: this.nextNotificationId++,
      kind: input.kind,
      eventKind: input.eventKind ?? (input.warningKind ? "warning" : "system"),
      warningKind: input.warningKind ?? null,
      severity: input.severity ?? severityForKind(input.kind),
      citizenId: input.citizenId ?? null,
      buildingId: input.buildingId ?? null,
      fireId: input.fireId ?? null,
      tileX: input.tileX ?? null,
      tileY: input.tileY ?? null,
      tick: input.tick,
      message: input.message,
    };
    this.notifications.push(notification);
    if (this.notifications.length > MAX_NOTIFICATIONS) this.notifications.shift();
    return notification;
  }

  emitWarning(
    input: Omit<NotificationInput, "eventKind" | "warningKind"> & {
      readonly warningKind: WarningKind;
    },
    day: number,
  ): CitizenNotification | null {
    if (this.isSnoozed(input.warningKind, day)) return null;
    return this.emit({
      ...input,
      kind: input.warningKind,
      eventKind: "warning",
      warningKind: input.warningKind,
    });
  }

  latest(): CitizenNotification | null {
    return this.notifications[this.notifications.length - 1] ?? null;
  }

  all(): readonly CitizenNotification[] {
    return this.notifications;
  }

  warnings(): readonly CitizenNotification[] {
    return this.notifications.filter((notification) => notification.warningKind !== null);
  }

  snooze(warningKind: WarningKind, currentDay: number, days: number): void {
    this.snoozedWarnings.set(warningKind, currentDay + Math.max(0, Math.trunc(days)));
  }

  isSnoozed(warningKind: WarningKind, currentDay: number): boolean {
    return (this.snoozedWarnings.get(warningKind) ?? -1) > currentDay;
  }

  snoozes(): readonly NotificationSnoozeSnapshot[] {
    return Array.from(this.snoozedWarnings.entries())
      .map(([warningKind, untilDay]) => ({ warningKind, untilDay }))
      .sort((left, right) => left.warningKind.localeCompare(right.warningKind));
  }

  restore(
    notifications: readonly CitizenNotification[],
    snoozes: readonly NotificationSnoozeSnapshot[] = [],
  ): void {
    this.clear();
    let maxId = 0;
    for (const notification of [...notifications]
      .sort((left, right) => left.id - right.id)
      .slice(-MAX_NOTIFICATIONS)) {
      this.notifications.push({
        ...notification,
        buildingId: notification.buildingId ?? null,
        fireId: notification.fireId ?? null,
        tileX: notification.tileX ?? null,
        tileY: notification.tileY ?? null,
      });
      maxId = Math.max(maxId, notification.id);
    }
    for (const snooze of snoozes) this.snoozedWarnings.set(snooze.warningKind, snooze.untilDay);
    this.nextNotificationId = maxId + 1;
  }

  clear(): void {
    this.notifications.length = 0;
    this.snoozedWarnings.clear();
    this.nextNotificationId = 1;
  }
}

function severityForKind(kind: CitizenNotificationKind): NotificationSeverity {
  switch (kind) {
    case "starving":
    case "no-fuel":
    case "citizen-died":
    case "low-food":
    case "fire":
    case "tornado":
      return "red";
    case "low-fuel":
    case "homeless":
    case "housing-full":
    case "blocked-storage":
    case "no-herbs":
      return "orange";
    case "hungry":
    case "idle-workers":
    case "cold":
    case "agent-stuck":
    case "path-failed":
    case "weather-event":
    case "flood":
    case "quarantine":
      return "yellow";
    case "outbreak":
      return "orange";
    default:
      return "info";
  }
}
