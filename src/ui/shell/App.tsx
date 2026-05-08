import { useCallback, useEffect, useRef, useState } from "react";

import { AudioBus, type AudioBusSettings, type AudioChannel } from "../../audio/AudioBus";
import { type AppStatus, bootContent, type BootResult } from "../../engine/content/loader";
import type { SnapshotState } from "../../engine/snapshot";
import { terrainName } from "../../render/colors";
import type { PickedTile } from "../../render/picking";
import { type MapFocusTarget, RenderRoot } from "../../render/RenderRoot";
import type { RenderStatsSnapshot } from "../../render/stats";
import {
  DEFAULT_SHADOW_QUALITY,
  readStoredShadowQuality,
  type ShadowQuality,
  writeStoredShadowQuality,
} from "../../render/three/lighting/shadows";
import { createSimRuntime, type SimRuntime } from "../../runtime/sim";
import { BuildMenu } from "../BuildMenu";
import { CalendarReadout } from "../CalendarReadout";
import { DevPanel } from "../debug/DevPanel";
import { type OverlayMask, readStoredOverlayMask, writeStoredOverlayMask } from "../debug/overlays";
import { EventLog } from "../EventLog";
import { GraphsPanel } from "../GraphsPanel";
import { BuildingInspector } from "../Inspector/BuildingInspector";
import { CitizenInspector } from "../Inspector/CitizenInspector";
import { TileInspector } from "../Inspector/TileInspector";
import { IDLE_PLACEMENT, openBuildMenu, type PlacementState } from "../placement";
import { PopulationPanel } from "../PopulationPanel";
import { ResourceLimitsPanel } from "../ResourceLimitsPanel";
import { SavePanel } from "../SavePanel";
import { TownHallPanel } from "../TownHallPanel";
import { TraderPanel } from "../TraderPanel";
import { WarningsPanel } from "../WarningsPanel";

const DEFAULT_SIM_SEED = 1n;

declare global {
  interface Window {
    __sim?: SimRuntime;
  }
}

