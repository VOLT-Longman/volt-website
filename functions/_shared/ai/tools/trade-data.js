// VOLT AI — shared data loading for the trade tools (commodity_price, trade_place, trade_routes).
// Not a tool itself.
//
// Prices, stock and shops come from UEX only, read in-process with loadUexDerived (the same Cache API
// copies the site's own /api/uex/market and /api/uex/terminals endpoints fill; no request to the
// site's own API). The AI commodity index bundles the game-file world and cargo tables for one read.
// js/trade-engine.js supplies the calculations shared by the trade screens.
// An isolate reuses the engine model between refreshes. Route searches are narrowed before ranking.

import engine from '../../../../js/trade-engine.js';
import { loadUexDerived, uexId, uexIsOne } from '../../uex-proxy.js';
import { MARKET_SOURCE } from '../../../api/uex/market.js';
import { buildTerminals } from '../../../api/uex/terminals.js';
import { loadJsonAsset } from '../assets.js';
import { getEntity, entityName } from '../resolver.js';
import { buildHash, table } from '../blocks.js';

export { engine };
export const MAX_AGE_DAYS = 3; // owner rule: reports older than this are left out by default
const HALF_DAY = 12 * 60 * 60;

// Same cache name as functions/api/uex/terminals.js, so the copy is shared.
const TERMINALS_SOURCE = { cacheName: 'terminals/v1', upstreamPaths: ['terminals'], ttlSeconds: HALF_DAY, build: buildTerminals, isUsable: (data) => data.length > 0 };
// UEX commodity id -> name. The market rows carry only the id; the engine joins the name to the
// game-file commodity. Only the four fields the engine reads are kept (the raw list is about 140 KB).
const COMMODITY_NAMES_SOURCE = {
  cacheName: 'ai-commodity-names/v1', upstreamPaths: ['commodities'], ttlSeconds: HALF_DAY,
  build: (rows) => rows.filter((row) => row && uexId(row.id) && typeof row.name === 'string' && row.name)
    .map((row) => ({ id: uexId(row.id), name: row.name.trim(), ...(typeof row.code === 'string' && row.code ? { code: row.code } : {}), is_illegal: uexIsOne(row.is_illegal) ? 1 : 0 })),
  isUsable: (data) => data.length > 0
};

let kept = null; // { key, value, at, meta } — one model per isolate
// For this long a warm isolate answers from the model it already has, without reading the Cache API
// copies again (three JSON parses, about 1 ms). UEX data itself is cached for 30 minutes.
const MEMO_MS = 60 * 1000;

// Returns { ok: true, model, byGame, byLocation, fetchedAt, stale, ttlSeconds, header } or { ok: false, reason }.
export async function loadTrade(env, ctx) {
  const context = ctx?.context;
  if (!context?.request) return { ok: false, reason: 'no-context' };
  if (kept && Date.now() - kept.at < MEMO_MS) return { ok: true, ...kept.value, ...kept.meta };
  let market; let terminals; let names;
  try {
    [market, terminals, names] = await Promise.all([
      loadUexDerived(context, MARKET_SOURCE), loadUexDerived(context, TERMINALS_SOURCE), loadUexDerived(context, COMMODITY_NAMES_SOURCE)
    ]);
  } catch (_error) {
    return { ok: false, reason: 'uex-unavailable' };
  }
  if (!market || market.error || !terminals || terminals.error) return { ok: false, reason: 'uex-unavailable' };
  const namesData = names && !names.error ? names.payload.data : null;
  let world; let cargo;
  try {
    ({ world, cargo } = await loadJsonAsset(env, '/data/ai/commodities.json', { meter: ctx.meter }));
    if (!world || !cargo) return { ok: false, reason: 'game-data-unavailable' };
  } catch (_error) {
    return { ok: false, reason: 'game-data-unavailable' };
  }
  const key = [market.payload.meta?.fetchedAt, terminals.payload.meta?.fetchedAt, names?.payload?.meta?.fetchedAt || '-', world.builtAt, cargo.builtAt].join('|');
  if (!kept || kept.key !== key) {
    const model = engine.buildModel({ market: market.payload.data, terminals: terminals.payload.data, commodities: namesData || undefined, cargo, world });
    const byGame = new Map(); // game commodity id -> UEX commodity id
    for (const commodity of model.commodities.values()) if (commodity.gameId && !byGame.has(commodity.gameId)) byGame.set(commodity.gameId, commodity.id);
    const byLocation = new Map(); // game place id -> live UEX terminal ids
    for (const terminal of model.terminals.values()) {
      if (!terminal.locationId || !terminal.live) continue;
      if (!byLocation.has(terminal.locationId)) byLocation.set(terminal.locationId, []);
      byLocation.get(terminal.locationId).push(terminal.id);
    }
    kept = { key, value: { model, byGame, byLocation, header: { gameVersion: world.gameVersion || null, builtAt: world.builtAt || null } } };
  }
  kept.at = Date.now();
  kept.meta = { hasNames: Boolean(namesData), fetchedAt: market.payload.meta?.fetchedAt || null, stale: Boolean(market.stale), ttlSeconds: MARKET_SOURCE.ttlSeconds };
  return { ok: true, ...kept.value, ...kept.meta };
}

