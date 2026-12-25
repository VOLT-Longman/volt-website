// 2026-12 사이트 점검 후속(서버 견고성): 미들웨어 예외 처리, API 기본 보안 헤더,
// POST 로그아웃, __Host- 세션 쿠키 전환, security.txt 의 계약을 고정한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { onRequest as middleware, failureLogEntry } from '../../functions/_middleware.js';
import { json } from '../../functions/_shared/http.js';
import { getAdminIdentity, isAuthenticated } from '../../functions/_shared/auth.js';
import { readUserSession } from '../../functions/_shared/discord-auth.js';
import { onRequestGet as logoutGet, onRequestPost as logoutPost } from '../../functions/auth/logout.js';
import { onRequestPost as adminLogout } from '../../functions/api/admin/logout.js';
import { onRequestPost as discordAdminLogin } from '../../functions/api/admin/discord-login.js';
import { onRequestGet as authMe } from '../../functions/auth/me.js';
import { TEST_ENV, adminCookie, jsonRequest, memberCookie } from './helpers.mjs';
import { createSqliteDb } from './sqlite-d1.mjs';

async function viaMiddleware(path, { method = 'GET', headers = {}, env = {}, next, host = 'www.volt-fleet.com' } = {}) {
  let calls = 0;
  const response = await middleware({
    request: new Request(`https://${host}${path}`, { method, headers }), env,
    next: async () => { calls++; return next ? next() : new Response('page'); }
  });
  return { response, calls };
}

function captureConsoleError(t) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => { lines.push(args); };
  t.after(() => { console.error = original; });
  return lines;
}

const SECRET_COOKIE = 'volt_user_session=SECRET-COOKIE-VALUE';
function failingRequestHeaders() {
  return { Cookie: SECRET_COOKIE, Authorization: 'Bearer SECRET-TOKEN', 'CF-Connecting-IP': '203.0.113.77' };
}

