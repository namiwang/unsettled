import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import { COST_GRASS, COST_IMPASSABLE } from "../../../src/runtime/world";

function createGrassSim() {
  const sim = createSim({ seed: 4n, width: 16, height: 16, citizenCount: 1 });
  sim.getWorld().costGrid.cells.fill(COST_GRASS);
  return sim;
}

describe("citizen movement system", () => {
  it("attaches a path and advances a citizen by fixed tile steps", () => {
    const sim = createGrassSim();
    const citizen = sim.getCitizens()[0];
    expect(citizen).toBeDefined();
    const accepted = sim.commandGoto(citizen!.id, { x: citizen!.tileX + 3, y: citizen!.tileY });
    expect(accepted).toBe(true);
    sim.tickOnce();
    const moved = sim.getCitizen(citizen!.id);
    expect(moved?.tileX).toBe(citizen!.tileX + 1);
    sim.dispose();
  });

  it("emits a stuck warning after blocked movement and failed repaths", () => {
    const sim = createGrassSim();
    const citizen = sim.getCitizens()[0]!;
    sim.commandGoto(citizen.id, { x: citizen.tileX + 6, y: citizen.tileY });
    sim.tickOnce();
    const moved = sim.getCitizen(citizen.id)!;
    for (let offsetY = -1; offsetY <= 1; offsetY++) {
      for (let offsetX = -1; offsetX <= 1; offsetX++) {
        if (offsetX === 0 && offsetY === 0) continue;
        const tileX = moved.tileX + offsetX;
        const tileY = moved.tileY + offsetY;
        if (sim.getWorld().costGrid.inBounds(tileX, tileY)) {
          sim.getWorld().costGrid.setCostForSyntheticEdit(tileX, tileY, COST_IMPASSABLE);
        }
      }
    }
    for (let tick = 0; tick < 16; tick++) sim.tickOnce();
    expect(sim.getLatestNotification()?.kind).toBe("agent-stuck");
    sim.dispose();
  });
});
