import { useState } from "react";

import {
  createSessionPlayer,
  type SessionPlayerOptions,
} from "../engine/session/player";
import type { SessionRecorder } from "../engine/session/recorder";
import { exportSessionRecord, importSessionFile } from "../engine/session/serialize";
import type { SimSnapshot, SnapshotState } from "../engine/snapshot";
import { t } from "../i18n";
import type { SimRuntime } from "../runtime/sim";

export interface PostcardStats {
  readonly year: number;
  readonly citizens: number;
  readonly buildings: number;
}

export interface PostcardPlayFromHere {
  readonly kind: "session";
  readonly filename: string;
  readonly mimeType: string;
  readonly contents: string;
}

export interface PostcardPayload {
  readonly screenshotDataUrl: string;
  readonly stats: PostcardStats;
  readonly sessionLink: string;
  readonly snapshot: string;
  readonly playFromHere: PostcardPlayFromHere;
}

export interface SharePostcardProps {
  readonly runtime: SimRuntime | null;
  readonly sessionRecorder: SessionRecorder | null;
  readonly endpoint?: string;
  readonly fetcher?: typeof fetch;
  readonly captureScreenshot?: () => Promise<string> | string;
}

export function SharePostcard({
  runtime,
  sessionRecorder,
  endpoint = "/postcards",
  fetcher = fetch,
  captureScreenshot,
}: SharePostcardProps) {
  const [status, setStatus] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  const share = async () => {
    if (!runtime || !sessionRecorder) return;
    setStatus(t("postcard.uploading"));
    const snapshot = await runtime.requestSnapshot();
    const session = exportSessionRecord(sessionRecorder.snapshot(snapshot.state.tick));
    const screenshotDataUrl = await capturePostcardScreenshot(snapshot.state, captureScreenshot);
    const body: PostcardPayload = {
      screenshotDataUrl,
      stats: {
        year: runtime.sim.getCalendar().year,
        citizens: runtime.sim.getCitizens().length,
        buildings: runtime.sim.getBuildings().length,
      },
      sessionLink: sessionLinkForFragment(session.fragment),
      snapshot: session.file.contents,
      playFromHere: {
        kind: "session",
        filename: session.file.filename,
        mimeType: session.file.mimeType,
        contents: session.file.contents,
      },
    };
    const response = await fetcher(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      setStatus(t("postcard.failed"));
      return;
    }
    const parsed = (await response.json()) as { readonly url?: string };
    setUrl(parsed.url ?? null);
    setStatus(t("postcard.ready"));
  };

  return (
    <section className="share-postcard" aria-label={t("postcard.panel")}>
      <button type="button" onClick={share} disabled={!runtime || !sessionRecorder}>
        {t("postcard.share")}
      </button>
      {status && <p aria-live="polite">{status}</p>}
      {url && <a href={url}>{t("postcard.open")}</a>}
    </section>
  );
}

export async function capturePostcardScreenshot(
  snapshot: SnapshotState,
  captureScreenshot?: () => Promise<string> | string,
): Promise<string> {
  const captured = captureScreenshot ? await captureScreenshot() : captureRenderSurfaceScreenshot();
  if (isUsableDataUrl(captured)) return captured;
  return snapshotPostcardDataUrl(snapshot);
}

export function PostcardView({
  screenshotDataUrl,
  stats,
  sessionLink,
  playFromHere,
  onPlayFromHere,
  playDisabled = false,
}: {
  readonly screenshotDataUrl: string;
  readonly stats: PostcardStats;
  readonly sessionLink: string;
  readonly playFromHere?: PostcardPlayFromHere;
  readonly onPlayFromHere?: (playFromHere: PostcardPlayFromHere) => void;
  readonly playDisabled?: boolean;
}) {
  return (
    <article className="postcard-view">
      <img src={screenshotDataUrl} alt={t("postcard.screenshotAlt")} />
      <dl>
        <div>
          <dt>{t("postcard.year")}</dt>
          <dd>{stats.year}</dd>
        </div>
        <div>
          <dt>{t("postcard.citizens")}</dt>
          <dd>{stats.citizens}</dd>
        </div>
        <div>
          <dt>{t("postcard.buildings")}</dt>
          <dd>{stats.buildings}</dd>
        </div>
      </dl>
      {playFromHere && onPlayFromHere ? (
        <button
          type="button"
          onClick={() => onPlayFromHere(playFromHere)}
          disabled={playDisabled}
        >
          {t("postcard.play")}
        </button>
      ) : (
        <a href={sessionLink}>{t("postcard.play")}</a>
      )}
    </article>
  );
}

