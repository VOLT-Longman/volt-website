// 2026-11-29 전수검사(2-1·2-7) 후속 보강의 계약을 고정한다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as middleware, isRepositoryOnlyPath } from '../../functions/_middleware.js';
import { readJson } from '../../functions/_shared/http.js';
import { readUserSession } from '../../functions/_shared/discord-auth.js';
import { onRequestGet as commodityPrices } from '../../functions/api/uex/commodities/[id]/prices.js';
import { onRequestGet as locationPrices } from '../../functions/api/uex/location-prices.js';
import { onRequestPost as login, clientKey } from '../../functions/api/admin/login.js';
import { onRequestGet as publicNotices } from '../../functions/api/notices.js';
import { onRequest as adminNotices } from '../../functions/api/admin/notices/index.js';
import { onRequest as adminTimeline } from '../../functions/api/admin/timeline/index.js';
import { onRequestPost as shareBriefing, briefingPayload } from '../../functions/api/briefing/share.js';
import { onRequestGet as discordStats } from '../../functions/api/discord-stats.js';
import { onRequestGet as discordCallback } from '../../functions/auth/discord/callback.js';
import { TEST_ENV, adminCookie, createMockDb, jsonRequest, memberCookie } from './helpers.mjs';
import { createSqliteDb } from './sqlite-d1.mjs';

async function viaMiddleware(path, { method = 'GET', headers = {}, env = {}, next } = {}) {
  let calls = 0;
  const response = await middleware({
    request: new Request(`https://www.volt-fleet.com${path}`, { method, headers }), env,
    next: async () => { calls++; return next ? next() : new Response('page'); }
  });
  return { response, calls };
}

function withGlobals(t, { fetch, caches } = {}) {
  const original = { fetch: globalThis.fetch, caches: globalThis.caches };
  t.after(() => { globalThis.fetch = original.fetch; globalThis.caches = original.caches; });
  if (fetch) globalThis.fetch = fetch;
  if (caches) globalThis.caches = caches;
}

function memoryCache() {
  const store = new Map();
  return { store, default: { async match(key) { return store.get(key.url)?.clone() ?? null; }, async put(key, response) { store.set(key.url, response); } } };
}

test('Repository-only files are 404 before static serving; site paths are untouched', async () => {
  const blocked = ['/docs/SECURITY_CSP.md', '/DOCS/x', '/tests/functions/helpers.mjs', '/scripts/dev-server.js', '/migrations/0001_admin_cms.sql',
    '/.github/workflows/ci.yml', '/tools/extract-localization.js', '/node_modules/three/package.json', '/data/external/uex/x.json',
    '/functions/_shared/auth.js', '/README.md', '/CLAUDE.md', '/readme.MD', '/package.json', '/package-lock.json', '/biome.json',
    '/playwright.config.js', '/.gitignore', '/.gitattributes', '/.nvmrc', '/.dev.vars', '/%64ocs/x', '//docs//x', '/guide/../docs/x'];
  for (const path of blocked) {
    const { response, calls } = await viaMiddleware(path);
    assert.equal(response.status, 404, path); assert.equal(calls, 0, path);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  }
  const allowed = ['/', '/guide/', '/guide/index.html', '/index.html', '/404.html', '/js/main.js', '/css/styles.css', '/data/volt-data.js',
    '/data/loadout/index.json', '/robots.txt', '/sitemap.xml', '/manifest.json', '/sw.js', '/admin/', '/docsx', '/data/externals.json', '/guide/notes.md'];
  for (const path of allowed) {
    const { response, calls } = await viaMiddleware(path);
    assert.equal(response.status, 200, path); assert.equal(calls, 1, path);
  }
  assert.equal(isRepositoryOnlyPath('/assets/images/logo.png'), false);
});

