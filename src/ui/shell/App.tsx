import { useEffect, useState } from "react";

import {
  type AppStatus,
  bootContent,
  type BootResult,
} from "../../engine/content/loader";
import { DevPanel } from "../debug/DevPanel";

export function App() {
  const [status, setStatus] = useState<AppStatus>("booting");
  const [boot, setBoot] = useState<BootResult | null>(null);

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
      {import.meta.env.DEV && <DevPanel status={status} boot={boot} />}
    </div>
  );
}
