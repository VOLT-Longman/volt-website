// wave2b:roster — 함대 보유 함선(/api/me/ships, /api/fleet/roster)과 작전 배치(/api/events/:id/ships) 검증.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { onRequest as mine } from '../../functions/api/me/ships.js';
import { onRequest as roster } from '../../functions/api/fleet/roster.js';
import { onRequest as eventShipsRoute } from '../../functions/api/events/[id]/ships.js';
import { onRequest as middleware } from '../../functions/_middleware.js';
import { ROSTER_SHIP_LIMIT, EVENT_SHIP_LIMIT } from '../../functions/_shared/fleet-roster.js';
import { createSqliteDb } from './sqlite-d1.mjs';
import { TEST_ENV, jsonRequest, memberCookie } from './helpers.mjs';

const ME = 'https://www.volt-fleet.com/api/me/ships';
const ROSTER = 'https://www.volt-fleet.com/api/fleet/roster';
const EVENT = 'event-op-1';
const EVENT_URL = `https://www.volt-fleet.com/api/events/${EVENT}/ships`;
const COMMUNITY = '1150059971887771718';
const ALICE = { sub: 'member-alice', username: 'alice', display_name: '앨리스', roles: ['member', COMMUNITY] };
const BOB = { sub: 'member-bob', username: 'bob', display_name: '밥', roles: ['member', COMMUNITY] };
const STAFF = { sub: 'member-staff', username: 'staff', display_name: '운영자', roles: ['member', 'staff-role'] };
const NO_COMMUNITY = { sub: 'member-carol', username: 'carol', roles: ['member'] };
const NO_ROLE = { sub: 'no-role', username: 'outsider', roles: [] };
const ENV_EXTRA = { DISCORD_ROLE_MAP: JSON.stringify({ member: 'member', 'staff-role': '운영진' }), ADMIN_DISCORD_ROLES: JSON.stringify(['운영진']) };

function migratedDb() {
  const db = createSqliteDb();
  for (const file of readdirSync(new URL('../../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort()) {
    db.sqlite.exec(readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8'));
  }
  db.sqlite.prepare("INSERT INTO events (id, title, published) VALUES (?, '테스트 작전', 1)").run(EVENT);
  db.sqlite.prepare("INSERT INTO events (id, title, published) VALUES ('event-draft', '비공개 작전', 0)").run();
  return db;
}
const freshEnv = (db = migratedDb()) => ({ ...TEST_ENV, ...ENV_EXTRA, DB: db });
const get = (url, cookie) => new Request(url, { headers: cookie ? { Cookie: cookie } : {} });
const send = (url, method, cookie, body) => jsonRequest(url, { method, cookie, body });
const del = (url, cookie) => new Request(url, { method: 'DELETE', headers: cookie ? { Cookie: cookie } : {} });
const call = async (handler, env, request, params) => { const response = await handler({ env, request, params }); return { status: response.status, data: await response.json() }; };

test('보유 함선: 비로그인 401, 역할 없는 계정·커뮤니티 멤버 역할 없는 계정 403 (조회·저장·삭제·배치)', async () => {
  const env = freshEnv();
  for (const [cookie, status] of [['', 401], [await memberCookie(NO_ROLE, env), 403], [await memberCookie(NO_COMMUNITY, env), 403]]) {
    assert.equal((await mine({ env, request: get(ME, cookie) })).status, status);
    assert.equal((await mine({ env, request: send(ME, 'PUT', cookie, { items: [{ ship: 'c2-hercules' }] }) })).status, status);
    assert.equal((await mine({ env, request: send(ME, 'POST', cookie, { ship: 'c2-hercules' }) })).status, status);
    assert.equal((await mine({ env, request: del(ME, cookie) })).status, status);
    assert.equal((await eventShipsRoute({ env, request: send(EVENT_URL, 'PUT', cookie, { items: [] }), params: { id: EVENT } })).status, status);
    assert.equal((await eventShipsRoute({ env, request: del(EVENT_URL, cookie), params: { id: EVENT } })).status, status);
  }
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_ships').first()).n, 0);
});

test('보유 함선: 더하기 → 수량 바꾸기 → 목록 바꾸기 → 하나 빼기 → 모두 지우기', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  let result = await call(mine, env, send(ME, 'POST', cookie, { ship: 'C2-Hercules', units: 2, note: '  화물 운송  ' }));
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.items.map(({ ship, units, note }) => ({ ship, units, note })), [{ ship: 'c2-hercules', units: 2, note: '화물 운송' }]);
  assert.equal(result.data.showName, false);
  assert.equal(result.data.limit, ROSTER_SHIP_LIMIT);
  result = await call(mine, env, send(ME, 'POST', cookie, { ship: 'c2-hercules', units: 3 }));
  assert.equal(result.data.items[0].units, 3);
  result = await call(mine, env, send(ME, 'PUT', cookie, { items: [{ ship: 'prospector', units: 1 }, { ship: 'arrastra', units: 1 }, { ship: 'prospector', units: 4 }] }));
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.items.map((item) => [item.ship, item.units]), [['arrastra', 1], ['prospector', 4]]);
  result = await call(mine, env, del(`${ME}?ship=arrastra`, cookie));
  assert.deepEqual(result.data.items.map((item) => item.ship), ['prospector']);
  result = await call(mine, env, del(ME, cookie));
  assert.equal(result.data.cleared, true);
  assert.equal(result.data.items.length, 0);
});

