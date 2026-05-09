import {
  type ChangeEvent,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  AUDIO_CHANNELS,
  type AudioBusSettings,
  type AudioChannel,
} from "../../audio/AudioBus";
import type { AppStatus, BootResult } from "../../engine/content/loader";
import { RAW_MATERIAL_FLAGS, type RawMaterialFlag } from "../../engine/content/schema";
import type { PickedTile } from "../../render/picking";
import type { RenderStatsSnapshot } from "../../render/stats";
import {
  DEFAULT_SHADOW_QUALITY,
  SHADOW_QUALITIES,
  type ShadowQuality,
} from "../../render/three/lighting/shadows";
import { weatherEventsStatusText } from "../../runtime/calendar/weather-events";
import type { CitizenNotification } from "../../runtime/citizens";
import type { PathfindingDiagnostics } from "../../runtime/pathfinding";
import type { SimRuntime, SimRuntimeStats } from "../../runtime/sim";
import { type Speed, SPEEDS } from "../../runtime/sim";
import { Icon } from "../shell/Icon";
import {
  DEBUG_OVERLAYS,
  EMPTY_OVERLAYS,
  isOverlayEnabled,
  type OverlayMask,
  overlayMaskFromDigit,
} from "./overlays";
import { WorkerDebug } from "./WorkerDebug";

interface Props {
  status: AppStatus;
  boot: BootResult | null;
  runtime: SimRuntime | null;
  renderStats?: RenderStatsSnapshot | null;
  pickedTile?: PickedTile | null;
  overlayMask?: OverlayMask;
  selectedCitizenIds?: readonly number[];
  onOverlayMaskChange?: Dispatch<SetStateAction<OverlayMask>>;
  useWorker?: boolean;
  onUseWorkerChange?: (useWorker: boolean) => void;
  shadowQuality?: ShadowQuality;
  onShadowQualityChange?: (quality: ShadowQuality) => void;
  audioSettings?: AudioBusSettings;
  onAudioVolumeChange?: (channel: AudioChannel, volume: number) => void;
  onAudioMutedChange?: (muted: boolean) => void;
}

const ECS_FRAMEWORK_VERSION =
  typeof __ECS_FRAMEWORK_VERSION__ !== "undefined" ? __ECS_FRAMEWORK_VERSION__ : "unknown";
const ENGINE_VERSION = typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown";

const STATS_REFRESH_MS = 250;

const PLACEHOLDER_STATS: SimRuntimeStats = {
  tick: 0,
  tps: 0,
  speed: 1,
  paused: false,
  simMs: 0,
};

const DEFAULT_AUDIO_SETTINGS: AudioBusSettings = {
  muted: false,
  reducedMotion: false,
  volumes: {
    ambient: 0.55,
    sfx: 0.8,
    music: 0.45,
    ui: 0.7,
  },
};

