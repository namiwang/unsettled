import { useCallback, useEffect, useRef, useState } from "react";

import { t } from "../../i18n";
import type { SimRuntime } from "../../runtime/sim";
import { Icon } from "../shell/Icon";
import type { TutorialChapter } from "./tutorialMachine";
import {
  advanceStep,
  currentChapter,
  currentStep,
  isGoalMet,
  loadTutorialState,
  saveTutorialState,
  skipTutorial,
  type TutorialState,
} from "./tutorialMachine";

interface TutorialOverlayProps {
  readonly chapters: readonly TutorialChapter[];
  readonly runtime: SimRuntime | null;
  readonly onComplete: () => void;
  readonly onSkip: () => void;
}

const POLL_MS = 500;

export function TutorialOverlay({
  chapters,
  runtime,
  onComplete,
  onSkip,
}: TutorialOverlayProps) {
  const [state, setState] = useState<TutorialState>(() => loadTutorialState());
  const skipBtnRef = useRef<HTMLButtonElement | null>(null);

  // Persist state changes
  useEffect(() => {
    saveTutorialState(state);
    if (state.completed) onComplete();
    if (state.skipped) onSkip();
  }, [state, onComplete, onSkip]);

  // Poll goal completion
  useEffect(() => {
    if (!runtime || state.completed || state.skipped) return undefined;
    const step = currentStep(chapters, state);
    if (!step) return undefined;

    const check = () => {
      const ctx = buildGoalContext(runtime);
      if (isGoalMet(step.goal, ctx)) {
        setState((prev) => advanceStep(chapters, prev));
      }
    };

    const interval = window.setInterval(check, POLL_MS);
    return () => window.clearInterval(interval);
  }, [runtime, state, chapters]);

  // Focus skip button when overlay appears
  useEffect(() => {
    if (!state.completed && !state.skipped) {
      skipBtnRef.current?.focus();
    }
  }, [state.completed, state.skipped]);

  // Callbacks must be defined before any conditional returns (rules of hooks)
  const handleNext = useCallback(() => {
    setState((prev) => advanceStep(chapters, prev));
  }, [chapters]);

  const handleSkip = useCallback(() => {
    setState((prev) => skipTutorial(prev));
  }, []);

  if (state.completed || state.skipped) return null;

  const chapter = currentChapter(chapters, state);
  const step = currentStep(chapters, state);
  if (!chapter || !step) return null;

  const chapterNum = state.chapterIndex + 1;
  const totalChapters = chapters.length;
  const stepNum = state.stepIndex + 1;
  const totalSteps = chapter.steps.length;

  return (
    <aside
      className="tutorial-overlay"
      role="complementary"
      aria-label={t("tutorial.chapter", { n: chapterNum, total: totalChapters })}
      aria-live="polite"
    >
      <div className="tutorial-overlay__card">
        <header className="tutorial-overlay__head">
          <span className="tutorial-overlay__chapter">
            <Icon name="home" label={t("tutorial.chapter", { n: chapterNum, total: totalChapters })} />
            {chapter.title}
          </span>
          <span className="tutorial-overlay__progress">
            {stepNum}/{totalSteps}
          </span>
        </header>
        <p className="tutorial-overlay__prompt">{step.prompt}</p>
        <div className="tutorial-overlay__actions">
          <button
            type="button"
            ref={skipBtnRef}
            className="tutorial-overlay__skip"
            onClick={handleSkip}
          >
            {t("tutorial.skip")}
          </button>
          {step.goal.type === "manual" && (
            <button
              type="button"
              className="tutorial-overlay__next"
              onClick={handleNext}
            >
              {t("tutorial.next")}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

/** Resets tutorial state so it can be replayed from the main menu. */
export { INITIAL_TUTORIAL_STATE,resetTutorialState } from "./tutorialMachine";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildGoalContext(runtime: SimRuntime) {
  const buildings = runtime.sim.getBuildings?.() ?? [];
  const placedBuildingDefIds = buildings.map((b: { defId: string }) => b.defId);
  const completedBuildingDefIds = buildings
    .filter((b: { state: string }) => b.state === "built")
    .map((b: { defId: string }) => b.defId);

  // Approximate resource counts from event log / global stock
  const resourceCounts = new Map<string, number>();
  try {
    const limits = runtime.sim.getResourceLimits?.() ?? [];
    for (const entry of limits) {
      resourceCounts.set(entry.resourceId, entry.total);
    }
  } catch {
    // ignore — goal will just not pass yet
  }

  const tick = runtime.getTick?.() ?? 0;
  const TICKS_PER_MONTH = 60 * 7 * 4; // matches calendar constants
  const monthsElapsed = Math.floor(tick / TICKS_PER_MONTH);

  return {
    placedBuildingDefIds,
    completedBuildingDefIds,
    resourceCounts,
    monthsElapsed,
  };
}
