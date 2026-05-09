import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSim } from "../../src/engine/ecs";
import type { SessionRecord } from "../../src/engine/session/recorder";
import {
  exportSessionRecord,
  sessionRecordToString,
} from "../../src/engine/session/serialize";
import { createSpectatePeerEndpoint } from "../../src/multiplayer/peer";
import { App } from "../../src/ui/shell/App";
import { LoopbackWorker } from "../engine/worker/helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const renderHarness = vi.hoisted(() => ({
  latestRuntime: null as any,
}));

vi.mock("../../src/render/RenderRoot", async () => {
  const React = await import("react");
  return {
    RenderRoot: (props: { readonly runtime: any }) => {
      const runtime = props.runtime;
      renderHarness.latestRuntime = runtime;
      const world = runtime?.sim.getWorld();
      const stockpiles = runtime?.sim.getStockpiles?.() ?? [];
      return React.createElement("div", {
        "data-testid": "render-root-mock",
        "data-world-width": world ? String(world.terrain.width) : "",
        "data-tick": runtime ? String(runtime.getTick()) : "",
        "data-stockpiles": String(stockpiles.length),
      });
    },
  };
});

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  localStorage.clear();
  window.history.pushState(null, "", "/");
  renderHarness.latestRuntime = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Phase 6.6 app integration", () => {
  it("boots a session URL into a populated read-only render projection", async () => {
    const exported = exportSessionRecord(stockpileRecord(41));
    const container = await mountAppAt(`/${exported.fragment}`);

    await waitFor(() => container.textContent?.includes("Read-only session") ?? false);
    await waitFor(() => numberAttr(container, "data-world-width") > 1);
    const stockpilesBeforeReadOnlyCommand = runtimeStockpileCount();
    expect(readOnlyCreateStockpile()).toBe(false);
    expect(runtimeStockpileCount()).toBe(stockpilesBeforeReadOnlyCommand);

    await act(async () => {
      buttonByText(container, "8×").click();
      await delay(350);
    });

    await waitFor(
      () => runtimeStockpileCount() >= 1,
      () => `session stockpile projection tick=${runtimeTick()} stockpiles=${runtimeStockpileCount()}`,
    );
    expect(runtimeTick()).toBe(2);
  });

  it("applies spectate snapshots to a populated read-only render projection", async () => {
    const sessionId = "app-spectate-state";
    const host = createSpectatePeerEndpoint(sessionId, `host-${sessionId}`);
    const sim = createSim({ seed: 52n, autonomousJobs: false });
    sim.applyCommand({ kind: "createStockpile", zone: { x: 7, y: 7, w: 2, h: 2 } });
    sim.tickOnce();
    const snapshot = sim.takeSnapshot();

    const container = await mountAppAt(`/#spectate=${encodeURIComponent(sessionId)}`);
    await act(async () => {
      host.send({ type: "snapshot", tick: snapshot.state.tick, bytes: snapshot.bytes });
      await settle();
    });

    await waitFor(() => numberAttr(container, "data-world-width") > 1);
    await waitFor(
      () => runtimeStockpileCount() >= 1,
      () => `spectate stockpile projection tick=${runtimeTick()} stockpiles=${runtimeStockpileCount()}`,
    );
    expect(container.textContent).toContain("Spectating");
    expect(readOnlyCreateStockpile()).toBe(false);

    host.close("done");
    sim.dispose();
  });

  it("renders a postcard URL and imports play-from-here from stored session contents", async () => {
    const record = stockpileRecord(61);
    const payload = {
      screenshotDataUrl: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
      stats: { year: 5, citizens: 47, buildings: 12 },
      sessionLink: "#session=v1.inert-display-link",
      snapshot: sessionRecordToString(record),
      playFromHere: {
        kind: "session" as const,
        filename: "card-61.session",
        mimeType: "application/vnd.unsettled.session+json",
        contents: sessionRecordToString(record),
      },
    };
    const fetcher = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    class TestWorker extends LoopbackWorker {
      constructor(..._args: unknown[]) {
        super();
      }
    }
    vi.stubGlobal("fetch", fetcher);
    vi.stubGlobal("Worker", TestWorker);

    const container = await mountAppAt("/postcards/card-61");
    await waitFor(() => container.querySelector(".postcard-view img") !== null);

    expect(fetcher).toHaveBeenCalledWith(
      "/postcards/card-61",
      expect.objectContaining({ headers: { accept: "application/json" } }),
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe(payload.screenshotDataUrl);

    await waitFor(() => !buttonByText(container, "Play from this point").disabled);
    await act(async () => {
      buttonByText(container, "Play from this point").click();
      await settle();
    });

    await waitFor(() => numberAttr(container, "data-world-width") > 1);
    await waitFor(
      () => runtimeStockpileCount() >= 1,
      () => `postcard stockpile projection tick=${runtimeTick()} stockpiles=${runtimeStockpileCount()}`,
    );
    expect(runtimeTick()).toBe(2);
  });
});

async function mountAppAt(url: string): Promise<HTMLElement> {
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const React = await import("react");
  window.history.pushState(null, "", url);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    flushSync(() => {
      root.render(React.createElement(App));
    });
    await settle();
  });
  return container;
}

function stockpileRecord(seed: number): SessionRecord {
  return {
    version: 1,
    seed: String(seed),
    contentVersion: "base@test",
    startedTick: 0,
    finalTick: 2,
    inputs: [
      {
        assignedTick: 1,
        order: 0,
        input: { kind: "createStockpile", zone: { x: 6, y: 6, w: 2, h: 2 } },
      },
    ],
  };
}

function readOnlyCreateStockpile(): boolean | null {
  const runtime = renderHarness.latestRuntime;
  if (!runtime) return null;
  return runtime.sim.commandCreateStockpile({ x: 1, y: 1, w: 1, h: 1 });
}

function numberAttr(container: HTMLElement, attr: string): number {
  const value = container.querySelector('[data-testid="render-root-mock"]')?.getAttribute(attr);
  return value ? Number(value) : Number.NaN;
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === text,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`button not found: ${text}`);
  return button;
}

function runtimeStockpileCount(): number {
  return renderHarness.latestRuntime?.sim.getStockpiles().length ?? -1;
}

function runtimeTick(): number {
  return renderHarness.latestRuntime?.getTick() ?? Number.NaN;
}

async function waitFor(
  predicate: () => boolean,
  label: string | (() => string) = "condition",
): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (predicate()) return;
    await act(async () => {
      await settle();
    });
  }
  throw new Error(`Timed out waiting for ${typeof label === "function" ? label() : label}`);
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
