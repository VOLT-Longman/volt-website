import { error } from './http.js';
import { securityDb } from './security-store.js';

const verifiedIdentities = new WeakMap();
export function getVerifiedAdminIdentity(request) { return verifiedIdentities.get(request) || null; }

// __Host- 접두사: 브라우저가 Secure·Path=/·Domain 없음일 때만 받아들이므로, 같은 도메인의
// 다른 호스트나 평문 HTTP 가 이 쿠키를 심어 넣을 수 없다.
const SESSION_COOKIE = '__Host-volt_admin_session';
// 이름을 바꾸기 전에 발급된 쿠키. 만료(최대 8시간)까지 그대로 인정해 아무도 로그아웃되지 않게 한다.
const LEGACY_SESSION_COOKIE = 'volt_admin_session';
const SESSION_MAX_AGE = 60 * 60 * 8;
// 비밀번호 로그인에 성공한 브라우저 표시. 세션이 아니며 아무 권한도 주지 않는다(login.js 참고).
const DEVICE_COOKIE = '__Host-volt_admin_device';
const DEVICE_MAX_AGE = 60 * 60 * 24 * 180;
const MISCONFIGURED_SECRET_MESSAGE = 'Server misconfigured: ADMIN_SESSION_SECRET';

function getSecret(env) {
  const secret = env.ADMIN_SESSION_SECRET;
  if (!secret) throw new Error(MISCONFIGURED_SECRET_MESSAGE);
  return secret;
}

function getPassword(env) {
  return env.ADMIN_PASSWORD || '';
}

export function parseCookies(request) {
  const cookie = request.headers.get('Cookie') || '';
  return Object.fromEntries(cookie.split(';').map((part) => {
    const [key, ...rest] = part.trim().split('=');
    return [key, rest.join('=')];
  }).filter(([key]) => key));
}

export async function hmac(message, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    diff |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }

  return diff === 0;
}

export async function createSessionCookie(env, discordSession = null) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
  const role = discordSession ? `discord:${discordSession.sid}` : 'admin';
  if (discordSession && !/^[0-9a-f-]{36}$/u.test(discordSession.sid || '')) throw new Error('Invalid Discord session');
  // 로그인마다 임의 번호를 넣어 쿠키 값을 서로 다르게 만든다. 없으면 같은 초에 발급된
  // 세션끼리 값이 같아져, 한쪽 로그아웃(폐기)이 다른 로그인까지 끊는다.
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const payload = `${role}.${expires}.${nonce}`;
  const signature = await hmac(payload, getSecret(env));
  return `${SESSION_COOKIE}=${payload}.${signature}; Path=/; Max-Age=${SESSION_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}

// 새 이름과 이전 이름을 함께 지운다. 하나만 지우면 남은 쿠키로 다시 로그인된 것처럼 보인다.
export function clearSessionCookies() {
  return [SESSION_COOKIE, LEGACY_SESSION_COOKIE].map((name) => `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
}

// 접두사 쿠키가 있으면 그것만 본다(이전 이름으로 끼워 넣은 값은 무시). 없을 때만 이전 이름을 읽는다.
export function readPrefixedCookie(request, name, legacyName) {
  const cookies = parseCookies(request);
  return Object.hasOwn(cookies, name) ? cookies[name] : cookies[legacyName];
}

