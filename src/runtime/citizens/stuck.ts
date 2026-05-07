export interface StuckConfig {
  readonly thresholdTicks: number;
  readonly maxRepaths: number;
  readonly notificationDebounceTicks: number;
}

export const DEFAULT_STUCK_CONFIG: StuckConfig = {
  thresholdTicks: 8,
  maxRepaths: 3,
  notificationDebounceTicks: 60,
};

export function createStuckConfig(overrides: Partial<StuckConfig> = {}): StuckConfig {
  return { ...DEFAULT_STUCK_CONFIG, ...overrides };
}
