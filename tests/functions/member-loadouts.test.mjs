// wave2a:account-save — /api/me/loadouts (계정 로드아웃 저장) 검증.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { onRequest as collection } from '../../functions/api/me/loadouts/index.js';
import { onRequest as single } from '../../functions/api/me/loadouts/[id].js';
import { onRequest as importRoute } from '../../functions/api/me/loadouts/import.js';
import { onRequest as middleware } from '../../functions/_middleware.js';
import { MEMBER_LOADOUT_LIMIT, MAX_PAYLOAD_LENGTH } from '../../functions/_shared/member-loadouts.js';
import { createSqliteDb } from './sqlite-d1.mjs';
import { TEST_ENV, jsonRequest, memberCookie } from './helpers.mjs';

const BASE = 'https://www.volt-fleet.com/api/me/loadouts';
// 계정 저장은 함대 Discord 커뮤니티 멤버 역할(공개 role ID)이 있어야 한다.
const COMMUNITY = '1150059971887771718';
const ALICE = { sub: 'member-alice', username: 'alice', roles: ['member', COMMUNITY] };
const BOB = { sub: 'member-bob', username: 'bob', roles: ['member', COMMUNITY] };
const NO_COMMUNITY = { sub: 'member-carol', username: 'carol', roles: ['member'] };
const GUEST_NO_ROLE = { sub: 'no-role', username: 'outsider', roles: [] };
const BUILD = { name: '헌팅 구성', ship: 'aegs_gladius', overrides: { 'hardpoint_weapon_left': 'BEHR_LaserCannon_S2', 'hardpoint_shield': '' }, off: { hardpoint_radar: true }, operation: { power: { weapons: 4 }, activeModules: {} } };

function migratedDb() {
  const db = createSqliteDb();
  for (const file of readdirSync(new URL('../../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort()) {
    db.sqlite.exec(readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8'));
  }
  return db;
}
const freshEnv = (db = migratedDb()) => ({ ...TEST_ENV, DB: db });
const get = (cookie) => new Request(BASE, { headers: cookie ? { Cookie: cookie } : {} });
const post = (cookie, body) => jsonRequest(BASE, { method: 'POST', cookie, body });
const put = (id, cookie, body) => jsonRequest(`${BASE}/${id}`, { method: 'PUT', cookie, body });
const del = (id, cookie) => new Request(`${BASE}/${id}`, { method: 'DELETE', headers: { Cookie: cookie } });

async function save(env, cookie, body = BUILD) {
  const response = await collection({ env, request: post(cookie, body) });
  return { status: response.status, data: await response.json() };
}

test('계정 로드아웃: 비로그인 401, 역할 없는 계정·커뮤니티 멤버 역할 없는 계정 403 (조회·저장·수정·삭제·가져오기)', async () => {
  const env = freshEnv();
  const noRole = await memberCookie(GUEST_NO_ROLE, env);
  const noCommunity = await memberCookie(NO_COMMUNITY, env);
  const id = 'loadout-00000000-0000-0000-0000-000000000000';
  for (const [cookie, status] of [['', 401], [noRole, 403], [noCommunity, 403]]) {
    assert.equal((await collection({ env, request: get(cookie) })).status, status);
    assert.equal((await collection({ env, request: post(cookie, BUILD) })).status, status);
    assert.equal((await single({ env, request: put(id, cookie, { name: 'x' }), params: { id } })).status, status);
    assert.equal((await single({ env, request: new Request(`${BASE}/${id}`, { method: 'DELETE', headers: cookie ? { Cookie: cookie } : {} }), params: { id } })).status, status);
    assert.equal((await importRoute({ env, request: jsonRequest(`${BASE}/import`, { cookie, body: { items: [BUILD] } }) })).status, status);
  }
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_loadouts').first()).n, 0);
});

test('계정 로드아웃: 저장 → 목록 → 같은 이름 덮어쓰기 → 이름 변경 → 삭제', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  const first = await save(env, cookie);
  assert.equal(first.status, 200);
  assert.equal(first.data.created, true);
  assert.match(first.data.item.id, /^loadout-/);
  assert.deepEqual(first.data.item.payload.off, { hardpoint_radar: true });

  const listed = await (await collection({ env, request: get(cookie) })).json();
  assert.equal(listed.available, true);
  assert.equal(listed.account, ALICE.sub);
  assert.equal(listed.limit, MEMBER_LOADOUT_LIMIT);
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].ship, 'aegs_gladius');
  assert.deepEqual(listed.items[0].payload.overrides, BUILD.overrides);

  const again = await save(env, cookie, { ...BUILD, overrides: { hardpoint_weapon_left: 'OTHER_S2' } });
  assert.equal(again.status, 200);
  assert.equal(again.data.created, false);
  assert.equal(again.data.item.id, first.data.item.id, 'same ship + name overwrites the same row');
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_loadouts').first()).n, 1);

  const renamed = await single({ env, request: put(first.data.item.id, cookie, { name: '  새 이름  ' }), params: { id: first.data.item.id } });
  assert.equal(renamed.status, 200);
  const renamedItem = (await renamed.json()).item;
  assert.equal(renamedItem.name, '새 이름');
  assert.deepEqual(renamedItem.payload.overrides, { hardpoint_weapon_left: 'OTHER_S2' });

  const removed = await single({ env, request: del(first.data.item.id, cookie), params: { id: first.data.item.id } });
  assert.equal(removed.status, 200);
  assert.equal((await (await collection({ env, request: get(cookie) })).json()).items.length, 0);
});

