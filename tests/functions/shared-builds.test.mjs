// wave2b:builds — /api/builds (빌드 모음)와 /api/admin/builds (임원진 추천·숨김) 검증.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { onRequest as collection } from '../../functions/api/builds/index.js';
import { onRequest as single } from '../../functions/api/builds/[id].js';
import { onRequest as adminCollection } from '../../functions/api/admin/builds/index.js';
import { onRequest as adminSingle } from '../../functions/api/admin/builds/[id].js';
import { onRequest as saveAccountLoadout } from '../../functions/api/me/loadouts/index.js';
import { onRequestPost as adminDiscordLogin } from '../../functions/api/admin/discord-login.js';
import { onRequest as middleware } from '../../functions/_middleware.js';
import { PAGE_SIZE, SHARED_BUILD_LIMIT } from '../../functions/_shared/shared-builds.js';
import { MAX_PAYLOAD_LENGTH } from '../../functions/_shared/member-loadouts.js';
import { createSqliteDb } from './sqlite-d1.mjs';
import { TEST_ENV, adminCookie, jsonRequest, memberCookie } from './helpers.mjs';

const BASE = 'https://volt.ceo/api/builds';
const ADMIN_BASE = 'https://volt.ceo/api/admin/builds';
const COMMUNITY = '1150059971887771718';
const ALICE = { sub: 'member-alice', username: 'alice', display_name: '앨리스', roles: ['member', COMMUNITY] };
const BOB = { sub: 'member-bob', username: 'bob', display_name: '밥', roles: ['member', COMMUNITY] };
const NO_COMMUNITY = { sub: 'member-carol', username: 'carol', roles: ['member'] };
const BUILD = {
  title: '글라디우스 근접전', description: '레이저 위주 구성\n실드 강화', purpose: 'combat', ship: 'aegs_gladius', gameBuild: '4.10.201.48085', showName: true,
  overrides: { hardpoint_weapon_left: 'BEHR_LaserCannon_S2', hardpoint_weapon_right: 'BEHR_LaserCannon_S2' }, off: { hardpoint_radar: true }, operation: { power: { weapons: 4 }, activeModules: {} },
};

