import { useCallback, useEffect, useMemo, useState } from "react";

import type { BuildingSnapshot, SimRuntime } from "../../runtime/sim";

interface BuildingInspectorProps {
  readonly runtime: SimRuntime | null;
  readonly buildingId: number | null;
  readonly onClose: () => void;
}

const REFRESH_MS = 250;

export function BuildingInspector({ runtime, buildingId, onClose }: BuildingInspectorProps) {
  const [building, setBuilding] = useState<BuildingSnapshot | null>(() => readBuilding(runtime, buildingId));
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setBuilding(readBuilding(runtime, buildingId));
    if (!runtime || buildingId === null) return undefined;
    const interval = window.setInterval(() => setBuilding(readBuilding(runtime, buildingId)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [buildingId, runtime]);

  useEffect(() => {
    if (!confirming) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirming(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirming]);

  const costText = useMemo(() => {
    if (!building || building.buildCost.length === 0) return "none";
    return building.buildCost
      .map((line) => line.resourceId.replace("resource.", "") + " " + line.delivered + "/" + line.required)
      .join(" · ");
  }, [building]);

  const demolish = useCallback(() => {
    if (!runtime || !building) return;
    runtime.sim.commandDemolishBuilding(building.id);
    setConfirming(false);
    onClose();
  }, [building, onClose, runtime]);

  if (buildingId === null || !building) return null;
  const needsConfirmation = building.state !== "built";

  return (
    <aside className="building-inspector" aria-label="building inspector">
      <header className="building-inspector__head">
        <h2>{building.name}</h2>
        <button type="button" aria-label="Close inspector" onClick={onClose}>
          ×
        </button>
      </header>
      <dl className="building-inspector__body">
        <dt>State</dt>
        <dd>{building.state}</dd>
        <dt>Progress</dt>
        <dd>{building.progress}%</dd>
        <dt>Materials</dt>
        <dd>{costText}</dd>
        <dt>Labor</dt>
        <dd>
          {building.laborDone}/{building.laborRequired}
        </dd>
        <dt>Capacity</dt>
        <dd>
          {building.occupants}/{building.capacity}
        </dd>
      </dl>
      <button
        type="button"
        className="building-inspector__demolish"
        onClick={() => (needsConfirmation ? setConfirming(true) : demolish())}
      >
        Demolish
      </button>
      {confirming && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setConfirming(false)}>
          <div
            className="demolish-modal"
            role="dialog"
            aria-modal="true"
            aria-label={"Demolish " + building.name}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <p>Demolish {building.name}?</p>
            <div className="demolish-modal__actions">
              <button type="button" onClick={() => setConfirming(false)} autoFocus>
                Cancel
              </button>
              <button type="button" onClick={demolish} className="building-inspector__demolish">
                Demolish
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

function readBuilding(runtime: SimRuntime | null, buildingId: number | null): BuildingSnapshot | null {
  if (!runtime || buildingId === null) return null;
  return runtime.sim.getBuilding(buildingId);
}
