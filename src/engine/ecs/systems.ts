import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

/**
 * The kit's `UpdatePriority` taxonomy — see notes/tech/runtime/simulation.md
 * (tick phases). Lower `updateOrder` runs first; values are spaced so later
 * phases can insert systems between them without re-numbering.
 */
export const PHASE_FIRST = 100;
export const PHASE_SECOND = 200;
export const PHASE_THIRD = 300;
export const PHASE_FOURTH = 400;

/** records system execution order for tests and the dev panel. */
export interface PhaseTrace {
  steps: string[];
  ticks: number;
}

export function createPhaseTrace(): PhaseTrace {
  return { steps: [], ticks: 0 };
}

/**
 * Each system below is an empty shell wired only to record execution order
 * for the v0.1.0 system-order test. Later phases override `process` and
 * fill these out (calendar, needs/lifecycle, jobs, movement+work).
 */
abstract class PhaseSystem extends EntitySystem {
  protected constructor(
    private readonly trace: PhaseTrace,
    protected readonly label: string,
    order: number,
  ) {
    super(Matcher.empty());
    this.updateOrder = order;
  }

  protected override process(_entities: readonly Entity[]): void {
    this.trace.steps.push(this.label);
  }
}

export class FirstPhaseSystem extends PhaseSystem {
  constructor(trace: PhaseTrace) {
    super(trace, "first", PHASE_FIRST);
  }
}

export class SecondPhaseSystem extends PhaseSystem {
  constructor(trace: PhaseTrace) {
    super(trace, "second", PHASE_SECOND);
  }
}

export class ThirdPhaseSystem extends PhaseSystem {
  constructor(trace: PhaseTrace) {
    super(trace, "third", PHASE_THIRD);
  }
}

export class FourthPhaseSystem extends PhaseSystem {
  constructor(trace: PhaseTrace) {
    super(trace, "fourth", PHASE_FOURTH);
  }
}
