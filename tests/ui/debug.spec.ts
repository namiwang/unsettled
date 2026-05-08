import { afterEach, describe, expect, it, vi } from "vitest";

import type { AudioBusSettings, AudioChannel } from "../../src/audio/AudioBus";
import type { BootResult } from "../../src/engine/content/loader";
import type { PickedTile } from "../../src/render/picking";
import type { RenderStatsSnapshot } from "../../src/render/stats";
import type { ShadowQuality } from "../../src/render/three/lighting/shadows";
import type { SimRuntime, SimRuntimeStats } from "../../src/runtime/sim";

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  for (const root of mountedRoots.splice(0)) root.unmount();
  document.body.innerHTML = "";
  vi.resetModules();
});

async function mountPanel(props: {
  status: "booting" | "ready" | "error";
  boot: BootResult | null;
  runtime?: SimRuntime | null;
  renderStats?: RenderStatsSnapshot | null;
  pickedTile?: PickedTile | null;
  shadowQuality?: ShadowQuality;
  onShadowQualityChange?: (quality: ShadowQuality) => void;
  audioSettings?: AudioBusSettings;
  onAudioVolumeChange?: (channel: AudioChannel, volume: number) => void;
  onAudioMutedChange?: (muted: boolean) => void;
}) {
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { DevPanel } = await import("../../src/ui/debug/DevPanel");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  flushSync(() => {
    root.render(
      React.createElement(DevPanel, {
        status: props.status,
        boot: props.boot,
        runtime: props.runtime ?? null,
        renderStats: props.renderStats ?? null,
        pickedTile: props.pickedTile ?? null,
        ...(props.shadowQuality ? { shadowQuality: props.shadowQuality } : {}),
        ...(props.onShadowQualityChange
          ? { onShadowQualityChange: props.onShadowQualityChange }
          : {}),
        ...(props.audioSettings ? { audioSettings: props.audioSettings } : {}),
        ...(props.onAudioVolumeChange
          ? { onAudioVolumeChange: props.onAudioVolumeChange }
          : {}),
        ...(props.onAudioMutedChange ? { onAudioMutedChange: props.onAudioMutedChange } : {}),
      }),
    );
  });
  return container;
}

function fakeRuntime(
  initial: Omit<SimRuntimeStats, "simMs"> & Partial<Pick<SimRuntimeStats, "simMs">>,
): SimRuntime {
  let stats: SimRuntimeStats = { simMs: 0, ...initial };
  let paused = stats.paused;
  return {
    start: vi.fn(),
    stop: vi.fn(),
    pause: vi.fn(() => {
      paused = true;
      stats = { ...stats, paused: true };
    }),
    resume: vi.fn(() => {
      paused = false;
      stats = { ...stats, paused: false };
    }),
    paused: () => paused,
    stepOne: vi.fn(),
    setSpeed: vi.fn((s: number) => {
      stats = { ...stats, speed: s as SimRuntimeStats["speed"] };
    }),
    speed: () => stats.speed,
    getTick: () => stats.tick,
    getStats: () => ({ ...stats }),
    takeSnapshot: vi.fn(),
    onStats: vi.fn(() => () => undefined),
    sim: {
      getResourceNodeAtTile: vi.fn(() => null),
      getLooseItemsAtTile: vi.fn(() => []),
      getStockpileAtTile: vi.fn(() => null),
      getCitizen: vi.fn(() => null),
      getJobs: vi.fn(() => []),
    } as never,
    dispose: vi.fn(),
  } as unknown as SimRuntime;
}

