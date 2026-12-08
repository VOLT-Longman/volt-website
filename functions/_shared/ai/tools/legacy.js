// VOLT AI — the five lookups of the first assistant, ported to the tool registry.
//
// Behaviour is kept: the same data functions (../../ai-tools.js, unchanged) and the same answer
// sentences. What changed is how a question reaches them: by resolver + fast rule instead of a
// first-match regex chain, so "저격총 추천" or "무역루트 추천" no longer end up as a ship list.
// Each tool also returns blocks for the new answer view.

import { defineTool } from './registry.js';
import { table, comparison, list, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { extractRecommendParams, loadShipLayers, toolRecommendShips, toolCompareShips, toolMarketInfo, toolUpcomingEvents, toolRecentNotices } from '../../ai-tools.js';
import { stockRows, stockFacts, combatText, readCompareQuestion, f7cQuestion } from './compare-combat.js';

const ROLE_WORD = { cargo: '화물', combat: '전투', exploration: '탐사', mining: '채굴', salvage: '인양', medical: '의료', starter: '입문' };
const ROLE_BY_TOKEN = { transport: 'cargo', combat: 'combat', exploration: 'exploration', mining: 'mining', salvage: 'salvage', medical: 'medical', starter: 'starter' };
const ROLE_BY_TERM = { 'ship.cargo': 'cargo', 'ship.fighter': 'combat', 'ship.mining': 'mining', 'ship.salvage': 'salvage', 'ship.medical': 'medical', 'ship.starter': 'starter', 'ship.explore': 'exploration' };
const SOURCE_EN = { recommend: 'VOLT Ship DB · game files', compare: 'VOLT Ship DB · game files', market: 'UEX prices · records updated within 3 days', events: 'VOLT public events', notices: 'VOLT public notices' };

const price = (value) => Number(value).toLocaleString('en-US');
const gap = (value, lang) => (value === null || value === undefined ? missingText(lang) : value);

function shipName(ctx, id) {
  const entity = getEntity(ctx.index, 'ship', id);
  return entity ? entityName(entity, ctx.lang) : id;
}

function english(tool, intent) {
  return {
    sources: tool.sources.map((source) => ({ ...source, label: SOURCE_EN[intent], detail: '' })),
    freshness: { ...tool.freshness, label: SOURCE_EN[intent] }
  };
}

function unavailable(lang) {
  return lang === 'en' ? 'The data source is unavailable. Please try again later.'
    : '지금은 해당 데이터 원본에 연결할 수 없어 최신 정보를 안내할 수 없습니다. 잠시 후 다시 시도해 주세요.';
}

// ---- recommend ---------------------------------------------------------------------------------

function recommendArgsFromText(text) {
  const params = extractRecommendParams(text);
  const args = {};
  if (params.roleTokens) args.role = ROLE_BY_TOKEN[params.roleTokens[0]];
  if (params.minCargo) args.minCargo = params.minCargo;
  if (params.maxCrew) args.maxCrew = params.maxCrew;
  else if (/혼자|솔로|\bsolo\b|\balone\b|by myself/i.test(text)) args.maxCrew = 1;
  return args;
}

const OTHER_TOPIC = /루트|경로|route|임무|미션|mission|총|무기|weapon|gun|rifle|방어구|armor|사이트|site|설계도|청사진|blueprint|광물|mineral|채광\s*(장소|위치)|부품|실드|쉴드|shield|리피터|캐논|cannon|repeater/i;

export const recommendShips = defineTool({
  name: 'recommend_ships',
  intent: 'recommend',
  description: {
    ko: '역할·최소 화물량·최대 승무원 조건에 맞는 함선을 화물량 순으로 찾는다.',
    en: 'Lists ships that match a role, a minimum cargo size (SCU) and a maximum crew, largest cargo first.'
  },
  kinds: [],
  keywords: [/추천|골라|어떤\s*(함선|배)|뭐\s*탈|뭘\s*살|recommend|suggest|which ship|what ship/i],
  examples: { ko: ['화물 96 SCU 이상 2인 함선 추천'], en: ['recommend cargo ships with 96 SCU'] },
  args: {
    role: { type: 'enum', values: Object.keys(ROLE_WORD) },
    minCargo: { type: 'number', min: 1, max: 9999, integer: true },
    maxCrew: { type: 'number', min: 1, max: 99, integer: true }
  },
  fast(q) {
    if (q.of('ship').length || OTHER_TOPIC.test(q.text)) return null;
    const args = recommendArgsFromText(q.text);
    // The names index also knows role words the old keyword list missed ("뉴비", "첫 배" -> starter ship).
    const roleTerm = q.of('term').map((entity) => ROLE_BY_TERM[entity.id]).find(Boolean);
    if (!args.role && roleTerm) args.role = roleTerm;
    const asks = /추천|골라|어떤\s*(함선|배)|뭐\s*탈|뭘\s*살|뭐\s*사야|뭐\s*있|recommend|suggest|which ship|what ship/i.test(q.text);
    const shipWord = /함선|기체|우주선|(^|\s)배(\s|$|[가는를은도])|\bships?\b|\bvessels?\b/i.test(q.text);
    const previous = q.prevCall('recommend_ships');
    if (previous && q.followUp && Object.keys(args).length) return { args: { ...previous, ...args }, score: 0.86 };
    // With no condition at all the list would just be the biggest holds in the game: leave that to the planner.
    if (asks && (shipWord || args.role)) return { args, score: Object.keys(args).length ? 0.85 : 0.45 };
    if (shipWord && (args.minCargo || args.maxCrew)) return { args, score: 0.8 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const params = {};
    if (args.role) params.roleTokens = extractRecommendParams(ROLE_WORD[args.role]).roleTokens;
    if (args.minCargo) params.minCargo = args.minCargo;
    if (args.maxCrew) params.maxCrew = args.maxCrew;
    const tool = await toolRecommendShips(env, params);
    const ships = tool.data.ships;
    const answer = lang === 'en'
      ? (ships.length ? `${ships.length} of ${tool.data.totalMatched} matching ships, sorted by cargo capacity: ` + ships.map((ship) => `${ship.id} (cargo ${gap(ship.cargoScu, lang)} SCU · crew ${gap(ship.crewSize, lang)})`).join(', ') : 'No matching ships. Try broader role, cargo or crew requirements.')
      : (ships.length ? `조건에 맞는 함선 ${tool.data.totalMatched}척 중 상위 ${ships.length}척입니다: ` + ships.map((ship) => `${ship.id}(화물 ${gap(ship.cargoScu, lang)} SCU · 승무원 ${gap(ship.crewSize, lang)})`).join(', ') + '.' : '조건에 맞는 함선을 찾지 못했습니다. 조건(역할·화물량·인원)을 조금 넓혀 보세요.');
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const blocks = ships.length ? [table(tr('조건에 맞는 함선 (화물량 순)', 'Matching ships (largest cargo first)'), [
      { key: 'name', label: tr('함선', 'Ship') }, { key: 'cargoScu', label: tr('화물', 'Cargo'), unit: 'SCU', align: 'right' },
      { key: 'crewSize', label: tr('승무원', 'Crew'), align: 'right' }, { key: 'price', label: tr('최저 구매가', 'Lowest price'), unit: 'aUEC', align: 'right' }
    ], ships.map((ship) => ({ name: shipName(ctx, ship.id), cargoScu: ship.cargoScu, crewSize: ship.crewSize, price: ship.cheapestBuy?.price ?? null })), { lang, total: tool.data.totalMatched })]
      : [note('info', answer)];
    const first = ships[0] ? shipName(ctx, ships[0].id) : '';
    return {
      status: ships.length ? 'ok' : 'empty', answer, blocks,
      facts: { ships, totalMatched: tool.data.totalMatched, criteria: args },
      ...(lang === 'en' ? english(tool, 'recommend') : { sources: tool.sources, freshness: tool.freshness }),
      links: [{ label: tr('함선DB 열기', 'Open Ship DB'), hash: buildHash('ships') }],
      suggestions: ships.length ? [tr(`${first} 어디서 사?`, `Where can I buy the ${first}?`), tr('그럼 2인 이하로만', 'Then only 2 crew or fewer')] : [],
      entities: ships.map((ship) => ({ kind: 'ship', id: ship.id }))
    };
  }
});

// ---- compare -----------------------------------------------------------------------------------

function uniqueShips(entities) {
  const seen = new Set();
  return entities.filter((entity) => entity.kind === 'ship' && !seen.has(entity.id) && seen.add(entity.id)).map((entity) => entity.id);
}

export const compareShips = defineTool({
  name: 'compare_ships',
  intent: 'compare',
  description: {
    ko: '함선 2~4척의 화물량·승무원·선체 내구도·최저 구매가를 나란히 비교한다.',
    en: 'Compares 2-4 ships side by side: cargo, crew, hull HP and lowest recorded purchase price.'
  },
  kinds: ['ship'],
  keywords: [/비교|차이|vs\b|compare|versus|더 나|better/i],
  examples: { ko: ['커틀러스 블랙이랑 프리랜서 맥스 비교'], en: ['asgard vs aurora-es'] },
  args: { ships: { type: 'id', kind: 'ship', list: 4, required: true }, choose: { type: 'enum', values: ['f7c', 'variant'] }, among: { type: 'id', kind: 'ship', list: 12 } },
  fast(q) {
    const asked = readCompareQuestion(q);
    if (asked.chooseF7c) return { args: { ships: asked.ships.slice(0, 3), choose: 'f7c' }, score: 0.9 };
    // A name several ships share ("f7c-m"): ask which one instead of comparing the first of them.
    if (asked.among) return { args: { ships: asked.ships.slice(0, 3), choose: 'variant', among: asked.among }, score: 0.9 };
    const now = asked.ships;
    if (now.length >= 2) return { args: { ships: now.slice(0, 4) }, score: 0.9 };
    const before = uniqueShips(q.prev?.entities || []);
    if (now.length === 1 && before.length && /비교|vs\b|차이|compare|versus/i.test(q.text)) return { args: { ships: [...before.filter((id) => id !== now[0]).slice(0, 3), now[0]] }, score: 0.85 };
    if (!now.length && q.followUp && before.length >= 2 && /둘|both|either|싼|비싼|cheap|expensive|차이|비교|compare/i.test(q.text)) return { args: { ships: before.slice(0, 4) }, score: 0.8 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const asksF7c = args.choose === 'f7c' && !args.ships.some((id) => id.startsWith('f7c-'));
    const asksVariant = args.choose === 'variant' && Array.isArray(args.among) && args.among.length > 1;
    if (asksF7c || asksVariant) {
      const layers = await loadShipLayers(env);
      const choices = (asksF7c ? Object.keys(layers.ships).filter((id) => id.startsWith('f7c-')) : args.among).filter((id) => layers.ships[id]);
      const known = args.ships.filter((id) => layers.ships[id] && !choices.includes(id));
      if (known.length && choices.length) {
        const ask = f7cQuestion({ ships: known, choices, nameOf: (id) => shipName(ctx, id), lang });
        return {
          status: 'ok', answer: ask.answer, blocks: [note('info', ask.answer), list(ask.title, ask.items)], facts: {},
          sources: [], freshness: null, links: [{ label: tr('함선DB 열기', 'Open Ship DB'), hash: buildHash('ships') }],
          suggestions: ask.suggestions, entities: known.map((id) => ({ kind: 'ship', id })),
          compareIds: ask.compareIds, compareChoices: ask.choices
        };
      }
    }
    const tool = await toolCompareShips(env, args.ships);
    const ships = tool.data.ships;
    const basics = lang === 'en'
      ? (ships.length ? ships.map((ship) => `${ship.id}: cargo ${gap(ship.cargoScu, lang)} SCU, crew ${gap(ship.crewSize, lang)}, HP ${gap(ship.hp, lang)}` + (ship.cheapestBuy ? `, lowest recorded price ${price(ship.cheapestBuy.price)} aUEC (${ship.cheapestBuy.shop}@${ship.cheapestBuy.location})` : ', no recorded in-game seller')).join(' / ') : 'No ships found. Try the ship ID shown in Ship DB.')
      : (ships.length ? ships.map((ship) => `${ship.id}: 화물 ${gap(ship.cargoScu, lang)} SCU, 승무원 ${gap(ship.crewSize, lang)}, HP ${gap(ship.hp, lang)}` + (ship.cheapestBuy ? `, 최저가 ${price(ship.cheapestBuy.price)} aUEC (${ship.cheapestBuy.shop}@${ship.cheapestBuy.location})` : ', 인게임 판매처 없음')).join(' / ') : '비교할 함선을 찾지 못했습니다. 함선DB의 함선 id로 다시 시도해 주세요.');
    const names = ships.map((ship) => shipName(ctx, ship.id));
    // Stock combat figures (pilot / turret DPS, shield, armour) come with a comparison of two or more ships.
    const combat = Array.isArray(tool.compareIds) && tool.compareIds.length >= 2;
    const stocks = ships.map((ship) => ship.stock || null);
    const answer = combat ? [combatText(names, stocks, lang), basics].join('\n\n') : basics;
    const blocks = ships.length ? [comparison(tr('함선 비교', 'Ship comparison'), names, [
      { label: tr('화물', 'Cargo'), unit: 'SCU', values: ships.map((ship) => ship.cargoScu), better: 'high' },
      { label: tr('승무원', 'Crew'), values: ships.map((ship) => ship.crewSize) },
      { label: tr('선체 내구도', 'Hull HP'), unit: 'HP', values: ships.map((ship) => ship.hp), better: 'high' },
      ...(combat ? stockRows(stocks, lang) : []),
      { label: tr('최저 구매가', 'Lowest price'), unit: 'aUEC', values: ships.map((ship) => ship.cheapestBuy?.price ?? null), better: 'low' },
      { label: tr('최저가 판매처', 'Cheapest seller'), values: ships.map((ship) => (ship.cheapestBuy ? `${ship.cheapestBuy.shop}` : tr('UEX 판매 기록 없음', 'No UEX seller record'))) },
      { label: tr('대여처 수', 'Rental places'), values: ships.map((ship) => ship.rentalCount) }
    ], lang)] : [note('info', answer)];
    return {
      status: ships.length ? 'ok' : 'not-found', answer, blocks,
      facts: { ships: ships.map((ship) => (combat ? { ...ship, stock: stockFacts(ship.stock || null) } : ship)) },
      ...(lang === 'en' ? english(tool, 'compare') : { sources: tool.sources, freshness: tool.freshness }),
      ...(combat ? { compareIds: tool.compareIds } : {}),
      links: [{ label: tr('함선DB 열기', 'Open Ship DB'), hash: buildHash('ships') },
        ...(combat ? [{ label: tr('함선DB 표로 비교', 'Compare in the Ship DB table'), hash: buildHash('ships', { tab: 'table', ids: tool.compareIds }) }] : [])],
      suggestions: names.slice(0, 2).map((name) => tr(`${name} 어디서 사?`, `Where can I buy the ${name}?`)),
      entities: ships.map((ship) => ({ kind: 'ship', id: ship.id }))
    };
  }
});

// ---- market ------------------------------------------------------------------------------------

const PRICE_WORD = /시세|가격|얼마|팔|파는|사는|살\s*수|매수|매도|price|prices|sell|buy|worth|cost/i;

function looseName(text) {
  return String(text).replace(/^\s*(그럼|그러면|그리고|then|and|what about|how about)\s*/i, '').replace(/[?!.~]+$/g, '').trim()
    .replace(/(은요|는요|이요|은|는|도|요)$/u, '').trim();
}

// Kept for the handed-over selections and old clients only. It takes a typed name, so it is never
// offered to the planner: commodity_price (ids from the names index) answers price questions.
export const marketInfo = defineTool({
  name: 'market_info',
  planner: false,
  intent: 'market',
  description: {
    ko: '무역 상품 하나의 가장 싼 매수처와 가장 비싼 매도처를 UEX 기록(3일 이내)에서 찾는다.',
    en: 'Finds the cheapest places to buy and the best places to sell one trade commodity, from UEX reports no older than 3 days.'
  },
  kinds: ['commodity'],
  keywords: [/시세|가격|price|prices|sell|buy|매수|매도/i],
  examples: { ko: ['금 시세'], en: ['Gold prices'] },
  args: { query: { type: 'text', maxLength: 40, required: true, description: 'commodity name' } },
  fast(q) {
    if (q.of('ship').length) return null;
    const goods = q.of('commodity');
    if (goods.length) {
      const query = goods[0].en || goods[0].ko;
      if (q.test(PRICE_WORD)) return { args: { query }, score: 0.85 };
      if (q.prevCall('market_info') && (q.followUp || !q.rest.length)) return { args: { query }, score: 0.85 };
      if (!q.rest.length) return { args: { query }, score: 0.6 };
      return null;
    }
    if (q.entities.length) return null;
    if (q.prevCall('market_info') && q.followUp && !PRICE_WORD.test(q.text)) {
      const name = looseName(q.text);
      if (name && name.length <= 20 && name.split(/\s+/).length <= 3) return { args: { query: name }, score: 0.8 };
    }
    const englishMarket = q.text.match(/^(?:price(?:s)?(?: of)?|buy|sell)\s+(.+?)[?.!]*$/i) || q.text.match(/^(.+?)\s+(?:price|prices)[?.!]*$/i);
    const koreanMarket = q.text.match(/(.{1,20}?)\s*(시세|가격)/);
    const query = (englishMarket ? englishMarket[1] : koreanMarket ? koreanMarket[1] : '').trim();
    if (!query) return null;
    return { args: { query }, score: query.length <= 12 && query.split(/\s+/).length <= 2 ? 0.78 : 0.5 };
  },
  async run(env, request, args, ctx) {
    const lang = ctx.lang;
    const tool = await toolMarketInfo(env, request, args.query);
    const data = tool.data;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    let answer;
    if (data.status === 'unavailable') answer = unavailable(lang);
    else if (data.status === 'stale') answer = tr(`${data.commodity ?? '해당 상품'}의 3일 이내 갱신 시세가 없어 안내하지 않습니다. 무역플래너에서 갱신 시각과 함께 직접 확인해 주세요.`, `No prices updated within 3 days are available for ${data.commodity || 'this commodity'}. Check the Trade Planner for timestamps.`);
    else if (data.status === 'not-found') answer = tr(`'${data.query}' 상품을 UEX 목록에서 찾지 못했습니다. 무역플래너에서 정확한 이름으로 검색해 보세요.`, `No UEX commodity matches “${data.query}”. Try its exact name in the Trade Planner.`);
    else {
      answer = lang === 'en'
        ? `${data.commodity} — lowest buy: ${data.buys.map((row) => `${row.location} ${price(row.price)}`).join(', ') || 'none'} · highest sell: ${data.sells.map((row) => `${row.location} ${price(row.price)}`).join(', ') || 'none'} (aUEC/SCU).`
        : `${data.commodity} — 매수 최저: ${data.buys.map((row) => `${row.location} ${price(row.price)}`).join(', ') || '없음'} · 매도 최고: ${data.sells.map((row) => `${row.location} ${price(row.price)}`).join(', ') || '없음'}.`;
    }
    const columns = [{ key: 'location', label: tr('거래소', 'Terminal') }, { key: 'system', label: tr('항성계', 'System') }, { key: 'price', label: tr('가격', 'Price'), unit: 'aUEC/SCU', align: 'right' }];
    const blocks = data.status === 'ok' ? [
      ...(data.buys.length ? [table(tr(`${data.commodity} · 싸게 사는 곳`, `${data.commodity} · cheapest to buy`), columns, data.buys, { lang })] : []),
      ...(data.sells.length ? [table(tr(`${data.commodity} · 비싸게 파는 곳`, `${data.commodity} · best to sell`), columns, data.sells, { lang })] : []),
      note('limit', tr('UEX에 올라온 지 3일이 넘은 가격은 뺐습니다. 실제 가격과 재고는 게임 안에서 달라질 수 있습니다.', 'Reports older than 3 days are left out. In-game prices and stock can differ.'))
    ] : [note(data.status === 'not-found' ? 'info' : 'warning', answer)];
    return {
      status: data.status || 'ok', answer, blocks,
      facts: data.status === 'ok' ? { commodity: data.commodity, buys: data.buys, sells: data.sells } : {},
      ...(lang === 'en' ? english(tool, 'market') : { sources: tool.sources, freshness: tool.freshness }),
      links: [{ label: tr('시세 화면 열기', 'Open Prices'), hash: buildHash('market') }, { label: tr('무역플래너 열기', 'Open Trade Planner'), hash: buildHash('trade-planner') }],
      suggestions: []
    };
  }
});

// ---- events and notices ------------------------------------------------------------------------

// The start time (Korean time) goes after the event date. A date text that already holds a time is left as it is.
function eventWhen(event) {
  if (!event.dateLabel) return event.status;
  return event.startTime && !/\d{1,2}\s*:\s*\d{2}|\d{1,2}\s*시|\d{1,2}\s*(?:am|pm)\b/i.test(event.dateLabel) ? `${event.dateLabel} ${event.startTime} KST` : event.dateLabel;
}

export const upcomingEvents = defineTool({
  name: 'upcoming_events',
  explain: false, // event titles are text typed into the CMS
  intent: 'events',
  description: { ko: '다가오는 함대 일정(작전·이벤트)을 가까운 순으로 보여 준다.', en: 'Lists upcoming fleet events and operations, nearest first.' },
  keywords: [/일정|작전|이벤트|스케줄|\b(events?|schedule|operations?)\b/i],
  examples: { ko: ['다가오는 일정 알려줘'], en: ['upcoming events'] },
  args: {},
  fast(q) {
    return q.test(/일정|작전|이벤트|스케줄|\b(events?|schedule|operations?)\b/i) ? { args: {}, score: q.entities.length ? 0.6 : 0.8 } : null;
  },
  async run(env, _request, _args, ctx) {
    const lang = ctx.lang;
    const tool = await toolUpcomingEvents(env, lang);
    const data = tool.data;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const answer = data.status === 'unavailable' ? unavailable(lang)
      : data.events.length ? tr('다가오는 일정: ', 'Upcoming events: ') + data.events.map((event) => `${event.title}${lang === 'en' ? ' ' : ''}(${eventWhen(event)})`).join(', ') + (lang === 'en' ? '' : '.')
        : tr('등록된 공개 일정이 없습니다.', 'No upcoming public events.');
    const blocks = data.status === 'ok' && data.events.length
      ? [list(tr('다가오는 일정', 'Upcoming events'), data.events.map((event) => ({ title: event.title, detail: [event.dateLabel ? eventWhen(event) : '', event.status].filter(Boolean).join(' · ') })))]
      : [note(data.status === 'unavailable' ? 'warning' : 'info', answer)];
    return {
      status: data.status === 'unavailable' ? 'unavailable' : data.events.length ? 'ok' : 'empty', answer, blocks,
      facts: data.status === 'ok' ? { events: data.events } : {},
      ...(lang === 'en' ? english(tool, 'events') : { sources: tool.sources, freshness: tool.freshness }),
      links: [{ label: tr('일정 화면 열기', 'Open Schedule'), hash: buildHash('schedule') }],
      suggestions: [tr('최근 공지 알려줘', 'Recent notices')]
    };
  }
});

export const recentNotices = defineTool({
  name: 'recent_notices',
  explain: false, // notice titles are text typed into the CMS
  intent: 'notices',
  description: { ko: '최근 함대 공지 제목과 날짜를 보여 준다.', en: 'Lists the most recent fleet notices with their dates.' },
  keywords: [/공지|소식|뉴스|\b(notices?|news|announcements?)\b/i],
  examples: { ko: ['최근 공지 알려줘'], en: ['recent notices'] },
  args: {},
  fast(q) {
    return q.test(/공지|소식|뉴스|\b(notices?|news|announcements?)\b/i) ? { args: {}, score: q.entities.length ? 0.6 : 0.8 } : null;
  },
  async run(env, _request, _args, ctx) {
    const lang = ctx.lang;
    const tool = await toolRecentNotices(env, lang);
    const data = tool.data;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const answer = data.status === 'unavailable' ? unavailable(lang)
      : data.notices.length ? tr('최근 공지: ', 'Recent notices: ') + data.notices.map((notice) => `${notice.title}${lang === 'en' ? ' ' : ''}(${notice.date})`).join(', ') + (lang === 'en' ? '' : '.')
        : tr('등록된 공지가 없습니다.', 'No public notices.');
    const blocks = data.status === 'ok' && data.notices.length
      ? [list(tr('최근 공지', 'Recent notices'), data.notices.map((notice) => ({ title: notice.title, detail: [notice.date, notice.tag].filter(Boolean).join(' · ') })))]
      : [note(data.status === 'unavailable' ? 'warning' : 'info', answer)];
    return {
      status: data.status === 'unavailable' ? 'unavailable' : data.notices.length ? 'ok' : 'empty', answer, blocks,
      facts: data.status === 'ok' ? { notices: data.notices } : {},
      ...(lang === 'en' ? english(tool, 'notices') : { sources: tool.sources, freshness: tool.freshness }),
      links: [{ label: tr('공지 화면 열기', 'Open Notices'), hash: buildHash('notices') }],
      suggestions: [tr('다가오는 일정 알려줘', 'Upcoming events')]
    };
  }
});
