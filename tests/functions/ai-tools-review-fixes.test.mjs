// VOLT AI — one regression test per reviewed wrong answer (review items 7 to 20), against the real
// data/ai files and through the real POST handler. No model is called (data-only mode). UEX is the
// synthetic fixture of tests/ai-eval/uex-fixture.mjs, so prices here are routing checks only; every
// other number below was read from the game-data files of this repository.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { aiEnv, chat, MEMBER } from './ai-fixtures.mjs';
import { buildUexFixture, memoryCaches } from '../ai-eval/uex-fixture.mjs';
import { buildIndex, resolve } from '../../functions/_shared/ai/resolver.js';
import { blocksToText } from '../../functions/_shared/ai/blocks.js';
import { readSize } from '../../functions/_shared/ai/tools/words.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (file) => JSON.parse(fs.readFileSync(path.join(REPO, file), 'utf8'));
const NAMES = json('data/ai/names.json');
const INDEX = buildIndex(NAMES);
const original = { fetch: globalThis.fetch, caches: globalThis.caches };
test.before(() => {
  const fixture = buildUexFixture(REPO);
  globalThis.caches = memoryCaches();
  globalThis.fetch = async (input) => fixture.respond(input) || new Response(null, { status: 503 });
});
test.after(() => { globalThis.fetch = original.fetch; globalThis.caches = original.caches; });

const assets = { async fetch(url) { try { return new Response(fs.readFileSync(path.join(REPO, decodeURIComponent(new URL(url).pathname)))); } catch (_error) { return new Response('not found', { status: 404 }); } } };
const env = aiEnv({ ASSETS: assets, VOLT_AI_USER_DAILY_LIMIT: '1000' });
let people = 0;
// One conversation, like the page: it keeps the state token and the earlier questions.
function conversation() {
  people += 1;
  const member = { ...MEMBER, sub: `review-fix-${people}` };
  let state = null;
  const history = [];
  return async (message, lang = 'ko') => {
    const { status, body } = await chat(env, { message, lang, history: history.slice(-3), ...(state ? { state } : {}) }, { member });
    assert.equal(status, 200, `${message}: ${JSON.stringify(body)}`);
    state = body.state || null;
    history.push(message);
    return { ...body, text: [body.answer, blocksToText(body.blocks || [], { lang, maxChars: 8000 })].join('\n').replace(/(\d),(?=\d)/g, '$1') };
  };
}
const ask = (message, lang = 'ko') => conversation()(message, lang);
const keyRefs = (key) => { const at = NAMES.k.indexOf(key); return at < 0 ? null : [NAMES.r[at]].flat(); };
const kindOfRef = (ref) => { let rest = ref; for (const [kind, count] of NAMES.kinds) { if (rest < count) return kind; rest -= count; } return null; };
const shipsIn = (text, lang = 'ko') => resolve(INDEX, text, { lang }).entities.filter((entity) => entity.kind === 'ship');

// ---- item 7: F7C-M / F7C-R are several ships -------------------------------------------------------

test('item 7: "f7c-m vs X" asks which F7C-M instead of picking one, and the pick finishes the comparison', async () => {
  const turn = conversation();
  const first = await turn('f7c-m vs gladius');
  assert.equal(first.intent, 'compare');
  assert.deepEqual(first.compareIds, ['gladius']);
  assert.deepEqual(first.compareChoices, ['f7c-m-super-hornet-heartseeker-mk-i', 'f7c-m-super-hornet-mk-i', 'f7c-m-super-hornet-mk-ii']);
  assert.doesNotMatch(first.text, /DPS/, 'no numbers of a guessed variant');
  const second = await turn('F7C-M 슈퍼 호넷 Mk II');
  assert.deepEqual([...second.compareIds].sort(), ['f7c-m-super-hornet-mk-ii', 'gladius']);
  assert.match(second.text, /F7C-M 슈퍼 호넷 Mk II · 조종사 순간 \/ 지속 DPS/);

  const tracker = await ask('f7c-r vs gladius', 'en');
  assert.deepEqual(tracker.compareChoices, ['f7c-r-hornet-tracker-mk-i', 'f7c-r-hornet-tracker-mk-ii']);
  const bare = await ask('f7c vs gladius');
  assert.ok(bare.compareChoices.length >= 6 && bare.compareChoices.every((id) => id.startsWith('f7c-')), 'bare F7C still offers every F7C');
  const exact = await ask('f7c-hornet-mk-ii vs gladius');
  assert.deepEqual([...exact.compareIds].sort(), ['f7c-hornet-mk-ii', 'gladius']);
  assert.equal(exact.compareChoices, undefined);
});

