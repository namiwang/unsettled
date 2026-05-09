import { useCallback, useEffect, useRef, useState } from "react";

import {
  AUTOSAVE_INTERVAL_TICKS,
  type AutosaveRecord,
  createIndexedDbPersistenceAdapter,
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  formatSavePackList,
  isPersistenceError,
  isSavePackCompatibilityError,
  loadAutosavedSnapshot,
  loadSavedSnapshot,
  normalizeSavePackReferences,
  type PersistenceAdapter,
  type SaveMeta,
  type SavePackCompatibilityError,
  type SavePackReference,
  serializeSnapshot,
  shouldAutosaveTick,
  type Thumbnail,
  unframeSave,
  writeAutosave,
} from "../engine/persistence";
import type { SessionRecorder } from "../engine/session/recorder";
import { exportSessionRecord, type SessionExportResult } from "../engine/session/serialize";
import type { SnapshotState } from "../engine/snapshot";
import { t } from "../i18n";
import type { SimRuntime } from "../runtime/sim";
import { Modal } from "./Modal";
import { Icon } from "./shell/Icon";

interface SavePanelProps {
  readonly runtime: SimRuntime | null;
  readonly onLoadSnapshot: (snapshot: SnapshotState) => void;
  readonly adapter?: PersistenceAdapter;
  readonly now?: () => number;
  readonly activePacks?: readonly SavePackReference[];
  readonly installedPacks?: readonly SavePackReference[];
  readonly sessionRecorder?: SessionRecorder | null;
}

type ConfirmState =
  | { readonly kind: "load"; readonly item: SaveListItem }
  | { readonly kind: "delete"; readonly save: SaveMeta }
  | { readonly kind: "rename"; readonly save: SaveMeta; readonly title: string }
  | null;

type RecoveryState = { readonly item: SaveListItem; readonly message: string } | null;
type PackCompatibilityState = {
  readonly item: SaveListItem;
  readonly error: SavePackCompatibilityError;
} | null;

type SaveListItem =
  | { readonly kind: "manual"; readonly save: SaveMeta }
  | { readonly kind: "autosave"; readonly autosave: AutosaveRecord };

const defaultAdapter = createIndexedDbPersistenceAdapter();
const EMPTY_PACKS: readonly SavePackReference[] = [];

