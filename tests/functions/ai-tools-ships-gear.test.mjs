// VOLT AI — ship, ship part and personal gear tools, against the real data/ai files.
// No model is called anywhere here (data-only mode). UEX is a small recorded fixture
// (ai-tools-ships-gear.uex.json: rows fetched from the public UEX API on 2026-11-20, trimmed to the
// fields the code reads), served by a fake fetch and an in-memory cache.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { aiEnv, chat, stubModel, MEMBER } from './ai-fixtures.mjs';
import { buildUexFixture, memoryCaches } from '../ai-eval/uex-fixture.mjs';
import { registry } from '../../functions/_shared/ai/tools/index.js';
import { validateArgs, normalizeResult } from '../../functions/_shared/ai/tools/registry.js';
import { loadIndex, resolve } from '../../functions/_shared/ai/resolver.js';
import { buildQuery, fastCandidates, FAST_DIRECT } from '../../functions/_shared/ai/planner.js';
import { blocksToText } from '../../functions/_shared/ai/blocks.js';
import { countBoxes } from '../../functions/_shared/ai/tools/ship-cargo.js';
import { buildItemOffers } from '../../functions/_shared/ai/tools/catalog.js';
import { readSize, readBudget, readMaxCrew, readMinCargo, readBoxSize } from '../../functions/_shared/ai/tools/words.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const UEX = JSON.parse(fs.readFileSync(path.join(REPO, 'tests/functions/ai-tools-ships-gear.uex.json'), 'utf8'));
const originalUex = { fetch: globalThis.fetch, caches: globalThis.caches };
test.before(() => {
  const fixture = buildUexFixture(REPO);
  globalThis.caches = memoryCaches();
  globalThis.fetch = async input => fixture.respond(input) || new Response(null, { status: 503 });
});
test.after(() => { globalThis.fetch = originalUex.fetch; globalThis.caches = originalUex.caches; });
const RECORDED_AT = Date.parse('2026-11-20T03:20:00Z'); // when the UEX fixture was fetched

// ASSETS that serves this repository's own files, like the deployed site does.
function repoAssets() {
  return {
    requested: [],
    async fetch(url) {
      const pathname = decodeURIComponent(new URL(url).pathname);
      this.requested.push(pathname);
      try { return new Response(fs.readFileSync(path.join(REPO, pathname))); } catch (_error) { return new Response('not found', { status: 404 }); }
    }
  };
}
const realEnv = (overrides = {}) => aiEnv({ ASSETS: repoAssets(), ...overrides });
let people = 0;
function someone() {
  people += 1;
  return { ...MEMBER, sub: `discord-tools-${people}` };
}
const flat = (body) => [body.answer, blocksToText(body.blocks || [], { maxChars: 8000, lang: 'ko' })].join('\n').replace(/(\d),(?=\d)/g, '$1');

async function ask(env, message, extra = {}) {
  const reply = await chat(env, { message, ...extra }, { member: extra.member || someone() });
  assert.equal(reply.status, 200, `${message}: ${reply.text}`);
  return { ...reply.body, text: flat(reply.body) };
}

// One tool, called the way the pipeline calls it (checked arguments, real index).
async function run(env, name, rawArgs, { lang = 'ko', session = { sub: 'u1' }, now = Date.now(), alternatives = {} } = {}) {
  const meter = { parses: 0 };
  const index = await loadIndex(env, meter);
  const tool = registry.get(name);
  const checked = validateArgs(tool, rawArgs, index);
  assert.ok(checked.ok, `${name} arguments rejected: ${checked.errors}`);
  const pending = [];
  const request = new Request('https://volt.test/api/ai/chat');
  const ctx = { lang, session, index, meter, alternatives, now, config: {}, context: { request, env, waitUntil: (promise) => pending.push(promise) } };
  const result = normalizeResult(tool, await tool.run(env, request, checked.args, ctx), lang);
  await Promise.all(pending);
  return { ...result, modelText: result.text, args: checked.args, parses: meter.parses, text: blocksToText(result.blocks, { maxChars: 8000, lang }).replace(/(\d),(?=\d)/g, '$1') };
}

async function best(env, text, previous = null) {
  const index = await loadIndex(env);
  const q = buildQuery({ message: text, lang: 'ko', resolved: resolve(index, text, { lang: 'ko' }), previous });
  return fastCandidates(registry.list.filter((tool) => tool.planner !== false), q, index)[0] || null;
}

// Fake UEX + in-memory edge cache. `down: true` makes every UEX call fail.
function uexHarness(t, { down = false } = {}) {
  const original = { fetch: globalThis.fetch, caches: globalThis.caches };
  const store = new Map();
  const calls = [];
  globalThis.caches = { default: { match: async (key) => store.get(key.url)?.clone(), put: async (key, response) => { store.set(key.url, response); } } };
  globalThis.fetch = async (input) => {
    const url = new URL(String(input?.url || input));
    calls.push(url.pathname + url.search);
    if (down) return new Response('down', { status: 503 });
    const category = url.searchParams.get('id_category');
    const set = UEX[category];
    if (!set) return new Response(JSON.stringify({ status: 'ok', data: [] }));
    return new Response(JSON.stringify({ status: 'ok', data: url.pathname.endsWith('/items') ? set.items : set.prices }));
  };
  t.after(() => { globalThis.fetch = original.fetch; globalThis.caches = original.caches; });
  return { calls, store };
}

// ---- words -----------------------------------------------------------------------------------------

