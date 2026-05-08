import { Either, Schema } from "effect";
import { zipSync } from "fflate";
import { type ChangeEvent, useMemo, useRef, useState } from "react";

import {
  analyzeContentPackConflicts,
  type ContentRegistry,
  installContentPackZip,
  loadContentPackZip,
  type LoadedContentPack,
  type PackContentKind,
} from "../content";
import { type PackManifest, parsePackManifest } from "../content/schema/pack";
import {
  type BuildingDef,
  BuildingDefSchema,
  type ProfessionDef,
  ProfessionDefSchema,
  type ResourceDef,
  ResourceDefSchema,
} from "../engine/content/schema";
import type { ContentLoadError } from "../engine/content/types";
import { decodeContent } from "../engine/content/validate";
import type { PersistenceAdapter } from "../engine/persistence";
import { sortValue, stableStringify } from "../engine/persistence/stableJson";
import { parseScenarioManifestJson, type ScenarioManifest } from "../runtime/scenario";

const TEXT_ENCODER = new TextEncoder();

const PACK_CONTENT_PATHS = {
  resources: "content/resources.json",
  buildings: "content/buildings.json",
  professions: "content/professions.json",
  scenarios: "content/scenarios.json",
} as const satisfies Record<PackEditorTab, string>;

const PACK_EDITOR_TABS = [
  { key: "resources", label: "Resources", singular: "resource" },
  { key: "buildings", label: "Buildings", singular: "building" },
  { key: "professions", label: "Professions", singular: "profession" },
  { key: "scenarios", label: "Scenarios", singular: "scenario" },
] as const;

const SUPPORTED_ATLAS_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".json"]);

export type PackEditorTab = "resources" | "buildings" | "professions" | "scenarios";

export interface PackEditorAtlasDraft {
  readonly path: string;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly bytes: Uint8Array;
  readonly previewUrl?: string;
}

export interface PackEditorDraft {
  readonly packId: string;
  readonly version: string;
  readonly name: string;
  readonly dependsOnJson: string;
  readonly resourcesJson: string;
  readonly buildingsJson: string;
  readonly professionsJson: string;
  readonly scenariosJson: string;
  readonly atlases: readonly PackEditorAtlasDraft[];
}

export interface PackEditorValidationIssue {
  readonly severity: "error" | "warning";
  readonly path: string;
  readonly message: string;
}

export interface PackEditorCounts {
  readonly resources: number;
  readonly buildings: number;
  readonly professions: number;
  readonly scenarios: number;
  readonly atlases: number;
  readonly files: number;
}

export interface PackEditorValidation {
  readonly ok: boolean;
  readonly issues: readonly PackEditorValidationIssue[];
  readonly counts: PackEditorCounts;
  readonly manifest?: PackManifest;
  readonly pack?: LoadedContentPack;
}

export interface PackEditorValidationOptions {
  readonly registry?: ContentRegistry | null;
  readonly packs?: readonly LoadedContentPack[];
}

export type PackEditorPackageResult =
  | {
      readonly ok: true;
      readonly zipBytes: Uint8Array;
      readonly fileName: string;
      readonly manifest: PackManifest;
      readonly pack: LoadedContentPack;
      readonly validation: PackEditorValidation;
    }
  | {
      readonly ok: false;
      readonly issues: readonly PackEditorValidationIssue[];
      readonly validation: PackEditorValidation;
    };

interface PackEditorProps {
  readonly adapter?: PersistenceAdapter;
  readonly registry?: ContentRegistry | null;
  readonly packs?: readonly LoadedContentPack[];
  readonly onPacksChange?: (packs: readonly LoadedContentPack[]) => void;
  readonly onBack?: () => void;
}

interface ParsedDefinitions<T> {
  readonly values: readonly T[];
  readonly issues: readonly PackEditorValidationIssue[];
}

interface ParsedDraftContent {
  readonly resources: readonly ResourceDef[];
  readonly buildings: readonly BuildingDef[];
  readonly professions: readonly ProfessionDef[];
  readonly scenarios: readonly ScenarioManifest[];
}

