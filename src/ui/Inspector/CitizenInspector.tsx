import { useEffect, useState } from "react";

import { TICKS_PER_DAY } from "../../runtime/calendar";
import type { SimRuntime } from "../../runtime/sim";
import { Icon } from "../shell/Icon";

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
  const household = citizen.householdId === null ? null : runtime?.sim.getHousehold(citizen.householdId) ?? null;
  const currentTick = runtime?.getTick() ?? 0;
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
          <Icon name="close" />
        </button>
      </header>
      <dl className="building-inspector__body">
        <dt>State</dt>
        <dd>{citizen.lifeStage}</dd>
        {citizen.professionId && (
          <>
            <dt>Profession</dt>
            <dd>{citizen.professionId.replace("profession.", "")}</dd>
          </>
        )}
        <dt>Age</dt>
        <dd>{formatAge(citizen.ageYears)} years</dd>
        {citizen.lifeStage === "dead" && (
          <>
            <dt>Died</dt>
            <dd>{deathText(citizen.deathCause, citizen.deceasedAt)}</dd>
          </>
        )}
        <dt>Tile</dt>
        <dd>
          {citizen.tileX}, {citizen.tileY}
        </dd>
        <dt>Hunger</dt>
        <dd>{citizen.hunger}/25</dd>
        <dt>Cold</dt>
        <dd>{citizen.cold}/20</dd>
        <dt>Health</dt>
        <dd title={healthTitle(citizen)}>{citizen.health}/10</dd>
        <dt>Happiness</dt>
        <dd title={happinessTitle(citizen)}>{citizen.happiness}/10</dd>
        <dt>Status</dt>
        <dd>{citizen.sick ? sickText(citizen, currentTick) : "healthy"}</dd>
        {citizen.sick && (
          <>
            <dt>Treatment</dt>
            <dd>{citizen.treatedAt === null ? "untreated" : "treated at tick " + citizen.treatedAt}</dd>
          </>
        )}
        <dt>Tool</dt>
        <dd>{citizen.toolDurability > 0 ? citizen.toolDurability + "/24" : "no tool"}</dd>
        <dt>Clothing</dt>
        <dd>{citizen.clothingDurability > 0 ? citizen.clothingDurability + "/48" : "none"}</dd>
        <dt>Education</dt>
        <dd>{educationText(citizen)}</dd>
        <dt>Worship</dt>
        <dd>{citizen.spiritualSatisfaction > 0 ? citizen.spiritualSatisfaction + "/10" : "unmet"}</dd>
        <dt>Home</dt>
        <dd>{citizen.homeId === null ? "none" : "#" + citizen.homeId}</dd>
        <dt>Household</dt>
        <dd>{citizen.householdId === null ? "none" : "#" + citizen.householdId}</dd>
        {household && (
          <>
            {/* eslint-disable-next-line no-restricted-syntax -- technical inspector field label */}
            <dt>Household Mood</dt>
            <dd title={griefTitle(household)}>
              {household.happiness}/10{griefPenalty(household) > 0 ? " · -" + griefPenalty(household) + " grief" : ""}
              {household.aleHappinessUntil !== null && household.aleHappinessUntil !== undefined && currentTick < household.aleHappinessUntil
                ? " · ale"
                : ""}
            </dd>
          </>
        )}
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

function formatAge(ageYears: number): string {
  if (!Number.isFinite(ageYears)) return "0.0";
  return ageYears.toFixed(1);
}

function deathText(cause: string | null, tick: number | null): string {
  const causeText = cause === null ? "unknown" : cause.replace(/([A-Z])/g, " $1").toLowerCase();
  return tick === null ? causeText : causeText + " at tick " + tick;
}

function healthTitle(citizen: NonNullable<CitizenDetails>): string {
  if (citizen.healthDrivers.length === 0) return "Baseline " + citizen.health + "/10";
  return citizen.healthDrivers
    .map((driver) => driver.label + " " + (driver.value > 0 ? "+" : "") + driver.value)
    .join(", ");
}

function happinessTitle(citizen: NonNullable<CitizenDetails>): string {
  if (citizen.happinessDrivers.length === 0) return "Baseline " + citizen.happiness + "/10";
  return citizen.happinessDrivers
    .map((driver) => driver.label + " " + (driver.value > 0 ? "+" : "") + driver.value)
    .join(", ");
}

function educationText(citizen: NonNullable<CitizenDetails>): string {
  if (citizen.educated) return "educated";
  if (citizen.schoolEligibleDays <= 0) return citizen.lifeStage === "child" ? "waiting" : "uneducated";
  const percent = Math.round((citizen.schoolAttendanceDays / citizen.schoolEligibleDays) * 100);
  return String(percent) + "% attendance";
}

function sickText(citizen: NonNullable<CitizenDetails>, currentTick: number): string {
  const sickStart = citizen.sickStart ?? currentTick;
  const remainingTicks = Math.max(0, sickStart + citizen.sickDurationTicks - currentTick);
  const remainingDays = Math.ceil(remainingTicks / TICKS_PER_DAY);
  return remainingDays <= 0 ? "sick" : "sick, " + remainingDays + "d left";
}

type HouseholdDetails = NonNullable<ReturnType<SimRuntime["sim"]["getHousehold"]>>;

function griefPenalty(household: HouseholdDetails): number {
  return household.grief.reduce((sum, grief) => sum + grief.remaining, 0);
}

function griefTitle(household: HouseholdDetails): string {
  const penalty = griefPenalty(household);
  return "Base 10" + (penalty > 0 ? ", -" + penalty + " grief" : "") + ", total " + household.happiness;
}

function readCitizen(runtime: SimRuntime | null, citizenId: number | null): CitizenDetails {
  if (!runtime || citizenId === null) return null;
  return runtime.sim.getCitizen(citizenId);
}
