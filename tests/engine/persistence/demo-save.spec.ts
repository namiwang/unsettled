import { describe, expect, it } from "vitest";

import { bootContent } from "../../../src/engine/content/loader";
import { loadDemoSaveSnapshot } from "../../../src/engine/persistence/demoSave";
import { serializeSnapshot } from "../../../src/engine/persistence/serialize";
import type { BuildingSnapshot } from "../../../src/runtime/buildings";

describe("demo settlement save", () => {
  it("loads from the main-menu demo generator and remains byte-stable", async () => {
    const boot = await bootContent();
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;

    const first = loadDemoSaveSnapshot(boot.bundle, boot.manifest.contentVersion);
    const second = loadDemoSaveSnapshot(boot.bundle, boot.manifest.contentVersion);

    const buildings = first.runtime.buildings as readonly BuildingSnapshot[];
    expect(buildings.length).toBeGreaterThanOrEqual(6);
    expect(buildings.every((building) => building.state === "built")).toBe(true);
    expect([...serializeSnapshot(first)]).toEqual([...serializeSnapshot(second)]);
  });
});