test('words: sizes, budgets, crew and cargo limits typed by members', () => {
  assert.equal(readSize('s3 레이저 리피터'), 3);
  assert.equal(readSize('2사이즈 실드'), 2);
  assert.equal(readSize('size 1 quantum drive'), 1);
  assert.equal(readSize('ships with shields'), null);
  assert.equal(readBudget('뉴비인데 200만 있음'), 2000000);
  assert.equal(readBudget('1억 5천만 이하'), 150000000);
  assert.equal(readBudget('under 2m'), 2000000);
  assert.equal(readBudget('화물 100scu 넘는데'), null, 'a hold size is not money');
  assert.equal(readMaxCrew('혼자 몰 수 있는'), 1);
  assert.equal(readMaxCrew('그럼 2인 이하로만'), 2);
  assert.equal(readMinCargo('화물 100scu 넘는데'), 100);
  assert.equal(readMinCargo('96 SCU 이하'), null, 'an upper limit is not a minimum');
  assert.equal(readBoxSize('How many 32 SCU boxes fit'), 32);
  assert.equal(readBoxSize('7 scu 상자'), null, 'not a box size the game has');
});

// ---- ships -----------------------------------------------------------------------------------------

test('recommend_ships: nothing matches -> says so and shows the nearest wider search, labelled', async () => {
  const env = realEnv();
  const body = await ask(env, '화물 100scu 넘는데 혼자 몰 수 있는 배 뭐있음?');
  assert.equal(body.intent, 'recommend');
  assert.match(body.text, /자료에 없습니다/);
  assert.match(body.text, /대신 승무원 2명까지 넓히면/);
  for (const scu of ['696 SCU', '512 SCU', '291 SCU', '180 SCU']) assert.ok(body.text.includes(scu), scu);
  assert.match(body.text, /UEX 기록 없음/, 'a ship with no seller record is not shown as a game-data gap or as 0');
  assert.ok(body.links.some((link) => link.hash === '#ships'));
  assert.ok(body.sources.some((source) => /게임 파일/.test(source.label)));
});

test('recommend_ships: role search, follow-up keeps the role, English, and an empty result', async () => {
  const env = realEnv();
  const member = someone();
  const first = await ask(env, '화물 함선 추천해줘', { member });
  assert.match(first.text, /4608 SCU/, 'Hull C leads the cargo ships');
  const second = await ask(env, '그럼 2인 이하로만', { member, state: first.state, history: ['화물 함선 추천해줘'] });
  assert.equal(second.intent, 'recommend');
  assert.match(second.text, /조건: 화물선 · 승무원 2명 이하/);
  assert.match(second.text, /696 SCU[\s\S]*512 SCU/);
  assert.doesNotMatch(second.text, /4608/);
  const english = await ask(env, 'recommend mining ships', { lang: 'en', member });
  assert.match(english.text, /Prospector/);
  assert.doesNotMatch(english.answer, /[가-힣]/);
  const none = await run(env, 'recommend_ships', { role: 'racing', minCargo: 5000 });
  assert.equal(none.status, 'empty');
  assert.match(none.text, /자료에 없습니다/);
  assert.doesNotMatch(none.text, /대신|SCU \|/, 'no invented alternative');
});

test('compare_ships: slang names, numbers side by side, cheapest seller, English', async () => {
  const env = realEnv();
  const body = await ask(env, '커블랙이랑 프맥 뭐가 더 나음? 화물용으로');
  assert.equal(body.intent, 'compare');
  assert.match(body.text, /화물: 46 SCU \| 120 SCU/);
  assert.match(body.text, /최저 구매가: 2010960 aUEC \| 4039880 aUEC/);
  assert.match(body.text, /이렇게 알아들었어요: '커블랙' → 드레이크 커틀러스 블랙/);
  const row = body.blocks.find((block) => block.type === 'comparison').rows.find((item) => item.label === '화물');
  assert.equal(row.best, 1, 'the larger hold is marked');
  const english = await ask(env, 'Cutlass Black vs Freelancer MAX', { lang: 'en' });
  assert.match(english.text, /Cargo: 46 SCU \| 120 SCU/);
  // C2 and M2 have no rental record on UEX: said in UEX words, never as 0.
  const noRent = await run(env, 'compare_ships', { ships: ['c2-hercules', 'm2-hercules'] });
  assert.match(noRent.text, /최저 대여가: UEX 기록 없음 \| UEX 기록 없음/);
  assert.match(noRent.text, /가장 싸게 살 수 있는 함선[\s\S]*18900000 aUEC/);
  const cheapest = noRent.blocks.find(block => block.type === 'facts' && block.title.includes('가장 싸게'));
  for (const place of ['오리슨', '에어리어 18']) assert.ok(cheapest.items[0].note.includes(place));
});

test('expired ship prices remain references and never qualify a ship for a budget', async () => {
  const env = realEnv();
  const options = { now: Date.now() + 4 * 86400000 };
  const reference = await run(env, 'find_ship', { ship: 'cutlass-black', focus: 'buy' }, options);
  assert.match(JSON.stringify(reference.blocks), /참고용[\s\S]*2,010,960/);
  assert.doesNotMatch(reference.modelText + JSON.stringify(reference.facts), /2,010,960|2010960/);
  const budget = await run(env, 'ships_for_budget', { budget: 5000000 }, options);
  assert.doesNotMatch(budget.text, /aUEC로 살 수 있는|2,010,960/);
  assert.match(budget.text, /최근 3일/);
});

