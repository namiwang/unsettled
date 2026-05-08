import { TICKS_PER_DAY } from "../../../runtime/calendar";

export const DEFAULT_DAY_CYCLE_TICKS_PER_DAY = TICKS_PER_DAY;

export interface SunDirection {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DayCycleSample {
  readonly tick: number;
  readonly ticksPerDay: number;
  readonly tickOfDay: number;
  readonly progress: number;
  readonly azimuthRadians: number;
  readonly elevationRadians: number;
  readonly direction: SunDirection;
  readonly daylight: number;
  readonly dawnDusk: number;
  readonly intensity: number;
  readonly ambientIntensity: number;
  readonly sunColor: string;
  readonly ambientColor: string;
  readonly skyColor: string;
}

export interface DayCycleInput {
  readonly tick: number;
  readonly ticksPerDay?: number;
}

const TWO_PI = Math.PI * 2;
const MIN_ELEVATION_RADIANS = -0.22;
const MAX_ELEVATION_RADIANS = 1.08;

export function sampleDayCycle(input: DayCycleInput): DayCycleSample {
  const ticksPerDay = normalizeTicksPerDay(input.ticksPerDay);
  const tick = normalizeTick(input.tick);
  const tickOfDay = positiveModulo(tick, ticksPerDay);
  const progress = tickOfDay / ticksPerDay;
  const daylight = smoothstep(0, 1, (1 - Math.cos(progress * TWO_PI)) / 2);
  const dawnDusk = dawnDuskCurve(daylight);
  const elevationRadians =
    MIN_ELEVATION_RADIANS + (MAX_ELEVATION_RADIANS - MIN_ELEVATION_RADIANS) * daylight;
  const azimuthRadians = progress * TWO_PI + Math.PI * 0.25;
  const direction = normalizeDirection({
    x: Math.sin(azimuthRadians) * Math.cos(elevationRadians),
    y: Math.sin(elevationRadians),
    z: Math.cos(azimuthRadians) * Math.cos(elevationRadians),
  });

  return {
    tick,
    ticksPerDay,
    tickOfDay,
    progress,
    azimuthRadians,
    elevationRadians,
    direction,
    daylight,
    dawnDusk,
    intensity: clamp(0.16 + daylight * 1.05 + dawnDusk * 0.16, 0.12, 1.35),
    ambientIntensity: clamp(0.32 + daylight * 0.44 + dawnDusk * 0.08, 0.28, 0.9),
    sunColor: dayCycleSunColor(daylight, dawnDusk),
    ambientColor: dayCycleAmbientColor(daylight, dawnDusk),
    skyColor: dayCycleSkyColor(daylight, dawnDusk),
  };
}

function normalizeTicksPerDay(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_DAY_CYCLE_TICKS_PER_DAY;
  return Math.max(1, Math.trunc(value));
}

function normalizeTick(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, value);
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function dawnDuskCurve(daylight: number): number {
  return clamp(1 - Math.abs(daylight - 0.23) / 0.18, 0, 1);
}

function normalizeDirection(direction: SunDirection): SunDirection {
  const length = Math.hypot(direction.x, direction.y, direction.z);
  if (length <= 0) return { x: 0, y: 1, z: 0 };
  return {
    x: direction.x / length,
    y: direction.y / length,
    z: direction.z / length,
  };
}

function dayCycleSunColor(daylight: number, dawnDusk: number): string {
  if (daylight < 0.08) return "#7284b0";
  return blendHexColors("#fff5cf", "#ff9f63", dawnDusk * 0.55);
}

function dayCycleAmbientColor(daylight: number, dawnDusk: number): string {
  const day = blendHexColors("#44536f", "#e8f0ff", daylight);
  return blendHexColors(day, "#ffbf86", dawnDusk * 0.25);
}

function dayCycleSkyColor(daylight: number, dawnDusk: number): string {
  const day = blendHexColors("#131a28", "#b9d9f2", daylight);
  return blendHexColors(day, "#f0a06f", dawnDusk * 0.35);
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function blendHexColors(leftHex: string, rightHex: string, amount: number): string {
  const left = parseHexColor(leftHex);
  const right = parseHexColor(rightHex);
  const t = clamp(amount, 0, 1);
  return rgbToHex({
    r: left.r + (right.r - left.r) * t,
    g: left.g + (right.g - left.g) * t,
    b: left.b + (right.b - left.b) * t,
  });
}

function parseHexColor(hex: string): {
  readonly r: number;
  readonly g: number;
  readonly b: number;
} {
  const normalized = hex.startsWith("#") ? hex.slice(1) : hex;
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return { r: 1, g: 0, b: 1 };
  const value = Number.parseInt(normalized, 16);
  return {
    r: ((value >> 16) & 0xff) / 0xff,
    g: ((value >> 8) & 0xff) / 0xff,
    b: (value & 0xff) / 0xff,
  };
}

function rgbToHex(color: { readonly r: number; readonly g: number; readonly b: number }): string {
  const r = Math.round(clamp(color.r, 0, 1) * 0xff);
  const g = Math.round(clamp(color.g, 0, 1) * 0xff);
  const b = Math.round(clamp(color.b, 0, 1) * 0xff);
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function toHexByte(value: number): string {
  return value.toString(16).padStart(2, "0");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
