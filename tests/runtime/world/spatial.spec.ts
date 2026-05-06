import { describe, expect, it } from "vitest";

import { createSpatial } from "../../../src/runtime/world/spatial";

describe("spatial index", () => {
  it("starts empty", () => {
    const s = createSpatial<{ id: number }>();
    expect(s.count()).toBe(0);
    expect(s.query(0, 0, 4)).toEqual([]);
  });

  it("insert/query/remove round-trip", () => {
    const s = createSpatial<{ id: number }>();
    const a = { id: 1 };
    const b = { id: 2 };
    s.insert(a, 1, 1);
    s.insert(b, 10, 10);
    const near = s.query(0, 0, 4);
    expect(near).toContain(a);
    expect(near).not.toContain(b);
    expect(s.remove(a)).toBe(true);
    expect(s.query(0, 0, 4)).not.toContain(a);
  });

  it("clear empties the index", () => {
    const s = createSpatial<{ id: number }>();
    s.insert({ id: 1 }, 0, 0);
    s.insert({ id: 2 }, 1, 1);
    s.clear();
    expect(s.count()).toBe(0);
  });

  it("rejects bad bucket sizes", () => {
    expect(() => createSpatial({ bucketSize: 0 })).toThrow();
    expect(() => createSpatial({ bucketSize: -1 })).toThrow();
    expect(() => createSpatial({ bucketSize: 1.5 })).toThrow();
  });
});
