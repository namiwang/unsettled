import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import tutorialScenarioJson from "../../../content/scenarios/tutorial.json";
import { AudioBus, type AudioBusSettings, type AudioChannel } from "../../audio/AudioBus";
import {
  type ContentRegistry,
  createContentRegistry,
  createContentRegistryWithPacks,
  type LoadedContentPack,
  registryToContentBundle,
} from "../../content";
import { ContentEditor } from "../../devtools/ContentEditor";
import { type AppStatus, bootContent, type BootResult } from "../../engine/content/loader";
import { createIndexedDbPersistenceAdapter } from "../../engine/persistence";
import { loadDemoSaveSnapshot } from "../../engine/persistence/demoSave";
import type { SnapshotState } from "../../engine/snapshot";
import { type Locale, readStoredLocale, setLocale } from "../../i18n";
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
import {
  detectOnboardingState,
  suppressAutoTutorial,
} from "../../runtime/onboarding";
import { loadScenarioSnapshot, type ScenarioManifest } from "../../runtime/scenario";
import { createSimRuntime, type SimRuntime } from "../../runtime/sim";
import { installWindowErrorLogger } from "../../telemetry/error-only";
import { readBetaOptIn } from "../BetaInvite";
import { BuildMenu } from "../BuildMenu";
import { CalendarReadout } from "../CalendarReadout";
import { DevPanel } from "../debug/DevPanel";
import { type OverlayMask, readStoredOverlayMask, writeStoredOverlayMask } from "../debug/overlays";
import { EventLog } from "../EventLog";
import { GraphsPanel } from "../GraphsPanel";
import { BuildingInspector } from "../Inspector/BuildingInspector";
import { CitizenInspector } from "../Inspector/CitizenInspector";
import { TileInspector } from "../Inspector/TileInspector";
import { type ScenarioPreset } from "../NewGame";
import { IDLE_PLACEMENT, openBuildMenu, type PlacementState } from "../placement";
import { PopulationPanel } from "../PopulationPanel";
import { ResourceLimitsPanel } from "../ResourceLimitsPanel";
import { SavePanel } from "../SavePanel";
import { SettingsPanel } from "../SettingsPanel";
import { TownHallPanel } from "../TownHallPanel";
import { TraderPanel } from "../TraderPanel";
import { resetTutorialState, TutorialOverlay } from "../Tutorial/TutorialOverlay";
import { WarningsPanel } from "../WarningsPanel";
import { StartScreen } from "./StartScreen";

const DEFAULT_SIM_SEED = 1n;

// Tutorial chapter definitions (loaded from JSON) — used by TutorialOverlay
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TUTORIAL_CHAPTERS = (tutorialScenarioJson as any).tutorial?.chapters ?? [];

// Dev-only content validator route: render ContentEditor when URL has ?dev=validate
// Vite replaces import.meta.env.DEV with false in prod → dead code removed by tree-shaking.
function isDevValidateRoute(): boolean {
  if (!import.meta.env.DEV) return false;
  try {
    return new URLSearchParams(window.location.search).get("dev") === "validate";
  } catch {
    return false;
  }
}

type AppView = "onboarding" | "start" | "playing";

declare global {
  interface Window {
    __sim?: SimRuntime;
  }
}

export function App() {
  // Dev-only: serve ContentEditor when ?dev=validate is present in the URL.
  // ContentEditor import is at the top; Vite tree-shakes it in prod because the
  // only reference is inside this import.meta.env.DEV branch.
  if (import.meta.env.DEV && isDevValidateRoute()) {
    return <ContentEditor />;
  }

  return <AppShell />;
}