export function SavePanel({
  runtime,
  onLoadSnapshot,
  adapter = defaultAdapter,
  now = Date.now,
  activePacks = EMPTY_PACKS,
  installedPacks,
  sessionRecorder = null,
}: SavePanelProps) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(() => defaultSaveTitle(now()));
  const [items, setItems] = useState<SaveListItem[]>([]);
  const [thumbnails, setThumbnails] = useState<ReadonlyMap<string, Thumbnail>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [recovery, setRecovery] = useState<RecoveryState>(null);
  const [packCompatibility, setPackCompatibility] = useState<PackCompatibilityState>(null);
  const [sessionExport, setSessionExport] = useState<SessionExportResult | null>(null);
  const [sessionDownloadUrl, setSessionDownloadUrl] = useState<string | null>(null);
  const lastAutosaveMonth = useRef(0);
  const autosaveBusy = useRef(false);

  const refresh = useCallback(async () => {
    const [listed, autosaves] = await Promise.all([adapter.listSaves(), adapter.listAutosaves()]);
    const nextItems: SaveListItem[] = [
      ...listed.map((save) => ({ kind: "manual" as const, save })),
      ...autosaves.map((autosave) => ({ kind: "autosave" as const, autosave })),
    ].sort((left, right) => updatedAtForItem(right) - updatedAtForItem(left));
    const thumbEntries = await Promise.all(
      listed.map(async (save) => [save.saveId, await adapter.getThumbnail(save.saveId)] as const),
    );
    const nextThumbnails = new Map<string, Thumbnail>();
    for (const [saveId, thumbnail] of thumbEntries) {
      if (thumbnail) nextThumbnails.set(saveId, thumbnail);
    }
    setItems(nextItems);
    setThumbnails(nextThumbnails);
  }, [adapter]);

  useEffect(() => {
    if (!open) return;
    void refresh().catch((err: unknown) => setError(errorMessage(err)));
  }, [open, refresh]);

  useEffect(() => {
    if (!runtime) return undefined;
    lastAutosaveMonth.current = Math.floor(runtime.getTick() / AUTOSAVE_INTERVAL_TICKS);
    const unsubscribe = runtime.onStats((stats) => {
      if (!shouldAutosaveTick(lastAutosaveMonth.current, stats.tick) || autosaveBusy.current)
        return;
      lastAutosaveMonth.current = Math.floor(stats.tick / AUTOSAVE_INTERVAL_TICKS);
      autosaveBusy.current = true;
      void runtime
        .requestSnapshot()
        .then((snapshot) => writeAutosave(adapter, snapshot, stats.tick, now(), activePacks))
        .catch((err: unknown) => setError(errorMessage(err)))
        .finally(() => {
          autosaveBusy.current = false;
        });
    });
    return unsubscribe;
  }, [activePacks, adapter, now, runtime]);

  useEffect(() => {
    if (!sessionExport) {
      setSessionDownloadUrl(null);
      return undefined;
    }
    const file = sessionExport.file;
    const BlobCtor = globalThis.Blob;
    const createObjectURL = globalThis.URL?.createObjectURL;
    const revokeObjectURL = globalThis.URL?.revokeObjectURL;
    if (typeof BlobCtor === "function" && typeof createObjectURL === "function") {
      const objectUrl = createObjectURL(new BlobCtor([file.contents], { type: file.mimeType }));
      setSessionDownloadUrl(objectUrl);
      return () => {
        if (typeof revokeObjectURL === "function") revokeObjectURL(objectUrl);
      };
    }
    setSessionDownloadUrl(
      `data:${file.mimeType};charset=utf-8,${encodeURIComponent(file.contents)}`,
    );
    return undefined;
  }, [sessionExport]);

  const save = useCallback(async () => {
    if (!runtime || busy) return;
    setBusy(true);
    setError(null);
    try {
      const snapshot = await runtime.requestSnapshot();
      const savePacks = normalizeSavePackReferences(activePacks);
      const payload = serializeSnapshot(snapshot.state, { packs: savePacks });
      const header = unframeSave(payload).header;
      const timestamp = now();
      const saveId = `save-${timestamp}-${snapshot.state.tick}`;
      const snapshotId = `snapshot-${snapshot.state.tick}`;
      const compressionFields = {
        ...(header.codecName !== undefined ? { codecName: header.codecName } : {}),
        ...(header.uncompressedByteLength !== undefined
          ? { uncompressedByteLength: header.uncompressedByteLength }
          : {}),
        ...(header.legacyByteLength !== undefined
          ? { legacyByteLength: header.legacyByteLength }
          : {}),
      };
      const meta: SaveMeta = {
        saveId,
        title: title.trim() || defaultSaveTitle(timestamp),
        createdAt: timestamp,
        updatedAt: timestamp,
        saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
        contentVersion: snapshot.state.contentVersion,
        engineVersion: header.engineVersion,
        activeSnapshotId: snapshotId,
        byteLength: payload.byteLength,
        codecVersion: CURRENT_CODEC_VERSION,
        ...compressionFields,
        packs: header.packs,
        thumbnailId: saveId,
      };
      await adapter.saveSnapshot(
        meta,
        {
          saveId,
          snapshotId,
          createdAt: timestamp,
          codecVersion: CURRENT_CODEC_VERSION,
          checksum: header.checksum,
          byteLength: payload.byteLength,
          payload,
        },
        {
          saveId,
          dataUrl: thumbnailForSnapshot(snapshot.state),
          updatedAt: timestamp,
        },
      );
      setTitle(defaultSaveTitle(timestamp));
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [activePacks, adapter, busy, now, refresh, runtime, title]);

  const exportSession = useCallback(async () => {
    if (!runtime || !sessionRecorder || busy) return;
    setBusy(true);
    setError(null);
    try {
      const snapshot = await runtime.requestSnapshot();
      const result = exportSessionRecord(sessionRecorder.snapshot(snapshot.state.tick));
      setSessionExport(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [busy, runtime, sessionRecorder]);

  const startRename = useCallback((saveMeta: SaveMeta) => {
    setConfirm({ kind: "rename", save: saveMeta, title: saveMeta.title });
  }, []);

  const loadItem = useCallback(
    async (item: SaveListItem, allowMajorPackVersionMismatch = false): Promise<SnapshotState> => {
      const packLoadOptions = {
        ...(installedPacks !== undefined ? { installedPacks } : {}),
        ...(allowMajorPackVersionMismatch ? { allowMajorPackVersionMismatch: true } : {}),
      };
      const decoded =
        item.kind === "manual"
          ? await loadSavedSnapshot(adapter, {
              saveId: item.save.saveId,
              now,
              ...packLoadOptions,
            })
          : await loadAutosavedSnapshot(adapter, {
              saveId: item.autosave.saveId,
              sequence: item.autosave.sequence,
              now,
              ...packLoadOptions,
            });
      return decoded.snapshot;
    },
    [adapter, installedPacks, now],
  );

  const confirmAction = useCallback(async () => {
    if (!confirm || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (confirm.kind === "load") {
        try {
          const snapshot = await loadItem(confirm.item);
          onLoadSnapshot(snapshot);
          setOpen(false);
        } catch (err) {
          if (isSavePackCompatibilityError(err)) {
            setPackCompatibility({ item: confirm.item, error: err });
            setConfirm(null);
            return;
          }
          if (isCorruptedSaveError(err)) {
            setRecovery({ item: confirm.item, message: errorMessage(err) });
            setConfirm(null);
            return;
          }
          throw err;
        }
      } else if (confirm.kind === "delete") {
        await adapter.deleteSave(confirm.save.saveId);
        await refresh();
      } else {
        await adapter.putSaveMeta({
          ...confirm.save,
          title: confirm.title.trim() || confirm.save.title,
          updatedAt: now(),
        });
        await refresh();
      }
      setConfirm(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [adapter, busy, confirm, loadItem, now, onLoadSnapshot, refresh]);

  const tryAutosaveRecovery = useCallback(async () => {
    if (!recovery || recovery.item.kind !== "manual" || busy) return;
    setBusy(true);
    setError(null);
    try {
      const decoded = await loadAutosavedSnapshot(adapter, {
        saveId: recovery.item.save.saveId,
        now,
        ...(installedPacks !== undefined ? { installedPacks } : {}),
      });
      onLoadSnapshot(decoded.snapshot);
      setRecovery(null);
      setConfirm(null);
      setOpen(false);
    } catch (err) {
      if (isSavePackCompatibilityError(err)) {
        setPackCompatibility({ item: recovery.item, error: err });
        setRecovery(null);
        return;
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [adapter, busy, installedPacks, now, onLoadSnapshot, recovery]);

  const continuePackMismatchLoad = useCallback(async () => {
    if (!packCompatibility || busy) return;
    setBusy(true);
    setError(null);
    try {
      const snapshot = await loadItem(packCompatibility.item, true);
      onLoadSnapshot(snapshot);
      setPackCompatibility(null);
      setConfirm(null);
      setOpen(false);
    } catch (err) {
      if (isCorruptedSaveError(err)) {
        setRecovery({ item: packCompatibility.item, message: errorMessage(err) });
        setPackCompatibility(null);
        return;
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [busy, loadItem, onLoadSnapshot, packCompatibility]);

  return (
    <section className="save-panel" aria-label="save and load">
      <button
        type="button"
        className="save-panel__trigger"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
      >
        <Icon name="save" />
        Save / Load
      </button>
      {open && (
        <div className="save-panel__popover">
          <label className="save-panel__field">
            <span>Name</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <button type="button" onClick={save} disabled={!runtime || busy}>
            <Icon name="save" />
            Save
          </button>
          <button
            type="button"
            onClick={exportSession}
            disabled={!runtime || !sessionRecorder || busy}
          >
            <Icon name="load" />
            {t("session.export")}
          </button>
          {sessionExport && (
            <div className="save-panel__session-export">
              <label className="save-panel__field">
                <span>{t("session.url")}</span>
                <textarea readOnly value={sessionExportUrl(sessionExport.fragment)} />
              </label>
              {sessionExport.warnings.map((warning) => (
                <p key={warning} className="save-panel__error">
                  {warning}
                </p>
              ))}
              {sessionDownloadUrl && (
                <>
                  <a
                    className="save-panel__session-download"
                    href={sessionDownloadUrl}
                    download={sessionExport.file.filename}
                  >
                    {t("session.download")}
                  </a>
                  <p>{t("session.fileSize", { size: formatBytes(sessionExport.file.byteLength) })}</p>
                </>
              )}
            </div>
          )}
          {error && <p className="save-panel__error">{error}</p>}
          <div className="save-panel__list" role="list" aria-label="saved games">
            {items.length === 0 && <p className="save-panel__empty">{t("save.empty")}</p>}
            {items.map((item) => {
              const thumbnail =
                item.kind === "manual" ? thumbnails.get(item.save.saveId) : undefined;
              return (
                <article key={keyForItem(item)} className="save-panel__item" role="listitem">
                  {thumbnail ? <img src={thumbnail.dataUrl} alt="" aria-hidden="true" /> : <span />}
                  <div>
                    <h3>{titleForItem(item)}</h3>
                    <p>{subtitleForItem(item)}</p>
                    <p className="save-panel__packs">{packSummaryForItem(item)}</p>
                  </div>
                  <div className="save-panel__actions">
                    <button type="button" onClick={() => setConfirm({ kind: "load", item })}>
                      <Icon name="load" />
                      Load
                    </button>
                    {item.kind === "manual" && (
                      <>
                        <button type="button" onClick={() => startRename(item.save)}>
                          <Icon name="rename" />
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirm({ kind: "delete", save: item.save })}
                        >
                          <Icon name="delete" />
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
      {confirm && (
        <Modal title={modalTitle(confirm.kind)} onClose={() => setConfirm(null)}>
          {confirm.kind === "rename" ? (
            <label className="modal__field">
              <span>Name</span>
              <input
                value={confirm.title}
                onChange={(event) =>
                  setConfirm((current) =>
                    current?.kind === "rename"
                      ? { ...current, title: event.target.value }
                      : current,
                  )
                }
              />
            </label>
          ) : (
            <p>
              {confirm.kind === "load"
                ? `Load ${titleForItem(confirm.item)}? Current progress will be replaced.`
                : `Delete ${confirm.save.title}?`}
            </p>
          )}
          <div className="modal__actions">
            <button type="button" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button type="button" onClick={confirmAction} disabled={busy}>
              {modalActionLabel(confirm.kind)}
            </button>
          </div>
        </Modal>
      )}
      {recovery && (
        <Modal title={t("save.corruptTitle")} onClose={() => setRecovery(null)}>
          <p>{t("save.corruptBody")}</p>
          <p className="save-panel__error">{recovery.message}</p>
          <div className="modal__actions">
            <button type="button" onClick={() => setRecovery(null)}>
              {t("tutorial.close")}
            </button>
            {recovery.item.kind === "manual" && (
              <button type="button" onClick={tryAutosaveRecovery} disabled={busy}>
                {t("save.tryAutosave")}
              </button>
            )}
          </div>
        </Modal>
      )}
      {packCompatibility && (
        <Modal
          title={packCompatibilityTitle(packCompatibility.error)}
          onClose={() => setPackCompatibility(null)}
        >
          <p>{packCompatibility.error.message}</p>
          <div className="modal__actions">
            <button type="button" onClick={() => setPackCompatibility(null)}>
              {t("tutorial.close")}
            </button>
            {canOverridePackCompatibility(packCompatibility.error) && (
              <button type="button" onClick={continuePackMismatchLoad} disabled={busy}>
                {t("save.packMismatchContinue")}
              </button>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}

function modalTitle(kind: NonNullable<ConfirmState>["kind"]): string {
  if (kind === "load") return "Load Save";
  if (kind === "rename") return "Rename Save";
  return "Delete Save";
}

function modalActionLabel(kind: NonNullable<ConfirmState>["kind"]): string {
  if (kind === "load") return "Load";
  if (kind === "rename") return "Rename";
  return "Delete";
}

function defaultSaveTitle(timestamp: number): string {
  return "Save " + new Date(timestamp).toISOString().slice(0, 16).replace("T", " ");
}

function formatSavedAt(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function keyForItem(item: SaveListItem): string {
  return item.kind === "manual"
    ? `manual:${item.save.saveId}`
    : `autosave:${item.autosave.saveId}:${item.autosave.sequence}`;
}

function titleForItem(item: SaveListItem): string {
  return item.kind === "manual" ? item.save.title : item.autosave.title;
}

function subtitleForItem(item: SaveListItem): string {
  const savedAt = formatSavedAt(updatedAtForItem(item));
  const size = saveSizeSummaryForItem(item);
  const prefix = item.kind === "manual" ? savedAt : `Autosave · ${savedAt}`;
  return size ? `${prefix} · ${size}` : prefix;
}

function saveSizeSummaryForItem(item: SaveListItem): string {
  const byteLength = item.kind === "manual" ? item.save.byteLength : item.autosave.byteLength;
  const codecName = item.kind === "manual" ? item.save.codecName : item.autosave.codecName;
  const legacyByteLength =
    item.kind === "manual" ? item.save.legacyByteLength : item.autosave.legacyByteLength;
  const fullByteLength = item.kind === "autosave" ? item.autosave.fullByteLength : undefined;
  const kind = item.kind === "autosave" ? (item.autosave.kind ?? "full") : "full";
  const parts = [formatBytes(fullByteLength ?? byteLength)];
  if (kind === "diff") parts.push(`diff ${formatBytes(byteLength)}`);
  if (codecName) parts.push(codecName);
  if (legacyByteLength && legacyByteLength > 0) {
    parts.push(`legacy ${formatBytes(legacyByteLength)}`);
  }
  return parts.join(" · ");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sessionExportUrl(fragment: string): string {
  if (typeof window === "undefined") return fragment;
  return `${window.location.origin}${window.location.pathname}${fragment}`;
}

function packSummaryForItem(item: SaveListItem): string {
  const packs = packsForItem(item);
  if (packs.length === 0) return t("save.packs.none");
  return t("save.packs.list", { packs: formatSavePackList(packs) });
}

function packsForItem(item: SaveListItem): readonly SavePackReference[] {
  return normalizeSavePackReferences(
    item.kind === "manual" ? item.save.packs : item.autosave.packs,
  );
}

function updatedAtForItem(item: SaveListItem): number {
  return item.kind === "manual" ? item.save.updatedAt : item.autosave.createdAt;
}

function packCompatibilityTitle(error: SavePackCompatibilityError): string {
  return error.missingPacks.length > 0 ? t("save.packMissingTitle") : t("save.packMismatchTitle");
}

function canOverridePackCompatibility(error: SavePackCompatibilityError): boolean {
  return error.missingPacks.length === 0 && error.majorVersionMismatches.length > 0;
}

function thumbnailForSnapshot(snapshot: SnapshotState): string {
  const hue = Number(BigInt.asUintN(32, snapshot.seed) % 360n);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 128"><rect width="256" height="128" fill="hsl(${hue} 28% 18%)"/><rect y="84" width="256" height="44" fill="hsl(${(hue + 80) % 360} 24% 28%)"/><text x="14" y="30" fill="#d6dde4" font-family="monospace" font-size="16">tick ${snapshot.tick}</text><text x="14" y="56" fill="#8a93a0" font-family="monospace" font-size="12">seed ${snapshot.seed.toString()}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isCorruptedSaveError(error: unknown): boolean {
  return (
    isPersistenceError(error) &&
    (error.code === "checksum-mismatch" ||
      error.code === "decode" ||
      error.code === "unsupported-codec" ||
      error.code === "unknown-version")
  );
}
