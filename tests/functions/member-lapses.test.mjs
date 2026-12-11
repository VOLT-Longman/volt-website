// 역할 잃은 회원 가리기(member_role_lapses, 0025)와 내 자료 정리(/api/me/data) 검증.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { onRequest as builds } from '../../functions/api/builds/index.js';
import { onRequest as buildDetail } from '../../functions/api/builds/[id].js';
import { onRequest as voteRoute } from '../../functions/api/builds/[id]/vote.js';
import { onRequest as commentsRoute } from '../../functions/api/builds/[id]/comments/index.js';
import { onRequest as roster } from '../../functions/api/fleet/roster.js';
import { onRequest as eventShipsRoute } from '../../functions/api/events/[id]/ships.js';
import { onRequest as rsvpRoute } from '../../functions/api/events/[id]/rsvp.js';
import { onRequest as myData } from '../../functions/api/me/data.js';
import { onRequest as myShips } from '../../functions/api/me/ships.js';
import { createSqliteDb } from './sqlite-d1.mjs';
import { TEST_ENV, jsonRequest, memberCookie } from './helpers.mjs';

const COMMUNITY = '1150059971887771718';
const FLEET = '1120508650520330310';
const ALICE = { sub: 'member-alice', username: 'alice', display_name: '앨리스', roles: ['member', COMMUNITY] };
const BOB = { sub: 'member-bob', username: 'bob', display_name: '밥', roles: ['member', COMMUNITY] };
const EVENT = 'event-op-1';
const BUILD = {
  title: '글라디우스 근접전', description: '', purpose: 'combat', ship: 'aegs_gladius', gameBuild: '4.10.201.48085', showName: true,
  overrides: { hardpoint_weapon_left: 'BEHR_LaserCannon_S2' }, off: {}, operation: { power: {}, activeModules: {} },
};