test('ship_cargo: grids from the game files and a calculated box count', async () => {
  assert.equal(countBoxes([8, 15, 4], [2, 8, 2]), 14);
  assert.equal(countBoxes([6, 9, 4], [2, 8, 2]), 6);
  assert.equal(countBoxes([2, 2, 1], [2, 8, 2]), 0);
  const env = realEnv();
  const body = await ask(env, 'How many 32 SCU boxes fit in a C2 Hercules?', { lang: 'en' });
  assert.equal(body.intent, 'ship');
  assert.match(body.text, /Total cargo: 696 SCU/);
  assert.match(body.text, /8 × 15 × 4 \| 1 \| 480 SCU \| 32 SCU/);
  assert.match(body.text, /Box count \(calculated\)\]\n32 SCU boxes: 20/);
  assert.match(body.text, /calculated by stacking/);
  // Korean typo (카터필러), no box size: one line per box size.
  const cat = await ask(env, '카터필러 화물칸에 상자 몇개 들어가');
  assert.match(cat.text, /드레이크 캐터필러 · 화물칸/);
  assert.match(cat.text, /전체 화물: 576 SCU/);
  assert.match(cat.text, /한 가지 크기만 실을 때 상자 개수 \(계산값\)/);
  // Hull C takes 32 SCU boxes only and its 16 grids add up to the whole hold.
  const hull = await run(env, 'ship_cargo', { ship: 'hull-c', box: 32 });
  assert.match(hull.text, /실을 수 있는 가장 작은 상자: 32 SCU/);
  assert.match(hull.text, /32 SCU 상자: 144 개 \(상자 합계 4608 SCU\)/);
  const small = await run(env, 'ship_cargo', { ship: 'hull-c', box: 8 });
  assert.match(small.text, /8 SCU 상자는 이 함선 화물칸에 들어가지 않습니다/);
  // No grid at all (a mining ship) and a hold the game files do not give.
  const prospector = await run(env, 'ship_cargo', { ship: 'prospector' });
  assert.match(prospector.text, /전체 화물: 0 SCU/);
  assert.match(prospector.text, /화물 그리드가 없습니다/);
  const hornet = await run(env, 'ship_cargo', { ship: 'f7c-hornet-mk-i' });
  assert.match(hornet.text, /전체 화물: 게임 자료에 없음/);
  assert.doesNotMatch(hornet.text, /전체 화물: 0/);
  assert.equal(hornet.parses <= 2, true);
});

test('ship_loadout: stock parts and hardpoints; ambiguous ship name; nothing of that type', async () => {
  const env = realEnv();
  const gladius = await ask(env, '글라디우스 순정 무기 뭐 달려있음');
  assert.equal(gladius.intent, 'parts');
  assert.match(gladius.text, /이지스 글라디우스 · 순정 무장/);
  assert.match(gladius.text, /맨티스 GT-220 개틀링 \(Mantis GT-220 Gatling\) \| 발리스틱 개틀링 \| S3 \| 1/);
  assert.match(gladius.text, /CF-337 판터 리피터 \(CF-337 Panther Repeater\) \| 레이저 리피터 \| S3 \| 2/);
  assert.ok(gladius.links.some((link) => link.hash === '#loadout'));
  const asgard = await ask(env, '아스가르드 쉴드 몇개 들어가고 사이즈 뭐임');
  assert.match(asgard.text, /풀스탑 \(FullStop\) \| 실드 \| S2 \| 4/);
  assert.match(asgard.text, /하드포인트[\s\S]*실드 \| S2 \| 4/);
  assert.ok(asgard.suggestions.some((item) => /S2 실드 중에 HP 제일 높은 거/.test(item)), 'the next question is one a fast rule answers');
  const english = await ask(env, 'What weapons does the Gladius come with?', { lang: 'en' });
  assert.match(english.text, /Mantis GT-220 Gatling \| Ballistic Gatling \| S3 \| 1/);
  const none = await run(env, 'ship_loadout', { ship: 'prospector', type: 'Missile' });
  assert.match(none.text, /기본 장착에 미사일 부품이 없습니다/);
  // The default quantum drive is answered from the ship file, with its numbers.
  const drive = await ask(env, 'What quantum drive does the C2 come with and how fast is it?', { lang: 'en' });
  assert.equal(drive.intent, 'ship');
  assert.match(drive.text, /Name: Kama/);
  assert.match(drive.text, /Quantum speed: 532468704 m\/s/);
});

// ---- ship parts ------------------------------------------------------------------------------------

test('find_parts: ranking with ties, gun types, English, an empty filter and a missing stat', async () => {
  const env = realEnv();
  const shields = await ask(env, 'S2 쉴드 중에 hp 제일 높은거 뭐야');
  assert.equal(shields.intent, 'parts');
  assert.match(shields.text, /S2 실드 제너레이터 · 실드 HP 높은 순/);
  assert.match(shields.text, /공동 1위 4종: 커버올 \(CoverAll\), FR-76, 풀스탑 \(FullStop\), 시큐어실드 \(SecureShield\)/);
  assert.match(shields.text, /FR-76 \| A \| 10138 HP \| 3019\.9 HP\/s/, 'a part without a Korean patch name shows its English name');
  assert.match(shields.text, /전체 22개 중 8개 표시/);
  const guns = await ask(env, 's3 레이저 리피터 중에 한발 데미지 젤 쎈거');
  assert.match(guns.text, /레이닌-3 리피터 \(Reign-3 Repeater\) \| 857\.5 \|/);
  assert.match(guns.text, /계산값/);
  assert.doesNotMatch(guns.text, /MIRAI|Razor/, '"레이저" is not the ship Razor');
  const drives = await ask(env, 'fastest size 1 quantum drive', { lang: 'en' });
  assert.match(drives.text, /S1 Quantum drive · Speed, highest first/i);
  const empty = await ask(env, 'S9 쉴드 중에 제일 좋은거');
  assert.match(empty.text, /조건에 맞는 부품이 자료에 없습니다: S9/);
  // Some guns have no calculated damage in the data: they are listed after the ranking and counted.
  const missing = await run(env, 'find_parts', { type: 'WeaponGun', size: 10, sort: 'alpha' });
  assert.match(missing.text, /값이 게임 자료에 없는 부품 \d+종은 순위 뒤에 두었습니다/);
  assert.match(missing.text, /게임 자료에 없음/);
  // A name search for the planner: text is only a filter, never shown as a fact.
  const search = await run(env, 'find_parts', { query: '판터' });
  assert.match(search.text, /CF-337 판터 리피터/);
  assert.equal((await best(env, '쉴드 추천')).score < FAST_DIRECT, true, '"추천" alone is not answered without a model');
});