function migratedDb() {
  const db = createSqliteDb();
  for (const file of readdirSync(new URL('../../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort()) {
    db.sqlite.exec(readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8'));
  }
  return db;
}
const freshEnv = (db = migratedDb()) => ({ ...TEST_ENV, DB: db });
const get = (url, cookie) => new Request(url, { headers: cookie ? { Cookie: cookie } : {} });
const post = (cookie, body) => jsonRequest(BASE, { method: 'POST', cookie, body });
const put = (id, cookie, body) => jsonRequest(`${BASE}/${id}`, { method: 'PUT', cookie, body });
const del = (id, cookie) => new Request(`${BASE}/${id}`, { method: 'DELETE', headers: cookie ? { Cookie: cookie } : {} });
const adminPut = (id, cookie, body) => jsonRequest(`${ADMIN_BASE}/${id}`, { method: 'PUT', cookie, body });
const count = async (env, where = '1 = 1') => (await env.DB.prepare(`SELECT count(*) AS n FROM shared_builds WHERE ${where}`).first()).n;

async function publish(env, cookie, body = BUILD) {
  const response = await collection({ env, request: post(cookie, body) });
  return { status: response.status, data: await response.json() };
}
async function list(env, query = '', cookie = '') {
  const response = await collection({ env, request: get(`${BASE}${query}`, cookie) });
  return { status: response.status, cache: response.headers.get('Cache-Control'), data: await response.json() };
}
async function detail(env, id, cookie = '') {
  const response = await single({ env, request: get(`${BASE}/${id}`, cookie), params: { id } });
  return { status: response.status, data: await response.json() };
}

test('빌드 모음: 공개·수정·삭제는 커뮤니티 멤버만 (비로그인 401, 역할 없음 403)', async () => {
  const env = freshEnv();
  const noCommunity = await memberCookie(NO_COMMUNITY, env);
  const id = 'build-00000000-0000-0000-0000-000000000000';
  for (const [cookie, status] of [['', 401], [noCommunity, 403]]) {
    assert.equal((await collection({ env, request: post(cookie, BUILD) })).status, status);
    assert.equal((await single({ env, request: put(id, cookie, { title: 'x' }), params: { id } })).status, status);
    assert.equal((await single({ env, request: del(id, cookie), params: { id } })).status, status);
    assert.equal((await collection({ env, request: get(`${BASE}?mine=1`, cookie) })).status, status);
  }
  assert.equal(await count(env), 0);
});

test('빌드 모음: 공개 → 손님 목록(이름 없음) → 멤버 목록(이름 표시를 고른 작성자만) → 상세(구성 포함)', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const first = await publish(env, alice);
  assert.equal(first.status, 201);
  assert.match(first.data.item.id, /^build-/);
  assert.equal(first.data.item.changed, 2);
  assert.equal(first.data.item.gameBuild, '4.10.201.48085');
  assert.equal(first.data.item.description, '레이저 위주 구성\n실드 강화');
  await publish(env, bob, { ...BUILD, title: '밥의 화물 구성', purpose: 'cargo', ship: 'drak_cutlass_black', showName: false });

  const guest = await list(env);
  assert.equal(guest.status, 200);
  assert.equal(guest.data.available, true);
  assert.equal(guest.data.member, false);
  assert.equal(guest.cache, 'private, max-age=30');
  assert.equal(guest.data.items.length, 2);
  for (const item of guest.data.items) {
    assert.equal(item.author, null, 'guests never receive member names');
    assert.equal('mine' in item, false);
    assert.equal('payload' in item, false, 'list stays small; payload only in detail');
  }
  assert.ok(!JSON.stringify(guest.data).includes('앨리스'));
  assert.ok(!JSON.stringify(guest.data).includes(ALICE.sub));
  assert.deepEqual(guest.data.ships, [{ ship: 'aegs_gladius', count: 1 }, { ship: 'drak_cutlass_black', count: 1 }]);

  const member = await list(env, '', bob);
  assert.equal(member.cache, 'no-store');
  assert.equal(member.data.member, true);
  const byTitle = Object.fromEntries(member.data.items.map((item) => [item.title, item]));
  assert.equal(byTitle[BUILD.title].author, '앨리스');
  assert.equal(byTitle['밥의 화물 구성'].author, null, 'opted-out author stays anonymous');
  assert.equal(byTitle['밥의 화물 구성'].mine, true);
  assert.equal(byTitle[BUILD.title].mine, undefined);
  // 이름 표시를 고르지 않았으면 이름 자체를 저장하지 않는다.
  assert.equal((await env.DB.prepare('SELECT author_name FROM shared_builds WHERE user_sub = ?').bind(BOB.sub).first()).author_name, null);

  // 로그인했지만 커뮤니티 멤버 역할이 없는 계정도 손님과 같다(이름 없음).
  const carol = await memberCookie(NO_COMMUNITY, env);
  const outsider = await list(env, '', carol);
  assert.equal(outsider.data.member, false);
  assert.ok(outsider.data.items.every((item) => item.author === null && !('mine' in item)));
  assert.ok(!JSON.stringify(outsider.data).includes('앨리스'));
  assert.equal((await detail(env, first.data.item.id, carol)).data.item.author, null);

  const shown = await detail(env, first.data.item.id);
  assert.equal(shown.status, 200);
  assert.deepEqual(shown.data.item.payload.overrides, BUILD.overrides);
  assert.deepEqual(shown.data.item.payload.off, BUILD.off);
  assert.equal(shown.data.item.author, null);

  // 필터: 함선 · 목적 · 임원진 추천
  assert.equal((await list(env, '?ship=aegs_gladius')).data.items.length, 1);
  assert.equal((await list(env, '?purpose=cargo')).data.items[0].title, '밥의 화물 구성');
  assert.equal((await list(env, '?pick=1')).data.items.length, 0);
  // 모르는 필터 값은 무시한다.
  assert.equal((await list(env, '?ship=../x&purpose=nope&page=-3')).data.items.length, 2);
});

test('빌드 모음: 계정 로드아웃에서 공개 — 자기 저장본만, 같은 검사', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const saved = await (await saveAccountLoadout({ env, request: jsonRequest('https://volt.ceo/api/me/loadouts', { cookie: alice, body: { name: '계정 구성', ship: 'anvl_arrow', overrides: { a: 'B' }, off: {}, operation: {} } }) })).json();
  const from = saved.item.id;
  const ok = await publish(env, alice, { title: '애로우', purpose: 'combat', fromLoadout: from });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.item.ship, 'anvl_arrow');
  assert.equal(ok.data.item.changed, 1);
  // 다른 멤버의 저장본은 쓸 수 없다.
  assert.equal((await publish(env, bob, { title: '가로채기', purpose: 'combat', fromLoadout: from })).status, 404);
  assert.equal((await publish(env, bob, { title: 'x', purpose: 'combat', fromLoadout: '../etc' })).status, 422);
  assert.equal(await count(env), 1);
});

