import { describe, expect, it } from "vitest";

import { constructionBucketIndex, constructionStateForProgress } from "../../../src/runtime/buildings";

describe("building construction lifecycle", () => {
  it("maps progress to deterministic state buckets", () => {
    const cases = [
      [0, "blueprint", 0],
      [1, "blueprint", 0],
      [24, "blueprint", 0],
      [25, "under-construction-25", 1],
      [49, "under-construction-25", 1],
      [50, "under-construction-50", 2],
      [74, "under-construction-50", 2],
      [75, "under-construction-75", 3],
      [99, "under-construction-75", 3],
      [100, "built", 4],
    ] as const;
    for (const [progress, state, bucket] of cases) {
      expect(constructionStateForProgress(progress)).toBe(state);
      expect(constructionBucketIndex(progress)).toBe(bucket);
    }
  });
});
