import type { LifeStage } from "../citizens";
import type { ToolWorkState } from "../citizens/tools";

export function workYieldModifier(
  lifeStage: LifeStage,
  toolState: ToolWorkState = "notRequired",
  sick = false,
): number {
  if (lifeStage === "child" || lifeStage === "dead") return 0;
  const ageModifier = lifeStage === "elder" ? 0.6 : 1;
  const toolModifier = toolState === "missingTool" ? 0.5 : 1;
  const sicknessModifier = sick ? 0.5 : 1;
  return ageModifier * toolModifier * sicknessModifier;
}

export function applyWorkYield(
  count: number,
  lifeStage: LifeStage,
  toolState: ToolWorkState = "notRequired",
  sick = false,
): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0) return 0;
  const modified = Math.floor(normalized * workYieldModifier(lifeStage, toolState, sick));
  return modified <= 0 ? 0 : Math.max(1, modified);
}