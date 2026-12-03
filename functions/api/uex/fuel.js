import { proxyUexDerived, uexId as id, uexIsZero } from '../../_shared/uex-proxy.js';

// 연료 가격 (출처: UEX fuel_prices_all + terminals?type=fuel). 게임 파일에 없는 값이라 UEX 보고를 그대로 쓴다.
// 연료 터미널(착륙 서비스) 하나에 한 줄: 수소 연료 h · 퀀텀 연료 q, 보고 시각 hAt · qAt (unix 초).
// 가격이 어떤 양(단위)에 대한 값인지는 응답에 없다 — 화면은 "UEX 보고 단가"라고만 적는다 (docs/uex-endpoints.md).
// 업스트림 경로는 두 개 모두 코드에 고정이다. 방문자의 쿼리 문자열은 UEX로 가지 않는다.
const CACHE_TTL_SECONDS = 6 * 60 * 60;
// [id 필드, 이름 필드, 우리 이름] — /api/uex/terminals 와 같은 이름. 상품 터미널과 같은 정거장·도시·전초기지 id로 잇는다.
const PLACES = [
  ['id_star_system', 'star_system_name', 'system'], ['id_planet', 'planet_name', 'planet'], ['id_orbit', 'orbit_name', 'orbit'],
  ['id_moon', 'moon_name', 'moon'], ['id_space_station', 'space_station_name', 'station'], ['id_city', 'city_name', 'city'],
  ['id_outpost', 'outpost_name', 'outpost'],
];
const text = (value) => (typeof value === 'string' ? value.trim() : '');
// 가격은 0보다 큰 숫자만. UEX가 숫자를 글자로 보내도 같게 읽는다. 0 · 음수 · 빈 값은 "보고 없음"이다.
const price = (value) => {
  const number = typeof value === 'string' && /^[0-9]{1,12}(\.[0-9]{1,6})?$/.test(value.trim()) ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) && number > 0 ? number : 0;
};
const fuelKind = (name) => (/hydrogen/i.test(name) ? 'h' : /quantum/i.test(name) ? 'q' : '');

export function buildFuel(prices, terminals) {
  const places = new Map();
  for (const row of terminals) {
    if (!row || row.type !== 'fuel' || !id(row.id)) continue;
    const out = { id: id(row.id), name: text(row.nickname) || text(row.name) };
    // 지금 라이브 서버에 없다고 표시된 터미널은 live:false (값이 없으면 있는 것으로 본다 — terminals 와 같은 규칙).
    out.live = !uexIsZero(row.is_available) && !uexIsZero(row.is_available_live);
    for (const [idField, nameField, key] of PLACES) {
      if (id(row[idField])) out[key + 'Id'] = id(row[idField]);
      if (text(row[nameField])) out[key] = text(row[nameField]);
    }
    places.set(out.id, out);
  }
  for (const row of prices) {
    const kind = row ? fuelKind(text(row.commodity_name)) : '';
    const amount = row ? price(row.price_buy) : 0;
    if (!kind || !amount || !id(row.id_terminal)) continue;
    // 터미널 목록에 없는 곳도 가격은 싣는다 (이름은 가격 줄의 것). 위치를 모르므로 경로와는 잇지 못한다.
    let place = places.get(id(row.id_terminal));
    if (!place) {
      place = { id: id(row.id_terminal), name: text(row.terminal_name), live: true };
      places.set(place.id, place);
    }
    const at = id(row.date_modified) || id(row.date_added);
    // 같은 연료가 두 번 나오면 새 보고를 남긴다.
    if (place[kind] && (place[kind + 'At'] || 0) >= at) continue;
    place[kind] = amount;
    if (at) place[kind + 'At'] = at;
    else delete place[kind + 'At'];
  }
  return [...places.values()].filter((place) => place.h || place.q);
}

export async function onRequestGet(context) {
  return proxyUexDerived(context, {
    cacheName: 'fuel/v1', upstreamPaths: ['fuel_prices_all', 'terminals?type=fuel'], ttlSeconds: CACHE_TTL_SECONDS, build: buildFuel,
    // 가격이 하나도 안 나오면 UEX 형식이 바뀐 것으로 보고 캐시에 넣지 않는다.
    isUsable: (data) => data.length > 0,
  });
}
