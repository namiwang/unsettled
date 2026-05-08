import { describe, expect, it } from "vitest";

import { ThreeRenderer } from "../../src/render/three/Renderer";

describe("renderer default", () => {
  it("uses three as the sole renderer kind", () => {
    expect(new ThreeRenderer().kind).toBe("three");
  });
});
