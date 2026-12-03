import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createSqliteDb } from './sqlite-d1.mjs';
import { TEST_ENV, adminCookie, jsonRequest } from './helpers.mjs';
import { eventInput, eventsHaveStartTime, mapEvent } from '../../functions/_shared/cms.js';
import { onRequest as events } from '../../functions/api/admin/events/index.js';
import { onRequest as eventItem } from '../../functions/api/admin/events/[id].js';
import { onRequestGet as publicEvents } from '../../functions/api/events.js';
import { onRequestPost as restore } from '../../functions/api/admin/history.js';

const START_TIME_MIGRATION = '0019_event_start_time.sql';

// withColumn=false는 코드가 먼저 배포되고 0019가 아직 운영 D1에 적용되지 않은 상태를 재현한다.
function setup({ withColumn = true } = {}) {
  const DB = createSqliteDb();
  for (const file of readdirSync('migrations').sort()) {
    if (!withColumn && file === START_TIME_MIGRATION) continue;
    DB.sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
  }
  return { ...TEST_ENV, DB };
}
async function request(body, method = 'POST', path = 'events') {
  return jsonRequest(`https://volt.ceo/api/admin/${path}`, { method, body, cookie: await adminCookie() });
}
async function publicItem(env, id) {
  const response = await publicEvents({ env });
  assert.equal(response.status, 200);
  return (await response.json()).items.find((item) => item.id === id);
}

test('eventInput: 시작 시각은 HH:MM만 받고, 날짜가 없으면 저장하지 않는다', () => {
  assert.equal(eventInput({ eventDate: '2026-10-05', startTime: '19:00' }).start_time, '19:00');
  assert.equal(eventInput({ eventDate: '2026-10-05', start_time: '00:05' }).start_time, '00:05');
  assert.equal(eventInput({ eventDate: '2026-10-05', startTime: ' 23:59 ' }).start_time, '23:59');
  assert.equal(eventInput({ eventDate: '2026-10-05' }).start_time, null);
  assert.equal(eventInput({ eventDate: '2026-10-05', startTime: '' }).start_time, null);
  assert.equal(eventInput({ eventDate: '2026-10-05', startTime: null }).start_time, null);
  assert.equal(eventInput({ dateLabel: '미정', startTime: '19:00' }).start_time, null);
  for (const startTime of ['25:00', '24:00', '7pm', '19:60', '9:00', '19:00:00', 1900]) {
    assert.throws(() => eventInput({ eventDate: '2026-10-05', startTime }), /Invalid start time \(HH:MM required\)/);
  }
});

test('eventInput: 요청에 시작 시각이 없으면 기존 값을 지키고, 빈 값이면 지운다', () => {
  const existing = { id: 'e1', event_date: '2026-10-05', start_time: '19:00', created_at: '2026-01-01', updated_at: '2026-01-01' };
  assert.equal(eventInput({ title: '작전', eventDate: '2026-10-05' }, existing).start_time, '19:00');
  assert.equal(eventInput({ title: '작전', eventDate: '2026-10-05', startTime: '' }, existing).start_time, null);
  assert.equal(eventInput({ title: '작전', eventDate: '2026-10-05', startTime: '20:30' }, existing).start_time, '20:30');
  assert.equal(eventInput({ title: '작전', dateLabel: '미정' }, existing).start_time, null);
});

test('mapEvent: startTime은 컬럼이 없거나 비어 있으면 빈 문자열', () => {
  assert.equal(mapEvent({ id: 'e', title: 't', event_date: '2026-10-05', start_time: '19:00' }).startTime, '19:00');
  assert.equal(mapEvent({ id: 'e', title: 't', event_date: '2026-10-05', start_time: null }).startTime, '');
  assert.equal(mapEvent({ id: 'e', title: 't', event_date: '2026-10-05' }).startTime, '');
  assert.equal(mapEvent({ id: 'e', title: 't', event_date: null, start_time: '19:00' }).startTime, '');
});

