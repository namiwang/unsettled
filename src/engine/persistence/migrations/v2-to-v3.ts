import type { CalendarSnapshot } from "../../../runtime/calendar";
import type { EnvironmentSnapshot } from "../../../runtime/world";
import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

const DEFAULT_CALENDAR: CalendarSnapshot = {
  year: 1,
  month: 1,
  week: 1,
  day: 1,
  dayOfMonth: 1,
  dayOfYear: 1,
  hour: 0,
  season: "Spring",
};

const DEFAULT_ENVIRONMENT: EnvironmentSnapshot = {
  temperatureC: 8,
  tileHeatC: 8,
  coldWarningEmitted: false,
};

export const migrationV2ToV3: Migration = {
  from: 2,
  to: 3,
  message: "v2 -> v3 calendar and cold defaults",
  apply: (body) => applyCalendarDefaults(body),
};

export function applyCalendarDefaults(body: SerializedSaveBody): SerializedSaveBody {
  const isPreCalendarSave = body.calendar === null;
  const citizens = body.citizens.map((citizen) => ({ ...citizen, cold: citizen.cold ?? 0 }));
  const needsByCitizen = new Map(
    body.citizenNeeds.map((needs) => [needs.citizenId, { ...needs, cold: needs.cold ?? 0 }]),
  );
  for (const citizen of citizens) {
    if (!needsByCitizen.has(citizen.id)) {
      needsByCitizen.set(citizen.id, {
        citizenId: citizen.id,
        hunger: citizen.hunger ?? 17,
        cold: 0,
      });
    }
  }
  return {
    ...body,
    tick: isPreCalendarSave ? 0 : body.tick,
    calendar: body.calendar ?? DEFAULT_CALENDAR,
    environment: body.environment ?? DEFAULT_ENVIRONMENT,
    citizens,
    citizenNeeds: Array.from(needsByCitizen.values()).sort(
      (left, right) => left.citizenId - right.citizenId,
    ),
  };
}