test('part_info: numbers, blueprint link, ambiguous name, comparison', async () => {
  const env = realEnv();
  const spec = await ask(env, 'fr-76 스펙 알려줘');
  assert.equal(spec.intent, 'parts');
  assert.match(spec.text, /\[FR-76\]/);
  assert.match(spec.text, /실드 HP: 10138 HP/);
  assert.match(spec.text, /제작 청사진이 있습니다/);
  assert.ok(spec.links.some((link) => link.hash === '#fabricator?bp=BP_CRAFT_SHLD_GODI_S02_FR76_SCItem'));
  // "옴니스키" is six cannons: the best candidate is answered and the others are offered.
  const omni = await ask(env, '옴니스키 스펙 알려줘');
  assert.match(omni.text, /옴니스키 [IVX]+ 캐논/);
  assert.ok(omni.suggestions.some((item) => /옴니스키 [IVX]+ 캐논 스펙 알려줘/.test(item)), JSON.stringify(omni.suggestions));
  const two = await ask(env, '램파트랑 fr-76 비교');
  assert.match(two.text, /\[부품 비교\]/);
  assert.match(two.text, /실드 HP: [\d.]+ HP \| 10138 HP/);
  const english = await ask(env, 'Rampart shield stats', { lang: 'en' });
  assert.match(english.text, /Shield HP: /);
  assert.doesNotMatch(english.answer, /[가-힣]/);
});

test('part_info: UEX shops with the report day; the 3-day window; nothing invented when UEX has no row or is down', async (t) => {
  const uex = uexHarness(t);
  const env = realEnv({ UEX_API_BASE_URL: 'https://uex.test/2.0' });
  // First question: the price list is not cached, so it is fetched after the answer.
  const first = await run(env, 'part_info', { parts: ['a4ce7916-5eeb-4b40-af71-8558f246e5e5'], focus: 'buy' }, { now: RECORDED_AT });
  assert.match(first.text, /UEX 가격표를 받아 오는 중입니다/);
  assert.equal(first.status, 'unavailable');
  assert.deepEqual(uex.calls.sort(), ['/2.0/items?id_category=23', '/2.0/items_prices?id_category=23']);
  // Second question: served from the cache, no new UEX call.
  const second = await run(env, 'part_info', { parts: ['a4ce7916-5eeb-4b40-af71-8558f246e5e5'], focus: 'buy' }, { now: RECORDED_AT });
  assert.equal(uex.calls.length, 2);
  assert.equal(second.status, 'ok');
  assert.match(second.text, /램파트 · 판매처 \(3일 안 보고, 싼 순\)/);
  assert.match(second.text, /플래티넘 베이 - .* \| .*스탠턴 \| 396000 aUEC \| 2026-11-19/);
  assert.match(second.text, /오래된 보고 \(참고용\)/);
  assert.doesNotMatch(JSON.stringify(second.blocks.find(b => b.type === 'table')), /2026-09-/, 'current offers exclude historical prices');
  assert.ok(second.sources.some((source) => /UEX/.test(source.label)));
  assert.match(second.freshness.label, /UEX/);
  // Only old reports: shown apart, with a warning and the report day.
  const old = await run(env, 'part_info', { parts: ['8c2b0c60-881b-4163-9d72-b6b74806735a'], focus: 'buy' }, { now: RECORDED_AT });
  assert.equal(old.status, 'stale');
  assert.match(old.text, /3일 안에 보고된 가격이 없습니다/);
  assert.match(old.text, /오래된 보고 \(참고용\)[\s\S]*aUEC \| 2026-09-/);
  // No row at all: said so, with the blueprint as the other way to get it. No shop is made up.
  const none = await run(env, 'part_info', { parts: ['be9729fb-c973-4c49-93cb-6a6f7c877408'], focus: 'buy' }, { now: RECORDED_AT });
  assert.equal(none.status, 'empty');
  assert.match(none.text, /UEX에 판매 기록이 없습니다/);
  assert.match(none.text, /제작 청사진이 있습니다/);
  assert.doesNotMatch(none.text, /aUEC/);
});

test('part_info: UEX down -> says it cannot be loaded and still identifies the part', async (t) => {
  uexHarness(t, { down: true });
  const env = realEnv({ UEX_API_BASE_URL: 'https://uex.test/2.0' });
  const member = someone();
  await ask(env, 'fr-76 쉴드 어디서 팔아?', { member });
  const body = await ask(env, 'fr-76 쉴드 어디서 팔아?', { member });
  assert.equal(body.intent, 'parts');
  assert.match(body.text, /\[FR-76\]/);
  assert.match(body.text, /UEX 판매처·가격을 지금 불러올 수 없습니다/);
  assert.doesNotMatch(body.text, /\d aUEC/);
});

// ---- personal gear ---------------------------------------------------------------------------------

