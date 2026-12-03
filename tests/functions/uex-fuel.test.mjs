import assert from 'node:assert/strict';
import test from 'node:test';
import { isCommunityResource } from '../../functions/_shared/community-access.js';
import { isFleetResource } from '../../functions/_shared/fleet-access.js';
import * as fuel from '../../functions/api/uex/fuel.js';

// 연료 가격 프록시(/api/uex/fuel). 줄 모양은 2026-12-03에 키 없이 받은 실제 응답(fuel_prices_all, terminals?type=fuel)과 같다.
function createHarness(upstream = {}) {
    const original = { fetch: globalThis.fetch, caches: globalThis.caches };
    const store = new Map();
    const calls = [];
    const pending = [];
    globalThis.caches = { default: { match: async (key) => store.get(key.url)?.clone(), put: async (key, response) => { store.set(key.url, response); } } };
    globalThis.fetch = async (requestUrl, init) => {
        const url = String(requestUrl);
        calls.push({ url, init });
        const reply = upstream[url.replace('https://uex.test/2.0/', '')];
        if (reply instanceof Error) throw reply;
        if (reply instanceof Response) return reply.clone();
        if (reply === undefined) return new Response('not found', { status: 404 });
        return new Response(JSON.stringify({ status: 'ok', http_code: 200, data: reply, message: '' }), { status: 200 });
    };
    return {
        store, calls,
        async get(path) {
            const response = await fuel.onRequestGet({ request: new Request('https://volt.test' + path), env: { UEX_API_BASE_URL: 'https://uex.test/2.0' }, waitUntil(promise) { pending.push(promise); } });
            await Promise.all(pending.splice(0));
            return response;
        },
        restore() { globalThis.fetch = original.fetch; globalThis.caches = original.caches; },
    };
}

const TERMINALS = [
    { id: 353, id_star_system: 68, id_planet: 4, id_orbit: 326, id_moon: 0, id_space_station: 1, id_outpost: 0, id_city: 0, name: 'Landing Services - ARC-L1', nickname: 'ARC-L1', type: 'fuel', is_available: 1, is_available_live: 1,
        star_system_name: 'Stanton', planet_name: 'ArcCorp', orbit_name: 'ArcCorp Lagrange Point 1', moon_name: null, space_station_name: 'ARC-L1 Wide Forest Station', outpost_name: null, city_name: null },
    { id: 416, id_star_system: '68', id_planet: 190, id_orbit: 190, id_moon: 0, id_space_station: 0, id_outpost: 0, id_city: 4, name: 'Landing Services - New Babbage', nickname: 'New Babbage', type: 'fuel', is_available: 1, is_available_live: 0,
        star_system_name: 'Stanton', planet_name: 'MicroTech', city_name: 'New Babbage' },
    // 연료 터미널이 아닌 줄과 id가 잘못된 줄은 버린다.
    { id: 12, type: 'commodity', name: 'TDD - Area 18', id_city: 1, city_name: 'Area 18' },
    { id: 'x', type: 'fuel', name: 'broken' },
    null,
];
const PRICES = [
    { id: 1, id_commodity: 87, id_terminal: 416, price_buy: 1800, price_buy_avg: 1800, date_added: 1728519434, date_modified: 1796043118, commodity_name: 'Quantum Fuel', terminal_name: 'New Babbage' },
    { id: 2, id_commodity: 104, id_terminal: 416, price_buy: '500', date_added: 1728519434, date_modified: 0, commodity_name: 'Hydrogen Fuel', terminal_name: 'New Babbage' },
    { id: 3, id_commodity: 104, id_terminal: 353, price_buy: 799, date_modified: 1794852094, commodity_name: 'Hydrogen Fuel', terminal_name: 'ARC-L1' },
    // 같은 연료의 더 오래된 보고는 새 보고를 덮지 않는다.
    { id: 4, id_commodity: 104, id_terminal: 353, price_buy: 100, date_modified: 1700000000, commodity_name: 'Hydrogen Fuel', terminal_name: 'ARC-L1' },
    // 가격 0 · 모르는 연료 · 잘못된 터미널 id는 버린다. (ARC-L1의 퀀텀 연료는 그래서 "보고 없음"으로 남는다.)
    { id: 5, id_commodity: 87, id_terminal: 353, price_buy: 0, date_modified: 1794852094, commodity_name: 'Quantum Fuel' },
    { id: 6, id_commodity: 999, id_terminal: 353, price_buy: 10, date_modified: 1794852094, commodity_name: 'Coolant' },
    { id: 7, id_commodity: 87, id_terminal: 0, price_buy: 10, date_modified: 1794852094, commodity_name: 'Quantum Fuel' },
    // 터미널 목록에 없는 곳: 가격 줄의 이름만으로 싣는다 (위치 없음).
    { id: 8, id_commodity: 87, id_terminal: 900, price_buy: 2100.5, date_modified: 1794852094, commodity_name: 'Quantum Fuel', terminal_name: 'Somewhere' },
    null,
];

