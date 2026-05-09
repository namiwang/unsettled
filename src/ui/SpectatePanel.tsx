import { useEffect, useMemo, useRef, useState } from "react";

import { t } from "../i18n";
import { createSpectatePeerEndpoint, type PeerEndpoint } from "../multiplayer/peer";
import { createSpectateInvite } from "../multiplayer/signaling";
import { createSpectateHost, type SpectateHost } from "../multiplayer/spectate";
import type { SimRuntime } from "../runtime/sim";

export interface SpectatePanelProps {
  readonly runtime: SimRuntime | null;
  readonly viewerCount?: number;
}

export function SpectatePanel({ runtime, viewerCount = 0 }: SpectatePanelProps) {
  const [enabled, setEnabled] = useState(false);
  const [liveViewerCount, setLiveViewerCount] = useState(viewerCount);
  const hostRef = useRef<SpectateHost | null>(null);
  const endpointRef = useRef<PeerEndpoint | null>(null);
  const sessionId = useMemo(() => `local-${runtime?.sim.getWorld().seed.toString() ?? "pending"}`, [runtime]);
  const invite = useMemo(() => {
    if (typeof window === "undefined") return createSpectateInvite("http://localhost", "local");
    return createSpectateInvite(window.location.origin, sessionId);
  }, [sessionId]);

  useEffect(() => {
    if (!enabled || !runtime) return undefined;
    const endpoint = createSpectatePeerEndpoint(sessionId, `host-${sessionId}`);
    const host = createSpectateHost({ runtime });
    endpointRef.current = endpoint;
    hostRef.current = host;
    const disconnect = host.connect(endpoint);
    setLiveViewerCount(host.viewerCount());
    const timer = window.setInterval(() => setLiveViewerCount(host.viewerCount()), 1000);
    return () => {
      window.clearInterval(timer);
      disconnect();
      host.dispose();
      endpoint.close("host closed");
      if (hostRef.current === host) hostRef.current = null;
      if (endpointRef.current === endpoint) endpointRef.current = null;
      setLiveViewerCount(0);
    };
  }, [enabled, runtime, sessionId]);

  return (
    <section className="spectate-panel" aria-label={t("spectate.panel")}>
      <button
        type="button"
        className="spectate-panel__trigger"
        onClick={() => setEnabled((current) => !current)}
        disabled={!runtime}
        aria-expanded={enabled}
      >
        {t("spectate.share")}
      </button>
      {enabled && (
        <div className="spectate-panel__body">
          <label>
            <span>{t("spectate.invite")}</span>
            <input readOnly value={invite.url} />
          </label>
          <p>{t("spectate.viewers", { count: liveViewerCount })}</p>
          <p>{enabled ? t("spectate.hosting") : t("spectate.disabled")}</p>
          <p>{t("spectate.readOnly")}</p>
        </div>
      )}
    </section>
  );
}
