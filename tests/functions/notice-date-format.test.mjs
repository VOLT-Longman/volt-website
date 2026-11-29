// 공지 날짜 포맷 단일화 계약.
//
// 배경: 시드 공지는 '2026.05.15'(점), 관리자 UI(<input type="date">)와 cms.js 기본값은
// '2026-08-02'(대시)를 만들어 두 포맷이 D1에 섞였다. 원문 문자열 정렬은 '.'(0x2E) > '-'(0x2D)라
// DESC에서 점 포맷이 무조건 위로 올라가 실제 날짜 순서가 뒤집힌다.
//   실측: ['2026.05.15', '2026-08-02', '2026-01-10', '2025.11.24']  ← 5월이 8월보다 위
//
// 계약: 저장 포맷은 YYYY-MM-DD 하나로 고정하고, 읽기 정렬도 포맷에 의존하지 않는다.
// (표시 계층이 대시→점으로 변환해 렌더하므로 화면 표기는 바뀌지 않는다.)
//
// 아울러 CMS date 입력의 "빈 값" 규칙도 여기서 고정한다 — limitText가 ''를 값 있음으로
// 취급해 기본값을 건너뛰던 결함이 noticeInput·galleryInput 양쪽에 있었다.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { galleryInput, koreanDate, noticeInput } from '../../functions/_shared/cms.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFile(join(ROOT, p), 'utf8');
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

test('CMS 기본 날짜는 UTC가 아닌 한국 날짜를 사용한다', () => {
  assert.equal(koreanDate('2026-09-29T14:59:59.000Z'), '2026-09-29');
  assert.equal(koreanDate('2026-09-29T15:00:00.000Z'), '2026-09-30');
});

test('noticeInput: 점 포맷 입력을 대시로 정규화해 저장한다', () => {
  assert.equal(noticeInput({ title: 't', date: '2026.05.15' }).date, '2026-05-15');
  assert.equal(noticeInput({ title: 't', date: ' 2025.11.24 ' }).date, '2025-11-24');
  // 이미 대시면 그대로
  assert.equal(noticeInput({ title: 't', date: '2026-08-02' }).date, '2026-08-02');
  // 미입력 기본값도 대시
  assert.match(noticeInput({ title: 't' }).date, ISO_DATE);
});

test('noticeInput: 빈 날짜는 미입력으로 보고 기본값(오늘)을 채운다', () => {
  // limitText가 ''를 "값 있음"으로 취급해 기본값을 건너뛰던 결함.
  // 관리자 화면에서 날짜를 지우고 저장하면 빈 날짜가 저장돼 그 공지가 목록 최하단으로 밀렸다.
  for (const blank of ['', '   ', '\t']) {
    assert.match(noticeInput({ title: 't', date: blank }).date, ISO_DATE, `빈 입력 ${JSON.stringify(blank)}`);
  }
  // 기존 동작(미제공)도 그대로
  assert.match(noticeInput({ title: 't' }).date, ISO_DATE);
  assert.match(noticeInput({ title: 't', date: null }).date, ISO_DATE);
});

test('galleryInput: 빈 날짜는 미입력으로 보고 기본값(오늘)을 채운다', () => {
  // 갤러리는 date로 정렬하지 않아 순서 문제는 없지만, 빈 날짜가 저장되면 화면에 날짜가 비어 보인다.
  for (const blank of ['', '   ', '\t']) {
    assert.match(galleryInput({ title: 't', date: blank }).date, ISO_DATE, `빈 입력 ${JSON.stringify(blank)}`);
  }
  assert.match(galleryInput({ title: 't' }).date, ISO_DATE);
  // 갤러리는 공지와 달리 포맷 정규화 대상이 아니다 — 입력값을 그대로 보존한다.
  assert.equal(galleryInput({ title: 't', date: '2026.05.15' }).date, '2026.05.15');
});

test('noticeInput: 날짜로 해석 불가능한 값은 임의 변형 없이 보존한다', () => {
  // 사실을 바꾸지 않는다 — 포맷 정규화는 YYYY.MM.DD 형태에만 적용한다.
  assert.equal(noticeInput({ title: 't', date: '미정' }).date, '미정');
  assert.equal(noticeInput({ title: 't', date: '2026년 5월' }).date, '2026년 5월');
});

test('0012가 시드의 점 포맷 공지를 전부 덮는다 (신선한 DB도 최종 상태 동일)', async () => {
  // 0002는 이미 적용된 마이그레이션이라 수정하지 않는다(0009 규약).
  // 신선한 DB는 0002가 점 포맷을 넣은 뒤 0012가 정규화해 같은 최종 상태에 도달해야 한다.
  // 정규식으로 흉내내지 않고 실제 SQL(0001 → 0002 → 0009 → 0012)을 SQLite에서 실행해 확인한다.
  const db = new DatabaseSync(':memory:');
  for (const file of ['0001_admin_cms.sql', '0002_seed_content.sql']) db.exec(await read(`migrations/${file}`));
  const dottedBefore = db.prepare("SELECT id, date FROM notices WHERE date LIKE '%.%'").all();
  assert.ok(dottedBefore.length > 0, '시드에 점 포맷 공지가 있어야 이 계약이 의미가 있다');
  for (const file of ['0009_schema_migrations.sql', '0012_notice_date_format.sql']) db.exec(await read(`migrations/${file}`));
  const rows = db.prepare('SELECT id, date FROM notices').all();
  const uncovered = rows.filter((row) => !ISO_DATE.test(row.date ?? ''));
  assert.deepEqual(uncovered.map((row) => `${row.id}=${row.date}`), [], '0012 이후 YYYY-MM-DD가 아닌 시드 날짜');
  // 정규화는 구분자만 바꾸고 날짜 자체는 바꾸지 않는다.
  for (const before of dottedBefore) {
    assert.equal(rows.find((row) => row.id === before.id).date, before.date.replace(/\./g, '-'));
  }
  db.close();
});

test('0012 마이그레이션: 기존 행을 정규화하고 자기 id를 기록한다', async () => {
  const sql = await read('migrations/0012_notice_date_format.sql');
  assert.match(sql, /UPDATE\s+notices/i, 'notices 기존 행을 갱신해야');
  assert.match(sql, /replace\(date,\s*'\.',\s*'-'\)/i, '점을 대시로 치환해야');
  assert.match(sql, /INSERT OR IGNORE INTO schema_migrations .*'0012'/s, '자기등록 규약(0009 이후)');
});

test('읽기 정렬: 공개 API와 AI 도구가 포맷에 의존하지 않는다', async () => {
  for (const file of ['functions/api/notices.js', 'functions/_shared/ai-tools.js']) {
    const src = await read(file);
    const orderBy = src.match(/ORDER BY[^'"`]*date[^'"`]*/gi) || [];
    const naive = orderBy.filter((clause) => /\bdate DESC/i.test(clause) && !/replace\(/i.test(clause));
    assert.deepEqual(naive, [], `${file}: 원문 date 정렬 잔존 — ${naive.join(' | ')}`);
  }
});

test('랜딩 티저: 원문 문자열 비교로 정렬하지 않는다', async () => {
  const src = await read('js/landing.js');
  const teaser = src.slice(src.indexOf('function renderNoticeTeaser'), src.indexOf('function renderNoticeTeaser') + 900);
  assert.ok(!/String\(b\.date[^)]*\)\.localeCompare/.test(teaser),
    '랜딩 티저가 date 원문 localeCompare로 정렬하면 포맷 혼재 시 순서가 뒤집힌다');
});
