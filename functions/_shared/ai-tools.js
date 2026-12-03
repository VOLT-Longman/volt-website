import { isExcludedShip } from './ship-catalog-policy.js';
import { parseDataLayerJs } from './data-layer.js';
import { mapLocalization } from './cms-localization.js';
import { requireDb } from './http.js';
import { eventsHaveStartTime, koreanDate } from './cms.js';

// VOLT AI 도구 계층 (M1) — 모든 수치는 이 결정론적 함수들이 반환한다.
// 모델은 자연어 해석·문장화만 담당하며, 여기 결과 밖의 수치를 만들 수 없다.
// 각 도구는 { data, sources[], freshness } 형태로 근거·시각을 함께 돌려준다.

const SHIP_CACHE_TTL_MS = 10 * 60 * 1000;
let shipCache = null; // isolate 캐시 — ASSETS 재파싱 비용 절약

async function fetchAssetText(env, path) {
  const response = await env.ASSETS.fetch(`https://assets.local${path}`);
  if (!response.ok) throw new Error(`asset ${path} HTTP ${response.status}`);
  return response.text();
}

export async function loadShipLayers(env) {
  if (shipCache && Date.now() - shipCache.loadedAt < SHIP_CACHE_TTL_MS) return shipCache;
  // 2.7 canonical 이관(PM): 사실·시장은 canonical, syncedAt은 operational 레이어에서 읽는다.
  // canonical/operational은 live 레이어 파생(219=live 동일 집합·값) → AI 응답 불변.
  const [canonText, opsText, presentationText, localizationText] = await Promise.all([
    fetchAssetText(env, '/data/canonical/ships-canonical.json'),
    fetchAssetText(env, '/data/canonical/operational-ships.json'),
    fetchAssetText(env, '/data/canonical/presentation-ships.json'),
    fetchAssetText(env, '/data/volt-localization.js')
  ]);
  const canon = JSON.parse(canonText);
  const ops = JSON.parse(opsText);
  const opsById = new Map((ops.records || []).map((r) => [r.id, r]));
  const presentation = new Map((JSON.parse(presentationText).records || []).map((r) => [r.id, r]));
  const localized = parseDataLayerJs(localizationText, 'VOLT_LOCALIZATION').ships || {};
  const ships = {};
  const market = {};
  let syncedAt = null;
  for (const s of canon.ships || []) {
    if (isExcludedShip(s)) continue;
    const op = opsById.get(s.id) || {};
    ships[s.id] = {
      name: presentation.get(s.id)?.name || s.id, nameKo: s.nameKo,
      aliases: [s.nameKo, ...[].concat(localized[presentation.get(s.id)?.name] || [])].filter(Boolean),
      manufacturer: s.manufacturer, role: s.role, career: s.career, size: s.size,
      crewSize: s.crewSize, cargoScu: s.cargoScu, hp: s.hp,
      gameClass: op.gameClass || ''
    };
    market[s.id] = s.market || { purchase: [], rentals: [] };
    if (!syncedAt && op.syncedAt) syncedAt = op.syncedAt;
  }
  shipCache = { ships, market, syncedAt, loadedAt: Date.now() };
  return shipCache;
}

export function resetShipCacheForTests() { shipCache = null; localizationCache = null; }

function normalizeToken(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
}

// 사용자 텍스트에서 함선 id를 찾는다 — 모델 출력이 아니라 우리 색인과의 대조로만 확정한다(주입 방어).
export function matchShipIds(ships, text, max = 4) {
  const haystack = normalizeToken(text);
  const found = [];
  const candidates = Object.entries(ships).flatMap(([id, ship]) =>
    [id, ship.name, ...(Array.isArray(ship.aliases) ? ship.aliases : [ship.aliases]), ship.gameClass?.split('_').slice(1).join('')]
      .map((name) => ({ id, token: normalizeToken(name) })).filter((item) => item.token.length >= 3 || /^[가-힣]{2,}$/.test(item.token)))
    .sort((a, b) => b.token.length - a.token.length);
  const occupied = [];
  for (const candidate of candidates) {
    for (let offset = haystack.indexOf(candidate.token); offset !== -1; offset = haystack.indexOf(candidate.token, offset + 1)) {
      const end = offset + candidate.token.length;
      if (occupied.some(([left, right]) => offset < right && end > left)) continue;
      occupied.push([offset, end]);
      if (!found.includes(candidate.id) && found.length < max) found.push(candidate.id);
    }
  }
  return found;
}

