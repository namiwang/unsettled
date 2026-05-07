import { describe, expect, it } from "vitest";

import { SimClient } from "../../../src/engine/worker";
import { LoopbackWorker, TEST_CONTENT_BUNDLE } from "./helpers";

describe("SimClient", () => {
  it("initializes the worker host and mirrors pause/step/speed controls", async () => {
    const worker = new LoopbackWorker();
    const client = new SimClient({ worker, now: () => 0 });
    await client.init({
      seed: 1n,
      contentBundle: TEST_CONTENT_BUNDLE,
      contentVersion: "base@0.0.0",
    });
    expect(client.getTelemetry().status).toBe("ready");
    expect(client.getProjection().getWorld().terrain.width).toBeGreaterThan(0);

    await client.pause();
    expect(client.paused()).toBe(true);
    await client.stepOne();
    expect(client.getTick()).toBe(1);
    await client.setSpeed(8);
    expect(client.speed()).toBe(8);
    client.dispose();
  });

  it("correlates applyInput acks with deterministic assigned ticks", async () => {
    const worker = new LoopbackWorker();
    const client = new SimClient({ worker, now: () => 0 });
    await client.init({
      seed: 2n,
      contentBundle: TEST_CONTENT_BUNDLE,
      contentVersion: "base@0.0.0",
    });
    const citizen = client.getProjection().getCitizens()[0];
    expect(citizen).toBeDefined();
    const ack = await client.applyInput({
      kind: "goto",
      citizenIds: [citizen!.id],
      target: { x: citizen!.tileX, y: citizen!.tileY },
    });
    expect(ack.assignedTick).toBe(1);
    await client.stepOne();
    expect(client.getTick()).toBe(1);
    client.dispose();
  });

  it("routes Phase 2.1 stockpile commands through applyInput", async () => {
    const worker = new LoopbackWorker();
    const client = new SimClient({ worker, now: () => 0 });
    await client.init({
      seed: 5n,
      contentBundle: TEST_CONTENT_BUNDLE,
      contentVersion: "base@0.0.0",
    });

    const ack = await client.applyInput({
      kind: "createStockpile",
      zone: { x: 0, y: 0, w: 2, h: 2, acceptFlags: ["Wood"] },
    });
    expect(ack.assignedTick).toBe(1);
    await client.stepOne();
    expect(client.getProjection().getStockpiles()).toContainEqual(
      expect.objectContaining({ x: 0, y: 0, w: 2, h: 2, acceptFlags: ["Wood"] }),
    );
    client.dispose();
  });

  it("surfaces worker errors in telemetry", async () => {
    const worker = new LoopbackWorker();
    const client = new SimClient({ worker, now: () => 0 });
    await client.init({
      seed: 4n,
      contentBundle: TEST_CONTENT_BUNDLE,
      contentVersion: "base@0.0.0",
    });

    worker.emitError("worker terminated by smoke");

    expect(client.getTelemetry().status).toBe("error");
    expect(client.getTelemetry().lastError).toContain("worker terminated by smoke");
    client.dispose();
  });

  it("returns stale position buffers after keeping the two most recent frames", async () => {
    const worker = new LoopbackWorker();
    const client = new SimClient({ worker, now: () => 0 });
    await client.init({
      seed: 3n,
      contentBundle: TEST_CONTENT_BUNDLE,
      contentVersion: "base@0.0.0",
      citizenCount: 3,
    });
    await client.stepOne();
    await client.stepOne();
    await client.stepOne();
    const positions = client.getInterpolatedPositions(0.5);
    expect(positions?.count).toBe(3);
    expect(worker.messagesToWorker.some((message) => isReturnBuffer(message))).toBe(true);
    client.dispose();
  });
});

function isReturnBuffer(message: unknown): boolean {
  return Boolean(
    message &&
    typeof message === "object" &&
    (message as { type?: unknown }).type === "returnBuffer",
  );
}
