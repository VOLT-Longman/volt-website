// VOLT AI — reading small prebuilt data files from a Pages Function.
//
// Rules (Workers Free, 10 ms CPU): tools read only small index files, normally under /data/ai/,
// and one question should need at most two JSON parses. Parsed files are kept per isolate, so a
// warm isolate parses nothing. Never read data/contracts/missions.json or other multi-MB files here.

const TTL_MS = 10 * 60 * 1000;
const caches = new WeakMap(); // env.ASSETS -> Map(path -> { at, value })
const BLOCKED = [/^\/data\/contracts\/missions\.json$/i, /^\/data\/external\//i];

function cacheFor(env) {
  const key = env.ASSETS;
  if (!caches.has(key)) caches.set(key, new Map());
  return caches.get(key);
}

// Returns the parsed JSON, or throws. `meter` (optional) counts real parses for this request.
export async function loadJsonAsset(env, path, { ttlMs = TTL_MS, meter = null } = {}) {
  if (!env?.ASSETS || typeof env.ASSETS.fetch !== 'function') throw new Error('Missing ASSETS binding');
  if (typeof path !== 'string' || !path.startsWith('/data/') || !path.endsWith('.json') || BLOCKED.some((rule) => rule.test(path))) {
    throw new Error(`Asset not allowed for the assistant: ${path}`);
  }
  const cache = cacheFor(env);
  const known = cache.get(path);
  if (known && Date.now() - known.at < ttlMs) return known.value;
  const response = await env.ASSETS.fetch(`https://assets.local${path}`);
  if (!response.ok) throw new Error(`asset ${path} HTTP ${response.status}`);
  const value = JSON.parse(await response.text());
  if (meter) meter.parses += 1;
  cache.set(path, { at: Date.now(), value });
  return value;
}

// Same, but a missing or broken file gives null instead of an error.
export async function tryJsonAsset(env, path, options) {
  try { return await loadJsonAsset(env, path, options); } catch (_error) { return null; }
}

export function resetAssetCacheForTests(env) {
  if (env?.ASSETS) caches.delete(env.ASSETS);
}