test('계정 로드아웃: 다른 멤버의 항목은 보이지 않고 수정·삭제도 404', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const { data } = await save(env, alice);
  const id = data.item.id;
  assert.equal((await (await collection({ env, request: get(bob) })).json()).items.length, 0);
  assert.equal((await single({ env, request: put(id, bob, { name: '가로채기' }), params: { id } })).status, 404);
  assert.equal((await single({ env, request: del(id, bob), params: { id } })).status, 404);
  const row = await env.DB.prepare('SELECT name, user_sub FROM member_loadouts WHERE id = ?').bind(id).first();
  assert.deepEqual({ ...row }, { name: BUILD.name, user_sub: ALICE.sub });
  // 본문에 다른 소유자를 적어도 무시된다(소유자는 세션에서만 정한다).
  await save(env, bob, { ...BUILD, user_sub: ALICE.sub, owner: ALICE.sub });
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_loadouts WHERE user_sub = ?').bind(BOB.sub).first()).n, 1);
  // 형식이 틀린 id는 DB를 거치지 않고 404.
  assert.equal((await single({ env, request: del('../x', alice), params: { id: '../x' } })).status, 404);
});

test('계정 로드아웃: 입력 검사와 크기 상한', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  for (const body of [{ ...BUILD, name: '' }, { ...BUILD, name: 'x'.repeat(41) }, { ...BUILD, name: 'a\nb' }, { ...BUILD, ship: '../etc' }, { ...BUILD, ship: '' },
    { ...BUILD, overrides: [] }, { ...BUILD, overrides: { a: 5 } }, { ...BUILD, operation: { power: { weapons: -1 } } }, { ...BUILD, operation: 'x' }]) {
    const response = await collection({ env, request: post(cookie, body) });
    assert.equal(response.status, 422, JSON.stringify(body).slice(0, 80));
  }
  const broken = new Request(BASE, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{"name":' });
  assert.equal((await collection({ env, request: broken })).status, 400);
  const plain = new Request(BASE, { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: cookie }, body: JSON.stringify(BUILD) });
  assert.equal((await collection({ env, request: plain })).status, 415);
  // 저장 내용 상한(16,384자)을 넘으면 413.
  const big = Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`hardpoint_${index}_${'p'.repeat(40)}`, `ITEM_${'x'.repeat(60)}`]));
  assert.ok(JSON.stringify(big).length > MAX_PAYLOAD_LENGTH);
  assert.equal((await collection({ env, request: post(cookie, { ...BUILD, overrides: big }) })).status, 413);
  // 요청 본문 자체가 너무 크면 해석하지 않고 413.
  assert.equal((await collection({ env, request: post(cookie, { ...BUILD, filler: 'z'.repeat(25000) }) })).status, 413);
  // 알 수 없는 off 값은 버리고 저장한다.
  const kept = await save(env, cookie, { ...BUILD, off: { a: true, b: 'yes' } });
  assert.deepEqual(kept.data.item.payload.off, { a: true });
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_loadouts').first()).n, 1);
});

test('계정 로드아웃: 멤버당 50개 상한, 덮어쓰기는 상한에서도 허용', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  const insert = env.DB.sqlite.prepare('INSERT INTO member_loadouts (id,user_sub,name,ship_id,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)');
  for (let index = 0; index < MEMBER_LOADOUT_LIMIT; index += 1) insert.run(`loadout-seed-${index}`, ALICE.sub, `구성 ${index}`, 'aegs_gladius', '{}', '2026-01-01', '2026-01-01');
  const over = await save(env, cookie, { ...BUILD, name: '새 구성' });
  assert.equal(over.status, 409);
  assert.equal(over.data.code, 'limit');
  const overwrite = await save(env, cookie, { ...BUILD, name: '구성 3' });
  assert.equal(overwrite.status, 200);
  assert.equal(overwrite.data.created, false);
  // 다른 멤버는 영향이 없다.
  const bob = await memberCookie(BOB, env);
  assert.equal((await save(env, bob)).status, 200);
});

