import { type ChangeEvent, type DragEvent, useRef, useState } from "react";

import {
  analyzeContentPackConflicts,
  type ContentRegistry,
  installLoadedContentPack,
  loadContentPackZip,
  type LoadedContentPack,
  normalizePackConflictResolutions,
  type PackConflictResolution,
  type PackConflictWinner,
  type PackContentConflict,
} from "../content";
import type { PersistenceAdapter } from "../engine/persistence";
import { t } from "../i18n";

interface ModManagerProps {
  readonly adapter: PersistenceAdapter;
  readonly registry?: ContentRegistry | null;
  readonly packs: readonly LoadedContentPack[];
  readonly onPacksChange: (packs: readonly LoadedContentPack[]) => void;
  readonly onBack?: () => void;
}

interface PendingConflictResolution {
  readonly pack: LoadedContentPack;
  readonly conflicts: readonly PackContentConflict[];
  readonly choices: Readonly<Record<string, PackConflictWinner>>;
}

export function ModManager({ adapter, registry, packs, onPacksChange, onBack }: ModManagerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [pendingResolution, setPendingResolution] = useState<PendingConflictResolution | null>(null);

  const applyLoadedPack = async (
    pack: LoadedContentPack,
    conflictResolutions: readonly PackConflictResolution[] = [],
  ): Promise<void> => {
    setErrors([]);
    const result = await installLoadedContentPack(pack, {
      adapter,
      packs,
      conflictResolutions,
      ...(registry ? { registry } : {}),
    });
    if (!result.ok) {
      setErrors(result.errors.map((error) => `${error.path}: ${error.message}`));
      setStatus(t("mods.status.rejected"));
      return;
    }
    const nextPacks = await adapter.listPacks();
    onPacksChange(nextPacks);
    setPendingResolution(null);
    setStatus(
      t("mods.status.loaded", {
        name: result.pack.name,
        version: result.pack.version,
      }),
    );
  };

  const loadFile = async (file: File | null): Promise<void> => {
    setDragging(false);
    setErrors([]);
    setPendingResolution(null);
    if (!file) {
      setStatus(t("mods.status.noFile"));
      return;
    }
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setErrors([t("mods.status.notZip")]);
      setStatus("");
      return;
    }

    setLoading(true);
    setStatus(t("mods.status.loading", { name: file.name }));
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loaded = loadContentPackZip(bytes);
      if (!loaded.ok) {
        setErrors(loaded.errors.map((error) => `${error.path}: ${error.message}`));
        setStatus(t("mods.status.rejected"));
        return;
      }

      if (registry) {
        const analysis = analyzeContentPackConflicts(registry, loaded.pack, { existingPacks: packs });
        if (analysis.errors.length > 0) {
          setErrors(analysis.errors.map((error) => `${error.path}: ${error.message}`));
          setStatus(t("mods.status.rejected"));
          return;
        }
        if (analysis.conflicts.length > 0) {
          setPendingResolution({
            pack: loaded.pack,
            conflicts: analysis.conflicts,
            choices: Object.fromEntries(
              analysis.conflicts.map((conflict) => [conflictKey(conflict), "existing"]),
            ) as Record<string, PackConflictWinner>,
          });
          setStatus(t("mods.status.conflicts", { count: analysis.conflicts.length }));
          return;
        }
      }

      await applyLoadedPack(loaded.pack);
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)]);
      setStatus(t("mods.status.rejected"));
    } finally {
      setLoading(false);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    setDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    const file = event.dataTransfer.files[0] ?? null;
    void loadFile(file);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    void loadFile(file);
  };

  const setConflictChoice = (key: string, winner: PackConflictWinner): void => {
    setPendingResolution((current) =>
      current
        ? {
            ...current,
            choices: {
              ...current.choices,
              [key]: winner,
            },
          }
        : current,
    );
  };

  const handleApplyResolution = async (): Promise<void> => {
    if (!pendingResolution) return;
    const conflictResolutions = normalizePackConflictResolutions(
      pendingResolution.conflicts.map((conflict) => {
        const key = conflictKey(conflict);
        return {
          kind: conflict.kind,
          id: conflict.id,
          winner: pendingResolution.choices[key] ?? "existing",
          existingOriginId: conflict.existing.originId,
          incomingOriginId: conflict.incoming.originId,
        };
      }),
    );
    setErrors([]);
    setLoading(true);
    setStatus(t("mods.status.applying"));
    try {
      await applyLoadedPack(pendingResolution.pack, conflictResolutions);
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)]);
      setStatus(t("mods.status.rejected"));
    } finally {
      setLoading(false);
    }
  };

  const handleCancelResolution = (): void => {
    setPendingResolution(null);
    setErrors([]);
    setStatus("");
  };

  return (
    <section className="mod-manager" aria-label={t("mods.title")}>
      <header className="mod-manager__head">
        <div>
          <h2>{t("mods.title")}</h2>
          <p>{t("mods.subtitle")}</p>
        </div>
        {onBack && (
          <button type="button" onClick={onBack}>
            {t("start.back")}
          </button>
        )}
      </header>

      <div
        className={`mod-manager__dropzone${dragging ? " is-dragging" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          className="mod-manager__file-input"
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          aria-label={t("mods.chooseZip")}
          onChange={handleFileChange}
        />
        <strong>{t("mods.dropTitle")}</strong>
        <p>{t("mods.dropHint")}</p>
        <button type="button" onClick={() => inputRef.current?.click()} disabled={loading}>
          {loading ? t("mods.loading") : t("mods.chooseZip")}
        </button>
      </div>

      {status && (
        <p className="mod-manager__status" role="status">
          {status}
        </p>
      )}
      {errors.length > 0 && (
        <ul className="mod-manager__errors" role="alert">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
      {pendingResolution && (
        <section className="mod-manager__conflicts" role="alert" aria-live="polite">
          <h3>{t("mods.conflicts.title")}</h3>
          <p>{t("mods.conflicts.body")}</p>
          <ul>
            {pendingResolution.conflicts.map((conflict) => {
              const key = conflictKey(conflict);
              const choice = pendingResolution.choices[key] ?? "existing";
              return (
                <li key={key}>
                  <strong>
                    {conflict.kind}: {conflict.id}
                  </strong>
                  <span>{t("mods.conflicts.existing", { origin: conflict.existing.originLabel })}</span>
                  <span>{t("mods.conflicts.incoming", { origin: conflict.incoming.originLabel })}</span>
                  <fieldset disabled={loading}>
                    <legend>{t("mods.conflicts.choice")}</legend>
                    <label>
                      <input
                        type="radio"
                        name={`mod-conflict-${key}`}
                        checked={choice === "existing"}
                        onChange={() => setConflictChoice(key, "existing")}
                      />
                      {t("mods.conflicts.keepExisting")}
                    </label>
                    <label>
                      <input
                        type="radio"
                        name={`mod-conflict-${key}`}
                        checked={choice === "incoming"}
                        onChange={() => setConflictChoice(key, "incoming")}
                      />
                      {t("mods.conflicts.keepIncoming")}
                    </label>
                  </fieldset>
                </li>
              );
            })}
          </ul>
          <div className="mod-manager__conflict-actions">
            <button type="button" onClick={() => void handleApplyResolution()} disabled={loading}>
              {t("mods.conflicts.apply")}
            </button>
            <button type="button" onClick={handleCancelResolution} disabled={loading}>
              {t("mods.conflicts.cancel")}
            </button>
          </div>
        </section>
      )}

      <div className="mod-manager__list">
        <h3>{t("mods.installed")}</h3>
        {packs.length === 0 ? (
          <p className="mod-manager__empty">{t("mods.empty")}</p>
        ) : (
          <ul>
            {packs.map((pack) => (
              <li key={pack.id}>
                <strong>{pack.name}</strong>
                <span>
                  {pack.id}@{pack.version}
                </span>
                <small>
                  {t("mods.counts", {
                    resources: pack.content.resources.length,
                    buildings: pack.content.buildings.length,
                    professions: pack.content.professions.length,
                    scenarios: pack.content.scenarios.length,
                  })}
                </small>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function conflictKey(conflict: PackContentConflict): string {
  return `${conflict.kind}:${conflict.id}:${conflict.existing.originId}`;
}