function migratedDb(skip = []) {
  const db = createSqliteDb();
  for (const file of readdirSync(new URL('../../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql') && !skip.some((prefix) => name.startsWith(prefix))).sort()) {
    db.sqlite.exec(readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8'));
  }
  db.sqlite.prepare("INSERT INTO events (id, title, published) VALUES (?, '테스트 작전', 1)").run(EVENT);
  return db;
}
const freshEnv = (db = migratedDb()) => ({ ...TEST_ENV, DB: db });
const get = (url, cookie) => new Request(url, { headers: cookie ? { Cookie: cookie } : {} });
const del = (url, cookie) => new Request(url, { method: 'DELETE', headers: cookie ? { Cookie: cookie } : {} });
const call = async (handler, env, request, params) => { const response = await handler({ env, request, params }); return { status: response.status, data: await response.json() }; };
const lapsed = async (env, sub) => Boolean(await env.DB.prepare('SELECT 1 AS found FROM member_role_lapses WHERE user_sub = ?').bind(sub).first());

// 앨리스의 공개 자료: 공유 빌드(이름 표시), 함대 보유 함선(이름 공개), 작전 배치, 참가 표시, 밥의 빌드에 단 댓글(이름 표시).
async function seed(env) {
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const aliceBuild = (await call(builds, env, jsonRequest('https://volt.ceo/api/builds', { cookie: alice, body: BUILD }))).data.item.id;
  const bobBuild = (await call(builds, env, jsonRequest('https://volt.ceo/api/builds', { cookie: bob, body: { ...BUILD, title: '밥의 빌드' } }))).data.item.id;
  const now = new Date().toISOString();
  for (const [sub, name] of [[ALICE.sub, '앨리스'], [BOB.sub, '밥']]) {
    env.DB.sqlite.prepare('INSERT INTO member_ships (user_sub, ship_id, units, show_name, display_name, updated_at) VALUES (?, ?, 1, 1, ?, ?)').run(sub, 'c2-hercules', name, now);
    env.DB.sqlite.prepare('INSERT INTO event_ship_assignments (event_id, user_sub, ship_id, role, show_name, display_name, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(EVENT, sub, 'c2-hercules', '화물', name, now);
    env.DB.sqlite.prepare("INSERT INTO event_rsvps (id, event_id, user_sub, display_name, status, created_at, updated_at) VALUES (?, ?, ?, ?, '참가', ?, ?)").run(`rsvp-${sub}`, EVENT, sub, name, now, now);
  }
  const comment = await call(commentsRoute, env, jsonRequest(`https://volt.ceo/api/builds/${bobBuild}/comments`, { cookie: alice, body: { body: '좋은 구성', showName: true } }), { id: bobBuild });
  assert.equal(comment.status, 201);
  return { alice, bob, aliceBuild, bobBuild };
}

// 밥(커뮤니티 멤버)이 보는 앨리스의 흔적.
async function whatBobSees(env, { bob, aliceBuild, bobBuild }) {
  const list = (await call(builds, env, get('https://volt.ceo/api/builds', bob))).data;
  const fleet = (await call(roster, env, get('https://volt.ceo/api/fleet/roster', bob))).data;
  const owners = (await call(roster, env, get('https://volt.ceo/api/fleet/roster?ship=c2-hercules', bob))).data;
  const event = (await call(eventShipsRoute, env, get(`https://volt.ceo/api/events/${EVENT}/ships`, bob), { id: EVENT })).data;
  const rsvp = (await call(rsvpRoute, env, get(`https://volt.ceo/api/events/${EVENT}/rsvp`, bob), { id: EVENT })).data;
  const comments = (await call(commentsRoute, env, get(`https://volt.ceo/api/builds/${bobBuild}/comments`, bob), { id: bobBuild })).data;
  return {
    listed: list.items.some((item) => item.id === aliceBuild),
    facet: list.ships.find((entry) => entry.ship === 'aegs_gladius')?.count,
    detail: (await buildDetail({ env, request: get(`https://volt.ceo/api/builds/${aliceBuild}`, bob), params: { id: aliceBuild } })).status,
    fleetMembers: fleet.totals.members,
    fleetNames: fleet.items.find((item) => item.ship === 'c2-hercules')?.names,
    owners: owners.owners,
    ownerNames: owners.names,
    eventMembers: event.totals.members,
    eventNames: event.byShip[0]?.names,
    going: rsvp.counts['참가'],
    commentAuthor: comments.comments[0]?.author ?? null,
    commentCount: comments.comments.length,
  };
}

const VISIBLE = { listed: true, facet: 2, detail: 200, fleetMembers: 2, fleetNames: ['밥', '앨리스'], owners: 2, ownerNames: ['밥', '앨리스'], eventMembers: 2, eventNames: ['앨리스', '밥'], going: 2, commentAuthor: '앨리스', commentCount: 1 };
const HIDDEN = { listed: false, facet: 1, detail: 404, fleetMembers: 1, fleetNames: ['밥'], owners: 1, ownerNames: ['밥'], eventMembers: 1, eventNames: ['밥'], going: 1, commentAuthor: null, commentCount: 1 };

test('역할 잃은 회원: 로그인에서 역할이 모두 없으면 다른 사람에게서 빌드·함선·배치·참가 수·댓글 이름이 빠지고, 역할을 되찾으면 그대로 돌아온다', async () => {
  const env = freshEnv();
  const seeded = await seed(env);
  assert.deepEqual(await whatBobSees(env, seeded), VISIBLE);

  await memberCookie({ ...ALICE, roles: [] }, env);
  assert.equal(await lapsed(env, ALICE.sub), true);
  assert.deepEqual(await whatBobSees(env, seeded), HIDDEN);
  // 숨겨진 빌드와 같이 추천도 받지 않는다. 자료는 지우지 않는다.
  assert.equal((await voteRoute({ env, request: jsonRequest(`https://volt.ceo/api/builds/${seeded.aliceBuild}/vote`, { cookie: seeded.bob, body: {} }), params: { id: seeded.aliceBuild } })).status, 404);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM shared_builds WHERE user_sub = ?').bind(ALICE.sub).first()).n, 1);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_ships WHERE user_sub = ?').bind(ALICE.sub).first()).n, 1);
  // 손님 목록에서도 빠진다.
  const guest = (await call(builds, env, get('https://volt.ceo/api/builds'))).data;
  assert.equal(guest.items.some((item) => item.id === seeded.aliceBuild), false);

  // 함대원 역할만 있어도 회원으로 본다.
  await memberCookie({ ...ALICE, roles: [FLEET] }, env);
  assert.equal(await lapsed(env, ALICE.sub), false);
  assert.deepEqual(await whatBobSees(env, seeded), VISIBLE);
});

