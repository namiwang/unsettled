import { describe, expect, it } from "vitest";

import { TICKS_PER_DAY } from "../../../src/runtime/calendar";
import {
  dietGroupsSince,
  foodVarietyBonus,
  missingDietGroups,
  recordDietEntry,
} from "../../../src/runtime/happiness";

describe("household diet variety", () => {
  it("keeps a 90-day nutrition group window and scores variety", () => {
    const tick = 100 * TICKS_PER_DAY;
    const history = recordDietEntry(
      recordDietEntry(recordDietEntry([], tick - 91 * TICKS_PER_DAY, "Protein"), tick - 3, "Fruit"),
      tick,
      "Grain",
    );

    expect(dietGroupsSince(history, tick)).toEqual(["Fruit", "Grain"]);
    expect(missingDietGroups(history, tick)).toEqual(["Protein", "Vegetable"]);
    expect(foodVarietyBonus(1)).toBe(0);
    expect(foodVarietyBonus(2)).toBe(1);
    expect(foodVarietyBonus(3)).toBe(2);
    expect(foodVarietyBonus(4)).toBe(3);
  });
});