test('State-changing API/auth requests from another site are rejected before handlers', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: 'https://volt.ceo' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
      const { response, calls } = await viaMiddleware('/api/admin/notices', { method, headers });
      assert.equal(response.status, 403, `${method} ${JSON.stringify(headers)}`); assert.equal(calls, 0);
      assert.equal((await response.json()).error, 'Cross-site request rejected');
    }
  }
  for (const headers of [{}, { Origin: 'https://www.volt-fleet.com' }, { Origin: 'https://www.volt-fleet.com', 'Sec-Fetch-Site': 'same-origin' }, { 'Sec-Fetch-Site': 'none' }]) {
    assert.equal((await viaMiddleware('/api/ai/chat', { method: 'POST', headers })).calls, 1, JSON.stringify(headers));
  }
  // OAuth returns from discord.com as a cross-site top-level GET and must keep working.
  assert.equal((await viaMiddleware('/auth/discord/callback?code=x&state=y', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).calls, 1);
  assert.equal((await viaMiddleware('/api/notices', { headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' } })).calls, 1);
  // Pages outside /api and /auth are unaffected.
  assert.equal((await viaMiddleware('/', { method: 'POST', headers: { Origin: 'https://evil.example' } })).calls, 1);
});

test('GET /auth/logout from another site does not sign the visitor out', async () => {
  const crossSite = await viaMiddleware('/auth/logout', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(crossSite.calls, 0);
  assert.equal(crossSite.response.status, 302);
  assert.equal(crossSite.response.headers.get('Location'), '/');
  assert.equal(crossSite.response.headers.get('Set-Cookie'), null);
  for (const site of ['same-origin', 'same-site', 'none', null]) {
    assert.equal((await viaMiddleware('/auth/logout', { headers: site ? { 'Sec-Fetch-Site': site } : {} })).calls, 1, String(site));
  }
});

test('Unknown /api paths answer JSON 404; other 404 pages and JSON 404s are unchanged', async () => {
  const html404 = () => new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
  const api = await viaMiddleware('/api/does-not-exist', { next: html404 });
  assert.equal(api.response.status, 404);
  assert.match(api.response.headers.get('Content-Type'), /application\/json/);
  assert.deepEqual(await api.response.json(), { error: 'Not found' });
  const page = await viaMiddleware('/nope', { next: html404 });
  assert.equal(await page.response.text(), '<html>404</html>');
  const handler = await viaMiddleware('/api/events/x/rsvp', { next: () => Response.json({ error: 'Event not found' }, { status: 404 }) });
  assert.deepEqual(await handler.response.json(), { error: 'Event not found' });
});

test('Community gate compares paths case-insensitively', async () => {
  const env = { ...TEST_ENV, DB: createSqliteDb(), COMMUNITY_TOOLS_REQUIRE_MEMBERSHIP: 'true', DISCORD_COMMUNITY_ROLE_ID: 'community' };
  for (const path of ['/API/UEX/commodities', '/Api/Uex/commodities/1/prices', '/DATA/LOADOUT/items.json', '/Data/Ship-Market.js']) {
    const { response, calls } = await viaMiddleware(path, { env });
    assert.equal(response.status, 401, path); assert.equal(calls, 0, path);
  }
});

test('readJson accepts only an application/json body', async () => {
  const body = JSON.stringify({ ok: true });
  for (const type of ['application/json', 'application/json; charset=utf-8', 'Application/JSON']) {
    assert.deepEqual(await readJson(new Request('https://volt.ceo/', { method: 'POST', body, headers: { 'Content-Type': type } })), { ok: true }, type);
  }
  for (const headers of [{}, { 'Content-Type': 'text/plain' }, { 'Content-Type': 'application/x-www-form-urlencoded' }, { 'Content-Type': 'multipart/form-data; boundary=x' }]) {
    assert.equal(await readJson(new Request('https://volt.ceo/', { method: 'POST', body, headers })), null, JSON.stringify(headers));
  }
});

test('UEX commodity/location ids share one canonical cache key and upstream call', async (t) => {
  const cache = memoryCache(); const calls = []; const pending = [];
  withGlobals(t, { caches: cache, fetch: async (url) => { calls.push(String(url)); return Response.json({ status: 'ok', data: [{ id: 1 }] }); } });
  const run = (handler, url, params) => handler({ request: new Request(url), env: { UEX_API_BASE_URL: 'https://uex.test/2.0' }, params, waitUntil: (p) => pending.push(p) });
  for (const id of ['7', '07', '0000007']) {
    assert.equal((await run(commodityPrices, `https://volt.test/api/uex/commodities/${id}/prices`, { id })).status, 200, id);
    await Promise.all(pending);
  }
  assert.deepEqual(calls, ['https://uex.test/2.0/commodities_prices?id_commodity=7']);
  for (const id of ['0', '000', '12345678', 'x']) assert.equal((await run(commodityPrices, 'https://volt.test/', { id })).status, 400, id);
  for (const id of ['101', '0101']) {
    assert.equal((await run(locationPrices, `https://volt.test/api/uex/location-prices?field=id_terminal&id=${id}`)).status, 200);
    await Promise.all(pending);
  }
  assert.equal(calls.at(-1), 'https://uex.test/2.0/commodities_prices?id_terminal=101');
  assert.equal(calls.length, 2);
  assert.equal((await run(locationPrices, 'https://volt.test/api/uex/location-prices?field=id_terminal&id=0')).status, 400);
});

test('UEX proxy remembers upstream failures for a minute and survives a corrupt cache entry', async (t) => {
  const cache = memoryCache(); let calls = 0; const pending = [];
  withGlobals(t, { caches: cache, fetch: async () => { calls++; return new Response('rejected', { status: 400 }); } });
  const run = (id) => commodityPrices({ request: new Request(`https://volt.test/api/uex/commodities/${id}/prices`), env: {}, params: { id }, waitUntil: (p) => pending.push(p) });
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await run('4242');
    await Promise.all(pending);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'UEX API request failed');
  }
  assert.equal(calls, 1, 'rejected ids are not re-requested within the hold');
  // After the hold the next request goes upstream again.
  const failedKey = [...cache.store.keys()].find((key) => key.includes('/__uex-cache/failed/'));
  const held = await cache.store.get(failedKey).clone().json();
  cache.store.set(failedKey, Response.json({ ...held, at: Date.now() - 61000 }));
  await run('4242'); await Promise.all(pending);
  assert.equal(calls, 2);
  // A corrupt cached body is treated as a miss instead of throwing.
  globalThis.fetch = async () => { calls++; return Response.json({ status: 'ok', data: [] }); };
  cache.store.set('https://volt.test/__uex-cache/commodities_prices%3Fid_commodity%3D5', new Response('{not json'));
  assert.equal((await run('5')).status, 200);
});

test('Admin password login: /64 IPv6 counts as one client and a global failure ceiling locks guessing', async () => {
  assert.equal(clientKey('203.0.113.9'), '203.0.113.9');
  assert.equal(clientKey('2001:db8:aa:bb:1:2:3:4'), '2001:db8:aa:bb::/64');
  assert.equal(clientKey('2001:0DB8:00aa:00bb::1'), '2001:db8:aa:bb::/64');
  assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(clientKey('::ffff:192.0.2.1'), '::ffff:192.0.2.1');
  assert.equal(clientKey(''), 'unknown');

  const env = { ...TEST_ENV, DB: createSqliteDb() };
  const attempt = (password, ip) => {
    const request = jsonRequest('https://volt.ceo/api/admin/login', { body: { password } });
    request.headers.set('CF-Connecting-IP', ip);
    return login({ request, env });
  };
  for (let i = 1; i <= 5; i++) assert.equal((await attempt('nope', `2001:db8:1:2::${i}`)).status, 401);
  assert.equal((await attempt('nope', '2001:db8:1:2::99')).status, 429, 'same /64');
  assert.equal((await attempt('correct-password', '2001:db8:1:3::1')).status, 200, 'another /64 is unaffected');

  const global = { ...TEST_ENV, DB: createSqliteDb() };
  const attemptGlobal = (password, ip) => {
    const request = jsonRequest('https://volt.ceo/api/admin/login', { body: { password } });
    request.headers.set('CF-Connecting-IP', ip);
    return login({ request, env: global });
  };
  for (let i = 0; i < 30; i++) assert.equal((await attemptGlobal('nope', `198.51.100.${i}`)).status, 401);
  assert.equal((await attemptGlobal('correct-password', '192.0.2.200')).status, 429);
  const perIp = await global.DB.prepare("SELECT count FROM security_limits WHERE key = 'login_fail:192.0.2.200'").first();
  assert.equal(perIp.count, 0, 'a globally locked attempt does not consume the per-IP allowance');
  // Successful logins never count toward the global ceiling.
  const fresh = { ...TEST_ENV, DB: createSqliteDb() };
  for (let i = 0; i < 3; i++) {
    const request = jsonRequest('https://volt.ceo/api/admin/login', { body: { password: 'correct-password' } });
    request.headers.set('CF-Connecting-IP', '192.0.2.1');
    assert.equal((await login({ request, env: fresh })).status, 200);
  }
  assert.equal((await fresh.DB.prepare("SELECT count FROM security_limits WHERE key = 'login_fail_global'").first()).count, 0);
});

test('GET /api/notices?fields=summary drops only the long body fields', async () => {
  const rows = [{ id: 'n1', title: '제목', content: '긴 본문'.repeat(100), tag: '공지', title_en: 'Title', content_en: 'Long body', tag_en: 'Notice', pinned: 1, published: 1, date: '2026-11-29', created_at: 'x', updated_at: 'y' }];
  const env = { DB: createMockDb(() => rows) };
  const full = await (await publicNotices({ request: new Request('https://volt.ceo/api/notices'), env })).json();
  assert.equal(full.items[0].content, rows[0].content);
  assert.equal(full.items[0].contentEn, 'Long body');
  const response = await publicNotices({ request: new Request('https://volt.ceo/api/notices?fields=summary'), env });
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
  const summary = await response.json();
  // 본문 대신 목록 카드용 미리보기(220자 + …)만 온다.
  assert.deepEqual(summary.items, [{ id: 'n1', title: '제목', tag: '공지', titleEn: 'Title', tagEn: 'Notice', pinned: true, published: true, date: '2026-11-29', updatedAt: 'y', excerpt: `${'긴 본문'.repeat(100).slice(0, 220).trimEnd()}…`, excerptEn: 'Long body' }]);
  // 미리보기는 소제목 · 구분선 · 빈 줄을 건너뛴다. 영어 본문이 없으면 excerptEn 은 없다.
  const plain = [{ id: 'n2', title: '제목', content: '■ 내용\r\n⸻\n\n  첫 문장입니다.  \n# 소제목\n둘째   문장입니다.', tag: '공지', pinned: 0, published: 1, date: '2026-11-28', updated_at: 'z' }];
  const lean = await (await publicNotices({ request: new Request('https://volt.ceo/api/notices?fields=summary'), env: { DB: createMockDb(() => plain) } })).json();
  assert.equal(lean.items[0].excerpt, '첫 문장입니다. 둘째 문장입니다.');
  assert.equal('excerptEn' in lean.items[0], false);
  assert.equal('content' in lean.items[0], false);
  assert.deepEqual((await (await publicNotices({ request: new Request('https://volt.ceo/api/notices?fields=other'), env })).json()), full);
});

test('CMS create with an existing id returns 409 instead of an unhandled 500', async () => {
  const duplicate = (sql) => { if (/^\s*INSERT INTO (notices|timeline_entries)/.test(sql)) throw new Error('D1_ERROR: UNIQUE constraint failed: notices.id: SQLITE_CONSTRAINT'); return []; };
  const env = { ...TEST_ENV, DB: createMockDb(duplicate) };
  const cookie = await adminCookie(env);
  for (const [handler, url, body] of [[adminNotices, 'https://volt.ceo/api/admin/notices', { id: 'n1', title: '제목' }], [adminTimeline, 'https://volt.ceo/api/admin/timeline', { id: 'tl-1', title: '제목', dateLabel: '2026' }]]) {
    const response = await handler({ request: jsonRequest(url, { cookie, body }), env });
    assert.equal(response.status, 409, url);
    assert.match((await response.json()).error, /같은 ID/);
  }
  const broken = { ...TEST_ENV, DB: createMockDb((sql) => { if (/^\s*INSERT INTO notices/.test(sql)) throw new Error('D1_ERROR: no such table'); return []; }) };
  await assert.rejects(adminNotices({ request: jsonRequest('https://volt.ceo/api/admin/notices', { cookie: await adminCookie(broken), body: { title: 't' } }), env: broken }), /no such table/);
});

test('Briefing webhook renders member text inertly and shows the sender with a Discord ID', async (t) => {
  const attack = '\n\n**대표이사** 님의 무역 브리핑\n[긴급] [VOLT 공식 재인증](https://phish.example) @everyone <@&1> ```\n탈출';
  const payload = briefingPayload({ sub: '123456', display_name: '**대표이사**\n가짜' }, attack);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.equal(payload.content, undefined, 'no free-form message content');
  const [embed] = payload.embeds;
  assert.equal(embed.author.name, '**대표이사** 가짜 · Discord ID 123456');
  assert.ok(embed.description.startsWith('```\n') && embed.description.endsWith('\n```'));
  const inner = embed.description.slice(4, -4);
  assert.equal(inner.includes('```'), false, 'the member cannot close the code block');
  assert.match(inner, /phish\.example/);

  let sent;
  withGlobals(t, { fetch: async (url, init) => { sent = { url, init }; return new Response(null, { status: 204 }); } });
  const env = { ...TEST_ENV, DB: createSqliteDb(), DISCORD_OPERATION_WEBHOOK_URL: 'https://discord.example/webhook' };
  const cookie = await memberCookie({ sub: 'm-1', username: 'tester', display_name: '테스터', roles: ['멤버'] }, env);
  const response = await shareBriefing({ request: jsonRequest('https://volt.ceo/api/briefing/share', { cookie, body: { text: attack } }), env });
  assert.equal(response.status, 200);
  assert.ok(sent.init.signal instanceof AbortSignal, 'webhook call has a timeout');
  assert.equal(JSON.parse(sent.init.body).embeds[0].author.name, '테스터 · Discord ID m-1');
  // A hung webhook is reported as a failure and does not consume the cooldown.
  globalThis.fetch = async () => { throw new DOMException('timed out', 'TimeoutError'); };
  const env2 = { ...env, DB: createSqliteDb() };
  const cookie2 = await memberCookie({ sub: 'm-2', username: 'tester', roles: ['멤버'] }, env2);
  assert.equal((await shareBriefing({ request: jsonRequest('https://volt.ceo/api/briefing/share', { cookie: cookie2, body: { text: 'x' } }), env: env2 })).status, 502);
  globalThis.fetch = async () => new Response(null, { status: 204 });
  assert.equal((await shareBriefing({ request: jsonRequest('https://volt.ceo/api/briefing/share', { cookie: cookie2, body: { text: 'x' } }), env: env2 })).status, 200);
});

test('Discord stats and OAuth callback bound their outbound requests with a timeout', async (t) => {
  const signals = [];
  withGlobals(t, {
    caches: memoryCache(),
    fetch: async (url, init = {}) => {
      signals.push(init.signal);
      const path = new URL(url).pathname;
      if (path.includes('/invites/')) return Response.json({ approximate_member_count: 10 });
      if (path.endsWith('/oauth2/token')) return Response.json({ access_token: 'tok', expires_in: 3600 });
      if (path.endsWith('/users/@me')) return Response.json({ id: 'u1', username: 'user' });
      return Response.json({ roles: [] });
    }
  });
  const stats = await discordStats({ request: new Request('https://volt.ceo/api/discord-stats'), env: {}, waitUntil: () => {} });
  assert.equal((await stats.json()).memberCount, 10);
  const env = { ...TEST_ENV, DB: createSqliteDb(), DISCORD_REDIRECT_URI: 'https://volt.ceo/auth/discord/callback', DISCORD_CLIENT_ID: 'id', DISCORD_CLIENT_SECRET: 'secret' };
  const callback = await discordCallback({ env, request: new Request('https://volt.ceo/auth/discord/callback?code=c&state=s', { headers: { Cookie: 'volt_oauth_state=s' } }) });
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get('Location'), '/');
  assert.equal(signals.length, 4);
  assert.ok(signals.every((signal) => signal instanceof AbortSignal));
  // A timed-out Discord call ends in the normal login error redirect.
  globalThis.fetch = async () => { throw new DOMException('timed out', 'TimeoutError'); };
  const failed = await discordCallback({ env, request: new Request('https://volt.ceo/auth/discord/callback?code=c&state=s', { headers: { Cookie: 'volt_oauth_state=s' } }) });
  assert.equal(failed.headers.get('Location'), '/?auth=error');
});

test('Concurrent membership re-checks for one session share a single Discord call', async (t) => {
  const env = { ...TEST_ENV, DB: createSqliteDb() };
  const cookie = await memberCookie({ sub: 'texture-user', roles: ['member'] }, env);
  await env.DB.prepare('UPDATE security_sessions SET checked_at = ?').bind(Date.now() - 60000).run();
  let calls = 0;
  withGlobals(t, { fetch: async () => { calls++; await new Promise((resolve) => setTimeout(resolve, 20)); return Response.json({ roles: ['member'] }); } });
  const request = () => new Request('https://volt.ceo/assets/models/starmap/x.ktx2', { headers: { Cookie: cookie } });
  const sessions = await Promise.all(Array.from({ length: 30 }, () => readUserSession(request(), env, { membershipTtlMs: 5000 })));
  assert.equal(calls, 1);
  assert.ok(sessions.every((session) => session?.sub === 'texture-user' && session.roles.includes('member')));
  // A failed check is not cached: the next request tries again.
  await env.DB.prepare('UPDATE security_sessions SET checked_at = ?').bind(Date.now() - 60000).run();
  globalThis.fetch = async () => { calls++; return new Response('', { status: 503 }); };
  await assert.rejects(Promise.all(Array.from({ length: 5 }, () => readUserSession(request(), env, { membershipTtlMs: 5000 }))));
  assert.equal(calls, 2);
  globalThis.fetch = async () => { calls++; return Response.json({ roles: [] }); };
  const revoked = await readUserSession(request(), env, { membershipTtlMs: 5000 });
  assert.deepEqual(revoked.roles, []);
  assert.equal(calls, 3);
});
