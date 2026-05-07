import "fake-indexeddb/auto";

import { afterEach, describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import {
  AUTOSAVE_INTERVAL_TICKS,
  autosaveSequenceForTick,
  createIndexedDbPersistenceAdapter,
  writeAutosave,
} from "../../../src/engine/persistence";

const adapters: ReturnType<typeof createIndexedDbPersistenceAdapter>[] = [];
let dbCounter = 0;

afterEach(async () => {
  await Promise.all(adapters.splice(0).map((adapter) => adapter.destroyForTest()));
});

describe("autosave ring", () => {
  it("cycles through three slots", async () => {
    const adapter = createAdapter();
    const sim = createSim({ seed: 5n, autonomousJobs: false });
    try {
      for (let index = 1; index <= 4; index += 1) {
        const tick = AUTOSAVE_INTERVAL_TICKS * index;
        await writeAutosave(adapter, sim.takeSnapshot(), tick, index);
      }
      const autosaves = await adapter.listAutosaves("autosave");
      expect(autosaves).toHaveLength(3);
      expect(autosaves.map((record) => record.sequence).sort()).toEqual([0, 1, 2]);
      expect(autosaves.find((record) => record.sequence === 0)?.createdAt).toBe(4);
      expect(autosaveSequenceForTick(AUTOSAVE_INTERVAL_TICKS * 4)).toBe(0);
    } finally {
      sim.dispose();
    }
  });
});

function createAdapter(): ReturnType<typeof createIndexedDbPersistenceAdapter> {
  const adapter = createIndexedDbPersistenceAdapter({ name: `unsettled-autosave-${dbCounter++}` });
  adapters.push(adapter);
  return adapter;
}