test('역할 잃은 회원: 역할 다시 확인에서 서버를 나간 것(404)이 확인되면 가리고, Discord 오류(503)면 기록을 바꾸지 않는다', async (t) => {
  const env = freshEnv();
  const seeded = await seed(env);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const expireCheck = () => env.DB.prepare('UPDATE security_sessions SET checked_at = ? WHERE user_sub = ?').bind(Date.now() - 301000, ALICE.sub).run();
  const asAlice = () => myShips({ env, request: get('https://volt.ceo/api/me/ships', seeded.alice) });

  await expireCheck(); globalThis.fetch = async () => new Response('', { status: 503 });
  assert.equal((await asAlice()).status, 503);
  assert.equal(await lapsed(env, ALICE.sub), false);

  await expireCheck(); globalThis.fetch = async () => new Response('', { status: 404 });
  assert.equal((await asAlice()).status, 403);
  assert.equal(await lapsed(env, ALICE.sub), true);
  globalThis.fetch = originalFetch;
  assert.deepEqual(await whatBobSees(env, seeded), HIDDEN);

  await expireCheck(); globalThis.fetch = async () => Response.json({ roles: [COMMUNITY] });
  assert.equal((await asAlice()).status, 200);
  assert.equal(await lapsed(env, ALICE.sub), false);
  globalThis.fetch = originalFetch;
  assert.deepEqual(await whatBobSees(env, seeded), VISIBLE);
});

test('역할 잃은 회원: 0025를 아직 적용하지 않았으면 역할 없는 로그인도 오류 없이 예전과 똑같이 보인다', async () => {
  const env = freshEnv(migratedDb(['0025']));
  const seeded = await seed(env);
  await memberCookie({ ...ALICE, roles: [] }, env);
  assert.deepEqual(await whatBobSees(env, seeded), VISIBLE);
  const mine = await call(myData, env, get('https://volt.ceo/api/me/data', seeded.alice));
  assert.equal(mine.status, 200);
  assert.equal(mine.data.hidden, false);
});

test('내 자료: 손님 401, 역할 없는 계정도 자기 자료 수를 보고 종류별로 지운다(다른 사람 자료는 그대로)', async () => {
  const env = freshEnv();
  await seed(env);
  assert.equal((await myData({ env, request: get('https://volt.ceo/api/me/data') })).status, 401);
  const roleless = await memberCookie({ ...ALICE, roles: [] }, env);

  let result = await call(myData, env, get('https://volt.ceo/api/me/data', roleless));
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { kinds: { ships: 1, builds: 1, loadouts: 0, comments: 1, votes: 0, rsvps: 1, preferences: 0 }, hidden: true });

  assert.equal((await myData({ env, request: del('https://volt.ceo/api/me/data?kind=everything', roleless) })).status, 422);
  assert.equal((await myData({ env, request: del('https://volt.ceo/api/me/data', roleless) })).status, 422);
  assert.equal((await myData({ env, request: jsonRequest('https://volt.ceo/api/me/data', { cookie: roleless, body: {} }) })).status, 405);

  for (const kind of ['ships', 'builds', 'comments', 'rsvps']) {
    result = await call(myData, env, del(`https://volt.ceo/api/me/data?kind=${kind}`, roleless));
    assert.equal(result.status, 200, kind);
    assert.equal(result.data.removed, 1, kind);
    assert.equal(result.data.kinds[kind], 0, kind);
  }
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM event_ship_assignments WHERE user_sub = ?').bind(ALICE.sub).first()).n, 0);
  // 밥의 자료는 그대로다.
  for (const table of ['shared_builds', 'member_ships', 'event_ship_assignments', 'event_rsvps']) {
    assert.equal((await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_sub = ?`).bind(BOB.sub).first()).n, 1, table);
  }
});

test('내 자료: 빌드를 지우면 그 빌드에 달린 다른 사람의 댓글·추천도 함께 지워진다', async () => {
  const env = freshEnv();
  const seeded = await seed(env);
  await call(commentsRoute, env, jsonRequest(`https://volt.ceo/api/builds/${seeded.aliceBuild}/comments`, { cookie: seeded.bob, body: { body: '멋져요' } }), { id: seeded.aliceBuild });
  await voteRoute({ env, request: jsonRequest(`https://volt.ceo/api/builds/${seeded.aliceBuild}/vote`, { cookie: seeded.bob, body: {} }), params: { id: seeded.aliceBuild } });
  const result = await call(myData, env, del('https://volt.ceo/api/me/data?kind=builds', seeded.alice));
  assert.equal(result.data.removed, 1);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM build_comments WHERE build_id = ?').bind(seeded.aliceBuild).first()).n, 0);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM build_votes WHERE build_id = ?').bind(seeded.aliceBuild).first()).n, 0);
});

