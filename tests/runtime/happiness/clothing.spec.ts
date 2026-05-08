import { describe, expect, it } from "vitest";

import { Identity } from "../../../src/runtime/citizens";
import {
  decayClothing,
  MAX_CLOTHING_DURABILITY,
  needsClothing,
  winterClothingColdPenalty,
} from "../../../src/runtime/happiness";

describe("clothing durability", () => {
  it("decays monthly and twice as fast in winter", () => {
    const identity = new Identity(1, "Ada", 3, "adult");
    identity.clothingDurability = MAX_CLOTHING_DURABILITY;

    decayClothing(identity, "Summer");
    expect(identity.clothingDurability).toBe(47);
    decayClothing(identity, "Winter");
    expect(identity.clothingDurability).toBe(45);
  });

  it("flags low or absent clothing for fetch and winter cold penalty", () => {
    const identity = new Identity(1, "Ada", 3, "adult");
    identity.clothingDurability = 6;
    expect(needsClothing(identity)).toBe(true);
    identity.clothingDurability = 0;
    expect(winterClothingColdPenalty(identity, "Winter")).toBe(1);
    expect(winterClothingColdPenalty(identity, "Summer")).toBe(0);
  });
});