export function createDefaultPackEditorDraft(): PackEditorDraft {
  return {
    packId: "pack.my_pack",
    version: "1.0.0",
    name: "My Pack",
    dependsOnJson: "",
    resourcesJson: "",
    buildingsJson: "",
    professionsJson: "",
    scenariosJson: "",
    atlases: [],
  };
}

export function createMaritimeSampleDraft(): PackEditorDraft {
  return {
    ...createDefaultPackEditorDraft(),
    packId: "pack.maritime",
    name: "Maritime Pack",
    resourcesJson: prettyJson([
      {
        id: "resource.fish",
        schemaVersion: 1,
        contentVersion: "1.0.0",
        name: "Fish",
        flags: ["Edible", "Protein"],
        subFlags: ["Protein"],
        stackSize: 50,
        weight: 1,
      },
    ]),
    buildingsJson: prettyJson([
      {
        id: "building.fishing_pier_v1",
        schemaVersion: 1,
        contentVersion: "1.0.0",
        name: "Fishing Pier",
        footprint: {
          w: 2,
          h: 2,
          allowedTerrain: ["grass", "sand"],
        },
        build: {
          workRequired: 10,
          buildRequirement: [{ resource: "resource.log", count: 8 }],
        },
        work: {
          default: 1,
          min: 0,
          max: 2,
          allowCountChange: true,
        },
        produce: {
          recipe: "recipe.fish_from_pier",
          outputs: [{ resource: "resource.fish", count: 4 }],
          workTicks: 8,
          profession: "profession.fisher",
        },
        tags: ["food", "coastal"],
      },
    ]),
    professionsJson: prettyJson([
      {
        id: "profession.fisher",
        schemaVersion: 1,
        contentVersion: "1.0.0",
        name: "Fisher",
        jobs: ["workplaceWork"],
        yield: { base: 1 },
      },
    ]),
    scenariosJson: prettyJson([
      {
        schemaVersion: 1,
        id: "scenario.maritime_start",
        name: "Maritime Start",
        contentVersion: "base@0.24.6",
        seed: "2406",
        width: 64,
        height: 64,
        citizens: 5,
        citizenAges: [2, 2, 3, 4, 6],
        climate: "maritime",
        startTick: 0,
        startingStock: {
          "resource.berry": 60,
          "resource.log": 80,
        },
      },
    ]),
  };
}

export function validatePackDraft(
  draft: PackEditorDraft,
  options: PackEditorValidationOptions = {},
): PackEditorValidation {
  const issues: PackEditorValidationIssue[] = [];
  const dependsOn = parseOptionalJson(draft.dependsOnJson, "pack.json:dependsOn");
  issues.push(...dependsOn.issues);

  const resources = parseDefinitionText(
    "resources",
    draft.resourcesJson,
    ResourceDefSchema,
    PACK_CONTENT_PATHS.resources,
  );
  const buildings = parseDefinitionText(
    "buildings",
    draft.buildingsJson,
    BuildingDefSchema,
    PACK_CONTENT_PATHS.buildings,
  );
  const professions = parseDefinitionText(
    "professions",
    draft.professionsJson,
    ProfessionDefSchema,
    PACK_CONTENT_PATHS.professions,
  );
  const scenarios = parseScenarioDefinitions(draft.scenariosJson, PACK_CONTENT_PATHS.scenarios);
  issues.push(...resources.issues, ...buildings.issues, ...professions.issues, ...scenarios.issues);

  const manifestInput = buildManifestInput(draft, dependsOn.value);
  const manifestResult = parsePackManifest(manifestInput, "pack.json");
  const manifest = Either.isRight(manifestResult) ? manifestResult.right : undefined;
  if (Either.isLeft(manifestResult)) {
    issues.push(...manifestResult.left.map(toValidationIssue));
  }

  const content: ParsedDraftContent = {
    resources: resources.values,
    buildings: buildings.values,
    professions: professions.values,
    scenarios: scenarios.values,
  };
  issues.push(...validateDraftContentIds(content));

  const counts = countDraftFiles(content, draft);
  const pack =
    manifest && !hasErrors(resources, buildings, professions, scenarios)
      ? buildLoadedPack(manifest, content, draft.atlases, counts)
      : undefined;

  if (pack) {
    issues.push(...validateAgainstInstalledPacks(pack, options));
  }

  const sortedIssues = sortIssues(issues);
  return {
    ok: sortedIssues.every((issue) => issue.severity !== "error"),
    issues: sortedIssues,
    counts,
    ...(manifest ? { manifest } : {}),
    ...(pack ? { pack } : {}),
  };
}

