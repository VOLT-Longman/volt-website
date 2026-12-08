// VOLT AI tool — find ships by role, cargo hold, crew and budget ("화물 100 SCU 넘고 혼자 모는 배",
// "200만으로 살 수 있는 첫 배").
//
// Data: game-file specifications from /data/ai/ships.json and recent UEX vehicle offers.
// Ships the game files do not mark as flyable are left out. A ship with no seller record is never
// counted as "inside the budget". When nothing matches, the nearest wider search is shown and
// labelled as such, so the answer never invents a ship.
// If the index file is missing the older lookup (tools/legacy.js) answers instead.

import { vehicleQuotes, priceWindowNote } from './vehicle-quotes.js';
import { defineTool } from './registry.js';
import { table, note, buildHash } from '../blocks.js';
import { loadShips, shipSources, shortShipName, priceCell, nameOf, wording } from './catalog.js';
import { readMaxCrew, readMinCargo } from './words.js';
import { recommendShips as legacyRecommend } from './legacy.js';

// role -> key of ships.json `groups`
const GROUP = { cargo: 'cargo', combat: 'fighter', exploration: 'explore', mining: 'mining', salvage: 'salvage', medical: 'medical', starter: 'starter',
  bomber: 'bomber', refuel: 'refuel', racing: 'racing', gunship: 'gunship', ground: 'ground' };
const ROLE_NAME = {
  cargo: ['화물선', 'cargo ships'], combat: ['전투기', 'fighters'], exploration: ['탐사선', 'exploration ships'], mining: ['채광선', 'mining ships'],
  salvage: ['샐비지선', 'salvage ships'], medical: ['의료선', 'medical ships'], starter: ['입문용 함선', 'starter ships'], bomber: ['폭격기', 'bombers'],
  refuel: ['급유선', 'refuelling ships'], racing: ['레이싱 함선', 'racing ships'], gunship: ['건쉽', 'gunships'], ground: ['지상 차량', 'ground vehicles']
};
const LEGACY_ROLES = new Set(['cargo', 'combat', 'exploration', 'mining', 'salvage', 'medical', 'starter']);
const ROLE_BY_TERM = Object.fromEntries(Object.entries(GROUP).map(([role, group]) => [`ship.${group}`, role]));
// Checked in this order: "화물" is also the word for the hold itself, so it decides last.
const ROLE_WORDS = [
  ['starter', /입문|뉴비|초보|스타터|첫\s*(배|함선)|starter|beginner|newbie|first ship/i],
  ['mining', /채광|채굴|mining|miner/i], ['salvage', /인양|샐비지|salvag/i], ['medical', /의료|medical|medic\b/i],
  ['bomber', /폭격|bomber/i], ['refuel', /급유|refuel/i], ['racing', /레이싱|레이스|racing|\brace\b/i], ['gunship', /건쉽|건십|gunship/i],
  ['exploration', /탐사|탐험|explor/i], ['combat', /전투|파이터|fighter|combat|dogfight/i],
  ['cargo', /화물|운송|수송|무역|cargo|freight|haul/i], ['ground', /지상\s*차량|ground vehicle|\brover\b|탱크|\btank\b/i]
];
const SORTS = ['cargo', 'price', 'crew', 'speed', 'hull'];
const OTHER_TOPIC = /계약|운송\s*(계약|임무)|무역(?!선)|장사|돈\s*(벌|되|버는)|수익|컨텐츠|콘텐츠|방법|contract|trade route|make money|루트|경로|route|임무|미션|mission|총|무기|weapon|gun|rifle|방어구|armor|사이트|site|설계도|청사진|blueprint|광물|mineral|채광\s*(장소|위치)|부품|실드|쉴드|shield|리피터|캐논|cannon|repeater/i;
const ASKS = /추천|골라|어떤\s*(함선|배)|뭐\s*탈|뭘\s*살|뭐\s*사야|뭐\s*있|더\s*(싼|저렴한|큰|좋은|빠른)|없어\??$|없나|없을까|가장\s*(싼|큰|빠른)|제일\s*(싼|큰|빠른)|recommend|suggest|which ship|what ship|cheaper|cheapest|bigger|biggest|any other/i;
const SHIP_WORD = /함선|기체|우주선|(^|\s)배(\s|$|[가는를은도])|\bships?\b|\bvessels?\b/i;