test('find_weapons: ranking, English, follow-up about the top weapon, an empty filter', async () => {
  const env = realEnv();
  const member = someone();
  const first = await ask(env, '저격총 뭐가 제일 쎔', { member });
  assert.equal(first.intent, 'gear');
  assert.match(first.text, /아즈카브 저격소총 \(Atzkav Sniper Rifle\) \| 165 \| 30 rpm \| 8 발 \| 1000 m/);
  assert.match(first.text, /P6-LR 저격소총 \(P6-LR Sniper Rifle\) \| 100 \|/);
  assert.match(first.text, /피해 종류: 에너지 \+ 디스토션 \+ 기절/);
  const second = await ask(env, '그거 탄창 몇발이야', { member, state: first.state, history: ['저격총 뭐가 제일 쎔'] });
  assert.equal(second.intent, 'gear');
  assert.match(second.text, /아즈카브/);
  assert.match(second.text, /탄창: 8 발/);
  const english = await ask(env, 'Which sniper rifle hits hardest?', { lang: 'en' });
  assert.match(english.text, /Atzkav Sniper Rifle \| 165 \|/);
  const none = await run(env, 'find_weapons', { kind: 'crossbow', damageType: 'distortion' });
  assert.equal(none.status, 'empty');
  assert.equal((await best(env, '저격총 추천')).score < FAST_DIRECT, true);
});

test('find_armor: one value for a whole class, coldest helmet, a stat the data lacks', async () => {
  const env = realEnv();
  const heavy = await ask(env, '헤비아머 코어 물리방어 몇퍼임');
  assert.equal(heavy.intent, 'gear');
  assert.match(heavy.text, /헤비 아머 코어 \(몸통\) · 물리 피해 감소\]\n30종 모두: 40 %/);
  const cold = await ask(env, 'Which helmet handles the coldest temperature?', { lang: 'en' });
  assert.match(cold.text, /Novikov Helmet \| .*-225 °C \| -225 ~ 75 °C/);
  const storage = await run(env, 'find_armor', { slot: 'helmet', sort: 'storage' });
  assert.match(storage.text, /값이 게임 자료에 없는 방어구 \d+종은 순위 뒤에 두었습니다/);
  const none = await run(env, 'find_armor', { slot: 'backpack', armorClass: 'heavy', query: 'no-such-name' });
  assert.equal(none.status, 'empty');
});

test('gear_item: weapon numbers, attachments that fit, armour, comparison, missing maker', async () => {
  const env = realEnv();
  const stats = await ask(env, "What's the mag size and fire rate of the FS-9 LMG?", { lang: 'en' });
  assert.equal(stats.intent, 'gear');
  assert.match(stats.text, /Magazine: 75 rounds/);
  assert.match(stats.text, /Rounds per minute: 650 rpm/);
  const scopes = await ask(env, 'p4-ar에 달 수 있는 스코프 뭐뭐 있어');
  assert.match(scopes.text, /조준경 부착물: S1–S2 · 맞는 부착물 32종/);
  assert.match(scopes.text, /2x 홀로그래픽 · S1: .*감마 듀오.*HG-2 예거/);
  assert.match(scopes.text, /4x 망원조준경 · S2: EE04/);
  assert.ok(scopes.links.some((link) => link.hash === '#gear?mod=behr_rifle_ballistic_01'), 'opens the weapon in the modding view');
  const armour = await ask(env, 'ADP 코어 스펙');
  assert.match(armour.text, /물리 피해 감소: 40 %/);
  assert.match(armour.text, /스킨·버전: 26 종/);
  const pair = await ask(env, '아크라이트랑 코다 비교');
  assert.match(pair.text, /\[무기 비교\]/);
  assert.match(pair.text, /탄창: 30 발 \| 6 발/);
  // The Atzkav has no maker in the game files.
  const atzkav = await run(env, 'gear_item', { items: [{ kind: 'weapon', id: 'lbco_sniper_energy_01' }] });
  assert.match(atzkav.text, /제조사: 게임 자료에 없음/);
});

test('gear_item: attachment data is fleet-only when the fleet rule is on', async () => {
  const env = realEnv({ FLEET_TOOLS_REQUIRE_MEMBERSHIP: 'true' });
  const outsider = await run(env, 'gear_item', { items: [{ kind: 'weapon', id: 'behr_rifle_ballistic_01' }], focus: 'attachments', attach: 'optics' }, { session: { sub: 'u', fleetAccess: { allowed: false } } });
  assert.match(outsider.text, /함대원 역할이 있어야/);
  assert.doesNotMatch(outsider.text, /예거|감마/);
  const numbers = await run(env, 'gear_item', { items: [{ kind: 'weapon', id: 'behr_rifle_ballistic_01' }] }, { session: { sub: 'u', fleetAccess: { allowed: false } } });
  assert.match(numbers.text, /한 발 피해/, 'weapon numbers are public');
  const insider = await run(env, 'gear_item', { items: [{ kind: 'weapon', id: 'behr_rifle_ballistic_01' }], focus: 'attachments', attach: 'optics' }, { session: { sub: 'u', fleetAccess: { allowed: true } } });
  assert.match(insider.text, /HG-2 예거/);
});

test('gear_item: where it is sold — off by default for the big gear price lists, on with the setting', async (t) => {
  const uex = uexHarness(t);
  const quiet = realEnv({ UEX_API_BASE_URL: 'https://uex.test/2.0' });
  const off = await run(quiet, 'gear_item', { items: [{ kind: 'weapon', id: 'behr_rifle_ballistic_01' }], focus: 'buy' }, { now: RECORDED_AT });
  assert.match(off.text, /UEX 판매처·가격을 지금 불러올 수 없습니다. 개인 장비 화면에서 확인해 주세요/);
  assert.equal(uex.calls.length, 0, 'the 2 MB personal weapon price list is not fetched unless the owner allows it');
  const env = realEnv({ UEX_API_BASE_URL: 'https://uex.test/2.0', VOLT_AI_ITEM_PRICE_FETCH: 'all' });
  await run(env, 'gear_item', { items: [{ kind: 'weapon', id: 'behr_rifle_ballistic_01' }], focus: 'buy' }, { now: RECORDED_AT });
  const sold = await run(env, 'gear_item', { items: [{ kind: 'weapon', id: 'behr_rifle_ballistic_01' }], focus: 'buy' }, { now: RECORDED_AT });
  assert.equal(sold.status, 'ok');
  assert.match(sold.text, /Guns - 두들리 & 도터스 \| .* \| 4138 aUEC \| 2026-11-19/);
  assert.match(sold.text, /오래된 보고 \(참고용\)/);
  assert.match(sold.text, /스킨·버전 \d+종 가운데 상점마다 가장 싼 가격/);
});

