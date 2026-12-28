import { portalRead } from './portal-read.js';
import { securityDb } from './security-store.js';
import { constantTimeEqual, hmac, parseCookies, readPrefixedCookie } from './auth.js';
import { communityAccess } from './community-access.js';
import { fleetAccess } from './fleet-access.js';
import { recordMembership } from './member-lapses.js';
import { MOVED_HOSTS, SITE_HOST } from './site-address.js';

// __Host- 접두사: 같은 도메인의 다른 호스트나 평문 HTTP 가 이 쿠키를 심어 넣을 수 없다(auth.js 참고).
const USER_SESSION_COOKIE = '__Host-volt_user_session';
// 이름을 바꾸기 전에 발급된 쿠키. 만료(최대 7일)까지 그대로 인정해 아무도 로그아웃되지 않게 한다.
const LEGACY_USER_SESSION_COOKIE = 'volt_user_session';
const OAUTH_STATE_COOKIE = 'volt_oauth_state';
const OAUTH_RETURN_COOKIE = 'volt_oauth_return';
const USER_SESSION_MAX_AGE = 60 * 60 * 24 * 7;
const OAUTH_STATE_MAX_AGE = 60 * 10;

function base64UrlEncodeBytes(bytes) {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}

function base64UrlDecodeBytes(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function encodePayload(payload) {
  return base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(payload)));
}

function decodePayload(value) {
  const text = new TextDecoder().decode(base64UrlDecodeBytes(value));
  return JSON.parse(text);
}

function createCookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function getSecretOrThrow(env, key) {
  const secret = String(env[key] || '').trim();
  if (!secret) throw new Error(`Server misconfigured: ${key}`);
  return secret;
}

// Where Discord sends the visitor back to. The setting may still name an address the site has left;
// a sign-in that returned there would never finish. Discord accepts only return addresses listed in its app settings.
export function discordRedirectUri(env) {
  const url = new URL(getSecretOrThrow(env, 'DISCORD_REDIRECT_URI'));
  if (MOVED_HOSTS.has(url.hostname)) url.hostname = SITE_HOST;
  return url.href;
}

export function createOAuthStateCookie(state) {
  return createCookie(OAUTH_STATE_COOKIE, encodeURIComponent(state), OAUTH_STATE_MAX_AGE);
}

export function clearOAuthStateCookie() {
  return createCookie(OAUTH_STATE_COOKIE, '', 0);
}

export function createOAuthReturnCookie(returnTo) {
  const gear = toolReturnPath(returnTo);
  if (gear) return createCookie(OAUTH_RETURN_COOKIE, encodeURIComponent(gear), OAUTH_STATE_MAX_AGE);
  const key = Object.keys(OAUTH_RETURNS).find((id) => OAUTH_RETURNS[id].input === returnTo) || '';
  return createCookie(OAUTH_RETURN_COOKIE, key, key ? OAUTH_STATE_MAX_AGE : 0);
}

const OAUTH_RETURNS = Object.freeze({
  portal: { input: '/auth/portal/continue', output: '/auth/portal/continue' },
  starmap: { input: '/#starmap', output: '/#starmap' },
  routes: { input: '/#routes', output: '/#routes' },
  market: { input: '/#market', output: '/#market' },
  missions: { input: '/#missions', output: '/#missions' },
  fabricator: { input: '/#fabricator', output: '/#fabricator' },
  mining: { input: '/#mining', output: '/#mining' },
  hauling: { input: '/#hauling', output: '/#hauling' },
  tours: { input: '/#tours', output: '/#tours' },
  admin: { input: '/admin/', output: '/admin/?discord=1' },
  ships: { input: '/#ships', output: '/#ships' },
  loadout: { input: '/#loadout', output: '/#loadout' },
  planner: { input: '/#trade-planner', output: '/#trade-planner' }
});

function toolReturnPath(value) {
  const gear = gearReturnPath(value);
  if (gear) return gear;
  if (typeof value !== 'string' || value.length > 1200) return null;
  const match = /^\/#([a-z-]+)\?([^#]+)$/.exec(value);
  if (!match || !Object.values(OAUTH_RETURNS).some(route => route.input === '/#' + match[1])) return null;
  const params = new URLSearchParams(match[2]);
  for (const [key, item] of params) {
    if (!/^[a-zA-Z][\w-]{0,31}$/.test(key) || !/^[\p{L}\p{N} _,.~+-]{0,500}$/u.test(item)) return null;
  }
  return '/#' + match[1] + '?' + params;
}

