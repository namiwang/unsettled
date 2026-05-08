import { normalizeSeasonIndex, type SeasonIndex } from "../terrain/season";

export type SeasonMoodTarget = "building" | "tree" | "resource" | "citizen";

export interface RgbMultiplier {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface SeasonMood {
  readonly season: SeasonIndex;
  readonly name: "spring" | "summer" | "autumn" | "winter";
  readonly ambientColor: string;
  readonly sunColor: string;
  readonly skyTint: string;
  readonly ambientIntensity: number;
  readonly sunIntensity: number;
  readonly materialTints: Readonly<Record<SeasonMoodTarget, RgbMultiplier>>;
}

export const MATERIAL_MOOD_TARGETS: readonly SeasonMoodTarget[] = [
  "building",
  "tree",
  "resource",
  "citizen",
];

export const SEASON_MOOD_LUT: readonly [SeasonMood, SeasonMood, SeasonMood, SeasonMood] = [
  {
    season: 0,
    name: "spring",
    ambientColor: "#edf9e7",
    sunColor: "#fff0c7",
    skyTint: "#dff4ff",
    ambientIntensity: 1,
    sunIntensity: 1,
    materialTints: {
      building: { r: 1.02, g: 1.03, b: 0.98 },
      tree: { r: 0.94, g: 1.12, b: 0.88 },
      resource: { r: 0.98, g: 1.08, b: 0.95 },
      citizen: { r: 1, g: 1.02, b: 1 },
    },
  },
  {
    season: 1,
    name: "summer",
    ambientColor: "#fff2cf",
    sunColor: "#ffe2a6",
    skyTint: "#cfeeff",
    ambientIntensity: 1.04,
    sunIntensity: 1.07,
    materialTints: {
      building: { r: 1.06, g: 1.02, b: 0.9 },
      tree: { r: 1.02, g: 1.08, b: 0.82 },
      resource: { r: 1.05, g: 1.02, b: 0.88 },
      citizen: { r: 1.04, g: 1, b: 0.93 },
    },
  },
  {
    season: 2,
    name: "autumn",
    ambientColor: "#ffd9af",
    sunColor: "#ffbf75",
    skyTint: "#f4cfb0",
    ambientIntensity: 0.98,
    sunIntensity: 0.96,
    materialTints: {
      building: { r: 1.1, g: 0.91, b: 0.78 },
      tree: { r: 1.18, g: 0.78, b: 0.48 },
      resource: { r: 1.12, g: 0.86, b: 0.66 },
      citizen: { r: 1.05, g: 0.94, b: 0.88 },
    },
  },
  {
    season: 3,
    name: "winter",
    ambientColor: "#dbe8ff",
    sunColor: "#dceaff",
    skyTint: "#d9e7ff",
    ambientIntensity: 0.92,
    sunIntensity: 0.84,
    materialTints: {
      building: { r: 0.86, g: 0.93, b: 1.12 },
      tree: { r: 0.74, g: 0.88, b: 1.1 },
      resource: { r: 0.82, g: 0.9, b: 1.08 },
      citizen: { r: 0.86, g: 0.92, b: 1.08 },
    },
  },
];

export const DEFAULT_SEASON_MOOD = SEASON_MOOD_LUT[0];

export function seasonMoodForSeason(value: unknown): SeasonMood {
  return SEASON_MOOD_LUT[normalizeSeasonIndex(value)] ?? DEFAULT_SEASON_MOOD;
}

export function tintHexColorForMood(
  hex: string,
  mood: SeasonMood,
  target: SeasonMoodTarget,
): string {
  return multiplyHexColor(hex, mood.materialTints[target]);
}

export function multiplyHexColor(hex: string, multiplier: RgbMultiplier): string {
  const color = parseHexColor(hex);
  return rgbToHex({
    r: color.r * multiplier.r,
    g: color.g * multiplier.g,
    b: color.b * multiplier.b,
  });
}

export function blendHexColors(leftHex: string, rightHex: string, amount: number): string {
  const left = parseHexColor(leftHex);
  const right = parseHexColor(rightHex);
  const t = clamp01(amount);
  return rgbToHex({
    r: left.r + (right.r - left.r) * t,
    g: left.g + (right.g - left.g) * t,
    b: left.b + (right.b - left.b) * t,
  });
}

export function parseHexColor(hex: string): {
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
  const r = Math.round(clamp01(color.r) * 0xff);
  const g = Math.round(clamp01(color.g) * 0xff);
  const b = Math.round(clamp01(color.b) * 0xff);
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function toHexByte(value: number): string {
  return value.toString(16).padStart(2, "0");
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