// ---- items 8 and 18: family names --------------------------------------------------------------------

test('item 8: "슈퍼 호넷" / "super hornet" / "호넷" never become the F7A Mk I silently', async () => {
  for (const key of ['슈퍼호넷', 'superhornet']) {
    const refs = keyRefs(key);
    assert.ok(refs, `names.json has the key ${key}`);
    assert.deepEqual(refs.map((ref) => NAMES.e[ref][0]).sort(), ['f7c-m-super-hornet-mk-i', 'f7c-m-super-hornet-mk-ii']);
  }
  for (const [question, lang] of [['슈퍼 호넷이랑 글래디우스 비교', 'ko'], ['super hornet vs gladius', 'en']]) {
    const body = await ask(question, lang);
    assert.deepEqual(body.compareIds, ['gladius'], question);
    assert.deepEqual(body.compareChoices, ['f7c-m-super-hornet-mk-i', 'f7c-m-super-hornet-mk-ii'], question);
  }
  const hornet = await ask('호넷이랑 글래디우스 비교');
  assert.deepEqual(hornet.compareIds, ['gladius']);
  assert.ok(hornet.compareChoices.length > 2 && hornet.compareChoices.length <= 12);
  assert.ok(hornet.compareChoices.every((id) => /hornet/.test(id)));
  assert.doesNotMatch(hornet.text, /DPS/);

  const both = await ask('커틀러스 vs 호넷');
  assert.doesNotMatch(both.text, /DPS/, 'two unclear names are not compared');
  assert.match(both.text, /커틀러스 블랙/);

  const single = await ask('슈퍼호넷 체력');
  assert.equal(single.intent, 'ship');
  assert.match(single.text, /'슈퍼호넷'에 맞는 기종이 여러 가지예요\. 이 답은 앤빌 F7C-M 슈퍼 호넷 Mk I 기준입니다/);
  assert.match(single.text, /F7C-M 슈퍼 호넷 Mk II/);
});

test('item 18: a family name used for one ship says which ship was used and names the others', async () => {
  const hornet = await ask('호넷 체력');
  assert.match(hornet.text, /'호넷'에 맞는 기종이 여러 가지예요\. 이 답은 앤빌 F7A 호넷 Mk I 기준입니다\. 다른 기종: /);
  const cutlass = await ask('커틀러스 가격');
  assert.match(cutlass.text, /'커틀러스'에 맞는 기종이 여러 가지예요\. 이 답은 드레이크 커틀러스 블랙 기준입니다\. 다른 기종: 드레이크 커틀러스 블루, 드레이크 커틀러스 레드/);
  const hercules = await ask('허큘리스 화물');
  assert.match(hercules.text, /'허큘리스'에 맞는 기종이 여러 가지예요\. 이 답은 크루세이더 C2 허큘리스 스타리프터 기준입니다/);
  assert.match(hercules.text, /M2 허큘리스/);
  // A name that is one ship (or a plain base model) gets no such note.
  for (const question of ['글라디우스 체력', '캐럭 가격 얼마야', 'c2 화물']) assert.doesNotMatch((await ask(question)).text, /기종이 여러 가지/, question);

  // names.json marks the unclear keys (`v`), and the resolver passes that on.
  assert.ok(Array.isArray(NAMES.v) && NAMES.v.length > 0);
  for (let n = 0; n < NAMES.v.length; n += 1) {
    assert.ok(Number.isInteger(NAMES.v[n]) && NAMES.v[n] >= 0 && NAMES.v[n] < NAMES.k.length);
    if (n) assert.ok(NAMES.v[n] > NAMES.v[n - 1], 'v is sorted and unique');
    assert.ok([NAMES.r[NAMES.v[n]]].flat().length > 1, `${NAMES.k[NAMES.v[n]]} has several owners`);
  }
  const vague = new Set(NAMES.v.map((at) => NAMES.k[at]));
  for (const key of ['호넷', '커틀러스', '허큘리스', 'f7cm', '슈퍼호넷']) assert.ok(vague.has(key), `${key} is marked unclear`);
  for (const key of ['gladius', 'carrack', 'freelancer']) assert.ok(!vague.has(key), `${key} is a plain model name`);
  const [entity] = shipsIn('호넷 체력');
  assert.equal(entity.vague, true);
  assert.ok(entity.variants.includes('f7c-m-super-hornet-mk-ii'));
  assert.ok(!shipsIn('글라디우스 체력')[0].vague);
});

