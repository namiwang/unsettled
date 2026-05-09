export interface PostcardPayload {
  readonly screenshotDataUrl: string;
  readonly stats: {
    readonly year: number;
    readonly citizens: number;
    readonly buildings: number;
  };
  readonly sessionLink: string;
  readonly snapshot: string;
  readonly playFromHere: {
    readonly kind: "session";
    readonly filename: string;
    readonly mimeType: string;
    readonly contents: string;
  };
}

export interface StoredPostcard extends PostcardPayload {
  readonly id: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

interface R2ObjectBody {
  readonly text: () => Promise<string>;
}

interface R2BucketLike {
  put(
    key: string,
    value: string,
    options?: { readonly customMetadata?: Record<string, string> },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
}

export interface PostcardEnv {
  readonly POSTCARDS?: R2BucketLike;
}

export interface PostcardWorkerOptions {
  readonly now?: () => number;
  readonly idGenerator?: () => string;
  readonly store?: Map<string, StoredPostcard>;
  readonly rateLimit?: Map<string, readonly number[]>;
}

export const POSTCARD_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const POSTCARD_MAX_BYTES = 1024 * 1024;
export const POSTCARD_RATE_LIMIT_PER_HOUR = 20;

const TEXT_ENCODER = new TextEncoder();

export function createPostcardWorker(options: PostcardWorkerOptions = {}) {
  const store = options.store ?? new Map<string, StoredPostcard>();
  const rateLimit = options.rateLimit ?? new Map<string, readonly number[]>();
  const now = options.now ?? (() => Date.now());
  const idGenerator =
    options.idGenerator ??
    (() =>
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `postcard-${Math.trunc(now())}`);

  return {
    fetch: (request: Request, env: PostcardEnv = {}) =>
      handlePostcardRequest(request, env, { store, rateLimit, now, idGenerator }),
  };
}

export async function handlePostcardRequest(
  request: Request,
  env: PostcardEnv = {},
  options: Required<PostcardWorkerOptions>,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/postcards") {
    return uploadPostcard(request, env, options);
  }
  if (request.method === "GET" && url.pathname.startsWith("/postcards/")) {
    const id = decodeURIComponent(url.pathname.slice("/postcards/".length));
    return retrievePostcard(id, env, options);
  }
  return json({ error: "not found" }, 404);
}

async function uploadPostcard(
  request: Request,
  env: PostcardEnv,
  options: Required<PostcardWorkerOptions>,
): Promise<Response> {
  const ip =
    request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "local";
  if (!allowRateLimited(options.rateLimit, ip, options.now())) {
    return json({ error: "rate limited" }, 429);
  }
  const raw = await request.text();
  if (TEXT_ENCODER.encode(raw).byteLength > POSTCARD_MAX_BYTES) {
    return json({ error: "postcard too large" }, 413);
  }
  const payload = parsePayload(JSON.parse(raw));
  const createdAt = options.now();
  const postcard: StoredPostcard = {
    ...payload,
    id: options.idGenerator(),
    createdAt,
    expiresAt: createdAt + POSTCARD_TTL_MS,
  };
  await putPostcard(env, options.store, postcard);
  return json({ id: postcard.id, url: `/postcards/${encodeURIComponent(postcard.id)}` }, 201);
}

async function retrievePostcard(
  id: string,
  env: PostcardEnv,
  options: Required<PostcardWorkerOptions>,
): Promise<Response> {
  const postcard = await getPostcard(env, options.store, id);
  if (!postcard) return json({ error: "not found" }, 404);
  if (postcard.expiresAt <= options.now()) return json({ error: "expired" }, 410);
  return json(postcard, 200);
}

async function putPostcard(
  env: PostcardEnv,
  store: Map<string, StoredPostcard>,
  postcard: StoredPostcard,
): Promise<void> {
  const body = JSON.stringify(postcard);
  if (env.POSTCARDS) {
    await env.POSTCARDS.put(`postcards/${postcard.id}.json`, body, {
      customMetadata: { expiresAt: String(postcard.expiresAt) },
    });
    return;
  }
  store.set(postcard.id, postcard);
}

async function getPostcard(
  env: PostcardEnv,
  store: Map<string, StoredPostcard>,
  id: string,
): Promise<StoredPostcard | null> {
  if (env.POSTCARDS) {
    const object = await env.POSTCARDS.get(`postcards/${id}.json`);
    if (!object) return null;
    return parseStoredPostcard(JSON.parse(await object.text()));
  }
  return store.get(id) ?? null;
}

function allowRateLimited(
  rateLimit: Map<string, readonly number[]>,
  ip: string,
  now: number,
): boolean {
  const cutoff = now - 60 * 60 * 1000;
  const recent = (rateLimit.get(ip) ?? []).filter((timestamp) => timestamp >= cutoff);
  if (recent.length >= POSTCARD_RATE_LIMIT_PER_HOUR) {
    rateLimit.set(ip, recent);
    return false;
  }
  rateLimit.set(ip, [...recent, now]);
  return true;
}

function parsePayload(value: unknown): PostcardPayload {
  if (!value || typeof value !== "object") throw new Error("payload must be an object");
  const input = value as Partial<PostcardPayload>;
  if (typeof input.screenshotDataUrl !== "string" || !input.screenshotDataUrl.startsWith("data:")) {
    throw new Error("screenshotDataUrl must be an explicit data URL");
  }
  if (typeof input.sessionLink !== "string") throw new Error("sessionLink must be a string");
  if (typeof input.snapshot !== "string") throw new Error("snapshot must be a string");
  const stats = input.stats;
  if (!stats || typeof stats !== "object") throw new Error("stats are required");
  return {
    screenshotDataUrl: input.screenshotDataUrl,
    sessionLink: input.sessionLink,
    snapshot: input.snapshot,
    playFromHere: parsePlayFromHere(input.playFromHere),
    stats: {
      year: numberField(stats.year),
      citizens: numberField(stats.citizens),
      buildings: numberField(stats.buildings),
    },
  };
}

function parsePlayFromHere(value: unknown): PostcardPayload["playFromHere"] {
  if (!value || typeof value !== "object") throw new Error("playFromHere is required");
  const input = value as Partial<PostcardPayload["playFromHere"]>;
  if (input.kind !== "session") throw new Error("playFromHere must be a session");
  if (typeof input.filename !== "string" || !input.filename.endsWith(".session")) {
    throw new Error("playFromHere filename must be a .session file");
  }
  if (typeof input.mimeType !== "string" || input.mimeType.length === 0) {
    throw new Error("playFromHere mimeType must be a string");
  }
  if (typeof input.contents !== "string" || input.contents.length === 0) {
    throw new Error("playFromHere contents must be a string");
  }
  return {
    kind: "session",
    filename: input.filename,
    mimeType: input.mimeType,
    contents: input.contents,
  };
}

function parseStoredPostcard(value: unknown): StoredPostcard | null {
  if (!value || typeof value !== "object") return null;
  const input = value as StoredPostcard;
  return {
    ...parsePayload(input),
    id: String(input.id),
    createdAt: numberField(input.createdAt),
    expiresAt: numberField(input.expiresAt),
  };
}

function numberField(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("number expected");
  return Math.trunc(value);
}

function json(value: unknown, status: number): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export default createPostcardWorker();