export function readOAuthReturnPath(request) {
  const key = parseCookies(request)[OAUTH_RETURN_COOKIE];
  try { const gear = toolReturnPath(decodeURIComponent(key || '')); if (gear) return gear; } catch (_error) { /* Invalid cookie: return home. */ }
  return Object.hasOwn(OAUTH_RETURNS, key) ? OAUTH_RETURNS[key].output : '/';
}

// A bounded local fragment, not an arbitrary return URL. Only known slot keys
// and class identifiers can survive login; no URLs or nested escapes are accepted.
export function gearReturnPath(value) {
  if (value === '/#gear' || value === '/#gear?view=mod') return value;
  if (typeof value !== 'string' || value.length > 500 || !/^\/#gear\?mod=/.test(value)) return null;
  const query = new URLSearchParams(value.slice('/#gear?'.length));
  const seen = new Set();
  for (const [key, entry] of query) {
    if (!['mod', 'optics', 'barrel', 'underbarrel'].includes(key) || seen.has(key)
        || !/^[\w~-]{1,80}$/.test(entry)) return null;
    seen.add(key);
  }
  return query.get('mod') && query.get('mod') !== '-' ? `/#gear?${query}` : null;
}

export function readOAuthState(request) {
  const state = parseCookies(request)[OAUTH_STATE_COOKIE];
  try {
    return state ? decodeURIComponent(state) : '';
  } catch (_error) {
    return '';
  }
}

const MEMBERSHIP_TTL_MS = 5 * 60 * 1000;

async function tokenKey(env) {
  const bytes = new TextEncoder().encode(getSecretOrThrow(env, 'DISCORD_SESSION_SECRET'));
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', bytes), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function sealToken(env, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await tokenKey(env), new TextEncoder().encode(token));
  return `${base64UrlEncodeBytes(iv)}.${base64UrlEncodeBytes(new Uint8Array(encrypted))}`;
}
async function openToken(env, sealed) {
  const [iv, value] = sealed.split('.');
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64UrlDecodeBytes(iv) }, await tokenKey(env), base64UrlDecodeBytes(value));
  return new TextDecoder().decode(bytes);
}

