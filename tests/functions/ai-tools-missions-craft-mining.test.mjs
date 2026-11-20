// VOLT AI — mission, reputation, hauling, crafting and mining tools, against the real data/ai files.
// Every question goes through the real POST handler with no model (data-only mode) unless a test
// says otherwise. UEX is never called for real: it is either offline or a fixture.

import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiEnv, chat, stubModel, MEMBER } from './ai-fixtures.mjs';
import { buildIndex } from '../../functions/_shared/ai/resolver.js';
import { registry } from '../../functions/_shared/ai/tools/index.js';
import { blocksToText } from '../../functions/_shared/ai/blocks.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8');
const NAMES_INDEX = buildIndex(JSON.parse(read('data/ai/names.json')));

function repoAssets() {
  return {
    requested: [],
    async fetch(url) {
      const pathname = decodeURIComponent(new URL(url).pathname);
      this.requested.push(pathname);
      try { return new Response(read(pathname)); } catch (_error) { return new Response('not found', { status: 404 }); }
    }
  };
}

let memberNumber = 0;
const newMember = () => { memberNumber += 1; return { ...MEMBER, sub: `tool-test-${memberNumber}` }; };
const realEnv = (overrides = {}) => aiEnv({ ASSETS: repoAssets(), VOLT_AI_USER_DAILY_LIMIT: '1000', ...overrides });

// One conversation: ask(message, lang) keeps the state token and the earlier messages, like the page.
function conversation(env = realEnv()) {
  const member = newMember();
  let state = null;
  const history = [];
  return {
    env,
    async ask(message, lang = 'ko') {
      const { status, body } = await chat(env, { message, lang, history: history.slice(-3), ...(state ? { state } : {}) }, { member });
      assert.equal(status, 200, JSON.stringify(body));
      state = body.state || null;
      history.push(message);
      return { ...body, text: blocksToText(body.blocks || [], { lang, maxChars: 8000 }) };
    }
  };
}
const ask = (message, lang = 'ko', env = realEnv()) => conversation(env).ask(message, lang);

// A tool called directly, the way the pipeline calls it after checking the arguments.
async function run(name, args, { lang = 'ko', env = realEnv(), parses = 0, alternatives = {} } = {}) {
  const tool = registry.get(name);
  const ctx = { lang, index: NAMES_INDEX, meter: { parses }, alternatives, now: Date.now(), context: { request: new Request('https://volt.ceo/api/ai/chat'), env, waitUntil() {} } };
  const result = await tool.run(env, ctx.context.request, args, ctx);
  return { ...result, text: blocksToText(result.blocks || [], { lang, maxChars: 8000 }), ctx };
}
const missingItems = (body) => (body.blocks || []).flatMap((block) => (block.items || []).filter((item) => item.missing));
const dataFiles = (env) => [...new Set(env.ASSETS.requested.filter((file) => file.startsWith('/data/ai/')))];

// ---------------------------------------------------------------- missions