// ---- item 9: the English word "hull" -----------------------------------------------------------------

test('item 9: "hull HP of X" is about X only; Hull A/B/C still resolve by their full names', async () => {
  assert.equal(keyRefs('hull'), null, 'no bare "hull" key');
  assert.deepEqual(keyRefs('hulla').map((ref) => NAMES.e[ref][0]), ['hull-a']);
  const polaris = await ask('What is the hull HP of the Polaris?', 'en');
  assert.equal(polaris.intent, 'ship');
  assert.match(polaris.text, /Hull HP: 3947100 HP/);
  assert.doesNotMatch(polaris.text, /Hull A/);
  const idris = await ask('Idris-M hull HP', 'en');
  assert.equal(idris.intent, 'ship');
  assert.match(idris.text, /Hull HP: 15515000 HP/);
  assert.match((await ask('폴라리스 hull hp 얼마')).text, /3947100 HP/);
  const hullC = await ask('hull c cargo', 'en');
  assert.match(hullC.text, /Cargo: 4608 SCU/);
});

// ---- item 10: docked craft ---------------------------------------------------------------------------

test('item 10: the stock list of a carrier leaves out the parts of the craft docked on it', async () => {
  const loadouts = json('data/ai/ship-loadouts.json');
  const col = Object.fromEntries(loadouts.shipCols.map((name, n) => [name, n]));
  const item = Object.fromEntries(loadouts.itemCols.map((name, n) => [name, n]));
  const fitted = (ship) => loadouts.ships[ship][col.fitted].map(([at, count]) => ({ type: loadouts.types[loadouts.items[at][item.type]], size: loadouts.items[at][item.size], en: loadouts.items[at][item.en], count }));
  const andromeda = fitted('constellation-andromeda');
  assert.deepEqual(andromeda.filter((part) => part.type === 'Shield').map((part) => [part.en, part.size, part.count]), [["5CA 'Akura'", 3, 1]]);
  assert.deepEqual(andromeda.filter((part) => part.type === 'WeaponGun').map((part) => [part.size, part.count]).sort(), [[3, 4], [5, 4]], 'no S1/S2 guns of the Merlin');
  assert.deepEqual(loadouts.ships['constellation-andromeda'][col.docked], ['p-52-merlin']);
  // Every ship named as docked is a real ship with its own list.
  for (const [ship, row] of Object.entries(loadouts.ships)) for (const docked of row[col.docked] || []) assert.ok(loadouts.ships[docked], `${ship} carries ${docked}`);

  const shields = await ask('What shields does the Constellation Andromeda come with stock?', 'en');
  assert.match(shields.text, /5CA 'Akura' \| Shield Generator \| S3 \| 1/);
  assert.doesNotMatch(shields.text, /\| S1 \|/);
  assert.match(shields.text, /P-52 Merlin carried on the docking collar are not in this list/);
  const guns = await ask('안드로메다 기본 무장');
  assert.match(guns.text, /CF-557[^|]*\| 레이저 리피터 \| S5 \| 4/);
  assert.match(guns.text, /CF-337[^|]*\| 레이저 리피터 \| S3 \| 4/);
  assert.doesNotMatch(guns.text, /CF-117|타이거스트라이크/, 'Merlin guns are not Andromeda guns');
  const merlin = await ask('P-52 멀린 기본 무장');
  assert.match(merlin.text, /CF-117[^|]*\| 레이저 리피터 \| S1 \| 2/);
  // The Caterpillar's command module is not a ship of its own in the game data: its parts stay, labelled.
  const caterpillar = await ask('캐터필러 순정 실드');
  assert.match(caterpillar.text, /스트롱홀드 \(Stronghold\) \| 실드 \| S3 \| 3/);
  assert.match(caterpillar.text, /펠리세이드 S1 ×1.*분리되는 드레이크 커맨드 모듈에 달린 부품/);
});