function AppShell() {
  const [appView, setAppView] = useState<AppView>("onboarding");
  const [hasSaves, setHasSaves] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<ScenarioPreset | null>(null);
  const [tutorialActive, setTutorialActive] = useState(false);
  const [betaOptIn, setBetaOptIn] = useState<boolean | null>(() => readBetaOptIn());
  const [status, setStatus] = useState<AppStatus>("booting");
  const focusRequestId = useRef(0);
  const [boot, setBoot] = useState<BootResult | null>(null);
  const [packAdapter] = useState(() => createIndexedDbPersistenceAdapter());
  const [installedPacks, setInstalledPacks] = useState<readonly LoadedContentPack[]>([]);
  const [packErrors, setPackErrors] = useState<readonly string[]>([]);
  const [runtime, setRuntime] = useState<SimRuntime | null>(null);
  const [useWorker, setUseWorker] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(readReducedMotionPreference);
  // _locale state is only used to trigger re-renders when locale changes.
  const [_locale, setLocaleState] = useState<Locale>(() => readStoredLocale());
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

  // Initialise locale from storage on mount
  useEffect(() => {
    const stored = readStoredLocale();
    setLocale(stored);
    setLocaleState(stored);
  }, []);

  useEffect(() => {
    if (betaOptIn !== true) return undefined;
    const endpoint = import.meta.env.VITE_UNSETTLED_ERROR_ENDPOINT ?? "";
    const logger = installWindowErrorLogger({
      enabled: true,
      endpoint,
      version: typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown",
    });
    return () => logger.dispose();
  }, [betaOptIn]);

  const handleLocaleChange = useCallback((newLocale: Locale) => {
    setLocale(newLocale);
    setLocaleState(newLocale);
  }, []);

  // Onboarding: check saves on first mount
  useEffect(() => {
    let cancelled = false;
    detectOnboardingState().then((decision) => {
      if (cancelled) return;
      if (decision.kind === "saves") {
        setHasSaves(true);
        setAppView("start");
      } else {
        // First boot or no saves: go straight to start (auto-open new game)
        setHasSaves(false);
        setAppView("start");
      }
    }).catch(() => {
      if (!cancelled) setAppView("start");
    });
    return () => { cancelled = true; };
  }, []);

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
    let cancelled = false;
    packAdapter
      .listPacks()
      .then((packs) => {
        if (cancelled) return;
        setInstalledPacks(sortPacks(packs));
        setPackErrors([]);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPackErrors([err instanceof Error ? err.message : String(err)]);
      });
    return () => {
      cancelled = true;
    };
  }, [packAdapter]);

  const baseContentRegistry = useMemo<ContentRegistry | null>(() => {
    if (!boot || !boot.ok) return null;
    return createContentRegistry(boot.bundle);
  }, [boot]);

  const contentRegistryResult = useMemo(() => {
    if (!boot || !boot.ok) return null;
    return createContentRegistryWithPacks(boot.bundle, installedPacks);
  }, [boot, installedPacks]);

  const contentRegistry =
    contentRegistryResult?.ok === true ? contentRegistryResult.registry : baseContentRegistry;
  const effectiveBoot: BootResult | null = useMemo(() => {
    if (!boot || !boot.ok) return boot;
    if (contentRegistryResult?.ok !== true) return boot;
    return {
      ok: true,
      manifest: boot.manifest,
      bundle: registryToContentBundle(contentRegistryResult.registry),
    };
  }, [boot, contentRegistryResult]);
  const contentErrors =
    contentRegistryResult?.ok === false
      ? contentRegistryResult.errors.map((error) => `${error.path}: ${error.message}`)
      : [];

  useEffect(() => {
    if (!effectiveBoot || !effectiveBoot.ok) return undefined;
    if (appView !== "playing") return undefined;
    const seed = selectedPreset ? BigInt(selectedPreset.seed) : DEFAULT_SIM_SEED;
    const sim = createSimRuntime({
      seed,
      contentVersion: `base@${effectiveBoot.manifest.contentVersion}`,
      contentBundle: effectiveBoot.bundle,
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
  }, [effectiveBoot, loadedSnapshot, useWorker, appView, selectedPreset]);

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

  const buildingDefinitions = effectiveBoot && effectiveBoot.ok ? effectiveBoot.bundle.buildings : [];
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

  const handleStartGame = useCallback((preset: ScenarioPreset) => {
    setSelectedPreset(preset);
    setTutorialActive(!!preset.isTutorial);
    resetTutorialState();
    suppressAutoTutorial();
    setLoadedSnapshot(null);
    setAppView("playing");
  }, []);

  const handleStartScenario = useCallback(
    (manifest: ScenarioManifest) => {
      if (!effectiveBoot || !effectiveBoot.ok) return;
      try {
        const loaded = loadScenarioSnapshot(manifest, effectiveBoot.bundle);
        setSelectedPreset(null);
        setTutorialActive(false);
        setLoadedSnapshot(loaded.snapshot);
        setSelectedCitizenIds([]);
        setSelectedBuildingId(null);
        setPickedTile(null);
        setTileInspectorOpen(false);
        setMapFocusTarget(null);
        setPlacement(IDLE_PLACEMENT);
        suppressAutoTutorial();
        setAppView("playing");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setBoot({ ok: false, errors: [{ path: "scenario-editor", message: msg }] });
        setStatus("error");
      }
    },
    [effectiveBoot],
  );

  const handleLoadDemo = useCallback(() => {
    try {
      if (!effectiveBoot || !effectiveBoot.ok) return;
      const snapshot = loadDemoSaveSnapshot(
        effectiveBoot.bundle,
        effectiveBoot.manifest.contentVersion,
      );
      setSelectedPreset(null);
      setTutorialActive(false);
      setLoadedSnapshot(snapshot);
      setSelectedCitizenIds([]);
      setSelectedBuildingId(null);
      setPickedTile(null);
      setTileInspectorOpen(false);
      setMapFocusTarget(null);
      setPlacement(IDLE_PLACEMENT);
      suppressAutoTutorial();
      setAppView("playing");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBoot({ ok: false, errors: [{ path: "demo-save", message: msg }] });
      setStatus("error");
    }
  }, [effectiveBoot]);

  const handleTutorialComplete = useCallback(() => {
    setTutorialActive(false);
  }, []);

  const handleTutorialSkip = useCallback(() => {
    setTutorialActive(false);
  }, []);

  const handleInstalledPacksChange = useCallback((packs: readonly LoadedContentPack[]) => {
    setInstalledPacks(sortPacks(packs));
    setPackErrors([]);
  }, []);

  const packStatusErrors = [...packErrors, ...contentErrors];

  // Show start screen while onboarding or if not yet playing
  const showStartScreen = appView === "onboarding" || appView === "start";

  return (
    <div className="app-shell" role="main">
      {showStartScreen ? (
        <StartScreen
          hasSaves={hasSaves}
          onNewGame={handleStartGame}
          {...(effectiveBoot && effectiveBoot.ok ? { onPlayScenario: handleStartScenario } : {})}
          onLoadDemo={handleLoadDemo}
          onBetaOptInChange={setBetaOptIn}
          feedbackEndpoint={import.meta.env.VITE_UNSETTLED_FEEDBACK_ENDPOINT ?? ""}
          scenarioContentVersion={
            effectiveBoot && effectiveBoot.ok
              ? `base@${effectiveBoot.manifest.contentVersion}`
              : "base@0.0.0"
          }
          modAdapter={packAdapter}
          modRegistry={contentRegistry}
          installedPacks={installedPacks}
          onInstalledPacksChange={handleInstalledPacksChange}
          autoOpenNewGame={false}
        />
      ) : (
        <>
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
          {status === "ready" && (
            <SavePanel
              runtime={runtime}
              adapter={packAdapter}
              activePacks={installedPacks}
              installedPacks={installedPacks}
              onLoadSnapshot={handleLoadSnapshot}
            />
          )}
          <SettingsPanel
            onLocaleChange={handleLocaleChange}
            reducedMotion={reducedMotion}
            onReducedMotionChange={(val) => {
              setReducedMotion(val);
              audioBus.setReducedMotion(val);
            }}
          />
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
          {status === "ready" && effectiveBoot && effectiveBoot.ok && (
            <TraderPanel runtime={runtime} resources={effectiveBoot.bundle.resources} />
          )}
          {status === "ready" && effectiveBoot && effectiveBoot.ok && (
            <ResourceLimitsPanel runtime={runtime} resources={effectiveBoot.bundle.resources} />
          )}
          {status === "ready" && effectiveBoot && effectiveBoot.ok && (
            <TownHallPanel runtime={runtime} professionDefs={effectiveBoot.bundle.professions} />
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
          {tutorialActive && status === "ready" && (
            <TutorialOverlay
              chapters={TUTORIAL_CHAPTERS}
              runtime={runtime}
              onComplete={handleTutorialComplete}
              onSkip={handleTutorialSkip}
            />
          )}
          {status === "error" && boot && !boot.ok && (
            <pre className="app-shell__error" aria-live="polite">
              {boot.errors.map((e) => `${e.path}: ${e.message}`).join("\n")}
            </pre>
          )}
          {packStatusErrors.length > 0 && (
            <pre className="app-shell__error" aria-live="polite">
              {packStatusErrors.join("\n")}
            </pre>
          )}
          {import.meta.env.DEV && (
            <DevPanel
              status={status}
              boot={effectiveBoot}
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
        </>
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

function sortPacks(packs: readonly LoadedContentPack[]): readonly LoadedContentPack[] {
  return [...packs].sort((left, right) => left.id.localeCompare(right.id));
}
