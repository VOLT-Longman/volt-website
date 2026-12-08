// The freighter picker and AI read the same UEX price cache. Only an offer's report time
// qualifies the price for a comparison. Fetching the catalog today does not renew the offers.
import { shopName } from './shop-names.js';
import { VEHICLE_PRICE_SOURCE } from '../../../api/uex/vehicle-prices.js';
import { loadUexDerived } from '../../uex-proxy.js';
import { gateAllows } from './registry.js';

const WINDOW_MS = 3 * 86400000;
const nameKey = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// The UEX vehicle price table is fleet-gated over HTTP (/api/uex/vehicle-prices, isFleetResource).
// It is read in-process here, past the site middleware, so the same gate is checked before loading:
// a ship tool behind the community gate keeps its game-file numbers but shows no prices or shops to
// someone the fleet gate turns away. `gated` tells the caller that this, not an outage, is why.
export async function vehicleQuotes(ctx) {
  let data;
  const allowed = gateAllows({ gate: 'fleet' }, ctx.context?.env, ctx.session);
  if (allowed && globalThis.caches?.default && ctx.context?.request) {
    try { data = (await loadUexDerived(ctx.context, VEHICLE_PRICE_SOURCE)).payload?.data; }
    catch { /* The verified ship specifications remain available during an outage. */ }
  }
  const byRef = new Map();
  const byName = new Map();
  for (const vehicle of data?.vehicles || []) {
    if (vehicle.uuid) byRef.set(vehicle.uuid.toLowerCase(), vehicle);
    const key = nameKey(vehicle.name);
    if (key) byName.set(key, byName.has(key) ? null : vehicle);
  }
  const now = ctx.now ?? Date.now();
  const offers = (rows, recent) => (rows || []).filter(row => {
    const age = now - row.at * 1000;
    return Number.isFinite(age) && row.at > 0 && age >= 0 && (age <= WINDOW_MS) === recent && row.price > 0;
  }).map(row => ({
    shop: shopName(ctx, data.terminals?.[row.t]?.name || ''), location: shopName(ctx, data.terminals?.[row.t]?.place || ''),
    price: row.price, at: new Date(row.at * 1000).toISOString()
  }));
  return {
    available: Array.isArray(data?.vehicles),
    gated: !allowed,
    forShip(ship, withHistory = false) {
      const vehicle = byRef.get(String(ship.gameRef || '').toLowerCase()) || byName.get(nameKey(ship.en)) || byName.get(nameKey(ship.id));
      const buy = offers(vehicle?.buy, true);
      const rent = offers(vehicle?.rent, true);
      const history = withHistory ? { buy: offers(vehicle?.buy, false), rent: offers(vehicle?.rent, false) } : null;
      return { buy, rent, history, price: buy[0]?.price ?? null, rentPrice: rent[0]?.price ?? null };
    }
  };
}

export function priceWindowNote(lang) {
  return lang === 'en' ? 'Only UEX prices reported in the last 3 days are used. Check individual reports in the freighter picker.'
    : '최근 3일 안에 보고된 UEX 가격만 비교합니다. 개별 보고는 시세의 화물선 고르기에서 확인할 수 있어요.';
}