test('보유 함선: 입력 검사·본문 크기·함선 100종 상한', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  for (const body of [{ ship: '../x' }, { ship: '' }, { ship: 'a b' }, { ship: 'x', units: 0 }, { ship: 'x', units: 100 }, { ship: 'x', units: 1.5 },
    { ship: 'x', note: 'n'.repeat(61) }, { ship: 'x', note: 'a\nb' }, { ship: 'x', note: 5 }, { ship: 'x', showName: 'yes' }]) {
    assert.equal((await mine({ env, request: send(ME, 'POST', cookie, body) })).status, 422, JSON.stringify(body));
  }
  assert.equal((await mine({ env, request: send(ME, 'PUT', cookie, {}) })).status, 422);
  assert.equal((await mine({ env, request: send(ME, 'PUT', cookie, { items: 'x' }) })).status, 422);
  assert.equal((await mine({ env, request: new Request(ME, { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: cookie }, body: '{"ship":"x"}' }) })).status, 415);
  assert.equal((await mine({ env, request: new Request(ME, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{"ship":' }) })).status, 400);
  assert.equal((await mine({ env, request: send(ME, 'POST', cookie, { ship: 'x', filler: 'z'.repeat(3000) }) })).status, 413);
  const tooMany = Array.from({ length: ROSTER_SHIP_LIMIT + 1 }, (_, index) => ({ ship: `ship-${index}` }));
  const over = await call(mine, env, send(ME, 'PUT', cookie, { items: tooMany }));
  assert.equal(over.status, 413);
  assert.equal(over.data.code, 'limit');
  assert.equal((await call(mine, env, send(ME, 'PUT', cookie, { items: tooMany.slice(0, ROSTER_SHIP_LIMIT) }))).data.items.length, ROSTER_SHIP_LIMIT);
  const full = await call(mine, env, send(ME, 'POST', cookie, { ship: 'one-more' }));
  assert.equal(full.status, 409);
  assert.equal(full.data.code, 'limit');
  // 이미 있는 함선의 수량은 상한에서도 바꿀 수 있다.
  assert.equal((await call(mine, env, send(ME, 'POST', cookie, { ship: 'ship-3', units: 5 }))).status, 200);
});

test('보유 함선: 소유자는 세션에서만 정하고 다른 멤버의 목록은 보이지 않는다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  await call(mine, env, send(ME, 'POST', alice, { ship: 'c2-hercules' }));
  await call(mine, env, send(ME, 'POST', bob, { ship: 'prospector', user_sub: ALICE.sub, owner: ALICE.sub }));
  assert.deepEqual((await call(mine, env, get(ME, alice))).data.items.map((item) => item.ship), ['c2-hercules']);
  assert.deepEqual((await call(mine, env, get(ME, bob))).data.items.map((item) => item.ship), ['prospector']);
  await call(mine, env, del(ME, bob));
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_ships WHERE user_sub = ?').bind(ALICE.sub).first()).n, 1);
});

test('함대 집계: 손님·역할 없는 계정에는 이름이 없고, 커뮤니티 멤버에게는 공개를 고른 멤버 이름만 보인다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  await call(mine, env, send(ME, 'PUT', alice, { items: [{ ship: 'c2-hercules', units: 2 }, { ship: 'prospector' }], showName: true }));
  await call(mine, env, send(ME, 'PUT', bob, { items: [{ ship: 'c2-hercules', units: 1 }] }));
  // 숨김을 고른 멤버의 표시 이름은 저장하지도 않는다.
  assert.equal((await env.DB.prepare('SELECT display_name FROM member_ships WHERE user_sub = ?').bind(BOB.sub).first()).display_name, null);

  const guest = await call(roster, env, get(ROSTER));
  assert.equal(guest.status, 200);
  assert.equal(guest.data.viewer, 'guest');
  assert.deepEqual(guest.data.totals, { members: 2, units: 4, types: 2 });
  assert.deepEqual(guest.data.items, [{ ship: 'c2-hercules', owners: 2, units: 3 }, { ship: 'prospector', owners: 1, units: 1 }]);
  assert.doesNotMatch(JSON.stringify(guest.data), /앨리스|밥|alice|bob/u);

  const outsider = await call(roster, env, get(ROSTER, await memberCookie(NO_COMMUNITY, env)));
  assert.equal(outsider.data.viewer, 'nonmember');
  assert.doesNotMatch(JSON.stringify(outsider.data), /앨리스|밥/u);

  const member = await call(roster, env, get(ROSTER, bob));
  assert.equal(member.data.viewer, 'member');
  assert.deepEqual(member.data.items.find((item) => item.ship === 'c2-hercules').names, ['앨리스']);
  assert.doesNotMatch(JSON.stringify(member.data), /밥|member-alice|member-bob/u);

  // 숨김으로 바꾸면 저장된 이름 사본도 지운다.
  assert.equal((await call(mine, env, send(ME, 'PUT', alice, { showName: false }))).data.showName, false);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_ships WHERE display_name IS NOT NULL').first()).n, 0);
  assert.deepEqual((await call(roster, env, get(ROSTER, bob))).data.items.find((item) => item.ship === 'c2-hercules').names, []);
});

test('작전 배치: 보유 함선에서만 고르고, 손님은 수만, 멤버는 함선·역할 요약과 공개 이름, 운영진은 전체 이름을 본다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const staff = await memberCookie(STAFF, env);
  await call(mine, env, send(ME, 'PUT', alice, { items: [{ ship: 'c2-hercules' }, { ship: 'prospector' }] }));
  await call(mine, env, send(ME, 'PUT', bob, { items: [{ ship: 'c2-hercules' }] }));
  const params = { id: EVENT };

  const notOwned = await call(eventShipsRoute, env, send(EVENT_URL, 'PUT', bob, { items: [{ ship: 'prospector' }] }), params);
  assert.equal(notOwned.status, 422);
  assert.equal(notOwned.data.code, 'not_in_roster');

  const saved = await call(eventShipsRoute, env, send(EVENT_URL, 'PUT', alice, { items: [{ ship: 'c2-hercules', role: '화물 운송' }, { ship: 'prospector', role: '채광' }], showName: true }), params);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.mine, [{ ship: 'c2-hercules', role: '화물 운송' }, { ship: 'prospector', role: '채광' }]);
  assert.equal(saved.data.mineShowName, true);
  assert.equal(saved.data.limit, EVENT_SHIP_LIMIT);
  await call(eventShipsRoute, env, send(EVENT_URL, 'PUT', bob, { items: [{ ship: 'c2-hercules', role: '호위' }] }), params);

  const guest = await call(eventShipsRoute, env, get(EVENT_URL), params);
  assert.deepEqual(guest.data, { available: true, found: true, viewer: 'guest', totals: { members: 2, ships: 3 } });
  const outsider = await call(eventShipsRoute, env, get(EVENT_URL, await memberCookie(NO_COMMUNITY, env)), params);
  assert.equal(outsider.data.byShip, undefined);
  assert.doesNotMatch(JSON.stringify(outsider.data), /앨리스|밥/u);

  const member = await call(eventShipsRoute, env, get(EVENT_URL, bob), params);
  const hercules = member.data.byShip.find((entry) => entry.ship === 'c2-hercules');
  assert.equal(hercules.units, 2);
  assert.deepEqual(hercules.roles.map((entry) => entry.role).sort(), ['호위', '화물 운송']);
  assert.deepEqual(hercules.names, ['앨리스']);
  assert.equal(member.data.assignments, undefined);
  assert.doesNotMatch(JSON.stringify(member.data), /"밥"|member-alice/u);

  const staffView = await call(eventShipsRoute, env, get(EVENT_URL, staff), params);
  assert.equal(staffView.data.staff, true);
  assert.deepEqual(staffView.data.assignments.map((row) => row.displayName).sort(), ['밥', '앨리스', '앨리스']);
  assert.doesNotMatch(JSON.stringify(staffView.data), /member-alice|member-bob/u);

  // 상한·빈 목록·내 배치 빼기
  assert.equal((await call(eventShipsRoute, env, send(EVENT_URL, 'PUT', alice, { items: Array.from({ length: EVENT_SHIP_LIMIT + 1 }, (_, index) => ({ ship: `s${index}` })) }), params)).status, 413);
  assert.equal((await call(eventShipsRoute, env, send(EVENT_URL, 'PUT', alice, { items: [{ ship: 'c2-hercules', role: 'r'.repeat(31) }] }), params)).status, 422);
  assert.deepEqual((await call(eventShipsRoute, env, del(EVENT_URL, alice), params)).data.mine, []);
  assert.equal((await call(eventShipsRoute, env, get(EVENT_URL), params)).data.totals.ships, 1);
  // 보유 함선에서 빼면 그 함선의 배치도 빠진다.
  await call(mine, env, del(`${ME}?ship=c2-hercules`, bob));
  assert.equal((await call(eventShipsRoute, env, get(EVENT_URL), params)).data.totals.ships, 0);
  // wave2b:roster review — 목록을 통째로 바꿔 빠진 함선의 배치도 빠진다.
  await call(eventShipsRoute, env, send(EVENT_URL, 'PUT', alice, { items: [{ ship: 'c2-hercules' }, { ship: 'prospector' }] }), params);
  await call(mine, env, send(ME, 'PUT', alice, { items: [{ ship: 'c2-hercules' }] }));
  assert.deepEqual((await call(eventShipsRoute, env, get(EVENT_URL, alice), params)).data.mine, [{ ship: 'c2-hercules', role: '' }]);
});

