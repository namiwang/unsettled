import { useEffect, useState } from "react";

import type { CitizenNotification } from "../runtime/citizens";
import type { SimRuntime } from "../runtime/sim";
import { Icon } from "./shell/Icon";

interface EventLogProps {
  readonly runtime: SimRuntime | null;
}

const REFRESH_MS = 250;

export function EventLog({ runtime }: EventLogProps) {
  const [events, setEvents] = useState<readonly CitizenNotification[]>(() => readEvents(runtime));

  useEffect(() => {
    setEvents(readEvents(runtime));
    if (!runtime) return undefined;
    const interval = window.setInterval(() => setEvents(readEvents(runtime)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime]);

  if (!runtime || events.length === 0) return null;

  return (
    <aside className="event-log" aria-label="event log">
      <header className="event-log__head">
        <Icon name="event" />Events
      </header>
      <ol className="event-log__list" aria-live="polite" aria-relevant="additions text">
        {events.slice(0, 8).map((event) => (
          <li key={event.id} className="event-log__item">
            <span className="event-log__tick">{event.tick}</span>
            <span>{event.message}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function readEvents(runtime: SimRuntime | null): readonly CitizenNotification[] {
  if (!runtime) return [];
  return runtime.sim
    .getNotifications()
    .slice(-20)
    .reverse();
}
