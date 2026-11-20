// VOLT AI tool — trade routes for a ship and a budget, narrowed so they fit a Pages Function.
//
// Calculation: js/trade-engine.js (the module behind the Trade Routes screen), on UEX price reports
// read in-process (trade-data.js). Only reports from the last 3 days, live terminals, goods legal at
// both ends (unless illegal=true).
//
// What runs here and what does not (Workers Free allows about 10 ms of CPU):
//   - one commodity, routes from one place or to one place: engine.rankRoutes, 1 good, no return
//     trip, top 3 (about 1 ms on the build PC);
//   - one whole system: ranking every pair of Stanton costs 5 to 6 ms, so the goods are narrowed first
//     to the 8 with the largest price difference per SCU and the 8 with the largest difference in
//     percent (engine.commoditySummary, 0.2 ms), and only those are ranked (about 1.5 ms). The answer
//     says so and links to the full ranking;
//   - a given pair of places: engine.evaluateRoute for each terminal pair (well under 1 ms);
//   - no narrowing given: the search is limited to Stanton and the answer says so;
//   - the whole market at once, mixed loads, return trips and multi-stop tours are NOT computed here:
//     the answer links to the Trade Routes screen with the same ship, budget and system filled in
//     (the screen's own read-only "shared view" keys: ship, b, sys), or to the tour tab.
//   - no ship named: price differences per SCU only (nothing about quantity or profit).
// Every time is the engine's unvalidated estimate and is labelled 추정. No demand figure exists in the
// data, so a route never promises that the destination takes the whole load.

import { defineTool } from './registry.js';
import { table, facts, note, buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTrade, engine, MAX_AGE_DAYS, ageText, terminalLabel, systemLabel, commodityLabel, uexSources, unavailableText, parseMoney, sameSpan } from './trade-data.js';

const SYSTEM_NAME = { stanton: 'Stanton', pyro: 'Pyro', nyx: 'Nyx' };
const ROUTE = /무역\s*(루트|경로|로|뭐|뭘|추천|어떤|어디|할)|루트|경로|\broutes?\b|trade run|돌\s*만한|돌릴\s*만|장사|차익|팔만한|팔\s*만한|사서.{0,14}팔|buy.{0,30}sell|what.{0,14}(haul|trade)|뭐\s*(실어|싣)|돈\s*(제일\s*|가장\s*|잘\s*|많이\s*)*(벌|되|버는|됨|돼)|수익\s*(나|좋|높)|벌이|\bprofit|best trade|make (money|credits)|earn (money|credits|auec)/i;
// "프로스펙터로 뭐 캐는 게 돈 돼?" is a mining question: trade routes say nothing about it.
const NOT_TRADE = /캐는|캐면|캘|채광|채굴|임무|미션|현상금|\b(min(e|ing)|missions?|bount(y|ies))\b/i;
const HOWTO = /어떻게\s*(써|쓰|사용)|사용법|쓰는\s*법|how (do|to|can) (i )?use/i;
const TRAVEL = /거리|가는\s*(법|길|방법)|어떻게\s*가|\bfar\b|distance|how (do|can) i get/i;
const TOUR = /들르|들러|순회|돌기|여러\s*곳|\btour\b|multi|\bstops?\b/i;
const STOPS = /(\d)\s*(군데|곳|개\s*(정거장|장소|거래소)|\s*stops?|\s*places)/i;
const ILLEGAL = /불법\s*(포함|도|까지)|밀수|include illegal|smuggl/i;

const LIMIT_WORD = {
  ko: { ship: '화물칸 크기', stock: '보고된 재고', budget: '가진 돈', destination: '파는 곳이 받는 양', boxes: '상자 크기' },
  en: { ship: 'hold size', stock: 'reported stock', budget: 'your money', destination: 'what the destination takes', boxes: 'box sizes' }
};

