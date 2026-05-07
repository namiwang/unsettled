import type { LifeStage } from "../citizens";

export function workYieldModifier(lifeStage: LifeStage): number {
  if (lifeStage === "child" || lifeStage === "dead") return 0;
  if (lifeStage === "elder") return 0.6;
  return 1;
}

export function applyWorkYield(count: number, lifeStage: LifeStage): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0) return 0;
  const modified = Math.floor(normalized * workYieldModifier(lifeStage));
  return modified <= 0 ? 0 : Math.max(1, modified);
}