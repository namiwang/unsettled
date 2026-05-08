import { describe, expect, it } from "vitest";

import {
  advanceStep,
  currentChapter,
  currentStep,
  INITIAL_TUTORIAL_STATE,
  isGoalMet,
  skipTutorial,
  type TutorialChapter,
} from "../../src/ui/Tutorial/tutorialMachine";

const CHAPTERS: readonly TutorialChapter[] = [
  {
    id: "cottage",
    title: "Welcome",
    steps: [
      {
        id: "place_cottage",
        prompt: "Place a cottage",
        goal: { type: "buildingPlaced", defId: "building.timber_cottage" },
      },
      {
        id: "cottage_built",
        prompt: "Good job",
        goal: { type: "buildingComplete", defId: "building.timber_cottage" },
      },
    ],
  },
  {
    id: "food",
    title: "Food",
    steps: [
      {
        id: "place_forager",
        prompt: "Place a forager",
        goal: { type: "buildingPlaced", defId: "building.forager" },
      },
    ],
  },
  {
    id: "winter",
    title: "Winter",
    steps: [
      {
        id: "survive",
        prompt: "Survive winter",
        goal: { type: "surviveMonths", months: 3 },
      },
    ],
  },
];

describe("tutorial state machine — initial state", () => {
  it("starts at chapter 0, step 0", () => {
    expect(INITIAL_TUTORIAL_STATE.chapterIndex).toBe(0);
    expect(INITIAL_TUTORIAL_STATE.stepIndex).toBe(0);
    expect(INITIAL_TUTORIAL_STATE.completed).toBe(false);
    expect(INITIAL_TUTORIAL_STATE.skipped).toBe(false);
  });
});

describe("tutorial state machine — currentStep / currentChapter", () => {
  it("returns the first step initially", () => {
    const step = currentStep(CHAPTERS, INITIAL_TUTORIAL_STATE);
    expect(step?.id).toBe("place_cottage");
  });

  it("returns the first chapter initially", () => {
    const chapter = currentChapter(CHAPTERS, INITIAL_TUTORIAL_STATE);
    expect(chapter?.id).toBe("cottage");
  });

  it("returns null when completed", () => {
    const state = { ...INITIAL_TUTORIAL_STATE, completed: true };
    expect(currentStep(CHAPTERS, state)).toBeNull();
    expect(currentChapter(CHAPTERS, state)).toBeNull();
  });

  it("returns null when skipped", () => {
    const state = { ...INITIAL_TUTORIAL_STATE, skipped: true };
    expect(currentStep(CHAPTERS, state)).toBeNull();
  });
});

describe("tutorial state machine — advanceStep", () => {
  it("advances to next step within chapter", () => {
    const next = advanceStep(CHAPTERS, INITIAL_TUTORIAL_STATE);
    expect(next.chapterIndex).toBe(0);
    expect(next.stepIndex).toBe(1);
    expect(next.completed).toBe(false);
  });

  it("advances to next chapter when all steps done", () => {
    const atLastStep = { ...INITIAL_TUTORIAL_STATE, stepIndex: 1 };
    const next = advanceStep(CHAPTERS, atLastStep);
    expect(next.chapterIndex).toBe(1);
    expect(next.stepIndex).toBe(0);
  });

  it("marks completed when all chapters done", () => {
    // Last step of last chapter
    const atEnd = {
      ...INITIAL_TUTORIAL_STATE,
      chapterIndex: 2,
      stepIndex: 0,
    };
    const next = advanceStep(CHAPTERS, atEnd);
    expect(next.completed).toBe(true);
  });

  it("is a no-op when already completed", () => {
    const completed = { ...INITIAL_TUTORIAL_STATE, completed: true };
    const next = advanceStep(CHAPTERS, completed);
    expect(next).toEqual(completed);
  });
});

describe("tutorial state machine — skipTutorial", () => {
  it("marks skipped", () => {
    const skipped = skipTutorial(INITIAL_TUTORIAL_STATE);
    expect(skipped.skipped).toBe(true);
    expect(skipped.completed).toBe(false);
  });
});

describe("tutorial state machine — isGoalMet", () => {
  const baseCtx = {
    placedBuildingDefIds: [] as string[],
    completedBuildingDefIds: [] as string[],
    resourceCounts: new Map<string, number>(),
    monthsElapsed: 0,
  };

  it("buildingPlaced: true when defId in placed list", () => {
    const ctx = { ...baseCtx, placedBuildingDefIds: ["building.timber_cottage"] };
    expect(isGoalMet({ type: "buildingPlaced", defId: "building.timber_cottage" }, ctx)).toBe(true);
  });

  it("buildingPlaced: false when not placed", () => {
    expect(isGoalMet({ type: "buildingPlaced", defId: "building.timber_cottage" }, baseCtx)).toBe(false);
  });

  it("buildingComplete: true when in completed list", () => {
    const ctx = { ...baseCtx, completedBuildingDefIds: ["building.timber_cottage"] };
    expect(isGoalMet({ type: "buildingComplete", defId: "building.timber_cottage" }, ctx)).toBe(true);
  });

  it("resourceCount: true when above minimum", () => {
    const ctx = { ...baseCtx, resourceCounts: new Map([["resource.berry", 30]]) };
    expect(isGoalMet({ type: "resourceCount", resourceId: "resource.berry", minimum: 20 }, ctx)).toBe(true);
  });

  it("resourceCount: false when below minimum", () => {
    const ctx = { ...baseCtx, resourceCounts: new Map([["resource.berry", 5]]) };
    expect(isGoalMet({ type: "resourceCount", resourceId: "resource.berry", minimum: 20 }, ctx)).toBe(false);
  });

  it("surviveMonths: true when months elapsed", () => {
    const ctx = { ...baseCtx, monthsElapsed: 5 };
    expect(isGoalMet({ type: "surviveMonths", months: 3 }, ctx)).toBe(true);
  });

  it("surviveMonths: false when not enough months", () => {
    const ctx = { ...baseCtx, monthsElapsed: 1 };
    expect(isGoalMet({ type: "surviveMonths", months: 3 }, ctx)).toBe(false);
  });

  it("manual: always false", () => {
    expect(isGoalMet({ type: "manual" }, baseCtx)).toBe(false);
  });
});
