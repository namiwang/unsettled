import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";

import type { ResourceDef } from "../engine/content/schema";
import type { SimRuntime } from "../runtime/sim";
import { Icon } from "./shell/Icon";

interface ResourceLimitsPanelProps {
  readonly runtime: SimRuntime | null;
  readonly resources: readonly ResourceDef[];
}

const REFRESH_MS = 250;

export function ResourceLimitsPanel({ runtime, resources }: ResourceLimitsPanelProps) {
  const [open, setOpen] = useState(false);
  const [limits, setLimits] = useState(() => runtime?.sim.getResourceLimits() ?? []);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const resourceNames = useMemo(
    () => new Map(resources.map((resource) => [resource.id, resource.name])),
    [resources],
  );

  useEffect(() => {
    setLimits(runtime?.sim.getResourceLimits() ?? []);
    if (!runtime) return undefined;
    const interval = window.setInterval(
      () => setLimits(runtime.sim.getResourceLimits()),
      REFRESH_MS,
    );
    return () => window.clearInterval(interval);
  }, [runtime]);

  const atLimit = limits.filter((line) => line.atLimit);

  return (
    <section className="resource-limits-panel" aria-label="resource limits">
      <button
        type="button"
        className="resource-limits-panel__trigger"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
      >
        <Icon name="limits" />Limits{atLimit.length > 0 ? " " + atLimit.length : ""}
      </button>
      {open && (
        <div className="resource-limits-panel__body">
          <header className="resource-limits-panel__head">
            <h2>Limits</h2>
            <span>{atLimit.length}</span>
          </header>
          <div className="resource-limits-panel__table" role="table" aria-label="resource caps">
            <div role="row" className="resource-limits-panel__row resource-limits-panel__row--head">
              <span role="columnheader">Resource</span>
              <span role="columnheader">Stored</span>
              <span role="columnheader">Cap</span>
            </div>
            {limits.map((line) => {
              const value = drafts[line.resourceId] ?? (line.cap === null ? "" : String(line.cap));
              return (
                <div
                  role="row"
                  className={
                    line.atLimit
                      ? "resource-limits-panel__row is-at-limit"
                      : "resource-limits-panel__row"
                  }
                  key={line.resourceId}
                >
                  <span role="cell">
                    {resourceNames.get(line.resourceId) ?? resourceLabel(line.resourceId)}
                  </span>
                  <span role="cell">{line.total}</span>
                  <input
                    aria-label={
                      (resourceNames.get(line.resourceId) ?? resourceLabel(line.resourceId)) +
                      " cap"
                    }
                    value={value}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [line.resourceId]: event.target.value,
                      }))
                    }
                    onBlur={() => applyLimit(runtime, line.resourceId, value, setDrafts)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      applyLimit(runtime, line.resourceId, value, setDrafts);
                      event.currentTarget.blur();
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function applyLimit(
  runtime: SimRuntime | null,
  resourceId: string,
  value: string,
  setDrafts: Dispatch<SetStateAction<Record<string, string>>>,
): void {
  if (!runtime) return;
  const trimmed = value.trim();
  const cap = trimmed === "" ? null : Math.max(0, Math.trunc(Number(trimmed)));
  runtime.sim.commandSetResourceLimit(resourceId, Number.isFinite(cap) ? cap : null);
  setDrafts((current) => {
    const next = { ...current };
    delete next[resourceId];
    return next;
  });
}

function resourceLabel(resourceId: string): string {
  return resourceId.replace(/^resource\./, "").replace(/_/g, " ");
}
