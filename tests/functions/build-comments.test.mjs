// wave5:build-comments — 빌드 모음 댓글 API(functions/_shared/build-comments.js)와 목록·상세의 commentCount.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { onRequest as collection } from '../../functions/api/builds/index.js';
import { onRequest as single } from '../../functions/api/builds/[id].js';
import { onRequest as commentsRoute } from '../../functions/api/builds/[id]/comments/index.js';
import { onRequest as commentRoute } from '../../functions/api/builds/[id]/comments/[cid].js';
import { onRequest as adminSingle } from '../../functions/api/admin/builds/[id].js';
import { onRequestPost as adminDiscordLogin } from '../../functions/api/admin/discord-login.js';
import { onRequest as middleware } from '../../functions/_middleware.js';
import { COMMENT_LIST_LIMIT, MAX_COMMENT_LENGTH } from '../../functions/_shared/build-comments.js';
import { createSqliteDb } from './sqlite-d1.mjs';
import { TEST_ENV, adminCookie, jsonRequest, memberCookie } from './helpers.mjs';

const BASE = 'https://www.volt-fleet.com/api/builds';
const COMMUNITY = '1150059971887771718';
const ALICE = { sub: 'member-alice', username: 'alice', display_name: '앨리스', roles: ['member', COMMUNITY] };
const BOB = { sub: 'member-bob', username: 'bob', display_name: '밥', roles: ['member', COMMUNITY] };
const NO_COMMUNITY = { sub: 'member-carol', username: 'carol', roles: ['member'] };
const MISSING_ID = 'build-00000000-0000-0000-0000-0000000000bb';
const BUILD = {
  title: '글라디우스 근접전', description: '', purpose: 'combat', ship: 'aegs_gladius', gameBuild: '4.10.201.48085', showName: true,
  overrides: { hardpoint_weapon_left: 'BEHR_LaserCannon_S2' }, off: {}, operation: { power: {}, activeModules: {} },
};