test('UEX fuel: 터미널마다 한 줄, 수소·퀀텀 가격과 보고 시각, 없는 값은 0이 아니라 빠진다', () => {
    assert.deepEqual(fuel.buildFuel(PRICES, TERMINALS), [
        { id: 353, name: 'ARC-L1', live: true, systemId: 68, system: 'Stanton', planetId: 4, planet: 'ArcCorp', orbitId: 326, orbit: 'ArcCorp Lagrange Point 1', stationId: 1, station: 'ARC-L1 Wide Forest Station', h: 799, hAt: 1794852094 },
        { id: 416, name: 'New Babbage', live: false, systemId: 68, system: 'Stanton', planetId: 190, planet: 'MicroTech', orbitId: 190, cityId: 4, city: 'New Babbage', q: 1800, qAt: 1796043118, h: 500, hAt: 1728519434 },
        { id: 900, name: 'Somewhere', live: true, q: 2100.5, qAt: 1794852094 },
    ]);
    // 가격이 하나도 없는 터미널은 싣지 않는다.
    assert.deepEqual(fuel.buildFuel([], TERMINALS), []);
});

test('UEX fuel: 고정된 두 경로만 키 없이 부르고, 캐시된 사본을 다시 쓰며, 방문자의 쿼리는 UEX로 가지 않는다', async () => {
    const harness = createHarness({ fuel_prices_all: PRICES, 'terminals?type=fuel': TERMINALS });
    try {
        const first = await harness.get('/api/uex/fuel');
        assert.equal(first.status, 200);
        const body = await first.json();
        assert.equal(body.status, 'ok');
        assert.equal(body.data.length, 3);
        assert.deepEqual({ source: body.meta.source, cached: body.meta.cached, ttlSeconds: body.meta.ttlSeconds }, { source: 'uex', cached: false, ttlSeconds: 21600 });
        assert.deepEqual(harness.calls.map((call) => call.url).sort(), ['https://uex.test/2.0/fuel_prices_all', 'https://uex.test/2.0/terminals?type=fuel']);
        for (const call of harness.calls) assert.deepEqual(call.init.headers, { Accept: 'application/json' });
        const again = await harness.get('/api/uex/fuel?refresh=1&type=item&id_terminal=5');
        assert.equal((await again.json()).meta.cached, true);
        assert.equal(harness.calls.length, 2);
    } finally { harness.restore(); }
});

test('UEX fuel: UEX가 안 되면 503, 형식이 바뀌어 가격이 하나도 안 나오면 502이고 캐시에 넣지 않는다', async () => {
    const down = createHarness({ fuel_prices_all: new Error('down'), 'terminals?type=fuel': TERMINALS });
    try {
        assert.equal((await down.get('/api/uex/fuel')).status, 503);
        assert.equal([...down.store.keys()].filter((key) => key.includes('/__uex-cache/derived/')).length, 0);
    } finally { down.restore(); }
    const changed = createHarness({ fuel_prices_all: [{ terminal: 'ARC-L1', price: 5 }], 'terminals?type=fuel': TERMINALS });
    try {
        assert.equal((await changed.get('/api/uex/fuel')).status, 502);
        assert.equal([...changed.store.keys()].filter((key) => key.includes('/__uex-cache/derived/')).length, 0);
    } finally { changed.restore(); }
});

test('UEX fuel: GET만 내보내고, 다른 도우미 UEX 경로와 같은 보호 목록 안에 있다', () => {
    assert.deepEqual(Object.keys(fuel).filter((key) => key.startsWith('onRequest')), ['onRequestGet']);
    for (const path of ['/api/uex/fuel', '/API/UEX/FUEL']) {
        assert.equal(isCommunityResource(path), true, path);
        assert.equal(isFleetResource(path), true, path);
    }
    assert.equal(isFleetResource('/api/uex/fuel/extra'), false);
});
