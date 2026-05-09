import { useEffect, useState } from "react";

import type { SessionPlayer as SessionPlayerEngine } from "../engine/session/player";
import type { SimSnapshot } from "../engine/snapshot";
import { t } from "../i18n";
import { type Speed, SPEEDS } from "../runtime/sim";

export interface SessionPlayerProps {
  readonly player: SessionPlayerEngine;
  readonly onSnapshot?: (snapshot: SimSnapshot) => void;
}

const PLAYBACK_STEP_MS = 250;

export function SessionPlayer({ player, onSnapshot }: SessionPlayerProps) {
  const [tick, setTick] = useState(() => player.currentTick());
  const [speed, setSpeed] = useState<Speed>(1);

  useEffect(() => {
    const snapshot = player.currentSnapshot();
    setTick(snapshot.state.tick);
    onSnapshot?.(snapshot);
  }, [onSnapshot, player]);

  useEffect(() => {
    if (tick >= player.durationTicks) return undefined;
    const timer = window.setInterval(() => {
      const snapshot = player.advance(speed);
      setTick(snapshot.state.tick);
      onSnapshot?.(snapshot);
    }, PLAYBACK_STEP_MS);
    return () => window.clearInterval(timer);
  }, [onSnapshot, player, speed, tick]);

  const seek = (targetTick: number) => {
    const snapshot = player.seek(targetTick);
    setTick(snapshot.state.tick);
    onSnapshot?.(snapshot);
  };
  return (
    <section className="session-player" aria-label={t("session.player")}>
      <div className="session-player__head">
        <strong>{t("session.readOnly")}</strong>
        <span>{t("session.tick", { tick })}</span>
      </div>
      <input
        type="range"
        min={0}
        max={player.durationTicks}
        value={tick}
        onChange={(event) => seek(Number(event.target.value))}
        aria-label={t("session.scrubber")}
      />
      <div className="session-player__speeds" role="group" aria-label={t("session.speed")}>
        {SPEEDS.map((candidate) => (
          <button
            key={candidate}
            type="button"
            className={candidate === speed ? "is-active" : undefined}
            onClick={() => setSpeed(candidate)}
            aria-pressed={candidate === speed}
          >
            {candidate}×
          </button>
        ))}
      </div>
    </section>
  );
}
