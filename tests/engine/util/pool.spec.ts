import { describe, expect, it } from "vitest";

import { createObjectPool } from "../../../src/engine/util/pool";

describe("ObjectPool", () => {
  it("reuses reset objects and reports active entries", () => {
    const pool = createObjectPool({
      create: () => ({ value: 0 }),
      reset: (entry) => {
        entry.value = 0;
      },
      maxRetained: 1,
    });

    const first = pool.acquire();
    first.value = 42;
    expect(pool.stats()).toMatchObject({ active: 1, retained: 0, created: 1 });
    pool.release(first);
    expect(first.value).toBe(0);

    const second = pool.acquire();
    expect(second).toBe(first);
    expect(pool.stats()).toMatchObject({ active: 1, retained: 0, created: 1, released: 1 });
  });

  it("throws on double release so leaks and stale ownership are visible", () => {
    const pool = createObjectPool({ create: () => ({ value: 0 }) });
    const entry = pool.acquire();
    pool.release(entry);
    expect(() => pool.release(entry)).toThrow(/released twice/);
  });
});