export function App() {
  const [status, setStatus] = useState<AppStatus>("booting");
  const focusRequestId = useRef(0);
  const [boot, setBoot] = useState<BootResult | null>(null);
  const [runtime, setRuntime] = useState<SimRuntime | null>(null);
  const [useWorker, setUseWorker] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(readReducedMotionPreference);
  const [audioBus] = useState(
    () => new AudioBus({ reducedMotion: readReducedMotionPreference() }),
  );
  const [audioSettings, setAudioSettings] = useState<AudioBusSettings>(() =>
    audioBus.getSettings(),
  );
  const [shadowQuality, setShadowQuality] = useState<ShadowQuality>(() =>
    import.meta.env.DEV ? readStoredShadowQuality(window.localStorage) : DEFAULT_SHADOW_QUALITY,
  );
  const [renderStats, setRenderStats] = useState<RenderStatsSnapshot | null>(null);
  const [pickedTile, setPickedTile] = useState<PickedTile | null>(null);
  const [mapFocusTarget, setMapFocusTarget] = useState<MapFocusTarget | null>(null);
  const [tileInspectorOpen, setTileInspectorOpen] = useState(false);
  const [selectedCitizenIds, setSelectedCitizenIds] = useState<readonly number[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<number | null>(null);
  const [placement, setPlacement] = useState<PlacementState>(IDLE_PLACEMENT);
  const [loadedSnapshot, setLoadedSnapshot] = useState<SnapshotState | null>(null);
  const [overlayMask, setOverlayMask] = useState<OverlayMask>(() =>
    import.meta.env.DEV ? readStoredOverlayMask(window.localStorage) : 0,
  );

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

  useEffect(() => {
    if (!boot || !boot.ok) return undefined;
    const sim = createSimRuntime({
      seed: DEFAULT_SIM_SEED,
      contentVersion: `base@${boot.manifest.contentVersion}`,
      contentBundle: boot.bundle,
      useWorker,
      ...(loadedSnapshot ? { snapshot: loadedSnapshot } : {}),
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
      setRuntime(null);
    };
  }, [boot, loadedSnapshot, useWorker]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    writeStoredOverlayMask(window.localStorage, overlayMask);
  }, [overlayMask]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    writeStoredShadowQuality(window.localStorage, shadowQuality);
  }, [shadowQuality]);

  useEffect(() => {
    const query =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    if (!query) return undefined;
    const applyPreference = (matches: boolean) => {
      setReducedMotion(matches);
      audioBus.setReducedMotion(matches);
      setAudioSettings(audioBus.getSettings());
    };
    applyPreference(query.matches);
    const onChange = (event: MediaQueryListEvent) => applyPreference(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [audioBus]);

  useEffect(() => () => audioBus.dispose(), [audioBus]);

  const handleRenderStats = useCallback((stats: RenderStatsSnapshot) => {
    setRenderStats(stats);
  }, []);

  const handlePick = useCallback((tile: PickedTile | null) => {
    setPickedTile(tile);
    setTileInspectorOpen(isInspectableResourcePick(tile));
  }, []);

  const buildingDefinitions = boot && boot.ok ? boot.bundle.buildings : [];
  const handleBuildMenuOpen = useCallback(() => {
    setPlacement((current) => openBuildMenu(current));
  }, []);

  const handleLoadSnapshot = useCallback((snapshot: SnapshotState) => {
    setLoadedSnapshot(snapshot);
    setSelectedCitizenIds([]);
    setSelectedBuildingId(null);
    setPickedTile(null);
    setTileInspectorOpen(false);
    setMapFocusTarget(null);
    setPlacement(IDLE_PLACEMENT);
  }, []);

  const handleCenterWarningTile = useCallback(
    (tile: { readonly x: number; readonly y: number }) => {
      focusRequestId.current += 1;
      setMapFocusTarget({ tileX: tile.x, tileY: tile.y, requestId: focusRequestId.current });
    },
    [],
  );

  const handleSelectWarningBuilding = useCallback((buildingId: number) => {
    setSelectedBuildingId(buildingId);
    setSelectedCitizenIds([]);
    setTileInspectorOpen(false);
  }, []);

  const handleSelectWarningCitizen = useCallback((citizenId: number) => {
    setSelectedCitizenIds([citizenId]);
    setSelectedBuildingId(null);
    setTileInspectorOpen(false);
  }, []);

  const handleSelectWarningTile = useCallback(
    (tile: { readonly x: number; readonly y: number }) => {
      const terrain = runtime?.sim.getWorld().terrain;
      if (!terrain?.inBounds(tile.x, tile.y)) return;
      const terrainId = terrain.get(tile.x, tile.y);
      setSelectedBuildingId(null);
      setSelectedCitizenIds([]);
      setPickedTile({
        ...tile,
        tileId: tile.y * terrain.width + tile.x,
        terrainId,
        terrainName: terrainName(terrainId),
      });
      setTileInspectorOpen(true);
    },
    [runtime],
  );

  const handleAudioVolumeChange = useCallback(
    (channel: AudioChannel, volume: number) => {
      audioBus.setVolume(channel, volume);
      setAudioSettings(audioBus.getSettings());
    },
    [audioBus],
  );

  const handleAudioMutedChange = useCallback(
    (muted: boolean) => {
      audioBus.setMuted(muted);
      setAudioSettings(audioBus.getSettings());
    },
    [audioBus],
  );

  return (
    <div className="app-shell" role="main">
      <RenderRoot
        runtime={runtime}
        focusTarget={mapFocusTarget}
        overlayMask={overlayMask}
        onOverlayMaskChange={setOverlayMask}
        onPick={handlePick}
        onRenderStats={handleRenderStats}
        selectedCitizenIds={selectedCitizenIds}
        selectedBuildingId={selectedBuildingId}
        onCitizenSelectionChange={setSelectedCitizenIds}
        onBuildingSelectionChange={setSelectedBuildingId}
        buildingDefinitions={buildingDefinitions}
        placement={placement}
        shadowQuality={shadowQuality}
        audioBus={audioBus}
        reducedMotion={reducedMotion}
        onPlacementChange={setPlacement}
        onBuildMenuOpen={handleBuildMenuOpen}
      />
      {status === "ready" && <CalendarReadout runtime={runtime} />}
      {status === "ready" && <SavePanel runtime={runtime} onLoadSnapshot={handleLoadSnapshot} />}
      {status === "ready" && (
        <BuildMenu
          definitions={buildingDefinitions}
          placement={placement}
          onPlacementChange={setPlacement}
        />
      )}
      {status === "ready" && (
        <WarningsPanel
          runtime={runtime}
          onSelectBuilding={handleSelectWarningBuilding}
          onSelectCitizen={handleSelectWarningCitizen}
          onSelectTile={handleSelectWarningTile}
          onCenterTile={handleCenterWarningTile}
        />
      )}
      {status === "ready" && <EventLog runtime={runtime} />}
      {status === "ready" && <PopulationPanel runtime={runtime} />}
      {status === "ready" && <GraphsPanel runtime={runtime} />}
      {status === "ready" && boot && boot.ok && (
        <TraderPanel runtime={runtime} resources={boot.bundle.resources} />
      )}
      {status === "ready" && boot && boot.ok && (
        <ResourceLimitsPanel runtime={runtime} resources={boot.bundle.resources} />
      )}
      {status === "ready" && boot && boot.ok && (
        <TownHallPanel runtime={runtime} professionDefs={boot.bundle.professions} />
      )}
      <BuildingInspector
        runtime={runtime}
        buildingId={selectedBuildingId}
        onClose={() => setSelectedBuildingId(null)}
      />
      <CitizenInspector
        runtime={runtime}
        citizenId={selectedBuildingId === null ? (selectedCitizenIds[0] ?? null) : null}
        onClose={() => setSelectedCitizenIds([])}
      />
      <TileInspector
        runtime={runtime}
        tile={
          tileInspectorOpen && selectedBuildingId === null && selectedCitizenIds.length === 0
            ? pickedTile
            : null
        }
        onClose={() => setTileInspectorOpen(false)}
      />
      {status === "error" && boot && !boot.ok && (
        <pre className="app-shell__error" aria-live="polite">
          {boot.errors.map((e) => `${e.path}: ${e.message}`).join("\n")}
        </pre>
      )}
      {import.meta.env.DEV && (
        <DevPanel
          status={status}
          boot={boot}
          runtime={runtime}
          renderStats={renderStats}
          pickedTile={pickedTile}
          overlayMask={overlayMask}
          selectedCitizenIds={selectedCitizenIds}
          onOverlayMaskChange={setOverlayMask}
          useWorker={useWorker}
          onUseWorkerChange={setUseWorker}
          shadowQuality={shadowQuality}
          onShadowQualityChange={setShadowQuality}
          audioSettings={audioSettings}
          onAudioVolumeChange={handleAudioVolumeChange}
          onAudioMutedChange={handleAudioMutedChange}
        />
      )}
    </div>
  );
}

function readReducedMotionPreference(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isInspectableResourcePick(tile: PickedTile | null): boolean {
  return (
    tile?.entity?.kind === "resource-node" ||
    tile?.entity?.kind === "loose-item" ||
    tile?.entity?.kind === "stockpile"
  );
}