// 앨리스가 남긴 나머지 자료: 밥의 빌드에 누른 추천, 계정에 저장한 설정, 지워진 일정의 참가 표시 보관 사본. 밥에게도 같은 것을 하나씩 둔다.
async function seedRest(env, { alice, bob, aliceBuild, bobBuild }) {
  for (const [cookie, id] of [[alice, bobBuild], [bob, aliceBuild]]) {
    assert.equal((await voteRoute({ env, request: jsonRequest(`https://volt.ceo/api/builds/${id}/vote`, { cookie, body: {} }), params: { id } })).status, 200);
  }
  const now = new Date().toISOString();
  for (const sub of [ALICE.sub, BOB.sub]) {
    env.DB.sqlite.prepare("INSERT INTO user_preferences (user_sub, favorites_json, planner_json, updated_at) VALUES (?, '[\"c2-hercules\"]', '{}', ?)").run(sub, now);
    env.DB.sqlite.prepare("INSERT INTO event_rsvps_orphan_backup (id, event_id, user_sub, display_name, status, created_at, updated_at, backed_up_at) VALUES (?, 'event-gone', ?, '이름', '참가', ?, ?, ?)").run(`old-${sub}`, sub, now, now, now);
  }
}
const rowsOf = async (env, table, sub) => (await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_sub = ?`).bind(sub).first()).n;

test('내 자료: 내가 누른 추천·계정에 저장한 설정·지워진 일정의 참가 표시 사본도 세고 지운다(다른 사람 것은 그대로)', async () => {
  const env = freshEnv();
  const seeded = await seed(env);
  await seedRest(env, seeded);
  let result = await call(myData, env, get('https://volt.ceo/api/me/data', seeded.alice));
  assert.deepEqual(result.data.kinds, { ships: 1, builds: 1, loadouts: 0, comments: 1, votes: 1, rsvps: 2, preferences: 1 });

  for (const [kind, removed, tables] of [['votes', 1, ['build_votes']], ['preferences', 1, ['user_preferences']], ['rsvps', 2, ['event_rsvps', 'event_rsvps_orphan_backup']]]) {
    result = await call(myData, env, del(`https://volt.ceo/api/me/data?kind=${kind}`, seeded.alice));
    assert.equal(result.status, 200, kind);
    assert.equal(result.data.removed, removed, kind);
    assert.equal(result.data.kinds[kind], 0, kind);
    for (const table of tables) {
      assert.equal(await rowsOf(env, table, ALICE.sub), 0, table);
      assert.equal(await rowsOf(env, table, BOB.sub), 1, table);
    }
  }
  // 한 종류를 지워도 로그인은 그대로다.
  assert.equal(result.data.signedOut, undefined);
  assert.equal((await myData({ env, request: get('https://volt.ceo/api/me/data', seeded.alice) })).status, 200);
});

test('내 자료: kind=all 은 내 자료와 계정 기록을 모두 지우고 모든 로그인을 끊는다(다른 사람 것은 그대로)', async () => {
  const env = freshEnv();
  const seeded = await seed(env);
  await seedRest(env, seeded);
  // 다른 기기의 로그인 하나 더, 그리고 역할 없음이 확인된 로그인(가려짐 기록이 생긴다).
  const otherDevice = await memberCookie(ALICE, env);
  const roleless = await memberCookie({ ...ALICE, roles: [] }, env);
  assert.equal(await lapsed(env, ALICE.sub), true);
  assert.equal(await rowsOf(env, 'security_sessions', ALICE.sub), 3);

  assert.equal((await myData({ env, request: del('https://volt.ceo/api/me/data?kind=all') })).status, 401);
  const response = await myData({ env, request: del('https://volt.ceo/api/me/data?kind=all', roleless) });
  assert.equal(response.status, 200);
  // 로그인 쿠키(새 이름과 이전 이름 모두)를 지우는 머리말이 붙는다.
  const cleared = response.headers.getSetCookie();
  assert.ok(cleared.length >= 1);
  for (const cookie of cleared) assert.match(cookie, /volt_user_session=; .*Max-Age=0/);
  const data = await response.json();
  // 빌드 1 + 함선 1 + 댓글 1 + 추천 1 + 참가 표시 2(사본 포함) + 설정 1. 작전 배치는 함선과 함께 지워지고 따로 세지 않는다.
  assert.deepEqual(data, { kind: 'all', removed: 7, signedOut: true, kinds: { ships: 0, builds: 0, loadouts: 0, comments: 0, votes: 0, rsvps: 0, preferences: 0 }, hidden: false });

  const memberTables = ['shared_builds', 'member_ships', 'event_ship_assignments', 'member_loadouts', 'build_comments', 'build_votes', 'event_rsvps', 'event_rsvps_orphan_backup', 'user_preferences'];
  for (const table of [...memberTables, 'member_role_lapses', 'security_sessions']) assert.equal(await rowsOf(env, table, ALICE.sub), 0, table);
  // 쓰던 쿠키는 어느 기기에서도 더는 통하지 않는다.
  for (const cookie of [seeded.alice, otherDevice, roleless]) assert.equal((await myData({ env, request: get('https://volt.ceo/api/me/data', cookie) })).status, 401);
  // 밥의 자료와 로그인은 그대로다(앨리스의 빌드에 눌렀던 추천만 그 빌드와 함께 사라진다).
  for (const table of ['shared_builds', 'member_ships', 'event_ship_assignments', 'event_rsvps', 'event_rsvps_orphan_backup', 'user_preferences', 'security_sessions']) {
    assert.equal(await rowsOf(env, table, BOB.sub), 1, table);
  }
  assert.equal((await myData({ env, request: get('https://volt.ceo/api/me/data', seeded.bob) })).status, 200);
});

