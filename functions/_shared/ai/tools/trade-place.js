// VOLT AI tool — what one trading place sells to players and buys from them.
//
// Data: UEX price reports (in-process, see trade-data.js) for the commodity terminals that the game
// data places at this location (data/trade/world.json joins). Reports older than 3 days, sold-out
// reports and terminals that are not on the live servers are left out. Legal status of each good at
// this place comes from the game files (the place's jurisdiction).
// A place with no commodity terminal gets a plain "no terminal here" answer, never an empty table.

import { defineTool } from './registry.js';
import { table, facts, note, buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTrade, engine, MAX_AGE_DAYS, ageText, historicalPrices, commodityLabel, uexSources, unavailableText, sameSpan, leansOnPrevious } from './trade-data.js';

const ROWS = 8;
const WHAT = /뭐\s*(팔|파|사|살|삼)|뭘\s*(팔|파|사|살)|무엇을\s*(팔|사)|파는\s*(거|것|게|물건|품목|상품)|사는\s*(거|것|물건|품목|상품)|살\s*수\s*있는|팔\s*수\s*있는|취급|거래\s*품목|품목|what (can i|do they|does it|can you) (buy|sell)|what.{0,20}(sold|sells|buys|for sale)|what (does|do|can)\b.{0,14}\b(sell|buy)|commodit(y|ies) (at|in|on)|sells? what|buys? what/i;
const CONTRABAND = /(?:불법|통제)\s*(?:물건|화물|물품|품목)|밀수품|contraband|illegal goods/i;
const PRICES = /시세|가격|\bprices?\b/i;
const OTHER = /함선|총|무기|방어구|갑옷|부품|임무|미션|병원|정제|ship|weapon|armor|armour|mission|hospital|refiner/i;

