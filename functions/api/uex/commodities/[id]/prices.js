import { error } from '../../../../_shared/http.js';
import { proxyUexJson } from '../../../../_shared/uex-proxy.js';

const CACHE_TTL_SECONDS = 30 * 60;

export async function onRequestGet(context) {
  const commodityId = context.params.id;
  // 숫자 id만 허용 — 임의 문자열로 캐시 키를 무한 생성해 UEX 업스트림을
  // 반복 호출(cache-bust)하는 남용을 차단한다 (location-prices.js와 동일 규약).
  // 자릿수 상한(7)으로 캐시 키 공간도 제한한다.
  if (!commodityId || !/^\d{1,7}$/.test(commodityId)) return error('Invalid commodity id', 400);
  // 7, 07, 0000007이 서로 다른 캐시 키·업스트림 호출이 되지 않게 정수 하나로 맞춘다.
  const id = Number(commodityId);
  if (!(id > 0)) return error('Invalid commodity id', 400);
  return proxyUexJson(context, `commodities_prices?id_commodity=${id}`, CACHE_TTL_SECONDS);
}