test('내 자료: 표가 아직 없어도(0023·0025 미적용) 수는 0으로 보고 kind=all 이 끝까지 지운다', async () => {
  const env = freshEnv(migratedDb(['0023', '0025']));
  const alice = await memberCookie(ALICE, env);
  env.DB.sqlite.prepare("INSERT INTO user_preferences (user_sub, favorites_json, planner_json, updated_at) VALUES (?, '[]', '{}', 'now')").run(ALICE.sub);
  assert.equal((await call(myData, env, get('https://volt.ceo/api/me/data', alice))).data.kinds.votes, 0);
  assert.equal((await call(myData, env, del('https://volt.ceo/api/me/data?kind=votes', alice))).data.removed, 0);
  const result = await call(myData, env, del('https://volt.ceo/api/me/data?kind=all', alice));
  assert.equal(result.status, 200);
  assert.equal(result.data.removed, 1);
  assert.equal(await rowsOf(env, 'security_sessions', ALICE.sub), 0);
});

test('역할 잃은 회원: 본인은 로그인하면 자기 빌드 상세와 댓글을 그대로 본다(다른 사람에게만 가려진다)', async () => {
  const env = freshEnv();
  const seeded = await seed(env);
  const roleless = await memberCookie({ ...ALICE, roles: [] }, env);
  assert.equal((await buildDetail({ env, request: get(`https://volt.ceo/api/builds/${seeded.aliceBuild}`, roleless), params: { id: seeded.aliceBuild } })).status, 200);
  assert.equal((await commentsRoute({ env, request: get(`https://volt.ceo/api/builds/${seeded.aliceBuild}/comments`, roleless), params: { id: seeded.aliceBuild } })).status, 200);
  assert.equal((await buildDetail({ env, request: get(`https://volt.ceo/api/builds/${seeded.aliceBuild}`), params: { id: seeded.aliceBuild } })).status, 404);
});

test('역할 잃은 회원: 다른 로그인이 더 늦게 역할을 확인했으면 느리게 도착한 옛 결과가 기록을 바꾸지 않는다', async () => {
  const { recordMembership } = await import('../../functions/_shared/member-lapses.js');
  const env = freshEnv();
  await memberCookie(ALICE, env);
  const later = Date.now() + 60000;
  await env.DB.prepare('UPDATE security_sessions SET checked_at = ? WHERE user_sub = ?').bind(later, ALICE.sub).run();
  // 더 일찍 시작한(옛) 확인이 '역할 없음'이라고 해도 가리지 않는다.
  await recordMembership(env.DB, env, ALICE.sub, [], { sid: 'old-session', checkedAt: later - 1000 });
  assert.equal(await lapsed(env, ALICE.sub), false);
  // 가장 새 확인이면 그대로 적는다.
  await recordMembership(env.DB, env, ALICE.sub, [], { sid: 'new-session', checkedAt: later + 1 });
  assert.equal(await lapsed(env, ALICE.sub), true);
  // 옛 확인이 '역할 있음'이라고 해도 새 기록을 지우지 않는다.
  await recordMembership(env.DB, env, ALICE.sub, [COMMUNITY], { sid: 'old-session', checkedAt: later - 1000 });
  assert.equal(await lapsed(env, ALICE.sub), true);
});