function dbWithout(skip = []) {
  const db = createSqliteDb();
  for (const file of readdirSync(new URL('../../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql') && !skip.some((prefix) => name.startsWith(prefix))).sort()) {
    db.sqlite.exec(readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8'));
  }
  return db;
}
const freshEnv = (db = dbWithout()) => ({ ...TEST_ENV, DB: db });
const get = (url, cookie) => new Request(url, { headers: cookie ? { Cookie: cookie } : {} });

async function publish(env, cookie, body = BUILD) {
  const response = await collection({ env, request: jsonRequest(BASE, { method: 'POST', cookie, body }) });
  return (await response.json()).item.id;
}
async function read(env, id, cookie = '') {
  const response = await commentsRoute({ env, request: get(`${BASE}/${id}/comments`, cookie), params: { id } });
  return { status: response.status, cache: response.headers.get('Cache-Control'), data: await response.json() };
}
async function write(env, id, cookie, body) {
  const response = await commentsRoute({ env, request: jsonRequest(`${BASE}/${id}/comments`, { method: 'POST', cookie, body }), params: { id } });
  return { status: response.status, data: await response.json() };
}
async function change(env, id, cid, cookie, { method = 'DELETE', body } = {}) {
  const request = method === 'PUT'
    ? jsonRequest(`${BASE}/${id}/comments/${cid}`, { method, cookie, body })
    : new Request(`${BASE}/${id}/comments/${cid}`, { method, headers: cookie ? { Cookie: cookie } : {} });
  const response = await commentRoute({ env, request, params: { id, cid } });
  return { status: response.status, data: await response.json() };
}
const total = async (env) => (await env.DB.prepare('SELECT count(*) AS n FROM build_comments').first()).n;

test('빌드 댓글: 읽기는 누구나, 쓰기는 커뮤니티 멤버만(비로그인 401 · 역할 없음 403), 이름은 멤버에게만', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const carol = await memberCookie(NO_COMMUNITY, env);
  const id = await publish(env, alice);

  assert.equal((await write(env, id, '', { body: '안녕하세요' })).status, 401);
  assert.equal((await write(env, id, carol, { body: '안녕하세요' })).status, 403);
  assert.equal(await total(env), 0);

  const posted = await write(env, id, bob, { body: '  좋은 구성이네요\r\n\r\n\r\n\r\n잘 쓸게요  ', showName: true });
  assert.equal(posted.status, 201);
  assert.equal(posted.data.comment.body, '좋은 구성이네요\n\n잘 쓸게요');
  assert.deepEqual([posted.data.comment.author, posted.data.comment.mine, posted.data.count], ['밥', true, 1]);
  assert.match(posted.data.comment.id, /^\d+$/);
  // 이름 표시를 고르지 않으면(기본) 이름을 저장하지 않는다.
  const anonymous = await write(env, id, alice, { body: '감사합니다' });
  assert.deepEqual([anonymous.data.comment.author, anonymous.data.comment.mine], [null, true]);

  const guest = await read(env, id);
  assert.equal(guest.status, 200);
  assert.equal(guest.cache, 'private, max-age=30');
  assert.deepEqual([guest.data.commenting, guest.data.member, guest.data.staff, guest.data.count], [true, false, false, 2]);
  assert.deepEqual(guest.data.comments.map((item) => [item.body, item.author]), [['좋은 구성이네요\n\n잘 쓸게요', null], ['감사합니다', null]]);
  assert.ok(guest.data.comments.every((item) => !('mine' in item) && !('hidden' in item)));
  const asBob = await read(env, id, bob);
  assert.equal(asBob.cache, 'no-store');
  assert.deepEqual(asBob.data.comments.map((item) => [item.author, item.mine === true]), [['밥', true], [null, false]]);
  assert.equal(env.DB.sqlite.prepare('SELECT author_name FROM build_comments WHERE user_sub = ?').get(ALICE.sub).author_name, null, 'name not stored without showName');
  // 역할 없는 계정도 손님처럼 읽기만(이름 없음).
  assert.deepEqual((await read(env, id, carol)).data.comments.map((item) => item.author), [null, null]);
  for (const result of [guest, asBob]) {
    const text = JSON.stringify(result.data);
    assert.ok(!text.includes(BOB.sub) && !text.includes(ALICE.sub), 'never sends who wrote it (sub)');
  }

  // 없는 빌드 · 잘못된 주소는 404, 허용하지 않는 메서드는 405.
  assert.equal((await read(env, MISSING_ID)).status, 404);
  assert.equal((await read(env, '../x')).status, 404);
  assert.equal((await write(env, MISSING_ID, bob, { body: '없음' })).status, 404);
  assert.equal((await commentsRoute({ env, request: new Request(`${BASE}/${id}/comments`, { method: 'PATCH' }), params: { id } })).status, 405);
  assert.equal((await commentRoute({ env, request: get(`${BASE}/${id}/comments/1`), params: { id, cid: '1' } })).status, 405);
});

test(`빌드 댓글: 본문은 앞뒤 공백을 뺀 1~${MAX_COMMENT_LENGTH}자 평문, JSON 요청만`, async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const id = await publish(env, alice);
  for (const body of [{}, { body: '' }, { body: '   \n  ' }, { body: 42 }, { body: ['x'] }, { body: 'x'.repeat(MAX_COMMENT_LENGTH + 1) }, { body: '종\u0007소리' }]) {
    assert.equal((await write(env, id, bob, body)).status, 422, JSON.stringify(body).slice(0, 40));
  }
  // 글 모양을 몰래 바꾸는 보이지 않는 글자(방향 덮어쓰기 · 격리, 폭 없는 글자, BOM, C1 제어 문자)와 잘못된 showName.
  // (분당 10개 제한에 걸리지 않게 다른 멤버로 보낸다.)
  for (const body of [{ body: '좋아요\u202E요아좋' }, { body: '격리\u2066글' }, { body: '폭\u200B없음' }, { body: '중간\uFEFF글' }, { body: '제어\u0085문자' }, { body: '이름', showName: 'yes' }]) {
    assert.equal((await write(env, id, alice, body)).status, 422, JSON.stringify(body).slice(0, 40));
  }
  assert.equal((await write(env, id, bob, { body: `  ${'가'.repeat(MAX_COMMENT_LENGTH)}  ` })).status, 201, 'exactly the limit after trimming');
  assert.equal((await write(env, id, bob, { body: '<b>굵게</b> & "따옴표"' })).data.comment.body, '<b>굵게</b> & "따옴표"', 'stored as plain text');
  const plain = new Request(`${BASE}/${id}/comments`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: bob }, body: '{"body":"x"}' });
  assert.equal((await commentsRoute({ env, request: plain, params: { id } })).status, 415);
  const huge = jsonRequest(`${BASE}/${id}/comments`, { cookie: bob, body: { body: 'x', pad: 'y'.repeat(5000) } });
  assert.equal((await commentsRoute({ env, request: huge, params: { id } })).status, 413);
  assert.equal(await total(env), 2);
});

