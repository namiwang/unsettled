export type CitizenNotificationKind = "agent-stuck" | "path-failed" | "hungry" | "starving" | "homeless" | "cold";

export interface CitizenNotification {
  readonly kind: CitizenNotificationKind;
  readonly citizenId: number | null;
  readonly tick: number;
  readonly message: string;
}

export class NotificationCenter {
  private readonly notifications: CitizenNotification[] = [];

  emit(notification: CitizenNotification): void {
    this.notifications.push(notification);
    if (this.notifications.length > 24) this.notifications.shift();
  }

  latest(): CitizenNotification | null {
    return this.notifications[this.notifications.length - 1] ?? null;
  }

  all(): readonly CitizenNotification[] {
    return this.notifications;
  }

  clear(): void {
    this.notifications.length = 0;
  }
}