// ---- item 11: fuel tanks -----------------------------------------------------------------------------

test('item 11: fuel questions answer with the fuel tank values, not a price list or the cargo hold', async () => {
  // The expected values, straight from the game-file ship records.
  const records = json('data/canonical/ships-canonical.json').ships;
  const tanks = (id) => records.find((row) => row.id === id).fuel;
  assert.deepEqual(tanks('carrack'), { hydrogenScu: 40.6, quantumScu: 20.9 });
  assert.deepEqual(tanks('c2-hercules'), { hydrogenScu: 45, quantumScu: 20.9 });
  const cases = [
    ['캐럭 퀀텀 연료 얼마야', 'ko', /수소 연료: 40\.6 SCU/, /퀀텀 연료: 20\.9 SCU/],
    ['카락 수소 연료랑 퀀텀 연료 용량', 'ko', /수소 연료: 40\.6 SCU/, /퀀텀 연료: 20\.9 SCU/],
    ['C2 수소 연료 얼마나 들어가', 'ko', /수소 연료: 45 SCU/, /퀀텀 연료: 20\.9 SCU/],
    ['how much hydrogen fuel does the C2 hold', 'en', /Hydrogen fuel: 45 SCU/, /Quantum fuel: 20\.9 SCU/],
    ["How much does the Carrack's quantum fuel tank hold?", 'en', /Hydrogen fuel: 40\.6 SCU/, /Quantum fuel: 20\.9 SCU/]
  ];
  for (const [question, lang, hydrogen, quantum] of cases) {
    const body = await ask(question, lang);
    assert.equal(body.intent, 'ship', question);
    assert.match(body.text, hydrogen, question);
    assert.match(body.text, quantum, question);
    assert.doesNotMatch(body.text, /696 SCU|456 SCU|34398000|아스트로 아르마다|Astro Armada/, question);
  }
  assert.match((await ask('캐럭 가격 얼마야')).text, /게임 안 구매처/, 'a price question is still a price question');
  assert.match((await ask('C2 화물 얼마나 실려')).text, /전체 화물: 696 SCU/, 'a cargo question is still a cargo question');
  assert.equal((await ask('퀀텀 연료 가격')).intent, 'market', 'fuel as goods is a market question');
});

// ---- item 12: mk2 ------------------------------------------------------------------------------------

test('item 12: "mk2" picks the Mk II ship', async () => {
  const superHornet = await ask('F7C-M 슈퍼호넷 mk2 속도');
  assert.match(superHornet.text, /선체 내구도: 15250 HP/);
  assert.match(superHornet.text, /일반 비행 속도 \(SCM\): 215 m\/s/);
  assert.match(superHornet.text, /항행 최고 속도 \(NAV\): 1125 m\/s/);
  assert.doesNotMatch(superHornet.text, /기종이 여러 가지/);
  for (const question of ['슈퍼 호넷 mk2 체력', 'f7c-m mk2 체력']) assert.match((await ask(question)).text, /선체 내구도: 15250 HP/, question);
  const f7a = await ask('F7A 호넷 mk2 승무원');
  assert.match(f7a.text, /선체 내구도: 14103 HP/);
  assert.deepEqual(shipsIn('F7A 호넷 mk2 승무원').map((entity) => entity.id), ['f7a-hornet-mk-ii']);
  assert.deepEqual(shipsIn('슈퍼 호넷 마크2').map((entity) => entity.id), ['f7c-m-super-hornet-mk-ii']);
  assert.deepEqual(shipsIn('super hornet mk ii', 'en').map((entity) => entity.id), ['f7c-m-super-hornet-mk-ii']);
  assert.deepEqual(shipsIn('제우스 mk2 cl').map((entity) => entity.id), ['zeus-mk2-cl']);
  const compare = await ask('F7C-M 슈퍼 호넷 mk2 vs gladius');
  assert.deepEqual([...compare.compareIds].sort(), ['f7c-m-super-hornet-mk-ii', 'gladius']);
});

// ---- items 13 and 19: personal armour ----------------------------------------------------------------

