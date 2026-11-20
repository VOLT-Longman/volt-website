// VOLT AI tool — which ships a given amount of aUEC can buy (or rent) in game.
//
// The game-file index supplies cargo, crew and roles. Budget comparisons use dated UEX vehicle offers.
// Not done here: the trade engine's shipsForBudget (pay-back time per ship, about 300 ms).

import { vehicleQuotes, priceWindowNote } from './vehicle-quotes.js';
import { defineTool } from './registry.js';
import { table, note, buildHash } from '../blocks.js';
import { loadJsonAsset } from '../assets.js';
import { getEntity, entityName } from '../resolver.js';
import { isExcludedShip } from '../../ship-catalog-policy.js';
import { readMaxCrew } from './words.js';
import { parseMoney, leansOnPrevious } from './trade-data.js';

const FILE = '/data/ai/ships.json';
const ROLES = ['cargo', 'fighter', 'bomber', 'mining', 'salvage', 'medical', 'starter', 'explore', 'refuel', 'racing', 'gunship', 'ground'];
const ROLE_WORD = {
  cargo: ['화물선', 'cargo ships'], fighter: ['전투기', 'fighters'], bomber: ['폭격기', 'bombers'], mining: ['채광선', 'mining ships'],
  salvage: ['샐비지선', 'salvage ships'], medical: ['의료선', 'medical ships'], starter: ['입문용 함선', 'starter ships'], explore: ['탐사선', 'exploration ships'],
  refuel: ['급유선', 'refuelling ships'], racing: ['레이싱 함선', 'racing ships'], gunship: ['건쉽', 'gunships'], ground: ['지상 차량', 'ground vehicles']
};
const ROWS = 8;
const views = new WeakMap();

const WANT = /함선|기체|우주선|(^|\s)배(\s|$|[가는를은도])|\bships?\b|뭐\s*(사|살)|뭘\s*(사|살)|살\s*수|살만|살\s*만|추천|골라|\b(buy|afford|get|recommend)\b/i;
const RENT = /렌트|대여|빌리|빌려|\brent/i;
const ROUTE = /루트|경로|route|시세|차익|장사|trade (run|route)/i;
const FOLLOW_WORDS = /^(렌트|대여|빌리|빌려|rent|rental|화물|채광|채굴|전투|입문|탐사|의료|샐비지|cargo|mining|fighter|starter|[0-9.,]+\s*(만|억|천만|백만|m|k|mil|million)?(은|는|으로|이면)?|aUEC)/i;
const ROLE_TEXT = [
  ['cargo', /화물|운송|무역선|cargo|haul|freight/i], ['mining', /채광|채굴|mining/i], ['salvage', /샐비지|인양|salvage/i], ['fighter', /전투|fighter|combat/i],
  ['medical', /의료|medical/i], ['explore', /탐사|탐험|explor/i], ['starter', /입문|뉴비|초보|첫\s*(배|함선)|starter|beginner|first ship/i], ['racing', /레이싱|racing/i]
];

function view(file) {
  if (!views.has(file)) {
    const col = Object.fromEntries(file.cols.map((name, position) => [name, position]));
    const groups = Object.fromEntries(Object.entries(file.groups || {}).map(([key, rows]) => [key, new Set(rows)]));
    views.set(file, { col, groups });
  }
  return views.get(file);
}

function roleOf(q) {
  const term = q.of('term').map((entity) => /^ship\.(.+)$/.exec(entity.id)?.[1]).find((role) => ROLES.includes(role));
  if (term) return term;
  return ROLE_TEXT.find(([, pattern]) => pattern.test(q.text))?.[0];
}