export const tradePlace = defineTool({
  name: 'trade_place',
  intent: 'market',
  description: {
    ko: '거래소(도시·정거장·전초기지) 한 곳에서 살 수 있는 상품과 팔 수 있는 상품, 가격과 UEX 보고 시각.',
    en: 'One trading place (city, station, outpost): commodities you can buy there and commodities you can sell there, with prices and UEX report ages.'
  },
  // No entity kinds: a place or a system name alone must not put this tool on the planner's shortlist
  // (six places, and many tools take places). Its keywords and its fast rule do.
  kinds: [],
  keywords: [WHAT, /거래소|터미널|terminal|trading post/i],
  examples: { ko: ['에어리어 18에서 뭐 팔아?'], en: ['What can I sell at Lorville?'] },
  gate: 'fleet',
  args: {
    place: { type: 'id', kind: 'place', required: true },
    restrictedOnly: { type: 'boolean' },
    side: { type: 'enum', values: ['both', 'buy', 'sell'], default: 'both', description: 'buy = goods the player can buy there, sell = goods the player can sell there' }
  },
  fast(q) {
    // "에어리어 18 시세": prices at a place, when no commodity is named.
    if (!(q.test(WHAT) || q.test(PRICES) || q.test(CONTRABAND)) || q.test(OTHER)) return null;
    const now = q.of('place');
    const others = q.entities.filter((entity) => !entity.hint && entity.kind !== 'place' && entity.kind !== 'system' && !now.some((place) => sameSpan(place, entity)));
    if (others.length || now.length > 1) return null;
    const side = /팔\s*수|what can i sell|buys/i.test(q.text) && !/살\s*수/.test(q.text) ? 'sell' : /살\s*수|what can i buy/i.test(q.text) ? 'buy' : 'both';
    if (now.length === 1) return { args: { place: now[0].id, side, ...(q.test(CONTRABAND) ? { restrictedOnly: true } : {}) }, score: 0.88 };
    const before = (q.prev?.entities || []).filter((entity) => entity.kind === 'place');
    if (before.length && !q.entities.some((entity) => !entity.hint) && leansOnPrevious(q, WHAT) && q.text.length <= 40) return { args: { place: before[0].id, side }, score: 0.8 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const entity = getEntity(ctx.index, 'place', args.place);
    const name = entity ? entityName(entity, lang) : args.place;
    const mapLink = { label: tr('지도에서 보기', 'Show on the map'), hash: buildHash('starmap', { focus: args.place }) };
    const trade = await loadTrade(env, ctx);
    if (!trade.ok) {
      return { status: 'unavailable', blocks: [note('warning', unavailableText(lang))], facts: {}, sources: [], freshness: { label: tr('UEX 가격', 'UEX prices'), at: null, status: 'unavailable' }, links: [mapLink], entities: [{ kind: 'place', id: args.place }] };
    }
    const ids = trade.byLocation.get(args.place) || [];
    if (!ids.length) {
      return {
        status: 'empty', facts: { name }, ...uexSources(trade, ctx),
        blocks: [note('info', tr(`${name}: UEX에 등록된 상품 거래 터미널이 없습니다. 행성이나 위성 이름이라면 그 안의 도시·정거장 이름으로 물어봐 주세요.`, `${name}: UEX lists no commodity terminal here. If this is a planet or a moon, ask about a city or station on it.`))],
        links: [mapLink, { label: tr('거래소 목록 열기', 'Open the list of trading posts'), hash: buildHash('market', { tab: 'stations' }) }],
        suggestions: [tr(`${name} 어디 있어?`, `Where is ${name}?`)], entities: [{ kind: 'place', id: args.place }]
      };
    }
    const settings = { now: ctx.now, maxAgeDays: MAX_AGE_DAYS };
    const buys = []; const sells = []; const historical = []; let newest = 0;
    const side = args.side || 'both';
    const flags = new Set(); let maxBox = null;
    for (const id of ids) {
      const sheet = engine.terminalSheet(trade.model, settings, id);
      if (!sheet.ok) continue;
      for (const flag of Object.keys(sheet.terminal.flags || {})) flags.add(flag);
      if (sheet.terminal.maxBox && (!maxBox || sheet.terminal.maxBox > maxBox)) maxBox = sheet.terminal.maxBox;
      const read = (item, side) => {
        if (args.restrictedOnly && !item.illegal) return null;
        if (item.ageLevel !== 'ok') {
          if (item.ageLevel === 'old' && !item.soldOut && (!args.side || args.side === 'both' || args.side === side)) {
            historical.push({ at: item.at, price: item.price, side, name: commodityLabel(ctx, trade.model.commodities.get(item.c)) });
          }
          return null;
        }
        if (side === 'buy' && item.soldOut) return null;
        newest = Math.max(newest, item.at || 0);
        const commodity = trade.model.commodities.get(item.c);
        const label = commodityLabel(ctx, commodity);
        return { commodity: item.illegal ? `${label} ${tr('(여기서 불법·통제)', '(illegal or controlled here)')}` : label, price: item.price, stock: item.stock ?? null, reported: ageText(item.at, ctx.now, lang), c: item.c, gameId: commodity?.gameId || null };
      };
      for (const item of sheet.buys) { const row = read(item, 'buy'); if (row) buys.push(row); }
      for (const item of sheet.sells) { const row = read(item, 'sell'); if (row) sells.push(row); }
    }
    // A place with several terminals can list one good more than once: keep the best offer of each.
    const bestOf = (rows, better) => { const best = new Map(); for (const item of rows) if (!best.has(item.c) || better(item, best.get(item.c))) best.set(item.c, item); return [...best.values()]; };
    buys.splice(0, buys.length, ...bestOf(buys, (item, known) => item.price < known.price).sort((left, right) => left.price - right.price));
    sells.splice(0, sells.length, ...bestOf(sells, (item, known) => item.price > known.price).sort((left, right) => right.price - left.price));
    const old = historical.length;
    const blocks = [];
    const facilityNames = { autoLoad: tr('자동 적재', 'auto loading'), freightElevator: tr('화물 엘리베이터', 'freight elevator'), loadingDock: tr('선적 도크', 'loading dock'), dockingPort: tr('도킹 포트', 'docking port'), cargoCenter: tr('화물 센터', 'cargo center'), refinery: tr('정제소', 'refinery'), refuel: tr('연료 보급', 'refuel'), repair: tr('수리', 'repair') };
    const facilities = [...flags].map((flag) => facilityNames[flag]).filter(Boolean);
    blocks.push(facts(name, [
      { label: tr('상품 거래 터미널', 'Commodity terminals'), value: ids.length, unit: tr('곳', '') },
      { label: tr('받는 가장 큰 상자 (UEX 보고)', 'Largest box accepted (UEX report)'), value: maxBox, unit: 'SCU', note: maxBox ? '' : tr('보고 없음', 'not reported') },
      ...(facilities.length ? [{ label: tr('UEX에 보고된 시설', 'Facilities reported to UEX'), value: facilities.join(' · ') }] : [])
    ], lang));
    if (side !== 'sell') {
      if (buys.length) {
        blocks.push(table(tr(`${name}에서 살 수 있는 상품 (싼 순)`, `Goods you can buy at ${name} (cheapest first)`), [
          { key: 'commodity', label: tr('상품', 'Commodity') }, { key: 'price', label: tr('사는 값', 'Buy price'), unit: 'aUEC/SCU', align: 'right' },
          { key: 'stock', label: tr('보고된 재고', 'Reported stock'), unit: 'SCU', align: 'right' }, { key: 'reported', label: tr('보고', 'Reported') }
        ], buys.slice(0, ROWS), { lang, total: buys.length }));
      } else blocks.push(note('info', tr(`${name}: ${MAX_AGE_DAYS}일 안에 보고된, 살 수 있는 상품이 없습니다.`, `${name}: no goods to buy were reported in the last ${MAX_AGE_DAYS} days.`)));
    }
    if (side !== 'buy') {
      if (sells.length) {
        blocks.push(table(tr(`${name}에 팔 수 있는 상품 (비싼 순)`, `Goods you can sell at ${name} (best price first)`), [
          { key: 'commodity', label: tr('상품', 'Commodity') }, { key: 'price', label: tr('파는 값', 'Sell price'), unit: 'aUEC/SCU', align: 'right' }, { key: 'reported', label: tr('보고', 'Reported') }
        ], sells.slice(0, ROWS), { lang, total: sells.length }));
      } else blocks.push(note('info', tr(`${name}: ${MAX_AGE_DAYS}일 안에 보고된, 팔 수 있는 상품이 없습니다.`, `${name}: no goods to sell were reported in the last ${MAX_AGE_DAYS} days.`)));
    }
    if (args.restrictedOnly) blocks.unshift(note('info', tr('이 장소의 관할에서 불법이거나 통제되는 상품만 표시합니다.', 'Showing only goods prohibited or controlled in this location’s jurisdiction.')));
    const history = historicalPrices(historical, lang);
    if (history) blocks.push(history);
    blocks.push(note('limit', tr(
      `UEX에 올라온 지 ${MAX_AGE_DAYS}일이 넘은 보고${old ? `(${old}건)` : ''}와 품절 보고는 현재 가격 비교에서 뺐습니다. 게임 안 가격과 재고는 달라졌을 수 있습니다.`,
      `Reports older than ${MAX_AGE_DAYS} days${old ? ` (${old})` : ''} and sold-out reports are excluded from current prices. In-game prices and stock may differ.`)));
    const shownBuys = side !== 'sell' ? buys.slice(0, ROWS) : [];
    const shownSells = side !== 'buy' ? sells.slice(0, ROWS) : [];
    const firstGood = (shownBuys[0] || shownSells[0]);
    const firstName = firstGood ? firstGood.commodity.replace(/\s*\(.*\)$/, '') : '';
    const strip = (rows, keys) => rows.map((item) => Object.fromEntries(keys.map((key) => [key, item[key]])));
    return {
      status: shownBuys.length || shownSells.length ? 'ok' : (old ? 'stale' : 'empty'), blocks,
      facts: { name, terminals: ids.length, maxBox, buys: strip(shownBuys, ['commodity', 'price', 'stock', 'reported']), sells: strip(shownSells, ['commodity', 'price', 'reported']), buyCount: buys.length, sellCount: sells.length },
      ...uexSources(trade, ctx, { hash: buildHash('market', { t: ids[0] }), reports: shownBuys.length + shownSells.length, newestAt: newest || null }),
      links: [
        { label: tr('시세 화면에서 이 거래소 열기', 'Open this trading post on Prices'), hash: buildHash('market', { t: ids[0] }) },
        { label: tr('여기서 출발하는 무역 경로', 'Trade routes from here'), hash: buildHash('routes', { from: ids[0] }) },
        mapLink
      ],
      suggestions: [
        ...(firstName ? [tr(`${firstName} 시세`, `${firstName} prices`)] : []),
        tr(`${name} 어디 있어?`, `Where is ${name}?`)
      ],
      entities: [{ kind: 'place', id: args.place }, ...(firstGood?.gameId ? [{ kind: 'commodity', id: firstGood.gameId }] : [])]
    };
  }
});