test('함대 집계: 이름은 함선마다 정해진 수까지 주고, 뒤쪽 함선의 이름도 빠지지 않는다', async () => {
  const env = freshEnv();
  const insert = env.DB.sqlite.prepare("INSERT INTO member_ships (user_sub, ship_id, units, show_name, display_name, updated_at) VALUES (?, ?, 1, 1, ?, 'x')");
  for (let index = 0; index < 25; index += 1) insert.run(`sub-${index}`, 'aaa-ship', `멤버${String(index).padStart(2, '0')}`);
  insert.run('sub-z', 'zzz-ship', '마지막');
  const member = await call(roster, env, get(ROSTER, await memberCookie(BOB, env)));
  assert.equal(member.data.items.find((item) => item.ship === 'aaa-ship').names.length, 20);
  assert.deepEqual(member.data.items.find((item) => item.ship === 'zzz-ship').names, ['마지막']);
});

test('함선 보유 멤버 조회: 손님·역할 없는 계정은 수만, 멤버는 공개 이름과 이름 비공개 멤버 수(운영진도 같은 규칙)', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  await call(mine, env, send(ME, 'PUT', alice, { items: [{ ship: 'c2-hercules', units: 2 }], showName: true }));
  await call(mine, env, send(ME, 'PUT', bob, { items: [{ ship: 'c2-hercules', units: 1 }] }));
  const url = `${ROSTER}?ship=C2-Hercules`;

  const guest = await call(roster, env, get(url));
  assert.equal(guest.status, 200);
  assert.deepEqual(guest.data, { available: true, viewer: 'guest', ship: 'c2-hercules', owners: 2, units: 3 });
  const outsider = await call(roster, env, get(url, await memberCookie(NO_COMMUNITY, env)));
  assert.deepEqual(outsider.data, { available: true, viewer: 'nonmember', ship: 'c2-hercules', owners: 2, units: 3 });

  const member = await call(roster, env, get(url, bob));
  assert.deepEqual(member.data, { available: true, viewer: 'member', ship: 'c2-hercules', owners: 2, units: 3, names: ['앨리스'], namedCount: 1, hiddenCount: 1, namesLimit: 50 });
  assert.doesNotMatch(JSON.stringify(member.data), /밥|member-alice|member-bob/u);
  // 운영진이라도 커뮤니티 멤버 역할이 없으면 이름을 받지 않는다(이름 전체 열람은 작전 배치에만 있다).
  const staff = await call(roster, env, get(url, await memberCookie(STAFF, env)));
  assert.equal(staff.data.names, undefined);
  assert.doesNotMatch(JSON.stringify(staff.data), /앨리스|밥/u);

  const nobody = await call(roster, env, get(`${ROSTER}?ship=prospector`, bob));
  assert.deepEqual(nobody.data, { available: true, viewer: 'member', ship: 'prospector', owners: 0, units: 0, names: [], namedCount: 0, hiddenCount: 0, namesLimit: 50 });
  for (const bad of ['', '../x', 'a b', 'x'.repeat(81)]) {
    assert.equal((await roster({ env, request: get(`${ROSTER}?ship=${encodeURIComponent(bad)}`) })).status, 422, bad);
  }
});

