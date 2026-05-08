import { type ChangeEvent, type DragEvent, useEffect, useRef, useState } from "react";

import { t } from "../i18n";
import {
  buildScenarioManifest,
  buildScenarioShareUrl,
  DEFAULT_SCENARIO_EDITOR_SETTINGS,
  DEFAULT_SCENARIO_SEED_TEXT,
  exportScenarioManifestJson,
  generateScenarioPreview,
  importScenarioManifestJson,
  MAX_SCENARIO_SEED,
  normalizeCitizenAges,
  normalizeScenarioEditorSettings,
  parseScenarioManifestJson,
  parseScenarioSeed,
  SCENARIO_EXPORT_FILE_NAME,
  SCENARIO_SHARE_URL_LENGTH_LIMIT,
  type ScenarioEditorSettings,
  type ScenarioManifest,
  scenarioSettingsFromManifest,
  serializeScenarioManifest,
  type StartingResourceSettings,
} from "../runtime/scenario";
import {
  CLIMATE_REGIONS,
  type ClimateRegion,
  TILE_FOREST,
  TILE_GRASS,
  TILE_WATER,
} from "../runtime/world";
import { Icon } from "./shell/Icon";

export const SCENARIO_EDITOR_STORAGE_KEY = "unsettled:scenario-editor:last-json";

interface ScenarioEditorProps {
  readonly contentVersion: string;
  readonly onPlay: (manifest: ScenarioManifest) => void;
  readonly onBack?: () => void;
  readonly canPlay?: boolean;
  readonly initialManifest?: ScenarioManifest | null;
  readonly shareUrlLimit?: number;
  readonly storage?: Pick<Storage, "getItem" | "setItem">;
}

type ResourceKey = keyof StartingResourceSettings;

