import { TICKS_PER_MONTH, TICKS_PER_YEAR } from "../calendar";

export interface EnvironmentSnapshot {
  readonly temperatureC: number;
  readonly tileHeatC: number;
  readonly coldWarningEmitted: boolean;
}

const MONTH_TEMPERATURES = [8, 11, 14, 16, 19, 22, 12, 7, 2, 0, -2, -12] as const;

export function temperatureAtTick(tick: number): number {
  const normalizedTick = normalizeTick(tick);
  const tickOfYear = normalizedTick % TICKS_PER_YEAR;
  const monthIndex = Math.trunc(tickOfYear / TICKS_PER_MONTH);
  const tickOfMonth = tickOfYear % TICKS_PER_MONTH;
  const current = MONTH_TEMPERATURES[monthIndex] ?? MONTH_TEMPERATURES[0];
  const next = MONTH_TEMPERATURES[(monthIndex + 1) % MONTH_TEMPERATURES.length] ?? current;
  const progress = tickOfMonth / TICKS_PER_MONTH;
  return roundToTenth(current + (next - current) * progress);
}

export function tileHeatAtTick(
  tick: number,
  _tileX: number,
  _tileY: number,
): number {
  return temperatureAtTick(tick);
}

export function environmentFromTick(
  tick: number,
  coldWarningEmitted = false,
): EnvironmentSnapshot {
  const temperatureC = temperatureAtTick(tick);
  return {
    temperatureC,
    tileHeatC: temperatureC,
    coldWarningEmitted,
  };
}

export function firstTickBelowTemperatureC(thresholdC: number): number | null {
  for (let tick = 0; tick < TICKS_PER_YEAR; tick++) {
    if (temperatureAtTick(tick) < thresholdC) return tick;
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