test('계정 로드아웃: 이름 변경 충돌은 409', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  await save(env, cookie, { ...BUILD, name: 'A' });
  const { data } = await save(env, cookie, { ...BUILD, name: 'B' });
  const response = await single({ env, request: put(data.item.id, cookie, { name: 'A' }), params: { id: data.item.id } });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'name_taken');
  assert.equal((await single({ env, request: put(data.item.id, cookie, {}), params: { id: data.item.id } })).status, 422);
});

test('계정 로드아웃: 브라우저 사본 가져오기 — 중복은 덮어쓰지 않고, 잘못된 항목은 건너뛰고, 상한을 지킨다', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  await save(env, cookie, { ...BUILD, name: '이미 있음', overrides: { keep: 'ACCOUNT' } });
  const items = [
    { ...BUILD, name: '이미 있음', overrides: { keep: 'BROWSER' } },
    { ...BUILD, name: '새것 1' },
    { ...BUILD, name: '새것 1' },
    { ...BUILD, name: '새것 2', ship: 'anvl_arrow' },
    { ...BUILD, name: '', ship: 'x' },
    'not-an-object'
  ];
  const response = await importRoute({ env, request: jsonRequest(`${BASE}/import`, { cookie, body: { items } }) });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual({ imported: data.imported, duplicates: data.duplicates, invalid: data.invalid, overLimit: data.overLimit }, { imported: 2, duplicates: 1, invalid: 2, overLimit: 0 });
  assert.equal(data.items.length, 3);
  assert.deepEqual(data.items.find((item) => item.name === '이미 있음').payload.overrides, { keep: 'ACCOUNT' });
  // 한 번에 10개까지.
  const many = Array.from({ length: 11 }, (_, index) => ({ ...BUILD, name: `n${index}` }));
  assert.equal((await importRoute({ env, request: jsonRequest(`${BASE}/import`, { cookie, body: { items: many } }) })).status, 413);
  // 상한 근처에서는 남은 자리만큼만 들어간다.
  const insert = env.DB.sqlite.prepare('INSERT INTO member_loadouts (id,user_sub,name,ship_id,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)');
  for (let index = 0; index < MEMBER_LOADOUT_LIMIT - 4; index += 1) insert.run(`loadout-fill-${index}`, ALICE.sub, `채움 ${index}`, 'aegs_gladius', '{}', '2026-01-01', '2026-01-01');
  const near = await (await importRoute({ env, request: jsonRequest(`${BASE}/import`, { cookie, body: { items: many.slice(0, 5) } }) })).json();
  assert.equal(near.imported, 1);
  assert.equal(near.overLimit, 4);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_loadouts WHERE user_sub = ?').bind(ALICE.sub).first()).n, MEMBER_LOADOUT_LIMIT);
});

test('계정 로드아웃: 테이블이 아직 없으면 조회는 available:false, 쓰기는 503 + 안내 코드', async () => {
  const env = freshEnv(createSqliteDb()); // 0020을 적용하지 않은 운영 D1과 같은 상태
  const cookie = await memberCookie(ALICE, env);
  const listed = await collection({ env, request: get(cookie) });
  assert.equal(listed.status, 200);
  assert.deepEqual(await listed.json(), { available: false, code: 'account_loadouts_unavailable', account: ALICE.sub, items: [] });
  const saved = await collection({ env, request: post(cookie, BUILD) });
  assert.equal(saved.status, 503);
  assert.equal((await saved.json()).code, 'account_loadouts_unavailable');
  const id = 'loadout-00000000-0000-0000-0000-000000000000';
  assert.equal((await single({ env, request: put(id, cookie, { name: 'x' }), params: { id } })).status, 503);
  assert.equal((await single({ env, request: del(id, cookie), params: { id } })).status, 503);
  assert.equal((await importRoute({ env, request: jsonRequest(`${BASE}/import`, { cookie, body: { items: [BUILD] } }) })).status, 503);
});

test('계정 로드아웃: 쓰기 요청 속도 제한(분당 30회)', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  const statuses = [];
  for (let index = 0; index < 31; index += 1) statuses.push((await collection({ env, request: post(cookie, { ...BUILD, name: `r${index % 3}` }) })).status);
  assert.equal(statuses.filter((status) => status === 200).length, 30);
  assert.equal(statuses.at(-1), 429);
});

test('계정 로드아웃: 다른 사이트에서 보낸 쓰기 요청은 미들웨어가 막는다', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  const request = new Request(BASE, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://evil.example' }, body: JSON.stringify(BUILD) });
  const response = await middleware({ request, env, next: () => collection({ env, request }) });
  assert.equal(response.status, 403);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM member_loadouts').first()).n, 0);
});

test('계정 로드아웃: 허용하지 않는 메서드는 405', async () => {
  const env = freshEnv();
  const cookie = await memberCookie(ALICE, env);
  assert.equal((await collection({ env, request: jsonRequest(BASE, { method: 'DELETE', cookie }) })).status, 405);
  assert.equal((await importRoute({ env, request: new Request(`${BASE}/import`, { headers: { Cookie: cookie } }) })).status, 405);
});
