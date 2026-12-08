// VOLT AI tool — one trade commodity: where it is cheapest to buy, where it sells best, and where
// carrying it is against the law.
//
// Data
//   /data/ai/commodities.json  game files: names, box sizes, legal status per jurisdiction
//   UEX (in-process, see trade-data.js): prices, stock, shops, each with its report time.
//   Reports older than 3 days, reports with no time, sold-out reports and terminals UEX marks as
//   not on the live servers are left out, exactly as the Prices screen does (js/trade-engine.js).
// A commodity that is in the game files but has no UEX report is answered with "no UEX record",
// never with a price of 0. Replaces the old market_info tool (same intent label: market).

import { defineTool } from './registry.js';
import { table, facts, note, buildHash } from '../blocks.js';
import { loadJsonAsset } from '../assets.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTrade, engine, MAX_AGE_DAYS, ageText, historicalPrices, terminalLabel, systemLabel, uexSources, unavailableText, leansOnPrevious } from './trade-data.js';

const FILE = '/data/ai/commodities.json';
const views = new WeakMap();
const SYSTEM_NAME = { stanton: 'Stanton', pyro: 'Pyro', nyx: 'Nyx' };
const ROWS = 4;

const LEGAL = /불법|합법|걸리|걸려|걸림|통제|금지|밀수|단속|압수|illegal|legal|contraband|controlled|prohibited|smuggl|banned/i;
const SELL = /팔|파는|매도|판매|처분|사줌|사줘|사주|쳐줘|쳐주|쳐줌|비싸게|\bsell(s|ing)?\b|\bsold\b|pays? (the )?(most|best)/i;
const BUY = /어디서\s*(사|삼|살|구매|구입)|사는\s*(곳|데)|살\s*수|사려|매수|구매|구입|\b(buy|buying|purchase)\b/i;
const PRICE = /시세|가격|얼마|값|price|prices|cost|worth|how much/i;
const KEYWORD = /^(불법|합법|걸리|통제|금지|팔|파는|매도|판매|사|살|매수|구매|시세|가격|값|illegal|legal|controlled|sell|buy|price|prices|cost|worth)/i;
const NOT_MINE = /캐|채광|채굴|\bmin(e|ing)\b|재료|만들|제작|craft|recipe|설계도|청사진|blueprint|루트|경로|route/i;

function view(file) {
  if (!views.has(file)) {
    const col = Object.fromEntries(file.cols.map((name, position) => [name, position]));
    views.set(file, { col, byId: new Map(file.rows.map((row) => [row[col.id], row])) });
  }
  return views.get(file);
}

function focusOf(q) {
  if (q.test(LEGAL)) return 'legal';
  const sell = q.test(SELL); const buy = q.test(BUY);
  if (sell && !buy) return 'sell';
  if (buy && !sell) return 'buy';
  return sell || buy || q.test(PRICE) ? 'price' : null;
}

// Rows of the legal table: one per jurisdiction that lists the commodity.
function legalRows(file, row, col, lang) {
  const listed = row[col.illegal];
  if (!listed) return [];
  return Object.entries(listed).map(([jurisdiction, code]) => {
    const names = file.jurisdictions?.[jurisdiction] || ['', jurisdiction];
    const klass = /^c(\d+)$/.exec(code);
    // A jurisdiction without limits of its own uses its parent's (jurisdictions[id][2]).
    const limits = file.controlledMaxScu?.[jurisdiction] || file.controlledMaxScu?.[names[2]];
    const limit = klass ? limits?.[Number(klass[1])] : undefined;
    return {
      jurisdiction: (lang === 'en' ? names[1] : names[0] || names[1]) || jurisdiction,
      status: code === 'p' ? (lang === 'en' ? 'Prohibited' : '금지 품목') : (lang === 'en' ? 'Controlled substance' : '통제 물질'),
      limit: klass ? (limit ?? null) : (lang === 'en' ? 'none allowed' : '허용량 없음')
    };
  });
}