test('미들웨어: 처리 중 예외가 나면 /api·/auth 는 JSON 500, 기록에는 경로·메서드·오류만 남는다', async (t) => {
  const lines = captureConsoleError(t);
  const boom = () => { throw new TypeError('D1 exploded'); };
  for (const [path, method] of [['/api/notices?code=SECRET-QUERY', 'GET'], ['/auth/me?state=SECRET-QUERY', 'GET'], ['/api/ai/chat', 'POST'], ['/API/Notices', 'GET']]) {
    lines.length = 0;
    const { response } = await viaMiddleware(path, { method, headers: failingRequestHeaders(), next: boom });
    assert.equal(response.status, 500, path);
    assert.equal(response.headers.get('Content-Type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    // 응답에는 오류 내용이 새지 않는다.
    assert.deepEqual(await response.json(), { error: 'Internal server error' });
    assert.equal(lines.length, 1, 'one log line');
    assert.equal(lines[0].length, 1);
    const entry = JSON.parse(lines[0][0]);
    assert.deepEqual(Object.keys(entry), ['event', 'method', 'route', 'name', 'message', 'stack']);
    assert.equal(entry.event, 'unhandled_exception');
    assert.equal(entry.method, method);
    assert.equal(entry.route, path.split('?')[0]);
    assert.equal(entry.name, 'TypeError');
    assert.equal(entry.message, 'D1 exploded');
    assert.match(entry.stack, /^TypeError: D1 exploded\n/);
    assert.ok(entry.stack.split('\n').length <= 8 && entry.stack.length <= 1200);
    assert.doesNotMatch(lines[0][0], /SECRET|203\.0\.113\.77|Bearer|volt_user_session/);
  }
});

test('미들웨어: 페이지·정적 파일 처리 중 예외는 캐시되지 않는 짧은 500 안내로 끝나고 파일을 대신 내보내지 않는다', async (t) => {
  const lines = captureConsoleError(t);
  let served = 0;
  for (const path of ['/', '/guide/', '/data/volt-data.js', '/data/loadout/index.json', '/sw.js']) {
    const { response } = await viaMiddleware(path, { headers: failingRequestHeaders(), next: () => { served++; throw new Error('asset server down'); } });
    assert.equal(response.status, 500, path);
    assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=utf-8');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    const text = await response.text();
    assert.match(text, /일시적인 오류/);
    assert.match(text, /Please try again/);
    assert.doesNotMatch(text, /asset server down/);
  }
  assert.equal(served, 5);
  assert.equal(lines.length, 5);
  for (const [line] of lines) assert.doesNotMatch(line, /SECRET|203\.0\.113\.77/);
  // 접근 확인(게이트) 자체가 실패해도 보호된 파일은 나가지 않는다.
  lines.length = 0;
  let next = 0;
  const env = { DISCORD_SESSION_SECRET: 'x', DB: { prepare() { throw new Error('D1 unavailable'); } } };
  const cookie = await memberCookie({ sub: 'u1', roles: [] }, { ...TEST_ENV, DB: createSqliteDb() });
  const gated = await middleware({ request: new Request('https://www.volt-fleet.com/data/ai/names.json', { headers: { Cookie: cookie } }), env, next: async () => { next++; return new Response('secret index'); } });
  assert.notEqual(gated.status, 200);
  assert.equal(next, 0);
  assert.doesNotMatch(await gated.text(), /secret index/);
});

test('미들웨어: 문자열·객체처럼 Error 가 아닌 값이 던져져도 500 과 기록을 남긴다', async (t) => {
  const lines = captureConsoleError(t);
  const { response } = await viaMiddleware('/api/notices', { next: () => Promise.reject('plain string failure') });
  assert.equal(response.status, 500);
  const entry = JSON.parse(lines[0][0]);
  assert.equal(entry.name, 'string');
  assert.equal(entry.message, 'plain string failure');
  assert.equal(entry.stack, '');
  const long = failureLogEntry(new Request(`https://www.volt-fleet.com/${'a'.repeat(500)}?q=1`), new Error('m'.repeat(1000)));
  assert.equal(long.route.length, 200);
  assert.equal(long.message.length, 300);
  assert.ok(long.stack.length <= 1200);
});

test('미들웨어: 정상 응답은 그대로 — 헤더를 다 갖춘 API 응답은 같은 객체, 페이지 응답은 손대지 않는다', async () => {
  // 페이지/정적 파일: 같은 Response 객체가 그대로 돌아온다(헤더 추가 없음).
  const page = new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
  const servedPage = await viaMiddleware('/', { next: () => page });
  assert.equal(servedPage.response, page);
  assert.equal(servedPage.response.headers.get('Referrer-Policy'), null);
  const asset = new Response('{}', { headers: { 'Content-Type': 'application/json' } });
  assert.equal((await viaMiddleware('/data/volt-data.json', { next: () => asset })).response, asset);
  // 필요한 헤더가 이미 다 있으면 API 응답도 같은 객체다.
  const complete = new Response('{}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' } });
  assert.equal((await viaMiddleware('/api/notices', { next: () => complete })).response, complete);
});