test('함선 보유 멤버 조회: 이름은 50명까지, 수는 SQL로 모은다', async () => {
  const env = freshEnv();
  const insert = env.DB.sqlite.prepare("INSERT INTO member_ships (user_sub, ship_id, units, show_name, display_name, updated_at) VALUES (?, 'big-ship', 2, ?, ?, 'x')");
  for (let index = 0; index < 60; index += 1) insert.run(`shown-${index}`, 1, `멤버${String(index).padStart(2, '0')}`);
  for (let index = 0; index < 7; index += 1) insert.run(`hidden-${index}`, 0, null);
  const member = await call(roster, env, get(`${ROSTER}?ship=big-ship`, await memberCookie(BOB, env)));
  assert.equal(member.data.owners, 67);
  assert.equal(member.data.units, 134);
  assert.equal(member.data.names.length, 50);
  assert.equal(member.data.names[0], '멤버00');
  assert.equal(member.data.namedCount, 60);
  assert.equal(member.data.hiddenCount, 7);
  // 함대 집계의 함선 종류 수도 SQL에서 센다.
  assert.deepEqual((await call(roster, env, get(ROSTER))).data.totals, { members: 67, units: 134, types: 1 });
});

test('작전 배치: 없는 일정·비공개 일정, 일정이 지워지면 배치도 지워진다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  await call(mine, env, send(ME, 'PUT', alice, { items: [{ ship: 'c2-hercules' }] }));
  const missing = await call(eventShipsRoute, env, get('https://www.volt-fleet.com/api/events/nope/ships'), { id: 'nope' });
  assert.equal(missing.status, 200);
  assert.equal(missing.data.found, false);
  assert.equal((await eventShipsRoute({ env, request: send('https://www.volt-fleet.com/api/events/event-draft/ships', 'PUT', alice, { items: [{ ship: 'c2-hercules' }] }), params: { id: 'event-draft' } })).status, 404);
  assert.equal((await eventShipsRoute({ env, request: get('https://www.volt-fleet.com/api/events/x/ships'), params: { id: 'a/b' } })).status, 404);
  await call(eventShipsRoute, env, send(EVENT_URL, 'PUT', alice, { items: [{ ship: 'c2-hercules' }] }), { id: EVENT });
  env.DB.sqlite.prepare('DELETE FROM events WHERE id = ?').run(EVENT);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM event_ship_assignments').first()).n, 0);
});

