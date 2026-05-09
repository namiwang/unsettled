import { useCallback, useEffect, useState } from "react";

import type { ProfessionDef } from "../engine/content/schema";
import { t } from "../i18n";
import { type QuarantineStatusSnapshot, quarantineStatusText } from "../runtime/policies/quarantine";
import type { SimRuntime } from "../runtime/sim";
import { Icon } from "./shell/Icon";

interface TownHallPanelProps {
  readonly runtime: SimRuntime | null;
  readonly professionDefs: readonly ProfessionDef[];
}

const REFRESH_MS = 500;

export function TownHallPanel({ runtime, professionDefs }: TownHallPanelProps) {
  const [open, setOpen] = useState(false);
  const [quotas, setQuotas] = useState<
    ReadonlyArray<{ professionId: string; target: number; current: number }>
  >([]);
  const [quarantine, setQuarantine] = useState<QuarantineStatusSnapshot | null>(null);

  useEffect(() => {
    if (!runtime) return undefined;
    const refresh = () => {
      setQuotas(runtime.sim.getProfessionQuotas());
      setQuarantine(runtime.sim.getQuarantineStatus());
    };
    refresh();
    const interval = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime]);

  const handleSetQuota = useCallback(
    (professionId: string, delta: number) => {
      if (!runtime) return;
      const quota = quotas.find((q) => q.professionId === professionId);
      if (!quota) return;
      const newTarget = Math.max(0, quota.target + delta);
      runtime.sim.commandSetProfessionQuota(professionId, newTarget);
      setQuotas(runtime.sim.getProfessionQuotas());
    },
    [runtime, quotas],
  );

  const handleToggleQuarantine = useCallback(() => {
    if (!runtime) return;
    const nextActive = !(quarantine?.active ?? false);
    runtime.sim.commandSetQuarantine(nextActive);
    setQuarantine(runtime.sim.getQuarantineStatus());
  }, [runtime, quarantine]);

  if (!runtime) return null;

  const workProfessions = professionDefs.filter(
    (prof) => prof.id !== "profession.student" && prof.requiredAge === "adult",
  );

  return (
    <section className="town-hall-panel" aria-label="professions">
      <button
        className="town-hall-panel__trigger"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="home" />{t("panel.professions")}
      </button>
      {open && (
        <div className="town-hall-panel__body">
          <header className="town-hall-panel__head">
            <h2>Professions</h2>
          </header>
          <div className="town-hall-panel__policy">
            <div>
              <strong>Quarantine</strong>
              <span>
                {quarantineStatusText(quarantine ?? runtime.sim.getQuarantineStatus()) ??
                  "Inactive"}
              </span>
            </div>
            <button
              type="button"
              className="town-hall-panel__policy-btn"
              onClick={handleToggleQuarantine}
            >
              {quarantine?.active ? "Lift" : "Declare"}
            </button>
          </div>
          <div className="town-hall-panel__rows">
            {workProfessions.map((prof) => {
              const quota = quotas.find((q) => q.professionId === prof.id);
              const target = quota?.target ?? 0;
              const current = quota?.current ?? 0;
              return (
                <div key={prof.id} className="town-hall-panel__row">
                  <span className="town-hall-panel__name">{prof.name}</span>
                  <div className="town-hall-panel__controls">
                    <button
                      type="button"
                      className="town-hall-panel__btn"
                      onClick={() => handleSetQuota(prof.id, -1)}
                      disabled={target === 0}
                      aria-label={`decrease ${prof.name}`}
                    >
                      <Icon name="minus" />
                    </button>
                    <span className="town-hall-panel__value">
                      {current}/{target}
                    </span>
                    <button
                      type="button"
                      className="town-hall-panel__btn"
                      onClick={() => handleSetQuota(prof.id, 1)}
                      aria-label={`increase ${prof.name}`}
                    >
                      <Icon name="plus" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