export const commodityPrice = defineTool({
  name: 'commodity_price',
  intent: 'market',
  description: {
    ko: '무역 상품 하나의 시세: 가장 싸게 사는 곳과 가장 비싸게 파는 곳(UEX 보고 시각 포함), 그리고 어느 관할에서 불법·통제 품목인지.',
    en: 'One trade commodity: cheapest places to buy and best places to sell (UEX reports with their age), and in which jurisdictions it is illegal or controlled. focus=legal answers only the legality question.'
  },
  kinds: ['commodity'],
  keywords: [PRICE, SELL, LEGAL],
  examples: { ko: ['금 시세 알려줘', '위도우 불법이야?'], en: ['Where does Laranite sell best?'] },
  gate: 'fleet',
  args: {
    commodity: { type: 'id', kind: 'commodity', required: true },
    focus: { type: 'enum', values: ['price', 'buy', 'sell', 'legal'], default: 'price', description: 'price = both sides' },
    system: { type: 'enum', values: ['stanton', 'pyro', 'nyx'], description: 'only terminals in this system' }
  },
  fast(q) {
    if (q.of('ship').length || q.of('place').length >= 2 || q.test(NOT_MINE)) return null;
    const system = q.of('system')[0]?.id;
    const extra = system ? { system } : {};
    const now = q.of('commodity');
    const focus = focusOf(q);
    if (now.length) {
      const args = { commodity: now[0].id, focus: focus || 'price', ...extra };
      if (focus) return { args, score: 0.9 };
      const before = q.prevCall('commodity_price');
      if (before && (q.followUp || q.rest.length <= 1)) return { args: { ...args, focus: before.focus || 'price' }, score: 0.86 };
      return q.rest.length === 0 ? { args, score: 0.6 } : { args, score: 0.3 };
    }
    // "What about in Pyro?" / "그럼 파이로에서는?" right after a price answer: the same commodity in that system.
    const last = q.prevCall('commodity_price');
    if (last && system && !q.entities.some((entity) => !entity.hint && entity.kind !== 'system' && entity.kind !== 'place') && (q.followUp || q.text.length <= 30)) {
      return { args: { ...last, system }, score: 0.91 };
    }
    // "그럼 어디다 팔아?" / "Where can I sell it then?" right after an answer about a commodity.
    const before = (q.prev?.entities || []).filter((entity) => entity.kind === 'commodity');
    if (before.length && focus && !q.entities.some((entity) => !entity.hint && entity.kind !== 'system') && leansOnPrevious(q, KEYWORD)) {
      return { args: { commodity: before[0].id, focus, ...extra }, score: 0.86 };
    }
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadJsonAsset(env, FILE, { meter: ctx.meter });
    const { col, byId } = view(file);
    const row = byId.get(args.commodity);
    const entity = getEntity(ctx.index, 'commodity', args.commodity);
    const name = entity ? entityName(entity, lang) : (row ? (lang === 'en' ? row[col.en] : row[col.ko] || row[col.en]) : args.commodity);
    const focus = args.focus || 'price';
    const gameSource = {
      label: tr('상품·관할 자료 · 게임 파일', 'Commodity and jurisdiction data · game files'),
      detail: file.gameVersion ? tr(`게임 버전 ${file.gameVersion}`, `Game version ${file.gameVersion}`) : '', url: buildHash('market'), at: file.builtAt
    };
    const gameFreshness = { label: tr('게임 자료 기준', 'Game data as of'), at: file.builtAt };
    if (!row) {
      return { status: 'not-found', blocks: [note('missing', tr(`${name}: 무역 상품 자료에서 찾지 못했습니다.`, `${name}: not found in the trade commodity data.`))], facts: {}, sources: [gameSource], freshness: gameFreshness, links: [{ label: tr('시세 화면 열기', 'Open Prices'), hash: buildHash('market') }] };
    }

    // ---- legality (game files) ----
    const legal = legalRows(file, row, col, lang);
    const legalBlocks = [];
    if (legal.length) {
      legalBlocks.push(table(tr(`${name} · 불법·통제 품목으로 올라 있는 관할`, `${name} · jurisdictions that list it as illegal or controlled`), [
        { key: 'jurisdiction', label: tr('관할', 'Jurisdiction') }, { key: 'status', label: tr('구분', 'Status') },
        { key: 'limit', label: tr('들고 다녀도 되는 양', 'Amount allowed'), unit: 'SCU', digits: 3, align: 'right' }
      ], legal, { lang }));
      legalBlocks.push(note('warning', tr(
        `${name}: 위 관할에서는 걸리면 단속 대상입니다. 목록에 없는 관할에서는 불법 품목으로 올라 있지 않습니다. 등급에 따라 처벌이 얼마나 다른지는 게임 자료에 없음.`,
        `${name}: in the jurisdictions above you can be fined or arrested for carrying it. Jurisdictions not listed do not list it as illegal. How the classes differ in punishment is not in the game data.`)));
    } else if (focus === 'legal') {
      legalBlocks.push(note('info', tr(`${name}: 게임 자료에서 어느 관할에도 불법·통제 품목으로 올라 있지 않습니다.`, `${name}: no jurisdiction lists it as illegal or controlled in the game data.`)));
    }
    const base = { name, id: args.commodity, legal };
    const priceQuestion = tr(`${name} 시세 알려줘`, `${name} prices`);
    if (focus === 'legal') {
      return {
        status: 'ok', blocks: legalBlocks, facts: base, sources: [gameSource], freshness: gameFreshness,
        links: [{ label: tr('시세 화면 열기', 'Open Prices'), hash: buildHash('market') }],
        suggestions: [priceQuestion, tr(`${name} 어디다 팔아?`, `Where can I sell ${name}?`)],
        entities: [{ kind: 'commodity', id: args.commodity }]
      };
    }

    // ---- prices (UEX) ----
    const trade = await loadTrade(env, ctx);
    if (!trade.ok) {
      return {
        status: 'unavailable', blocks: [note('warning', unavailableText(lang)), ...legalBlocks], facts: base, sources: [gameSource],
        freshness: { label: tr('UEX 가격', 'UEX prices'), at: null, status: 'unavailable' },
        links: [{ label: tr('시세 화면 열기', 'Open Prices'), hash: buildHash('market') }], entities: [{ kind: 'commodity', id: args.commodity }]
      };
    }
    const uex = trade.byGame.get(args.commodity);
    const marketHash = buildHash('market', uex ? { c: uex } : null);
    const stamp = uexSources(trade, ctx, { hash: marketHash });
    if (!uex) {
      return {
        status: 'empty', facts: base, ...stamp,
        blocks: [note('missing', tr(`${name}: UEX에 거래 기록이 없습니다. 상점에서 사고파는 상품이 아니거나, 아직 아무도 가격을 보고하지 않았습니다.`, `${name}: UEX has no trade record. It is either not sold at commodity terminals or nobody has reported a price yet.`)), ...legalBlocks],
        links: [{ label: tr('시세 화면 열기', 'Open Prices'), hash: buildHash('market') }], entities: [{ kind: 'commodity', id: args.commodity }]
      };
    }
    const settings = { now: ctx.now, maxAgeDays: MAX_AGE_DAYS };
    const detail = engine.commodityDetail(trade.model, settings, uex, args.system ? { system: SYSTEM_NAME[args.system] } : null);
    const fresh = (rows) => rows.filter((item) => item.ageLevel === 'ok');
    const buys = fresh(detail.buys).filter((item) => !item.soldOut);
    const sells = fresh(detail.sells);
    const historical = [];
    for (const [side, items] of [['buy', detail.buys], ['sell', detail.sells]]) {
      if (focus !== 'price' && focus !== side) continue;
      for (const item of items) {
        if (item.ageLevel !== 'old' || item.soldOut) continue;
        historical.push({ at: item.at, price: item.price, side, name: terminalLabel(trade, ctx, trade.model.terminals.get(item.t)) });
      }
    }
    const old = historical.length;
    const describe = (item) => {
      const terminal = trade.model.terminals.get(item.t);
      return { terminal: terminalLabel(trade, ctx, terminal), system: systemLabel(ctx, terminal?.system), price: item.price, stock: item.stock ?? null, reported: ageText(item.at, ctx.now, lang), t: item.t, place: terminal?.locationId || null, at: item.at };
    };
    const buyRows = buys.slice(0, ROWS).map(describe);
    const sellRows = sells.slice(0, ROWS).map(describe);
    const blocks = [];
    const nothingFresh = !(focus !== 'sell' && buys.length) && !(focus !== 'buy' && sells.length);
    const where = args.system ? tr(` (${systemLabel(ctx, SYSTEM_NAME[args.system])}만)`, ` (${SYSTEM_NAME[args.system]} only)`) : '';
    if (nothingFresh) {
      blocks.push(note(old ? 'warning' : 'info', old
        ? tr(`${name}: ${MAX_AGE_DAYS}일 안에 보고된 가격이 없습니다${where}. 이전 가격은 참고용입니다.`, `${name}: no price was reported in the last ${MAX_AGE_DAYS} days${where}. Older prices are shown for reference only.`)
        : tr(`${name}: UEX에 쓸 수 있는 가격 보고가 없습니다${where}.`, `${name}: UEX has no usable price report${where}.`)));
    } else if (focus !== 'sell') {
      if (buyRows.length) {
        blocks.push(table(tr(`${name} · 싸게 사는 곳 (매수)${where}`, `${name} · cheapest to buy${where}`), [
          { key: 'terminal', label: tr('거래소', 'Terminal') }, { key: 'system', label: tr('항성계', 'System') },
          { key: 'price', label: tr('사는 값', 'Buy price'), unit: 'aUEC/SCU', align: 'right' },
          { key: 'stock', label: tr('보고된 재고', 'Reported stock'), unit: 'SCU', align: 'right' }, { key: 'reported', label: tr('보고', 'Reported') }
        ], buyRows, { lang, total: buys.length }));
      } else blocks.push(note('info', tr(`${name}: ${MAX_AGE_DAYS}일 안에 보고된 매수처(사는 곳)가 없습니다${where}.`, `${name}: no place to buy it was reported in the last ${MAX_AGE_DAYS} days${where}.`)));
    }
    if (!nothingFresh && focus !== 'buy') {
      if (sellRows.length) {
        blocks.push(table(tr(`${name} · 비싸게 파는 곳 (매도)${where}`, `${name} · best places to sell${where}`), [
          { key: 'terminal', label: tr('거래소', 'Terminal') }, { key: 'system', label: tr('항성계', 'System') },
          { key: 'price', label: tr('파는 값', 'Sell price'), unit: 'aUEC/SCU', align: 'right' }, { key: 'reported', label: tr('보고', 'Reported') }
        ], sellRows, { lang, total: sells.length }));
      } else blocks.push(note('info', tr(`${name}: ${MAX_AGE_DAYS}일 안에 보고된 매도처(파는 곳)가 없습니다${where}.`, `${name}: no place to sell it was reported in the last ${MAX_AGE_DAYS} days${where}.`)));
    }
    const shown = [...(focus !== 'sell' ? buyRows : []), ...(focus !== 'buy' ? sellRows : [])];
    const boxes = row[col.boxes];
    if (shown.length && Array.isArray(boxes) && boxes.length) {
      blocks.push(facts('', [{ label: tr('상자 크기 (게임 파일)', 'Box sizes (game files)'), value: boxes.join(' · '), unit: 'SCU' }], lang));
    }
    if (!nothingFresh) blocks.push(note('limit', tr(
      `UEX에 올라온 지 ${MAX_AGE_DAYS}일이 넘은 보고${old ? `(${old}건)` : ''}와 품절 보고는 현재 가격 비교에서 뺐습니다. 게임 안 가격과 재고는 그 사이 달라졌을 수 있고, 파는 곳이 얼마나 받아 주는지는 자료에 없습니다.`,
      `Reports older than ${MAX_AGE_DAYS} days${old ? ` (${old})` : ''} and sold-out reports are excluded from current prices. In-game prices and stock may have changed since, and how much a shop will take is not in the data.`)));
    const history = historicalPrices(historical, lang);
    if (history) blocks.push(history);
    blocks.push(...legalBlocks);

    const newest = shown.reduce((latest, item) => Math.max(latest, item.at || 0), 0);
    const marks = [...new Set(shown.map((item) => item.t))].slice(0, 6);
    const other = (ctx.alternatives?.commodity || []).find((item) => item.id !== args.commodity);
    const empty = !shown.length;
    return {
      status: empty ? (old ? 'stale' : 'empty') : 'ok', blocks,
      facts: { ...base, buys: focus !== 'sell' ? buyRows.map(({ terminal, system, price, stock, reported }) => ({ terminal, system, price, stock, reported })) : [],
        sells: focus !== 'buy' ? sellRows.map(({ terminal, system, price, reported }) => ({ terminal, system, price, reported })) : [],
        buyPlaces: buys.length, sellPlaces: sells.length, boxes },
      ...uexSources(trade, ctx, { hash: marketHash, reports: shown.length, newestAt: newest || null }),
      links: [
        { label: tr('시세 화면에서 열기', 'Open on the Prices screen'), hash: marketHash },
        { label: tr('이 상품으로 무역 경로 찾기', 'Trade routes for this commodity'), hash: buildHash('routes', { c: uex }) },
        ...(marks.length ? [{ label: tr('지도에서 보기', 'Show on the map'), hash: buildHash('starmap', { mark: marks }) }] : [])
      ],
      suggestions: [
        legal.length ? tr(`${name} 불법이야?`, `Is ${name} illegal?`) : focus === 'sell' ? tr(`${name} 어디서 사?`, `Where can I buy ${name}?`) : tr(`${name} 어디다 팔아?`, `Where can I sell ${name}?`),
        ...(other ? [tr(`${other.name} 시세`, `${other.name} prices`)] : []),
        tr(`${name} 무역 경로 추천`, `Trade routes for ${name}`)
      ].slice(0, 3),
      entities: [{ kind: 'commodity', id: args.commodity }]
    };
  }
});