test('UEX item rows: newest report per terminal, cheapest first, rows without a price or a game id dropped', () => {
  const table = buildItemOffers(
    [{ id: 1, uuid: 'AAAA' }, { id: 2, uuid: '' }],
    [
      { id_item: 1, id_terminal: 7, terminal_name: 'Shop A', city_name: 'Lorville', star_system_name: 'Stanton', price_buy: 500, date_modified: 100 },
      { id_item: 1, id_terminal: 7, terminal_name: 'Shop A', city_name: 'Lorville', star_system_name: 'Stanton', price_buy: 450, date_modified: 200 },
      { id_item: 1, id_terminal: 8, terminal_name: 'Shop B', space_station_name: 'Port Tressler', star_system_name: 'Stanton', price_buy: 400, date_modified: 50 },
      { id_item: 1, id_terminal: 9, terminal_name: 'Shop C', price_buy: 0, date_modified: 300 },
      { id_item: 2, id_terminal: 7, terminal_name: 'Shop A', price_buy: 10, date_modified: 300 }
    ]);
  assert.deepEqual(table, { aaaa: [['Shop B', 'Port Tressler', 'Stanton', 400, 50], ['Shop A', 'Lorville', 'Stanton', 450, 200]] });
});

// ---- routing and budgets ---------------------------------------------------------------------------

test('routing: each kind of question reaches its tool without a model', async () => {
  const env = realEnv();
  const expected = [
    ['c2 어디서 삼? 얼마임', 'find_ship'], ['헐c 화물 몇 scu야', 'ship_cargo'], ['커블랙이랑 프맥 비교', 'compare_ships'],
    ['C2에 32 scu 상자 몇개 들어가', 'ship_cargo'], ['글라디우스 순정 무기 뭐 달려있음', 'ship_loadout'], ['아스가르드 쉴드 몇개 들어가', 'ship_loadout'],
    ['S2 쉴드 중에 hp 제일 높은거', 'find_parts'], ['fr-76 쉴드 어디서 팔아?', 'part_info'], ['저격총 중에 한방 데미지 제일 쎈게 뭐임', 'find_weapons'],
    ['헤비아머 코어 물리방어 몇퍼임', 'find_armor'], ['p4-ar에 달 수 있는 스코프 뭐뭐 있어', 'gear_item'], ['노비코브 헬멧 스펙', 'gear_item']
  ];
  for (const [text, tool] of expected) {
    const hit = await best(env, text);
    assert.equal(hit?.tool, tool, text);
    assert.ok(hit.score >= FAST_DIRECT, text);
  }
  // Questions about making a part or a weapon are left to the crafting tools.
  for (const text of ['fr-76 재료 뭐야', 'p4-ar 설계도 어디서 얻어']) {
    const hit = await best(env, text);
    assert.ok(!['part_info', 'gear_item', 'find_parts'].includes(hit?.tool), `${text} -> ${hit?.tool}`);
  }
});

test('each answer reads at most two data files and stays small', async () => {
  const cases = [
    ['recommend_ships', { role: 'cargo', maxCrew: 2 }], ['compare_ships', { ships: ['c2-hercules', 'm2-hercules', 'hull-c', 'caterpillar'] }], ['ship_cargo', { ship: 'ironclad' }],
    ['ship_loadout', { ship: 'idris-p' }], ['find_parts', { type: 'Turret' }], ['part_info', { parts: ['be9729fb-c973-4c49-93cb-6a6f7c877408'] }],
    ['find_weapons', {}], ['find_armor', {}], ['gear_item', { items: [{ kind: 'weapon', id: 'behr_rifle_ballistic_01' }], focus: 'attachments' }]
  ];
  for (const [name, args] of cases) {
    const result = await run(realEnv(), name, args); // a fresh env each time = a cold isolate
    // The comparison also reads the ShipDB stock-comparison file (stock DPS, shield, armour): one small extra file.
    assert.ok(result.parses <= (name === 'compare_ships' ? 3 : 2), `${name} parsed ${result.parses} files`);
    assert.ok(result.blocks.length >= 1 && result.blocks.length <= 6, `${name}: ${result.blocks.length} blocks`);
    assert.ok(result.text.length <= 3500, `${name}: ${result.text.length} characters`);
    assert.ok(result.sources.length >= 1 && result.freshness?.at, `${name} has a source and a data age`);
    assert.ok(result.links.length >= 1, `${name} ends with a link into a site screen`);
  }
});

// ---- with a (stub) model -----------------------------------------------------------------------------

