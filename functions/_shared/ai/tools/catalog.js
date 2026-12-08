// VOLT AI — shared readers for the ship, ship part and personal gear tools.
//
// Every reader takes one small prebuilt file under /data/ai/ (docs/volt-ai-data.md) and turns its
// array rows into plain objects once per isolate (kept in a WeakMap keyed by the parsed file).
// Nothing here writes a number of its own: null stays null so the block builders print
// "게임 자료에 없음".
//
// Prices and shops are not in the game files. itemOffers() reads the UEX item price table that
// loadUexDerived keeps in the edge cache (one hour) and keeps the report time of every row, so an
// answer can always show the age.

import { shopName } from './shop-names.js';
import { loadJsonAsset, tryJsonAsset } from '../assets.js';
import { getEntity, entityName } from '../resolver.js';
import { normalizeKey } from '../text.js';
import { buildHash, formatNumber, note } from '../blocks.js';
import { isExcludedShip } from '../../ship-catalog-policy.js';
import { loadUexDerived, uexId } from '../../uex-proxy.js';

export const SHIPS_PATH = '/data/ai/ships.json';
export const LOADOUTS_PATH = '/data/ai/ship-loadouts.json';
export const PARTS_PATH = '/data/ai/parts.json';
export const GEAR_PATH = '/data/ai/gear.json';
export const PRICE_WINDOW_DAYS = 3; // owner decision 2026-11-19: reports older than this are left out by default

const views = new WeakMap();
function viewOf(file, build) {
  if (!views.has(file)) views.set(file, build(file));
  return views.get(file);
}

// True when a name holds the search text (both normalised like the names index: letters and digits only).
export function nameHas(row, query) {
  const key = normalizeKey(query);
  return !key || normalizeKey(row.ko).includes(key) || normalizeKey(row.en).includes(key);
}

export const wording = (lang) => (ko, en) => (lang === 'en' ? en : ko);

// "커버올 (CoverAll)" in Korean answers, the English name alone in English ones. An empty Korean
// name means the Korean patch has no wording of its own.
export function pairName(ko, en, lang = 'ko', { both = false } = {}) {
  if (lang === 'en') return en || ko || '';
  if (!ko) return en || '';
  return both && en && en !== ko ? `${ko} (${en})` : ko;
}

// A name several ships share ("호넷", "커틀러스", "허큘리스") was read as one of them. The line that says
// which one this answer is for and names the others, or null when the name was exact. The resolver puts
// what it needs on ctx.alternatives.ship (see resolver.js: of, typed, vague, more). Returns { note, others }.
export function shipVariantNote(ctx, id, name) {
  const others = (ctx.alternatives?.ship || []).filter((item) => item && item.vague === true && item.of === id);
  if (!others.length) return null;
  const typed = String(others[0].typed || '').trim().slice(0, 40);
  const more = Math.max(Number(others[0].more) || 0, 0);
  const names = others.map((item) => item.name).filter(Boolean).join(', ');
  const text = ctx.lang === 'en'
    ? `'${typed}' fits several ships. This answer is for the ${name}. Others: ${names}${more ? ` and ${more} more` : ''}. For another one, ask with its full name.`
    : `'${typed}'에 맞는 기종이 여러 가지예요. 이 답은 ${name} 기준입니다. 다른 기종: ${names}${more ? ` 외 ${more}종` : ''}. 다른 기종이 궁금하면 이름을 끝까지 적어 주세요.`;
  return { note: note('warning', text), others: others.map((item) => ({ id: item.id, name: item.name })) };
}

export function nameOf(ctx, kind, id, fallback = '') {
  const entity = ctx.index ? getEntity(ctx.index, kind, id) : null;
  return entity ? entityName(entity, ctx.lang) : fallback || id;
}

const columns = (cols) => Object.fromEntries(cols.map((name, position) => [name, position]));
const objectOf = (cols, row) => Object.fromEntries(cols.map((name, position) => [name, row[position] ?? null]));
export const day = (iso) => (typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : null);

function stamp(file) {
  return { gameVersion: file.gameVersion || null, builtAt: file.builtAt || null };
}

// Source line and data age of a game-file index, written by code.
export function gameSource(view, lang, label, section) {
  const tr = wording(lang);
  return {
    sources: [{ label, detail: view.meta.gameVersion ? tr(`게임 버전 ${view.meta.gameVersion}`, `Game version ${view.meta.gameVersion}`) : '', url: buildHash(section), at: view.meta.builtAt }],
    freshness: { label: tr('게임 자료 기준', 'Game data as of'), at: view.meta.builtAt }
  };
}

// ---- ships -------------------------------------------------------------------------------------

