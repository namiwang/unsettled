import { TICKS_PER_DAY } from "../calendar";

export const DIET_WINDOW_DAYS = 90;
export const DIET_WINDOW_TICKS = DIET_WINDOW_DAYS * TICKS_PER_DAY;
export const NUTRITION_GROUPS = ["Protein", "Fruit", "Vegetable", "Grain"] as const;
export type NutritionGroup = (typeof NUTRITION_GROUPS)[number];

export interface DietEntrySnapshot {
  readonly tick: number;
  readonly group: NutritionGroup;
}

export function isNutritionGroup(value: string | null | undefined): value is NutritionGroup {
  return NUTRITION_GROUPS.includes(value as NutritionGroup);
}

export function normalizeDietHistory(
  entries: readonly DietEntrySnapshot[] | null | undefined,
  tick = Number.POSITIVE_INFINITY,
): DietEntrySnapshot[] {
  const minTick = Number.isFinite(tick) ? Math.max(0, Math.trunc(tick) - DIET_WINDOW_TICKS) : 0;
  return (entries ?? [])
    .map((entry) => ({ tick: Math.max(0, Math.trunc(entry.tick)), group: entry.group }))
    .filter((entry) => isNutritionGroup(entry.group) && entry.tick >= minTick)
    .sort((left, right) => left.tick - right.tick || left.group.localeCompare(right.group));
}

export function recordDietEntry(
  entries: readonly DietEntrySnapshot[],
  tick: number,
  group: NutritionGroup,
): DietEntrySnapshot[] {
  return normalizeDietHistory([...entries, { tick: Math.max(0, Math.trunc(tick)), group }], tick);
}

export function dietGroupsSince(
  entries: readonly DietEntrySnapshot[],
  tick: number,
): readonly NutritionGroup[] {
  const groups = new Set<NutritionGroup>();
  for (const entry of normalizeDietHistory(entries, tick)) groups.add(entry.group);
  return NUTRITION_GROUPS.filter((group) => groups.has(group));
}

export function missingDietGroups(
  entries: readonly DietEntrySnapshot[],
  tick: number,
): readonly NutritionGroup[] {
  const consumed = new Set(dietGroupsSince(entries, tick));
  return NUTRITION_GROUPS.filter((group) => !consumed.has(group));
}

export function foodVarietyBonus(groupCount: number): number {
  const normalized = Math.max(0, Math.trunc(groupCount));
  if (normalized >= 4) return 3;
  if (normalized >= 3) return 2;
  if (normalized >= 2) return 1;
  return 0;
}
