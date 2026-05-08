import { describe, expect, it } from "vitest";

import { Identity } from "../../../src/runtime/citizens/identity";
import { Position } from "../../../src/runtime/citizens/position";
import {
  consumeToolUse,
  MAX_TOOL_DURABILITY,
  resolveToolStateForWork,
} from "../../../src/runtime/citizens/tools";
import { createReservationLedger } from "../../../src/runtime/jobs";
import { applyWorkYield } from "../../../src/runtime/jobs/yield";
import { createResourceCatalog, RESOURCE_TOOL } from "../../../src/runtime/resources";
import { createStockpileRegistry } from "../../../src/runtime/zones";

describe("citizen tools", () => {
  it("degrades tool durability over use", () => {
    const identity = new Identity(1, "Ada");
    identity.toolDurability = 2;

    consumeToolUse(identity);

    expect(identity.toolDurability).toBe(1);
  });

  it("auto-fetches a fresh tool from the nearest deterministic stockpile slot when broken", () => {
    const identity = new Identity(1, "Ada");
    identity.toolDurability = 0;
    const position = new Position(2, 2);
    const stockpiles = createStockpileRegistry(8, 8);
    const resourceCatalog = createResourceCatalog();
    const reservations = createReservationLedger();
    const far = stockpiles.create({ x: 6, y: 6, w: 1, h: 1, acceptFlags: ["Tool"] })!;
    const near = stockpiles.create({ x: 2, y: 3, w: 1, h: 1, acceptFlags: ["Tool"] })!;
    expect(stockpiles.store(far.id, 0, RESOURCE_TOOL, 1, resourceCatalog)).toBe(true);
    expect(stockpiles.store(near.id, 0, RESOURCE_TOOL, 1, resourceCatalog)).toBe(true);

    const state = resolveToolStateForWork(identity, position, {
      stockpiles,
      resourceCatalog,
      reservations,
      ownerJobId: 7,
    });

    expect(state).toBe("equipped");
    expect(identity.toolDurability).toBe(MAX_TOOL_DURABILITY);
    expect(stockpiles.peekSlot(near.id, 0)).toEqual({ resourceId: null, count: 0 });
    expect(stockpiles.peekSlot(far.id, 0)).toEqual({ resourceId: RESOURCE_TOOL, count: 1 });
    expect(reservations.all()).toEqual([]);
  });

  it("continues with exactly half yield when no replacement tool is available", () => {
    const identity = new Identity(1, "Ada");
    identity.toolDurability = 0;
    const state = resolveToolStateForWork(identity, new Position(0, 0), {
      stockpiles: createStockpileRegistry(4, 4),
      resourceCatalog: createResourceCatalog(),
      reservations: createReservationLedger(),
      ownerJobId: 9,
    });

    expect(state).toBe("missingTool");
    expect(applyWorkYield(10, "adult", state)).toBe(5);
  });
});