test('missions: what a faction offers — count, split by type and system, link into the mission screen', async () => {
  const body = await ask('폭스웰 미션 뭐뭐 있음');
  assert.equal(body.intent, 'missions');
  assert.match(body.text, /조건에 맞는 임무: 113 개/);
  assert.match(body.text, /용병: 105 개/);
  assert.match(body.text, /스탠턴: 63 개/);
  assert.match(body.text, /설계도를 주는 임무: 94 개/);
  assert.ok(body.links.some((link) => link.hash === '#missions?org=Lawful_FoxwellEnforcement'));
  assert.ok(body.sources.length && body.freshness?.at, 'source and data age are attached by code');
  assert.ok(body.blocks.some((block) => block.type === 'list' && block.items.every((item) => /^#missions\?m=/.test(item.hash))), 'examples open the mission');
});

test('missions: system + illegal filter, a ship-reward question, and the fixed-pay ranking in English', async () => {
  const pyro = await ask('파이로에 불법 임무 몇개나 있어');
  assert.match(pyro.text, /조건에 맞는 임무: 171 개/);
  assert.match(pyro.text, /헤드헌터즈: 168 개/);
  assert.ok(pyro.links.some((link) => link.hash === '#missions?flag=illegal&sys=Pyro'));

  const ships = await ask('위켈로 임무 중에 배 주는거 몇개야');
  assert.match(ships.text, /조건에 맞는 임무: 37 개/);

  const pay = await ask("What's the highest fixed-pay contract in the game files?", 'en');
  assert.equal(pay.intent, 'missions');
  assert.match(pay.text, /Master Rank - Medium Cargo Haul: Covalex · Hauling - Stellar · Stanton · pay 395,500 aUEC/);
  assert.match(pay.text, /Only 393 of these contracts have an amount in the game files/);
  assert.match(pay.text, /not in the game data/);
});

test('missions: a type word members use ("현상금") is read as the mission type; "미션 추천" alone is not guessed at', async () => {
  const bounty = await ask('현상금 미션 스탠턴에 몇개');
  assert.match(bounty.text, /스탠턴 · 현상금 사냥 임무/);
  assert.match(bounty.text, /조건에 맞는 임무: 27 개/);
  assert.ok(bounty.links.some((link) => link.hash === '#missions?sys=Stanton&type=BountyHunter'));
  const vague = await ask('미션 추천좀');
  assert.notEqual(vague.intent, 'missions');
});

test('missions: a search with no match says so and invents nothing', async () => {
  const none = await run('find_missions', { faction: 'Wikelo', system: 'nyx', legal: 'illegal' });
  assert.equal(none.status, 'empty');
  assert.equal(none.facts.count, 0);
  assert.match(none.text, /찾지 못했습니다/);
});

test('mission details: found by a quoted title; the pay that the game calculates reads "게임 자료에 없음"', async () => {
  const chatting = conversation();
  const cold = await chatting.ask('"전술 타격대 필요" 임무 조건 알려줘');
  assert.equal(cold.intent, 'missions');
  assert.match(cold.text, /의뢰 세력: 인터섹 디펜스 솔루션/);
  assert.match(cold.text, /임무가 나오는 성계: 닉스/);
  const pay = missingItems(cold).find((item) => item.label === '보수');
  assert.equal(pay?.value, '게임 자료에 없음');
  assert.doesNotMatch(cold.text, /보수: 0/);
  // Cold start: names.json and the search index used the two parses, so no shard was read.
  assert.deepEqual(dataFiles(chatting.env).sort(), ['/data/ai/missions.json', '/data/ai/names.json']);
  assert.match(cold.text, /임무 화면에서 확인할 수 있습니다/);

  // Warm isolate: one more parse is free, and the full record adds cooldown and the reward blueprints.
  const warm = await chatting.ask('"전술 타격대 필요" 임무 조건 알려줘');
  assert.ok(dataFiles(chatting.env).some((file) => /^\/data\/ai\/missions\/d\d\d\.json$/.test(file)));
  assert.match(warm.text, /보상 설계도 묶음 \(24종\)/);
  assert.match(warm.text, /끝낸 뒤 다시 받기까지: 게임 자료에 없음/);
  assert.match(warm.text, /하나가 나오는지 전부 주는지는 게임 자료에 없음/);
  assert.ok(warm.links.some((link) => /^#missions\?m=24ac3c24/.test(link.hash)));

  const english = await ask('Details of the "Tactical Strike Group Needed" mission', 'en');
  assert.match(english.text, /Giver: InterSec Defense Solutions/);

  const miss = await run('mission_details', { query: '세상에없는임무이름' });
  assert.equal(miss.status, 'not-found');
});

// ---------------------------------------------------------------- reputation

test('reputation: points for a rank, with the ladder; slang, an ambiguous rank name and English', async () => {
  const guild = await ask('바운티헌터 길드 평판 랭크 어떻게 됨? 길드원 되려면 몇점');
  assert.equal(guild.intent, 'reputation');
  assert.match(guild.text, /필요한 평판: 10,000 점/);
  assert.match(guild.text, /하급 길드원 \| 3,000/);
  assert.match(guild.text, /관문이 어떻게 열리는지는 게임 자료에 없음/);

  // "주니어" is also "주니어 계약자" (800) on another ladder: the hauling word decides.
  const junior = await ask('운송 평판 주니어 찍으려면 몇점 필요함');
  assert.match(junior.text, /주니어 등급 \(운송\)/);
  assert.match(junior.text, /필요한 평판: 250 점/);

  const head = await ask('How much standing do I need for Head Contractor?', 'en');
  assert.match(head.text, /Reputation needed: 38,000 points/);
  assert.match(head.text, /Rank below: Veteran Contractor · 15,000/);
  assert.match(head.text, /Next rank: Elite Contractor · 95,250/);
});

test('reputation: a ladder nobody pays into says "게임 자료에 없음"; a security force shows its rank pay bonus; no name lists the ladders', async () => {
  const unpaid = await run('reputation_ranks', { scope: 'ReputationScope_ShipCombat_HeadHunters' });
  assert.match(unpaid.text, /이 평판을 주는 임무: 게임 자료에 없음/);
  assert.match(unpaid.text, /3 랭크 \| 10,000/);

  // microTech's own contracts give no reputation; the files only tie it to the bounty ladder through a pay bonus.
  const force = await run('reputation_ranks', { faction: 'MicroTech' });
  assert.match(force.text, /마이크로텍 · 현상금 사냥 등급표/);
  assert.match(force.text, /등급에 따른 보수 추가 \(게임 파일 값\)/);
  assert.match(force.text, /마스터 추적자: \+20%/);

  const all = await run('reputation_ranks', {});
  assert.equal(all.status, 'ok');
  assert.match(all.text, /운송 \| 8 \| 마스터 \| 237,750/);
});

test('rank path: runs per rank step follow the rules of the rank progression screen', async () => {
  const fox = await ask('폭스웰 평판 올리려면 어떤 미션 해야돼');
  assert.equal(fox.intent, 'reputation');
  assert.match(fox.text, /반복 임무 합계: 39 회/);
  assert.match(fox.text, /중립 → 주니어 계약자: 8회 반복 — 평판 800 더 필요 · 한 번에 \+100/);
  assert.match(fox.text, /알려 주지 않아 0으로 계산/);
  assert.ok(fox.links.some((link) => link.hash === '#missions?pp=Lawful_FoxwellEnforcement.FactionReputationScope&pto=6&tab=path'));

  // The same numbers from the rule written out here: runs = ceil(need / best), reputation carries over.
  const result = await run('rank_path', { faction: 'Lawful_FoxwellEnforcement' });
  let reputation = 0;
  for (const [need, best, runs] of result.facts.steps) {
    assert.equal(runs, Math.ceil(need / best));
    reputation += runs * best;
  }
  assert.ok(reputation >= 95250);
  assert.equal(result.facts.total, result.facts.steps.reduce((sum, step) => sum + step[2], 0));

  const later = await run('rank_path', { faction: 'Lawful_FoxwellEnforcement', current: 6000, rank: 'FactionReputationScope#4' });
  assert.match(later.text, /지금 등급: 선임 계약자/);
  assert.match(later.text, /목표 등급: 베테랑 계약자 · 15,000/);
  assert.equal(later.facts.steps.length, 1);

  const done = await run('rank_path', { faction: 'Lawful_FoxwellEnforcement', current: 99999 });
  assert.match(done.text, /이미 목표 등급입니다/);
});

test('rank path: a ladder shared by several factions asks which faction; affinity is not calculated', async () => {
  const shared = await run('rank_path', { scope: 'FactionReputationScope' });
  assert.equal(shared.status, 'empty');
  assert.match(shared.text, /어느 세력인지 알려 주세요/);
  const affinity = await run('rank_path', { faction: 'Lawful_RedWindLinehaul', scope: 'ReputationScope_Affinity' });
  assert.equal(affinity.status, 'empty');
  assert.equal(affinity.facts.total, undefined);
});

// ---------------------------------------------------------------- hauling

test('hauling: contracts of a contractor by rank, and the largest single order (never a sum)', async () => {
  const red = await ask('레드윈드 계약 몇개 있고 등급별로 어케 나뉨');
  assert.equal(red.intent, 'hauling');
  assert.match(red.text, /계약 수: 221 개/);
  for (const line of ['교육생: 43 개', '신입: 40 개', '주니어: 40 개', '정직원: 23 개', '숙련직원: 39 개', '시니어: 24 개', '마스터: 12 개']) assert.ok(red.text.includes(line), line);

  const covalex = await ask('코발렉스 운송 계약 제일 큰게 몇 scu야');
  assert.match(covalex.text, /계약 수: 36 개/);
  assert.match(covalex.text, /농업 용품 \| 288 SCU \| 24 SCU \| 마스터/);
  assert.match(covalex.text, /합친 총량은 게임 자료에 없어 계산하지 않습니다/);
  assert.match(covalex.text, /최소 192 SCU \(상한 게임 자료에 없음\)/, 'an order without an upper limit is not shown as a fixed amount');
  assert.match(covalex.text, /보수 금액: 게임 자료에 없음/);
  assert.ok(covalex.links.some((link) => link.hash === '#hauling'));
});

test('hauling: what a rank can take in a system (English), and what opens at a rank as a follow-up', async () => {
  const rookie = await ask('What hauling contracts can I take as a Rookie in Pyro?', 'en');
  assert.equal(rookie.intent, 'hauling');
  // Open at Rookie = rank inside the contract's window, offered in a Pyro locality (two of them are also offered in another system).
  assert.match(rookie.text, /Contracts: 77 /);
  assert.match(rookie.text, /Need Rookie or lower: 80 \(includes 3 that are only offered at lower ranks\)/);
  assert.match(rookie.text, /Red Wind Linehaul: 69/);
  assert.match(rookie.text, /where a contract is offered, not its route/);

  const chatting = conversation();
  const ladder = await chatting.ask('운송 평판 등급 알려줘');
  assert.equal(ladder.intent, 'reputation');
  const opens = await chatting.ask('정직원 되면 새로 받을 수 있는 계약 몇개야');
  assert.equal(opens.intent, 'hauling');
  assert.match(opens.text, /정직원 등급에서 새로 열리는 운송 계약/);
  assert.match(opens.text, /계약 수: 29 개/);
});

test('hauling: a faction that is not a hauling contractor, and a rank of another ladder, are refused plainly', async () => {
  const other = await run('hauling_contracts', { contractor: 'Lawful_FoxwellEnforcement' });
  assert.equal(other.status, 'not-found');
  const wrongRank = await run('hauling_contracts', { rank: 'ReputationScope_Bounty_BountyHuntersGuild#4' });
  assert.equal(wrongRank.status, 'not-found');
  assert.match(wrongRank.text, /교육생 → 신입 → 주니어/);
});

// ---------------------------------------------------------------- crafting

test('blueprint: materials keep SCU and pieces apart; English names in an English answer', async () => {
  const cannon = await ask('옴니스키 III 캐논 만들려면 재료 뭐 필요해');
  assert.equal(cannon.intent, 'crafting');
  assert.match(cannon.text, /프레임: 아그리슘 0\.36 SCU/);
  assert.match(cannon.text, /이미터: 하다나이트 7 개/);
  assert.match(cannon.text, /조리개: 돌리빈 7 개/);
  assert.match(cannon.text, /제작 시간: 540 초/);
  assert.ok(cannon.links.some((link) => link.hash === '#fabricator?bp=BP_CRAFT_AMRS_LaserCannon_S1'));
  assert.ok(cannon.links.some((link) => /^#mining\?m=/.test(link.hash)));

  const scalpel = await ask('What materials do I need to craft a Scalpel sniper rifle?', 'en');
  assert.match(scalpel.text, /Frame: Taranite 0\.06 SCU/);
  assert.match(scalpel.text, /Stock: Hephaestanite 0\.02 SCU/);
  assert.match(scalpel.text, /Barrel: Iron 0\.03 SCU/);
  assert.match(scalpel.text, /Precision Parts: Hadanite 1 pcs/);
  assert.match(scalpel.text, /Craft time: 180 s/);
});

test('blueprint: how to get it — awarding missions, a default blueprint, an ambiguous name, no source in the data', async () => {
  // "옴니스키" alone matches six cannons: the answer names the one it used and offers the others.
  const omni = await ask('옴니스키 설계도 주는 미션 있음?');
  assert.match(omni.text, /전술 타격대 필요: 인터섹 디펜스 솔루션 · 용병 · 닉스/);
  assert.match(omni.text, /다른 설계도: 옴니스키 VI 캐논/);
  assert.match(omni.text, /하나가 나오는지 전부 주는지: 게임 자료에 없음/);
  assert.ok(omni.suggestions.some((text) => /옴니스키 VI 캐논/.test(text)));

  const scalpel = await ask('스칼펠 저격총 설계도 어디서 구함');
  assert.match(scalpel.text, /설계도를 주는 임무 \(계약 12개\)/);
  assert.match(scalpel.text, /헤드헌터즈 · 용병 · 파이로/);

  const stock = await ask('p4-ar 설계도는 어디서 얻어?');
  assert.match(stock.text, /처음부터 가지고 있는 기본 설계도/);
  assert.doesNotMatch(stock.text, /설계도를 주는 임무/);

  const unknown = await run('blueprint_info', { item: { kind: 'blueprint', id: 'BP_CRAFT_apar_hmg_ballistic_01' }, focus: 'obtain' });
  assert.match(unknown.text, /설계도 얻는 방법: 게임 자료에 없음/);
  assert.equal(unknown.blocks.find((block) => block.type === 'note' && block.kind === 'missing')?.kind, 'missing');

  // A weapon the names index knows but that has no blueprint at all.
  const toy = await run('blueprint_info', { item: { kind: 'weapon', id: 'lbco_pistol_energy_cen01' } });
  assert.equal(toy.status, 'not-found');
  assert.match(toy.text, /게임 자료에 없음/);
});

test('materials: what a mineral is used for, by kind, from the material, the mineral or slang', async () => {
  const hadanite = await ask('하다나이트로 뭐 만들 수 있음?');
  assert.equal(hadanite.intent, 'crafting');
  assert.match(hadanite.text, /설계도 수: 61 개/);
  assert.match(hadanite.text, /함선 무기: 43 개/);
  assert.match(hadanite.text, /개인 무기: 18 개/);
  assert.ok(hadanite.links.some((link) => link.hash === '#fabricator?mat=Hadanite'));

  const slang = await ask('퀀타로 뭐 만들 수 있어?');
  assert.equal(slang.intent, 'crafting');
  assert.match(slang.text, /퀀터늄를\(을\) 쓰는 설계도/);
  assert.match(slang.text, /분해해도 돌려받지 못하는 재료/);

  const english = await ask('What can I craft with Hadanite?', 'en');
  assert.match(english.text, /Blueprints: 61/);

  const notMaterial = await run('material_uses', { material: { kind: 'commodity', id: 'Widow' } });
  assert.equal(notMaterial.status, 'empty');
});

test('shopping list: several blueprints are added up per material and per unit', async () => {
  const both = await ask('옴니스키 III 캐논이랑 스칼펠 만들 재료 다 합쳐줘');
  assert.equal(both.intent, 'crafting');
  assert.match(both.text, /하다나이트 \| 8 개 \| 옴니스키 III 캐논, 스칼펠 저격소총/);
  assert.match(both.text, /아그리슘 \| 0\.36 SCU/);
  assert.match(both.text, /제작 시간 합계: 720 초/);
  assert.ok(both.links.some((link) => link.hash.startsWith('#fabricator?list=BP_CRAFT_AMRS_LaserCannon_S1.1')));

  const three = await run('craft_shopping_list', { items: ['BP_CRAFT_AMRS_LaserCannon_S1'], quantity: 3 });
  assert.match(three.text, /아그리슘 \| 1\.08 SCU/);
  assert.match(three.text, /하다나이트 \| 21 개/);
  assert.deepEqual(three.facts.totals.sort((a, b) => a - b), [1.08, 21, 21]);
});

test('dismantling: the game-file share, the time and the materials that never come back', async () => {
  const body = await ask('아이템 분해하면 재료 얼마나 돌려받아');
  assert.equal(body.intent, 'crafting');
  assert.match(body.text, /돌려받는 비율: 50% \(분해 효율 0\.5\)/);
  assert.match(body.text, /분해에 걸리는 시간: 15 초/);
  assert.match(body.text, /돌려받지 못하는 재료: 퀀터늄, 스틸레론/);
  assert.match(body.text, /게임 자료에 없음/);
});

// ---------------------------------------------------------------- mining

test('mining: where a mineral is mined — a typo is read and shown, English works, a place can be checked', async () => {
  const both = await ask('퀀터늄 어디서 캐고 어디서 정제해?');
  assert.match(both.text, /퀀터늄 \(원석\) · 캐는 곳/);
  assert.match(both.text, /정제소별 수율: 게임 자료에 없음/);

  const typo = await ask('콴타늄 어디서 캠?');
  assert.equal(typo.intent, 'mining');
  assert.match(typo.text, /이렇게 알아들었어요: '콴타늄' → 퀀터늄 \(원석\)/);
  assert.match(typo.text, /나오는 곳: 15 곳/);
  assert.match(typo.text, /아론 헤일로 \| 함선 채광 \| 퀀터늄 \(원석\) \| 2 % \| 5\.7~11\.7%, 28\.3~78\.3%/);
  assert.ok(typo.links.some((link) => link.hash === '#mining?m=Raw_Quantainium'));

  const hadanite = await ask('Where can I find Hadanite?', 'en');
  assert.match(hadanite.text, /Mining mode: hand mining/);
  assert.match(hadanite.text, /Daymar/);
  assert.match(hadanite.text, /6 % \| 50~100%/);

  const here = await ask('셀린에 하다나이트 있어?');
  assert.match(here.text, /셀린에서: 1 곳/);
  const notHere = await run('mineral_where', { mineral: 'Hadanite', at: { kind: 'region', id: 'AaronHalo' } });
  assert.equal(notHere.status, 'empty');
  assert.match(notHere.text, /나오는 곳으로 적혀 있지 않습니다. 다른 곳은 16곳/);
});

test('mining: traits are game-file values; how quality is drawn is "게임 자료에 없음"', async () => {
  const body = await ask('퀀타 불안정성이랑 저항 수치 알려줘');
  assert.match(body.text, /불안정성: 1,000/);
  assert.match(body.text, /저항: 0\.95/);
  assert.match(body.text, /품질 분포 \(스탠턴\): 최소 501 · 최대 1000 · 평균 500 · 표준편차 203/);
  assert.match(body.text, /어떻게 뽑히는지: 게임 자료에 없음/);
});

test('mining: what a place holds, by mining mode; a place without mining data says so', async () => {
  const halo = await ask('아론 헤일로에서 뭐 나옴');
  assert.equal(halo.intent, 'mining');
  assert.match(halo.text, /베릴 \(원석\) \| 18 %/);
  assert.match(halo.text, /퀀터늄 \(원석\) \| 2 % \| 퀀터늄 \(원석\) 5\.7~11\.7%, 28\.3~78\.3% · 베릴 \(원석\) 5~10%/);
  assert.ok(halo.links.some((link) => link.hash === '#mining?loc=AaronHalo'));
  assert.ok(halo.links.some((link) => link.hash === '#starmap?area=AaronHalo'));

  const daymar = await ask('What can I mine on Daymar?', 'en');
  assert.match(daymar.text, /Daymar · ship mining/);
  assert.match(daymar.text, /Daymar · hand mining/);
  assert.match(daymar.text, /Hadanite \| 6 %/);

  const city = await run('mining_location', { location: { kind: 'place', id: 'Stanton3_Area18' } });
  assert.equal(city.status, 'not-found');
  assert.match(city.text, /게임 자료에 없음/);
  const planet = await run('mining_location', { location: { kind: 'place', id: 'Stanton2' } });
  assert.equal(planet.status, 'not-found');
  assert.match(planet.text, /셀린, 데이마르, 옐라/);
});

test('scanner: candidates for a signal value, always with the warning that the rule is not in the game files', async () => {
  const body = await ask('스캐너에 3170 뜨는데 이거 무슨 돌임');
  assert.equal(body.intent, 'mining');
  assert.match(body.text, /퀀터늄 \(원석\) \| 함선 채광 \| 3,170 × 1/);
  assert.match(body.text, /규칙은 게임 자료에 없음/);
  assert.ok(body.links.some((link) => link.hash === '#mining?sv=3170&tab=sig'));
  // The answer remembers the mineral, so "그거 어디서 캐?" works.
  const chatting = conversation();
  await chatting.ask('스캐너에 3170 뜨는데 이거 무슨 돌임');
  const next = await chatting.ask('그거 어디서 캐?');
  assert.match(next.text, /퀀터늄 \(원석\) · 캐는 곳/);

  const hand = await run('scan_signal', { value: 3000 });
  assert.match(hand.text, /숫자만으로는 어떤 광물인지 가릴 수 없습니다/);
  const none = await run('scan_signal', { value: 3171 });
  assert.equal(none.status, 'empty');
  assert.match(none.text, /딱 맞는 암석 조합을 게임 자료에서 찾지 못했습니다/);
  assert.match(none.text, /가장 가까운 값/);
  assert.match(none.text, /규칙은 게임 자료에 없음/);
});

test('refinery: without UEX the yield is "게임 자료에 없음" and only the game-file refinery list is shown', async () => {
  const body = await ask('퀀터늄 정제 어디가 제일 좋음? 수율 높은데');
  assert.equal(body.intent, 'mining');
  assert.match(body.text, /정제소별 수율: 게임 자료에 없음/);
  assert.match(body.text, /스탠턴 \d+곳: ARC-L1 와이드 포레스트 스테이션, ARC-L2/);
  assert.match(body.text, /정제 창구가 실제로 열려 있다는 보장은 아닙니다/);
  assert.doesNotMatch(body.text, /[+-]\d+(\.\d+)?%/, 'no yield number without a UEX report');
  assert.equal(body.freshness?.status, 'unavailable');

  const gem = await run('best_refinery', { mineral: 'Hadanite' });
  assert.equal(gem.status, 'empty');
  assert.match(gem.text, /정제 후 상품이 없는 광물/);
});

test('refinery: with UEX reports the ranking carries each report date, marks old reports and names the source', async () => {
  const original = { fetch: globalThis.fetch, caches: globalThis.caches };
  const store = new Map();
  const now = Math.floor(Date.now() / 1000);
  const upstream = {
    refineries_yields: [
      { id_terminal: 11, id_commodity: 50, value: 7, commodity_name: 'Quantainium (Raw)', date_modified: now - 3600 },
      { id_terminal: 12, id_commodity: 50, value: -3, commodity_name: 'Quantainium (Raw)', date_modified: now - 40 * 86400 },
      { id_terminal: 13, id_commodity: 50, value: 2, commodity_name: 'Quantainium (Raw)', date_modified: now - 5 * 86400 },
      { id_terminal: 11, id_commodity: 51, value: 9, commodity_name: 'Gold (Ore)', date_modified: now - 3600 }
    ],
    refineries_methods: [{ id: 1, name: 'Cormack', code: 'CORM', rating_yield: 1, rating_cost: 2, rating_speed: 3 }],
    terminals: [
      { id: 11, type: 'refinery', name: 'Refinement Center - ARC-L1', nickname: 'ARC-L1', space_station_name: 'ARC-L1 Wide Forest Station', id_space_station: 5, star_system_name: 'Stanton', id_star_system: 68 },
      { id: 12, type: 'refinery', name: 'Refinement Center - CRU-L1', nickname: 'CRU-L1', space_station_name: 'CRU-L1 Ambitious Dream Station', id_space_station: 6, star_system_name: 'Stanton', id_star_system: 68 },
      { id: 13, type: 'refinery', name: 'Refinement Center - Somewhere New', nickname: 'Somewhere New', star_system_name: 'Pyro', id_star_system: 64 }
    ]
  };
  globalThis.caches = { default: { match: async (key) => store.get(key.url)?.clone(), put: async (key, response) => { store.set(key.url, response); } } };
  globalThis.fetch = async (url) => {
    const reply = upstream[String(url).replace('https://uex.test/2.0/', '')];
    return reply ? new Response(JSON.stringify({ status: 'ok', http_code: 200, data: reply })) : new Response('not found', { status: 404 });
  };
  try {
    const body = await ask('퀀터늄 정제 어디가 제일 좋음? 수율 높은데', 'ko', realEnv({ UEX_API_BASE_URL: 'https://uex.test/2.0' }));
    const day = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
    const rows = body.blocks.find((block) => block.type === 'table').rows;
    assert.deepEqual(rows.map((row) => row[2]), ['+7%', '+2%', '-3%'], 'best bonus first; a negative bonus is a real value');
    assert.equal(rows[0][0], 'ARC-L1 와이드 포레스트 스테이션');
    assert.equal(rows[0][3], day(now - 3600));
    assert.equal(rows[0][4], '게임 파일 · UEX 모두');
    assert.equal(rows[1][3], `${day(now - 5 * 86400)} (오래된 보고)`);
    assert.equal(rows[1][4], 'UEX에만 있음');
    assert.match(body.text, /UEX 이용자가 보고한 값\(%\)이며 게임 파일 값이 아닙니다/);
    assert.match(body.text, /보고 3건 중 2건은 3일보다 오래된 보고입니다/);
    assert.match(body.text, /실제 정제 수율과 시간: 게임 자료에 없음/);
    assert.ok(body.sources.some((source) => /^UEX 정제 수율 보고/.test(source.label) && /받아 옴/.test(source.detail)));
    assert.equal(body.freshness.label, 'UEX 정제 수율 보고 (가장 새 보고)');
    assert.ok(body.links.some((link) => link.hash === '#mining?ores=50&tab=ref'));
    assert.doesNotMatch(body.text, /\+9%/, 'another mineral\'s report is not shown');
  } finally {
    globalThis.fetch = original.fetch;
    globalThis.caches = original.caches;
  }
});

test('mining method: ships for solo mining (English), a ship mineral, and a hand-mined mineral that needs no ship', async () => {
  const solo = await ask('What ship should I use for solo mining?', 'en');
  assert.equal(solo.intent, 'mining');
  assert.match(solo.text, /Prospector \| spaceship \| Light Mining \| 1 \| 2,783,020 aUEC/);
  assert.match(solo.text, /Golem/);
  assert.match(solo.text, /ROC \| ground vehicle/);
  assert.match(solo.text, /Multi-crew mining ships: MOLE \(crew 4\)/);
  assert.match(solo.text, /UEX records stored with the ship data/);

  // Asked in a warm isolate (the names index is already parsed): mining.json + ships.json fit the two-parse budget.
  const warm = conversation();
  await warm.ask('혼자 채광하려면 무슨 배가 좋아?');
  const quant = await warm.ask('퀀터늄 뭘로 캐?');
  assert.match(quant.text, /채광 방식: 함선 채광/);
  assert.match(quant.text, /프로스펙터/);
  assert.doesNotMatch(quant.text, /ROC|로크/, 'ground vehicles are not offered for a ship-mined mineral');

  const gem = await ask('하다나이트 어떻게 캐?');
  assert.match(gem.text, /손 채광 광물입니다/);
  assert.ok(!gem.blocks.some((block) => block.type === 'table'), 'no ship table for a hand-mined mineral');
});

// ---------------------------------------------------------------- across tools

test('follow-ups: the previous answer\'s blueprint and mineral are remembered by id', async () => {
  const chatting = conversation();
  const recipe = await chatting.ask('옴니스키 III 캐논 재료 뭐야');
  assert.equal(recipe.intent, 'crafting');
  const where = await chatting.ask('하다나이트는 어디서 캐?');
  assert.equal(where.intent, 'mining');
  assert.match(where.text, /손 채광/);
  assert.match(where.text, /데이마르/);
  const refinery = await chatting.ask('그럼 정제는 어디가 좋아?');
  assert.match(refinery.text, /하다나이트은\(는\) 게임 자료에 정제 후 상품이 없는 광물/);

  const second = conversation();
  await second.ask('스칼펠 저격총 만들려면 재료 뭐 필요해');
  const source = await second.ask('그 설계도는 어디서 얻어?');
  assert.equal(source.intent, 'crafting');
  assert.match(source.text, /스칼펠 저격소총 설계도를 주는 임무/);
});

test('every tool reads at most one topic file next to the names index (two on a warm question that needs them)', async () => {
  const cases = [
    ['폭스웰 미션 뭐뭐 있음', ['missions.json']], ['바운티헌터 길드 길드원 되려면 몇점', ['reputation.json']], ['폭스웰 평판 올리려면 어떤 미션 해야돼', ['missions.json']],
    ['레드윈드 계약 몇개 있고 등급별로 어케 나뉨', ['hauling.json']], ['옴니스키 III 캐논 만들려면 재료 뭐 필요해', ['blueprints.json']], ['하다나이트로 뭐 만들 수 있음?', ['blueprints.json']],
    ['아이템 분해하면 재료 얼마나 돌려받아', ['blueprints.json']], ['콴타늄 어디서 캠?', ['mining.json']], ['아론 헤일로에서 뭐 나옴', ['mining.json']],
    ['스캐너에 3170 뜨는데 이거 무슨 돌임', ['mining.json']], ['퀀터늄 정제 어디가 제일 좋음?', ['mining.json']], ['혼자 채광하려면 무슨 배가 좋아?', ['ships.json']],
    ['퀀터늄 뭘로 캐?', ['mining.json']] // cold start: the ship table is left out rather than a third parse
  ];
  for (const [message, expected] of cases) {
    const env = realEnv();
    await ask(message, 'ko', env);
    assert.deepEqual(dataFiles(env).sort(), ['names.json', ...expected].map((file) => `/data/ai/${file}`).sort(), message);
    assert.ok(!env.ASSETS.requested.some((file) => file === '/data/contracts/missions.json' || file.startsWith('/data/external/')), message);
  }
});

test('fleet gate: with the fleet rule switched on, a member without the fleet role gets none of this data', async () => {
  const env = realEnv({ FLEET_TOOLS_REQUIRE_MEMBERSHIP: 'true' });
  for (const message of ['폭스웰 미션 뭐뭐 있음', '옴니스키 III 캐논 만들려면 재료 뭐 필요해', '콴타늄 어디서 캠?', '레드윈드 계약 몇개 있고 등급별로 어케 나뉨']) {
    const body = await ask(message, 'ko', env);
    assert.doesNotMatch(body.text, /113 개|0\.36 SCU|아론 헤일로|221 개/, message);
  }
});

test('with a model: an explanation that uses a number from the tool result is kept, an invented one is dropped', async () => {
  const good = stubModel((purpose) => (purpose === 'explain' ? '폭스웰 보안집행사 임무는 113개이고, 대부분 용병 임무(105개)예요.' : '{"calls":[]}'));
  const kept = await ask('폭스웰 미션 뭐뭐 있음', 'ko', realEnv({ VOLT_AI_GENERATIVE_ENABLED: 'true', AI: good }));
  assert.equal(kept.mode, 'assisted');
  assert.match(kept.prose, /113개/);

  const bad = stubModel((purpose) => (purpose === 'explain' ? '폭스웰 임무는 250개쯤 되고 보수는 평균 45,000 aUEC예요.' : '{"calls":[]}'));
  const dropped = await ask('폭스웰 미션 뭐뭐 있음', 'ko', realEnv({ VOLT_AI_GENERATIVE_ENABLED: 'true', AI: bad }));
  assert.equal(dropped.mode, 'data');
  assert.equal(dropped.prose, null);
  assert.match(dropped.text, /조건에 맞는 임무: 113 개/);
});

test('with a model: a free-form question is planned onto these tools with ids from the resolver only', async () => {
  const model = stubModel((purpose) => (purpose === 'plan'
    ? JSON.stringify({ calls: [{ tool: 'find_missions', args: { faction: 'Lawful_FoxwellEnforcement', system: 'pyro', query: 'ignored <b>' } }, { tool: 'blueprint_info', args: { item: '세상에 없는 총' } }], refuse: null })
    : '파이로에서 받을 수 있는 폭스웰 임무예요.'));
  const body = await ask('폭스웰 일거리 좀 파이로 쪽으로 정리해줄래', 'ko', realEnv({ VOLT_AI_GENERATIVE_ENABLED: 'true', AI: model }));
  assert.equal(body.intent, 'missions');
  assert.match(body.text, /폭스웰 보안집행사 · 파이로/);
  assert.ok(!body.blocks.some((block) => /세상에 없는 총/.test(JSON.stringify(block))), 'a name the model wrote is not passed on as an id');
  const plan = model.calls.find((call) => call.purpose === 'plan');
  assert.match(plan.user, /find_missions/);
});

test('wording members really use: a number with a comma, "평판 3000인데", an English "offer" question', async () => {
  const comma = await ask('scanner reads 8,540', 'en');
  assert.equal(comma.intent, 'mining');
  assert.ok(comma.links.some((link) => link.hash === '#mining?sv=8540&tab=sig'));
  const shipName = await ask('스캐너 400i 좋아?');
  assert.notEqual(shipName.intent, 'mining', 'a ship name with digits is not a scanner value');

  const mine = await ask('코발렉스 평판 3000인데 정직원 되려면 몇 번 해야돼');
  assert.equal(mine.intent, 'reputation');
  assert.match(mine.text, /지금 평판: 3,000 점/);
  assert.match(mine.text, /목표 등급: 정직원 · 5,250/);
  assert.ok(mine.links.some((link) => link.hash === '#missions?pp=Lawful_CovalexShipping.ReputationScope_Hauling&prep=3000&pto=4&tab=path'));
  assert.ok(!mine.blocks.some((block) => /운송 계약/.test(block.title || '')), 'a "how many runs" question is not also answered with the contract list');

  const offer = await ask('What does Foxwell offer?', 'en');
  assert.equal(offer.intent, 'missions');
  assert.match(offer.text, /Matching contracts: 113/);
});

test('answers stay inside the block limits and keep every number in facts for the explanation check', async () => {
  for (const [message, lang] of [['폭스웰 미션 뭐뭐 있음', 'ko'], ['데이마르에서 뭐 캘 수 있어', 'ko'], ['What hauling contracts can I take as a Rookie in Pyro?', 'en'], ['폭스웰 평판 올리려면 어떤 미션 해야돼', 'ko']]) {
    const body = await ask(message, lang);
    assert.ok(body.blocks.length <= 12, message);
    for (const block of body.blocks) {
      if (block.type === 'table') { assert.ok(block.rows.length <= 12 && block.columns.length <= 6, message); }
      if (block.items) assert.ok(block.items.length <= 24, message);
    }
    assert.ok(body.links.length >= 1 && body.links.every((link) => /^#[a-z-]+(\?.*)?$/.test(link.hash)), message);
    assert.ok(body.suggestions.length >= 1 && body.suggestions.length <= 3, message);
  }
});
