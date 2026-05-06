import { useCallback, useEffect, useMemo, useState } from "react";

import { type Speed,SPEEDS } from "../../engine/clock";
import type { AppStatus, BootResult } from "../../engine/content/loader";
import type { SimRuntime, SimRuntimeStats } from "../../runtime/sim";

interface Props {
  status: AppStatus;
  boot: BootResult | null;
  runtime: SimRuntime | null;
}

const ECS_FRAMEWORK_VERSION =
  typeof __ECS_FRAMEWORK_VERSION__ !== "undefined" ? __ECS_FRAMEWORK_VERSION__ : "unknown";
const ENGINE_VERSION =
  typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown";

const STATS_REFRESH_MS = 250;

const PLACEHOLDER_STATS: SimRuntimeStats = {
  tick: 0,
  tps: 0,
  speed: 1,
  paused: false,
};

/**
 * Dev-only diagnostic panel. Renders live sim stats (tick/tps/speed/paused)
 * when a `SimRuntime` is provided, and reserves a row for worker status
 * (phase 5). Refreshes at 4 Hz so render cost is bounded.
 */
export function DevPanel({ status, boot, runtime }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [stats, setStats] = useState<SimRuntimeStats | null>(
    runtime ? runtime.getStats() : null,
  );

  const toggle = useCallback(() => setCollapsed((c) => !c), []);

  useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      if (ev.key === "~" || ev.key === "`") {
        if (
          ev.target instanceof HTMLElement &&
          (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA")
        ) {
          return;
        }
        ev.preventDefault();
        setCollapsed((c) => !c);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Poll runtime stats at 4 Hz instead of subscribing per-tick: panel
  // refreshes are display concerns and must not contend with sim ticks.
  useEffect(() => {
    if (!runtime) return undefined;
    setStats(runtime.getStats());
    const id = window.setInterval(() => {
      setStats(runtime.getStats());
    }, STATS_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [runtime]);

  const contentVersion = boot && boot.ok ? boot.manifest.contentVersion : "—";
  const lastError =
    boot && !boot.ok && boot.errors.length > 0
      ? `${boot.errors[0]?.path}: ${boot.errors[0]?.message}`
      : null;

  const live = stats ?? PLACEHOLDER_STATS;
  const simReady = runtime !== null;

  const onPause = useCallback(() => {
    if (!runtime) return;
    if (runtime.paused()) runtime.resume();
    else runtime.pause();
  }, [runtime]);

  const onStep = useCallback(() => runtime?.stepOne(), [runtime]);
  const onSpeed = useCallback(
    (speed: Speed) => () => runtime?.setSpeed(speed),
    [runtime],
  );

  const speedButtons = useMemo(() => SPEEDS.map((s) => s), []);

  return (
    <aside
      className={`dev-panel ${collapsed ? "dev-panel--collapsed" : ""}`}
      aria-label="developer panel"
      data-testid="dev-panel"
    >
      <header className="dev-panel__head" onClick={toggle} role="button" tabIndex={0}>
        <span className="dev-panel__title">unsettled · dev</span>
        <span className="dev-panel__toggle">{collapsed ? "[+]" : "[−]"}</span>
      </header>
      <div className="dev-panel__body">
        <span className="dev-panel__label">app</span>
        <span className={`dev-panel__value dev-panel__value--${statusKind(status)}`}>{status}</span>

        <span className="dev-panel__label">engine</span>
        <span className="dev-panel__value">{ENGINE_VERSION}</span>

        <span className="dev-panel__label">ecs-framework</span>
        <span className="dev-panel__value">{ECS_FRAMEWORK_VERSION}</span>

        <span className="dev-panel__label">content</span>
        <span className="dev-panel__value">base@{contentVersion}</span>

        <span className="dev-panel__label">sim</span>
        <span
          className={`dev-panel__value dev-panel__value--${simReady ? (live.paused ? "warn" : "ok") : "placeholder"}`}
          data-testid="dev-panel-sim"
        >
          {simReady ? (live.paused ? "paused" : "running") : "—"}
        </span>

        <span className="dev-panel__label">tick</span>
        <span
          className={`dev-panel__value ${simReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-tick"
        >
          {simReady ? live.tick.toString() : "—"}
        </span>

        <span className="dev-panel__label">tps</span>
        <span
          className={`dev-panel__value ${simReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-tps"
        >
          {simReady ? live.tps.toFixed(1) : "—"}
        </span>

        <span className="dev-panel__label">speed</span>
        <span
          className={`dev-panel__value ${simReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-speed"
        >
          {simReady ? `${live.speed}×` : "—"}
        </span>

        <span className="dev-panel__label">worker</span>
        <span className="dev-panel__value dev-panel__value--placeholder">— (phase 5)</span>

        <span className="dev-panel__label">last error</span>
        <span
          className={`dev-panel__value ${lastError ? "dev-panel__value--error" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-last-error"
        >
          {lastError ?? "—"}
        </span>
      </div>
      {simReady && (
        <div className="dev-panel__controls" data-testid="dev-panel-controls">
          <button
            type="button"
            onClick={onPause}
            data-testid="dev-panel-pause"
            aria-pressed={live.paused}
          >
            {live.paused ? "▶ resume" : "❚❚ pause"}
          </button>
          <button
            type="button"
            onClick={onStep}
            data-testid="dev-panel-step"
            disabled={!live.paused}
            title="step one tick (paused only)"
          >
            ▷ step
          </button>
          {speedButtons.map((s) => (
            <button
              key={s}
              type="button"
              onClick={onSpeed(s)}
              data-testid={`dev-panel-speed-${s}`}
              aria-pressed={live.speed === s}
              className={live.speed === s ? "is-active" : undefined}
            >
              {s}×
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}

function statusKind(s: AppStatus): "ok" | "warn" | "error" {
  if (s === "ready") return "ok";
  if (s === "error") return "error";
  return "warn";
}