export function ScenarioEditor({
  contentVersion,
  onPlay,
  onBack,
  canPlay = true,
  initialManifest = null,
  shareUrlLimit = SCENARIO_SHARE_URL_LENGTH_LIMIT,
  storage,
}: ScenarioEditorProps) {
  const backingStorage = storage ?? browserStorage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState<ScenarioEditorSettings>(() =>
    initialManifest
      ? scenarioSettingsFromManifest(initialManifest)
      : DEFAULT_SCENARIO_EDITOR_SETTINGS,
  );
  const [savedJson, setSavedJson] = useState(() => readSavedScenario(backingStorage) ?? "");
  const [status, setStatus] = useState(() =>
    initialManifest ? t("editor.status.sharedLoaded") : "",
  );
  const [shareUrl, setShareUrl] = useState("");

  const normalized = normalizeScenarioEditorSettings(settings);
  const seed = parseScenarioSeed(normalized.seed);
  const manifest = seed.ok ? buildScenarioManifest(normalized, contentVersion) : null;
  const liveJson = manifest ? serializeScenarioManifest(manifest) : "";
  const preview = generateScenarioPreview(normalized);
  const playDisabled = !canPlay || manifest === null;
  const shareUrlTooLong = shareUrl.length > shareUrlLimit;

  useEffect(() => {
    if (!initialManifest) return;
    setSettings(scenarioSettingsFromManifest(initialManifest));
    setSavedJson(exportScenarioManifestJson(initialManifest));
    setStatus(t("editor.status.sharedLoaded"));
    setShareUrl("");
  }, [initialManifest]);

  const updateSettings = (next: ScenarioEditorSettings): void => {
    setSettings(normalizeScenarioEditorSettings(next));
    setStatus("");
    setShareUrl("");
  };

  const updateResource = (key: ResourceKey, value: number): void => {
    updateSettings({
      ...normalized,
      startingResources: {
        ...normalized.startingResources,
        [key]: value,
      },
    });
  };

  const updateCitizenCount = (value: number): void => {
    const citizenCount = value;
    updateSettings({
      ...normalized,
      citizenCount,
      citizenAges: normalizeCitizenAges(normalized.citizenAges, citizenCount),
    });
  };

  const updateCitizenAge = (index: number, value: number): void => {
    const ages = [...normalized.citizenAges];
    ages[index] = value;
    updateSettings({ ...normalized, citizenAges: ages });
  };

  const stepSeed = (delta: -1 | 1): void => {
    const current = seed.ok ? seed.value : BigInt(DEFAULT_SCENARIO_SEED_TEXT);
    const next = current + BigInt(delta);
    const clamped = next < 0n ? 0n : next > MAX_SCENARIO_SEED ? MAX_SCENARIO_SEED : next;
    updateSettings({ ...normalized, seed: clamped.toString() });
  };

  const handleSaveJson = (): void => {
    if (!liveJson) {
      setStatus(t("editor.status.invalidSeed"));
      return;
    }
    try {
      backingStorage?.setItem(SCENARIO_EDITOR_STORAGE_KEY, liveJson);
      setSavedJson(liveJson);
      setStatus(t("editor.status.saved"));
    } catch {
      setStatus(t("editor.status.saveFailed"));
    }
  };

  const applyScenarioJson = (text: string, loadedStatus: string): void => {
    const parsed = importScenarioManifestJson(text);
    if (!parsed.ok) {
      setStatus(t("editor.status.importFailed"));
      return;
    }
    setSettings(scenarioSettingsFromManifest(parsed.manifest));
    setSavedJson(exportScenarioManifestJson(parsed.manifest));
    setShareUrl("");
    setStatus(loadedStatus);
  };

  const handleLoadSaved = (): void => {
    const text = savedJson || readSavedScenario(backingStorage);
    if (!text) {
      setStatus(t("editor.status.noSaved"));
      return;
    }
    const parsed = parseScenarioManifestJson(text);
    if (!parsed.ok) {
      setStatus(t("editor.status.loadFailed"));
      return;
    }
    updateSettings(scenarioSettingsFromManifest(parsed.manifest));
    setSavedJson(text);
    setStatus(t("editor.status.loaded"));
  };

  const handleExportJson = (): void => {
    if (!manifest || !liveJson) {
      setStatus(t("editor.status.invalidSeed"));
      return;
    }
    try {
      downloadScenarioJson(liveJson);
      setStatus(t("editor.status.exported"));
    } catch {
      setStatus(t("editor.status.exportFailed"));
    }
  };

  const handleImportButton = (): void => {
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    void importScenarioFile(file);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
  };

  const handleDrop = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    const file = event.dataTransfer.files[0] ?? null;
    void importScenarioFile(file);
  };

  const importScenarioFile = async (file: File | null): Promise<void> => {
    if (!file) {
      setStatus(t("editor.status.importFailed"));
      return;
    }
    try {
      applyScenarioJson(await file.text(), t("editor.status.imported"));
    } catch {
      setStatus(t("editor.status.importFailed"));
    }
  };

  const handleShareUrl = (): void => {
    if (!manifest) {
      setStatus(t("editor.status.invalidSeed"));
      return;
    }
    try {
      const share = buildScenarioShareUrl(manifest, currentPageUrl(), shareUrlLimit);
      setShareUrl(share.url);
      replaceLocationFragment(share.fragment);
      copyShareUrl(share.url);
      setStatus(
        share.overLimit
          ? t("editor.status.shareLong", { length: share.length, limit: shareUrlLimit })
          : t("editor.status.shareReady"),
      );
    } catch {
      setStatus(t("editor.status.shareFailed"));
    }
  };

  const handlePlay = (): void => {
    if (!manifest || !canPlay) {
      setStatus(t("editor.status.playUnavailable"));
      return;
    }
    onPlay(manifest);
  };

  return (
    <section className="scenario-editor" aria-label={t("editor.title")}>
      <header className="scenario-editor__head">
        <div>
          <h2>{t("editor.title")}</h2>
          <p>{t("editor.subtitle")}</p>
        </div>
        {onBack && (
          <button type="button" className="scenario-editor__back" onClick={onBack}>
            {t("start.back")}
          </button>
        )}
      </header>

      <div className="scenario-editor__layout">
        <form
          className="scenario-editor__form"
          aria-label={t("editor.form")}
          onSubmit={(event) => event.preventDefault()}
        >
          <label className="scenario-editor__field" htmlFor="scenario-editor-name">
            <span>{t("editor.name")}</span>
            <input
              id="scenario-editor-name"
              type="text"
              value={normalized.name}
              maxLength={64}
              onChange={(event) => updateSettings({ ...normalized, name: event.currentTarget.value })}
            />
          </label>

          <fieldset className="scenario-editor__fieldset">
            <legend>{t("editor.seed")}</legend>
            <div className="scenario-editor__seed-row">
              <button type="button" onClick={() => stepSeed(-1)} aria-label={t("editor.seed.prev")}>
                −
              </button>
              <input
                id="scenario-editor-seed"
                type="text"
                inputMode="numeric"
                value={normalized.seed}
                aria-invalid={!seed.ok}
                onChange={(event) => updateSettings({ ...normalized, seed: event.currentTarget.value })}
              />
              <button type="button" onClick={() => stepSeed(1)} aria-label={t("editor.seed.next")}>
                +
              </button>
            </div>
            {!seed.ok && <p className="scenario-editor__error">{t("editor.status.invalidSeed")}</p>}
          </fieldset>

          <label className="scenario-editor__field" htmlFor="scenario-editor-climate">
            <span>{t("editor.climate")}</span>
            <select
              id="scenario-editor-climate"
              value={normalized.climate}
              onChange={(event) =>
                updateSettings({
                  ...normalized,
                  climate: event.currentTarget.value as ClimateRegion,
                })
              }
            >
              {CLIMATE_REGIONS.map((region) => (
                <option key={region} value={region}>
                  {t(`editor.climate.${region}`)}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="scenario-editor__fieldset">
            <legend>{t("editor.resources")}</legend>
            {resourceSlider("logs", normalized.startingResources.logs, 0, 300, updateResource)}
            {resourceSlider("food", normalized.startingResources.food, 0, 300, updateResource)}
            {resourceSlider("herbs", normalized.startingResources.herbs, 0, 120, updateResource)}
          </fieldset>

          <fieldset className="scenario-editor__fieldset">
            <legend>{t("editor.citizens")}</legend>
            <label className="scenario-editor__range" htmlFor="scenario-editor-citizens">
              <span>{t("editor.citizenCount")}</span>
              <input
                id="scenario-editor-citizens"
                type="range"
                min={1}
                max={12}
                step={1}
                value={normalized.citizenCount}
                onChange={(event) => updateCitizenCount(Number(event.currentTarget.value))}
              />
              <strong>{normalized.citizenCount}</strong>
            </label>
            <div className="scenario-editor__ages" aria-label={t("editor.ages")}>
              {normalized.citizenAges.map((age, index) => (
                <label key={index} className="scenario-editor__age">
                  <span>{t("editor.age", { n: index + 1 })}</span>
                  <input
                    type="number"
                    min={0}
                    max={14}
                    step={1}
                    value={age}
                    onChange={(event) => updateCitizenAge(index, Number(event.currentTarget.value))}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </form>

        <aside className="scenario-editor__preview" aria-label={t("editor.preview")}>
          <div className="scenario-editor__map-card">
            <h3>{t("editor.mapPreview")}</h3>
            <svg
              className="scenario-editor__minimap"
              viewBox={`0 0 ${preview.width} ${preview.height}`}
              role="img"
              aria-label={t("editor.minimap")}
              data-seed={preview.seed}
            >
              {Array.from(preview.cells).map((terrainId, index) => (
                <rect
                  key={index}
                  x={index % preview.width}
                  y={Math.trunc(index / preview.width)}
                  width={1}
                  height={1}
                  fill={previewColor(terrainId)}
                />
              ))}
            </svg>
            <dl className="scenario-editor__stats">
              <div>
                <dt>{t("editor.walkable")}</dt>
                <dd>{preview.walkablePercent}%</dd>
              </div>
              <div>
                <dt>{t("editor.water")}</dt>
                <dd>{preview.counts.water}</dd>
              </div>
              <div>
                <dt>{t("editor.forest")}</dt>
                <dd>{preview.counts.forest}</dd>
              </div>
            </dl>
          </div>

          <div className="scenario-editor__summary">
            <h3>{t("editor.summary")}</h3>
            <dl>
              <div>
                <dt>{t("editor.seed")}</dt>
                <dd>{normalized.seed}</dd>
              </div>
              <div>
                <dt>{t("editor.climate")}</dt>
                <dd>{t(`editor.climate.${normalized.climate}`)}</dd>
              </div>
              <div>
                <dt>{t("editor.resources")}</dt>
                <dd>
                  {t("editor.resourcesSummary", {
                    logs: normalized.startingResources.logs,
                    food: normalized.startingResources.food,
                    herbs: normalized.startingResources.herbs,
                  })}
                </dd>
              </div>
              <div>
                <dt>{t("editor.ages")}</dt>
                <dd>{normalized.citizenAges.join(", ")}</dd>
              </div>
            </dl>
          </div>

          <label className="scenario-editor__json" htmlFor="scenario-editor-json">
            <span>{t("editor.json")}</span>
            <textarea
              id="scenario-editor-json"
              readOnly
              value={liveJson || t("editor.jsonInvalid")}
              rows={12}
            />
          </label>

          <div
            className="scenario-editor__dropzone"
            onDragOver={handleDragOver}
            onDrop={handleDrop}
          >
            <input
              ref={fileInputRef}
              id="scenario-editor-import"
              className="scenario-editor__file-input"
              type="file"
              accept="application/json,.json"
              aria-label={t("editor.importFile")}
              onChange={handleFileInputChange}
            />
            <p className="scenario-editor__hint">{t("editor.importDrop")}</p>
          </div>

          <div className="scenario-editor__actions">
            <button type="button" onClick={handleSaveJson} disabled={!liveJson}>
              {t("editor.saveJson")}
            </button>
            <button type="button" onClick={handleLoadSaved}>
              {t("editor.loadSaved")}
            </button>
            <button type="button" onClick={handleExportJson} disabled={!liveJson}>
              {t("editor.exportJson")}
            </button>
            <button type="button" onClick={handleImportButton}>
              {t("editor.importJson")}
            </button>
            <button type="button" onClick={handleShareUrl} disabled={!liveJson}>
              {t("editor.shareUrl")}
            </button>
            <button
              type="button"
              className="scenario-editor__play"
              onClick={handlePlay}
              disabled={playDisabled}
            >
              <Icon name="play" />
              {t("editor.play")}
            </button>
          </div>
          {shareUrl && (
            <label className="scenario-editor__share" htmlFor="scenario-editor-share-url">
              <span>{t("editor.shareUrl")}</span>
              <input
                id="scenario-editor-share-url"
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
          )}
          {shareUrlTooLong && (
            <p className="scenario-editor__warning" role="alert">
              {t("editor.shareWarning", { length: shareUrl.length, limit: shareUrlLimit })}
            </p>
          )}
          {status && (
            <p className="scenario-editor__status" role="status">
              {status}
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}

function resourceSlider(
  key: ResourceKey,
  value: number,
  min: number,
  max: number,
  onChange: (key: ResourceKey, value: number) => void,
) {
  return (
    <label className="scenario-editor__range" htmlFor={`scenario-editor-${key}`} key={key}>
      <span>{t(`editor.resource.${key}`)}</span>
      <input
        id={`scenario-editor-${key}`}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(event) => onChange(key, Number(event.currentTarget.value))}
      />
      <strong>{value}</strong>
    </label>
  );
}

function previewColor(terrainId: number): string {
  if (terrainId === TILE_WATER) return "#315b7d";
  if (terrainId === TILE_FOREST) return "#315f37";
  if (terrainId === TILE_GRASS) return "#667f42";
  return "#667f42";
}

function browserStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readSavedScenario(storage: Pick<Storage, "getItem" | "setItem"> | null): string | null {
  try {
    return storage?.getItem(SCENARIO_EDITOR_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function downloadScenarioJson(json: string): void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    throw new Error("scenario export requires a browser document");
  }
  const blob = new Blob([json], { type: "application/json" });
  const objectUrl = window.URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = SCENARIO_EXPORT_FILE_NAME;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.URL.revokeObjectURL(objectUrl);
  }
}

function currentPageUrl(): string {
  try {
    return typeof window !== "undefined" ? window.location.href : "http://localhost/";
  } catch {
    return "http://localhost/";
  }
}

function replaceLocationFragment(fragment: string): void {
  try {
    if (typeof window === "undefined") return;
    const hashIndex = window.location.href.indexOf("#");
    const baseUrl = hashIndex >= 0 ? window.location.href.slice(0, hashIndex) : window.location.href;
    window.history.replaceState(window.history.state, "", `${baseUrl}${fragment}`);
  } catch {
    try {
      window.location.hash = fragment.slice(1);
    } catch {
      // Ignore URL write failures; the visible share URL is still usable.
    }
  }
}

function copyShareUrl(url: string): void {
  const clipboard =
    typeof navigator !== "undefined" && "clipboard" in navigator ? navigator.clipboard : null;
  if (!clipboard?.writeText) return;
  void clipboard.writeText(url).catch(() => undefined);
}
