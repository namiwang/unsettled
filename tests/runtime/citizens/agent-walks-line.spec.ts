import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import { COST_GRASS } from "../../../src/runtime/world";

function runSmoke(): Uint8Array {
  const sim = createSim({ seed: 123n, width: 16, height: 16, citizenCount: 3 });
  sim.getWorld().costGrid.cells.fill(COST_GRASS);
  const citizens = sim.getCitizens();
  for (const citizen of citizens) {
    sim.commandGoto(citizen.id, { x: Math.min(15, citizen.tileX + 6), y: citizen.tileY });
  }
  for (let tick = 0; tick < 200; tick++) sim.tickOnce();
  const bytes = sim.takeSnapshot().bytes;
  sim.dispose();
  return bytes;
}

describe("agent-walks-line smoke", () => {
  it("produces byte-equal snapshots across three runs", () => {
    const first = runSmoke();
    const second = runSmoke();
    const third = runSmoke();
    expect(Array.from(second)).toEqual(Array.from(first));
    expect(Array.from(third)).toEqual(Array.from(first));
  });
});
