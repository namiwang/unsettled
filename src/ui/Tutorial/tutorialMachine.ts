/**
 * Tutorial state machine — Phase 6.1
 *
 * Tracks progress through the 3-chapter tutorial without any sim coupling.
 * Goals are evaluated externally and injected via advanceIfGoalMet().
 * The machine is purely client-side React state; it never modifies the sim.
 */

export interface TutorialStep {
  readonly id: string;
  readonly prompt: string;
  readonly goal: TutorialGoal;
}

export interface TutorialChapter {
  readonly id: string;
  readonly title: string;
  readonly steps: readonly TutorialStep[];
}

export type TutorialGoal =
  | { readonly type: "buildingPlaced"; readonly defId: string }
  | { readonly type: "buildingComplete"; readonly defId: string }
  | { readonly type: "resourceCount"; readonly resourceId: string; readonly minimum: number }
  | { readonly type: "surviveMonths"; readonly months: number }
  | { readonly type: "manual" };

export interface TutorialState {
  readonly chapterIndex: number;
  readonly stepIndex: number;
  readonly completed: boolean;
  readonly skipped: boolean;
}

export const INITIAL_TUTORIAL_STATE: TutorialState = {
  chapterIndex: 0,
  stepIndex: 0,
  completed: false,
  skipped: false,
};

export function currentStep(
  chapters: readonly TutorialChapter[],
  state: TutorialState,
): TutorialStep | null {
  if (state.completed || state.skipped) return null;
  const chapter = chapters[state.chapterIndex];
  if (!chapter) return null;
  return chapter.steps[state.stepIndex] ?? null;
}

export function currentChapter(
  chapters: readonly TutorialChapter[],
  state: TutorialState,
): TutorialChapter | null {
  if (state.completed || state.skipped) return null;
  return chapters[state.chapterIndex] ?? null;
}

export function advanceStep(
  chapters: readonly TutorialChapter[],
  state: TutorialState,
): TutorialState {
  if (state.completed || state.skipped) return state;
  const chapter = chapters[state.chapterIndex];
  if (!chapter) return { ...state, completed: true };

  const nextStepIndex = state.stepIndex + 1;
  if (nextStepIndex < chapter.steps.length) {
    return { ...state, stepIndex: nextStepIndex };
  }

  // Move to next chapter
  const nextChapterIndex = state.chapterIndex + 1;
  if (nextChapterIndex < chapters.length) {
    return { ...state, chapterIndex: nextChapterIndex, stepIndex: 0 };
  }

  return { ...state, completed: true };
}

export function skipTutorial(state: TutorialState): TutorialState {
  return { ...state, skipped: true };
}

/**
 * Evaluate whether a goal has been met given observable sim state.
 * Returns true if the goal condition passes and the step should advance.
 */
export interface GoalCheckContext {
  /** IDs of buildings placed (any state). */
  readonly placedBuildingDefIds: readonly string[];
  /** IDs of buildings fully built (state === 'built'). */
  readonly completedBuildingDefIds: readonly string[];
  /** Resource counts by resourceId. */
  readonly resourceCounts: ReadonlyMap<string, number>;
  /** Number of game months elapsed since sim start. */
  readonly monthsElapsed: number;
}

export function isGoalMet(goal: TutorialGoal, ctx: GoalCheckContext): boolean {
  switch (goal.type) {
    case "buildingPlaced":
      return ctx.placedBuildingDefIds.includes(goal.defId);
    case "buildingComplete":
      return ctx.completedBuildingDefIds.includes(goal.defId);
    case "resourceCount":
      return (ctx.resourceCounts.get(goal.resourceId) ?? 0) >= goal.minimum;
    case "surviveMonths":
      return ctx.monthsElapsed >= goal.months;
    case "manual":
      return false;
  }
}

/** Persistence key for tutorial state in localStorage. */
export const TUTORIAL_STATE_KEY = "unsettled:tutorial";

export function loadTutorialState(): TutorialState {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(TUTORIAL_STATE_KEY) : null;
    if (!raw) return INITIAL_TUTORIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<TutorialState>;
    return {
      chapterIndex: parsed.chapterIndex ?? 0,
      stepIndex: parsed.stepIndex ?? 0,
      completed: parsed.completed ?? false,
      skipped: parsed.skipped ?? false,
    };
  } catch {
    return INITIAL_TUTORIAL_STATE;
  }
}

export function saveTutorialState(state: TutorialState): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(TUTORIAL_STATE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore
  }
}

export function resetTutorialState(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(TUTORIAL_STATE_KEY);
    }
  } catch {
    // ignore
  }
}
