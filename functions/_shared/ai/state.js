// VOLT AI — conversation memory without storing text.
//
// After each answer the server hands the browser a small token. It holds ids only: the things the
// answer was about, the lookups that were run (tool name + checked arguments) and the language.
// The browser keeps it in memory and sends it back with the next question, so "그럼 그건 어디서 사?"
// works. Nothing is stored on the server.
//
// Signed form:   "s.<payload>.<signature>"   HMAC-SHA256 over "volt-ai-state:v1:<user>:<payload>"
// Unsigned form: "u.<payload>"               only issued and accepted when no secret is configured
// Secret: VOLT_AI_STATE_SECRET, else DISCORD_SESSION_SECRET (already required for sign-in).
// Either way the content is checked again against the names index and the tool registry before
// use (pipeline.js), so a forged token can only name things a member could have asked about anyway.

import { toBase64Url, fromBase64Url } from './text.js';

export const STATE_TTL_SECONDS = 30 * 60;
const MAX_TOKEN_CHARS = 2400;
const MAX_ENTITIES = 8;
const MAX_CALLS = 3;
const encoder = new TextEncoder();

// The first of the two secrets that is long enough to sign with. A too-short VOLT_AI_STATE_SECRET
// does not switch signing off while the sign-in secret is there.
function stateSecret(env) {
  for (const value of [env?.VOLT_AI_STATE_SECRET, env?.DISCORD_SESSION_SECRET]) {
    const secret = String(value || '').trim();
    if (secret.length >= 8) return secret;
  }
  return '';
}

export function stateIsSigned(env) {
  return Boolean(stateSecret(env));
}

async function sign(secret, userId, payload) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`volt-ai-state:v1:${userId}:${payload}`));
  return toBase64Url(new Uint8Array(signature));
}

function sameText(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

// Argument values the token may carry: numbers, booleans and id-like strings (no spaces beyond one
// short name, no sentences). The pipeline already drops text arguments (registry.memoryArgs); this is
// the second check, on the token itself.
function idLike(value, depth = 0) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.length <= 120;
  if (depth > 2 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.length <= 12 && value.every((item) => idLike(item, depth + 1));
  const keys = Object.keys(value);
  return keys.length === 2 && typeof value.kind === 'string' && typeof value.id === 'string' && value.kind.length <= 24 && value.id.length <= 120;
}

function plainArgs(args) {
  const out = {};
  if (!args || typeof args !== 'object' || Array.isArray(args)) return out;
  for (const [key, value] of Object.entries(args)) if (/^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(key) && idLike(value)) out[key] = value;
  return out;
}

// Keeps only what the token format allows: short id strings, plain argument values.
function compact(state) {
  const entities = (Array.isArray(state?.entities) ? state.entities : [])
    .filter((item) => item && typeof item.kind === 'string' && typeof item.id === 'string' && item.kind.length <= 24 && item.id.length <= 120)
    .slice(0, MAX_ENTITIES).map((item) => [item.kind, item.id]);
  const calls = (Array.isArray(state?.calls) ? state.calls : [])
    .filter((call) => call && typeof call.tool === 'string' && call.tool.length <= 41)
    .slice(0, MAX_CALLS).map((call) => [call.tool, plainArgs(call.args)]);
  return { entities, calls };
}

export async function createState(env, userId, state, now = Date.now()) {
  const { entities, calls } = compact(state);
  const body = { v: 1, x: Math.floor(now / 1000) + STATE_TTL_SECONDS, l: state?.lang === 'en' ? 'en' : 'ko', e: entities, c: calls };
  let payload = toBase64Url(encoder.encode(JSON.stringify(body)));
  if (payload.length > MAX_TOKEN_CHARS - 60) {
    // Too big to carry: keep the entities, drop the call arguments.
    payload = toBase64Url(encoder.encode(JSON.stringify({ ...body, c: [] })));
    if (payload.length > MAX_TOKEN_CHARS - 60) return null;
  }
  const secret = stateSecret(env);
  return secret ? `s.${payload}.${await sign(secret, String(userId ?? ''), payload)}` : `u.${payload}`;
}

// Returns { lang, entities: [{kind,id}], calls: [{tool,args}] } or null (missing, forged, expired, malformed).
export async function readState(env, userId, token, now = Date.now()) {
  if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_CHARS) return null;
  const parts = token.split('.');
  const secret = stateSecret(env);
  let payload;
  if (secret) {
    if (parts.length !== 3 || parts[0] !== 's') return null;
    const expected = await sign(secret, String(userId ?? ''), parts[1]);
    if (!sameText(expected, parts[2])) return null;
    payload = parts[1];
  } else {
    if (parts.length !== 2 || parts[0] !== 'u') return null;
    payload = parts[1];
  }
  const bytes = fromBase64Url(payload);
  if (!bytes) return null;
  let body;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch (_error) { return null; }
  if (!body || body.v !== 1 || !Number.isFinite(body.x) || body.x * 1000 < now || body.x * 1000 > now + (STATE_TTL_SECONDS + 60) * 1000) return null;
  if (!Array.isArray(body.e) || !Array.isArray(body.c)) return null;
  const entities = [];
  for (const item of body.e.slice(0, MAX_ENTITIES)) {
    if (!Array.isArray(item) || typeof item[0] !== 'string' || typeof item[1] !== 'string' || item[0].length > 24 || item[1].length > 120) return null;
    entities.push({ kind: item[0], id: item[1] });
  }
  const calls = [];
  for (const item of body.c.slice(0, MAX_CALLS)) {
    if (!Array.isArray(item) || typeof item[0] !== 'string' || !item[1] || typeof item[1] !== 'object' || Array.isArray(item[1])) return null;
    calls.push({ tool: item[0], args: plainArgs(item[1]) });
  }
  return { lang: body.l === 'en' ? 'en' : 'ko', entities, calls };
}