export function parsePostcardPayload(value: unknown): PostcardPayload {
  if (!value || typeof value !== "object") throw new Error("postcard payload must be an object");
  const input = value as Partial<PostcardPayload>;
  if (
    typeof input.screenshotDataUrl !== "string" ||
    !input.screenshotDataUrl.startsWith("data:image/")
  ) {
    throw new Error("postcard screenshot must be an image data URL");
  }
  if (typeof input.sessionLink !== "string" || input.sessionLink.length === 0) {
    throw new Error("postcard session link is missing");
  }
  if (typeof input.snapshot !== "string" || input.snapshot.length === 0) {
    throw new Error("postcard snapshot payload is missing");
  }
  return {
    screenshotDataUrl: input.screenshotDataUrl,
    sessionLink: input.sessionLink,
    snapshot: input.snapshot,
    playFromHere: parsePostcardPlayFromHere(input.playFromHere),
    stats: parsePostcardStats(input.stats),
  };
}

export function createPostcardPlaySnapshot(
  playFromHere: PostcardPlayFromHere,
  simOptions?: SessionPlayerOptions["simOptions"],
): SimSnapshot {
  const record = importSessionFile(playFromHere.contents);
  return createSessionPlayer({
    record,
    ...(simOptions ? { simOptions } : {}),
  }).playToEnd();
}

function captureRenderSurfaceScreenshot(): string | null {
  if (typeof document === "undefined") return null;
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="render-root"]');
  if (!canvas || typeof canvas.toDataURL !== "function") return null;
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

function snapshotPostcardDataUrl(snapshot: SnapshotState): string {
  const cols = 48;
  const rows = 27;
  const cellW = 640 / cols;
  const cellH = 360 / rows;
  const terrain: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const tileX = Math.min(snapshot.width - 1, Math.floor((col / cols) * snapshot.width));
      const tileY = Math.min(snapshot.height - 1, Math.floor((row / rows) * snapshot.height));
      const terrainId = snapshot.terrain[tileY * snapshot.width + tileX] ?? 0;
      terrain.push(
        `<rect x="${(col * cellW).toFixed(2)}" y="${(row * cellH).toFixed(2)}" width="${cellW.toFixed(2)}" height="${cellH.toFixed(2)}" fill="${terrainColor(terrainId)}"/>`,
      );
    }
  }
  const buildings = snapshot.runtime.buildings
    .slice(0, 80)
    .map(buildingPoint)
    .filter((building): building is { readonly x: number; readonly y: number } => building !== null)
    .map((building) => {
      const x = (building.x / snapshot.width) * 640;
      const y = (building.y / snapshot.height) * 360;
      return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="8" height="8" fill="#c9a96e" stroke="#121821" stroke-width="1"/>`;
    });
  const citizens = snapshot.citizens.slice(0, 120).map((citizen) => {
    const x = ((citizen.tileX + 0.5) / snapshot.width) * 640;
    const y = ((citizen.tileY + 0.5) / snapshot.height) * 360;
    return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="2.5" fill="#d6dde4"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">${terrain.join("")}${buildings.join("")}${citizens.join("")}<rect x="16" y="16" width="206" height="54" rx="6" fill="rgba(18,24,33,0.82)"/><text x="28" y="40" fill="#d6dde4" font-family="monospace" font-size="18">unsettled</text><text x="28" y="60" fill="#8a93a0" font-family="monospace" font-size="12">tick ${snapshot.tick}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function terrainColor(terrainId: number): string {
  switch (terrainId) {
    case 1:
      return "#253f6a";
    case 2:
      return "#2f5733";
    case 3:
      return "#51602d";
    default:
      return "#31402f";
  }
}

function buildingPoint(value: unknown): { readonly x: number; readonly y: number } | null {
  if (!value || typeof value !== "object") return null;
  const input = value as { readonly x?: unknown; readonly y?: unknown };
  if (typeof input.x !== "number" || typeof input.y !== "number") return null;
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
  return { x: input.x, y: input.y };
}

function parsePostcardStats(value: unknown): PostcardStats {
  if (!value || typeof value !== "object") throw new Error("postcard stats are missing");
  const input = value as Partial<PostcardStats>;
  return {
    year: numberField(input.year),
    citizens: numberField(input.citizens),
    buildings: numberField(input.buildings),
  };
}

function parsePostcardPlayFromHere(value: unknown): PostcardPlayFromHere {
  if (!value || typeof value !== "object") throw new Error("postcard play payload is missing");
  const input = value as Partial<PostcardPlayFromHere>;
  if (input.kind !== "session") throw new Error("postcard play payload must be a session");
  if (typeof input.filename !== "string" || !input.filename.endsWith(".session")) {
    throw new Error("postcard play filename must be a .session file");
  }
  if (typeof input.mimeType !== "string" || input.mimeType.length === 0) {
    throw new Error("postcard play MIME type is missing");
  }
  if (typeof input.contents !== "string" || input.contents.length === 0) {
    throw new Error("postcard play contents are missing");
  }
  return {
    kind: "session",
    filename: input.filename,
    mimeType: input.mimeType,
    contents: input.contents,
  };
}

function numberField(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("number expected");
  return Math.trunc(value);
}

function isUsableDataUrl(value: string | null): value is string {
  return typeof value === "string" && value.startsWith("data:image/") && value.length > 32;
}

function sessionLinkForFragment(fragment: string): string {
  if (typeof window === "undefined") return fragment;
  return `${window.location.origin}${window.location.pathname}${fragment}`;
}