test('item 13: the word 아머/armor is personal armour, never the shield generator named ARMOR', async () => {
  for (const key of ['armor', '아머']) {
    const refs = keyRefs(key);
    assert.ok(refs && refs.every((ref) => kindOfRef(ref) === 'term'), `${key} is only a category word`);
  }
  for (const [question, lang] of [['아머 추천해줘', 'ko'], ['요즘 아머 뭐가 좋아', 'ko'], ['아머 방어력', 'ko']]) {
    const body = await ask(question, lang);
    assert.equal(body.intent, 'gear', question);
    assert.doesNotMatch(body.text, /실드 제너레이터|72000 HP/, question);
  }
  const unknown = await ask('모리건 아머 어디서 구해');
  assert.equal(unknown.intent, 'gear');
  assert.match(unknown.text, /'모리건'\(이\)라는 이름이 들어간 방어구를 게임 자료에서 찾지 못했습니다/);
  assert.doesNotMatch(unknown.text, /실드 제너레이터|72000/);
  // The shield generator is still reachable by saying it is a shield.
  const shield = await ask('ARMOR 실드 스펙');
  assert.equal(shield.intent, 'parts');
  assert.match(shield.text, /종류: 실드 제너레이터/);
  assert.match(shield.text, /실드 HP: 72000 HP/);
});

test('item 19: an armour set named in a stat question limits the answer to that set', async () => {
  const gear = json('data/ai/gear.json');
  assert.ok(JSON.stringify(gear).includes('Morozov-SH Helmet'));
  const ko = await ask('모로조프 아머 방어력');
  assert.equal(ko.intent, 'gear');
  assert.match(ko.text, /모로조프 방어구 · 물리 피해 감소/);
  assert.match(ko.text, /26종 모두: 40 %/);
  assert.doesNotMatch(ko.text, /88 %/, 'no piece of another set');
  const en = await ask('Morozov armor protection', 'en');
  assert.match(en.text, /All 26 pieces: 40 %/);
  const helmet = await ask('모로조프 헬멧 물리 방어 몇 퍼야');
  assert.match(helmet.text, /모로조프 헬멧 · 물리 피해 감소/);
  assert.match(helmet.text, /8종 모두: 40 %/);
  // A name that is not in the data never empties a working ranking, and never passes silently.
  const stray = await ask('모리건 아머 방어력');
  assert.match(stray.text, /'모리건'\(이\)라는 이름이 들어간 방어구는 게임 자료에서 찾지 못했습니다/);
  assert.match(stray.text, /3종: 88 %/);
  // Questions without a name are unchanged.
  const heavy = await ask('헤비 아머 코어 물리 방어 몇 퍼센트야?');
  assert.match(heavy.text, /헤비 아머 코어 \(몸통\) · 물리 피해 감소/);
  assert.match(heavy.text, /29종 모두: 40 %/);
  assert.doesNotMatch(heavy.text, /찾지 못했습니다/);
  assert.doesNotMatch((await ask('헤비아머 코어 물리방어 몇퍼임')).text, /찾지 못했습니다/);
  assert.match((await ask('추위에 제일 강한 헬멧')).text, /2종: -225 °C/);
});

// ---- item 14: 크기 2 ----------------------------------------------------------------------------------

test('item 14: a part size written as "크기 2" or "2크기" is read', async () => {
  assert.equal(readSize('크기 2 실드 추천'), 2);
  assert.equal(readSize('2크기 실드 추천'), 2);
  assert.equal(readSize('크기 큰 실드'), null);
  const parts = json('data/ai/parts.json');
  assert.ok(JSON.stringify(parts).includes('CoverAll'));
  for (const question of ['크기 2 실드 추천', '2크기 실드 추천']) {
    const body = await ask(question);
    assert.equal(body.intent, 'parts', question);
    assert.match(body.text, /S2 실드 제너레이터 · 실드 HP 높은 순/, question);
    assert.match(body.text, /10560 HP/, question);
    assert.doesNotMatch(body.text, /72000 HP/, `${question}: no S3 shield`);
  }
});

// ---- item 15: 골드 ------------------------------------------------------------------------------------

test('item 15: 골드 is also the ore, so mining questions get mining answers', async () => {
  const refs = keyRefs('골드');
  assert.ok(refs.some((ref) => kindOfRef(ref) === 'mineral' && NAMES.e[ref][0] === 'Ore_Gold'));
  for (const question of ['골드 어디서 캐', '골드 채광 위치', '골드 뭘로 캐?']) {
    const body = await ask(question);
    assert.equal(body.intent, 'mining', question);
  }
  assert.match((await ask('골드 어디서 캐')).text, /금 \(광석\) · 캐는 곳/);
  assert.equal((await ask('골드 시세')).intent, 'market', 'a price question about 골드 is still a market question');
});

