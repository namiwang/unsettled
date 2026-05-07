import type { Rng } from "../../engine/rng";
import { TICKS_PER_YEAR } from "../calendar";
import type { Identity, LifeStage } from "./identity";

export const CHILD_AGE_YEARS = 2;
export const ELDER_AGE_YEARS = 12;
export const BASE_LIFESPAN_YEARS = 15;
export const LIFESPAN_VARIANCE_YEARS = 3;

export function bornAtForAge(ageYears: number, tick: number): number {
  const ageTicks = Math.max(0, Math.round(normalizeAge(ageYears) * TICKS_PER_YEAR));
  return Math.trunc(tick) - ageTicks;
}

export function ageYearsAtTick(bornAt: number, tick: number): number {
  return Math.max(0, (Math.trunc(tick) - Math.trunc(bornAt)) / TICKS_PER_YEAR);
}

export function lifeStageAtTick(bornAt: number, tick: number): Exclude<LifeStage, "dead"> {
  const ageTicks = Math.max(0, Math.trunc(tick) - Math.trunc(bornAt));
  if (ageTicks < CHILD_AGE_YEARS * TICKS_PER_YEAR) return "child";
  if (ageTicks < ELDER_AGE_YEARS * TICKS_PER_YEAR) return "adult";
  return "elder";
}

export function rollLifespanYears(rng: Rng): number {
  return BASE_LIFESPAN_YEARS + rng.range(-LIFESPAN_VARIANCE_YEARS, LIFESPAN_VARIANCE_YEARS);
}

export function ensureLifecycleMetadata(identity: Identity, tick: number, rng: Rng): void {
  if (identity.bornAt === null) identity.bornAt = bornAtForAge(identity.ageYears, tick);
  if (identity.lifespanYears === null) identity.lifespanYears = rollLifespanYears(rng);
}

export function recomputeAge(identity: Identity, tick: number): void {
  if (identity.bornAt === null) return;
  identity.ageYears = ageYearsAtTick(identity.bornAt, tick);
  if (identity.lifeStage !== "dead") {
    const nextStage = lifeStageAtTick(identity.bornAt, tick);
    identity.lifeStage = nextStage;
    if (nextStage !== "child") identity.followCitizenId = null;
  }
}

function normalizeAge(ageYears: number): number {
  if (!Number.isFinite(ageYears)) return CHILD_AGE_YEARS;
  return Math.max(0, ageYears);
}