// 비밀번호 로그인 성공 시 발급하는 '이 브라우저는 전에 로그인한 적 있음' 표시.
// 값은 device.만료.임의번호.서명 — 세션 쿠키 형식(admin / discord:…)과 겹치지 않아 세션으로 쓸 수 없다.
export async function createDeviceCookie(env) {
  const expires = Math.floor(Date.now() / 1000) + DEVICE_MAX_AGE;
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const payload = `device.${expires}.${id}`;
  return `${DEVICE_COOKIE}=${payload}.${await hmac(payload, deviceKey(env))}; Path=/; Max-Age=${DEVICE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}

// 서명 열쇠에 현재 비밀번호를 섞는다. 비밀번호를 바꾸면 예전에 발급된 표시는 모두 무효가 된다.
function deviceKey(env) {
  return `${getSecret(env)}\ndevice\n${getPassword(env)}`;
}

// 서명과 만료가 맞으면 표시의 임의번호를, 아니면 null 을 돌려준다.
export async function readDeviceId(request, env) {
  const parts = String(parseCookies(request)[DEVICE_COOKIE] || '').split('.');
  if (parts.length !== 4 || parts[0] !== 'device' || !/^[0-9a-f]{32}$/u.test(parts[2])) return null;
  const expiry = Number(parts[1]);
  if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) return null;
  if (!constantTimeEqual(parts[3], await hmac(parts.slice(0, 3).join('.'), deviceKey(env)))) return null;
  return parts[2];
}

export function getAdminDiscordRoles(env) {
  try {
    const roles = JSON.parse(env.ADMIN_DISCORD_ROLES || '[]');
    if (!Array.isArray(roles) || roles.length > 16 || roles.some((role) => typeof role !== 'string' || !role.trim())) return [];
    return [...new Set(roles)];
  } catch { return []; }
}

export async function readAdminDiscordUser(request, env) {
  const allowed = getAdminDiscordRoles(env);
  if (!allowed.length) return null;
  const { readUserSession } = await import('./discord-auth.js');
  const session = await readUserSession(request, env, { membershipTtlMs: 60000 });
  if (!session || !session.roles.some((role) => allowed.includes(role))) return null;
  return session;
}

// 쿠키 형식·만료·서명을 검증해 { role, expiry, signature }를 돌려준다. 실패 시 null.
async function readSignedSession(request, env) {
  return verifySessionValue(readPrefixedCookie(request, SESSION_COOKIE, LEGACY_SESSION_COOKIE), env);
}

async function verifySessionValue(value, env) {
  if (!value) return null;
  const parts = value.split('.');
  // 현재 형식: role.expires.nonce.signature. 이전 배포가 발급한 3칸 쿠키(nonce 없음)는
  // 만료(최대 8시간)까지 그대로 인정한다.
  if (parts.length !== 3 && parts.length !== 4) return null;
  const signature = parts[parts.length - 1];
  const [role, expires] = parts;
  const expiry = Number(expires);
  if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) return null;
  if (role !== 'admin' && !/^discord:[0-9a-f-]{36}$/u.test(role)) return null;
  if (parts.length === 4 && !/^[0-9a-f]{32}$/u.test(parts[2])) return null;
  const expectedSignature = await hmac(parts.slice(0, -1).join('.'), getSecret(env));
  if (!constantTimeEqual(signature, expectedSignature)) return null;
  return { role, expiry, signature };
}

// 로그아웃 시 호출: 유효한 세션 쿠키를 서버에서 폐기한다. 쿠키는 서명만으로 검증되므로
// 브라우저에서 지워도 복사해 둔 값은 만료(8시간)까지 통한다 — 폐기 목록으로 막는다.
export async function revokeSessionCookie(request, env) {
  // 새 이름과 이전 이름의 쿠키가 함께 남아 있으면 둘 다 폐기한다.
  const cookies = parseCookies(request);
  let revoked = false;
  for (const name of [SESSION_COOKIE, LEGACY_SESSION_COOKIE]) {
    const session = await verifySessionValue(cookies[name], env);
    if (!session) continue;
    await (await securityDb(env)).prepare('INSERT OR IGNORE INTO security_revoked_sessions (signature, expires_at) VALUES (?, ?)')
      .bind(session.signature, session.expiry * 1000).run();
    revoked = true;
  }
  return revoked;
}

export async function getAdminIdentity(request, env) {
  const signed = await readSignedSession(request, env);
  if (!signed) return null;
  const { role } = signed;
  // 폐기 여부를 확인할 수 없으면 예외가 전파되어 호출부가 503으로 닫힌다(fail closed).
  const revoked = await (await securityDb(env)).prepare('SELECT 1 AS revoked FROM security_revoked_sessions WHERE signature = ?').bind(signed.signature).first();
  if (revoked) return null;
  if (role === 'admin') return { method: 'password', displayName: '공통 관리자', roles: [] };
  const session = await readAdminDiscordUser(request, env);
  if (!session || role !== `discord:${session.sid}`) return null;
  return { method: 'discord', id: session.sub, displayName: session.display_name || session.username, roles: session.roles.filter((name) => getAdminDiscordRoles(env).includes(name)) };
}

export async function isAuthenticated(request, env) {
  return Boolean(await getAdminIdentity(request, env));
}

export async function requireAdmin(request, env) {
  verifiedIdentities.delete(request);
  try {
    const identity = await getAdminIdentity(request, env);
    if (identity) { verifiedIdentities.set(request, identity); return null; }
  } catch { return error('관리자 인증 상태를 확인할 수 없습니다. 잠시 후 다시 시도하세요.', 503); }
  return error('Unauthorized', 401);
}

export async function validateLoginToken(token, env) {
  const password = getPassword(env);
  if (!password || !token) return false;
  const secret = getSecret(env);
  const [candidateHash, passwordHash] = await Promise.all([
    hmac(String(token), secret),
    hmac(String(password), secret)
  ]);
  return constantTimeEqual(candidateHash, passwordHash);
}
