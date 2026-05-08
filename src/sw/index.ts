const VERSION = "v0.23.10";
const APP_CACHE = `unsettled-app-${VERSION}`;
const ASSET_CACHE = `unsettled-assets-${VERSION}`;
const HASHED_ASSET_RE = /\/assets\/.+-[A-Za-z0-9_-]+\.(?:js|css|png|jpg|jpeg|webp|svg|woff2?)$/;
const serviceWorker = self as unknown as ServiceWorkerGlobalScope;

serviceWorker.addEventListener("install", (event: ExtendableEvent) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.add(new Request("/", { cache: "reload" })))
      .then(() => serviceWorker.skipWaiting()),
  );
});

serviceWorker.addEventListener("activate", (event: ExtendableEvent) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("unsettled-") && key !== APP_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => serviceWorker.clients.claim()),
  );
});

serviceWorker.addEventListener("fetch", (event: FetchEvent) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;

  if (isIndexRequest(request, url)) {
    event.respondWith(networkFirstIndex(request));
    return;
  }
  if (HASHED_ASSET_RE.test(url.pathname)) {
    event.respondWith(cacheFirstAsset(request));
  }
});

function isIndexRequest(request: Request, url: URL): boolean {
  return (
    request.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname.endsWith("/index.html")
  );
}

async function networkFirstIndex(request: Request): Promise<Response> {
  const cache = await caches.open(APP_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put("/", response.clone());
    return response;
  } catch {
    const cached = await cache.match("/") ?? await cache.match("/index.html");
    return cached ?? Response.error();
  }
}

async function cacheFirstAsset(request: Request): Promise<Response> {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}
