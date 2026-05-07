import { TICKS_PER_YEAR } from "../../../runtime/calendar";
import type { DeathCause } from "../../../runtime/citizens";
import type { PopulationStatsSnapshot } from "../../../runtime/stats";
import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

const DEATH_CAUSES: readonly DeathCause[] = ["oldAge", "cold", "starvation", "sickness", "accident"];

export const migrationV5ToV6: Migration = {
  from: 5,
  to: 6,
  message: "v5 -> v6 lifecycle and population stats",
  apply: (body) => applyLifecycleDefaults(body),
};

export function applyLifecycleDefaults(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    households: body.households.map((household) => ({
      ...household,
      grief: household.grief ?? [],
    })),
    citizenNeeds: body.citizenNeeds
      .map((needs) => ({
        ...needs,
        hungerAccumulator: needs.hungerAccumulator ?? 0,
        starvationQuarters: needs.starvationQuarters ?? 0,
        coldQuarters: needs.coldQuarters ?? 0,
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: body.citizenIdentities
      .map((identity) => {
        const ageYears = Number.isFinite(identity.ageYears) ? identity.ageYears : 2;
        const bornAt = identity.bornAt ?? Math.trunc(body.tick) - Math.round(ageYears * TICKS_PER_YEAR);
        const deathCause = DEATH_CAUSES.includes(identity.deathCause as DeathCause)
          ? (identity.deathCause as DeathCause)
          : null;
        return {
          ...identity,
          ageYears,
          bornAt,
          lifespanYears: identity.lifespanYears ?? null,
          deceasedAt: identity.deceasedAt ?? null,
          deathCause,
          corpseUntil: identity.corpseUntil ?? null,
        };
      })
      .sort((left, right) => left.citizenId - right.citizenId),
    populationStats: normalizePopulationStats(body.populationStats),
  };
}

function normalizePopulationStats(value: PopulationStatsSnapshot | null | undefined): PopulationStatsSnapshot {
  return {
    samples: value?.samples ?? [],
    currentMonthBirths: Math.max(0, Math.trunc(value?.currentMonthBirths ?? 0)),
    currentMonthDeaths: Math.max(0, Math.trunc(value?.currentMonthDeaths ?? 0)),
    totalBirths: Math.max(0, Math.trunc(value?.totalBirths ?? 0)),
    totalDeaths: Math.max(0, Math.trunc(value?.totalDeaths ?? 0)),
    deathsByCause: {
      oldAge: Math.max(0, Math.trunc(value?.deathsByCause?.oldAge ?? 0)),
      cold: Math.max(0, Math.trunc(value?.deathsByCause?.cold ?? 0)),
      starvation: Math.max(0, Math.trunc(value?.deathsByCause?.starvation ?? 0)),
      sickness: Math.max(0, Math.trunc(value?.deathsByCause?.sickness ?? 0)),
      accident: Math.max(0, Math.trunc(value?.deathsByCause?.accident ?? 0)),
    },
    lastSampleMonth: Math.trunc(value?.lastSampleMonth ?? -1),
  };
}