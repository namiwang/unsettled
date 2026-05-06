import { describe, expect, it } from "vitest";

import { createRng, STREAM_NAMES } from "../../../src/engine/rng";
import golden from "./fixtures/streams-seed-42.json";

describe("rng golden fixture (seed=42)", () => {
  it("matches captured first-16 u32 outputs across all streams", () => {
    const rng = createRng(BigInt(golden.seed));
    for (const name of STREAM_NAMES) {
      const got = Array.from(
        { length: golden.callsPerStream },
        () => rng[name].nextU32(),
      );
      expect(got).toEqual(golden.streams[name]);
    }
  });
});