// KO 의도어 → 게임 파일 role/career 필터 토큰
const ROLE_KEYWORDS = [
  { ko: ['화물', '수송', '운송', '무역'], en: ['transport', 'freight', 'hauling', 'cargo'] },
  { ko: ['전투', '파이터'], en: ['combat', 'fighter', 'interdiction'] },
  { ko: ['탐사', '탐험'], en: ['exploration', 'pathfinder', 'expedition'] },
  { ko: ['채굴'], en: ['mining'] },
  { ko: ['인양'], en: ['salvage'] },
  { ko: ['의료', '구조'], en: ['medical', 'rescue'] },
  { ko: ['입문', '스타터', '초보'], en: ['starter'] }
];

export function extractRecommendParams(text) {
  const params = {};
  for (const group of ROLE_KEYWORDS) {
    if ([...group.ko, ...group.en].some((word) => text.toLowerCase().includes(word))) { params.roleTokens = group.en; break; }
  }
  const cargoMatch = text.match(/(\d{1,4})\s*scu/i) || text.match(/화물\s*(\d{1,4})/);
  if (cargoMatch) params.minCargo = Number(cargoMatch[1]);
  const crewMatch = text.match(/(\d{1,2})\s*인/) || text.match(/인원\s*(\d{1,2})/) || text.match(/(\d{1,2})\s*(?:crew|people|person)/i) || text.match(/crew\s*(?:of\s*)?(\d{1,2})/i);
  if (crewMatch) params.maxCrew = Number(crewMatch[1]);
  return params;
}

function cheapestPurchase(marketEntry) {
  const rows = Array.isArray(marketEntry?.purchase) ? marketEntry.purchase : [];
  let best = null;
  for (const row of rows) {
    if (typeof row.price !== 'number' || row.price <= 0) continue;
    if (!best || row.price < best.price) best = { price: row.price, shop: row.shop || '', location: row.location || '' };
  }
  return best;
}

function shipSummary(id, entry, marketEntry) {
  return {
    id,
    role: entry.role || '',
    career: entry.career || '',
    size: entry.size || '',
    crewSize: entry.crewSize ?? null,
    cargoScu: entry.cargoScu ?? null,
    hp: entry.hp ?? null,
    cheapestBuy: cheapestPurchase(marketEntry),
    rentalCount: Array.isArray(marketEntry?.rentals) ? marketEntry.rentals.length : 0
  };
}

function shipSources(syncedAt) {
  return [{ label: 'VOLT ShipDB — 게임 파일 사양 · UEX 가격', detail: `동기화 ${syncedAt || '알 수 없음'}`, url: '#ships' }];
}

export async function toolRecommendShips(env, params) {
  const { ships, market, syncedAt } = await loadShipLayers(env);
  const scored = [];
  for (const [id, entry] of Object.entries(ships)) {
    const roleText = `${entry.role || ''} ${entry.career || ''}`.toLowerCase();
    if (params.roleTokens && !params.roleTokens.some((token) => roleText.includes(token))) continue;
    if (params.minCargo && !(Number(entry.cargoScu) >= params.minCargo)) continue;
    if (params.maxCrew && !(Number(entry.crewSize) > 0 && Number(entry.crewSize) <= params.maxCrew)) continue;
    scored.push(shipSummary(id, entry, market[id]));
  }
  scored.sort((a, b) => (b.cargoScu ?? 0) - (a.cargoScu ?? 0) || (a.crewSize ?? 99) - (b.crewSize ?? 99));
  return {
    data: { ships: scored.slice(0, 5), totalMatched: scored.length, criteria: params },
    sources: shipSources(syncedAt),
    freshness: { label: 'ShipDB 동기화', at: syncedAt }
  };
}

export async function toolCompareShips(env, ids) {
  const { ships, market, syncedAt } = await loadShipLayers(env);
  const rows = [...new Set(ids)].filter((id) => ships[id]).slice(0, 3).map((id) => shipSummary(id, ships[id], market[id]));
  let compareIds;
  if (rows.length >= 2) {
    compareIds = rows.map(ship => ship.id);
    for (const row of rows) {
      row.name = ships[row.id].name;
      row.nameKo = ships[row.id].nameKo || row.name;
    }
    try {
      const catalog = JSON.parse(await fetchAssetText(env, '/data/loadout/stock-comparison.json'));
      for (const ship of rows) {
        const stock = catalog.ships[ship.id];
        if (stock) {
          const { pilot, sustain, turret, shield, regen, armor } = stock;
          ship.stock = { pilot, sustain, turret, shield, regen, armor };
        }
      }
    } catch { /* The Ship DB comparison still works without stock data. */ }
  }
  return {
    compareIds,
    data: { ships: rows },
    sources: shipSources(syncedAt),
    freshness: { label: 'ShipDB 동기화', at: syncedAt }
  };
}