test('빌드 모음: 입력 검사와 크기 상한 (계정 로드아웃과 같은 구성 검사)', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  for (const body of [{ ...BUILD, title: '' }, { ...BUILD, title: 'x'.repeat(61) }, { ...BUILD, title: 'a\nb' }, { ...BUILD, description: 'd'.repeat(301) },
    { ...BUILD, purpose: 'piracy' }, { ...BUILD, ship: '../etc' }, { ...BUILD, gameBuild: '<script>' }, { ...BUILD, overrides: { a: 5 } }, { ...BUILD, operation: 'x' }]) {
    const response = await collection({ env, request: post(alice, body) });
    assert.equal(response.status, 422, JSON.stringify(body).slice(0, 80));
  }
  const big = Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`hardpoint_${index}_${'p'.repeat(40)}`, `ITEM_${'x'.repeat(60)}`]));
  assert.ok(JSON.stringify(big).length > MAX_PAYLOAD_LENGTH);
  assert.equal((await collection({ env, request: post(alice, { ...BUILD, overrides: big }) })).status, 413);
  const plain = new Request(BASE, { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: alice }, body: JSON.stringify(BUILD) });
  assert.equal((await collection({ env, request: plain })).status, 415);
  assert.equal(await count(env), 0);
});

test('빌드 모음: 다른 멤버의 빌드는 수정·삭제 404, 작성자는 수정·삭제 가능', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const { data } = await publish(env, alice);
  const id = data.item.id;
  assert.equal((await single({ env, request: put(id, bob, { title: '가로채기' }), params: { id } })).status, 404);
  assert.equal((await single({ env, request: del(id, bob), params: { id } })).status, 404);
  assert.equal((await env.DB.prepare('SELECT title FROM shared_builds WHERE id = ?').bind(id).first()).title, BUILD.title);

  const renamed = await single({ env, request: put(id, alice, { title: '새 제목', purpose: 'racing', showName: false }), params: { id } });
  assert.equal(renamed.status, 200);
  const item = (await renamed.json()).item;
  assert.deepEqual([item.title, item.purpose, item.showName, item.author], ['새 제목', 'racing', false, null]);
  assert.equal((await single({ env, request: put(id, alice, {}), params: { id } })).status, 422);
  assert.equal((await single({ env, request: del(id, alice), params: { id } })).status, 200);
  assert.equal(await count(env), 0);
  assert.equal((await single({ env, request: del('../x', alice), params: { id: '../x' } })).status, 404);
});