function shipsView(file) {
  const col = columns(file.cols);
  const shop = (entry) => ({ shop: file.shops?.[entry[0]]?.[0] || '', location: file.shops?.[entry[0]]?.[1] || '', price: entry[1] });
  const offers = (rows) => (rows || []).map(shop).filter((row) => typeof row.price === 'number' && row.price > 0).sort((left, right) => left.price - right.price);
  const groupsOf = new Map();
  for (const [group, rows] of Object.entries(file.groups || {})) for (const position of rows) {
    if (!groupsOf.has(position)) groupsOf.set(position, []);
    groupsOf.get(position).push(group);
  }
  const makerWord = new Map((file.makers || []).map((maker) => [maker[0], maker[1]]));
  const list = [];
  const byId = new Map();
  file.rows.forEach((row, position) => {
    const id = row[col.id];
    if (isExcludedShip({ id, name: row[col.en] })) return;
    const drive = file.drives?.[row[col.qd]];
    const ship = {
      ...objectOf(file.cols, row),
      flightReady: row[col.flightReady] !== 0,
      groups: groupsOf.get(position) || [],
      grids: (row[col.grids] || []).map((grid) => ({ x: grid[0], y: grid[1], z: grid[2], maxBox: grid[3], count: grid[4] ?? null, minBox: grid[5] ?? null })),
      hasGrids: Array.isArray(row[col.grids]),
      drive: drive ? { ko: drive[0], en: drive[1], size: drive[2], grade: drive[3], speed: drive[4], spool: drive[5], cool: drive[6], fuel: drive[7] } : null,
      buy: offers(row[col.buy]), rent: offers(row[col.rent])
    };
    // Name without the maker, for follow-up suggestions (the names index knows this form).
    const makerKo = makerWord.get(ship.maker);
    ship.shortKo = makerKo && String(ship.ko || '').startsWith(makerKo + ' ') ? ship.ko.slice(makerKo.length + 1) : ship.ko || ship.en;
    ship.price = ship.buy[0]?.price ?? null;
    ship.rentPrice = ship.rent[0]?.price ?? null;
    list.push(ship);
    byId.set(id, ship);
  });
  return {
    meta: { ...stamp(file), priceCheckedAt: file.priceCheckedAt || null },
    list, get: (id) => byId.get(id) || null,
    boxes: Array.isArray(file.boxes) ? file.boxes.map((box) => ({ scu: box[0], cells: [box[1], box[2], box[3]] })) : []
  };
}

// null when the index file is missing (callers then fall back to the older data path).
export async function loadShips(env, ctx) {
  const file = await tryJsonAsset(env, SHIPS_PATH, { meter: ctx.meter });
  return Array.isArray(file?.cols) && Array.isArray(file?.rows) ? viewOf(file, shipsView) : null;
}

// Short display name for suggestions: "C2 허큘리스 스타리프터" / "C2 Hercules".
export const shortShipName = (ship, lang) => (lang === 'en' ? ship.en || ship.ko : ship.shortKo || ship.ko || ship.en);

// A ship price cell. No seller record on UEX is not a gap in the game files, so it gets its own wording.
export function priceCell(value, lang) {
  return typeof value === 'number' ? `${formatNumber(value, lang, 0)} aUEC` : (lang === 'en' ? 'No UEX record' : 'UEX 기록 없음');
}

export function shipSources(view, lang, { prices = false } = {}) {
  const tr = wording(lang);
  const out = gameSource(view, lang, tr('VOLT 함선DB · 게임 파일 사양', 'VOLT Ship DB · specs from game files'), 'ships');
  if (prices) out.sources.push({ label: tr('UEX 함선 구매·대여 보고', 'UEX vehicle purchase and rental reports'), url: buildHash('market', { tab: 'ships' }) });
  return out;
}

// ---- default loadouts --------------------------------------------------------------------------

function loadoutsView(file) {
  return {
    meta: stamp(file),
    get(shipId) {
      const entry = file.ships?.[shipId];
      if (!entry) return null;
      return {
        slots: (entry[0] || []).map((slot) => ({ accepts: String(slot[0] || '').split('+').filter(Boolean), minSize: slot[1], maxSize: slot[2], count: slot[3] })),
        fitted: (entry[1] || []).map(([position, count, modulePosition]) => {
          const item = file.items?.[position];
          // module: the detachable module the part sits on (the Drake command module), or null for a part on the hull.
          const module = modulePosition === undefined || modulePosition === null ? null : file.items?.[modulePosition];
          return item ? { guid: item[0], type: file.types?.[item[1]] || '', size: item[2], ko: item[3], en: item[4], sub: item[5] || '', count, module: module ? { ko: module[3], en: module[4] } : null } : null;
        }).filter(Boolean),
        // Ship ids of craft carried on a docking collar (P-52 Merlin on a Constellation). Their parts are not in `fitted`.
        docked: Array.isArray(entry[2]) ? entry[2].filter((id) => typeof id === 'string') : []
      };
    }
  };
}