// UEX 시세 — 자체 프록시 엔드포인트를 통해 조회한다(캐시·검증·타임아웃 재사용).
// 실패/stale이면 후보를 만들지 않고 unavailable 상태를 명시한다 (M1 원칙).
let localizationCache = null;
async function loadCommodityKoMap(env) {
  if (localizationCache) return localizationCache;
  try {
    const text = await fetchAssetText(env, '/data/volt-localization.js');
    const data = parseDataLayerJs(text, 'VOLT_LOCALIZATION');
    const map = new Map(); // KO명 → EN명
    for (const [en, value] of Object.entries(data.commodities || {})) {
      const ko = typeof value === 'string' ? value : value?.ko;
      if (typeof ko === 'string') map.set(normalizeToken(ko), en);
    }
    localizationCache = map;
  } catch (_error) {
    localizationCache = new Map(); // 로컬라이제이션 실패는 EN 매칭만으로 계속
  }
  return localizationCache;
}

// 시세는 사이트 자신의 /api/uex 프록시에서 읽는다. 커뮤니티 게이트가 켜지면 그 경로는 멤버 쿠키를
// 요구하므로, 요청한 멤버의 Cookie를 그대로 넘긴다(같은 출처로만 보낸다).
export function selfApiHeaders(request) {
  const headers = { Accept: 'application/json' };
  const cookie = request.headers.get('Cookie');
  if (cookie) headers.Cookie = cookie;
  return headers;
}

export async function toolMarketInfo(env, request, query) {
  const origin = new URL(request.url).origin;
  const headers = selfApiHeaders(request);
  const listResponse = await fetch(`${origin}/api/uex/commodities`, { headers, signal: AbortSignal.timeout(12000) }).catch(() => null);
  if (!listResponse || !listResponse.ok) {
    return { data: { status: 'unavailable' }, sources: [{ label: 'UEX Corp API', url: '#trade-planner' }], freshness: { label: 'UEX 시세', at: null, status: 'unavailable' } };
  }
  const list = await listResponse.json().catch(() => null);
  if (!list || !Array.isArray(list.data)) {
    return { data: { status: 'unavailable' }, sources: [{ label: 'UEX Corp API', url: '#trade-planner' }], freshness: { label: 'UEX 시세', at: null, status: 'unavailable' } };
  }
  const koMap = await loadCommodityKoMap(env);
  const normalizedQuery = normalizeToken(query);
  const queryEn = koMap.get(normalizedQuery) || query;
  const normalizedEn = normalizeToken(queryEn);
  const commodity = list.data.find((item) => normalizeToken(item.name) === normalizedEn)
    || list.data.find((item) => normalizeToken(item.name).includes(normalizedEn) && normalizedEn.length >= 3);
  if (!commodity) {
    return { data: { status: 'not-found', query }, sources: [{ label: 'UEX Corp API', url: '#trade-planner' }], freshness: { label: 'UEX 시세', at: list.meta?.fetchedAt ?? null } };
  }
  const priceResponse = await fetch(`${origin}/api/uex/commodities/${encodeURIComponent(commodity.id)}/prices`, { headers, signal: AbortSignal.timeout(12000) }).catch(() => null);
  const prices = priceResponse && priceResponse.ok ? await priceResponse.json().catch(() => null) : null;
  if (!prices || !Array.isArray(prices.data)) {
    return { data: { status: 'unavailable', commodity: commodity.name }, sources: [{ label: 'UEX Corp API', url: '#trade-planner' }], freshness: { label: 'UEX 시세', at: null, status: 'unavailable' } };
  }
  const locationName = (row) => row.terminal_name || row.space_station_name || row.city_name || row.outpost_name || '알 수 없음';
  // 무역플래너와 동일한 date_modified 기준 stale 판정(M1.1) — 위험 임계(3일)를 넘거나
  // 갱신 시각이 없는 행은 안내에서 제외한다. 오래된 시세를 최신처럼 답하지 않는다.
  const STALE_CUTOFF_MS = 3 * 86400000;
  const now = Date.now();
  const isFresh = (row) => Number(row.date_modified) > 0 && (now - Number(row.date_modified) * 1000) >= 0 && (now - Number(row.date_modified) * 1000) < STALE_CUTOFF_MS;
  const freshRows = prices.data.filter(isFresh);
  const buys = freshRows.filter((row) => Number(row.price_buy) > 0)
    .sort((a, b) => a.price_buy - b.price_buy).slice(0, 3)
    .map((row) => ({ location: locationName(row), system: row.star_system_name || '', price: row.price_buy }));
  const sells = freshRows.filter((row) => Number(row.price_sell) > 0)
    .sort((a, b) => b.price_sell - a.price_sell).slice(0, 3)
    .map((row) => ({ location: locationName(row), system: row.star_system_name || '', price: row.price_sell }));
  if (!buys.length && !sells.length) {
    return {
      data: { status: 'stale', commodity: commodity.name },
      sources: [{ label: 'UEX Corp 시세 (VOLT 프록시 캐시)', detail: '3일 이내 갱신 시세 없음', url: '#trade-planner' }],
      freshness: { label: 'UEX 시세', at: prices.meta?.fetchedAt ?? null, status: 'stale' }
    };
  }
  return {
    data: { status: 'ok', commodity: commodity.name, buys, sells },
    sources: [{ label: 'UEX Corp 시세 (VOLT 프록시 캐시)', detail: `조회 ${prices.meta?.fetchedAt ?? '알 수 없음'} · 3일 이내 갱신 행만 표시`, url: '#trade-planner' }],
    freshness: { label: 'UEX 시세', at: prices.meta?.fetchedAt ?? null, ttlSeconds: prices.meta?.ttlSeconds ?? null }
  };
}

