import { describe, expect, it } from "vitest";

import { createRng } from "../../../src/engine/rng";
import {
  generateTerrain,
  TILE_FOREST,
  TILE_GRASS,
  TILE_WATER,
} from "../../../src/runtime/world";

function generate(seed: bigint) {
  const rng = createRng(seed);
  return generateTerrain(rng, { width: 64, height: 64 });
}

describe("terrain generator", () => {
  it("is byte-identical across runs for the same seed", () => {
    const a = generate(42n);
    const b = generate(42n);
    expect(a.cells.length).toBe(b.cells.length);
    expect(Array.from(a.cells)).toEqual(Array.from(b.cells));
  });

  it("differs for different seeds", () => {
    const a = generate(1n);
    const b = generate(2n);
    expect(Array.from(a.cells)).not.toEqual(Array.from(b.cells));
  });

  it("only emits known tile ids", () => {
    const t = generate(7n);
    t.forEach((_x, _y, id) => {
      expect([TILE_FOREST, TILE_GRASS, TILE_WATER]).toContain(id);
    });
  });

  it("produces grass, water, and forest at default thresholds", () => {
    const t = generate(7n);
    let g = 0;
    let w = 0;
    let f = 0;
    t.forEach((_x, _y, id) => {
      if (id === TILE_GRASS) g += 1;
      else if (id === TILE_WATER) w += 1;
      else if (id === TILE_FOREST) f += 1;
    });
    expect(g).toBeGreaterThan(0);
    expect(w).toBeGreaterThan(0);
    expect(f).toBeGreaterThan(0);
  });
});
