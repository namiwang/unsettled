import { TICKS_PER_MONTH, TICKS_PER_YEAR } from "../calendar";

export interface EnvironmentSnapshot {
  readonly temperatureC: number;
  readonly tileHeatC: number;
  readonly coldWarningEmitted: boolean;
}

export const CLIMATE_REGIONS = ["temperate", "maritime", "continental", "alpine"] as const;
export type ClimateRegion = (typeof CLIMATE_REGIONS)[number];
export const DEFAULT_CLIMATE_REGION: ClimateRegion = "temperate";

type MonthlyTemperatureAnchors = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

const MONTH_TEMPERATURES: Record<ClimateRegion, MonthlyTemperatureAnchors> = {
  temperate: [8, 11, 14, 16, 19, 22, 12, 7, 2, 0, -2, -12],
  maritime: [6, 7, 9, 12, 15, 18, 16, 13, 10, 7, 4, 2],
  continental: [2, 7, 13, 18, 24, 28, 15, 7, 1, -5, -12, -18],
  alpine: [0, 3, 6, 9, 12, 15, 7, 2, -3, -8, -12, -16],
};

export function isClimateRegion(value: unknown): value is ClimateRegion {
  return typeof value === "string" && (CLIMATE_REGIONS as readonly string[]).includes(value);
}

export function normalizeClimateRegion(value: unknown): ClimateRegion {
  return isClimateRegion(value) ? value : DEFAULT_CLIMATE_REGION;
}

export function monthlyTemperatureAnchors(
  region: ClimateRegion = DEFAULT_CLIMATE_REGION,
): MonthlyTemperatureAnchors {
  return MONTH_TEMPERATURES[region];
}

export function temperatureAtTick(
  tick: number,
  region: ClimateRegion = DEFAULT_CLIMATE_REGION,
): number {
  const anchors = monthlyTemperatureAnchors(region);
  const normalizedTick = normalizeTick(tick);
  const tickOfYear = normalizedTick % TICKS_PER_YEAR;
  const monthIndex = Math.trunc(tickOfYear / TICKS_PER_MONTH);
  const tickOfMonth = tickOfYear % TICKS_PER_MONTH;
  const current = anchors[monthIndex] ?? anchors[0];
  const next = anchors[(monthIndex + 1) % anchors.length] ?? current;
  const progress = tickOfMonth / TICKS_PER_MONTH;
  return roundToTenth(current + (next - current) * progress);
}

export function tileHeatAtTick(
  tick: number,
  _tileX: number,
  _tileY: number,
  region: ClimateRegion = DEFAULT_CLIMATE_REGION,
): number {
  return temperatureAtTick(tick, region);
}

export function environmentFromTick(
  tick: number,
  coldWarningEmitted = false,
  region: ClimateRegion = DEFAULT_CLIMATE_REGION,
): EnvironmentSnapshot {
  const temperatureC = temperatureAtTick(tick, region);
  return {
    temperatureC,
    tileHeatC: temperatureC,
    coldWarningEmitted,
  };
}

export function firstTickBelowTemperatureC(
  thresholdC: number,
  region: ClimateRegion = DEFAULT_CLIMATE_REGION,
): number | null {
  for (let tick = 0; tick < TICKS_PER_YEAR; tick++) {
    if (temperatureAtTick(tick, region) < thresholdC) return tick;
  }
  return null;
}

export function formatTemperatureC(temperatureC: number): string {
  return `${Math.round(temperatureC)}°C`;
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}
