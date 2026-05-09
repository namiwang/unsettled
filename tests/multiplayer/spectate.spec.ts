import { describe, expect, it } from "vitest";

import { createSim } from "../../src/engine/ecs";
import { createInMemoryPeerPair, createSpectatePeerEndpoint } from "../../src/multiplayer/peer";
import { createSpectateInvite, parseSpectateInvite } from "../../src/multiplayer/signaling";
import { createSpectateHost, createSpectateViewer } from "../../src/multiplayer/spectate";
import type { SimRuntime } from "../../src/runtime/sim";

describe("multiplayer spectate", () => {
  it("syncs snapshots, reconnects from latest state, and handles disconnect", async () => {
    const sim = createSim({ seed: 5n, autonomousJobs: false });
    const listeners = new Set<(stats: ReturnType<SimRuntime["getStats"]>) => void>();
    const runtime = {
      getTick: () => sim.getTick(),
      requestSnapshot: () => Promise.resolve(sim.takeSnapshot()),
      onStats: (listener: (stats: ReturnType<SimRuntime["getStats"]>) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as SimRuntime;
    const host = createSpectateHost({ runtime, everyTicks: 2 });
    const firstPair = createInMemoryPeerPair("host-a", "viewer-a");
    host.connect(firstPair.host);
    const firstViewer = createSpectateViewer(firstPair.viewer);

    sim.tickOnce();
    emit(listeners, sim.getTick());
    sim.tickOnce();
    emit(listeners, sim.getTick());
    await settle();

    expect(firstViewer.latestSnapshot()?.tick).toBe(2);
    expect(host.viewerCount()).toBe(1);

    const secondPair = createInMemoryPeerPair("host-b", "viewer-b");
    host.connect(secondPair.host);
    const secondViewer = createSpectateViewer(secondPair.viewer);
    await settle();

    expect(secondViewer.latestSnapshot()?.tick).toBe(2);
    host.dispose();
    expect(firstViewer.connected()).toBe(false);
    expect(secondViewer.disconnectReason()).toBe("host closed");
    sim.dispose();
  });

  it("parses app invite links and streams over the spectate transport endpoint", async () => {
    const invite = createSpectateInvite("https://play.example", "session-1");
    expect(parseSpectateInvite(new URL(invite.url).hash)).toBe("session-1");

    const sim = createSim({ seed: 6n, autonomousJobs: false });
    const listeners = new Set<(stats: ReturnType<SimRuntime["getStats"]>) => void>();
    const runtime = {
      getTick: () => sim.getTick(),
      requestSnapshot: () => Promise.resolve(sim.takeSnapshot()),
      onStats: (listener: (stats: ReturnType<SimRuntime["getStats"]>) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as SimRuntime;
    const host = createSpectateHost({ runtime, everyTicks: 1 });
    const hostEndpoint = createSpectatePeerEndpoint("session-1", "host-session-1");
    host.connect(hostEndpoint);
    const viewer = createSpectateViewer(createSpectatePeerEndpoint("session-1", "viewer-session-1"));

    sim.tickOnce();
    emit(listeners, sim.getTick());
    await settle();

    expect(viewer.latestSnapshot()?.tick).toBe(1);
    expect(viewer.readonly).toBe(true);
    host.dispose();
    hostEndpoint.close("done");
    viewer.dispose();
    sim.dispose();
  });
});

function emit(
  listeners: ReadonlySet<(stats: ReturnType<SimRuntime["getStats"]>) => void>,
  tick: number,
): void {
  for (const listener of listeners) {
    listener({ tick, tps: 4, speed: 1, paused: false, simMs: 0 });
  }
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}
