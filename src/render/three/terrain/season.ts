import { terrainColor } from "../../colors";

export type SeasonIndex = 0 | 1 | 2 | 3;

export const SEASON_NAMES: readonly ["spring", "summer", "fall", "winter"] = [
  "spring",
  "summer",
  "fall",
  "winter",
];

const SEASON_TINTS: readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
] = [
  [1, 1, 1],
  [1.06, 1.04, 0.95],
  [1.14, 0.82, 0.58],
  [0.72, 0.82, 1.08],
];

const SEASON_INDEX_BY_NAME = new Map<string, SeasonIndex>([
  ["spring", 0],
  ["summer", 1],
  ["autumn", 2],
  ["fall", 2],
  ["winter", 3],
]);

export function normalizeSeasonIndex(value: unknown): SeasonIndex {
  if (typeof value === "number" && Number.isFinite(value)) {
    const index = Math.trunc(value);
    if (index >= 0 && index <= 3) return index as SeasonIndex;
  }
  if (typeof value === "string") {
    const named = SEASON_INDEX_BY_NAME.get(value.trim().toLowerCase());
    if (named !== undefined) return named;
    const numeric = Number.parseInt(value, 10);
    if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 3) return numeric as SeasonIndex;
  }
  return 0;
}

export function terrainColorForSeason(
  terrainId: number,
  season: SeasonIndex,
): readonly [number, number, number] {
  return applySeasonTint(parseHexColor(terrainColor(terrainId)), season);
}

export function applySeasonTint(
  color: readonly [number, number, number],
  season: SeasonIndex,
): readonly [number, number, number] {
  const tint = SEASON_TINTS[season];
  return [
    clamp01(color[0] * (tint[0] ?? 1)),
    clamp01(color[1] * (tint[1] ?? 1)),
    clamp01(color[2] * (tint[2] ?? 1)),
  ];
}

export function writeTerrainColor(
  target: Float32Array,
  offset: number,
  terrainId: number,
  season: SeasonIndex,
): void {
  const color = terrainColorForSeason(terrainId, season);
  target[offset] = color[0];
  target[offset + 1] = color[1];
  target[offset + 2] = color[2];
}

function parseHexColor(hex: string): readonly [number, number, number] {
  const normalized = hex.startsWith("#") ? hex.slice(1) : hex;
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return [1, 0, 1];
  const value = Number.parseInt(normalized, 16);
  return [
    ((value >> 16) & 0xff) / 0xff,
    ((value >> 8) & 0xff) / 0xff,
    (value & 0xff) / 0xff,
  ];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
