// Orbichron API edge cache + keep-alive.
//
// The browser talks to this Worker, not to Render directly. Read-only
// /api/v1 answers are cached at the Cloudflare edge, so repeat requests from
// the same region answer in a few milliseconds instead of crossing the ocean
// to Render (~0.3 s per call). The cache is refreshed in the background after
// one hour; stale data is still served while the refresh runs.
//
// A cron trigger pings the Render health URL every 5 minutes, so the free
// Render instance stays awake and does not re-download the warehouse from
// Backblaze B2 when a visitor arrives.
//
// Vars (generated from site.config.json by scripts/sync-config.mjs):
//   API_ORIGIN, CORS_ORIGINS, CORS_ORIGIN_REGEX

const CACHE_NAME = 'orbichron-api-edge-v1';
const FRESH_MS = 60 * 60 * 1000; // refresh cached answers after 1 hour
const CACHE_TTL_SECONDS = 24 * 60 * 60; // keep a copy up to 24 hours
const CACHED_AT = 'x-orbichron-cached-at';

function allowedOrigins(env) {
  return String(env.CORS_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return {};
  const allowed = allowedOrigins(env);
  let ok = allowed.includes(origin);
  if (!ok && env.CORS_ORIGIN_REGEX) {
    try {
      ok = new RegExp(env.CORS_ORIGIN_REGEX).test(origin);
    } catch {
      ok = false;
    }
  }
  if (!ok) return {};
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin' };
}

function cleanHeaders(response, extra = {}) {
  const headers = new Headers(response.headers);
  // CORS is added by this Worker per request, so the cached copy must not
  // carry one origin's header.
  headers.delete('access-control-allow-origin');
  headers.delete('access-control-allow-methods');
  headers.delete('access-control-allow-headers');
  headers.delete('vary');
  headers.delete('set-cookie');
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  return headers;
}

function isCacheable(request, url) {
  if (request.method !== 'GET') return false;
  if (!url.pathname.startsWith('/api/v1/')) return false;
  // Downloads are files, and health must always hit Render.
  if (url.pathname.startsWith('/api/v1/download')) return false;
  if (url.pathname.startsWith('/api/v1/health')) return false;
  return true;
}

function isProxyPath(url) {
  return (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/docs' ||
    url.pathname === '/redoc' ||
    url.pathname === '/openapi.json'
  );
}

async function fetchOrigin(url, env, request) {
  const target = String(env.API_ORIGIN).replace(/\/+$/, '') + url.pathname + url.search;
  const headers = new Headers();
  const accept = request.headers.get('Accept');
  if (accept) headers.set('Accept', accept);
  return fetch(target, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
    redirect: 'manual',
  });
}

function serve(response, request, env, cacheState) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(request, env))) headers.set(key, value);
  if (cacheState) headers.set('X-Edge-Cache', cacheState);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function refreshCache(cache, cacheKey, url, env) {
  try {
    const originResponse = await fetchOrigin(url, env, new Request(url.toString()));
    if (originResponse.status !== 200) return;
    const body = await originResponse.arrayBuffer();
    const headers = cleanHeaders(originResponse, {
      'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
      [CACHED_AT]: String(Date.now()),
    });
    await cache.put(cacheKey, new Response(body, { status: 200, headers }));
  } catch {
    // Keep the old cached copy when Render cannot be reached.
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!isProxyPath(url)) return new Response('Not found', { status: 404 });

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...corsHeaders(request, env), 'Access-Control-Max-Age': '86400' },
      });
    }

    if (!isCacheable(request, url)) {
      // Bypass path (downloads, health, docs): forward only an allow-list of
      // safe headers. Forwarding arbitrary client headers (e.g. Cookie,
      // Authorization) to the origin would be an odd and risky behaviour
      // for a public read-only API that never uses credentials.
      const target = String(env.API_ORIGIN).replace(/\/+$/, '') + url.pathname + url.search;
      const headers = new Headers();
      for (const name of ['accept', 'accept-language', 'range', 'if-none-match', 'if-modified-since']) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
      }
      const response = await fetch(target, {
        method: request.method,
        headers,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        redirect: 'manual',
      });
      return serve(response, request, env, 'BYPASS');
    }

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    const cached = await cache.match(cacheKey);
    if (cached) {
      const cachedAt = Number(cached.headers.get(CACHED_AT) || 0);
      const stale = !cachedAt || Date.now() - cachedAt > FRESH_MS;
      if (stale) ctx.waitUntil(refreshCache(cache, cacheKey, url, env));
      return serve(cached, request, env, stale ? 'STALE' : 'HIT');
    }

    try {
      const originResponse = await fetchOrigin(url, env, request);
      if (originResponse.status !== 200) return serve(originResponse, request, env, 'MISS');
      const body = await originResponse.arrayBuffer();
      const headers = cleanHeaders(originResponse, {
        'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
        [CACHED_AT]: String(Date.now()),
      });
      const copy = new Response(body, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, copy.clone()));
      return serve(copy, request, env, 'MISS');
    } catch {
      return new Response(JSON.stringify({ detail: 'API is not reachable right now' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(request, env) },
      });
    }
  },

  async scheduled(_controller, env, ctx) {
    const health = String(env.API_ORIGIN).replace(/\/+$/, '') + '/api/health';
    ctx.waitUntil(
      fetch(health, { headers: { 'user-agent': 'Orbichron keep-alive' } }).catch(() => undefined),
    );
  },
};