test('빌드 모음: 임원진 추천·숨김은 관리자만, 숨긴 빌드는 공개 목록·상세에 없고 작성자에게만 보인다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const { data } = await publish(env, alice);
  const id = data.item.id;
  // 커뮤니티 멤버(관리자 아님)와 손님은 관리자 경로를 쓸 수 없다.
  for (const cookie of ['', alice]) {
    assert.equal((await adminSingle({ env, request: adminPut(id, cookie, { staffPick: true }), params: { id } })).status, 401);
    assert.equal((await adminCollection({ env, request: get(ADMIN_BASE, cookie) })).status, 401);
  }
  // 공개 수정 경로로 추천·숨김을 바꿀 수 없다(모르는 필드는 무시되고 바꿀 것이 없으면 422).
  assert.equal((await single({ env, request: put(id, alice, { staffPick: true, hidden: false }), params: { id } })).status, 422);

  const staff = await adminCookie(env);
  const picked = await adminSingle({ env, request: adminPut(id, staff, { staffPick: true, pickNote: '입문자에게 추천' }), params: { id } });
  assert.equal(picked.status, 200);
  const pickedItem = (await picked.json()).item;
  assert.deepEqual([pickedItem.staffPick, pickedItem.pickNote, pickedItem.hidden], [true, '입문자에게 추천', false]);
  const picks = await list(env, '?pick=1');
  assert.equal(picks.data.items.length, 1);
  assert.equal(picks.data.items[0].pickNote, '입문자에게 추천');
  assert.equal((await adminSingle({ env, request: adminPut(id, staff, { staffPick: 'yes' }), params: { id } })).status, 422);

  assert.equal((await adminSingle({ env, request: adminPut(id, staff, { hidden: true }), params: { id } })).status, 200);
  assert.equal((await list(env)).data.items.length, 0);
  assert.deepEqual((await list(env)).data.ships, []);
  assert.equal((await list(env, '', bob)).data.items.length, 0);
  assert.equal((await detail(env, id)).status, 404);
  assert.equal((await detail(env, id, bob)).status, 404);
  const own = await detail(env, id, alice);
  assert.equal(own.status, 200);
  assert.equal(own.data.item.hidden, true);
  const mine = await list(env, '?mine=1', alice);
  assert.equal(mine.data.items.length, 1);
  assert.equal(mine.data.items[0].hidden, true);
  assert.deepEqual([mine.data.count, mine.data.limit], [1, SHARED_BUILD_LIMIT]);
  // 관리자 목록에는 숨긴 빌드도 나온다.
  const hiddenList = await (await adminCollection({ env, request: get(`${ADMIN_BASE}?filter=hidden`, staff) })).json();
  assert.equal(hiddenList.items.length, 1);
  assert.equal(hiddenList.items[0].hidden, true);
  assert.equal(hiddenList.items[0].author, '앨리스');
  assert.ok(!JSON.stringify(hiddenList).includes(ALICE.sub));

  // 작성자가 구성을 바꾸면 추천이 풀린다(추천은 그때의 구성에 대한 것).
  await adminSingle({ env, request: adminPut(id, staff, { hidden: false }), params: { id } });
  const edited = await single({ env, request: put(id, alice, { overrides: { hardpoint_weapon_left: 'OTHER' }, off: {}, operation: {}, gameBuild: '4.10.201.48085' }), params: { id } });
  const editedItem = (await edited.json()).item;
  assert.deepEqual([editedItem.staffPick, editedItem.pickNote, editedItem.changed], [false, '', 1]);
  // 제목만 바꾸면 추천은 그대로다.
  await adminSingle({ env, request: adminPut(id, staff, { staffPick: true }), params: { id } });
  const retitled = (await (await single({ env, request: put(id, alice, { title: '제목만 변경' }), params: { id } })).json()).item;
  assert.equal(retitled.staffPick, true);
  // 추천을 풀면 추천 메모도 지운다.
  await adminSingle({ env, request: adminPut(id, staff, { staffPick: true, pickNote: '메모' }), params: { id } });
  const unpicked = (await (await adminSingle({ env, request: adminPut(id, staff, { staffPick: false }), params: { id } })).json()).item;
  assert.deepEqual([unpicked.staffPick, unpicked.pickNote], [false, '']);
  assert.equal((await env.DB.prepare('SELECT pick_note FROM shared_builds WHERE id = ?').bind(id).first()).pick_note, '');
});

test('빌드 모음: 관리자 Discord 역할(ADMIN_DISCORD_ROLES) 계정도 추천을 바꿀 수 있다', async () => {
  const env = { ...freshEnv(), ADMIN_DISCORD_ROLES: '["임원진"]', DISCORD_ROLE_MAP: JSON.stringify({ member: 'member', executive: '임원진' }) };
  const alice = await memberCookie(ALICE, env);
  const { data } = await publish(env, alice);
  const userCookie = await memberCookie({ sub: 'staff-1', display_name: '임원 A', roles: ['executive', COMMUNITY] }, env);
  const login = await adminDiscordLogin({ request: jsonRequest('https://volt.ceo/api/admin/discord-login', { cookie: userCookie }), env });
  assert.equal(login.status, 200);
  const staff = `${userCookie}; ${login.headers.get('Set-Cookie').split(';')[0]}`;
  const response = await adminSingle({ env, request: adminPut(data.item.id, staff, { staffPick: true }), params: { id: data.item.id } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).item.staffPick, true);
});