function argsFromText(q) {
  const args = {};
  const role = ROLE_WORDS.find(([, pattern]) => pattern.test(q.text))?.[0] || q.of('term').map((entity) => ROLE_BY_TERM[entity.id]).find(Boolean);
  if (role) args.role = role;
  const minCargo = readMinCargo(q.text);
  if (minCargo) args.minCargo = minCargo;
  const maxCrew = readMaxCrew(q.text);
  if (maxCrew) args.maxCrew = maxCrew;
  // A stated budget ("200만 있음") is answered by ships_for_budget; maxPrice stays an argument for planned calls.
  if (/빠른|속도|fast|speed/i.test(q.text)) args.sort = 'speed';
  else if (/튼튼|단단|내구|체력|tough|sturd|hull/i.test(q.text)) args.sort = 'hull';
  else if (/싼|저렴|가성비|cheap|affordable/i.test(q.text)) args.sort = 'price';
  return args;
}

function search(view, args) {
  let pool = view.list.filter((ship) => ship.flightReady);
  // "화물 100 SCU 이상" already says what counts as a cargo ship: with a minimum hold the cargo group is not applied
  // (an Asgard with 180 SCU qualifies).
  if (args.role && !(args.role === 'cargo' && args.minCargo)) pool = pool.filter((ship) => ship.groups.includes(GROUP[args.role]));
  if (args.role !== 'ground') pool = pool.filter((ship) => ship.platform !== 'ground');
  if (args.minCargo) pool = pool.filter((ship) => typeof ship.scu === 'number' && ship.scu >= args.minCargo);
  if (args.maxCrew) pool = pool.filter((ship) => typeof ship.crew === 'number' && ship.crew <= args.maxCrew);
  if (args.maxPrice) pool = pool.filter((ship) => typeof ship.price === 'number' && ship.price <= args.maxPrice);
  const sort = args.sort || (args.role === 'cargo' || args.minCargo ? 'cargo' : pool.some(ship => ship.price !== null) ? 'price' : 'crew');
  const value = { cargo: (ship) => ship.scu, price: (ship) => ship.price, crew: (ship) => ship.crew, speed: (ship) => ship.scm, hull: (ship) => ship.hullHp }[sort];
  const ascending = sort === 'price' || sort === 'crew';
  // Ships without the sorted value go last; they are still listed, with "게임 자료에 없음".
  pool = [...pool].sort((left, right) => {
    const a = value(left); const b = value(right);
    if (typeof a !== 'number' && typeof b !== 'number') return left.id < right.id ? -1 : 1;
    if (typeof a !== 'number') return 1;
    if (typeof b !== 'number') return -1;
    return (ascending ? a - b : b - a) || (left.id < right.id ? -1 : 1);
  });
  return { pool, sort };
}