export async function loadLoadouts(env, ctx) {
  return viewOf(await loadJsonAsset(env, LOADOUTS_PATH, { meter: ctx.meter }), loadoutsView);
}

// ---- ship parts --------------------------------------------------------------------------------

function partsView(file) {
  const byGuid = new Map();
  const types = {};
  for (const [type, table] of Object.entries(file.types || {})) {
    // unnamed: the game files give the part no display name (its "name" is the record id, e.g. QDRV_AEGS_S04_Javelin_SCItem).
    const rows = table.rows.map((row) => { const part = { type, ...objectOf(table.cols, row) }; part.unnamed = !part.ko && /^[A-Za-z0-9]+(_[A-Za-z0-9]+){2,}$/.test(String(part.en || '')); return part; });
    types[type] = { type, ko: table.ko || '', uexCategory: table.uexCategory ?? null, cols: table.cols, rows };
    for (const row of rows) byGuid.set(row.guid, row);
  }
  return { meta: stamp(file), types, get: (guid) => byGuid.get(guid) || null };
}

export async function loadParts(env, ctx) {
  return viewOf(await loadJsonAsset(env, PARTS_PATH, { meter: ctx.meter }), partsView);
}

// ---- personal gear -----------------------------------------------------------------------------

function gearView(file) {
  const weapons = file.weapons.map((row) => objectOf(file.weaponCols, row));
  const armor = file.armor.map((row) => objectOf(file.armorCols, row));
  const attachments = file.attachments.map((row) => objectOf(file.attachmentCols, row));
  const weaponById = new Map(weapons.map((item) => [item.id, item]));
  const armorById = new Map(armor.map((item) => [item.id, item]));
  const attachmentById = new Map(attachments.map((item) => [item.id, item]));
  return {
    meta: stamp(file), weapons, armor, attachments,
    weapon: (id) => weaponById.get(id) || null, armorPiece: (id) => armorById.get(id) || null, attachment: (id) => attachmentById.get(id) || null,
    kinds: file.kinds || {}, statFields: file.statFields || {},
    // Ports of a weapon: [{ kind, minSize, maxSize, editable, default, compatible: [attachment] }]
    fits(weaponId) {
      return (file.fits?.[weaponId] || []).map((port) => ({
        kind: port[0], minSize: port[1], maxSize: port[2], editable: port[3] === 1,
        default: port[4] === null || port[4] === undefined ? null : attachments[port[4]] || null,
        compatible: (port[5] || []).map((position) => attachments[position]).filter(Boolean)
      }));
    },
    // Weapons an attachment fits (reverse of fits).
    fitsWeapons(attachmentId) {
      const position = attachments.findIndex((item) => item.id === attachmentId);
      if (position < 0) return [];
      return Object.entries(file.fits || {}).filter(([, ports]) => ports.some((port) => (port[5] || []).includes(position))).map(([id]) => weaponById.get(id)).filter(Boolean);
    }
  };
}

export async function loadGear(env, ctx) {
  return viewOf(await loadJsonAsset(env, GEAR_PATH, { meter: ctx.meter }), gearView);
}

// ---- UEX item shops and prices (ship parts, personal weapons, armour) ------------------------------

// UEX item categories for personal gear, the same table as js/gear.js.
export const GEAR_UEX_CATEGORY = { weapon: 18, arms: 1, backpack: 2, helmet: 3, legs: 4, core: 5, undersuit: 24 };
const ITEM_CATEGORIES = new Set([19, 21, 22, 23, 29, 30, 32, 33, 34, 35, 67, 70, 83, 86, 110, 1, 2, 3, 4, 5, 18, 24]);
const GEAR_CATEGORIES = new Set(Object.values(GEAR_UEX_CATEGORY));
const ITEM_TTL_SECONDS = 60 * 60;
const STALE_SECONDS = 24 * 60 * 60; // loadUexDerived keeps an expired table this long

// items + items_prices of one category -> { uuid: [[shop, place, system, price, reportUnixSeconds], …] },
// one row per terminal (its newest report), cheapest first.
export function buildItemOffers(items, prices) {
  const uuidById = new Map();
  for (const item of items) if (item?.id && typeof item.uuid === 'string' && item.uuid) uuidById.set(item.id, item.uuid.toLowerCase());
  const perItem = new Map();
  for (const row of prices) {
    const uuid = uuidById.get(row?.id_item);
    const price = Number(row?.price_buy);
    if (!uuid || !(price > 0)) continue;
    const shop = String(row.terminal_name || '');
    const key = uexId(row.id_terminal) || shop;
    const at = uexId(row.date_modified);
    if (!perItem.has(uuid)) perItem.set(uuid, new Map());
    const known = perItem.get(uuid).get(key);
    if (known && known[4] >= at) continue;
    perItem.get(uuid).set(key, [shop, String(row.city_name || row.space_station_name || row.outpost_name || row.moon_name || row.planet_name || ''), String(row.star_system_name || ''), price, at]);
  }
  const out = {};
  for (const [uuid, rows] of perItem) out[uuid] = [...rows.values()].sort((left, right) => left[3] - right[3]);
  return out;
}