test('빌드 댓글: 분당 10개 제한, 다른 사이트에서 보낸 요청은 미들웨어가 막는다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const id = await publish(env, alice);
  const statuses = [];
  for (let index = 0; index < 11; index += 1) statuses.push((await write(env, id, bob, { body: `댓글 ${index}` })).status);
  assert.equal(statuses.filter((status) => status === 201).length, 10);
  assert.equal(statuses.at(-1), 429);
  // 다른 멤버는 따로 센다.
  assert.equal((await write(env, id, alice, { body: '작성자 답글' })).status, 201);
  const request = new Request(`${BASE}/${id}/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: alice, Origin: 'https://evil.example' }, body: '{"body":"x"}' });
  const response = await middleware({ request, env, next: () => commentsRoute({ env, request, params: { id } }) });
  assert.equal(response.status, 403);
});

test('빌드 댓글: 숨긴 빌드에는 쓸 수 없고(404), 빌드 작성자 · 운영진 말고는 읽을 수도 없다. 빌드를 지우면 댓글도 지워진다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const staff = await adminCookie(env);
  const id = await publish(env, alice);
  await write(env, id, bob, { body: '숨기기 전 댓글' });
  await adminSingle({ env, request: jsonRequest(`https://www.volt-fleet.com/api/admin/builds/${id}`, { method: 'PUT', cookie: staff, body: { hidden: true } }), params: { id } });
  assert.equal((await write(env, id, bob, { body: '숨긴 뒤' })).status, 404);
  assert.equal((await write(env, id, alice, { body: '작성자도 숨긴 뒤에는 못 씀' })).status, 404);
  assert.equal((await read(env, id)).status, 404);
  assert.equal((await read(env, id, bob)).status, 404);
  assert.equal((await read(env, id, alice)).data.comments.length, 1);
  assert.equal((await read(env, id, staff)).data.comments.length, 1);
  assert.equal(await total(env), 1);
  await adminSingle({ env, request: jsonRequest(`https://www.volt-fleet.com/api/admin/builds/${id}`, { method: 'PUT', cookie: staff, body: { hidden: false } }), params: { id } });
  await single({ env, request: new Request(`${BASE}/${id}`, { method: 'DELETE', headers: { Cookie: alice } }), params: { id } });
  assert.equal(await total(env), 0, 'trigger removes comments with the build');
});

test('빌드 댓글: 쓴 사람은 자기 댓글만 지우고, 남의 댓글은 404', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const carol = await memberCookie(NO_COMMUNITY, env);
  const id = await publish(env, alice);
  const other = await publish(env, alice, { ...BUILD, title: '다른 빌드' });
  const cid = (await write(env, id, bob, { body: '지울 댓글' })).data.comment.id;
  assert.equal((await change(env, id, cid, '')).status, 401);
  assert.equal((await change(env, id, cid, alice)).status, 404, 'build author cannot delete others');
  assert.equal((await change(env, id, cid, carol)).status, 404);
  assert.equal((await change(env, other, cid, bob)).status, 404, 'comment id must belong to that build');
  assert.equal((await change(env, id, 'abc', bob)).status, 404);
  // 15자리를 넘는 id는 Number로 반올림될 수 있으므로 받지 않는다.
  assert.equal((await change(env, id, '9007199254740993', bob)).status, 404);
  assert.equal((await change(env, id, '999999999999999', bob)).status, 404, '15 digits is a valid shape (just not found)');
  // 숨김은 운영진만.
  assert.equal((await change(env, id, cid, bob, { method: 'PUT', body: { hidden: true } })).status, 403);
  assert.equal((await change(env, id, cid, '', { method: 'PUT', body: { hidden: true } })).status, 401);
  const removed = await change(env, id, cid, bob);
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data, { deleted: cid, count: 0 });
  assert.equal((await change(env, id, cid, bob)).status, 404);
  assert.equal(await total(env), 0);
});