export function packagePackDraftZip(
  draft: PackEditorDraft,
  options: PackEditorValidationOptions = {},
): PackEditorPackageResult {
  const validation = validatePackDraft(draft, options);
  if (!validation.ok || !validation.manifest || !validation.pack) {
    return { ok: false, issues: validation.issues, validation };
  }

  const entries = buildZipEntries(validation.pack);
  const zipBytes = zipSync(entries, { level: 6 });
  const reimported = loadContentPackZip(zipBytes);
  if (!reimported.ok) {
    const issues = reimported.errors.map(toValidationIssue);
    return {
      ok: false,
      issues,
      validation: {
        ...validation,
        ok: false,
        issues: sortIssues([...validation.issues, ...issues]),
      },
    };
  }

  return {
    ok: true,
    zipBytes,
    fileName: `${validation.manifest.id}.zip`,
    manifest: validation.manifest,
    pack: reimported.pack,
    validation,
  };
}

export async function createPackEditorAtlasFromFile(file: File): Promise<PackEditorAtlasDraft> {
  const path = atlasPathForFileName(file.name);
  if (!isSupportedAtlasPath(path)) {
    throw new Error("atlas uploads must be .png, .jpg, .jpeg, .webp, or .json files");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mediaType = file.type || mediaTypeForPath(path);
  const previewUrl = mediaType.startsWith("image/") ? bytesToDataUrl(bytes, mediaType) : undefined;
  return {
    path,
    mediaType,
    byteLength: bytes.byteLength,
    bytes,
    ...(previewUrl ? { previewUrl } : {}),
  };
}

export function PackEditor({
  adapter,
  registry = null,
  packs = [],
  onPacksChange,
  onBack,
}: PackEditorProps) {
  const atlasInputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<PackEditorDraft>(() => createDefaultPackEditorDraft());
  const [activeTab, setActiveTab] = useState<PackEditorTab>("resources");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const validation = useMemo(
    () => validatePackDraft(draft, { registry, packs }),
    [draft, registry, packs],
  );
  const errorCount = validation.issues.filter((issue) => issue.severity === "error").length;

  const updateDraft = <Key extends keyof PackEditorDraft>(
    key: Key,
    value: PackEditorDraft[Key],
  ): void => {
    setDraft((current) => ({ ...current, [key]: value }));
    setStatus("");
  };

  const updateTabText = (tab: PackEditorTab, value: string): void => {
    updateDraft(jsonKeyForTab(tab), value);
  };

  const handleFormatTab = (): void => {
    updateTabText(activeTab, formatJsonText(textForTab(draft, activeTab)));
  };

  const handleLoadSample = (): void => {
    setDraft(createMaritimeSampleDraft());
    setActiveTab("resources");
    setStatus("Maritime sample loaded. Add an atlas image or edit JSON, then download the ZIP.");
  };

  const handleAtlasUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(event.currentTarget.files ?? []).sort((left, right) =>
      left.name.localeCompare(right.name),
    );
    event.currentTarget.value = "";
    if (files.length === 0) return;

    const loaded: PackEditorAtlasDraft[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        loaded.push(await createPackEditorAtlasFromFile(file));
      } catch (error) {
        errors.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (loaded.length > 0) {
      setDraft((current) => ({
        ...current,
        atlases: mergeAtlases(current.atlases, loaded),
      }));
    }
    setStatus(
      errors.length > 0
        ? `Some atlas uploads were skipped: ${errors.join("; ")}`
        : `${loaded.length} atlas asset${loaded.length === 1 ? "" : "s"} added.`,
    );
  };

  const handleRemoveAtlas = (path: string): void => {
    updateDraft(
      "atlases",
      draft.atlases.filter((atlas) => atlas.path !== path),
    );
  };

  const handleDownload = (): void => {
    const result = packagePackDraftZip(draft, { registry, packs });
    if (!result.ok) {
      setStatus(`Fix ${result.issues.length} validation issue${result.issues.length === 1 ? "" : "s"} first.`);
      return;
    }
    try {
      downloadZip(result.zipBytes, result.fileName);
      setStatus(`Downloaded ${result.fileName}. Re-import it through the Mod Manager ZIP loader.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };

  const handleInstall = async (): Promise<void> => {
    if (!adapter || !onPacksChange) {
      setStatus("Install is unavailable until the Mod Manager storage adapter is ready.");
      return;
    }
    const packaged = packagePackDraftZip(draft, { registry, packs });
    if (!packaged.ok) {
      setStatus(
        `Fix ${packaged.issues.length} validation issue${packaged.issues.length === 1 ? "" : "s"} first.`,
      );
      return;
    }
    setBusy(true);
    setStatus("Installing generated ZIP through the pack loader…");
    try {
      const result = await installContentPackZip(packaged.zipBytes, {
        adapter,
        packs,
        ...(registry ? { registry } : {}),
      });
      if (!result.ok) {
        setStatus(result.errors.map((error) => `${error.path}: ${error.message}`).join("\n"));
        return;
      }
      onPacksChange(await adapter.listPacks());
      setStatus(`${result.pack.name} ${result.pack.version} installed through the pack loader.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pack-editor" aria-label="Pack Editor">
      <header className="pack-editor__head">
        <div>
          <h2>Pack Editor</h2>
          <p>Author data-only content packs, validate them live, add atlases, and download ZIPs.</p>
        </div>
        {onBack && (
          <button type="button" onClick={onBack}>
            Back
          </button>
        )}
      </header>

      <div className="pack-editor__layout">
        <form className="pack-editor__manifest" onSubmit={(event) => event.preventDefault()}>
          <fieldset className="pack-editor__fieldset">
            <legend>Pack manifest</legend>
            <label>
              <span>Pack id</span>
              <input
                id="pack-editor-id"
                type="text"
                value={draft.packId}
                onChange={(event) => updateDraft("packId", event.currentTarget.value)}
              />
            </label>
            <label>
              <span>Version</span>
              <input
                id="pack-editor-version"
                type="text"
                value={draft.version}
                onChange={(event) => updateDraft("version", event.currentTarget.value)}
              />
            </label>
            <label>
              <span>Name</span>
              <input
                id="pack-editor-name"
                type="text"
                value={draft.name}
                onChange={(event) => updateDraft("name", event.currentTarget.value)}
              />
            </label>
            <label>
              <span>Dependencies JSON</span>
              <textarea
                id="pack-editor-depends-on"
                value={draft.dependsOnJson}
                rows={5}
                placeholder={`{"pack.example":"1.0.0"}`}
                onChange={(event) => updateDraft("dependsOnJson", event.currentTarget.value)}
              />
            </label>
            <button type="button" onClick={handleLoadSample}>
              Load Maritime sample
            </button>
          </fieldset>

          <fieldset className="pack-editor__fieldset">
            <legend>Atlas upload</legend>
            <input
              ref={atlasInputRef}
              className="pack-editor__atlas-input"
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.json,image/png,image/jpeg,image/webp,application/json"
              multiple
              onChange={(event) => void handleAtlasUpload(event)}
            />
            <button type="button" onClick={() => atlasInputRef.current?.click()}>
              Upload atlas assets
            </button>
            {draft.atlases.length === 0 ? (
              <p className="pack-editor__empty">No atlas assets uploaded.</p>
            ) : (
              <ul className="pack-editor__atlas-list">
                {draft.atlases.map((atlas) => (
                  <li key={atlas.path}>
                    <div>
                      <strong>{atlas.path}</strong>
                      <span>
                        {atlas.mediaType}, {atlas.byteLength} bytes
                      </span>
                    </div>
                    {atlas.previewUrl && (
                      <img src={atlas.previewUrl} alt={`${atlas.path} preview`} />
                    )}
                    <button type="button" onClick={() => handleRemoveAtlas(atlas.path)}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        </form>

        <div className="pack-editor__workspace">
          <div className="pack-editor__tabs" role="tablist" aria-label="Content types">
            {PACK_EDITOR_TABS.map((tab) => (
              <button
                key={tab.key}
                id={`pack-editor-tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                aria-controls={`pack-editor-panel-${tab.key}`}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
                <span>{validation.counts[tab.key]}</span>
              </button>
            ))}
          </div>

          {PACK_EDITOR_TABS.map((tab) => (
            <section
              key={tab.key}
              id={`pack-editor-panel-${tab.key}`}
              className="pack-editor__tab-panel"
              role="tabpanel"
              aria-labelledby={`pack-editor-tab-${tab.key}`}
              hidden={activeTab !== tab.key}
            >
              <label htmlFor={`pack-editor-json-${tab.key}`}>
                Paste {tab.singular} JSON or a JSON array
              </label>
              <textarea
                id={`pack-editor-json-${tab.key}`}
                value={textForTab(draft, tab.key)}
                rows={20}
                spellCheck={false}
                placeholder={placeholderForTab(tab.key)}
                onChange={(event) => updateTabText(tab.key, event.currentTarget.value)}
              />
            </section>
          ))}

          <div className="pack-editor__actions">
            <button type="button" onClick={handleFormatTab} disabled={!textForTab(draft, activeTab).trim()}>
              Format tab JSON
            </button>
            <button type="button" onClick={handleDownload} disabled={!validation.ok || busy}>
              Download ZIP
            </button>
            <button
              type="button"
              onClick={() => void handleInstall()}
              disabled={!validation.ok || busy || !adapter || !onPacksChange}
            >
              Install via loader
            </button>
          </div>
        </div>

        <aside className="pack-editor__validation" role="status" aria-live="polite">
          <h3>Live validation</h3>
          <dl>
            <div>
              <dt>Content</dt>
              <dd>
                {validation.counts.resources} resources, {validation.counts.buildings} buildings,{" "}
                {validation.counts.professions} professions, {validation.counts.scenarios} scenarios
              </dd>
            </div>
            <div>
              <dt>Files</dt>
              <dd>
                {validation.counts.files} files, {validation.counts.atlases} atlases
              </dd>
            </div>
          </dl>
          {errorCount === 0 ? (
            <p className="pack-editor__valid">Pack is valid and ready to package.</p>
          ) : (
            <p className="pack-editor__invalid">
              {errorCount} error{errorCount === 1 ? "" : "s"} must be fixed before packaging.
            </p>
          )}
          {validation.issues.length > 0 && (
            <ul className="pack-editor__issues">
              {validation.issues.map((issue) => (
                <li key={`${issue.severity}:${issue.path}:${issue.message}`}>
                  <code>{issue.path}</code>
                  <span>{issue.message}</span>
                </li>
              ))}
            </ul>
          )}
          {status && <pre className="pack-editor__status">{status}</pre>}
        </aside>
      </div>
    </section>
  );
}

function buildManifestInput(draft: PackEditorDraft, dependsOn: unknown): Record<string, unknown> {
  const content: Record<PackEditorTab, string[] | undefined> = {
    resources: draft.resourcesJson.trim() ? [PACK_CONTENT_PATHS.resources] : undefined,
    buildings: draft.buildingsJson.trim() ? [PACK_CONTENT_PATHS.buildings] : undefined,
    professions: draft.professionsJson.trim() ? [PACK_CONTENT_PATHS.professions] : undefined,
    scenarios: draft.scenariosJson.trim() ? [PACK_CONTENT_PATHS.scenarios] : undefined,
  };
  const manifest: Record<string, unknown> = {
    id: draft.packId.trim(),
    version: draft.version.trim(),
    name: draft.name.trim(),
    content: Object.fromEntries(
      (Object.entries(content) as Array<[PackEditorTab, string[] | undefined]>).filter(
        ([, paths]) => paths !== undefined,
      ),
    ),
  };
  if (dependsOn !== undefined) manifest.dependsOn = dependsOn;
  if (draft.atlases.length > 0) {
    manifest.atlases = draft.atlases.map((atlas) => atlas.path).sort((left, right) => left.localeCompare(right));
  }
  return manifest;
}

function parseDefinitionText<T, I>(
  kind: PackEditorTab,
  text: string,
  schema: Schema.Schema<T, I, never>,
  file: string,
): ParsedDefinitions<T> {
  if (!text.trim()) return { values: [], issues: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      values: [],
      issues: [
        {
          severity: "error",
          path: file,
          message: error instanceof Error ? error.message : "invalid JSON",
        },
      ],
    };
  }

  if (Array.isArray(parsed)) {
    const decodedArray = decodeContent(Schema.Array(schema), parsed, file);
    if (Either.isRight(decodedArray)) return { values: decodedArray.right, issues: [] };
    return {
      values: [],
      issues: decodedArray.left.map((error) => ({
        severity: "error",
        path: `${kind}:${error.path}`,
        message: error.message,
      })),
    };
  }

  const decodedOne = decodeContent(schema, parsed, file);
  if (Either.isRight(decodedOne)) return { values: [decodedOne.right], issues: [] };
  return {
    values: [],
    issues: decodedOne.left.map((error) => ({
      severity: "error",
      path: `${kind}:${error.path}`,
      message: error.message,
    })),
  };
}

function parseScenarioDefinitions(text: string, file: string): ParsedDefinitions<ScenarioManifest> {
  if (!text.trim()) return { values: [], issues: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      values: [],
      issues: [
        {
          severity: "error",
          path: file,
          message: error instanceof Error ? error.message : "invalid JSON",
        },
      ],
    };
  }

  const entries = Array.isArray(parsed) ? parsed : [parsed];
  const values: ScenarioManifest[] = [];
  const issues: PackEditorValidationIssue[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const result = parseScenarioManifestJson(stableStringify(entry));
    if (result.ok) values.push(result.manifest);
    else {
      issues.push({
        severity: "error",
        path: `${file}${entries.length > 1 ? `[${index}]` : ""}`,
        message: result.error,
      });
    }
  }
  return { values, issues };
}

function parseOptionalJson(
  text: string,
  path: string,
): { readonly value?: unknown; readonly issues: readonly PackEditorValidationIssue[] } {
  if (!text.trim()) return { issues: [] };
  try {
    return { value: JSON.parse(text) as unknown, issues: [] };
  } catch (error) {
    return {
      issues: [
        {
          severity: "error",
          path,
          message: error instanceof Error ? error.message : "invalid JSON",
        },
      ],
    };
  }
}

function validateDraftContentIds(content: ParsedDraftContent): PackEditorValidationIssue[] {
  const owners = new Map<string, string[]>();
  const collect = (kind: PackContentKind, defs: readonly { readonly id: string }[]): void => {
    for (const def of defs) {
      const path = `${kind}.${def.id}`;
      const bucket = owners.get(def.id);
      if (bucket) bucket.push(path);
      else owners.set(def.id, [path]);
    }
  };
  collect("resources", content.resources);
  collect("buildings", content.buildings);
  collect("professions", content.professions);
  collect("scenarios", content.scenarios);

  return [...owners.entries()]
    .filter(([, paths]) => paths.length > 1)
    .map(([id, paths]) => ({
      severity: "error" as const,
      path: `pack:ids.${id}`,
      message: `duplicate content id ${id} across tabs (${paths.sort().join(", ")})`,
    }));
}

function validateAgainstInstalledPacks(
  pack: LoadedContentPack,
  options: PackEditorValidationOptions,
): PackEditorValidationIssue[] {
  const issues: PackEditorValidationIssue[] = [];
  if (!options.registry) {
    const duplicate = options.packs?.find((existing) => existing.id === pack.id);
    if (duplicate) {
      issues.push({
        severity: "error",
        path: `${pack.id}:pack`,
        message: `pack id ${pack.id} is already installed as ${duplicate.name}@${duplicate.version}`,
      });
    }
    return issues;
  }

  const analysis = analyzeContentPackConflicts(options.registry, pack, {
    ...(options.packs ? { existingPacks: options.packs } : {}),
  });
  issues.push(...analysis.errors.map(toValidationIssue));
  issues.push(
    ...analysis.conflicts.map((conflict) => ({
      severity: "error" as const,
      path: `${conflict.incoming.originId}:${conflict.kind}.${conflict.id}`,
      message: `${conflict.message}; add a valid extends target or resolve it in Mod Manager`,
    })),
  );
  return issues;
}

function buildLoadedPack(
  manifest: PackManifest,
  content: ParsedDraftContent,
  atlases: readonly PackEditorAtlasDraft[],
  counts: PackEditorCounts,
): LoadedContentPack {
  const atlasAssets = [...atlases]
    .sort((left, right) => left.path.localeCompare(right.path))
    .map((atlas) => ({
      path: atlas.path,
      mediaType: atlas.mediaType,
      byteLength: atlas.byteLength,
      bytes: atlas.bytes,
    }));
  const unpackedByteLength =
    TEXT_ENCODER.encode(stableStringify(manifest)).byteLength +
    encodedContentLength(manifest.content.resources, content.resources) +
    encodedContentLength(manifest.content.buildings, content.buildings) +
    encodedContentLength(manifest.content.professions, content.professions) +
    encodedContentLength(manifest.content.scenarios, content.scenarios) +
    atlasAssets.reduce((sum, atlas) => sum + atlas.byteLength, 0);
  return {
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    manifest,
    content,
    atlases: atlasAssets,
    byteLength: 0,
    unpackedByteLength,
    fileCount: counts.files,
  };
}

function buildZipEntries(pack: LoadedContentPack): Record<string, Uint8Array> {
  const entries = new Map<string, Uint8Array>();
  entries.set("pack.json", encodeJson(pack.manifest));
  addContentEntry(entries, pack.manifest.content.resources, pack.content.resources);
  addContentEntry(entries, pack.manifest.content.buildings, pack.content.buildings);
  addContentEntry(entries, pack.manifest.content.professions, pack.content.professions);
  addContentEntry(entries, pack.manifest.content.scenarios, pack.content.scenarios);
  for (const atlas of [...pack.atlases].sort((left, right) => left.path.localeCompare(right.path))) {
    entries.set(atlas.path, atlas.bytes);
  }

  const output: Record<string, Uint8Array> = {};
  for (const [path, bytes] of [...entries.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    output[path] = bytes;
  }
  return output;
}

function addContentEntry<T>(
  entries: Map<string, Uint8Array>,
  paths: readonly string[] | undefined,
  defs: readonly T[],
): void {
  const path = paths?.[0];
  if (!path) return;
  entries.set(path, encodeJson(defs));
}

function countDraftFiles(content: ParsedDraftContent, draft: PackEditorDraft): PackEditorCounts {
  const contentFileCount =
    (draft.resourcesJson.trim() ? 1 : 0) +
    (draft.buildingsJson.trim() ? 1 : 0) +
    (draft.professionsJson.trim() ? 1 : 0) +
    (draft.scenariosJson.trim() ? 1 : 0);
  return {
    resources: content.resources.length,
    buildings: content.buildings.length,
    professions: content.professions.length,
    scenarios: content.scenarios.length,
    atlases: draft.atlases.length,
    files: 1 + contentFileCount + draft.atlases.length,
  };
}

function hasErrors(...parsed: Array<ParsedDefinitions<unknown>>): boolean {
  return parsed.some((result) => result.issues.some((issue) => issue.severity === "error"));
}

function toValidationIssue(error: ContentLoadError): PackEditorValidationIssue {
  return { severity: "error", path: error.path, message: error.message };
}

function sortIssues(issues: readonly PackEditorValidationIssue[]): PackEditorValidationIssue[] {
  return [...issues].sort(
    (left, right) =>
      left.severity.localeCompare(right.severity) ||
      left.path.localeCompare(right.path) ||
      left.message.localeCompare(right.message),
  );
}

function mergeAtlases(
  current: readonly PackEditorAtlasDraft[],
  incoming: readonly PackEditorAtlasDraft[],
): readonly PackEditorAtlasDraft[] {
  const byPath = new Map<string, PackEditorAtlasDraft>();
  for (const atlas of current) byPath.set(atlas.path, atlas);
  for (const atlas of incoming) byPath.set(atlas.path, atlas);
  return [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
}

function atlasPathForFileName(fileName: string): string {
  const rawName = fileName.split(/[\\/]/).pop() ?? "atlas.png";
  const safeName = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^_+/, "");
  return `atlases/${safeName || "atlas.png"}`;
}

function isSupportedAtlasPath(path: string): boolean {
  return SUPPORTED_ATLAS_EXTENSIONS.has(extensionForPath(path));
}

function mediaTypeForPath(path: string): string {
  switch (extensionForPath(path)) {
    case ".json":
      return "application/json";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    default:
      return "application/octet-stream";
  }
}

function extensionForPath(path: string): string {
  const dot = path.toLowerCase().lastIndexOf(".");
  return dot >= 0 ? path.toLowerCase().slice(dot) : "";
}

function bytesToDataUrl(bytes: Uint8Array, mediaType: string): string | undefined {
  if (typeof btoa !== "function") return undefined;
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...chunk);
  }
  return `data:${mediaType};base64,${btoa(binary)}`;
}

function encodeJson(value: unknown): Uint8Array {
  return TEXT_ENCODER.encode(`${stableStringify(value)}\n`);
}

function encodedContentLength(paths: readonly string[] | undefined, value: unknown): number {
  return paths?.[0] ? encodeJson(value).byteLength : 0;
}

function textForTab(draft: PackEditorDraft, tab: PackEditorTab): string {
  return draft[jsonKeyForTab(tab)];
}

function jsonKeyForTab(tab: PackEditorTab): keyof Pick<
  PackEditorDraft,
  "resourcesJson" | "buildingsJson" | "professionsJson" | "scenariosJson"
> {
  switch (tab) {
    case "resources":
      return "resourcesJson";
    case "buildings":
      return "buildingsJson";
    case "professions":
      return "professionsJson";
    case "scenarios":
      return "scenariosJson";
  }
}

function placeholderForTab(tab: PackEditorTab): string {
  switch (tab) {
    case "resources":
      return prettyJson([{ id: "resource.fish", schemaVersion: 1, contentVersion: "1.0.0", name: "Fish", flags: ["Edible", "Protein"], subFlags: ["Protein"] }]);
    case "buildings":
      return prettyJson([{ id: "building.fishing_pier_v1", schemaVersion: 1, contentVersion: "1.0.0", name: "Fishing Pier", footprint: { w: 2, h: 2 } }]);
    case "professions":
      return prettyJson([{ id: "profession.fisher", schemaVersion: 1, contentVersion: "1.0.0", name: "Fisher", jobs: ["workplaceWork"] }]);
    case "scenarios":
      return prettyJson([{ id: "scenario.maritime_start", name: "Maritime Start", contentVersion: "base@0.24.6", seed: "2406", width: 64, height: 64, citizens: 5, startTick: 0, startingStock: {} }]);
  }
}

function prettyJson(value: unknown): string {
  return JSON.stringify(sortValue(value), null, 2);
}

function formatJsonText(text: string): string {
  if (!text.trim()) return text;
  try {
    return prettyJson(JSON.parse(text) as unknown);
  } catch {
    return text;
  }
}

function downloadZip(bytes: Uint8Array, fileName: string): void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    throw new Error("pack download requires a browser document");
  }
  const blob = new Blob([copyToArrayBuffer(bytes)], { type: "application/zip" });
  const objectUrl = window.URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.URL.revokeObjectURL(objectUrl);
  }
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