function readQuestion(q) {
  const ship = q.of('ship')[0]?.id;
  const budget = parseMoney(q.text);
  const system = q.of('system')[0]?.id;
  const commodity = q.of('commodity')[0]?.id;
  const places = q.of('place').filter((place) => !q.of('system').some((item) => sameSpan(item, place))).sort((left, right) => left.from - right.from);
  const tour = q.test(TOUR) ? STOPS.exec(q.text) : null;
  const args = {};
  if (ship) args.ship = ship;
  if (budget) args.budget = budget;
  if (system) args.system = system;
  if (commodity) args.commodity = commodity;
  if (places.length >= 2) { args.from = places[0].id; args.to = places[1].id; }
  else if (places.length === 1) {
    const after = q.lower.slice(places[0].to, places[0].to + 10);
    const before = q.lower.slice(Math.max(0, places[0].from - 12), places[0].from);
    const selling = /^\s*(에|에다|에다가|으로|로)?\s*(팔|가져|납품)/.test(after) || /sell\s*(it\s*)?(at|in|to)\s*$/.test(before) || /\bto\s*$/.test(before);
    args[selling ? 'to' : 'from'] = places[0].id;
  }
  if (tour) args.stops = Number(tour[1]);
  else if (q.test(TOUR) && q.test(/루트|경로|route|tour/i)) args.stops = 3;
  if (q.test(ILLEGAL)) args.illegal = true;
  return args;
}

