// The build injects the exact public document and its static dependencies.
// A changed release waits for open tabs to close. A failed install leaves
// the last complete release intact, including its original chunk names.
const prefix = "300-traces-reader-v1-";
const name = prefix + version;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name);
    try {
      await cache.addAll(Object.entries(reader.assets).map(([path, integrity]) =>
        new Request(path, {
          cache: "force-cache", credentials: "omit", redirect: "error",
          mode: "same-origin", integrity,
        })
      ));
    } catch (err) {
      await caches.delete(name);
      throw err;
    }
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== name)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Only an ordinary revisit to the public, unparameterized home page may
// time out. An explicit reload still asks for a fresh network response.
const revisitWaitMs = 1800;

async function completeEdition() {
  const cache = await caches.open(name);
  const keys = new Set((await cache.keys()).map(request => request.url));
  return Object.keys(reader.assets).every(path => keys.has(new URL(path, self.location.origin).href));
}

async function openReader(request, plainHome) {
  const useDeadline = plainHome && request.cache === "default" &&
    !request.headers.has("Authorization");
  const controller = useDeadline ? new AbortController() : null;
  const online = controller ? fetch(request, { signal: controller.signal }) : fetch(request);
  let timer;
  try {
    const response = useDeadline ? await Promise.race([
      online,
      new Promise(resolve => {
        timer = setTimeout(() => {
          // If even one module went missing, keep waiting for the real page.
          // The network can still win while the inventory check is pending.
          completeEdition().then(complete => resolve(complete ? null : online), () => resolve(online));
        }, revisitWaitMs);
      }),
    ]) : await online;
    // Forward actual redirects, 4xx and successes. A late response is never
    // inserted into the offline edition or used to replace the active page.
    if (response && response.status < 500) return response;
    // Release the socket before a later navigation requests the same URL.
    if (!response) controller.abort();
  } catch { /* Offline: use the public build embedded at installation. */ }
  finally { clearTimeout(timer); }
  return new Response(reader.html, { headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  } });
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("Range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate" && url.pathname === "/") {
    event.respondWith(openReader(req, !url.search));
  } else if (!url.search && (Object.prototype.hasOwnProperty.call(reader.assets, url.pathname) ||
      (req.destination === "image" && Object.prototype.hasOwnProperty.call(reader.photos, url.pathname)))) {
    // Only bundled, content-addressed files. No APIs, remote sites, audio, video,
    // credential lookups or personal records ever enter this cache.
    event.respondWith(caches.match(url.pathname, { cacheName: name })
      .then(hit => hit || fetch(req), () => fetch(req)));
  }
});

// Only process a known, successfully displayed image. The strict cache mode
// cannot fall through to the network, even on the first installation.
async function rememberImage(path) {
  const { integrity, size } = reader.photos[path];
  const cache = await caches.open(name);
  if (await cache.match(path)) return;
  const hit = await fetch(path, {
    cache: "only-if-cached", mode: "same-origin", credentials: "omit",
    redirect: "error", integrity,
  });
  if (hit.status !== 200 || !/^image\/(webp|jpeg|png)/i.test(hit.headers.get("Content-Type") || "")) return;
  // Keep the cover while rotating the oldest gallery entries first.
  const urls = (await cache.keys()).map(req => new URL(req.url).pathname)
    .filter(key => Object.prototype.hasOwnProperty.call(reader.photos, key))
    .sort((a, b) => Number(a.startsWith("/media/")) - Number(b.startsWith("/media/")));
  let bytes = urls.reduce((n, key) => n + reader.photos[key].size, size);
  while (urls.length >= 12 || bytes > 3 * 1024 * 1024) {
    const oldest = urls.shift();
    await cache.delete(oldest);
    bytes -= reader.photos[oldest].size;
  }
  await cache.put(path, hit);
}

let pending = Promise.resolve();
self.addEventListener("message", event => {
  const path = event.data?.image;
  if (typeof path !== "string" || !Object.prototype.hasOwnProperty.call(reader.photos, path)) return;
  pending = pending.then(() => rememberImage(path)).catch(() => {});
  event.waitUntil(pending);
});
