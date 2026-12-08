// VOLT AI tool — two to four ships side by side ("커블랙이랑 프맥 뭐가 더 나음", "c2 vs m2").
//
// Data: game-file specifications from /data/ai/ships.json, stock combat figures (pilot / turret DPS,
// shield, armour) from the ShipDB comparison file, and recent UEX vehicle offers.
// Every gap is "게임 자료에 없음"; the better value of a row is marked only when every ship has one.
// If the index file is missing the older lookup (tools/legacy.js) answers instead.

import { vehicleQuotes, priceWindowNote } from './vehicle-quotes.js';
import { defineTool } from './registry.js';
import { comparison, facts, list, note, buildHash, blocksToText } from '../blocks.js';
import { loadShips, shipSources, shortShipName, priceCell, nameOf, wording } from './catalog.js';
import { compareShips as legacyCompare } from './legacy.js';
import { loadStock, stockOf, stockRows, stockFacts, combatText, readCompareQuestion, f7cQuestion, MAX_COMPARE_IDS } from './compare-combat.js';

const BUY_WORDS = /어디서\s*(사|삼|살|구매|구입|팔|파)|파는\s*(곳|데)|판매처|사려|살까|\b(where (can|do) i (buy|get)|where (is|are) (it|they) sold|who sells)\b/i;
const COMPARE_WORDS = /비교|차이|vs\b|versus|compare|뭐가\s*더|어느\s*(게|쪽|것)|중에|둘\s*중|더\s*(나|좋|큰|많|빠|싼|튼튼)|\b(which|better|more|bigger|faster|cheaper|or)\b/i;
const OTHER_TOPIC = /폭탄|미사일|어뢰|쉴드|실드|무기|무장|임무|미션|설계도|청사진|채광|bomb|missile|torpedo|shield|weapon|mission|blueprint|mining/i;

function uniqueShips(entities) {
  const seen = new Set();
  return entities.filter((entity) => entity.kind === 'ship' && !seen.has(entity.id) && seen.add(entity.id)).map((entity) => entity.id);
}

