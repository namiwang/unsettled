import { useEffect, useState } from "react";

import type { SimRuntime } from "../../runtime/sim";

interface CitizenInspectorProps {
  readonly runtime: SimRuntime | null;
  readonly citizenId: number | null;
  readonly onClose: () => void;
}

const REFRESH_MS = 250;
type CitizenDetails = ReturnType<SimRuntime["sim"]["getCitizen"]>;

export function CitizenInspector({ runtime, citizenId, onClose }: CitizenInspectorProps) {
  const [citizen, setCitizen] = useState<CitizenDetails>(() => readCitizen(runtime, citizenId));

  useEffect(() => {
    setCitizen(readCitizen(runtime, citizenId));
    if (!runtime || citizenId === null) return undefined;
    const interval = window.setInterval(() => setCitizen(readCitizen(runtime, citizenId)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [citizenId, runtime]);

  if (citizenId === null || !citizen) return null;
  const partner = citizen.partnerId === null ? null : runtime?.sim.getCitizen(citizen.partnerId) ?? null;
  const parents = citizen.parentIds
    ? citizen.parentIds
        .map((parentId) => runtime?.sim.getCitizen(parentId))
        .filter((parent): parent is NonNullable<CitizenDetails> => parent !== null && parent !== undefined)
    : [];

  return (
    <aside className="building-inspector citizen-inspector" aria-label="citizen inspector">
      <header className="building-inspector__head">
        <h2>{citizen.name}</h2>
        <button type="button" aria-label="Close citizen inspector" onClick={onClose}>
          ×
        </button>
      </header>
      <dl className="building-inspector__body">
        <dt>State</dt>
        <dd>{citizen.lifeStage}</dd>
        <dt>Tile</dt>
        <dd>
          {citizen.tileX}, {citizen.tileY}
        </dd>
        <dt>Hunger</dt>
        <dd>{citizen.hunger}/25</dd>
        <dt>Cold</dt>
        <dd>{citizen.cold}/20</dd>
        <dt>Home</dt>
        <dd>{citizen.homeId === null ? "none" : "#" + citizen.homeId}</dd>
        <dt>Household</dt>
        <dd>{citizen.householdId === null ? "none" : "#" + citizen.householdId}</dd>
        {partner && (
          <>
            <dt>Partner</dt>
            <dd>{partner.name}</dd>
          </>
        )}
        {parents.length > 0 && (
          <>
            <dt>Parents</dt>
            <dd>{parents.map((parent) => parent.name).join(" · ")}</dd>
          </>
        )}
        {citizen.pregnant && (
          <>
            <dt>Expecting</dt>
            <dd>{citizen.gestationStart === null ? "yes" : "since tick " + citizen.gestationStart}</dd>
          </>
        )}
        <dt>Carry</dt>
        <dd>{citizen.carryResourceId ? citizen.carryResourceId.replace("resource.", "") + " " + citizen.carryCount : "empty"}</dd>
        <dt>Job</dt>
        <dd>{citizen.currentJobId === null ? "none" : "#" + citizen.currentJobId}</dd>
      </dl>
    </aside>
  );
}

function readCitizen(runtime: SimRuntime | null, citizenId: number | null): CitizenDetails {
  if (!runtime || citizenId === null) return null;
  return runtime.sim.getCitizen(citizenId);
}