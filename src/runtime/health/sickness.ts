import type { Rng } from "../../engine/rng";
import { TICKS_PER_DAY } from "../calendar";
import {
  COLD_MAX,
  COLD_SHIVER_THRESHOLD,
  HUNGER_MAX,
  HUNGRY_THRESHOLD,
} from "../citizens/needs";

export const SICKNESS_DURATION_DAYS = 30;
export const SICKNESS_DURATION_TICKS = SICKNESS_DURATION_DAYS * TICKS_PER_DAY;
export const MAX_COLD_HUNGER_SICKNESS_PROBABILITY = 0.02;
export const CONTAGION_RADIUS_TILES = 4;
export const CONTAGION_PROBABILITY = 0.005;

export interface MutableSicknessState {
  sick: boolean;
  sickStart: number | null;
  sickDurationTicks: number;
  treatedAt: number | null;
  treatmentsReceived: number;
}

export interface SicknessRiskInput {
  readonly hunger: number;
  readonly cold: number;
  readonly nearSick?: boolean;
  readonly contagionProbability?: number;
}

export function sicknessProbability(input: SicknessRiskInput): number {
  const hungerRisk = normalizeRisk(input.hunger, HUNGRY_THRESHOLD, HUNGER_MAX);
  const coldRisk = normalizeRisk(input.cold, COLD_SHIVER_THRESHOLD, COLD_MAX);
  const coldHunger =
    ((hungerRisk + coldRisk) / 2) * MAX_COLD_HUNGER_SICKNESS_PROBABILITY;
  const contagion = input.nearSick
    ? clampProbability(input.contagionProbability ?? CONTAGION_PROBABILITY)
    : 0;
  return Math.min(1, Math.max(0, coldHunger + contagion));
}

export function shouldBecomeSick(input: SicknessRiskInput, rng: Rng): boolean {
  const probability = sicknessProbability(input);
  if (probability <= 0) return false;
  return rng.chance(probability);
}

export function startSickness(
  state: MutableSicknessState,
  tick: number,
  durationTicks = SICKNESS_DURATION_TICKS,
): boolean {
  if (state.sick) return false;
  state.sick = true;
  state.sickStart = Math.max(0, Math.trunc(tick));
  state.sickDurationTicks = Math.max(1, Math.trunc(durationTicks));
  state.treatedAt = null;
  state.treatmentsReceived = 0;
  return true;
}

export function applyTreatment(state: MutableSicknessState, tick: number): boolean {
  if (!state.sick || state.sickStart === null) return false;
  const normalizedTick = Math.max(0, Math.trunc(tick));
  const elapsed = Math.max(0, normalizedTick - state.sickStart);
  const remaining = Math.max(0, state.sickDurationTicks - elapsed);
  if (remaining <= 0) {
    clearSickness(state);
    return false;
  }
  state.sickDurationTicks = elapsed + Math.max(1, Math.ceil(remaining * 0.5));
  state.treatedAt = normalizedTick;
  state.treatmentsReceived = Math.min(0xff, Math.max(0, state.treatmentsReceived) + 1);
  return true;
}

export function recoverExpiredSickness(state: MutableSicknessState, tick: number): boolean {
  if (!state.sick || state.sickStart === null) return false;
  if (Math.max(0, Math.trunc(tick)) - state.sickStart < state.sickDurationTicks) return false;
  clearSickness(state);
  return true;
}

export function sickTicksRemaining(state: MutableSicknessState, tick: number): number {
  if (!state.sick || state.sickStart === null) return 0;
  const elapsed = Math.max(0, Math.trunc(tick) - state.sickStart);
  return Math.max(0, state.sickDurationTicks - elapsed);
}

export function clearSickness(state: MutableSicknessState): void {
  state.sick = false;
  state.sickStart = null;
  state.sickDurationTicks = 0;
  state.treatedAt = null;
  state.treatmentsReceived = 0;
}

function normalizeRisk(value: number, threshold: number, max: number): number {
  if (!Number.isFinite(value) || value < threshold) return 0;
  return Math.min(1, Math.max(0, (value - threshold) / Math.max(1, max - threshold)));
}

function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