export function DevPanel({
  status,
  boot,
  runtime,
  renderStats = null,
  pickedTile = null,
  overlayMask = EMPTY_OVERLAYS,
  selectedCitizenIds = [],
  onOverlayMaskChange,
  useWorker = false,
  onUseWorkerChange,
  shadowQuality = DEFAULT_SHADOW_QUALITY,
  onShadowQualityChange,
  audioSettings = DEFAULT_AUDIO_SETTINGS,
  onAudioVolumeChange,
  onAudioMutedChange,
}: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [stats, setStats] = useState<SimRuntimeStats | null>(runtime ? runtime.getStats() : null);

  const toggle = useCallback(() => setCollapsed((c) => !c), []);

  useEffect(() => {
    if (!runtime) return undefined;
    setStats(runtime.getStats());
    const id = window.setInterval(() => {
      setStats(runtime.getStats());
    }, STATS_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [runtime]);

  const contentVersion = boot && boot.ok ? boot.manifest.contentVersion : "—";
  const lastError =
    boot && !boot.ok && boot.errors.length > 0
      ? `${boot.errors[0]?.path}: ${boot.errors[0]?.message}`
      : null;

  const live = stats ?? PLACEHOLDER_STATS;
  const simReady = runtime !== null;
  const renderReady = renderStats !== null;

  const onPause = useCallback(() => {
    if (!runtime) return;
    if (runtime.paused()) runtime.resume();
    else runtime.pause();
  }, [runtime]);

  const onStep = useCallback(() => runtime?.stepOne(), [runtime]);
  const onWorkerToggle = useCallback(
    () => onUseWorkerChange?.(!useWorker),
    [onUseWorkerChange, useWorker],
  );
  const onShadowQuality = useCallback(
    (quality: ShadowQuality) => () => onShadowQualityChange?.(quality),
    [onShadowQualityChange],
  );
  const onAudioMuteToggle = useCallback(
    () => onAudioMutedChange?.(!audioSettings.muted),
    [audioSettings.muted, onAudioMutedChange],
  );
  const onAudioVolume = useCallback(
    (channel: AudioChannel) => (event: ChangeEvent<HTMLInputElement> | FormEvent<HTMLInputElement>) => {
      onAudioVolumeChange?.(channel, Number(event.currentTarget.value) / 100);
    },
    [onAudioVolumeChange],
  );
  const onSpeed = useCallback((speed: Speed) => () => runtime?.setSpeed(speed), [runtime]);
  const onOverlay = useCallback(
    (digit: number) => () => onOverlayMaskChange?.((mask) => overlayMaskFromDigit(mask, digit)),
    [onOverlayMaskChange],
  );

  const speedButtons = useMemo(() => SPEEDS.map((s) => s), []);
  const renderKind = renderReady
    ? renderStats.fps < 50 || renderStats.renderMs > 8 || renderStats.simMs > 1
      ? "warn"
      : "ok"
    : "placeholder";
  const picked = pickedTile
    ? `(${pickedTile.x}, ${pickedTile.y}) -> ${pickedTile.terrainName}${pickedTile.entity ? " · " + pickedTile.entity.kind + " #" + pickedTile.entity.id : ""}`
    : "—";
  const overlayText = overlaySummary(overlayMask);
  const diagnostics = readPathDiagnostics(runtime);
  const latestNotification = readLatestNotification(runtime);
  const calendarSummary = readCalendarSummary(runtime);
  const environment = readEnvironment(runtime);
  const weatherSummary = readWeatherSummary(runtime);
  const selectedText =
    selectedCitizenIds.length > 0 ? selectedCitizenIds.map((id) => "#" + id).join(" · ") : "—";
  const pickedNode =
    pickedTile && runtime ? runtime.sim.getResourceNodeAtTile(pickedTile.x, pickedTile.y) : null;
  const pickedLooseItems =
    pickedTile && runtime ? runtime.sim.getLooseItemsAtTile(pickedTile.x, pickedTile.y) : [];
  const pickedStockpile =
    pickedTile && runtime ? runtime.sim.getStockpileAtTile(pickedTile.x, pickedTile.y) : null;
  const firstSelectedCitizen =
    selectedCitizenIds.length > 0 && runtime
      ? runtime.sim.getCitizen(selectedCitizenIds[0] ?? 0)
      : null;
  const jobSummary = summarizeJobs(runtime);

  const onToggleStockpileFlag = useCallback(
    (flag: RawMaterialFlag) => () => {
      if (!runtime || !pickedStockpile) return;
      const flags = new Set(pickedStockpile.acceptFlags);
      if (flags.has(flag)) flags.delete(flag);
      else flags.add(flag);
      runtime.sim.commandSetStockpileFlags(
        pickedStockpile.id,
        Array.from(flags).sort() as RawMaterialFlag[],
      );
    },
    [pickedStockpile, runtime],
  );

  const onDeleteStockpile = useCallback(() => {
    if (!runtime || !pickedStockpile) return;
    runtime.sim.commandDeleteStockpile(pickedStockpile.id);
  }, [pickedStockpile, runtime]);

  return (
    <aside
      className={`dev-panel ${collapsed ? "dev-panel--collapsed" : ""}`}
      aria-label="developer panel"
      data-testid="dev-panel"
    >
      <header className="dev-panel__head" onClick={toggle} role="button" tabIndex={0}>
        <span className="dev-panel__title">unsettled · dev</span>
        <span className="dev-panel__toggle">
          <Icon name={collapsed ? "plus" : "minus"} />
        </span>
      </header>
      <div className="dev-panel__body">
        <span className="dev-panel__label">app</span>
        <span className={`dev-panel__value dev-panel__value--${statusKind(status)}`}>{status}</span>

        <span className="dev-panel__label">engine</span>
        <span className="dev-panel__value">{ENGINE_VERSION}</span>

        <span className="dev-panel__label">ecs-framework</span>
        <span className="dev-panel__value">{ECS_FRAMEWORK_VERSION}</span>

        <span className="dev-panel__label">content</span>
        <span className="dev-panel__value">base@{contentVersion}</span>

        <span className="dev-panel__label">renderer</span>
        <span className="dev-panel__value" data-testid="dev-panel-renderer">
          three
        </span>

        <span className="dev-panel__label">shadows</span>
        <span className="dev-panel__value" data-testid="dev-panel-shadows">
          {shadowQuality}
        </span>

        <span className="dev-panel__label">audio</span>
        <span
          className={`dev-panel__value ${audioSettings.muted ? "dev-panel__value--warn" : "dev-panel__value--ok"}`}
          data-testid="dev-panel-audio-state"
        >
          {audioSettings.muted ? "muted" : "on"}
          {audioSettings.reducedMotion ? " · reduced" : ""}
        </span>

        <span className="dev-panel__label">sim</span>
        <span
          className={`dev-panel__value dev-panel__value--${simReady ? (live.paused ? "warn" : "ok") : "placeholder"}`}
          data-testid="dev-panel-sim"
        >
          {simReady ? (live.paused ? "paused" : "running") : "—"}
        </span>

        <span className="dev-panel__label">tick</span>
        <span
          className={`dev-panel__value ${simReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-tick"
        >
          {simReady ? live.tick.toString() : "—"}
        </span>

        <span className="dev-panel__label">tps</span>
        <span
          className={`dev-panel__value ${simReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-tps"
        >
          {simReady ? live.tps.toFixed(1) : "—"}
        </span>

        <span className="dev-panel__label">speed</span>
        <span
          className={`dev-panel__value ${simReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-speed"
        >
          {simReady ? `${live.speed}×` : "—"}
        </span>

        <span className="dev-panel__label">calendar</span>
        <span
          className={`dev-panel__value ${calendarSummary === "—" ? "dev-panel__value--placeholder" : ""}`}
          data-testid="dev-panel-calendar"
        >
          {calendarSummary}
        </span>

        <span className="dev-panel__label">fps</span>
        <span
          className={`dev-panel__value dev-panel__value--${renderKind}`}
          data-testid="dev-panel-fps"
        >
          {renderReady ? renderStats.fps.toFixed(0) : "—"}
        </span>

        <span className="dev-panel__label">render ms</span>
        <span
          className={`dev-panel__value dev-panel__value--${renderKind}`}
          data-testid="dev-panel-render-ms"
        >
          {renderReady ? renderStats.renderMs.toFixed(2) : "—"}
        </span>

        <span className="dev-panel__label">sim ms</span>
        <span
          className={`dev-panel__value ${renderReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-sim-ms"
        >
          {renderReady ? renderStats.simMs.toFixed(2) : simReady ? live.simMs.toFixed(2) : "—"}
        </span>

        <span className="dev-panel__label">last 5s</span>
        <span
          className={`dev-panel__value ${renderReady ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-metrics-history"
        >
          {renderReady ? <MetricsSparkline stats={renderStats} /> : "—"}
        </span>

        <span className="dev-panel__label">picked</span>
        <span
          className={`dev-panel__value ${pickedTile ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-picked"
        >
          {picked}
        </span>

        <span className="dev-panel__label">selected</span>
        <span
          className={`dev-panel__value ${selectedCitizenIds.length === 0 ? "dev-panel__value--placeholder" : ""}`}
          data-testid="dev-panel-selected"
        >
          {selectedText}
        </span>

        <span className="dev-panel__label">paths</span>
        <span className="dev-panel__value" data-testid="dev-panel-paths">
          {diagnostics
            ? `${diagnostics.servicedThisTick}/tick · ${Math.round(diagnostics.cacheHitRate * 100)}% hit · q ${diagnostics.queueDepth}`
            : "—"}
        </span>

        <span className="dev-panel__label">path nodes</span>
        <span className="dev-panel__value" data-testid="dev-panel-path-nodes">
          {diagnostics
            ? `${diagnostics.nodesSearchedLastTick} searched · ${diagnostics.abandonedOverNodes} over`
            : "—"}
        </span>

        <span className="dev-panel__label">agent note</span>
        <span
          className={`dev-panel__value ${latestNotification ? "dev-panel__value--warn" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-agent-note"
        >
          {latestNotification ? latestNotification.message : "—"}
        </span>

        <span className="dev-panel__label">weather</span>
        <span
          className={`dev-panel__value ${weatherSummary ? "dev-panel__value--warn" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-weather"
        >
          {weatherSummary ?? "—"}
        </span>

        <span className="dev-panel__label">citizen</span>
        <span
          className={`dev-panel__value ${firstSelectedCitizen ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-citizen-state"
        >
          {firstSelectedCitizen
            ? `h ${firstSelectedCitizen.hunger}/25 · cold ${firstSelectedCitizen.cold}/20 · hp ${firstSelectedCitizen.health}/10${firstSelectedCitizen.sick ? " sick" : ""} · temp ${environment ? Math.round(environment.temperatureC) : "—"}°C · carry ${firstSelectedCitizen.carryResourceId ?? "—"} × ${firstSelectedCitizen.carryCount} · job ${firstSelectedCitizen.currentJobId ?? "—"}`
            : "—"}
        </span>

        <span className="dev-panel__label">resource</span>
        <span
          className={`dev-panel__value ${pickedNode ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-resource-node"
        >
          {pickedNode
            ? `${pickedNode.kind} #${pickedNode.id} · ${pickedNode.hits}/${pickedNode.maxHits}`
            : "—"}
        </span>

        <span className="dev-panel__label">loose</span>
        <span
          className={`dev-panel__value ${pickedLooseItems.length > 0 ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-loose-items"
        >
          {pickedLooseItems.length > 0
            ? pickedLooseItems.map((item) => `${item.resourceId} × ${item.count}`).join(" · ")
            : "—"}
        </span>

        <span className="dev-panel__label">stockpile</span>
        <span
          className={`dev-panel__value ${pickedStockpile ? "" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-stockpile"
        >
          {pickedStockpile
            ? `#${pickedStockpile.id} ${pickedStockpile.w}×${pickedStockpile.h} · ${pickedStockpile.occupancy}/${pickedStockpile.slots.length} slots · r ${pickedStockpile.reservedCount}`
            : "—"}
        </span>

        <span className="dev-panel__label">jobs</span>
        <span className="dev-panel__value" data-testid="dev-panel-jobs">
          {jobSummary}
        </span>

        <span className="dev-panel__label">overlays</span>
        <span
          className={`dev-panel__value ${overlayMask === EMPTY_OVERLAYS ? "dev-panel__value--placeholder" : ""}`}
          data-testid="dev-panel-overlays"
        >
          {overlayText}
        </span>

        <WorkerDebug runtime={runtime} />

        <span className="dev-panel__label">last error</span>
        <span
          className={`dev-panel__value ${lastError ? "dev-panel__value--error" : "dev-panel__value--placeholder"}`}
          data-testid="dev-panel-last-error"
        >
          {lastError ?? "—"}
        </span>
      </div>
      {simReady && (
        <div className="dev-panel__controls" data-testid="dev-panel-controls">
          <button
            type="button"
            onClick={onWorkerToggle}
            data-testid="dev-panel-use-worker"
            aria-pressed={useWorker}
            className={useWorker ? "is-active" : undefined}
          >
            {useWorker ? "worker on" : "worker off"}
          </button>
          <button
            type="button"
            onClick={onAudioMuteToggle}
            data-testid="dev-panel-audio-mute"
            aria-pressed={audioSettings.muted}
            className={audioSettings.muted ? "is-active" : undefined}
          >
            <Icon name={audioSettings.muted ? "mute" : "audio"} />
            {audioSettings.muted ? "muted" : "audio on"}
          </button>
          {AUDIO_CHANNELS.map((channel) => (
            <label key={channel} className="dev-panel__audio-slider">
              <Icon name={audioIconForChannel(channel)} />
              <span>{channel}</span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(audioSettings.volumes[channel] * 100)}
                onInput={onAudioVolume(channel)}
                data-testid={`dev-panel-audio-${channel}`}
                aria-label={`${channel} volume`}
              />
            </label>
          ))}
          {SHADOW_QUALITIES.map((quality) => (
            <button
              key={quality}
              type="button"
              onClick={onShadowQuality(quality)}
              data-testid={`dev-panel-shadows-${quality}`}
              aria-pressed={shadowQuality === quality}
              className={shadowQuality === quality ? "is-active" : undefined}
            >
              shadows {quality}
            </button>
          ))}
          <button
            type="button"
            onClick={onPause}
            data-testid="dev-panel-pause"
            aria-pressed={live.paused}
          >
            <Icon name={live.paused ? "play" : "pause"} />
            {live.paused ? "resume" : "pause"}
          </button>
          <button
            type="button"
            onClick={onStep}
            data-testid="dev-panel-step"
            disabled={!live.paused}
            title="step one tick (paused only)"
          >
            <Icon name="step" />step
          </button>
          {speedButtons.map((s) => (
            <button
              key={s}
              type="button"
              onClick={onSpeed(s)}
              data-testid={`dev-panel-speed-${s}`}
              aria-pressed={live.speed === s}
              className={live.speed === s ? "is-active" : undefined}
            >
              {s}×
            </button>
          ))}
          <button
            type="button"
            onClick={onOverlay(1)}
            data-testid="dev-panel-overlay-grid"
            aria-pressed={isOverlayEnabled(overlayMask, DEBUG_OVERLAYS.grid)}
          >
            grid
          </button>
          <button
            type="button"
            onClick={onOverlay(2)}
            data-testid="dev-panel-overlay-hover"
            aria-pressed={isOverlayEnabled(overlayMask, DEBUG_OVERLAYS.hoverLabel)}
          >
            hover
          </button>
          <button
            type="button"
            onClick={onOverlay(3)}
            data-testid="dev-panel-overlay-buckets"
            aria-pressed={isOverlayEnabled(overlayMask, DEBUG_OVERLAYS.spatialBuckets)}
          >
            buckets
          </button>
          <button
            type="button"
            onClick={onOverlay(4)}
            data-testid="dev-panel-overlay-paths"
            aria-pressed={isOverlayEnabled(overlayMask, DEBUG_OVERLAYS.pathLines)}
          >
            paths
          </button>
          <button
            type="button"
            onClick={onOverlay(5)}
            data-testid="dev-panel-overlay-cost"
            aria-pressed={isOverlayEnabled(overlayMask, DEBUG_OVERLAYS.costGrid)}
          >
            cost
          </button>
          <button
            type="button"
            onClick={onOverlay(6)}
            data-testid="dev-panel-overlay-stuck"
            aria-pressed={isOverlayEnabled(overlayMask, DEBUG_OVERLAYS.stuckIndicators)}
          >
            stuck
          </button>
          {pickedStockpile && (
            <>
              <button
                type="button"
                onClick={onDeleteStockpile}
                data-testid="dev-panel-delete-stockpile"
              >
                delete zone
              </button>
              {RAW_MATERIAL_FLAGS.map((flag) => (
                <label key={flag} className="dev-panel__flag-toggle">
                  <input
                    type="checkbox"
                    checked={pickedStockpile.acceptFlags.includes(flag)}
                    onChange={onToggleStockpileFlag(flag)}
                  />
                  {flag}
                </label>
              ))}
            </>
          )}
        </div>
      )}
    </aside>
  );
}

function MetricsSparkline({ stats }: { readonly stats: RenderStatsSnapshot }) {
  const history = stats.history;
  const renderPoints = metricPolyline(history, (point) => point.renderMs, 16);
  const simPoints = metricPolyline(history, (point) => point.simMs, 16);
  const fpsPoints = metricPolyline(history, (point) => point.fps, 60);
  return (
    <svg
      className="dev-panel__sparkline"
      viewBox="0 0 120 32"
      role="img"
      aria-label="last five seconds metrics graph"
    >
      <line x1="0" y1="24" x2="120" y2="24" className="dev-panel__sparkline-grid" />
      <polyline points={renderPoints} className="dev-panel__sparkline-render" />
      <polyline points={simPoints} className="dev-panel__sparkline-sim" />
      <polyline points={fpsPoints} className="dev-panel__sparkline-fps" />
    </svg>
  );
}

function metricPolyline(
  history: RenderStatsSnapshot["history"],
  readValue: (point: RenderStatsSnapshot["history"][number]) => number,
  maxValue: number,
): string {
  if (history.length === 0) return "";
  const first = history[0]?.now ?? 0;
  const last = history.at(-1)?.now ?? first;
  const span = Math.max(1, last - first);
  return history
    .map((point) => {
      const x = ((point.now - first) / span) * 120;
      const y = 32 - Math.min(1, Math.max(0, readValue(point) / maxValue)) * 28;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function statusKind(s: AppStatus): "ok" | "warn" | "error" {
  if (s === "ready") return "ok";
  if (s === "error") return "error";
  return "warn";
}

function overlaySummary(mask: OverlayMask): string {
  const names: string[] = [];
  if (isOverlayEnabled(mask, DEBUG_OVERLAYS.grid)) names.push("grid");
  if (isOverlayEnabled(mask, DEBUG_OVERLAYS.hoverLabel)) names.push("hover");
  if (isOverlayEnabled(mask, DEBUG_OVERLAYS.spatialBuckets)) names.push("buckets");
  if (isOverlayEnabled(mask, DEBUG_OVERLAYS.pathLines)) names.push("paths");
  if (isOverlayEnabled(mask, DEBUG_OVERLAYS.costGrid)) names.push("cost");
  if (isOverlayEnabled(mask, DEBUG_OVERLAYS.stuckIndicators)) names.push("stuck");
  return names.length > 0 ? names.join(" · ") : "—";
}

function audioIconForChannel(channel: AudioChannel): "ambient" | "sfx" | "music" | "audio" {
  if (channel === "ambient") return "ambient";
  if (channel === "sfx") return "sfx";
  if (channel === "music") return "music";
  return "audio";
}

function readPathDiagnostics(runtime: SimRuntime | null): PathfindingDiagnostics | null {
  if (!runtime) return null;
  const sim = runtime.sim as unknown as {
    getPathfindingDiagnostics?: () => PathfindingDiagnostics;
  };
  return sim.getPathfindingDiagnostics?.() ?? null;
}

function readCalendarSummary(runtime: SimRuntime | null): string {
  if (!runtime) return "—";
  const sim = runtime.sim as unknown as {
    getCalendar?: () => { year: number; season: string; month: number; dayOfMonth: number };
    getEnvironment?: () => { temperatureC: number };
  };
  const calendar = sim.getCalendar?.();
  const environment = sim.getEnvironment?.();
  if (!calendar || !environment) return "—";
  return `Y ${calendar.year} · ${calendar.season} · M ${calendar.month} D ${calendar.dayOfMonth} · ${Math.round(environment.temperatureC)}°C`;
}

function readEnvironment(runtime: SimRuntime | null): { temperatureC: number } | null {
  if (!runtime) return null;
  const sim = runtime.sim as unknown as { getEnvironment?: () => { temperatureC: number } };
  return sim.getEnvironment?.() ?? null;
}

function readLatestNotification(runtime: SimRuntime | null): CitizenNotification | null {
  if (!runtime) return null;
  const sim = runtime.sim as unknown as {
    getLatestNotification?: () => CitizenNotification | null;
  };
  return sim.getLatestNotification?.() ?? null;
}

function readWeatherSummary(runtime: SimRuntime | null): string | null {
  if (!runtime) return null;
  const sim = runtime.sim as unknown as {
    getActiveWeatherEvents?: SimRuntime["sim"]["getActiveWeatherEvents"];
  };
  return weatherEventsStatusText(sim.getActiveWeatherEvents?.() ?? [], runtime.getTick());
}

function summarizeJobs(runtime: SimRuntime | null): string {
  if (!runtime) return "—";
  const jobs = runtime.sim.getJobs();
  if (jobs.length === 0) return "—";
  const active = jobs.filter((job) => job.status === "pending" || job.status === "claimed");
  const pending = active.filter((job) => job.status === "pending").length;
  const claimed = active.filter((job) => job.status === "claimed").length;
  const done = jobs.filter((job) => job.status === "done").length;
  const failed = jobs.filter((job) => job.status === "failed").length;
  return `p ${pending} · c ${claimed} · d ${done} · f ${failed}`;
}
