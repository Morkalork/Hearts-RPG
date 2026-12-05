// Service worker for Hearts RPG: makes the built game playable offline.
//
// - Page loads go to the network first, so a new deploy is picked up as soon
//   as the player is online, and fall back to the cached page when offline.
// - Hashed files under assets/ never change, so they are served from the cache.
// - Everything else (icons, manifest, Google Fonts) is served from the cache
//   and refreshed in the background.

const CACHE = 'hearts-rpg-v1';
const SHELL_URL = new URL('./', self.registration.scope).href;
const ASSETS_PREFIX = new URL('./assets/', self.registration.scope).href;
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

/** Same-origin files the page refers to through src="" and href="". */
function referencedUrls(html) {
  const urls = new Set();
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = new URL(match[1], SHELL_URL);
    if (url.origin === self.location.origin && url.href !== SHELL_URL) {
      urls.add(url.href);
    }
  }
  return urls;
}

/** Stores the page, fetches the files it needs, and drops assets from older builds. */
async function cacheShell(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  await cache.put(SHELL_URL, response);
  const wanted = referencedUrls(html);
  for (const url of wanted) {
    if ((await cache.match(url)) === undefined) {
      try {
        const fetched = await fetch(url, { cache: 'no-cache' });
        if (isCacheable(fetched)) {
          await cache.put(url, fetched);
        }
      } catch {
        // Offline or a failed file: it is cached later when the page asks for it.
      }
    }
  }
  for (const request of await cache.keys()) {
    if (request.url.startsWith(ASSETS_PREFIX) && !wanted.has(request.url)) {
      await cache.delete(request);
    }
  }
}

function isHtml(response) {
  return (response.headers.get('Content-Type') ?? '').includes('text/html');
}

/** The server answers unknown paths with the page itself, which must not be stored as a file. */
function isCacheable(response) {
  if (response.type === 'opaque') {
    return true;
  }
  return response.ok && !isHtml(response);
}

async function fetchAndStore(request) {
  const response = await fetch(request);
  if (isCacheable(response)) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

async function pageResponse(event) {
  try {
    const response = await fetch(event.request);
    if (response.ok && isHtml(response)) {
      event.waitUntil(cacheShell(response.clone()));
    }
    return response;
  } catch (error) {
    const cached = await caches.match(SHELL_URL);
    if (cached !== undefined) {
      return cached;
    }
    throw error;
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached !== undefined) {
    return cached;
  }
  return fetchAndStore(request);
}

async function staleWhileRevalidate(event) {
  const cached = await caches.match(event.request);
  const refreshed = fetchAndStore(event.request);
  if (cached !== undefined) {
    event.waitUntil(refreshed.catch(() => undefined));
    return cached;
  }
  return refreshed;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const response = await fetch(SHELL_URL, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Could not fetch the page: ${response.status}`);
    }
    await cacheShell(response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== CACHE) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !FONT_HOSTS.includes(url.hostname)) {
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(pageResponse(event));
    return;
  }
  if (sameOrigin && url.href.startsWith(ASSETS_PREFIX)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(event));
});
