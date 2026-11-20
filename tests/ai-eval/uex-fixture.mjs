// Synthetic UEX upstream for the VOLT AI evaluation and the trade tool tests.
//
// The assistant's trade tools read UEX in-process (functions/_shared/uex-proxy.js loadUexDerived),
// which calls the UEX API and keeps the result in the Cache API. Offline, both are replaced here:
//   - commodity names, terminal ids and the terminal -> place joins are REAL (data/trade/world.json)
//   - every price, stock figure and report time is MADE UP by a fixed formula
// So tests on this fixture check routing, joins, age rules and wording, never real prices.
//
// Raw UEX shapes (as functions/api/uex/market.js and terminals.js read them):
//   commodities_prices_all: id_terminal, id_commodity, price_buy, price_sell, scu_buy, status_buy,
//                           scu_sell, scu_sell_stock, status_sell, container_sizes, date_modified
//   terminals:              id, type, name, nickname, is_available, is_available_live, star_system_name, ...
//   commodities:            id, name, code, is_illegal

import fs from 'node:fs';
import path from 'node:path';

export function buildUexFixture(repo, { now = Date.now() } = {}) {
  const world = JSON.parse(fs.readFileSync(path.join(repo, 'data/trade/world.json'), 'utf8'));
  const locations = new Map(world.locations.map((location) => [location.id, location]));
  const seconds = Math.floor(now / 1000);
  const hour = 3600;
  const commodities = world.commodities.map((commodity, position) => ({
    id: position + 1, name: commodity.name.en, code: commodity.name.en.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase(), is_illegal: commodity.illegal ? 1 : 0, gameId: commodity.id
  }));
  const idOf = (gameId) => commodities.find((commodity) => commodity.gameId === gameId).id;
  const terminals = Object.entries(world.joins.terminals.map).map(([id, locationId]) => {
    const location = locations.get(locationId);
    return {
      id: Number(id), type: 'commodity', name: `FIXTURE ${location.name.en}`, nickname: location.name.en, code: `T${id}`,
      is_available: 1, is_available_live: 1, star_system_name: location.system, id_star_system: 1,
      max_container_size: 32, is_auto_load: Number(id) % 2, has_freight_elevator: 1
    };
  });
  // One terminal that UEX marks as not on the live servers: its rows must never be used.
  const dead = terminals.find((terminal) => terminal.id === 5);
  if (dead) dead.is_available_live = 0;

  const rows = [];
  const base = (commodity) => 200 + ((commodity * 137) % 90) * 40; // 200 .. 3,760 aUEC/SCU
  for (const terminal of terminals) {
    for (const commodity of commodities) {
      const slot = (terminal.id * 7 + commodity.id * 3) % 23;
      if (slot !== 0 && slot !== 9) continue;
      const age = ((terminal.id * 5 + commodity.id) % 30 + 1) * hour; // 1 .. 30 hours old
      const row = { id_terminal: terminal.id, id_commodity: commodity.id, price_buy: 0, price_sell: 0, scu_buy: 0, status_buy: 0, scu_sell: 0, scu_sell_stock: 0, status_sell: 0, container_sizes: '1,2,4,8,16,24,32', date_modified: seconds - age };
      if (slot === 0) { row.price_buy = base(commodity.id) - (terminal.id % 9) * 5; row.scu_buy = 300 + (terminal.id % 11) * 120; row.status_buy = 4; }
      else { row.price_sell = Math.round(base(commodity.id) * 1.12) + (terminal.id % 13) * 6; row.status_sell = 2; }
      rows.push(row);
    }
  }
  const put = (terminal, gameId, fields, ageHours = 2) => rows.push({
    id_terminal: terminal, id_commodity: idOf(gameId), price_buy: 0, price_sell: 0, scu_buy: 0, status_buy: 0, scu_sell: 0, scu_sell_stock: 0, status_sell: 0,
    container_sizes: '1,2,4,8,16,24,32', date_modified: seconds - ageHours * hour, ...fields
  });
  // Fixed rows the tests rely on. Terminal 12 = Area18, 18 = Lorville, 19 = CRU-L1, 13 = Baijini Point (ARC LEO).
  put(12, 'Gold', { price_buy: 6000, scu_buy: 900, status_buy: 5 }, 2);
  put(18, 'Gold', { price_sell: 6800, status_sell: 3 }, 3);
  put(19, 'Gold', { price_sell: 6500, status_sell: 3 }, 100);          // older than 3 days: must be left out
  put(13, 'Gold', { price_buy: 5900, scu_buy: 0, status_buy: 1 }, 1);   // sold out: not a place to buy
  put(5, 'Gold', { price_sell: 9999, status_sell: 2 }, 1);              // terminal not live: never used
  put(12, 'AgriculturalSupplies', { price_buy: 100, scu_buy: 5000, status_buy: 6 }, 4);
  put(18, 'AgriculturalSupplies', { price_sell: 150, status_sell: 2 }, 5);
  put(18, 'Laranite', { price_sell: 3100, status_sell: 2 }, 6);
  put(19, 'Quantanium', { price_sell: 25000, status_sell: 2 }, 6);
  put(27, 'Widow', { price_sell: 11000, status_sell: 2 }, 2);            // terminal 27 = Grim HEX
  // A commodity whose only reports are old (stale answer).
  for (let position = rows.length - 1; position >= 0; position -= 1) if (rows[position].id_commodity === idOf('Tin')) rows.splice(position, 1);
  put(18, 'Tin', { price_sell: 400, status_sell: 2 }, 24 * 5);
  // A commodity with no report at all (empty answer).
  for (let position = rows.length - 1; position >= 0; position -= 1) if (rows[position].id_commodity === idOf('Zip')) rows.splice(position, 1);

  // Ship offers use recorded catalog prices and synthetic report times. The interaction
  // under test is eligibility by report age, not a live price forecast.
  const catalog = JSON.parse(fs.readFileSync(path.join(repo, 'data/canonical/ships-canonical.json'), 'utf8'));
  const vehicleRows = [], purchases = [], rentals = [], shops = new Map();
  for (const [position, ship] of catalog.ships.entries()) {
    const id = position + 1;
    vehicleRows.push({ id, uuid: ship.gameRef, name_full: ship.id });
    for (const [source, target, field] of [['purchase', purchases, 'price_buy'], ['rentals', rentals, 'price_rent']]) {
      for (const offer of ship.market?.[source] || []) {
        if (!shops.has(offer.shop)) {
          const terminal = { id: 100000 + shops.size, name: offer.shop, city_name: offer.location, is_available: 1, is_available_live: 1 };
          shops.set(offer.shop, terminal);
        }
        target.push({ id_vehicle: id, id_terminal: shops.get(offer.shop).id, [field]: offer.price, date_modified: seconds - hour });
      }
    }
  }
  const payload = (data) => JSON.stringify({ status: 'ok', data });
  const bodies = {
    vehicles: payload(vehicleRows), vehicles_purchases_prices_all: payload(purchases), vehicles_rentals_prices_all: payload(rentals),
    commodities_prices_all: payload(rows), terminals: payload([...terminals, ...shops.values()]),
    commodities: payload(commodities.map(({ id, name, code, is_illegal }) => ({ id, name, code, is_illegal })))
  };
  return {
    idOf,
    // Response for a UEX API URL, or null when the URL is something else.
    respond(input) {
      const url = new URL(typeof input === 'string' ? input : input.url);
      if (url.hostname !== 'api.uexcorp.space') return null;
      const body = bodies[url.pathname.split('/').pop()];
      return body ? new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }) : new Response('not in fixture', { status: 404 });
    }
  };
}

// A stand-in for the Workers Cache API (caches.default): match / put on an in-memory map.
export function memoryCaches() {
  const store = new Map();
  return { store, default: { match: async (key) => store.get(key.url)?.clone(), put: async (key, response) => { store.set(key.url, response.clone()); } } };
}
