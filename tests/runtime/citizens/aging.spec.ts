import { describe, expect, it } from "vitest";

import { createRng } from "../../../src/engine/rng";
import { TICKS_PER_YEAR } from "../../../src/runtime/calendar";
import {
  ageYearsAtTick,
  bornAtForAge,
  CHILD_AGE_YEARS,
  ELDER_AGE_YEARS,
  lifeStageAtTick,
  rollLifespanYears,
} from "../../../src/runtime/citizens";

describe("citizen aging", () => {
  it("derives age and life stage from bornAt and fixed calendar ticks", () => {
    const bornAt = bornAtForAge(1, 10 * TICKS_PER_YEAR);

    expect(ageYearsAtTick(bornAt, bornAt)).toBe(0);
    expect(ageYearsAtTick(bornAt, bornAt + TICKS_PER_YEAR)).toBe(1);
    expect(lifeStageAtTick(bornAt, bornAt + (CHILD_AGE_YEARS - 0.01) * TICKS_PER_YEAR)).toBe("child");
    expect(lifeStageAtTick(bornAt, bornAt + CHILD_AGE_YEARS * TICKS_PER_YEAR)).toBe("adult");
    expect(lifeStageAtTick(bornAt, bornAt + ELDER_AGE_YEARS * TICKS_PER_YEAR)).toBe("elder");
  });

  it("rolls lifespans deterministically from the single sim rng", () => {
    const first = createRng(31n);
    const second = createRng(31n);

    expect([rollLifespanYears(first), rollLifespanYears(first), rollLifespanYears(first)]).toEqual([
      rollLifespanYears(second),
      rollLifespanYears(second),
      rollLifespanYears(second),
    ]);
  });
});