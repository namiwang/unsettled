import { describe, expect, it } from "vitest";

import { createSessionPlayer } from "../../src/engine/session/player";
import type { SessionRecord } from "../../src/engine/session/recorder";

describe("session player", () => {
  it("scrubs by re-running to the requested tick and enforces read-only mode", () => {
    const record: SessionRecord = {
      version: 1,
      seed: "9",
      contentVersion: "base@test",
      startedTick: 0,
      finalTick: 6,
      inputs: [
        {
          assignedTick: 3,
          order: 0,
          input: { kind: "createStockpile", zone: { x: 5, y: 5, w: 2, h: 2 } },
        },
      ],
    };
    const player = createSessionPlayer({
      record,
      simOptions: { autonomousJobs: false },
      checkpointIntervalTicks: 2,
    });

    expect(player.mode).toBe("session");
    expect(player.canApplyInput()).toBe(false);
    expect(player.seek(2).state.runtime.stockpiles).toHaveLength(0);
    expect(player.advance(2).state.tick).toBe(4);
    expect(player.seek(5).state.runtime.stockpiles).toHaveLength(1);
    expect(player.seek(1).state.tick).toBe(1);
  });
});