export const compareShips = defineTool({
  name: 'compare_ships',
  intent: 'compare',
  description: {
    ko: '함선 2~4척의 역할·화물·승무원·선체 내구도·속도·기본 장착 전투 수치(조종사·포탑 DPS, 실드, 장갑)·가장 큰 상자·최저 구매가와 대여가를 나란히 비교한다.',
    en: 'Compares 2-4 ships side by side: role, cargo, crew, hull HP, speeds, stock combat figures (pilot and turret DPS, shield, armor), largest cargo box, lowest purchase and rental price.'
  },
  kinds: ['ship'],
  keywords: [/비교|차이|vs\b|compare|versus|더 나|better/i],
  examples: { ko: ['커틀러스 블랙이랑 프리랜서 맥스 비교'], en: ['Cutlass Black vs Freelancer MAX'] },
  gate: 'community',
  args: {
    ships: { type: 'id', kind: 'ship', list: 4, required: true },
    focus: { type: 'enum', values: ['compare', 'buy'], default: 'compare', description: 'buy = where each of the ships is sold, cheapest ship first' },
    choose: { type: 'enum', values: ['f7c', 'variant'], description: 'f7c = the member wrote "F7C" without a variant: ask which one; variant = a name several ships share: ask which of `among`' },
    among: { type: 'id', kind: 'ship', list: 12, description: 'with choose = variant: the ships the member has to choose from' }
  },
  fast(q) {
    // Spoken names the index may not hold ("머라우더"), a bare "F7C" (ten variants) and any other name
    // that several ships share ("f7c-m", "슈퍼 호넷", "커틀러스"): see compare-combat.js.
    const asked = readCompareQuestion(q);
    if (asked.chooseF7c) return { args: { ships: asked.ships.slice(0, 3), choose: 'f7c' }, score: 0.9 };
    if (asked.among) return { args: { ships: asked.ships.slice(0, 3), choose: 'variant', among: asked.among }, score: 0.9 };
    // Two names, each shared by several ships, and no other ship: both lists, no comparison of a guess.
    if (asked.unclear) return { args: { ships: asked.unclear[0].variants.slice(0, 1), choose: 'variant', among: asked.unclear.flatMap((item) => item.variants).slice(0, 12) }, score: 0.9 };
    const now = asked.ships;
    const buys = BUY_WORDS.test(q.text);
    // The answer to "which one?": that variant against the ships asked about before.
    const pending = q.prevCall('compare_ships');
    const answersPending = pending?.choose === 'f7c' ? now[0]?.startsWith('f7c-') : pending?.choose === 'variant' && Array.isArray(pending.among) && pending.among.includes(now[0]);
    if (answersPending && now.length === 1 && Array.isArray(pending.ships) && !(pending.among || []).includes(pending.ships[0])) {
      return { args: { ships: [...pending.ships.filter((id) => id !== now[0]).slice(0, 3), now[0]] }, score: 0.92 };
    }
    if (now.length >= 2) {
      // Two ships and a question about something this table does not hold (bombs, shields, missions):
      // not sure enough to skip the planner.
      const plain = COMPARE_WORDS.test(q.text) || q.rest.length <= 3;
      const otherTopic = q.of('term').some((entity) => /^(part|gun|fps|armor|topic\.(blueprint|craft|reputation))/.test(entity.id)) || OTHER_TOPIC.test(q.restText);
      return { args: { ships: now.slice(0, 4), ...(buys && !COMPARE_WORDS.test(q.text) ? { focus: 'buy' } : {}) }, score: otherTopic ? 0.55 : plain ? 0.9 : 0.8 };
    }
    const before = uniqueShips(q.prev?.entities || []);
    // "그럼 그건 어디서 사?" / "둘 중에 싼 거 어디서 팔아" right after a comparison: the sellers of those ships.
    if (!now.length && before.length >= 2 && buys && q.prevCall('compare_ships') && !q.entities.some((entity) => !entity.hint) && (q.followUp || q.text.length <= 30)) {
      return { args: { ships: before.slice(0, 4), focus: 'buy' }, score: 0.86 };
    }
    if (now.length === 1 && before.length && /비교|vs\b|차이|compare|versus/i.test(q.text)) return { args: { ships: [...before.filter((id) => id !== now[0]).slice(0, 3), now[0]] }, score: 0.85 };
    if (!now.length && q.followUp && before.length >= 2 && /둘|both|either|싼|비싼|cheap|expensive|차이|비교|compare/i.test(q.text)) return { args: { ships: before.slice(0, 4) }, score: 0.8 };
    return null;
  },
  async run(env, request, args, ctx) {
    const view = await loadShips(env, ctx);
    if (!view) return legacyCompare.run(env, request, args, ctx);
    const lang = ctx.lang;
    const tr = wording(lang);
    const quotes = await vehicleQuotes(ctx);
    const asksF7c = args.choose === 'f7c' && !args.ships.some((id) => id.startsWith('f7c-'));
    const asksVariant = args.choose === 'variant' && Array.isArray(args.among) && args.among.length > 1;
    if (asksF7c || asksVariant) {
      const choices = (asksF7c ? view.list.map((ship) => ship.id).filter((id) => id.startsWith('f7c-')) : args.among).filter((id) => view.get(id));
      // Two shared names and no other ship: nothing is compared, the member is shown what each name could be.
      const nothingSure = asksVariant && args.among.includes(args.ships[0]);
      const known = nothingSure ? [] : args.ships.filter((id) => view.get(id) && !choices.includes(id));
      if (nothingSure && choices.length) {
        const answer = tr('적어 주신 이름마다 맞는 기종이 여러 가지라서 비교하지 않았어요. 아래에서 기종을 골라 정확한 이름으로 다시 물어봐 주세요.',
          'Each name you wrote fits several ships, so nothing was compared. Pick the ships below and ask again with their full names.');
        return {
          status: 'ok', answer,
          blocks: [note('info', answer), list(tr('그 이름에 맞는 기종', 'Ships those names fit'), choices.map((id) => ({ title: shortShipName(view.get(id), lang) })))],
          facts: {}, ...shipSources(view, lang),
          links: [{ label: tr('함선DB에서 보기', 'Open Ship DB'), hash: buildHash('ships') }],
          suggestions: choices.length >= 2 ? [tr(`${shortShipName(view.get(choices[0]), lang)} vs ${shortShipName(view.get(choices[choices.length - 1]), lang)} 비교`, `${shortShipName(view.get(choices[0]), lang)} vs ${shortShipName(view.get(choices[choices.length - 1]), lang)}`)] : [],
          entities: []
        };
      }
      if (known.length && choices.length) {
        const ask = f7cQuestion({ ships: known, choices, nameOf: (id) => shortShipName(view.get(id), lang), lang });
        return {
          status: 'ok', answer: ask.answer,
          blocks: [note('info', ask.answer), list(ask.title, ask.items)],
          facts: {}, ...shipSources(view, lang),
          links: [{ label: tr('함선DB에서 보기', 'Open Ship DB'), hash: buildHash('ships') }],
          suggestions: ask.suggestions,
          entities: known.map((id) => ({ kind: 'ship', id })),
          compareIds: ask.compareIds, compareChoices: ask.choices
        };
      }
    }
    const ships = args.ships.map((id) => view.get(id)).filter(Boolean).map(ship => ({ ...ship, ...quotes.forShip(ship) }));
    const unknown = args.ships.filter((id) => !view.get(id));
    if (ships.length < 1) {
      return {
        status: 'not-found', ...shipSources(view, lang), facts: {},
        blocks: [note('missing', tr('비교할 함선이 함선DB에 없습니다.', 'None of these ships is in Ship DB.'))],
        links: [{ label: tr('함선DB에서 보기', 'Open Ship DB'), hash: buildHash('ships') }]
      };
    }
    const names = ships.map((ship) => nameOf(ctx, 'ship', ship.id, ship.ko || ship.en));
    const each = (pick) => ships.map(pick);
    // Stock combat figures, only for a real comparison (two ships or more, not the "where to buy" view).
    const combat = ships.length >= 2 && args.focus !== 'buy';
    const stockCatalog = combat ? await loadStock(env, ctx) : null;
    const stocks = ships.map((ship) => stockOf(stockCatalog, ship.id));
    const combatRows = combat ? stockRows(stocks, lang) : [];
    const rows = [
      { label: tr('역할', 'Role'), values: each((ship) => (lang === 'en' ? ship.role : ship.roleKo || ship.role)) },
      { label: tr('화물', 'Cargo'), unit: 'SCU', values: each((ship) => ship.scu), better: 'high' },
      { label: tr('실을 수 있는 가장 큰 상자', 'Largest box that fits'), unit: 'SCU', values: each((ship) => ship.maxBoxScu) },
      { label: tr('승무원', 'Crew'), values: each((ship) => ship.crew) },
      { label: tr('선체 내구도', 'Hull HP'), unit: 'HP', values: each((ship) => ship.hullHp), better: 'high' },
      { label: tr('일반 비행 속도 (SCM)', 'SCM speed'), unit: 'm/s', values: each((ship) => ship.scm), better: 'high' },
      { label: tr('항행 최고 속도 (NAV)', 'NAV top speed'), unit: 'm/s', values: each((ship) => ship.navMax), better: 'high' },
      ...combatRows,
      { label: tr('최저 구매가', 'Lowest price'), unit: 'aUEC', values: each((ship) => ship.price), better: 'low', uex: true },
      { label: tr('최저가 판매처', 'Cheapest seller'), values: each((ship) => ship.buy[0]?.shop || tr('UEX 판매 기록 없음', 'No UEX seller record')) },
      { label: tr('최저 대여가', 'Lowest rental'), unit: 'aUEC', values: each((ship) => ship.rentPrice), better: 'low', uex: true }
    ];
    const block = comparison(tr('함선 비교', 'Ship comparison'), names, rows, lang);
    // No seller or rental record on UEX is not a gap in the game files: it gets its own wording.
    rows.forEach((row, position) => {
      if (row.uex) block.rows[position].values = block.rows[position].values.map((value, column) => (typeof row.values[column] === 'number' ? value : priceCell(null, lang)));
    });
    const blocks = [block];
    const cheapest = ships.filter((ship) => typeof ship.price === 'number').sort((left, right) => left.price - right.price)[0];
    if (cheapest && ships.length > 1) {
      blocks.push(facts(tr('가장 싸게 살 수 있는 함선', 'Cheapest to buy'), [{
        label: nameOf(ctx, 'ship', cheapest.id, cheapest.ko || cheapest.en), value: cheapest.price, unit: 'aUEC',
        note: tr(`파는 곳: ${cheapest.buy.slice(0, 3).map((offer) => offer.shop).join(' / ')}`, `sold at: ${cheapest.buy.slice(0, 3).map((offer) => offer.shop).join(' / ')}`)
      }], lang));
    }
    if (unknown.length) blocks.push(note('missing', tr(`함선DB에 없는 함선은 뺐습니다: ${unknown.join(', ')}`, `Left out, not in Ship DB: ${unknown.join(', ')}`)));
    if (combat) blocks.push(note('info', tr('DPS·실드·장갑은 게임 자료의 기본 장착(순정) 기준입니다. 부품을 바꾸면 달라집니다.', 'DPS, shield and armor are for the stock loadout in the game data. They change with other parts.')));
    blocks.push(note('limit', priceWindowNote(lang)));
    const compareIds = ships.length >= 2 ? ships.slice(0, MAX_COMPARE_IDS).map((ship) => ship.id) : null;
    const sourceSet = shipSources(view, lang, { prices: true });
    if (combat && stockCatalog) sourceSet.sources = [...sourceSet.sources, { label: tr('기본 장착 전투 수치 · 게임 파일', 'Stock combat figures · game files'), url: buildHash('ships') }];
    return {
      status: 'ok', blocks,
      // Plain text for clients that draw no blocks: the combat sentences of the first assistant, then the table.
      ...(combat ? { answer: [combatText(names, stocks, lang), blocksToText(blocks, { lang })].join('\n\n') } : {}),
      facts: { ships: ships.map((ship, position) => ({ name: names[position], id: ship.id, scu: ship.scu, maxBoxScu: ship.maxBoxScu, crew: ship.crew, hullHp: ship.hullHp, scm: ship.scm, navMax: ship.navMax,
        price: ship.price, seller: ship.buy[0] ? `${ship.buy[0].shop} ${ship.buy[0].location}` : null, rentPrice: ship.rentPrice, ...(combat ? { stock: stockFacts(stocks[position]) } : {}) })) },
      ...sourceSet,
      ...(compareIds ? { compareIds } : {}),
      links: [...ships.slice(0, compareIds ? 2 : 3).map((ship, pos) => ({ label: names[pos], hash: buildHash('ships', { ship: ship.id }) })),
        ...(compareIds ? [{ label: tr('함선DB 표로 비교', 'Compare in the Ship DB table'), hash: buildHash('ships', { tab: 'table', ids: compareIds }) }] : []),
        { label: tr('함선 가격 보기', 'Ship prices'), hash: buildHash('market', { tab: 'ships' }) }],
      suggestions: [
        ...ships.slice(0, 2).map((ship) => tr(`${shortShipName(ship, lang)} 어디서 사?`, `Where can I buy the ${shortShipName(ship, lang)}?`)),
        tr(`${shortShipName(ships[0], lang)} 순정 무기 뭐야?`, `What weapons does the ${shortShipName(ships[0], lang)} come with?`)
      ],
      entities: ships.map((ship) => ({ kind: 'ship', id: ship.id }))
    };
  }
});
