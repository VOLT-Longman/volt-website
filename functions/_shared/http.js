export function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    status: init.status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': init.cacheControl || 'no-store',
      'X-Content-Type-Options': 'nosniff',
      // An API response is data, never a page to link from; _middleware.js fills the same
      // default for responses built without this helper.
      'Referrer-Policy': 'no-referrer',
      ...(init.headers || {})
    }
  });
}

export function error(message, status = 400) {
  return json({ error: message }, { status });
}

// Only an explicit JSON body is accepted. A cross-site form or text/plain "simple"
// request cannot set this type without a CORS preflight, which this site never grants.
export function isJsonRequest(request) {
  const type = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  return type === 'application/json';
}

export async function readJson(request) {
  if (!isJsonRequest(request)) return null;
  try { return await request.json(); } catch (_error) { return null; }
}

// Outbound requests must not hang a Function until the platform limit.
export function timeoutSignal(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

export function methodNotAllowed() {
  return error('Method not allowed', 405);
}

export function requireDb(env) {
  if (!env.DB) throw new Error('Missing D1 binding: DB');
  return env.DB;
}

export function sanitizeText(value, fallback = '') {
  return String(value ?? fallback).trim();
}

export function limitText(value, maxLength, fallback = '') {
  const text = sanitizeText(value, fallback);
  if (text.length > maxLength) throw new Error(`Input is too long (max ${maxLength} characters)`);
  return text;
}

export function toBooleanInt(value) {
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
}

export function nowIso() {
  return new Date().toISOString();
}

export function createId(prefix) {
  const fallback = String(Date.now()) + '-' + Math.random().toString(16).slice(2);
  return prefix + '-' + (crypto.randomUUID ? crypto.randomUUID() : fallback);
}