test('빌드 댓글: 운영진은 숨김 · 숨김 해제 · 삭제를 한다. 숨긴 댓글은 운영진에게만 표시와 함께 보인다', async () => {
  const env = { ...freshEnv(), ADMIN_DISCORD_ROLES: '["운영진"]', DISCORD_ROLE_MAP: JSON.stringify({ member: 'member', executive: '운영진' }) };
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const id = await publish(env, alice);
  const first = (await write(env, id, bob, { body: '문제 있는 댓글', showName: true })).data.comment.id;
  const second = (await write(env, id, alice, { body: '보통 댓글', showName: true })).data.comment.id;
  // Discord 운영진 역할 + 관리자 로그인(빌드 추천·숨김과 같은 확인).
  const userCookie = await memberCookie({ sub: 'staff-1', display_name: '운영진 A', roles: ['executive', COMMUNITY] }, env);
  assert.equal((await change(env, id, first, userCookie, { method: 'PUT', body: { hidden: true } })).status, 403, 'role alone without admin session is not staff');
  const login = await adminDiscordLogin({ request: jsonRequest('https://www.volt-fleet.com/api/admin/discord-login', { cookie: userCookie }), env });
  const staff = `${userCookie}; ${login.headers.get('Set-Cookie').split(';')[0]}`;

  assert.equal((await change(env, id, first, staff, { method: 'PUT', body: { hidden: 'yes' } })).status, 422);
  const hidden = await change(env, id, first, staff, { method: 'PUT', body: { hidden: true } });
  assert.equal(hidden.status, 200);
  assert.deepEqual([hidden.data.comment.hidden, hidden.data.count], [true, 1]);
  assert.deepEqual((await read(env, id)).data.comments.map((item) => item.body), ['보통 댓글']);
  assert.deepEqual((await read(env, id, bob)).data.comments.map((item) => item.body), ['보통 댓글'], 'the writer no longer sees it either');
  const staffView = await read(env, id, staff);
  assert.equal(staffView.data.staff, true);
  assert.equal(staffView.data.count, 1);
  assert.deepEqual(staffView.data.comments.map((item) => [item.body, item.hidden, item.author]), [['문제 있는 댓글', true, '밥'], ['보통 댓글', false, '앨리스']]);
  // 숨긴 댓글은 개수에서 빠진다.
  assert.equal((await (await collection({ env, request: get(BASE) })).json()).items[0].commentCount, 1);

  assert.equal((await change(env, id, first, staff, { method: 'PUT', body: { hidden: false } })).data.count, 2);
  // 비밀번호 관리자 세션도 운영진이다.
  const password = await adminCookie(env);
  const deleted = await change(env, id, second, password);
  assert.deepEqual(deleted.data, { deleted: second, count: 1 });
  assert.equal((await change(env, id, first, staff)).status, 200);
  assert.equal(await total(env), 0);
});

test(`빌드 댓글: 목록은 오래된 것부터, 가장 최근 ${COMMENT_LIST_LIMIT}개까지`, async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const id = await publish(env, alice);
  const insert = env.DB.sqlite.prepare('INSERT INTO build_comments (build_id, user_sub, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)');
  for (let index = 0; index < COMMENT_LIST_LIMIT + 5; index += 1) insert.run(id, BOB.sub, '밥', `댓글 ${index}`, new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString());
  const result = await read(env, id);
  assert.equal(result.data.comments.length, COMMENT_LIST_LIMIT);
  assert.equal(result.data.comments[0].body, '댓글 5');
  assert.equal(result.data.comments.at(-1).body, `댓글 ${COMMENT_LIST_LIMIT + 4}`);
  assert.equal(result.data.count, COMMENT_LIST_LIMIT + 5);
});