test('보유 함선·작전 배치: 테이블이 아직 없으면 조회는 available:false, 쓰기는 503 + 안내 코드', async () => {
  const db = createSqliteDb(); // 0021을 적용하지 않은 운영 D1과 같은 상태
  db.sqlite.exec('CREATE TABLE events (id TEXT PRIMARY KEY, title TEXT, published INTEGER DEFAULT 1)');
  db.sqlite.prepare("INSERT INTO events (id, title) VALUES (?, 'x')").run(EVENT);
  const env = freshEnv(db);
  const cookie = await memberCookie(ALICE, env);
  const listed = await call(mine, env, get(ME, cookie));
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.data, { available: false, code: 'fleet_roster_unavailable', account: ALICE.sub, items: [] });
  for (const request of [send(ME, 'PUT', cookie, { items: [] }), send(ME, 'POST', cookie, { ship: 'x' }), del(ME, cookie)]) {
    const response = await call(mine, env, request);
    assert.equal(response.status, 503);
    assert.equal(response.data.code, 'fleet_roster_unavailable');
  }
  const aggregate = await call(roster, env, get(ROSTER));
  assert.equal(aggregate.status, 200);
  assert.equal(aggregate.data.available, false);
  const lookup = await call(roster, env, get(`${ROSTER}?ship=c2-hercules`, cookie));
  assert.equal(lookup.status, 200);
  assert.equal(lookup.data.available, false);
  assert.equal(lookup.data.code, 'fleet_roster_unavailable');
  const summary = await call(eventShipsRoute, env, get(EVENT_URL, cookie), { id: EVENT });
  assert.equal(summary.status, 200);
  assert.equal(summary.data.available, false);
  assert.equal((await eventShipsRoute({ env, request: send(EVENT_URL, 'PUT', cookie, { items: [] }), params: { id: EVENT } })).status, 503);
  assert.equal((await eventShipsRoute({ env, request: del(EVENT_URL, cookie), params: { id: EVENT } })).status, 503);
});

