import type { LifeStage } from "../citizens";
import type { ToolWorkState } from "../citizens/tools";
import { happinessYieldModifier } from "../happiness";

export function workYieldModifier(
  lifeStage: LifeStage,
  toolState: ToolWorkState = "notRequired",
  sick = false,
  happiness: number | null = null,
  educated = false,
): number {
  if (lifeStage === "child" || lifeStage === "dead") return 0;
  const ageModifier = lifeStage === "elder" ? 0.6 : 1;
  const toolModifier = toolState === "missingTool" ? 0.5 : 1;
  const sicknessModifier = sick ? 0.5 : 1;
  const happinessModifier = happiness === null ? 1 : happinessYieldModifier(happiness);
  const educationModifier = educated ? 1.1 : 1;
  return ageModifier * toolModifier * sicknessModifier * happinessModifier * educationModifier;
}

export function applyWorkYield(
  count: number,
  lifeStage: LifeStage,
  toolState: ToolWorkState = "notRequired",
  sick = false,
  happiness: number | null = null,
  educated = false,
): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0) return 0;
  const modified = Math.floor(
    normalized * workYieldModifier(lifeStage, toolState, sick, happiness, educated),
  );
  return modified <= 0 ? 0 : Math.max(1, modified);
}