test('빌드 댓글: 목록 · 상세 · 인기 빌드에 commentCount(숨긴 댓글 제외)를 한 번의 GROUP BY로 싣는다', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const first = await publish(env, alice, { ...BUILD, title: '첫째' });
  const second = await publish(env, alice, { ...BUILD, title: '둘째' });
  await write(env, first, bob, { body: '하나' });
  await write(env, first, alice, { body: '둘' });
  // 인기 빌드 칸이 생기게 추천을 하나 넣는다.
  env.DB.sqlite.prepare('INSERT INTO build_votes (build_id, user_sub, created_at) VALUES (?, ?, ?)').run(first, BOB.sub, '2026-12-01T00:00:00.000Z');

  const sqls = [];
  const original = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => { sqls.push(sql); return original(sql); };
  const listed = await (await collection({ env, request: get(`${BASE}?ship=aegs_gladius`) })).json();
  env.DB.prepare = original;
  assert.equal(listed.commenting, true);
  const counts = Object.fromEntries(listed.items.map((item) => [item.id, item.commentCount]));
  assert.deepEqual([counts[first], counts[second]], [2, 0]);
  assert.equal(listed.popular[0].commentCount, 2);
  assert.equal(sqls.filter((sql) => /build_comments/u.test(sql)).length, 1, 'one grouped COUNT query for the whole page');
  assert.match(sqls.find((sql) => /build_comments/u.test(sql)), /GROUP BY build_id/u);

  const shown = await (await single({ env, request: get(`${BASE}/${first}`), params: { id: first } })).json();
  assert.deepEqual([shown.commenting, shown.item.commentCount], [true, 2]);
  // 빈 목록이어도 댓글 기능이 있다는 것은 알린다.
  const empty = await (await collection({ env, request: get(`${BASE}?purpose=racing`) })).json();
  assert.deepEqual([empty.items.length, empty.commenting], [0, true]);
});

test('빌드 댓글: build_comments가 아직 없으면(0024 미적용) 목록 · 상세는 지금처럼, 읽기는 빈 목록, 쓰기 · 삭제는 503 + 안내 코드', async () => {
  const env = freshEnv(dbWithout(['0024']));
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const staff = await adminCookie(env);
  const id = await publish(env, alice);
  const listed = await (await collection({ env, request: get(BASE, bob) })).json();
  assert.equal(listed.available, true);
  assert.equal('commenting' in listed, false);
  assert.ok(listed.items.every((item) => !('commentCount' in item)));
  assert.equal(listed.voting, true, 'votes keep working');
  const shown = await (await single({ env, request: get(`${BASE}/${id}`), params: { id } })).json();
  assert.equal('commenting' in shown, false);
  assert.equal('commentCount' in shown.item, false);

  const readBack = await read(env, id, bob);
  assert.equal(readBack.status, 200);
  assert.deepEqual(readBack.data, { comments: [], commenting: false });
  const posted = await write(env, id, bob, { body: '아직' });
  assert.deepEqual([posted.status, posted.data.code], [503, 'build_comments_unavailable']);
  assert.deepEqual([(await change(env, id, '1', bob)).status, (await change(env, id, '1', bob)).data.code], [503, 'build_comments_unavailable']);
  assert.equal((await change(env, id, '1', staff, { method: 'PUT', body: { hidden: true } })).data.code, 'build_comments_unavailable');
  // shared_builds까지 없어도 읽기는 빈 목록, 쓰기는 503(댓글 테이블부터 없으므로 댓글 안내 코드).
  const bare = freshEnv(createSqliteDb());
  assert.deepEqual((await read(bare, id)).data, { comments: [], commenting: false });
  const bareWrite = await write(bare, id, await memberCookie(BOB, bare), { body: 'x' });
  assert.deepEqual([bareWrite.status, bareWrite.data.code], [503, 'build_comments_unavailable']);
});

test('빌드 댓글: 커뮤니티 역할을 잃은 계정도 자기 댓글에 mine 표시를 받아 지울 수 있다(이름은 보지 못한다)', async () => {
  const env = freshEnv();
  const alice = await memberCookie(ALICE, env);
  const bob = await memberCookie(BOB, env);
  const id = await publish(env, alice);
  const cid = (await write(env, id, bob, { body: '역할을 잃기 전 댓글', showName: true })).data.comment.id;
  await write(env, id, alice, { body: '다른 사람 댓글', showName: true });
  const lost = await memberCookie({ ...BOB, roles: ['member'] }, env);
  const view = await read(env, id, lost);
  assert.equal(view.cache, 'no-store');
  assert.equal(view.data.member, false);
  assert.deepEqual(view.data.comments.map((item) => [item.author, item.mine === true]), [[null, true], [null, false]]);
  assert.equal((await write(env, id, lost, { body: '새 댓글' })).status, 403);
  assert.equal((await change(env, id, cid, lost)).status, 200);
});