test('0019 적용 후: 생성·수정·목록·공개 API·이력이 시작 시각을 주고받는다', async () => {
  const env = setup();
  assert.equal(await eventsHaveStartTime(env.DB), true);
  const created = await events({ env, request: await request({ id: 'timed', title: '정기 작전', eventDate: '2026-12-20', startTime: '19:00' }) });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(createdBody.item.startTime, '19:00');
  assert.equal(createdBody.startTimeSupported, true);
  assert.equal(env.DB.sqlite.prepare('SELECT start_time FROM events WHERE id = ?').get('timed').start_time, '19:00');
  assert.equal((await publicItem(env, 'timed')).startTime, '19:00');

  const list = await events({ env, request: await request(undefined, 'GET') });
  assert.equal((await list.json()).items.find((item) => item.id === 'timed').startTime, '19:00');

  // 구버전 관리자 화면(시작 시각 칸 없음)의 저장은 기존 시각을 지운다면 안 된다.
  const kept = await eventItem({ env, params: { id: 'timed' }, request: await request({ title: '정기 작전 수정', eventDate: '2026-12-20', expectedUpdatedAt: createdBody.item.updatedAt }, 'PUT', 'events/timed') });
  assert.equal(kept.status, 200);
  const keptBody = await kept.json();
  assert.equal(keptBody.item.startTime, '19:00');

  const changed = await eventItem({ env, params: { id: 'timed' }, request: await request({ title: '정기 작전 수정', eventDate: '2026-12-20', startTime: '21:30', expectedUpdatedAt: keptBody.item.updatedAt }, 'PUT', 'events/timed') });
  const changedBody = await changed.json();
  assert.equal(changedBody.item.startTime, '21:30');
  assert.equal(env.DB.sqlite.prepare('SELECT start_time FROM events WHERE id = ?').get('timed').start_time, '21:30');

  const cleared = await eventItem({ env, params: { id: 'timed' }, request: await request({ title: '정기 작전 수정', eventDate: '2026-12-20', startTime: '', expectedUpdatedAt: changedBody.item.updatedAt }, 'PUT', 'events/timed') });
  assert.equal((await cleared.json()).item.startTime, '');
  assert.equal(env.DB.sqlite.prepare('SELECT start_time FROM events WHERE id = ?').get('timed').start_time, null);

  // 이력 트리거가 start_time을 기록하고, 복구가 그 값을 되돌린다.
  const history = env.DB.sqlite.prepare("SELECT id, before_json, after_json FROM cms_history WHERE collection = 'events' AND item_id = 'timed' ORDER BY id DESC LIMIT 1").get();
  assert.equal(JSON.parse(history.before_json).start_time, '21:30');
  assert.equal(JSON.parse(history.after_json).start_time, null);
  const current = env.DB.sqlite.prepare('SELECT updated_at FROM events WHERE id = ?').get('timed').updated_at;
  const restored = await restore({ env, request: await request({ collection: 'events', historyId: history.id, version: 'before', expectedUpdatedAt: current }, 'POST', 'history') });
  assert.equal(restored.status, 200);
  assert.equal(env.DB.sqlite.prepare('SELECT start_time FROM events WHERE id = ?').get('timed').start_time, '21:30');
});

test('0019 적용 후: 잘못된 시작 시각은 422로 거부한다', async () => {
  const env = setup();
  const response = await events({ env, request: await request({ title: '작전', eventDate: '2026-12-20', startTime: '7pm' }) });
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error, 'Invalid start time (HH:MM required)');
});

test('0019 적용 전: 컬럼이 없어도 생성·수정·삭제·목록·공개 API가 실패하지 않는다', async () => {
  const env = setup({ withColumn: false });
  assert.equal(await eventsHaveStartTime(env.DB), false);
  const created = await events({ env, request: await request({ id: 'legacy', title: '정기 작전', eventDate: '2026-12-20', startTime: '19:00', titleEn: 'Regular Op' }) });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  // 시각은 저장되지 않았으므로 응답도 저장된 사실(빈 값)을 돌려준다.
  assert.equal(createdBody.item.startTime, '');
  assert.equal(createdBody.startTimeSupported, false);
  assert.equal(createdBody.item.eventDate, '2026-12-20');
  assert.equal(createdBody.item.titleEn, 'Regular Op');

  const list = await events({ env, request: await request(undefined, 'GET') });
  assert.equal((await list.json()).items.find((item) => item.id === 'legacy').startTime, '');
  assert.equal((await publicItem(env, 'legacy')).startTime, '');

  const edited = await eventItem({ env, params: { id: 'legacy' }, request: await request({ title: '수정', eventDate: '2026-12-21', startTime: '20:00', expectedUpdatedAt: createdBody.item.updatedAt }, 'PUT', 'events/legacy') });
  assert.equal(edited.status, 200);
  const editedBody = await edited.json();
  assert.equal(editedBody.item.title, '수정');
  assert.equal(editedBody.item.startTime, '');
  assert.equal(editedBody.startTimeSupported, false);
  assert.equal(env.DB.sqlite.prepare('SELECT event_date FROM events WHERE id = ?').get('legacy').event_date, '2026-12-21');

  // 형식 검증은 컬럼 유무와 무관하게 같다.
  const invalid = await events({ env, request: await request({ title: '작전', eventDate: '2026-12-20', startTime: '25:00' }) });
  assert.equal(invalid.status, 422);

  const removed = await eventItem({ env, params: { id: 'legacy' }, request: await request({ expectedUpdatedAt: editedBody.item.updatedAt }, 'DELETE', 'events/legacy') });
  assert.equal(removed.status, 200);
});

test('컬럼 확인이 실패해도 없는 것으로 보고 넘어간다', async () => {
  assert.equal(await eventsHaveStartTime({ prepare() { throw new Error('PRAGMA not allowed'); } }), false);
});