export const tradeRoutes = defineTool({
  name: 'trade_routes',
  intent: 'routes',
  description: {
    ko: '함선과 가진 돈으로 돌 만한 무역 경로(사는 곳 → 파는 곳, 상품, 실을 양, 예상 이익)를 한 항성계·한 상품·한 출발지 범위에서 찾는다. 두 장소 사이에 차익이 나는 상품도 찾는다.',
    en: 'Trade routes for a ship and a budget (buy place → sell place, commodity, quantity, expected profit), searched within one system, one commodity, or from/to one place. With from and to: goods that pay between those two places. Give at least one of system, commodity, from, to.'
  },
  // No entity kinds: a place or a system name alone must not put this tool on the planner's shortlist
  // (six places, and many tools take places). Its keywords and its fast rule do.
  kinds: [],
  keywords: [ROUTE, /예산|budget|aUEC|만\s*(들고|있|으로)|억/i],
  examples: { ko: ['C2로 500만 들고 스탠턴에서 돌 만한 무역 루트', '에어리어 18에서 사서 로어빌에 팔 만한 거'], en: ['Trade routes in Pyro for a Caterpillar with 3 million'] },
  gate: 'fleet',
  args: {
    ship: { type: 'id', kind: 'ship', description: 'the ship that carries the cargo' },
    budget: { type: 'number', min: 0, max: 1e12, description: 'aUEC the member can spend' },
    system: { type: 'enum', values: ['stanton', 'pyro', 'nyx'], description: 'both ends in this system' },
    commodity: { type: 'id', kind: 'commodity' },
    from: { type: 'id', kind: 'place', description: 'place to buy at' },
    to: { type: 'id', kind: 'place', description: 'place to sell at' },
    stops: { type: 'number', min: 2, max: 8, integer: true, description: 'only when a multi-stop tour is asked for' },
    illegal: { type: 'boolean', description: 'true = also use illegal goods' }
  },
  fast(q) {
    if (q.test(HOWTO) || q.test(TRAVEL) || q.test(NOT_TRADE)) return null;
    const signal = q.test(ROUTE) || q.of('term').some((entity) => entity.id === 'topic.route');
    const args = readQuestion(q);
    const narrowed = Object.keys(args).length > 0;
    const before = q.prevCall('trade_routes');
    if (signal) {
      // "그럼 파이로에서는?" keeps the ship and budget of the previous search.
      if (before && q.followUp) return { args: { ...before, ...args }, score: 0.9 };
      return { args, score: narrowed ? 0.9 : 0.6 };
    }
    const foreign = q.entities.some((entity) => !entity.hint && !['ship', 'commodity', 'place', 'system'].includes(entity.kind));
    if (before && narrowed && !foreign && (q.followUp || q.text.length <= 25) && (args.budget || args.system) && !args.from && !args.to) {
      return { args: { ...before, ...args }, score: 0.9 }; // above the generic follow-up (0.88), which would read "파이로" as a place to buy at
    }
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const nameOf = (kind, id) => { const entity = getEntity(ctx.index, kind, id); return entity ? entityName(entity, lang) : id; };
    const shipName = args.ship ? nameOf('ship', args.ship) : null;
    const remembered = [
      ...(args.ship ? [{ kind: 'ship', id: args.ship }] : []), ...(args.commodity ? [{ kind: 'commodity', id: args.commodity }] : []),
      ...(args.from ? [{ kind: 'place', id: args.from }] : []), ...(args.to ? [{ kind: 'place', id: args.to }] : [])
    ];
    // With a ship the link carries the screen's read-only shared view: ship, b (money), sys, and rt=0 (no return trip),
    // so the screen starts from the same conditions this answer used. Without a ship the screen ignores b and sys.
    const screen = (extra = {}) => buildHash('routes', { ...(args.ship ? { ship: args.ship, rt: 0 } : {}), ...(Number.isFinite(args.budget) ? { b: args.budget } : {}), ...extra });
    const trade = await loadTrade(env, ctx);
    if (!trade.ok) {
      return {
        status: 'unavailable', blocks: [note('warning', unavailableText(lang))], facts: {}, sources: [],
        freshness: { label: tr('UEX 가격', 'UEX prices'), at: null, status: 'unavailable' },
        links: [{ label: tr('무역 경로 화면 열기', 'Open Trade Routes'), hash: screen() }], entities: remembered
      };
    }
    const model = trade.model;
    const settings = { ship: args.ship || null, budget: Number.isFinite(args.budget) ? args.budget : null, now: ctx.now, maxAgeDays: MAX_AGE_DAYS };
    const legalOnly = args.illegal !== true;
    const fromIds = args.from ? trade.byLocation.get(args.from) || [] : null;
    const toIds = args.to ? trade.byLocation.get(args.to) || [] : null;
    const commodityUex = args.commodity ? trade.byGame.get(args.commodity) || null : null;
    const label = (id) => terminalLabel(trade, ctx, model.terminals.get(id));
    const blocks = [];
    const links = [];
    const factOut = { ship: shipName, budget: settings.budget };
    let newest = 0; let used = 0; let status = 'ok';

    // A named place or commodity that UEX does not trade: say so instead of searching something else.
    const missingPlace = [[args.from, fromIds], [args.to, toIds]].filter(([id, ids]) => id && !ids.length).map(([id]) => nameOf('place', id));
    if (missingPlace.length || (args.commodity && !commodityUex)) {
      const what = missingPlace.length ? missingPlace.join(', ') : nameOf('commodity', args.commodity);
      return {
        status: 'empty', facts: factOut, ...uexSources(trade, ctx),
        blocks: [note('info', missingPlace.length
          ? tr(`${what}: UEX에 등록된 상품 거래 터미널이 없어서 경로를 계산할 수 없습니다. 도시나 정거장 이름으로 다시 물어봐 주세요.`, `${what}: UEX lists no commodity terminal there, so no route can be worked out. Try a city or a station.`)
          : tr(`${what}: UEX에 거래 기록이 없는 상품입니다.`, `${what}: UEX has no trade record for this commodity.`))],
        links: [{ label: tr('무역 경로 화면 열기', 'Open Trade Routes'), hash: screen() }], entities: remembered
      };
    }

    // ---- the ship ----
    let profile = null;
    if (args.ship) {
      profile = engine.shipProfile(model, settings);
      const capacity = profile.known ? profile.capacity : null;
      blocks.push(facts(tr('계산에 쓴 조건', 'Conditions used'), [
        { label: tr('함선', 'Ship'), value: shipName },
        { label: tr('화물칸 (기본 장착, 게임 파일)', 'Cargo hold (default loadout, game files)'), value: capacity, unit: 'SCU' },
        settings.budget === null
          ? { label: tr('가진 돈', 'Budget'), value: tr('말해 주지 않음 (돈 때문에 양을 줄이지 않았습니다)', 'not given (quantity is not limited by money)') }
          : { label: tr('가진 돈', 'Budget'), value: settings.budget, unit: 'aUEC' }
      ], lang));
      factOut.capacity = capacity;
      if (!profile.exists || !profile.known || !(profile.capacity > 0)) {
        blocks.push(note(profile.known ? 'info' : 'missing', !profile.exists || !profile.known
          ? tr(`${shipName}: 화물칸 크기가 게임 자료에 없음. 그래서 실을 양과 이익은 계산하지 않고 SCU당 차익만 보여 드립니다.`, `${shipName}: the hold size is not in the game data, so only the price difference per SCU is shown.`)
          : tr(`${shipName}: 기본 장착에 화물칸이 없는 함선입니다. SCU당 차익만 보여 드립니다.`, `${shipName}: this ship has no cargo grid in its default loadout. Only the price difference per SCU is shown.`)));
        profile = null;
      }
    }
    const withShip = Boolean(profile);
    if (!withShip) settings.ship = null;

    // ---- multi-stop tours are for the browser ----
    if (args.stops) {
      blocks.push(note('limit', tr(
        `${args.stops}곳을 도는 경로는 계산할 조합이 너무 많아서 여기서는 계산하지 않습니다. 아래 "여러 곳 돌기" 화면에서 같은 함선과 돈으로 계산해 보세요. 그 대신 한 번 사서 한 번 파는 경로 중 좋은 것을 먼저 보여 드립니다.`,
        `A tour of ${args.stops} places has too many combinations to work out here. Use the multi-stop screen below with the same ship and money. Meanwhile, here are good single buy-and-sell routes.`)));
      links.push({ label: tr('여러 곳 돌기 화면 열기', 'Open the multi-stop planner'), hash: buildHash('tours', { n: args.stops }) });
      factOut.stops = args.stops;
    }

    const goodRow = (good) => ({
      commodity: commodityLabel(ctx, model.commodities.get(good.c)), quantity: good.quantity, buyPrice: good.buyPrice, sellPrice: good.sellPrice, profit: good.profit,
      limitedBy: (lang === 'en' ? LIMIT_WORD.en : LIMIT_WORD.ko)[good.limitedBy] || null
    });
    const routeFacts = (route) => {
      const minutes = route.time?.known && route.seconds > 0 ? Math.round(route.seconds / 60) : null;
      newest = Math.max(newest, ...route.goods.map((good) => Math.max(good.buyAt || 0, good.sellAt || 0)));
      used += route.goods.length * 2;
      return [
        { label: tr('드는 돈', 'Money needed'), value: route.investment, unit: 'aUEC', digits: 0 },
        { label: tr('예상 이익 (편도 한 번)', 'Expected profit (one way, once)'), value: route.profit, unit: 'aUEC', digits: 0 },
        { label: tr('걸리는 시간 (추정, 검증 안 됨)', 'Time (estimate, not validated)'), value: minutes, unit: tr('분', 'min'), note: minutes === null ? tr('이 구간은 시간을 추정할 수 없습니다', 'no estimate for this leg') : '' },
        { label: tr('가장 오래된 가격 보고', 'Oldest price report used'), value: ageText(route.oldestAt, ctx.now, lang) },
        ...(route.goods[0]?.limitedBy ? [{ label: tr('양을 정한 것', 'Quantity limited by'), value: (lang === 'en' ? LIMIT_WORD.en : LIMIT_WORD.ko)[route.goods[0].limitedBy] || route.goods[0].limitedBy }] : [])
      ];
    };

    if (fromIds && toIds) {
      // ---- a given pair of places ----
      const fromName = nameOf('place', args.from); const toName = nameOf('place', args.to);
      factOut.from = fromName; factOut.to = toName;
      if (withShip) {
        let best = null;
        for (const from of fromIds.slice(0, 3)) for (const to of toIds.slice(0, 3)) {
          const result = engine.evaluateRoute(model, settings, { from, to }, { maxGoods: 3, legalOnly });
          if (result.ok && result.route.quantity > 0 && result.route.profit > 0 && (!best || result.route.profit > best.profit)) best = result.route;
        }
        if (best) {
          const rows = best.goods.map(goodRow);
          blocks.push(table(tr(`${fromName}에서 사서 ${toName}에 팔기`, `Buy at ${fromName}, sell at ${toName}`), [
            { key: 'commodity', label: tr('상품', 'Commodity') }, { key: 'quantity', label: tr('실을 양', 'Quantity'), unit: 'SCU', align: 'right' },
            { key: 'buyPrice', label: tr('사는 값', 'Buy'), unit: 'aUEC/SCU', align: 'right' }, { key: 'sellPrice', label: tr('파는 값', 'Sell'), unit: 'aUEC/SCU', align: 'right' },
            { key: 'profit', label: tr('예상 이익', 'Profit'), unit: 'aUEC', digits: 0, align: 'right' }
          ], rows, { lang }));
          blocks.push(facts('', routeFacts(best), lang));
          factOut.goods = rows; factOut.investment = best.investment; factOut.profit = best.profit; factOut.minutes = best.seconds ? Math.round(best.seconds / 60) : null;
          links.push({ label: tr('무역 경로 화면에서 이 경로 열기', 'Open this route on Trade Routes'), hash: screen({ from: best.from, to: best.to }) });
          links.push({ label: tr('지도에서 경로 보기', 'Show the route on the map'), hash: buildHash('starmap', { route: [best.from, best.to] }) });
        } else {
          status = 'empty';
          blocks.push(note('info', tr(`${fromName}에서 사서 ${toName}에 팔 때 이익이 나는 상품이 지금 UEX 기록(${MAX_AGE_DAYS}일 이내)에는 없습니다.`, `Nothing bought at ${fromName} sells at a profit at ${toName} in the UEX reports of the last ${MAX_AGE_DAYS} days.`)));
          links.push({ label: tr('무역 경로 화면에서 확인', 'Check on Trade Routes'), hash: screen({ from: fromIds[0], to: toIds[0] }) });
        }
      } else {
        // No ship: the price difference per SCU for each good both places trade.
        const offers = new Map();
        for (const id of fromIds) for (const item of engine.terminalSheet(model, settings, id).buys || []) {
          if (item.ageLevel !== 'ok' || item.soldOut || (legalOnly && item.legal === false)) continue;
          const known = offers.get(item.c);
          if (!known || item.price < known.price) offers.set(item.c, item);
        }
        const rows = [];
        for (const id of toIds) for (const item of engine.terminalSheet(model, settings, id).sells || []) {
          const offer = offers.get(item.c);
          if (!offer || item.ageLevel !== 'ok' || (legalOnly && item.legal === false) || !(item.price > offer.price)) continue;
          rows.push({ c: item.c, commodity: commodityLabel(ctx, model.commodities.get(item.c)), buyPrice: offer.price, sellPrice: item.price, margin: Math.round((item.price - offer.price) * 100) / 100, reported: ageText(Math.min(offer.at, item.at), ctx.now, lang), at: Math.max(offer.at, item.at) });
        }
        const bestPer = new Map();
        for (const row of rows) if (!bestPer.has(row.c) || row.margin > bestPer.get(row.c).margin) bestPer.set(row.c, row);
        const list = [...bestPer.values()].sort((left, right) => right.margin - left.margin);
        if (list.length) {
          for (const row of list.slice(0, 6)) { newest = Math.max(newest, row.at); used += 2; }
          blocks.push(table(tr(`${fromName}에서 사서 ${toName}에 팔면 차익이 나는 상품`, `Goods that pay when bought at ${fromName} and sold at ${toName}`), [
            { key: 'commodity', label: tr('상품', 'Commodity') }, { key: 'buyPrice', label: tr('사는 값', 'Buy'), unit: 'aUEC/SCU', align: 'right' },
            { key: 'sellPrice', label: tr('파는 값', 'Sell'), unit: 'aUEC/SCU', align: 'right' }, { key: 'margin', label: tr('SCU당 차익', 'Difference per SCU'), unit: 'aUEC', align: 'right' },
            { key: 'reported', label: tr('더 오래된 보고', 'Older report') }
          ], list.slice(0, 6), { lang, total: list.length }));
          blocks.push(note('info', tr('함선과 가진 돈을 알려 주면 실을 수 있는 양과 예상 이익까지 계산해 드려요.', 'Tell me your ship and money and I will work out the quantity and the expected profit.')));
          factOut.goods = list.slice(0, 6).map(({ commodity, buyPrice, sellPrice, margin, reported }) => ({ commodity, buyPrice, sellPrice, margin, reported }));
          factOut.total = list.length;
        } else {
          status = 'empty';
          blocks.push(note('info', tr(`${fromName}에서 사서 ${toName}에 팔 때 차익이 나는 상품이 지금 UEX 기록(${MAX_AGE_DAYS}일 이내)에는 없습니다.`, `Nothing bought at ${fromName} sells for more at ${toName} in the UEX reports of the last ${MAX_AGE_DAYS} days.`)));
        }
        links.push({ label: tr('무역 경로 화면에서 이 경로 열기', 'Open this route on Trade Routes'), hash: buildHash('routes', { from: fromIds[0], to: toIds[0] }) });
        links.push({ label: tr('지도에서 경로 보기', 'Show the route on the map'), hash: buildHash('starmap', { route: [args.from, args.to] }) });
      }
    } else {
      // ---- a narrowed search ----
      const narrowed = Boolean(args.system || commodityUex || fromIds || toIds);
      const system = args.system || (narrowed ? null : 'stanton');
      const filters = {
        ...(system ? { system: SYSTEM_NAME[system] } : {}), ...(commodityUex ? { commodity: commodityUex } : {}),
        ...(fromIds ? { from: fromIds } : {}), ...(toIds ? { to: toIds } : {}), legalOnly
      };
      const scope = [
        system ? systemLabel(ctx, SYSTEM_NAME[system]) : null, args.commodity ? nameOf('commodity', args.commodity) : null,
        args.from ? tr(`${nameOf('place', args.from)} 출발`, `from ${nameOf('place', args.from)}`) : null, args.to ? tr(`${nameOf('place', args.to)} 도착`, `to ${nameOf('place', args.to)}`) : null
      ].filter(Boolean).join(' · ');
      factOut.scope = scope;
      if (!narrowed) {
        blocks.push(note('limit', tr(
          '범위를 말해 주지 않아서 스탠턴 안에서만 찾았습니다. 파이로·닉스나 항성계를 넘는 경로, 돌아오는 길까지 본 순위는 아래 무역 경로 화면에서 볼 수 있어요.',
          'No area was given, so only Stanton was searched. Pyro, Nyx, routes across systems and rankings with the return trip are on the Trade Routes screen below.')));
      }
      if (withShip) {
        // A whole system: rank only the goods with the largest price differences (see the header).
        let shortlist = null;
        if (system && !commodityUex && !fromIds && !toIds) {
          const paying = engine.commoditySummary(model, settings, { system: SYSTEM_NAME[system] }).rows.filter((row) => row.margin > 0 && (!legalOnly || row.legalEverywhere !== false));
          const byPercent = [...paying].sort((left, right) => (right.marginPercent ?? 0) - (left.marginPercent ?? 0));
          shortlist = [...new Set([...paying.slice(0, 8), ...byPercent.slice(0, 8)].map((row) => row.c))];
        }
        const result = shortlist && !shortlist.length ? { routes: [], total: 0 }
          : engine.rankRoutes(model, settings, { ...filters, ...(shortlist ? { commodity: shortlist } : {}), maxGoods: 1, returnTrip: false, limit: 3, sort: 'perHour' });
        const rows = result.routes.map((route) => ({
          from: label(route.from), to: label(route.to), commodity: commodityLabel(ctx, model.commodities.get(route.goods[0]?.c)),
          quantity: route.quantity, investment: route.investment, profit: route.profit, hourly: route.profitPerHour
        }));
        if (rows.length) {
          blocks.push(table(tr(`돌 만한 무역 경로 · ${scope} (시간당 이익 순)`, `Trade routes · ${scope} (best profit per hour first)`), [
            { key: 'from', label: tr('사는 곳', 'Buy at') }, { key: 'to', label: tr('파는 곳', 'Sell at') }, { key: 'commodity', label: tr('상품', 'Commodity') },
            { key: 'quantity', label: tr('실을 양', 'Quantity'), unit: 'SCU', align: 'right' }, { key: 'hourly', label: tr('시간당 이익 (추정)', 'Profit per hour (estimate)'), unit: 'aUEC/h', digits: 0, align: 'right' },
            { key: 'profit', label: tr('예상 이익', 'Profit'), unit: 'aUEC', digits: 0, align: 'right' }
          ], rows, { lang, total: shortlist ? null : result.total }));
          if (shortlist) blocks.push(note('limit', tr(`${scope} 전체를 다 견주지는 않았습니다. 가격 차이가 큰 상품 ${shortlist.length}가지만 놓고 계산한 결과라서, 전체 순위는 아래 무역 경로 화면에서 확인해 주세요.`, `Not every pair in ${scope} was compared: only the ${shortlist.length} goods with the largest price differences were ranked. The full ranking is on the Trade Routes screen below.`)));
          blocks.push(facts(tr('첫 번째 경로 자세히', 'The first route in detail'), routeFacts(result.routes[0]), lang));
          for (const route of result.routes.slice(1)) { newest = Math.max(newest, ...route.goods.map((good) => Math.max(good.buyAt || 0, good.sellAt || 0))); used += route.goods.length * 2; }
          factOut.routes = rows; if (!shortlist) factOut.total = result.total;
          factOut.minutes = result.routes[0].seconds ? Math.round(result.routes[0].seconds / 60) : null;
          links.push({ label: tr('무역 경로 화면에서 첫 경로 열기', 'Open the first route on Trade Routes'), hash: screen({ from: result.routes[0].from, to: result.routes[0].to }) });
          links.push({ label: tr('지도에서 경로 보기', 'Show the route on the map'), hash: buildHash('starmap', { route: [result.routes[0].from, result.routes[0].to] }) });
          const first = model.terminals.get(result.routes[0].from); const second = model.terminals.get(result.routes[0].to);
          for (const terminal of [first, second]) if (terminal?.locationId) remembered.push({ kind: 'place', id: terminal.locationId });
        } else {
          status = 'empty';
          blocks.push(note('info', tr(`${scope}: 이 조건으로 이익이 나는 경로가 지금 UEX 기록(${MAX_AGE_DAYS}일 이내)에는 없습니다. 돈을 늘리거나 다른 항성계로 물어봐 주세요.`, `${scope}: no route makes a profit with these conditions in the UEX reports of the last ${MAX_AGE_DAYS} days. Try more money or another system.`)));
        }
      } else {
        const summary = engine.commoditySummary(model, settings, { ...(system ? { system: SYSTEM_NAME[system] } : {}), ...(commodityUex ? { commodity: commodityUex } : {}) });
        const rows = summary.rows.filter((row) => row.margin > 0 && (!legalOnly || row.legalEverywhere !== false)).slice(0, 5).map((row) => {
          newest = Math.max(newest, row.cheapestBuy.at || 0, row.bestSell.at || 0); used += 2;
          return { commodity: commodityLabel(ctx, model.commodities.get(row.c)), from: label(row.cheapestBuy.t), to: label(row.bestSell.t), buyPrice: row.cheapestBuy.price, sellPrice: row.bestSell.price, margin: Math.round(row.margin * 100) / 100 };
        });
        if (rows.length) {
          blocks.push(table(tr(`SCU당 차익이 큰 상품 · ${scope}`, `Largest price difference per SCU · ${scope}`), [
            { key: 'commodity', label: tr('상품', 'Commodity') }, { key: 'from', label: tr('가장 싼 곳', 'Cheapest') }, { key: 'to', label: tr('가장 비싼 곳', 'Best sale') },
            { key: 'buyPrice', label: tr('사는 값', 'Buy'), unit: 'aUEC/SCU', align: 'right' }, { key: 'sellPrice', label: tr('파는 값', 'Sell'), unit: 'aUEC/SCU', align: 'right' },
            { key: 'margin', label: tr('SCU당 차익', 'Difference per SCU'), unit: 'aUEC', align: 'right' }
          ], rows, { lang }));
          blocks.push(note('info', tr('이 표는 가격 차이만 본 것입니다. 함선과 가진 돈을 알려 주면 실을 수 있는 양, 예상 이익, 걸리는 시간까지 계산해 드려요.', 'This table only compares prices. Tell me your ship and money and I will work out quantity, expected profit and time.')));
          factOut.goods = rows;
        } else {
          status = 'empty';
          blocks.push(note('info', tr(`${scope}: 차익이 나는 상품이 지금 UEX 기록(${MAX_AGE_DAYS}일 이내)에는 없습니다.`, `${scope}: no good shows a price difference in the UEX reports of the last ${MAX_AGE_DAYS} days.`)));
        }
      }
      links.push({ label: tr('무역 경로 화면에서 전체 순위 보기', 'Full ranking on Trade Routes'), hash: screen({ ...(system ? { sys: SYSTEM_NAME[system] } : {}), ...(commodityUex ? { c: commodityUex } : {}), ...(fromIds && !toIds ? { from: fromIds[0] } : {}), ...(toIds && !fromIds ? { to: toIds[0] } : {}) }) });
    }

    if (status === 'ok') {
      blocks.push(note('limit', tr(
        `가격이 그대로라고 보고 계산한 값입니다. UEX에 올라온 지 ${MAX_AGE_DAYS}일이 넘은 보고와 불법 품목은 뺐고, 파는 곳이 얼마나 받아 주는지는 자료에 없습니다. 연료비와 수리비는 넣지 않았습니다.`,
        `Worked out as if prices stay the same. Reports older than ${MAX_AGE_DAYS} days and illegal goods are left out, and how much the destination takes is not in the data. Fuel and repairs are not included.`)));
    }
    return {
      status, blocks, facts: factOut,
      ...uexSources(trade, ctx, { hash: buildHash('routes'), reports: used || null, newestAt: newest || null }),
      links: links.slice(0, 4),
      suggestions: [
        ...(withShip ? [] : [tr('C2로 500만 들고 스탠턴에서 돌 만한 무역 루트', 'Trade routes in Stanton for a C2 with 5 million')]),
        ...(args.system !== 'pyro' && withShip ? [tr('그럼 파이로에서는?', 'What about Pyro?')] : []),
        ...(factOut.routes?.[0] ? [tr(`${factOut.routes[0].commodity} 시세`, `${factOut.routes[0].commodity} prices`)] : factOut.goods?.[0] ? [tr(`${factOut.goods[0].commodity} 시세`, `${factOut.goods[0].commodity} prices`)] : [])
      ].slice(0, 3),
      entities: remembered.slice(0, 6)
    };
  }
});