test('API 기본 보안 헤더: 빠진 것만 채우고, 엔드포인트가 정한 캐시·헤더는 바꾸지 않는다', async () => {
  // json() 헬퍼 응답은 이미 기본값을 다 갖춰 미들웨어가 다시 감싸지 않는다(같은 객체).
  const helperResponse = json({ items: [] }, { cacheControl: 'public, max-age=60', headers: { ETag: '"v1"' } });
  const viaHelper = await viaMiddleware('/api/notices', { next: () => helperResponse });
  assert.equal(viaHelper.response, helperResponse);
  assert.equal(viaHelper.response.status, 200);
  assert.equal(viaHelper.response.headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(viaHelper.response.headers.get('ETag'), '"v1"');
  assert.equal(viaHelper.response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(viaHelper.response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(viaHelper.response.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.deepEqual(await viaHelper.response.json(), { items: [] });
  // 헤더 없이 만든 JSON 응답: 세 가지가 모두 채워진다. 상태와 본문은 그대로.
  const bare = await viaMiddleware('/api/x', { next: () => Response.json({ ok: 1 }, { status: 201, statusText: 'Created' }) });
  assert.equal(bare.response.status, 201);
  assert.equal(bare.response.headers.get('Cache-Control'), 'no-store');
  assert.equal(bare.response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(bare.response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.deepEqual(await bare.response.json(), { ok: 1 });
  // UEX 프록시처럼 캐시를 정한 응답(공개 캐시 + CDN 헤더)은 한 글자도 바뀌지 않는다.
  const cached = await viaMiddleware('/api/discord-stats', { next: () => new Response('{}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300, s-maxage=600', 'CDN-Cache-Control': 'max-age=600', Vary: 'Accept-Encoding', 'Referrer-Policy': 'origin' } }) });
  assert.equal(cached.response.headers.get('Cache-Control'), 'public, max-age=300, s-maxage=600');
  assert.equal(cached.response.headers.get('CDN-Cache-Control'), 'max-age=600');
  assert.equal(cached.response.headers.get('Vary'), 'Accept-Encoding');
  assert.equal(cached.response.headers.get('Referrer-Policy'), 'origin');
  // JSON 이 아닌 API 응답(이미지·스트림)에는 캐시 기본값을 넣지 않는다.
  const image = await viaMiddleware('/api/admin/image-source', { next: () => new Response('bytes', { headers: { 'Content-Type': 'image/png' } }) });
  assert.equal(image.response.headers.get('Cache-Control'), null);
  assert.equal(image.response.headers.get('X-Content-Type-Options'), 'nosniff');
  // 스트림 본문은 그대로 흘러간다.
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: a\n\n')); controller.enqueue(new TextEncoder().encode('data: b\n\n')); controller.close(); } });
  const sse = await viaMiddleware('/api/ai/chat', { method: 'POST', next: () => new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }) });
  assert.equal(sse.response.headers.get('Content-Type'), 'text/event-stream; charset=utf-8');
  assert.equal(sse.response.headers.get('Cache-Control'), 'no-store');
  assert.equal(await sse.response.text(), 'data: a\n\ndata: b\n\n');
  // 리다이렉트(Discord 로그인 왕복)는 Referrer-Policy 를 받지 않고, 쿠키 여러 개가 그대로 남는다.
  const redirectHeaders = new Headers({ Location: 'https://discord.com/oauth2/authorize?x=1', 'Cache-Control': 'no-store' });
  redirectHeaders.append('Set-Cookie', 'a=1; Path=/'); redirectHeaders.append('Set-Cookie', 'b=2; Path=/');
  const redirect = await viaMiddleware('/auth/discord/login', { next: () => new Response(null, { status: 302, headers: redirectHeaders }) });
  assert.equal(redirect.response.status, 302);
  assert.equal(redirect.response.headers.get('Location'), 'https://discord.com/oauth2/authorize?x=1');
  assert.equal(redirect.response.headers.get('Referrer-Policy'), null);
  assert.equal(redirect.response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(redirect.response.headers.getSetCookie(), ['a=1; Path=/', 'b=2; Path=/']);
  // 미들웨어가 직접 만드는 거절·404 응답도 같은 기본값을 갖는다.
  const rejected = await viaMiddleware('/api/admin/notices', { method: 'POST', headers: { Origin: 'https://evil.example' } });
  assert.equal(rejected.response.status, 403);
  assert.equal(rejected.response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(rejected.response.headers.get('Referrer-Policy'), 'no-referrer');
  const missing = await viaMiddleware('/api/nope', { next: () => new Response('<html>', { status: 404, headers: { 'Content-Type': 'text/html' } }) });
  assert.equal(missing.response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(missing.response.headers.get('Cache-Control'), 'no-store');
  // 본문 없는 204 도 문제없이 통과한다.
  const empty = await viaMiddleware('/api/x', { method: 'DELETE', next: () => new Response(null, { status: 204 }) });
  assert.equal(empty.response.status, 204);
  assert.equal(empty.response.headers.get('X-Content-Type-Options'), 'nosniff');
  // 커뮤니티 게이트가 붙이는 비공개 캐시 헤더는 그대로다.
  const uex = await viaMiddleware('/api/uex/commodities', { next: () => json({ data: [] }, { cacheControl: 'public, max-age=300' }) });
  assert.equal(uex.response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(uex.response.headers.get('CDN-Cache-Control'), 'no-store');
  assert.match(uex.response.headers.get('Vary'), /Cookie/);
});

const MEMBER = { sub: 'discord-77', username: 'pilot', display_name: '파일럿', roles: ['member'] };
function sessionEnv() { return { ...TEST_ENV, DB: createSqliteDb() }; }
const sessionCount = async (env) => (await env.DB.prepare('SELECT count(*) AS n FROM security_sessions').first()).n;

test('로그아웃: POST 는 세션을 끝내고 쿠키 두 이름을 모두 지운다. GET 도 예전 화면용으로 계속 동작한다', async () => {
  for (const [name, handler] of [['POST', logoutPost], ['GET', logoutGet]]) {
    const env = sessionEnv();
    const cookie = await memberCookie(MEMBER, env);
    assert.match(cookie, /^__Host-volt_user_session=/);
    assert.equal(await sessionCount(env), 1);
    const response = await handler({ request: new Request('https://www.volt-fleet.com/auth/logout', { method: name, headers: { Cookie: cookie } }), env });
    if (name === 'POST') {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ok: true });
    } else {
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('Location'), '/');
    }
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(response.headers.getSetCookie(), [
      '__Host-volt_user_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax',
      'volt_user_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
    ], name);
    assert.equal(await sessionCount(env), 0, name);
    // 복사해 둔 쿠키로는 다시 로그인 상태가 되지 않는다.
    assert.equal(await readUserSession(new Request('https://www.volt-fleet.com/auth/me', { headers: { Cookie: cookie } }), env), null);
  }
  // 쿠키가 없거나 변조돼도 오류 없이 끝난다.
  const env = sessionEnv();
  assert.equal((await logoutPost({ request: new Request('https://www.volt-fleet.com/auth/logout', { method: 'POST' }), env })).status, 200);
  assert.equal((await logoutPost({ request: new Request('https://www.volt-fleet.com/auth/logout', { method: 'POST', headers: { Cookie: '__Host-volt_user_session=a.b; volt_user_session=zzz' } }), env })).status, 200);
  // 세션 저장소가 응답하지 않으면 POST 는 503 으로 알린다(쿠키를 지우지 않는다).
  const broken = { ...TEST_ENV, DB: { prepare() { throw new Error('D1 unavailable'); } } };
  const cookie = await memberCookie(MEMBER, sessionEnv());
  const failed = await logoutPost({ request: new Request('https://www.volt-fleet.com/auth/logout', { method: 'POST', headers: { Cookie: cookie } }), env: broken });
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get('Set-Cookie'), null);
});

test('로그아웃 POST: 다른 사이트에서 보낸 요청은 핸들러에 닿기 전에 403, 같은 사이트 요청만 통과한다', async () => {
  for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'https://volt.ceo' }]) {
    const { response, calls } = await viaMiddleware('/auth/logout', { method: 'POST', headers });
    assert.equal(response.status, 403, JSON.stringify(headers));
    assert.equal(calls, 0);
    assert.equal(response.headers.get('Set-Cookie'), null);
  }
  for (const headers of [{ Origin: 'https://www.volt-fleet.com', 'Sec-Fetch-Site': 'same-origin' }, {}]) {
    assert.equal((await viaMiddleware('/auth/logout', { method: 'POST', headers })).calls, 1, JSON.stringify(headers));
  }
});

