import { describe, expect, it } from "vitest";

import { Terrain } from "../../../src/runtime/world/terrain";

describe("Terrain", () => {
  it("starts zeroed at the requested dimensions", () => {
    const t = new Terrain({ width: 8, height: 4 });
    expect(t.cells.length).toBe(32);
    t.forEach((_x, _y, id) => expect(id).toBe(0));
  });

  it("get/set round-trips u8 ids", () => {
    const t = new Terrain({ width: 4, height: 4 });
    t.set(2, 1, 7);
    expect(t.get(2, 1)).toBe(7);
    expect(t.get(0, 0)).toBe(0);
  });

  it("rejects out-of-bounds coords", () => {
    const t = new Terrain({ width: 4, height: 4 });
    expect(() => t.get(-1, 0)).toThrow();
    expect(() => t.get(0, 4)).toThrow();
    expect(() => t.set(4, 0, 1)).toThrow();
  });

  it("rejects non-u8 tile ids", () => {
    const t = new Terrain({ width: 4, height: 4 });
    expect(() => t.set(0, 0, -1)).toThrow();
    expect(() => t.set(0, 0, 256)).toThrow();
    expect(() => t.set(0, 0, 1.5)).toThrow();
  });

  it("rejects bad dimensions", () => {
    expect(() => new Terrain({ width: 0, height: 4 })).toThrow();
    expect(() => new Terrain({ width: 4, height: -1 })).toThrow();
    expect(() => new Terrain({ width: 4.5, height: 4 })).toThrow();
  });

  it("64×64 footprint is < 8 KB resident (Uint8Array only)", () => {
    const t = new Terrain({ width: 64, height: 64 });
    expect(t.cells.byteLength).toBe(4096);
    expect(t.cells.byteLength).toBeLessThan(8 * 1024);
  });
});
