import { describe, expect, it } from "vitest";

import { RENDERER_DEFAULT } from "../../src/render/Renderer";

describe("renderer default", () => {
  it("defaults development rendering to three while keeping the renderer flag explicit", () => {
    expect(RENDERER_DEFAULT).toBe("three");
  });
});
