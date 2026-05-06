import { useEffect, useState } from "react";

import {
  type AppStatus,
  bootContent,
  type BootResult,
} from "../../engine/content/loader";
import { createSimRuntime, type SimRuntime } from "../../runtime/sim";
import { DevPanel } from "../debug/DevPanel";

const DEFAULT_SIM_SEED = 1n;

declare global {
  interface Window {
    __sim?: SimRuntime;
  }
}

export function App() {
  const [status, setStatus] = useState<AppStatus>("booting");
  const [boot, setBoot] = useState<BootResult | null>(null);
  const [runtime, setRuntime] = useState<SimRuntime | null>(null);

  useEffect(() => {
    let cancelled = false;
    bootContent()
      .then((result) => {
        if (cancelled) return;
        setBoot(result);
        setStatus(result.ok ? "ready" : "error");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setBoot({ ok: false, errors: [{ path: "(boot)", message: msg }] });
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Spin up the sim once content is ready. The runtime owns the clock,
  // tick counter, and RAF loop; in dev we expose it via `window.__sim`
  // for console poking.
  useEffect(() => {
    if (!boot || !boot.ok) return undefined;
    const sim = createSimRuntime({
      seed: DEFAULT_SIM_SEED,
      contentVersion: `base@${boot.manifest.contentVersion}`,
    });
    sim.start();
    setRuntime(sim);

    const onVisibility = () => {
      if (document.hidden) sim.pause();
      else sim.resume();
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (import.meta.env.DEV) {
      window.__sim = sim;
    }

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (import.meta.env.DEV && window.__sim === sim) {
        delete window.__sim;
      }
      sim.dispose();
    };
  }, [boot]);

  return (
    <div className="app-shell" role="main">
      <h1 className="app-shell__title">unsettled — bootstrap</h1>
      <p className="app-shell__subtitle">
        phase 1 · status: <span>{status}</span>
      </p>
      {status === "error" && boot && !boot.ok && (
        <pre className="app-shell__error" aria-live="polite">
          {boot.errors.map((e) => `${e.path}: ${e.message}`).join("\n")}
        </pre>
      )}
      {import.meta.env.DEV && <DevPanel status={status} boot={boot} runtime={runtime} />}
    </div>
  );
}