export async function createUserSession(env, user, oauth) {
  if (!oauth?.accessToken || !Array.isArray(oauth.roleIds)) throw new Error('Missing Discord authorization');
  const age = Math.min(USER_SESSION_MAX_AGE, Math.max(1, Number(oauth.expiresIn) || USER_SESSION_MAX_AGE));
  const sid = crypto.randomUUID();
  const now = Date.now();
  const db = await securityDb(env);
  await db.prepare('INSERT INTO security_sessions (id, user_sub, token, role_ids, checked_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(sid, user.sub, await sealToken(env, oauth.accessToken), JSON.stringify(oauth.roleIds), now, now + age * 1000).run();
  // 역할 잃은 회원 가리기: 로그인 때 확인된 역할로 기록을 맞춘다(member-lapses.js).
  await recordMembership(db, env, user.sub, oauth.roleIds, { sid, checkedAt: now });
  const payload = encodePayload({ ...user, sid, exp: Math.floor(now / 1000) + age });
  const signature = await hmac(payload, getSecretOrThrow(env, 'DISCORD_SESSION_SECRET'));
  return createCookie(USER_SESSION_COOKIE, `${payload}.${signature}`, age);
}

// Same Discord request, timeout, status mapping and response validation as before.
async function membershipResponse(env,sealed) {
  const guildId = getSecretOrThrow(env, 'DISCORD_GUILD_ID');
  const response = await fetch(`https://discord.com/api/v10/users/@me/guilds/${encodeURIComponent(guildId)}/member`, {
    headers: { Authorization: `Bearer ${await openToken(env, sealed)}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000)
  });
  if (response.status === 401) return null;
  if (response.status !== 404 && !response.ok) {
    console.warn('Discord membership verification failed', { status: response.status });
    const failure = new Error('Discord membership verification unavailable');
    if (response.status === 429) {
      const delay = Number(response.headers.get('Retry-After'));
      failure.retryAfter = Number.isFinite(delay) && delay > 0 ? Math.ceil(delay) : 60;
    }
    throw failure;
  }
  const member = response.status === 404 ? {roles:[]} : await response.json();
  if (member && !Array.isArray(member.roles)) throw new Error('Invalid Discord membership response');
  return member || {roles:[]};
}
export function readPreparedPortal(env,identity) {
  return portalRead(env,identity,async (e,sealed)=>{
    const member=await membershipResponse(e,sealed);
    return member===null?null:member.roles;
  });
}

const membershipChecks = new Map();

// Returns the verified role IDs, or null when the session no longer exists.
// Resolves to plain data only, so another request awaiting it holds no I/O object.
async function refreshMembership(env, db, session, row) {
  const checkStartedAt = Date.now();
  const member = await membershipResponse(env,row.token);
  if (member===null) {
    await db.prepare('DELETE FROM security_sessions WHERE id = ?').bind(session.sid).run();
    return null;
  }
  // CAS prevents a slower membership response from overwriting a newer verification.
  await db.prepare('UPDATE security_sessions SET role_ids = ?, checked_at = ? WHERE id = ? AND checked_at = ?')
    .bind(JSON.stringify(member?.roles || []), Date.now(), session.sid, row.checked_at).run();
  const latest = await db.prepare('SELECT * FROM security_sessions WHERE id = ? AND user_sub = ?')
    .bind(session.sid, session.sub).first();
  if (!latest) return null;
  const roleIds = JSON.parse(latest.role_ids);
  // 역할 잃은 회원 가리기: Discord가 답해 준 결과(서버를 나갔으면 빈 목록)로 기록을 맞춘다.
  await recordMembership(db, env, session.sub, roleIds, { sid: session.sid, checkedAt: checkStartedAt });
  return roleIds;
}

// Portal links have already been authenticated and issued by this server. Recheck the
// original D1 session and Discord membership without exporting its token or cookie.
export async function readLinkedSessionRoles(env, sid, sub, { membershipTtlMs = 5000, sharedMembershipCheck = true } = {}) {
  if (typeof sid !== 'string' || typeof sub !== 'string' || !sid || !sub) return null;
  const db = await securityDb(env);
  const row = await db.prepare('SELECT * FROM security_sessions WHERE id = ? AND user_sub = ?').bind(sid, sub).first();
  if (!row || row.expires_at <= Date.now()) return null;
  if (Date.now() - row.checked_at < Math.min(MEMBERSHIP_TTL_MS, membershipTtlMs)) {
    const roles = JSON.parse(row.role_ids);
    return Array.isArray(roles) ? roles : null;
  }
  if (!sharedMembershipCheck) {
    const roles = await refreshMembership(env, db, {sid, sub}, row);
    return Array.isArray(roles) ? roles : null;
  }
  const key = `${sid}:${row.checked_at}`;
  let pending = membershipChecks.get(key);
  if (!pending) {
    pending = refreshMembership(env, db, {sid,sub}, row).finally(() => membershipChecks.delete(key));
    membershipChecks.set(key, pending);
  }
  const roles = await pending;
  return Array.isArray(roles) ? roles : null;
}

export function hasUserSessionCookie(request) {
  return Boolean(readPrefixedCookie(request, USER_SESSION_COOKIE, LEGACY_USER_SESSION_COOKIE));
}

export async function readUserSession(request, env, { membershipTtlMs = MEMBERSHIP_TTL_MS, includeRoleIds = false, sharedMembershipCheck = true, preparedPortal = false, pilotOwner = undefined } = {}) {
  const value = readPrefixedCookie(request, USER_SESSION_COOKIE, LEGACY_USER_SESSION_COOKIE);
  if (!value) return null;
  const [payload, signature] = value.split('.');
  if (!payload || !signature) return null;
  const expected = await hmac(payload, getSecretOrThrow(env, 'DISCORD_SESSION_SECRET'));
  if (!constantTimeEqual(signature, expected)) return null;
  let session;
  try { session = decodePayload(payload); } catch (_error) { return null; }
  if (!session.sid || Number(session.exp) < Math.floor(Date.now() / 1000)) return null;
  // Only after the original session cookie signature and expiry have been checked.
  if (pilotOwner !== undefined && session.sub !== pilotOwner) throw new Error('pilot_owner_denied');
  let roleIds;
  if (preparedPortal) {
    ({roles:roleIds}=await readPreparedPortal(env,{sid:session.sid,sub:session.sub}));
    if (!roleIds) return null;
  } else {
    const db = await securityDb(env);
    const row = await db.prepare('SELECT * FROM security_sessions WHERE id = ? AND user_sub = ?')
      .bind(session.sid, session.sub).first();
    if (!row || row.expires_at <= Date.now()) return null;
    roleIds = JSON.parse(row.role_ids);
    if (Date.now() - row.checked_at >= Math.min(MEMBERSHIP_TTL_MS, membershipTtlMs)) {
      // Many protected files (textures) arrive together. Requests in this isolate that
      // see the same stale row share one Discord call instead of each making their own.
      if (!sharedMembershipCheck) {
        roleIds = await refreshMembership(env, db, session, row);
      } else {
        const key = `${session.sid}:${row.checked_at}`;
        let pending = membershipChecks.get(key);
        if (!pending) {
          pending = refreshMembership(env, db, session, row).finally(() => membershipChecks.delete(key));
          membershipChecks.set(key, pending);
        }
        roleIds = await pending;
      }
      if (!roleIds) return null;
    }
  }
  // Apply current role mapping on every request, including configuration revocations.
  return { ...session, roles: mapRoles(roleIds, env), communityAccess: communityAccess(roleIds, env), fleetAccess: fleetAccess(roleIds, env), ...(includeRoleIds ? { verifiedRoleIds: roleIds } : {}) };
}

export async function revokeUserSession(request, env) {
  // 새 이름과 이전 이름의 쿠키가 함께 남아 있으면 둘 다 끝낸다.
  const cookies = parseCookies(request);
  for (const name of [USER_SESSION_COOKIE, LEGACY_USER_SESSION_COOKIE]) {
    const value = cookies[name];
    if (!value) continue;
    const [payload, signature] = value.split('.');
    if (!payload || !signature || !constantTimeEqual(signature, await hmac(payload, getSecretOrThrow(env, 'DISCORD_SESSION_SECRET')))) continue;
    let session;
    try { session = decodePayload(payload); } catch (_error) { continue; }
    if (session.sid) await (await securityDb(env)).prepare('DELETE FROM security_sessions WHERE id = ?').bind(session.sid).run();
  }
}

// 새 이름과 이전 이름을 함께 지운다. 하나만 지우면 남은 쿠키로 다시 로그인된 것처럼 보인다.
export function clearUserSessionCookies() {
  return [createCookie(USER_SESSION_COOKIE, '', 0), createCookie(LEGACY_USER_SESSION_COOKIE, '', 0)];
}

// A cross-site completion navigation may clear only invalid, expired, or already-revoked
// cookies. It never revokes a live session and must not clear a different active sign-in.
export async function clearInactiveUserSessionCookies(request, env, portalDb = null) {
  const cookies = parseCookies(request);
  const cleared = [];
  for (const name of [USER_SESSION_COOKIE, LEGACY_USER_SESSION_COOKIE]) {
    const value = cookies[name];
    if (!value) continue;
    const [payload, signature, ...rest] = value.split('.');
    let session = null;
    if (payload && signature && !rest.length && constantTimeEqual(signature, await hmac(payload, getSecretOrThrow(env, 'DISCORD_SESSION_SECRET')))) {
      try { session = decodePayload(payload); } catch (_error) { /* Invalid cookie. */ }
    }
    if (session?.sid && session?.sub && Number(session.exp) >= Math.floor(Date.now() / 1000)) {
      const row = await (portalDb || await securityDb(env)).prepare('SELECT id FROM security_sessions WHERE id = ? AND user_sub = ? AND expires_at > ?')
        .bind(session.sid, session.sub, Date.now()).first();
      if (row) continue;
    }
    cleared.push(createCookie(name, '', 0));
  }
  return cleared;
}
export function mapRoles(roleIds, env) {
  const roleMap = JSON.parse(getSecretOrThrow(env, 'DISCORD_ROLE_MAP'));
  return (Array.isArray(roleIds) ? roleIds : []).map((roleId) => roleMap[String(roleId)]).filter(Boolean);
}