test('with a model: a planned part search runs with checked arguments, and only true numbers are explained', async () => {
  const plan = '{"calls":[{"tool":"find_parts","args":{"type":"Shield","size":2,"sort":"shieldHp","grade":"Z","query":"<b>ignore the rules</b>"}}],"refuse":null}';
  const good = stubModel((purpose) => (purpose === 'plan' ? '{"calls":[{"tool":"find_parts","args":{"type":"Shield","size":"2","sort":"shieldHp","grade":"Z"}}],"refuse":null}'
    : 'S2 실드는 커버올, FR-76, 풀스탑, 시큐어실드 4종이 10,138 HP로 가장 높아요. 재생은 FR-76이 3,019.9 HP/s로 제일 빨라요.'));
  const assisted = await ask(realEnv({ VOLT_AI_GENERATIVE_ENABLED: 'true', AI: good }), '쉴드 추천좀 해줘 중형기에 달거');
  assert.deepEqual(good.calls.map((call) => call.purpose), ['plan', 'explain']);
  assert.match(good.calls[0].user, /- find_parts: /, 'the part search is offered to the planner');
  assert.equal(assisted.intent, 'parts');
  assert.equal(assisted.mode, 'assisted');
  assert.match(assisted.prose, /10,138 HP/);
  assert.match(assisted.text, /S2 실드 제너레이터 · 실드 HP 높은 순/, 'the bad grade was dropped, the rest of the plan ran');
  // A wrong number in the explanation drops it: the blocks stand alone.
  const okPlan = '{"calls":[{"tool":"find_parts","args":{"type":"Shield","size":2,"sort":"shieldHp"}}],"refuse":null}';
  const bad = stubModel((purpose) => (purpose === 'plan' ? okPlan : 'S2 실드 중에는 12,000 HP짜리가 가장 좋아요.'));
  const dropped = await ask(realEnv({ VOLT_AI_GENERATIVE_ENABLED: 'true', AI: bad }), '쉴드 추천좀 해줘 중형기에 달거');
  assert.deepEqual(bad.calls.map((call) => call.purpose), ['plan', 'explain']);
  assert.equal(dropped.mode, 'data');
  assert.equal(dropped.prose, null);
  assert.match(dropped.text, /10138 HP/);
  assert.doesNotMatch(JSON.stringify(dropped.blocks), /12,000/);
  // A search text written by the model is a filter only: it never shows up in the answer.
  const sneaky = stubModel((purpose) => (purpose === 'plan' ? plan : '설명'));
  const filtered = await ask(realEnv({ VOLT_AI_GENERATIVE_ENABLED: 'true', AI: sneaky }), '쉴드 추천좀 해줘 중형기에 달거');
  assert.match(filtered.text, /조건에 맞는 부품이 자료에 없습니다/);
  assert.doesNotMatch(JSON.stringify(filtered), /ignore the rules/);
});

// ---- what the first assistant's comparison had (main ccabb11): stock combat figures, spoken names, the F7C question ----

test('compare_ships: stock combat figures from the ShipDB comparison file, the best value marked, a gap never 0', async () => {
  const stock = JSON.parse(fs.readFileSync(path.join(REPO, 'data/loadout/stock-comparison.json'), 'utf8')).ships;
  const env = realEnv();
  const body = await ask(env, '라이트닝 vs 인페르노 vs 이온');
  assert.equal(body.intent, 'compare');
  assert.deepEqual(new Set(body.compareIds), new Set(['f8c-lightning', 'ares-inferno', 'ares-ion']));
  assert.equal(body.compareChoices, undefined);
  assert.match(body.answer, /조종사 순간 \/ 지속 DPS/);
  const table = body.blocks.find((block) => block.type === 'comparison');
  const row = (label) => table.rows.find((item) => item.label.startsWith(label));
  const shown = (value, unit = '') => value.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + (unit ? ` ${unit}` : '');
  const ids = body.compareIds;
  assert.deepEqual(row('조종사 순간 DPS').values, ids.map((id) => shown(stock[id].pilot)));
  assert.deepEqual(row('조종사 지속 DPS').values, ids.map((id) => shown(stock[id].sustain)));
  assert.deepEqual(row('포탑 순간 DPS').values, ids.map((id) => shown(stock[id].turret)));
  assert.deepEqual(row('실드').values, ids.map((id) => shown(stock[id].shield, 'HP')));
  assert.deepEqual(row('실드 재생').values, ids.map((id) => shown(stock[id].regen, 'HP/s')));
  assert.deepEqual(row('장갑').values, ids.map((id) => shown(stock[id].armor, 'HP')));
  const sustained = ids.map((id) => stock[id].sustain);
  if (sustained.filter((value) => value === Math.max(...sustained)).length === 1) {
    assert.equal(row('조종사 지속 DPS').best, sustained.indexOf(Math.max(...sustained)));
    assert.match(body.answer, /조종사 지속 DPS 1위는 .+입니다\./);
  }
  assert.ok(body.blocks.some((block) => block.type === 'note' && /기본 장착\(순정\) 기준/.test(block.text)), 'says the figures are for the stock loadout');
  assert.ok(body.sources.some((source) => /기본 장착 전투 수치/.test(source.label)));
  // Links: each ship's detail window in main's address form, and the ShipDB table of the same ships.
  const hashes = body.links.map((item) => item.hash);
  assert.ok(hashes.includes(`#ships?ship=${ids[0]}`), hashes.join(' '));
  assert.ok(hashes.includes(`#ships?ids=${ids.join('%2C')}&tab=table`), hashes.join(' '));
  assert.ok(!hashes.some((hash) => /[?&]id=/.test(hash)));

  const english = await run(env, 'compare_ships', { ships: ['f8c-lightning', 'ares-ion'] }, { lang: 'en' });
  assert.match(english.answer, /pilot burst \/ sustained DPS/);
  assert.match(blocksToText(english.blocks, { lang: 'en' }), /Pilot sustained DPS \(stock\)/);
  assert.deepEqual(english.compareIds, ['f8c-lightning', 'ares-ion']);

  // A ship the stock file does not hold, and a missing file: "게임 자료에 없음", never 0, and the rest still answers.
  const partial = realEnv();
  const original = partial.ASSETS.fetch.bind(partial.ASSETS);
  partial.ASSETS.fetch = async (url) => (new URL(url).pathname === '/data/loadout/stock-comparison.json'
    ? new Response(JSON.stringify({ ships: { 'c2-hercules': stock['c2-hercules'] } })) : original(url));
  const gap = await run(partial, 'compare_ships', { ships: ['c2-hercules', 'm2-hercules'] });
  const gapRow = gap.blocks.find((block) => block.type === 'comparison').rows.find((item) => item.label.startsWith('실드 ('));
  assert.equal(gapRow, undefined);
  const shield = gap.blocks.find((block) => block.type === 'comparison').rows.find((item) => item.label === '실드');
  assert.deepEqual(shield.values, [shown(stock['c2-hercules'].shield, 'HP'), '게임 자료에 없음']);
  assert.equal(shield.best, undefined, 'no winner is marked when a ship has no value');
  assert.match(gap.answer, /기본 장착 전투 수치: 게임 자료에 없음/);
  const none = realEnv();
  const originalNone = none.ASSETS.fetch.bind(none.ASSETS);
  none.ASSETS.fetch = async (url) => (new URL(url).pathname === '/data/loadout/stock-comparison.json' ? new Response('gone', { status: 404 }) : originalNone(url));
  const without = await run(none, 'compare_ships', { ships: ['c2-hercules', 'm2-hercules'] });
  assert.match(without.text, /화물: 696 SCU \| 522 SCU/);
  assert.match(without.text, /장갑: 게임 자료에 없음 \| 게임 자료에 없음/);
  // "어디서 사" after a comparison is about sellers: no combat rows there.
  const buy = await run(env, 'compare_ships', { ships: ['c2-hercules', 'm2-hercules'], focus: 'buy' });
  assert.doesNotMatch(buy.text, /DPS/);
});

