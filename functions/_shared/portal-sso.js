import { constantTimeEqual, hmac, parseCookies } from './auth.js';
import { readUserSession, readLinkedSessionRoles, clearInactiveUserSessionCookies } from './discord-auth.js';
import { securityDb } from './security-store.js';
import { SITE_ORIGIN } from './site-address.js';

const PORTAL = 'https://volt.it.kr';
const CALLBACK = PORTAL + '/auth/sso/callback';
const CONTINUE = '/auth/portal/continue';
const FLOW = '__Host-volt_portal_flow';
const TTL = 15 * 60 * 1000;
const CODE_TTL = 60 * 1000;
const opaque = text => typeof text === 'string' && /^[A-Za-z0-9_-]{43}$/.test(text);
const ids = value => String(value || '').split(/[\s,]+/u).filter(Boolean);
const validRoleIds = value => ids(value).length > 0 && ids(value).every(id => /^\d{17,20}$/u.test(id));
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const enc = new TextEncoder();
export const PORTAL_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS portal_sso_codes (code_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_sub TEXT NOT NULL, challenge TEXT NOT NULL, expires_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS portal_sso_links (token_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_sub TEXT NOT NULL, expires_at INTEGER NOT NULL)'
];
const initialized = new WeakSet();
function base64url(value) {
  return btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}
