import { afterEach, describe, expect, it } from "vitest";

import { installCore } from "../../../src/engine/ecs";
import { createCitizenRegistry, respawnCitizen, spawnCitizen } from "../../../src/runtime/citizens";

let installed: ReturnType<typeof installCore> | null = null;

afterEach(() => {
  installed?.dispose();
  installed = null;
});

describe("citizen identity registry", () => {
  it("preserves stable ids across destroy and respawn", () => {
    installed = installCore();
    const registry = createCitizenRegistry();
    const first = spawnCitizen(installed.scene, registry, { tileX: 1, tileY: 1 });
    const citizenId = first.identity.citizenId;
    expect(citizenId).toBe(1);
    registry.release(first.entity);
    first.entity.destroy();
    const second = respawnCitizen(installed.scene, registry, citizenId, 2, 2);
    expect(second.identity.citizenId).toBe(citizenId);
    expect(registry.ids()).toEqual([citizenId]);
  });
});