export function resetTradeForTests() { kept = null; }

// ---- display helpers ---------------------------------------------------------------------------

// "3시간 전" / "3 h ago" for a UEX report time (unix seconds). null when the time is unknown.
export function ageText(at, now, lang = 'ko') {
  if (!(at > 0)) return null;
  const seconds = Math.max(0, Math.floor(now / 1000) - at);
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return lang === 'en' ? `${Math.max(1, minutes)} min ago` : `${Math.max(1, minutes)}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return lang === 'en' ? `${hours} h ago` : `${hours}시간 전`;
  return lang === 'en' ? `${Math.floor(hours / 24)} d ago` : `${Math.floor(hours / 24)}일 전`;
}

export const isoOf = (at) => (at > 0 ? new Date(at * 1000).toISOString() : null);

// Only explicitly dated historical reports enter this display-only table.
export function historicalPrices(rows, lang) {
  if (!rows.length) return null;
  const en = lang === 'en';
  const sorted = rows.sort((a, b) => b.at - a.at);
  const shown = sorted.slice(0, 4).map(row => ({
    name: row.name, side: row.side === 'buy' ? (en ? 'Buy' : '매수') : (en ? 'Sell' : '매도'),
    price: row.price, date: isoOf(row.at).slice(0, 16).replace('T', ' ') + ' UTC'
  }));
  return { referenceOnly: true, ...table(en ? 'Older UEX reports · reference only' : '이전 UEX 가격 · 참고용', [
    { key: 'name', label: en ? 'Market' : '거래 정보' }, { key: 'side', label: en ? 'Trade' : '거래' },
    { key: 'price', label: en ? 'Last price' : '당시 가격', unit: 'aUEC/SCU', align: 'right' },
    { key: 'date', label: en ? 'Reported' : '보고 시각' }
  ], shown, { lang, total: rows.length }) };
}

// Name of a trading terminal: the Korean-patch (or English) name of the game place it sits at;
// the UEX terminal name is added when one place has several terminals, or when the place is unknown.
export function terminalLabel(trade, ctx, terminal) {
  if (!terminal) return '';
  const entity = terminal.locationId ? getEntity(ctx.index, 'place', terminal.locationId) : null;
  const place = entity ? entityName(entity, ctx.lang) : (ctx.lang === 'en' ? terminal.name?.en : String(terminal.name?.ko || terminal.name?.en || '').replace(/\s*\[[^\]]*\]\s*$/, '')) || terminal.uexName || '';
  const shared = terminal.locationId ? (trade.byLocation.get(terminal.locationId) || []).length > 1 : false;
  const plain = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
  const differs = terminal.uexName && plain(terminal.uexName) !== plain(place) && plain(terminal.uexName) !== plain(entity?.en);
  return shared && differs ? `${place} (${terminal.uexName})` : place || terminal.uexName;
}

export function systemLabel(ctx, name) {
  if (!name) return null;
  const entity = getEntity(ctx.index, 'system', String(name).toLowerCase());
  return entity ? entityName(entity, ctx.lang) : name;
}

export function commodityLabel(ctx, commodity) {
  const entity = commodity?.gameId ? getEntity(ctx.index, 'commodity', commodity.gameId) : null;
  if (entity) return entityName(entity, ctx.lang);
  const name = commodity?.name;
  return (ctx.lang === 'en' ? name?.en : name?.ko || name?.en) || (ctx.lang === 'en' ? 'Unknown commodity' : '이름을 알 수 없는 상품');
}

export function uexSources(trade, ctx, { hash, reports = null, newestAt = null } = {}) {
  const tr = (ko, en) => (ctx.lang === 'en' ? en : ko);
  return {
    sources: [
      {
        label: tr(`UEX 가격 기록 · ${MAX_AGE_DAYS}일 안에 보고된 것만`, `UEX price reports · only those from the last ${MAX_AGE_DAYS} days`),
        detail: reports !== null ? tr(`보고 ${reports}건 사용`, `${reports} reports used`) : '',
        url: hash || buildHash('market'), at: isoOf(newestAt) || trade.fetchedAt
      },
      {
        label: tr('장소·관할·상자 크기 · 게임 파일', 'Places, jurisdictions, box sizes · game files'),
        detail: trade.header.gameVersion ? tr(`게임 버전 ${trade.header.gameVersion}`, `Game version ${trade.header.gameVersion}`) : '',
        url: buildHash('starmap'), at: trade.header.builtAt
      }
    ],
    freshness: {
      label: tr('UEX 가격을 받아 온 시각', 'UEX prices fetched at'), at: trade.fetchedAt,
      ttlSeconds: trade.ttlSeconds, ...(trade.stale ? { status: 'stale' } : {})
    }
  };
}

export function unavailableText(lang) {
  return lang === 'en' ? 'UEX prices cannot be loaded right now. Please try again in a minute.'
    : '지금은 UEX 가격 기록을 불러올 수 없습니다. 1분쯤 뒤에 다시 물어봐 주세요.';
}

// ---- reading an amount of money from a question ----------------------------------------------------

// "500만", "1억 2천만", "3천만", "2.5m", "500k", "2,000,000 aUEC", "2000000". Returns aUEC or null.
// A bare number counts only when it is at least 100,000 or carries a currency word, so "100scu",
// "2인" and "3군데" are never read as money.
export function parseMoney(text) {
  const source = String(text ?? '').normalize('NFKC').toLowerCase().replace(/(\d),(?=\d{3})/g, '$1');
  let total = 0;
  let found = false;
  const korean = /(\d+(?:\.\d+)?)\s*(억|천만|백만|십만|만)(?!\s*(?:scu|명|인|개|곳|군데|km))/g;
  const unit = { 억: 1e8, 천만: 1e7, 백만: 1e6, 십만: 1e5, 만: 1e4 };
  for (const match of source.matchAll(korean)) { total += Number(match[1]) * unit[match[2]]; found = true; }
  if (found) {
    const tail = /(?:억|만)\s*(\d)\s*천(?!만)/.exec(source); // "1억 5천" = 1억 5천만
    if (tail && /억\s*\d\s*천(?!만)/.test(source)) total += Number(tail[1]) * 1e7;
    return Number.isFinite(total) && total > 0 ? Math.round(total) : null;
  }
  const short = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)\s*(mil(?:lion)?|m|k|b(?:il(?:lion)?)?)(?![a-z])/.exec(source);
  if (short) {
    const scale = short[2].startsWith('k') ? 1e3 : short[2].startsWith('b') ? 1e9 : 1e6;
    const value = Number(short[1]) * scale;
    // "5 m" could be metres: require a clear amount.
    if (value >= 1e4) return Math.round(value);
  }
  const plain = /(?:^|[^a-z0-9.])(\d{4,13})\s*(auec|uec|크레딧|credits?)?(?![a-z0-9])/.exec(source);
  if (plain && (plain[2] || Number(plain[1]) >= 100000)) return Number(plain[1]);
  return null;
}

// ---- follow-up questions ------------------------------------------------------------------------------

const GENERIC = /^(그럼|그러면|그건|그거|그게|거기|거기서|거긴|여기|여기서|어디|어디서|어디다|어디에|어디야|어디임|얼마|얼마야|얼마임|뭐|뭘|뭐가|있어|있나|있음|있나요|있는|알려줘|알려|줘|좀|요|곳|곳은|데|다시|지금|제일|가장|싸게|비싸게|근처|근처에|the|a|an|it|its|is|are|there|where|what|which|how|much|many|can|i|do|does|then|and|at|in|to|for|from|have|has|any|me|tell|show|please|now|best|cheapest|nearest|near|far)$/i;

// True when a message with no name of its own may lean on the previous answer: it carries a
// follow-up word ("그럼", "거기", "it"), or every word in it is a filler or one of the tool's own
// keywords. "아레나스 시세" (an unknown name) is therefore never answered with the previous thing.
export function leansOnPrevious(q, keyword) {
  if (q.followUp) return true;
  return q.rest.length > 0 && q.rest.length <= 5 && q.rest.every((word) => GENERIC.test(word) || keyword.test(word));
}

// The place or system the previous answer was about. A system is also resolved as its star
// ("스탠턴" -> system stanton and place StantonStar): then the system is meant.
export function previousPlace(q) {
  const before = (q.prev?.entities || []).filter((entity) => entity.kind === 'place' || entity.kind === 'system');
  const system = before.find((entity) => entity.kind === 'system');
  const first = before.find((entity) => !(entity.kind === 'place' && system && /Star$/.test(entity.id)));
  return first ? { kind: first.kind, id: first.id } : null;
}

// Two entities read from the same words of the question ("Crusader": the planet, the company, the maker).
export const sameSpan = (left, right) => left && right && left.from === right.from && left.to === right.to;
