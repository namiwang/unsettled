import { HEALTH_BASELINE } from "../../../runtime/health";
import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

export const migrationV8ToV9: Migration = {
  from: 8,
  to: 9,
  message: "v8 -> v9 health and sickness",
  apply: (body) => applyHealthDefaults(body),
};

export function applyHealthDefaults(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    citizens: body.citizens
      .map((citizen) => ({
        ...citizen,
        health: clampHealth(citizen.health ?? HEALTH_BASELINE),
        healthDrivers: citizen.healthDrivers ?? [],
        sick: citizen.sick ?? false,
        sickStart: citizen.sickStart ?? null,
        sickDurationTicks: Math.max(0, Math.trunc(citizen.sickDurationTicks ?? 0)),
        treatedAt: citizen.treatedAt ?? null,
        treatmentsReceived: Math.max(0, Math.trunc(citizen.treatmentsReceived ?? 0)),
      }))
      .sort((left, right) => left.id - right.id),
    citizenNeeds: body.citizenNeeds
      .map((needs) => ({
        ...needs,
        health: clampHealth(needs.health ?? HEALTH_BASELINE),
        healthDrivers: needs.healthDrivers ?? [],
        sick: needs.sick ?? false,
        sickStart: needs.sickStart ?? null,
        sickDurationTicks: Math.max(0, Math.trunc(needs.sickDurationTicks ?? 0)),
        treatedAt: needs.treatedAt ?? null,
        treatmentsReceived: Math.max(0, Math.trunc(needs.treatmentsReceived ?? 0)),
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
    jobs: body.jobs.map((job) =>
      job.kind === "buildingGather" && job.requiredProfessionId === undefined
        ? { ...job, requiredProfessionId: "profession.gatherer" }
        : job,
    ),
  };
}

function clampHealth(value: number): number {
  if (!Number.isFinite(value)) return HEALTH_BASELINE;
  return Math.min(10, Math.max(0, Math.trunc(value)));
}