import { useEffect, useState } from "react";

import type { CitizenNotification } from "../runtime/citizens";
import type { SimRuntime } from "../runtime/sim";
import { Icon } from "./shell/Icon";

interface WarningsPanelProps {
  readonly runtime: SimRuntime | null;
  readonly onSelectBuilding: (buildingId: number) => void;
  readonly onSelectCitizen: (citizenId: number) => void;
  readonly onSelectTile: (tile: WarningTile) => void;
  readonly onCenterTile: (tile: WarningTile) => void;
}

interface WarningTile {
  readonly x: number;
  readonly y: number;
}

const REFRESH_MS = 250;

export function WarningsPanel({
  runtime,
  onSelectBuilding,
  onSelectCitizen,
  onSelectTile,
  onCenterTile,
}: WarningsPanelProps) {
  const [warnings, setWarnings] = useState<readonly CitizenNotification[]>(() => readWarnings(runtime));

  useEffect(() => {
    setWarnings(readWarnings(runtime));
    if (!runtime) return undefined;
    const interval = window.setInterval(() => setWarnings(readWarnings(runtime)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime]);

  if (!runtime || warnings.length === 0) return null;

  return (
    <aside className="warnings-panel" aria-label="warnings">
      <header className="warnings-panel__head">
        <Icon name="warning" />Warnings
      </header>
      <ul className="warnings-panel__list">
        {warnings.slice(0, 5).map((warning) => (
          <li key={warning.id} className={"warnings-panel__item warnings-panel__item--" + warning.severity}>
            <button
              type="button"
              className="warnings-panel__message"
              onClick={() =>
                selectWarning(
                  warning,
                  onSelectBuilding,
                  onSelectCitizen,
                  onSelectTile,
                  onCenterTile,
                )
              }
            >
              {warning.message}
            </button>
            {warning.warningKind && (
              <button
                type="button"
                className="warnings-panel__snooze"
                aria-label={"Snooze " + warning.warningKind}
                onClick={() => runtime.sim.commandSnoozeWarning(warning.warningKind!)}
              >
                Snooze
              </button>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}

function readWarnings(runtime: SimRuntime | null): readonly CitizenNotification[] {
  if (!runtime) return [];
  return runtime.sim.getWarnings().slice(-10).reverse();
}

function selectWarning(
  warning: CitizenNotification,
  onSelectBuilding: (buildingId: number) => void,
  onSelectCitizen: (citizenId: number) => void,
  onSelectTile: (tile: WarningTile) => void,
  onCenterTile: (tile: WarningTile) => void,
): void {
  const tile = warningSourceTile(warning);
  if (tile) onCenterTile(tile);
  if (warning.buildingId !== null) {
    onSelectBuilding(warning.buildingId);
    return;
  }
  if (warning.citizenId !== null) {
    onSelectCitizen(warning.citizenId);
    return;
  }
  if (warning.tileX !== null && warning.tileY !== null) onSelectTile({ x: warning.tileX, y: warning.tileY });
}

function warningSourceTile(warning: CitizenNotification): WarningTile | null {
  return warning.tileX !== null && warning.tileY !== null
    ? { x: warning.tileX, y: warning.tileY }
    : null;
}