test('세션 쿠키 전환: 새 로그인은 __Host- 이름으로 발급하고, 이전 이름의 쿠키도 만료까지 그대로 인정한다', async () => {
  const env = { ...sessionEnv(), ADMIN_DISCORD_ROLES: '["운영진"]', DISCORD_ROLE_MAP: '{"staff":"운영진","member":"member"}' };
  const me = async (cookie) => (await authMe({ request: new Request('https://www.volt-fleet.com/auth/me', { headers: cookie ? { Cookie: cookie } : {} }), env })).json();

  // 회원 세션
  const current = await memberCookie({ ...MEMBER, roles: ['staff'] }, env);
  assert.match(current, /^__Host-volt_user_session=[\w-]+\.[0-9a-f]{64}$/);
  const value = current.slice(current.indexOf('=') + 1);
  const legacy = `volt_user_session=${value}`;
  assert.equal((await me(current)).logged_in, true);
  assert.equal((await me(legacy)).logged_in, true, '이전 이름 쿠키도 로그인 상태');
  assert.equal((await me('')).logged_in, false);
  // 접두사 쿠키가 있으면 이전 이름으로 끼워 넣은 값은 보지 않는다(양쪽 방향).
  assert.equal((await me(`${legacy}; __Host-volt_user_session=forged.value`)).logged_in, false);
  assert.equal((await me(`volt_user_session=forged.value; ${current}`)).logged_in, true);
  // 이전 이름 쿠키만 가진 운영진도 CMS Discord 로그인을 그대로 쓸 수 있다.
  const viaLegacy = await discordAdminLogin({ request: jsonRequest('https://www.volt-fleet.com/api/admin/discord-login', { cookie: legacy }), env });
  assert.equal(viaLegacy.status, 200);
  assert.match(viaLegacy.headers.get('Set-Cookie'), /^__Host-volt_admin_session=discord:[0-9a-f-]{36}\./);
  assert.equal((await discordAdminLogin({ request: jsonRequest('https://www.volt-fleet.com/api/admin/discord-login'), env })).status, 401);

  // 관리자 세션
  const admin = await adminCookie(env);
  assert.match(admin, /^__Host-volt_admin_session=admin\./);
  const adminValue = admin.slice(admin.indexOf('=') + 1);
  const legacyAdmin = `volt_admin_session=${adminValue}`;
  const adminRequest = (cookie) => new Request('https://www.volt-fleet.com/api/admin/session', { headers: { Cookie: cookie } });
  assert.equal(await isAuthenticated(adminRequest(admin), env), true);
  assert.equal((await getAdminIdentity(adminRequest(legacyAdmin), env)).method, 'password');
  assert.equal(await isAuthenticated(adminRequest(`${legacyAdmin}; __Host-volt_admin_session=admin.9999999999.forged`), env), false);
  assert.equal(await isAuthenticated(adminRequest(`volt_admin_session=admin.9999999999.forged; ${admin}`), env), true);

  // 관리자 로그아웃: 두 이름을 모두 지우고, 함께 남아 있던 두 세션을 모두 폐기한다.
  const second = await adminCookie(env);
  const legacySecond = `volt_admin_session=${second.slice(second.indexOf('=') + 1)}`;
  const out = await adminLogout({ request: jsonRequest('https://www.volt-fleet.com/api/admin/logout', { cookie: `${admin}; ${legacySecond}` }), env });
  assert.equal(out.status, 200);
  assert.deepEqual(out.headers.getSetCookie(), [
    '__Host-volt_admin_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax',
    'volt_admin_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
  ]);
  assert.equal(await isAuthenticated(adminRequest(admin), env), false);
  assert.equal(await isAuthenticated(adminRequest(legacySecond), env), false);
  assert.equal(await isAuthenticated(adminRequest(second), env), false);

  // 회원 로그아웃: 새 이름과 이전 이름에 서로 다른 세션이 남아 있어도 둘 다 끝낸다.
  const other = await memberCookie({ ...MEMBER, sub: 'discord-78' }, env);
  const legacyOther = `volt_user_session=${other.slice(other.indexOf('=') + 1)}`;
  assert.equal(await sessionCount(env), 2);
  await logoutPost({ request: new Request('https://www.volt-fleet.com/auth/logout', { method: 'POST', headers: { Cookie: `${current}; ${legacyOther}` } }), env });
  assert.equal(await sessionCount(env), 0);
  assert.equal((await me(legacyOther)).logged_in, false);
});