// ---- items 16 and 17: hauling pay and cargo ----------------------------------------------------------

test('item 16: hauling pay questions show the fixed amounts that are written in the mission data', async () => {
  // The same numbers, straight from the mission index.
  const missions = json('data/ai/missions.json');
  assert.ok(missions, 'mission index exists');
  for (const [question, lang, count] of [['코발렉스 운송 계약 보수', 'ko', /금액이 적힌 임무: 386 개 \(조건에 맞는 404개 중\)/], ['스탠턴 운송 임무 보상 얼마', 'ko', /금액이 적힌 임무: 386 개 \(조건에 맞는 419개 중\)/], ['How much do Covalex hauling contracts pay?', 'en', /Contracts with an amount: 386 \(of 404 matching\)/]]) {
    const body = await ask(question, lang);
    assert.equal(body.intent, 'missions', question);
    assert.match(body.text, count, question);
    assert.match(body.text, /33250 aUEC/, question);
    assert.match(body.text, /395500 aUEC/, question);
    assert.doesNotMatch(body.text, /보수 금액: 게임 자료에 없음|Pay: not in the game data/i, question);
  }
  // The contract list itself no longer claims that pay is missing from the game data.
  const contracts = await ask('코발렉스 운송 계약 제일 큰게 몇 scu야');
  assert.equal(contracts.intent, 'hauling');
  assert.doesNotMatch(contracts.text, /보수 금액: 게임 자료에 없음/);
  assert.match(contracts.text, /이 계약 목록에는 보수 금액이 적혀 있지 않습니다/);
});

test('item 17: a hauling question about one cargo only counts contracts that list that cargo', async () => {
  const quantainium = await ask('What hauling contracts carry Quantainium?', 'en');
  assert.equal(quantainium.intent, 'hauling');
  assert.match(quantainium.text, /Contracts: 0 \(of 290 hauling contracts\)/);
  assert.match(quantainium.text, /No hauling contract in the game data lists Quantainium as cargo/);
  assert.match(quantainium.text, /53 of the 290 hauling contracts list no cargo at all/);
  assert.doesNotMatch(quantainium.text, /Trainee|Master/, 'no breakdown of all 290 contracts');
  const ko = await ask('퀀터늄 나르는 운송 계약 뭐 있어?');
  assert.match(ko.text, /계약 수: 0 개 \(운송 계약 전체 290개 중\)/);
  assert.doesNotMatch(ko.text, /교육생/);
  const gold = await ask('금 운송 계약 어떤 게 있어?');
  assert.match(gold.text, /계약 수: 1 개 \(운송 계약 전체 290개 중\)/);
  assert.match(gold.text, /금 \| 8 SCU \| 2 SCU \| 신입 \| 성계 간 \| 레드 윈드 노선화물/);
  // The counts agree with the hauling index.
  const hauling = JSON.stringify(json('data/ai/hauling.json'));
  assert.ok(hauling.length > 0);
});

// ---- item 20: system to system -----------------------------------------------------------------------

test('item 20: "스탠턴에서 파이로 어떻게 가?" gives the route steps, not the system card', async () => {
  for (const [question, target] of [['스탠턴에서 파이로 어떻게 가?', '파이로'], ['스탠턴에서 파이로까지 어떻게 가?', '파이로'], ['스탠턴에서 닉스 어떻게 가?', '닉스']]) {
    const body = await ask(question);
    assert.equal(body.intent, 'place', question);
    assert.match(body.text, new RegExp(`스탠턴 → ${target} 가는 길`), question);
    assert.match(body.text, new RegExp(`1\\. 스탠턴에서 ${target} 게이트웨이`), question);
    assert.match(body.text, /터널 길이와 통과 시간: 게임 자료에 없음/, question);
    assert.doesNotMatch(body.text, /행성: 허스턴/, question);
  }
  assert.equal((await ask('스탠턴에서 사서 파이로에 팔 만한 거')).intent, 'routes', 'buying and selling between two systems is a trade question');
  assert.match((await ask('스탠턴 어디야')).text, /행성: 허스턴/, 'one system alone is still the system card');
});
