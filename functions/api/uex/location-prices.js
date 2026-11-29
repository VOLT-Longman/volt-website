import { error } from '../../_shared/http.js';
import { proxyUexJson } from '../../_shared/uex-proxy.js';

const CACHE_TTL_SECONDS = 30 * 60;
const ALLOWED_LOCATION_FIELDS = new Set(['id_terminal', 'id_outpost', 'id_city', 'id_space_station', 'id_planet']);

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const field = url.searchParams.get('field') || '';
  const id = url.searchParams.get('id') || '';
  if (!ALLOWED_LOCATION_FIELDS.has(field)) return error('Invalid location field', 400);
  // 자릿수 상한으로 캐시 키 공간을 제한한다 (UEX id는 수천 단위).
  if (!/^\d{1,7}$/.test(id) || !(Number(id) > 0)) return error('Invalid location id', 400);
  // 앞자리 0만 다른 id(7, 07, 0000007)는 같은 캐시 키·업스트림 경로를 쓴다.
  return proxyUexJson(context, `commodities_prices?${field}=${Number(id)}`, CACHE_TTL_SECONDS);
}