test('security.txt: 필수 항목이 있고, 연락처는 사이트가 이미 공개한 Discord 초대 주소다', async () => {
  const text = await readFile(new URL('../../.well-known/security.txt', import.meta.url), 'utf8');
  const fields = Object.fromEntries(text.split(/\r?\n/).filter((line) => line && !line.startsWith('#')).map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]));
  assert.deepEqual(Object.keys(fields), ['Contact', 'Expires', 'Preferred-Languages', 'Canonical']);
  const siteData = await readFile(new URL('../../data/volt-data.js', import.meta.url), 'utf8');
  assert.ok(siteData.includes(`discordUrl: "${fields.Contact}"`), '연락처는 data/volt-data.js 의 discordUrl 과 같아야 한다');
  assert.match(fields.Contact, /^https:\/\/discord\.gg\/[\w-]+$/);
  assert.match(fields.Expires, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(Number.isFinite(Date.parse(fields.Expires)));
  assert.equal(fields.Canonical, 'https://www.volt-fleet.com/.well-known/security.txt');
  // 미들웨어는 이 경로를 막지 않고 정적 파일 그대로 내보낸다(게이트·헤더 추가 없음).
  const file = new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const served = await viaMiddleware('/.well-known/security.txt', { next: () => file });
  assert.equal(served.calls, 1);
  assert.equal(served.response, file);
});
