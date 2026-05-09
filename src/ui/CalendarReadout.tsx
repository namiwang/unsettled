import { useEffect, useState } from "react";

import { weatherEventsStatusText } from "../runtime/calendar/weather-events";
import { outbreakStatusText } from "../runtime/disasters/outbreak";
import { quarantineStatusText } from "../runtime/policies/quarantine";
import type { SimRuntime } from "../runtime/sim";
import { Icon } from "./shell/Icon";

interface Props {
  readonly runtime: SimRuntime | null;
}

interface CalendarReadoutSnapshot {
  readonly year: number;
  readonly season: string;
  readonly month: number;
  readonly dayOfMonth: number;
  readonly temperatureC: number;
  readonly weatherStatus: string | null;
  readonly outbreakStatus: string | null;
  readonly quarantineStatus: string | null;
}

const REFRESH_MS = 250;

export function CalendarReadout({ runtime }: Props) {
  const [snapshot, setSnapshot] = useState<CalendarReadoutSnapshot | null>(() =>
    readSnapshot(runtime),
  );

  useEffect(() => {
    setSnapshot(readSnapshot(runtime));
    if (!runtime) return undefined;
    const interval = window.setInterval(() => setSnapshot(readSnapshot(runtime)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime]);

  if (!snapshot) return null;

  return (
    <div className="calendar-readout" aria-label="calendar and temperature">
      <span data-testid="calendar-readout-date">
        <Icon name="calendar" />{" "}
        Year {snapshot.year}, {snapshot.season}, Month {snapshot.month}, Day {snapshot.dayOfMonth}
      </span>
      <span className="calendar-readout__temp" data-testid="calendar-readout-temp">
        <Icon name="temp" />{" "}
        Temp {Math.round(snapshot.temperatureC)}°C
      </span>
      {snapshot.weatherStatus && (
        <span className="calendar-readout__weather" data-testid="calendar-readout-weather">
          Weather {snapshot.weatherStatus}
        </span>
      )}
      {snapshot.outbreakStatus && (
        <span className="calendar-readout__outbreak" data-testid="calendar-readout-outbreak">
          {snapshot.outbreakStatus}
        </span>
      )}
      {snapshot.quarantineStatus && (
        <span className="calendar-readout__quarantine" data-testid="calendar-readout-quarantine">
          {snapshot.quarantineStatus}
        </span>
      )}
    </div>
  );
}

function readSnapshot(runtime: SimRuntime | null): CalendarReadoutSnapshot | null {
  if (!runtime) return null;
  const calendar = runtime.sim.getCalendar();
  const environment = runtime.sim.getEnvironment();
  const weatherEvents = runtime.sim.getActiveWeatherEvents();
  return {
    year: calendar.year,
    season: calendar.season,
    month: calendar.month,
    dayOfMonth: calendar.dayOfMonth,
    temperatureC: environment.temperatureC,
    weatherStatus: weatherEventsStatusText(weatherEvents, runtime.getTick()),
    outbreakStatus: outbreakStatusText(runtime.sim.getOutbreakStatus()),
    quarantineStatus: quarantineStatusText(runtime.sim.getQuarantineStatus()),
  };
}