test('보유 함선: 쓰기 요청 속도 제한(분당 30회)과 다른 사이트에서 보낸 쓰기 차단, 허용하지 않는 메서드', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  const statuses = [];
  for (let index = 0; index < 31; index += 1) statuses.push((await mine({ env, request: send(ME, 'POST', cookie, { ship: 'c2-hercules', units: (index % 5) + 1 }) })).status);
  assert.equal(statuses.filter((status) => status === 200).length, 30);
  assert.equal(statuses.at(-1), 429);

  const fresh = freshEnv();
  const other = await memberCookie(BOB, fresh);
  const request = new Request(ME, { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: other, Origin: 'https://evil.example' }, body: JSON.stringify({ items: [{ ship: 'x' }] }) });
  assert.equal((await middleware({ request, env: fresh, next: () => mine({ env: fresh, request }) })).status, 403);
  assert.equal((await fresh.DB.prepare('SELECT count(*) AS n FROM member_ships').first()).n, 0);
  assert.equal((await mine({ env: fresh, request: send(ME, 'PATCH', other, {}) })).status, 405);
  assert.equal((await roster({ env: fresh, request: send(ROSTER, 'POST', other, {}) })).status, 405);
  assert.equal((await eventShipsRoute({ env: fresh, request: send(EVENT_URL, 'POST', other, {}), params: { id: EVENT } })).status, 405);
});