export const recommendShips = defineTool({
  name: 'recommend_ships',
  intent: 'recommend',
  description: {
    ko: '역할·최소 화물량·최대 승무원·예산(aUEC) 조건에 맞는 함선을 찾아 화물·승무원·최저 구매가와 함께 보여 준다.',
    en: 'Lists ships matching a role, a minimum cargo size (SCU), a maximum crew and a budget (maxPrice, aUEC), with cargo, crew and lowest purchase price. Use for "which ship should I get" questions.'
  },
  kinds: [],
  keywords: [/추천|골라|어떤\s*(함선|배)|뭐\s*탈|뭘\s*살|뭐\s*사야|recommend|suggest|which ship|what ship/i, /함선|기체|우주선|\bships?\b/i],
  examples: { ko: ['화물 96 SCU 이상 2인 함선 추천', '200만으로 살 수 있는 입문 함선'], en: ['recommend cargo ships with 96 SCU', 'starter ships under 2m'] },
  gate: 'community',
  args: {
    role: { type: 'enum', values: Object.keys(GROUP) },
    fromShip: { type: 'id', kind: 'ship', description: 'compare alternatives to this ship in the same role' },
    minCargo: { type: 'number', min: 1, max: 99999, integer: true, description: 'SCU' },
    maxCrew: { type: 'number', min: 1, max: 99, integer: true },
    maxPrice: { type: 'number', min: 1000, max: 2000000000, integer: true, description: 'budget in aUEC' },
    sort: { type: 'enum', values: SORTS, description: 'default: cargo for cargo searches, else price' }
  },
  fast(q) {
    const named = q.of('ship');
    if (named.length === 1 && /갈아타|갈아탈|기종을?\s*바꾸|upgrade\s+from|replace\s+my/i.test(q.text)) return { args: { ...argsFromText(q), fromShip: named[0].id }, score: 0.93 };
    if (named.length || OTHER_TOPIC.test(q.text)) return null;
    const args = argsFromText(q);
    const asks = ASKS.test(q.text);
    const shipWord = SHIP_WORD.test(q.text);
    const previous = q.prevCall('recommend_ships');
    if (previous && q.followUp && Object.keys(args).length) return { args: { ...previous, ...args }, score: 0.86 };
    // With no condition at all the list would just be the biggest holds in the game: leave that to the planner.
    if (asks && (shipWord || args.role)) return { args, score: Object.keys(args).length ? 0.85 : 0.45 };
    if (shipWord && (args.minCargo || args.maxCrew)) return { args, score: 0.8 };
    return null;
  },
  async run(env, request, args, ctx) {
    const view = await loadShips(env, ctx);
    if (!view) {
      const old = { ...(LEGACY_ROLES.has(args.role) ? { role: args.role } : {}), ...(args.minCargo ? { minCargo: Math.min(args.minCargo, 9999) } : {}), ...(args.maxCrew ? { maxCrew: args.maxCrew } : {}) };
      return legacyRecommend.run(env, request, old, ctx);
    }
    const lang = ctx.lang;
    const tr = wording(lang);
    const current = args.fromShip && view.get(args.fromShip);
    if (current && !args.role) {
      const roles = Object.entries(GROUP).filter(([role, group]) => role !== 'starter' && current.groups.includes(group));
      if (roles.length !== 1) {
        return { status: 'empty', facts: {}, ...shipSources(view, lang),
          blocks: [note('info', tr('다음 함선으로 무엇을 하고 싶으세요? 원하는 역할과 예산을 알려 주세요.', 'What do you want to do with the next ship? Tell me its role and your budget.'))] };
      }
      args = { ...args, role: roles[0][0] };
    }
    const quotes = await vehicleQuotes(ctx);
    const pricedView = { list: view.list.filter(ship => ship.id !== args.fromShip).map(ship => ({ ...ship, ...quotes.forShip(ship) })) };
    if ((args.maxPrice || args.sort === 'price') && !pricedView.list.some(ship => ship.price !== null)) {
      return { status: quotes.available ? 'empty' : 'unavailable', ...shipSources(view, lang, { prices: true }), facts: {},
        blocks: [note('info', tr('최근 3일 안에 보고된 구매가가 없어 예산이나 최저가를 비교할 수 없어요.', 'No purchase price was reported in the last 3 days to compare budgets or find the cheapest ship.'))],
        links: [{ label: tr('화물선 가격 확인', 'Check ship prices'), hash: buildHash('market', { tab: 'ships' }) }] };
    }
    const { pool, sort } = search(pricedView, args);
    const conditions = [
      args.role && !(args.role === 'cargo' && args.minCargo) ? tr(ROLE_NAME[args.role][0], ROLE_NAME[args.role][1]) : null,
      args.minCargo ? tr(`화물 ${args.minCargo.toLocaleString('ko-KR')} SCU 이상`, `cargo ${args.minCargo.toLocaleString('en-US')} SCU or more`) : null,
      args.maxCrew ? tr(`승무원 ${args.maxCrew}명 이하`, `crew of ${args.maxCrew} or fewer`) : null,
      args.maxPrice ? tr(`구매가 ${args.maxPrice.toLocaleString('ko-KR')} aUEC 이하`, `price ${args.maxPrice.toLocaleString('en-US')} aUEC or less`) : null
    ].filter(Boolean);
    const sortName = { cargo: tr('화물 큰 순', 'largest cargo first'), price: tr('싼 순', 'cheapest first'), crew: tr('승무원 적은 순', 'smallest crew first'),
      speed: tr('일반 비행 속도 빠른 순', 'fastest SCM speed first'), hull: tr('선체 내구도 높은 순', 'highest hull HP first') }[sort];
    const cols = [
      { key: 'name', label: tr('함선', 'Ship') }, { key: 'role', label: tr('역할', 'Role') },
      { key: 'scu', label: tr('화물', 'Cargo'), unit: 'SCU', align: 'right' }, { key: 'crew', label: tr('승무원', 'Crew'), align: 'right' },
      ...(sort === 'speed' ? [{ key: 'scm', label: tr('일반 비행 속도', 'SCM speed'), unit: 'm/s', align: 'right' }] : []),
      ...(sort === 'hull' ? [{ key: 'hullHp', label: tr('선체 내구도', 'Hull HP'), unit: 'HP', align: 'right' }] : []),
      { key: 'priceText', label: tr('최저 구매가', 'Lowest price'), align: 'right' }
    ];
    const rowOf = (ship) => ({ id: ship.id, short: shortShipName(ship, lang), name: nameOf(ctx, 'ship', ship.id, ship.ko || ship.en), role: lang === 'en' ? ship.role : ship.roleKo || ship.role, scu: ship.scu, crew: ship.crew, scm: ship.scm, hullHp: ship.hullHp, price: ship.price, priceText: priceCell(ship.price, lang) });
    const rows = pool.slice(0, 8).map(rowOf);
    const blocks = [];
    let alternative = null;
    if (rows.length) {
      blocks.push(table(tr(`조건에 맞는 함선 (${sortName})`, `Matching ships (${sortName})`), cols, rows, { lang, total: pool.length }));
    } else {
      blocks.push(note('info', tr(`조건(${conditions.join(' · ') || '없음'})에 맞는 함선이 자료에 없습니다.`, `No ship in the data matches (${conditions.join(' · ') || 'no condition'}).`)));
      // The nearest wider search, labelled as such.
      if (args.maxCrew) {
        const wider = search(pricedView, { ...args, maxCrew: args.maxCrew + 1 }).pool;
        if (wider.length) alternative = { title: tr(`대신 승무원 ${args.maxCrew + 1}명까지 넓히면`, `Widened to a crew of ${args.maxCrew + 1}`), pool: wider };
      }
      if (!alternative && args.maxPrice) {
        const wider = search(pricedView, { ...args, maxPrice: undefined, sort: 'price' }).pool.filter((ship) => typeof ship.price === 'number');
        if (wider.length) alternative = { title: tr('예산을 넘지만 가장 싼 함선', 'Over the budget, cheapest first'), pool: wider };
      }
      if (alternative) blocks.push(table(alternative.title, cols, alternative.pool.slice(0, 8).map(rowOf), { lang, total: alternative.pool.length }));
    }
    if (rows.length && conditions.length) blocks.unshift(note('info', tr(`조건: ${conditions.join(' · ')}`, `Conditions: ${conditions.join(' · ')}`)));
    const shown = rows.length ? rows : (alternative ? alternative.pool.slice(0, 8).map(rowOf) : []);
    blocks.push(note('limit', priceWindowNote(lang)));
    const first = shown[0]?.short || '';
    const second = shown[1]?.short || '';
    return {
      status: shown.length ? 'ok' : 'empty', blocks,
      facts: { criteria: args, matched: pool.length, ships: shown.map((row) => ({ name: row.name, id: row.id, scu: row.scu, crew: row.crew, price: row.price, scm: row.scm, hullHp: row.hullHp })), alternativeCount: alternative?.pool.length ?? null },
      ...shipSources(view, lang, { prices: true }),
      links: [{ label: tr('함선DB에서 보기', 'Open Ship DB'), hash: buildHash('ships') }, { label: tr('함선 가격 보기', 'Ship prices'), hash: buildHash('market', { tab: 'ships' }) }],
      suggestions: shown.length ? [
        tr(`${first} 어디서 사?`, `Where can I buy the ${first}?`),
        second ? tr(`${first}랑 ${second} 비교`, `Compare ${first} and ${second}`) : null,
        !args.maxCrew ? tr('그럼 2인 이하로만', 'Then only 2 crew or fewer') : null
      ].filter(Boolean) : [],
      entities: shown.slice(0, 4).map((row) => ({ kind: 'ship', id: row.id }))
    };
  }
});
