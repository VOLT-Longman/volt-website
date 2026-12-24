import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { proxyUexJson } from '../../functions/_shared/uex-proxy.js';

function client(fetchImpl = async () => ({ ok: true, json: async () => ({ data: [] }) })) {
  const context = { Date, AbortController, setTimeout, clearTimeout, fetch: fetchImpl };
  context.window = context;
  // The page loads the trip calculator first (js/helper-common.js, needs: ['journey']); uex.js uses its quantity rule.
  for (const file of ['journey-calc', 'uex']) vm.runInNewContext(readFileSync(new URL(`../../js/${file}.js`, import.meta.url), 'utf8'), context);
  context.window.VOLT_UEX.init({ getCargoTarget: () => 696 });
  return context.window.VOLT_UEX;
}

test('selected stale route cannot inherit a fresh unrelated report; a report with no date stays unknown', () => {
  const uex = client();
  const now = Math.floor(Date.now() / 1000);
  const rows = [
    { id_terminal: 1, price_buy: 10, date_modified: now - 86400 },
    { id_terminal: 2, price_sell: 20, date_modified: now - 43200 },
    { id_terminal: 3, price_buy: 30, price_sell: 5, date_modified: now }
  ];
  const model = uex.buildUexCandidateModel(rows);
  assert.equal(model.lastUpdated, now - 86400);
  rows[0].date_modified = null;
  // A report with no date is older than any price-age limit: it is not picked first, but stays unknown when the player picks it.
  assert.equal(uex.buildUexCandidateModel(rows).bestBuy.id_terminal, 3);
  assert.equal(uex.buildUexCandidateModel(rows, null, { buyKey: '1|10', sellKey: '' }).lastUpdated, 0);
});

test('reported stock limits estimated profit, nothing from the selling side does; zero differs from unknown', () => {
  const uex = client();
  const rows = [{ price_buy: 24360, scu_buy: 21 }, { price_sell: 31000, scu_sell: 840 }];
  assert.equal(uex.buildUexCandidateModel(rows).estimatedProfit, 139440);
  rows[0].scu_buy = 0;
  assert.equal(uex.buildUexCandidateModel(rows).usableScu, 0);
  rows[0].scu_buy = null;
  for (const scu_sell of [0, 10, undefined]) {
    rows[1].scu_sell = scu_sell;
    assert.equal(uex.buildUexCandidateModel(rows).usableScu, 696);
  }
});

test('explicit refresh bypasses client cache and requests canonical refresh path', async () => {
  const calls = [];
  const uex = client(async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({ data: [] }) }; });
  await uex.fetchUexData('commodities/33/prices', 1800000);
  await uex.fetchUexData('commodities/33/prices', 1800000);
  assert.equal(calls.length, 1);
  await uex.fetchUexData('commodities/33/prices', 1800000, { forceRefresh: true });
  assert.equal(calls[1].url, '/api/uex/commodities/33/prices?refresh=1');
  assert.equal(calls[1].init.cache, 'no-store');
});

test('server refresh shares cache key, accurately reports hits and honors one-minute upstream floor', async () => {
  const original = { fetch: globalThis.fetch, caches: globalThis.caches };
  let cached = new Response(JSON.stringify({ status: 'ok', data: [], meta: { fetchedAt: new Date().toISOString() } }));
  let calls = 0;
  globalThis.caches = { default: { match: async key => { assert.equal(new URL(key.url).search, ''); return cached; }, put: async (_key, response) => { cached = response; } } };
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ status: 'ok', data: [] })); };
  const pending = [];
  const context = { request: new Request('https://volt.test/api/uex/commodities/33/prices?refresh=1'), env: {}, waitUntil: promise => pending.push(promise) };
  try {
    const hit = await proxyUexJson(context, 'commodities_prices?id_commodity=33', 1800);
    assert.equal((await hit.json()).meta.cached, true);
    assert.equal(hit.headers.get('Cache-Control'), 'no-store');
    assert.equal(calls, 0);
    cached = new Response(JSON.stringify({ status: 'ok', data: [], meta: { fetchedAt: new Date(Date.now() - 120000).toISOString() } }));
    const fresh = await proxyUexJson(context, 'commodities_prices?id_commodity=33', 1800);
    assert.equal((await fresh.json()).meta.cached, false);
    assert.equal(calls, 1);
    await Promise.all(pending);
  } finally { globalThis.fetch = original.fetch; globalThis.caches = original.caches; }
});

test('arbitrary query parameters cannot mint new cache keys or extra upstream calls', async () => {
  const original = { fetch: globalThis.fetch, caches: globalThis.caches };
  const store = new Map();
  let calls = 0;
  globalThis.caches = { default: { match: async key => store.get(key.url)?.clone(), put: async (key, response) => { store.set(key.url, response); } } };
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ status: 'ok', data: [] })); };
  const run = async (search) => {
    const pending = [];
    const response = await proxyUexJson({ request: new Request(`https://volt.test/api/uex/commodities${search}`), env: {}, waitUntil: promise => pending.push(promise) }, 'commodities', 3600);
    await Promise.all(pending);
    return response;
  };
  try {
    assert.equal((await (await run('')).json()).meta.cached, false);
    for (const search of ['?x=1', '?x=2', '?anything=else&y=3']) {
      assert.equal((await (await run(search)).json()).meta.cached, true);
    }
    assert.equal(calls, 1);
    assert.equal(store.size, 1);
  } finally { globalThis.fetch = original.fetch; globalThis.caches = original.caches; }
});