describe("DevPanel", () => {
  it("renders the engine, ecs, and content version rows", async () => {
    const container = await mountPanel({
      status: "ready",
      boot: {
        ok: true,
        manifest: {
          contentVersion: "0.0.0",
          schemaVersions: { resource: 1, building: 1, profession: 1 },
          files: { resources: [], buildings: [], professions: [] },
        },
        bundle: {
          contentVersion: "0.0.0",
          resources: [],
          buildings: [],
          professions: [],
        },
      },
    });
    const text = container.textContent ?? "";
    expect(text).toContain("engine");
    expect(text).toContain("ecs-framework");
    expect(text).toContain("base@0.0.0");
    expect(text).toContain("ready");
  });

  it("surfaces the first error when boot fails", async () => {
    const container = await mountPanel({
      status: "error",
      boot: {
        ok: false,
        errors: [{ path: "manifest.json:contentVersion", message: "Required" }],
      },
    });
    const lastError = container.querySelector('[data-testid="dev-panel-last-error"]');
    expect(lastError?.textContent).toContain("manifest.json:contentVersion");
    expect(lastError?.textContent).toContain("Required");
  });

  it("renders render stats and picked tile details", async () => {
    const container = await mountPanel({
      status: "ready",
      boot: null,
      renderStats: {
        fps: 60,
        renderMs: 3.25,
        simMs: 0.1,
        frames: 120,
        overBudget: false,
        history: [
          { now: 0, fps: 58, renderMs: 4, simMs: 0.2 },
          { now: 250, fps: 60, renderMs: 3.25, simMs: 0.1 },
        ],
      },
      pickedTile: { x: 4, y: 9, tileId: 580, terrainId: 0, terrainName: "grass" },
    });
    expect(container.querySelector('[data-testid="dev-panel-fps"]')?.textContent).toBe("60");
    expect(container.querySelector('[data-testid="dev-panel-render-ms"]')?.textContent).toBe(
      "3.25",
    );
    expect(container.querySelector('[data-testid="dev-panel-sim-ms"]')?.textContent).toBe("0.10");
    expect(container.querySelector('[data-testid="dev-panel-picked"]')?.textContent).toBe(
      "(4, 9) -> grass",
    );
    expect(container.querySelector(".dev-panel__sparkline")).not.toBeNull();
  });

  it("renders sim/tick/tps/speed placeholders before the runtime mounts", async () => {
    const container = await mountPanel({ status: "booting", boot: null });
    expect(container.querySelector('[data-testid="dev-panel-sim"]')?.textContent).toBe("—");
    expect(container.querySelector('[data-testid="dev-panel-tick"]')?.textContent).toBe("—");
    expect(container.querySelector('[data-testid="dev-panel-tps"]')?.textContent).toBe("—");
    expect(container.querySelector('[data-testid="dev-panel-speed"]')?.textContent).toBe("—");
    expect(container.querySelector('[data-testid="worker-debug-status"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="dev-panel-controls"]')).toBeNull();
  });

  it("renders live sim stats when a runtime is attached", async () => {
    const runtime = fakeRuntime({ tick: 42, tps: 4.0, speed: 2, paused: false });
    const container = await mountPanel({ status: "ready", boot: null, runtime });
    expect(container.querySelector('[data-testid="dev-panel-sim"]')?.textContent).toBe("running");
    expect(container.querySelector('[data-testid="dev-panel-tick"]')?.textContent).toBe("42");
    expect(container.querySelector('[data-testid="dev-panel-tps"]')?.textContent).toBe("4.0");
    expect(container.querySelector('[data-testid="dev-panel-speed"]')?.textContent).toBe("2×");
  });

  it("shows paused state when the runtime reports paused", async () => {
    const runtime = fakeRuntime({ tick: 0, tps: 0, speed: 1, paused: true });
    const container = await mountPanel({ status: "ready", boot: null, runtime });
    expect(container.querySelector('[data-testid="dev-panel-sim"]')?.textContent).toBe("paused");
    const stepBtn = container.querySelector(
      '[data-testid="dev-panel-step"]',
    ) as HTMLButtonElement | null;
    expect(stepBtn?.disabled).toBe(false);
  });

  it("disables the step button while running", async () => {
    const runtime = fakeRuntime({ tick: 0, tps: 4, speed: 1, paused: false });
    const container = await mountPanel({ status: "ready", boot: null, runtime });
    const stepBtn = container.querySelector(
      '[data-testid="dev-panel-step"]',
    ) as HTMLButtonElement | null;
    expect(stepBtn?.disabled).toBe(true);
  });

  it("renders one button per supported speed (1×/2×/4×/8×)", async () => {
    const runtime = fakeRuntime({ tick: 0, tps: 4, speed: 1, paused: false });
    const container = await mountPanel({ status: "ready", boot: null, runtime });
    expect(container.querySelector('[data-testid="dev-panel-speed-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="dev-panel-speed-2"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="dev-panel-speed-4"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="dev-panel-speed-8"]')).not.toBeNull();
  });

  it("invokes runtime controls when buttons are clicked", async () => {
    const runtime = fakeRuntime({ tick: 0, tps: 4, speed: 1, paused: false });
    const container = await mountPanel({ status: "ready", boot: null, runtime });

    const pauseBtn = container.querySelector(
      '[data-testid="dev-panel-pause"]',
    ) as HTMLButtonElement;
    pauseBtn.click();
    expect(runtime.pause).toHaveBeenCalledTimes(1);

    const speed4 = container.querySelector(
      '[data-testid="dev-panel-speed-4"]',
    ) as HTMLButtonElement;
    speed4.click();
    expect(runtime.setSpeed).toHaveBeenCalledWith(4);
  });

  it("shows three as the sole renderer mode without a fallback toggle", async () => {
    const runtime = fakeRuntime({ tick: 0, tps: 4, speed: 1, paused: false });
    const container = await mountPanel({
      status: "ready",
      boot: null,
      runtime,
    });

    expect(container.querySelector('[data-testid="dev-panel-renderer"]')?.textContent).toBe(
      "three",
    );
    expect(container.querySelector('[data-testid="dev-panel-use-three"]')).toBeNull();
    expect(runtime.pause).not.toHaveBeenCalled();
  });

  it("shows and toggles the three shadow quality flag without touching sim state", async () => {
    const runtime = fakeRuntime({ tick: 0, tps: 4, speed: 1, paused: false });
    const onShadowQualityChange = vi.fn();
    const container = await mountPanel({
      status: "ready",
      boot: null,
      runtime,
      shadowQuality: "blob",
      onShadowQualityChange,
    });

    expect(container.querySelector('[data-testid="dev-panel-shadows"]')?.textContent).toBe("blob");
    const maps = container.querySelector(
      '[data-testid="dev-panel-shadows-maps"]',
    ) as HTMLButtonElement;
    expect(maps.getAttribute("aria-pressed")).toBe("false");
    maps.click();
    expect(onShadowQualityChange).toHaveBeenCalledWith("maps");
    expect(runtime.pause).not.toHaveBeenCalled();
  });

  it("shows and updates audio mute and per-channel volume controls", async () => {
    const runtime = fakeRuntime({ tick: 0, tps: 4, speed: 1, paused: false });
    const onAudioVolumeChange = vi.fn();
    const onAudioMutedChange = vi.fn();
    const container = await mountPanel({
      status: "ready",
      boot: null,
      runtime,
      audioSettings: {
        muted: false,
        reducedMotion: true,
        volumes: { ambient: 0.7, sfx: 0.6, music: 0.5, ui: 0.4 },
      },
      onAudioVolumeChange,
      onAudioMutedChange,
    });

    expect(container.querySelector('[data-testid="dev-panel-audio-state"]')?.textContent).toBe(
      "on · reduced",
    );
    const mute = container.querySelector(
      '[data-testid="dev-panel-audio-mute"]',
    ) as HTMLButtonElement;
    mute.click();
    expect(onAudioMutedChange).toHaveBeenCalledWith(true);

    const ambient = container.querySelector(
      '[data-testid="dev-panel-audio-ambient"]',
    ) as HTMLInputElement;
    expect(ambient.value).toBe("70");
    ambient.value = "25";
    ambient.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onAudioVolumeChange).toHaveBeenCalledWith("ambient", 0.25);
  });
});