// 시작 시각은 한국 시간 'HH:MM'. 날짜가 있는 일정에만 붙는다(공개 일정 API의 mapEvent 와 같은 규칙).
function eventStartTime(row) {
  return row.event_date && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(row.start_time || '')) ? row.start_time : '';
}

export async function toolUpcomingEvents(env, lang = 'ko') {
  try {
    const timestamp = new Date().toISOString();
    const today = koreanDate(timestamp);
    const db = requireDb(env);
    // 시작 시각 컬럼(0019)은 운영 D1에 손으로 넣으므로, 아직 없으면 시각 없이 예전처럼 답한다.
    const withStartTime = await eventsHaveStartTime(db);
    const result = await db.prepare(
      // created_at DESC로 먼저 20건을 자르면, 먼 미래 일정을 오래 전에 등록해 둔 경우
      // "최근 등록 20건" 밖으로 밀려 다가오는 일정에서 누락된다.
      // 다가오는 일정(0) → 날짜 미정·지난 일정(1) 순으로 정렬해 잘림이 생기지 않게 한다.
      `SELECT title, date_label, event_date, status, translations_json${withStartTime ? ', start_time' : ''} FROM events WHERE published = 1
         AND lower(trim(coalesce(status, ''))) NOT IN ('취소', '완료', 'cancelled', 'canceled', 'completed')
         ORDER BY CASE WHEN event_date IS NOT NULL AND event_date <> '' AND event_date >= ? THEN 0 ELSE 1 END,
                  event_date ASC
         LIMIT 20`
    ).bind(today).all();
    // "다가오는 일정" = 오늘 이후를 가까운 순으로(M1.1). 날짜 없는 일정(dateLabel만)은 뒤에 붙인다.
    // 필터·정렬을 JS에서 수행해 모의 DB로도 계약을 검증할 수 있게 한다.
    const rows = (result.results || []).filter((row) => !/^(취소|완료|cancelled|canceled|completed)$/i.test(String(row.status || '').trim()));
    const dated = rows.filter((row) => row.event_date && row.event_date >= today)
      .sort((a, b) => String(a.event_date).localeCompare(String(b.event_date)) || eventStartTime(a).localeCompare(eventStartTime(b)));
    const dateless = rows.filter((row) => !row.event_date);
    const items = [...dated, ...dateless].slice(0, 5)
      .map((row) => {
        const en = lang === 'en' ? mapLocalization('events', row) : {};
        return { title: en.titleEn || row.title, dateLabel: en.dateLabelEn || row.date_label || row.event_date || '', startTime: eventStartTime(row), status: en.statusEn || row.status || '' };
      });
    return { data: { status: 'ok', events: items }, sources: [{ label: 'VOLT 일정 (CMS)', url: '#schedule' }], freshness: { label: '일정', at: timestamp } };
  } catch (_error) {
    return { data: { status: 'unavailable' }, sources: [{ label: 'VOLT 일정 (CMS)', url: '#schedule' }], freshness: { label: '일정', at: null, status: 'unavailable' } };
  }
}

export async function toolRecentNotices(env, lang = 'ko') {
  try {
    const result = await requireDb(env).prepare(
      // 정렬은 포맷에 의존하지 않는다 — 점/대시가 섞이면 원문 정렬이 뒤집힌다(0012 참조).
      "SELECT title, title_en, date, tag, tag_en FROM notices WHERE published = 1 ORDER BY pinned DESC, date(replace(date, '.', '-')) DESC LIMIT 5"
    ).all();
    const items = (result.results || []).map((row) => ({ title: (lang === 'en' && row.title_en) || row.title, date: row.date || '', tag: (lang === 'en' && row.tag_en) || row.tag || '' }));
    return { data: { status: 'ok', notices: items }, sources: [{ label: 'VOLT 공지 (CMS)', url: '#notices' }], freshness: { label: '공지', at: new Date().toISOString() } };
  } catch (_error) {
    return { data: { status: 'unavailable' }, sources: [{ label: 'VOLT 공지 (CMS)', url: '#notices' }], freshness: { label: '공지', at: null, status: 'unavailable' } };
  }
}