// Shops that sell any of `uuids` (several = the skins of one piece of gear), cheapest first.
//
// CPU: one UEX price list is 0.1 to 2 MB of JSON (measured 2026-11-20: ship part categories 75-810 KB,
// personal weapons 2.1 MB, armour 1.2-1.6 MB). Parsing that inside the answer would break the 10 ms
// budget, so the answer path only reads the small derived table from the edge cache. When it is not
// there yet, the table is built AFTER the answer (waitUntil) and this answer says prices are being
// fetched. VOLT_AI_ITEM_PRICE_FETCH: `parts` (default: ship part categories only), `all` (also the
// big personal gear lists), `off` (never start a fetch; cached tables are still used).
//
// Returns { status: 'ok', fresh, old, fetchedAt, stale } | { status: 'pending' } | { status: 'unavailable' }.
// fresh = reported within the 3-day window; old = everything else, kept apart so the answer can say so.
export async function itemOffers(ctx, category, uuids, { now = Date.now(), windowDays = PRICE_WINDOW_DAYS } = {}) {
  const context = ctx.context;
  if (!ITEM_CATEGORIES.has(category) || !uuids?.length || !context?.request) return { status: 'unavailable' };
  const cacheName = `ai-item-offers/v1/${category}`;
  const options = {
    cacheName, ttlSeconds: ITEM_TTL_SECONDS, build: buildItemOffers,
    upstreamPaths: [`items?id_category=${category}`, `items_prices?id_category=${category}`],
    isUsable: (data) => Object.keys(data).length > 0
  };
  let payload = null;
  let stale = false;
  try {
    // The key loadUexDerived (uex-proxy.js) stores its derived tables under.
    const hit = await caches.default.match(new Request(new URL(`/__uex-cache/derived/${cacheName}`, context.request.url)));
    const cached = hit ? await hit.json() : null;
    const age = Date.now() - Date.parse(cached?.meta?.fetchedAt);
    if (cached?.status === 'ok' && cached.data && Number.isFinite(age) && age >= 0 && age < (ITEM_TTL_SECONDS + STALE_SECONDS) * 1000) {
      payload = cached;
      stale = age >= ITEM_TTL_SECONDS * 1000;
    }
  } catch (_error) {
    return { status: 'unavailable' }; // no cache API (tests without one, local scripts) or a broken entry
  }
  const mode = String(context.env?.VOLT_AI_ITEM_PRICE_FETCH || 'parts').trim().toLowerCase();
  const mayFetch = mode === 'all' || (mode !== 'off' && !GEAR_CATEGORIES.has(category));
  if ((!payload || stale) && mayFetch && typeof context.waitUntil === 'function') {
    context.waitUntil(loadUexDerived(context, options).catch(() => null)); // fills the cache for the next question
  }
  if (!payload) {
    // A fetch that failed a moment ago (loadUexDerived remembers it for a minute): say "cannot load", not "being fetched".
    let failed = false;
    try {
      const state = await (await caches.default.match(new Request(new URL(`/__uex-cache/derived-state/${cacheName}`, context.request.url))))?.json();
      failed = state?.kind === 'failed' && Date.now() - Number(state.at) < 60000;
    } catch (_error) { /* no state: treat as not failed */ }
    return { status: mayFetch && !failed ? 'pending' : 'unavailable' };
  }
  const limit = now / 1000 - windowDays * 86400;
  const perShop = new Map();
  for (const uuid of uuids) for (const row of payload.data[String(uuid).toLowerCase()] || []) {
    if (!row[4] || row[4] > now / 1000) continue;
    const fresh = row[4] >= limit;
    const key = `${fresh}|${row[0]}|${row[1]}`;
    const known = perShop.get(key);
    if (!known || (fresh || row[4] === known.at ? row[3] < known.price : row[4] > known.at)) perShop.set(key, { shop: shopName(ctx, row[0]), place: [row[1], row[2]].filter(Boolean).map(name => shopName(ctx, name)).join(' · '), price: row[3], at: row[4] || null });
  }
  const all = [...perShop.values()].sort((left, right) => left.price - right.price);
  for (const row of all) row.reported = row.at ? new Date(row.at * 1000).toISOString().slice(0, 10) : null;
  return {
    status: 'ok', fresh: all.filter((row) => row.at && row.at >= limit), old: all.filter((row) => row.at < limit).sort((a, b) => b.at - a.at),
    fetchedAt: payload.meta?.fetchedAt || null, stale
  };
}