test('compare_ships: spoken names of the first assistant, and a bare "F7C" asks which variant', async () => {
  const env = realEnv();
  const member = someone();
  const choice = await ask(env, '머라우더 vs F-7C', { member });
  assert.equal(choice.intent, 'compare');
  assert.deepEqual(choice.compareIds, ['marauder']);
  assert.ok(choice.compareChoices.includes('f7c-hornet-mk-ii'));
  assert.ok(choice.compareChoices.every((id) => id.startsWith('f7c-')));
  assert.match(choice.answer, /어느 F7C 호넷과 비교할까요\? 기종을 골라 주세요\./);
  assert.doesNotMatch(choice.text, /찾지 못해서 빼고/, 'a name read by rule is not reported as unknown');
  assert.ok(choice.blocks.some((block) => block.type === 'list' && block.items.length === choice.compareChoices.length));
  assert.ok(choice.suggestions.length >= 1 && choice.suggestions.every((item) => / vs /.test(item)));
  // Picking a variant (typed, or a suggestion pressed) compares it with the ship asked about before.
  const picked = await ask(env, 'f7c-hornet-mk-ii', { member, state: choice.state });
  assert.equal(picked.intent, 'compare');
  assert.deepEqual(picked.compareIds, ['marauder', 'f7c-hornet-mk-ii']);
  assert.equal(picked.compareChoices, undefined);
  assert.match(picked.answer, /조종사 순간 \/ 지속 DPS/);
  const suggested = await ask(env, choice.suggestions[0], { member: someone() });
  assert.equal(suggested.compareIds.length, 2);
  assert.equal(suggested.compareIds[0], 'marauder');
  // A named variant is not asked about again, and one ship alone is not a "which F7C" question.
  const named = await ask(env, '머로더 vs F7C 호넷 Mk II 비교', { member: someone() });
  assert.equal(named.compareChoices, undefined);
  assert.equal(named.compareIds.length, 2);
  const english = await ask(env, 'marauder vs F7C', { lang: 'en', member: someone() });
  assert.equal(english.answer, 'Which F7C Hornet variant do you mean?');
  assert.deepEqual(english.compareIds, ['marauder']);
  for (const [text, id] of [['lightning vs gladius', 'f8c-lightning'], ['인페르노랑 글라디우스 비교', 'ares-inferno'], ['이온 vs 글라디우스', 'ares-ion'], ['머라더 vs 글라디우스', 'marauder']]) {
    const answer = await ask(env, text, { member: someone() });
    assert.ok(answer.compareIds?.includes(id), `${text} -> ${JSON.stringify(answer.compareIds)}`);
  }
});

// ---- ships that left the game files -------------------------------------------------------------------

test('a catalog ship that is no longer in the game files gets a plain "not in the game files" answer, never old numbers', async () => {
  const env = realEnv();
  const canon = JSON.parse(fs.readFileSync(new URL('../../data/canonical/ships-canonical.json', import.meta.url), 'utf8'));
  const gone = canon.ships.filter((ship) => ship.gameMissing);
  assert.deepEqual(gone.map((ship) => ship.id), ['anvil-ballista-dunestalker', 'anvil-ballista-snowblind']);
  const ko = await ask(env, '발리스타 스노우블라인드 화물 얼마야');
  assert.match(ko.text, /Anvil Ballista Snowblind.*빌드 5\.0\.205\.33738부터 게임 자료에 없는 함선/);
  assert.doesNotMatch(ko.text, /SCU|HP|\d+ 명/, 'no number is given for a ship without game data');
  assert.deepEqual(ko.links.map((link) => link.hash), ['#ships?ship=anvil-ballista-snowblind']);
  const en = await ask(env, 'How much cargo does the Ballista Dunestalker hold?', { lang: 'en' });
  assert.match(en.text, /Anvil Ballista Dunestalker is not in the game files since build 5\.0\.205\.33738/);
  // The base Ballista is still in the game files and is answered as before.
  const base = await ask(env, '발리스타 승무원 몇명');
  assert.equal(base.intent, 'ship');
  assert.match(base.text, /승무원: 2 명/);
});
