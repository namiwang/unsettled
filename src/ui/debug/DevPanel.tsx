import { useCallback, useEffect, useState } from "react";

import type { AppStatus, BootResult } from "../../engine/content/loader";

interface Props {
  status: AppStatus;
  boot: BootResult | null;
}

const ECS_FRAMEWORK_VERSION =
  typeof __ECS_FRAMEWORK_VERSION__ !== "undefined" ? __ECS_FRAMEWORK_VERSION__ : "unknown";
const ENGINE_VERSION =
  typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown";

/**
 * Dev-only diagnostic panel. Reserves rows for sim/worker fields so phase 2
 * (TPS, tick, speed) and phase 5 (worker status) can drop in without
 * reshaping the layout.
 */
export function DevPanel({ status, boot }: Props) {
  const [collapsed, setCollapsed] = useState(false);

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

  const contentVersion = boot && boot.ok ? boot.manifest.contentVersion : "—";
  const lastError =
    boot && !boot.ok && boot.errors.length > 0
      ? `${boot.errors[0]?.path}: ${boot.errors[0]?.message}`
      : null;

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
        <span className="dev-panel__value dev-panel__value--placeholder">— (phase 2)</span>

        <span className="dev-panel__label">tick</span>
        <span className="dev-panel__value dev-panel__value--placeholder">—</span>

        <span className="dev-panel__label">tps</span>
        <span className="dev-panel__value dev-panel__value--placeholder">—</span>

        <span className="dev-panel__label">speed</span>
        <span className="dev-panel__value dev-panel__value--placeholder">—</span>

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
    </aside>
  );
}

function statusKind(s: AppStatus): "ok" | "warn" | "error" {
  if (s === "ready") return "ok";
  if (s === "error") return "error";
  return "warn";
}