export const shipsForBudget = defineTool({
  name: 'ships_for_budget',
  intent: 'recommend',
  description: {
    ko: '가진 돈(aUEC)으로 게임 안에서 살 수 있는(또는 빌릴 수 있는) 함선을 역할별로 찾는다.',
    en: 'Ships that a given amount of aUEC can buy (or rent) in game, optionally of one role (cargo, mining, starter, fighter, …) and with a minimum cargo size.'
  },
  kinds: [],
  keywords: [/예산|budget|aUEC|만\s*(있|으로|원)|억|살\s*수|afford/i],
  examples: { ko: ['200만으로 살 수 있는 화물선', '뉴비인데 200만 있음 첫 배 뭐 사야 돼?'], en: ['Which cargo ships can I buy with 5 million aUEC?'] },
  gate: 'community',
  args: {
    budget: { type: 'number', min: 1, max: 1e12, required: true, description: 'aUEC the member has' },
    role: { type: 'enum', values: ROLES },
    mode: { type: 'enum', values: ['buy', 'rent'], default: 'buy' },
    maxCrew: { type: 'number', min: 1, max: 99, integer: true, description: 'maximum listed crew size' },
    minCargo: { type: 'number', min: 1, max: 99999, integer: true, description: 'SCU' }
  },
  fast(q) {
    const budget = parseMoney(q.text);
    const maxCrew = readMaxCrew(q.text);
    const crewLimit = maxCrew ? { maxCrew } : {};
    const role = roleOf(q);
    const before = q.prevCall('ships_for_budget');
    if (before && !q.entities.some((entity) => !entity.hint) && (budget || role || q.test(RENT)) && !q.test(ROUTE) && leansOnPrevious(q, FOLLOW_WORDS)) {
      return { args: { ...before, ...crewLimit, ...(budget ? { budget } : {}), ...(role ? { role } : {}), ...(q.test(RENT) ? { mode: 'rent' } : {}) }, score: 0.9 };
    }
    if (!budget || q.of('ship').length || q.of('commodity').length || q.test(ROUTE)) return null;
    if (!q.test(WANT) && !role) return null;
    const cargo = /(\d{1,5})\s*scu/i.exec(q.text);
    return { args: { budget, ...crewLimit, ...(role ? { role } : {}), ...(q.test(RENT) ? { mode: 'rent' } : {}), ...(cargo ? { minCargo: Number(cargo[1]) } : {}) }, score: 0.9 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadJsonAsset(env, FILE, { meter: ctx.meter });
    const { col, groups } = view(file);
    const mode = args.mode === 'rent' ? 'rent' : 'buy';
    const members = args.role ? groups[args.role] : null;
    const quotes = await vehicleQuotes(ctx);
    const found = [];
    let priced = 0;
    for (const [position, row] of file.rows.entries()) {
      if (members && !members.has(position)) continue;
      if (isExcludedShip({ id: row[col.id], name: row[col.en] }) || row[col.flightReady] === 0) continue;
      if (args.maxCrew && !(row[col.crew] > 0 && row[col.crew] <= args.maxCrew)) continue;
      if (args.minCargo && !(row[col.scu] >= args.minCargo)) continue;
      const offer = quotes.forShip({ id: row[col.id], en: row[col.en], gameRef: row[col.gameRef] })[mode][0];
      if (!offer) continue;
      priced += 1;
      if (offer.price > args.budget) continue;
      const entity = getEntity(ctx.index, 'ship', row[col.id]);
      found.push({
        id: row[col.id], name: entity ? entityName(entity, lang) : (lang === 'en' ? row[col.en] : row[col.ko] || row[col.en]),
        role: lang === 'en' ? row[col.role] : row[col.roleKo] || row[col.role], scu: row[col.scu], crew: row[col.crew], price: offer.price,
        shop: offer.location || offer.shop || null, reported: offer.at.slice(0, 10)
      });
    }
    // Cargo ships: the biggest hold first. Otherwise the dearest first, the most ship the money buys.
    found.sort(args.role === 'cargo' || args.minCargo ? (left, right) => (right.scu ?? -1) - (left.scu ?? -1) || left.price - right.price : (left, right) => right.price - left.price);
    const roleWord = args.role ? tr(ROLE_WORD[args.role][0], ROLE_WORD[args.role][1]) : tr('함선', 'ships');
    const money = args.budget.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR');
    const day = found.map(ship => ship.reported).sort().at(-1) || null;
    const sources = [
      { label: tr('함선 사양 · 게임 파일', 'Ship specs · game files'), detail: file.gameVersion ? tr(`게임 버전 ${file.gameVersion}`, `Game version ${file.gameVersion}`) : '', url: buildHash('ships'), at: file.builtAt },
      { label: tr('UEX 함선 구매·대여 보고', 'UEX vehicle purchase and rental reports'), url: buildHash('market', { tab: 'ships' }), at: day }
    ];
    const freshness = { label: tr('표에 포함된 최근 보고', 'Newest matching report'), at: day };
    const pickerLink = { label: tr('시세 화면의 화물선 고르기 열기', 'Open the freighter picker on Prices'), hash: buildHash('market', { tab: 'ships', ...(mode === 'rent' ? { mode: 'rent' } : {}) }) };
    const dbLink = { label: tr('함선 DB 열기', 'Open ShipDB'), hash: buildHash('ships') };
    if (!quotes.available || !priced) {
      return { status: quotes.available ? 'empty' : 'unavailable', facts: {}, sources, freshness, links: [pickerLink, dbLink],
        blocks: [note('info', tr(`최근 3일 안에 보고된 ${roleWord} 가격을 확인하지 못해 예산을 비교할 수 없어요.`, `No verified price from the last 3 days is available to check the budget for ${roleWord}.`))] };
    }
    if (!found.length) {
      return {
        status: 'empty', facts: { budget: args.budget, count: 0, priced }, sources, freshness, links: [pickerLink, dbLink],
        blocks: [note('info', tr(
          `${money} aUEC로 ${mode === 'rent' ? '빌릴' : '살'} 수 있는 ${roleWord}${args.minCargo ? ` (화물 ${args.minCargo} SCU 이상)` : ''}이 UEX 가격 기록에 없습니다. 가격 기록이 있는 ${roleWord}은 ${priced}척입니다.`,
          `No ${roleWord}${args.minCargo ? ` with at least ${args.minCargo} SCU` : ''} can be ${mode === 'rent' ? 'rented' : 'bought'} for ${money} aUEC in the UEX price records. ${priced} ${roleWord} have a price record.`))],
        suggestions: [tr('화물 함선 추천해줘', 'Recommend cargo ships')]
      };
    }
    const shown = found.slice(0, ROWS);
    const blocks = [
      table(tr(`${money} aUEC로 ${mode === 'rent' ? '빌릴' : '살'} 수 있는 ${roleWord}`, `${roleWord[0].toUpperCase()}${roleWord.slice(1)} you can ${mode} with ${money} aUEC`), [
        { key: 'name', label: tr('함선', 'Ship') }, { key: 'role', label: tr('역할', 'Role') }, { key: 'scu', label: tr('화물', 'Cargo'), unit: 'SCU', align: 'right' },
        { key: 'crew', label: tr('승무원', 'Crew'), align: 'right' }, { key: 'price', label: mode === 'rent' ? tr('최저 대여가', 'Lowest rental') : tr('최저 구매가', 'Lowest price'), unit: 'aUEC', align: 'right' },
        { key: 'shop', label: tr('파는 곳', 'Where') }, { key: 'reported', label: tr('보고 날짜', 'Reported') }
      ], shown, { lang, total: found.length }),
      note('limit', priceWindowNote(lang) + (mode === 'rent' ? tr(' 대여 기간은 자료에 없습니다.', ' The rental period is not in the data.') : ''))
    ];
    return {
      status: 'ok', blocks, sources, freshness, links: [pickerLink, dbLink],
      facts: { budget: args.budget, count: found.length, ships: shown.map(({ name, role, scu, crew, price, shop }) => ({ name, role, scu, crew, price, shop })) },
      suggestions: [
        tr(`${shown[0].name} 어디서 사?`, `Where can I buy the ${shown[0].name}?`),
        ...(shown[1] ? [tr(`${shown[0].name}이랑 ${shown[1].name} 비교`, `Compare ${shown[0].name} and ${shown[1].name}`)] : []),
        ...(args.role === 'cargo' ? [tr(`${shown[0].name}로 돌 만한 무역 루트`, `Trade routes for the ${shown[0].name}`)] : [])
      ].slice(0, 3),
      entities: shown.slice(0, 5).map((ship) => ({ kind: 'ship', id: ship.id }))
    };
  }
});
