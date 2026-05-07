import { describe, expect, it } from "vitest";

import { Carry } from "../../../src/runtime/citizens";
import { createLooseItemRegistry, dropCarryAt, pickupLooseItem } from "../../../src/runtime/items";

describe("carry and loose items", () => {
  it("allows one carried stack and drops it as a loose item", () => {
    const carry = new Carry();
    expect(carry.take("resource.log", 1)).toBe(true);
    expect(carry.take("resource.berry", 1)).toBe(false);

    const looseItems = createLooseItemRegistry();
    const dropped = dropCarryAt(carry, looseItems, 3, 4);
    expect(dropped).toMatchObject({ resourceId: "resource.log", count: 1, tileX: 3, tileY: 4 });
    expect(carry.isEmpty()).toBe(true);
    expect(looseItems.all()).toHaveLength(1);
  });

  it("picks up a loose item into an empty carry slot", () => {
    const carry = new Carry();
    const looseItems = createLooseItemRegistry();
    const item = looseItems.create("resource.log", 1, 5, 6);
    expect(pickupLooseItem(carry, looseItems, item.id)).toBe(true);
    expect(carry.resourceId).toBe("resource.log");
    expect(carry.count).toBe(1);
    expect(looseItems.all()).toEqual([]);
  });

  it("leaves the remainder of a larger loose stack", () => {
    const carry = new Carry();
    const looseItems = createLooseItemRegistry();
    const item = looseItems.create("resource.berry", 2, 5, 6);
    expect(pickupLooseItem(carry, looseItems, item.id)).toBe(true);
    expect(carry.resourceId).toBe("resource.berry");
    expect(carry.count).toBe(1);
    expect(looseItems.get(item.id)).toMatchObject({ count: 1 });
  });
});
