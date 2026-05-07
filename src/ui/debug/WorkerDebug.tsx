import { useEffect, useState } from "react";

import type { SimRuntime, WorkerTelemetrySnapshot } from "../../runtime/sim";

interface Props {
  runtime: SimRuntime | null;
}

const EMPTY_TELEMETRY: WorkerTelemetrySnapshot = {
  status: "booting",
  messagesPerSecond: 0,
  queueDepth: 0,
  lastRttMs: 0,
  workerTps: 0,
  lastPayloadBytes: 0,
  lastError: null,
};

const REFRESH_MS = 250;

export function WorkerDebug({ runtime }: Props) {
  const [telemetry, setTelemetry] = useState<WorkerTelemetrySnapshot>(() => readTelemetry(runtime));

  useEffect(() => {
    if (!runtime) {
      setTelemetry(EMPTY_TELEMETRY);
      return undefined;
    }
    setTelemetry(readTelemetry(runtime));
    const id = window.setInterval(() => {
      setTelemetry(readTelemetry(runtime));
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [runtime]);

  return (
    <>
      <span className="dev-panel__label">worker</span>
      <span
        className={`dev-panel__value dev-panel__value--${statusKind(telemetry.status)}`}
        data-testid="worker-debug-status"
      >
        {formatStatus(telemetry)}
      </span>

      <span className="dev-panel__label">queue</span>
      <span className="dev-panel__value" data-testid="worker-debug-queue">
        {telemetry.queueDepth}
      </span>

      <span className="dev-panel__label">rtt</span>
      <span className="dev-panel__value" data-testid="worker-debug-rtt">
        {telemetry.lastRttMs.toFixed(2)} ms
      </span>

      <span className="dev-panel__label">worker tps</span>
      <span className="dev-panel__value" data-testid="worker-debug-tps">
        {telemetry.workerTps.toFixed(1)}
      </span>

      <span className="dev-panel__label">payload</span>
      <span className="dev-panel__value" data-testid="worker-debug-payload">
        {formatBytes(telemetry.lastPayloadBytes)}
      </span>
    </>
  );
}

function formatStatus(telemetry: WorkerTelemetrySnapshot): string {
  const base = `${telemetry.status} · msgs/s ${telemetry.messagesPerSecond.toFixed(1)}`;
  return telemetry.lastError ? `${base} · ${telemetry.lastError}` : base;
}

function statusKind(
  status: WorkerTelemetrySnapshot["status"],
): "ok" | "warn" | "error" | "placeholder" {
  if (status === "ready") return "ok";
  if (status === "error") return "error";
  if (status === "disabled") return "placeholder";
  return "warn";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function readTelemetry(runtime: SimRuntime | null): WorkerTelemetrySnapshot {
  return runtime?.getWorkerTelemetry?.() ?? { ...EMPTY_TELEMETRY, status: "disabled" };
}
