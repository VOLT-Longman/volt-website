import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createSqliteDb } from './sqlite-d1.mjs';
import { TEST_ENV, memberCookie } from './helpers.mjs';
import { toolUpcomingEvents } from '../../functions/_shared/ai-tools.js';
import { onRequestGet as myRsvps } from '../../functions/api/me/rsvps.js';

// 일정 시작 시각(0019, start_time)을 읽기만 하는 두 곳 — AI 일정 도구와 "내 참가 일정" — 의 계약.
// 0019는 운영 D1에 손으로 적용하므로, 컬럼이 없는 DB에서도 두 곳 모두 예전처럼 동작해야 한다.
const START_TIME_MIGRATION = '0019_event_start_time.sql';
const MEMBER = { sub: 'start-time-member', username: 'tester', display_name: '테스터', roles: ['멤버'] };

function setup(t, { withColumn = true } = {}) {
  const DB = createSqliteDb();
  t.after(() => DB.sqlite.close());
  for (const file of readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort()) {
    if (!withColumn && file === START_TIME_MIGRATION) continue;
    DB.sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
  }
  DB.sqlite.exec('DELETE FROM events');
  return { ...TEST_ENV, DB };
}

function hasColumn(env) {
  return env.DB.sqlite.prepare('PRAGMA table_info(events)').all().some((column) => column.name === 'start_time');
}

function seed(env) {
  const timed = hasColumn(env);
  const insert = env.DB.sqlite.prepare(`INSERT INTO events (id, title, date_label, event_date, status, published, translations_json${timed ? ', start_time' : ''}) VALUES (?, ?, ?, ?, '예정', 1, ?${timed ? ', ?' : ''})`);
  const rows = [
    ['late', '저녁 작전', '2026.12.20', '2026-12-20', JSON.stringify({ title: 'Evening op', dateLabel: '2026-12-20' }), '21:30'],
    ['early', '낮 작전', '2026.12.20', '2026-12-20', '{}', '14:00'],
    ['allday', '시각 없는 일정', '2026.12.20', '2026-12-20', '{}', null],
    ['custom', '직접 적은 날짜', '12월 21일 저녁 8시', '2026-12-21', '{}', '20:00'],
    ['undated', '날짜 미정', '일정 미정', null, '{}', '19:00'],
    ['broken', '잘못된 시각', '2026.12.22', '2026-12-22', '{}', '7pm']
  ];
  for (const row of rows) insert.run(...(timed ? row : row.slice(0, 5)));
}

async function rsvpItems(env) {
  env.DB.sqlite.exec("INSERT INTO event_rsvps (id, event_id, user_sub, status) VALUES ('r1','late','start-time-member','참가'), ('r2','allday','start-time-member','대기'), ('r3','undated','start-time-member','참가'), ('r4','broken','start-time-member','참가')");
  const cookie = await memberCookie(MEMBER, env);
  const response = await myRsvps({ request: new Request('https://volt.ceo/api/me/rsvps', { headers: { Cookie: cookie } }), env });
  assert.equal(response.status, 200);
  return Object.fromEntries((await response.json()).items.map((item) => [item.eventId, item]));
}

test('AI 일정 도구: 시작 시각을 함께 돌려주고, 같은 날은 이른 시각부터 늘어놓는다', async (t) => {
  const env = setup(t);
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-03T03:00:00Z') });
  seed(env);
  const result = await toolUpcomingEvents(env);
  assert.equal(result.data.status, 'ok');
  // 시각 없는 일정 → 14:00 → 21:30 → 다음 날 → 날짜 없는 일정(맨 뒤) 순. slice(0, 5) 때문에 5건만 온다.
  assert.deepEqual(result.data.events.map((event) => [event.title, event.dateLabel, event.startTime]), [
    ['시각 없는 일정', '2026.12.20', ''],
    ['낮 작전', '2026.12.20', '14:00'],
    ['저녁 작전', '2026.12.20', '21:30'],
    ['직접 적은 날짜', '12월 21일 저녁 8시', '20:00'],
    ['잘못된 시각', '2026.12.22', '']
  ]);
  const english = await toolUpcomingEvents(env, 'en');
  assert.deepEqual(english.data.events.find((event) => event.title === 'Evening op'), { title: 'Evening op', dateLabel: '2026-12-20', startTime: '21:30', status: '예정' });
});

test('AI 일정 도구: 날짜 없는 일정에는 시각을 붙이지 않는다', async (t) => {
  const env = setup(t);
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-21T16:00:00Z') });
  seed(env);
  const events = (await toolUpcomingEvents(env)).data.events;
  assert.deepEqual(events.map((event) => [event.title, event.startTime]), [['잘못된 시각', ''], ['날짜 미정', '']]);
});

test('AI 일정 도구: start_time 컬럼이 없는 DB(0019 적용 전)에서도 예전처럼 답한다', async (t) => {
  const env = setup(t, { withColumn: false });
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-03T03:00:00Z') });
  assert.equal(hasColumn(env), false);
  seed(env);
  const result = await toolUpcomingEvents(env);
  assert.equal(result.data.status, 'ok');
  assert.equal(result.data.events.length, 5);
  assert.ok(result.data.events.every((event) => event.startTime === ''));
  assert.deepEqual(result.data.events.map((event) => event.dateLabel).slice(0, 3), ['2026.12.20', '2026.12.20', '2026.12.20']);
});

test('내 참가 일정: 날짜와 시작 시각을 함께 내려준다', async (t) => {
  const env = setup(t);
  seed(env);
  const items = await rsvpItems(env);
  assert.deepEqual([items.late.dateLabel, items.late.dateLabelEn, items.late.eventDate, items.late.startTime], ['2026.12.20', '2026-12-20', '2026-12-20', '21:30']);
  assert.deepEqual([items.allday.eventDate, items.allday.startTime], ['2026-12-20', '']);
  // 날짜 없는 일정·형식이 틀린 값은 시각을 내려주지 않는다.
  assert.deepEqual([items.undated.dateLabel, items.undated.eventDate, items.undated.startTime], ['일정 미정', '', '']);
  assert.equal(items.broken.startTime, '');
});

test('내 참가 일정: start_time 컬럼이 없는 DB(0019 적용 전)에서도 목록이 나온다', async (t) => {
  const env = setup(t, { withColumn: false });
  seed(env);
  const items = await rsvpItems(env);
  assert.equal(Object.keys(items).length, 4);
  assert.deepEqual([items.late.title, items.late.dateLabel, items.late.eventDate, items.late.startTime], ['저녁 작전', '2026.12.20', '2026-12-20', '']);
});