test(`빌드 모음: 멤버당 ${SHARED_BUILD_LIMIT}개 상한(숨긴 빌드 포함), 다른 멤버는 영향 없음`, async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const insert = env.DB.sqlite.prepare('INSERT INTO shared_builds (id,user_sub,ship_id,title,purpose,payload_json,hidden,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
  for (let index = 0; index < SHARED_BUILD_LIMIT; index += 1) insert.run(`build-seed-${index}`, ALICE.sub, 'aegs_gladius', `빌드 ${index}`, 'other', '{}', index % 2, '2026-01-01', '2026-01-01');
  const over = await publish(env, alice);
  assert.equal(over.status, 409);
  assert.equal(over.data.code, 'limit');
  const bob = await memberCookie(BOB, env);
  assert.equal((await publish(env, bob)).status, 201);
});

test('빌드 모음: 목록은 쪽 단위(24개)이고 다음 쪽이 있는지 알려 준다', async () => {
  const env = freshEnv();
  const insert = env.DB.sqlite.prepare('INSERT INTO shared_builds (id,user_sub,ship_id,title,purpose,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)');
  for (let index = 0; index < PAGE_SIZE + 3; index += 1) insert.run(`build-p-${String(index).padStart(3, '0')}`, `m${index}`, 'aegs_gladius', `빌드 ${index}`, 'other', '{}', `2026-01-${String(1 + (index % 28)).padStart(2, '0')}`, '2026-01-01');
  const first = await list(env);
  assert.deepEqual([first.data.items.length, first.data.hasMore], [PAGE_SIZE, true]);
  const second = await list(env, '?page=2');
  assert.deepEqual([second.data.items.length, second.data.hasMore], [3, false]);
});

test('빌드 모음: 테이블이 아직 없으면 조회는 available:false, 쓰기는 503 + 안내 코드', async () => {
  const env = freshEnv(createSqliteDb()); // 0022를 적용하지 않은 운영 D1과 같은 상태
  const alice = await memberCookie(ALICE, env);
  const guest = await list(env);
  assert.equal(guest.status, 200);
  assert.deepEqual(guest.data, { available: false, code: 'shared_builds_unavailable', items: [] });
  assert.equal((await list(env, '?mine=1', alice)).data.available, false);
  const id = 'build-00000000-0000-0000-0000-000000000000';
  assert.equal((await detail(env, id)).data.available, false);
  const saved = await publish(env, alice);
  assert.equal(saved.status, 503);
  assert.equal(saved.data.code, 'shared_builds_unavailable');
  assert.equal((await single({ env, request: put(id, alice, { title: 'x' }), params: { id } })).status, 503);
  assert.equal((await single({ env, request: del(id, alice), params: { id } })).status, 503);
  const staff = await adminCookie(env);
  assert.equal((await (await adminCollection({ env, request: get(ADMIN_BASE, staff) })).json()).available, false);
  assert.equal((await adminSingle({ env, request: adminPut(id, staff, { hidden: true }), params: { id } })).status, 503);
});

test('빌드 모음: 공개 요청 속도 제한(10분에 10회)', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const statuses = [];
  for (let index = 0; index < 11; index += 1) statuses.push((await publish(env, alice, { ...BUILD, title: `t${index}` })).status);
  assert.equal(statuses.filter((status) => status === 201).length, 10);
  assert.equal(statuses.at(-1), 429);
});

test('빌드 모음: 다른 사이트에서 보낸 쓰기 요청은 미들웨어가 막고, 허용하지 않는 메서드는 405', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const request = new Request(BASE, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: alice, Origin: 'https://evil.example' }, body: JSON.stringify(BUILD) });
  const response = await middleware({ request, env, next: () => collection({ env, request }) });
  assert.equal(response.status, 403);
  assert.equal(await count(env), 0);
  assert.equal((await collection({ env, request: jsonRequest(BASE, { method: 'DELETE', cookie: alice }) })).status, 405);
  const staff = await adminCookie(env);
  assert.equal((await adminCollection({ env, request: jsonRequest(ADMIN_BASE, { method: 'POST', cookie: staff, body: {} }) })).status, 405);
});