export async function digest(value) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value))));
}
export function portalEnabled(env) {
  return env.VOLT_PORTAL_SSO_ENABLED === 'true' && opaque(env.VOLT_PORTAL_SSO_SECRET)
    && validRoleIds(env.VOLT_PORTAL_OPS_ROLE_IDS) && validRoleIds(env.VOLT_PORTAL_HR_ROLE_IDS);
}
export function portalAccess(env, roleIds) {
  const roles = new Set(Array.isArray(roleIds) ? roleIds : []);
  return { ops: ids(env.VOLT_PORTAL_OPS_ROLE_IDS).some(id => roles.has(id)),
    hr: ids(env.VOLT_PORTAL_HR_ROLE_IDS).some(id => roles.has(id)) };
}
// Optional pseudonymous actor, only for the trusted server-to-server HR request.
// Uses a separate key to avoid linking this value to general login or other services.
export async function hrActorFor(env,access,userSub,requested,verifiedRoles=[]){
 const processorRole=env.VOLT_HR_PROCESS_ROLE_ID;
 if(typeof processorRole!=='string'||!/^\d{17,20}$/u.test(processorRole)||!ids(env.VOLT_PORTAL_HR_ROLE_IDS).includes(processorRole)||ids(env.VOLT_PORTAL_OPS_ROLE_IDS).includes(processorRole)||!Array.isArray(verifiedRoles)||!verifiedRoles.includes(processorRole))return null;
 if(requested!==true||access?.hr!==true||!opaque(env.VOLT_HR_ACTOR_KEY)||typeof userSub!=='string'||!userSub.length||userSub.length>256)return null;
 try{
  const k=await crypto.subtle.importKey('raw',enc.encode(env.VOLT_HR_ACTOR_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode('VOLT HR actor v1\0'+userSub))));
 }catch{return null;}
}
export function createPortalResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag':'noindex, nofollow',
    'Referrer-Policy':'no-referrer', 'X-Content-Type-Options': 'nosniff'
  } });
}
function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy':'no-referrer', 'X-Robots-Tag':'noindex, nofollow' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}
function flowCookie(value, age) { return FLOW + '=' + value + '; Path=/; Max-Age=' + age + '; HttpOnly; Secure; SameSite=Lax'; }
async function flowValue(env, state, challenge) {
  const body = state + '.' + challenge + '.' + (Date.now() + 600000);
  return body + '.' + await hmac(body, env.VOLT_PORTAL_SSO_SECRET);
}
async function readFlow(request, env) {
  const parts = String(parseCookies(request)[FLOW] || '').split('.');
  if (parts.length !== 4 || !opaque(parts[0]) || !opaque(parts[1]) || !/^\d{13}$/u.test(parts[2]) || Number(parts[2]) <= Date.now()) return null;
  if (!constantTimeEqual(parts[3], await hmac(parts.slice(0, 3).join('.'), env.VOLT_PORTAL_SSO_SECRET))) return null;
  return { state: parts[0], challenge: parts[1] };
}
function callback(state, fields) {
  const url = new URL(CALLBACK);
  url.searchParams.set('state', state);
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
  return redirect(url.href, [flowCookie('', 0)]);
}
async function database(env) {
  const db = await securityDb(env);
  if (!initialized.has(db)) {
    // Do not share a pending request-scoped D1 promise with a concurrent Worker request.
    // Existing tables require no DDL during a routine authentication exchange.
    const tables = await db.prepare("SELECT COUNT(*) AS present FROM sqlite_master WHERE type='table' AND name IN ('portal_sso_codes','portal_sso_links')").first();
    if (Number(tables?.present) !== PORTAL_SCHEMA.length) {
      for (const sql of PORTAL_SCHEMA) await db.prepare(sql).run();
    }
    initialized.add(db);
  }
  return db;
}
export async function issueCode(db, session, challenge, now = Date.now()) {
  const raw = random();
  const statements = [
    db.prepare('DELETE FROM portal_sso_codes WHERE expires_at <= ? OR (session_id = ? AND user_sub = ?)').bind(now, session.sid, session.sub),
    db.prepare('INSERT INTO portal_sso_codes(code_hash,session_id,user_sub,challenge,expires_at) VALUES(?,?,?,?,?)').bind(await digest(raw), session.sid, session.sub, challenge, now + CODE_TTL)
  ];
  if (typeof db.batch === 'function') await db.batch(statements);
  else for (const statement of statements) await statement.run();
  return raw;
}
export async function redeemCode(db, code, verifier, now = Date.now()) {
  if (!opaque(code) || !opaque(verifier)) return null;
  return db.prepare('DELETE FROM portal_sso_codes WHERE code_hash=? AND challenge=? AND expires_at>? RETURNING session_id,user_sub')
    .bind(await digest(code), await digest(verifier), now).first();
}
export async function issueLink(db, session, now = Date.now()) {
  const raw = random();
  const statements = [
    db.prepare('DELETE FROM portal_sso_links WHERE expires_at <= ?').bind(now),
    db.prepare('INSERT INTO portal_sso_links(token_hash,session_id,user_sub,expires_at) VALUES(?,?,?,?)').bind(await digest(raw), session.session_id, session.user_sub, now + TTL)
  ];
  if (typeof db.batch === 'function') await db.batch(statements);
  else for (const statement of statements) await statement.run();
  return raw;
}
export async function readLink(db, token, now = Date.now()) {
  if (!opaque(token)) return null;
  return db.prepare('SELECT session_id,user_sub,expires_at FROM portal_sso_links WHERE token_hash=? AND expires_at>?')
    .bind(await digest(token), now).first();
}
export async function deleteLink(db, token) {
  if (opaque(token)) await db.prepare('DELETE FROM portal_sso_links WHERE token_hash=?').bind(await digest(token)).run();
}
// The verified opaque link identifies one official-site session. Revoke that session only,
// not all sessions for the user. Atomic D1 batch also discards all of its portal grants/links.
export async function revokeLinkedSession(db, token) {
  const link = await readLink(db, token);
  if (!link) return false;
  const sid = link.session_id, sub = link.user_sub;
  await db.batch([
    db.prepare('DELETE FROM security_sessions WHERE id=? AND user_sub=?').bind(sid, sub),
    db.prepare('DELETE FROM portal_sso_codes WHERE session_id=? AND user_sub=?').bind(sid, sub),
    db.prepare('DELETE FROM portal_sso_links WHERE session_id=? AND user_sub=?').bind(sid, sub)
  ]);
  return true;
}
// No state-changing logout in GET: the POST above already revoked the exact linked session.
// The browser visit merely clears its invalid cookies and returns to the fixed portal.
export async function completePortalLogout(request, env) {
  if (!canonical(request) || !portalEnabled(env)) return createPortalResponse({error:'unavailable'},503);
  try {
    return redirect(PORTAL + '/', await clearInactiveUserSessionCookies(request, env));
  } catch { return createPortalResponse({error:'temporarily_unavailable'},503); }
}
function allowed(access) { return access.ops === true || access.hr === true; }
function canonical(request) { return new URL(request.url).origin === SITE_ORIGIN; }
export async function startPortal(request, env) {
  if (!canonical(request) || !portalEnabled(env)) return createPortalResponse({ error: 'unavailable' }, 503);
  const u = new URL(request.url), state = u.searchParams.get('state'), challenge = u.searchParams.get('challenge');
  if (!opaque(state) || !opaque(challenge)) return createPortalResponse({ error: 'invalid_request' }, 400);
  return redirect(CONTINUE, [flowCookie(await flowValue(env, state, challenge), 600)]);
}
export async function continuePortal(request, env) {
  if (!canonical(request) || !portalEnabled(env)) return createPortalResponse({ error: 'unavailable' }, 503);
  const flow = await readFlow(request, env);
  if (!flow) return createPortalResponse({ error: 'invalid_request' }, 400);
  let stage = 'session';
  try {
    // The same 5-second membership TTL remains in place. The raw role list
    // is returned only to this internal caller, never to the browser.
    const session = await readUserSession(request, env, { membershipTtlMs: 5000, includeRoleIds: true, sharedMembershipCheck: false });
    if (!session) return redirect('/auth/discord/login?returnTo=' + encodeURIComponent(CONTINUE));
    if (!Array.isArray(session.verifiedRoleIds) || !allowed(portalAccess(env, session.verifiedRoleIds))) return callback(flow.state, { error:'access_denied' });
    stage = 'database';
    const db = await database(env);
    stage = 'code';
    return callback(flow.state, { code: await issueCode(db, session, flow.challenge) });
  } catch {
    console.warn(JSON.stringify({event:'portal_sso_continue_failure',stage}));
    return callback(flow.state, { error:'temporarily_unavailable',stage });
  }
}
export async function handlePortalApi(request, env, operation) {
  if (!canonical(request) || !portalEnabled(env)) return createPortalResponse({ error: 'unavailable' }, 503);
  if (request.method !== 'POST') return createPortalResponse({ error:'method_not_allowed' }, 405);
  if (!constantTimeEqual(request.headers.get('Authorization') || '', 'Bearer ' + env.VOLT_PORTAL_SSO_SECRET)) return createPortalResponse({ error:'unauthorized' }, 401);
  if (Number(request.headers.get('content-length') || '0') > 2048) return createPortalResponse({error:'invalid_request'},400);
  let body;
  try { const text = await request.text(); if (text.length > 2048) throw new Error(); body = JSON.parse(text); if(!body || typeof body !== 'object') throw new Error(); }
  catch { return createPortalResponse({ error:'invalid_request' },400); }
  let stage = 'database';
  try {
    const db = await database(env);
    if (operation === 'exchange') {
      stage = 'grant';
      const grant = await redeemCode(db, body.code, body.verifier);
      if (!grant) return createPortalResponse({ error:'invalid_grant' },401);
      stage = 'roles';
      const roles = await readLinkedSessionRoles(env, grant.session_id, grant.user_sub, { membershipTtlMs: 5000, sharedMembershipCheck: false });
      const access = portalAccess(env, roles);
      if (!roles || !allowed(access)) return createPortalResponse({ error:'forbidden' },403);
      stage = 'link';
      return createPortalResponse({ token: await issueLink(db, grant), expiresIn: TTL/1000, access });
    }
    if (operation === 'revoke') {
      stage = 'revoke';
      if (body.scope === 'linked_session') {
        if (!await revokeLinkedSession(db, body.token)) return createPortalResponse({error:'unauthorized'},401);
        return createPortalResponse({ok:true,linkedSessionRevoked:true});
      }
      if (body.scope !== undefined) return createPortalResponse({error:'invalid_request'},400);
      await deleteLink(db, body.token);
      return createPortalResponse({ok:true});
    }
    if (operation !== 'session') return createPortalResponse({error:'not_found'},404);
    stage = 'link';
    const link = await readLink(db, body.token);
    if (!link) return createPortalResponse({error:'unauthorized'},401);
    stage = 'roles';
    const roles = await readLinkedSessionRoles(env, link.session_id, link.user_sub, { membershipTtlMs: 5000, sharedMembershipCheck: false });
    const access = portalAccess(env, roles);
    if (!roles || !allowed(access)) { await deleteLink(db, body.token); return createPortalResponse({error:'forbidden'},403); }
    const hrActor=await hrActorFor(env,access,link.user_sub,body.includeHrActor,roles);
    return createPortalResponse(hrActor?{access,hrActor,hrProcessor:true}:{access});
  } catch {
    // Fixed enum; no error messages, tokens, session identifiers or SQL details.
    console.warn(JSON.stringify({event:'portal_sso_backend_failure',operation,stage}));
    return createPortalResponse({error:'temporarily_unavailable',stage},503);
  }
}
