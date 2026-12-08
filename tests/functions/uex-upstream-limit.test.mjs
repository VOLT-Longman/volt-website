import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequestGet as locationPrices } from '../../functions/api/uex/location-prices.js';
import { onRequestGet as loadoutPrices } from '../../functions/api/uex/loadout-prices.js';
import { onRequestGet as shipPrices } from '../../functions/api/uex/ship-prices.js';
import { UEX_UPSTREAM_PER_CALLER, UEX_UPSTREAM_PER_MINUTE } from '../../functions/_shared/uex-proxy.js';
import { TEST_ENV } from './helpers.mjs';
import { createSqliteDb } from './sqlite-d1.mjs';

function harness(env) {
    const original = { fetch: globalThis.fetch, caches: globalThis.caches };
    const store = new Map();
    const pending = [];
    let upstreamCalls = 0;
    let seq = 0;
    globalThis.fetch = async () => {
        upstreamCalls += 1;
        return new Response(JSON.stringify({ status: 'ok', data: [{ id: 1, uuid: 'a', id_item: 1, price_buy: 10 }] }), { headers: { 'Content-Type': 'application/json' } });
    };
    globalThis.caches = { default: {
        async match(request) { return store.get(request.url)?.clone() || null; },
        async put(request, response) { store.set(request.url, response); },
    } };
    return {
        calls: () => upstreamCalls,
        // ip를 주지 않으면 요청마다 다른 접속 주소로 본다(사이트 전체 한도 시험용).
        context: (url, ip) => ({ request: new Request(url, { headers: { 'CF-Connecting-IP': ip || `198.51.${Math.floor(seq / 250)}.${(seq++ % 250) + 1}` } }), env, waitUntil(promise) { pending.push(promise); } }),
        store,
        async settle() { await Promise.all(pending.splice(0)); },
        async restore() { await Promise.all(pending); globalThis.fetch = original.fetch; globalThis.caches = original.caches; },
    };
}

test('UEX 원본 호출은 분당 한도까지만 하고, 넘으면 429와 재시도 안내를 준다', async () => {
    const h = harness({ ...TEST_ENV, DB: createSqliteDb(), UEX_API_BASE_URL: 'https://uex.test/2.0' });
    try {
        for (let id = 1; id <= UEX_UPSTREAM_PER_MINUTE; id += 1) {
            const response = await locationPrices(h.context(`https://volt.test/api/uex/location-prices?field=id_terminal&id=${id}`));
            assert.equal(response.status, 200, `id ${id}`);
        }
        await h.settle();
        assert.equal(h.calls(), UEX_UPSTREAM_PER_MINUTE);

        const blocked = await locationPrices(h.context('https://volt.test/api/uex/location-prices?field=id_terminal&id=99999'));
        assert.equal(blocked.status, 429);
        assert.equal(blocked.headers.get('Retry-After'), '60');
        assert.equal(blocked.headers.get('Cache-Control'), 'no-store');
        assert.equal(h.calls(), UEX_UPSTREAM_PER_MINUTE, '한도를 넘으면 원본을 부르지 않는다');

        // 이미 받아 둔 응답은 한도와 무관하게 계속 준다.
        const cached = await locationPrices(h.context('https://volt.test/api/uex/location-prices?field=id_terminal&id=1'));
        assert.equal(cached.status, 200);
        assert.equal((await cached.json()).meta.cached, true);

        // 새로 고침을 눌러도 한도 중에는 가지고 있던 응답을 준다.
        const stale = await locationPrices(h.context('https://volt.test/api/uex/location-prices?field=id_terminal&id=1&refresh=1'));
        assert.equal(stale.status, 200);

        const loadout = await loadoutPrices(h.context('https://volt.test/api/uex/loadout-prices?category=19'));
        assert.equal(loadout.status, 429);
        assert.equal(h.calls(), UEX_UPSTREAM_PER_MINUTE);
    } finally { await h.restore(); }
});

test('한도 기록 저장소가 없어도 시세 조회는 막히지 않는다', async () => {
    const h = harness({ UEX_API_BASE_URL: 'https://uex.test/2.0' });
    try {
        const response = await loadoutPrices(h.context('https://volt.test/api/uex/loadout-prices?category=19'));
        assert.equal(response.status, 200);
        assert.equal(h.calls(), 2);
    } finally { await h.restore(); }
});

test('한도 중에도 묶음 표(부품 가격)는 받아 둔 사본을 주고, 사본이 없는 표는 429를 준다', async () => {
    const h = harness({ ...TEST_ENV, DB: createSqliteDb(), UEX_API_BASE_URL: 'https://uex.test/2.0' });
    try {
        const first = await loadoutPrices(h.context('https://volt.test/api/uex/loadout-prices?category=19'));
        assert.equal(first.status, 200);
        await h.settle();
        const before = h.calls();
        for (let id = 1; h.calls() < UEX_UPSTREAM_PER_MINUTE; id += 1) {
            await locationPrices(h.context(`https://volt.test/api/uex/location-prices?field=id_terminal&id=${id}`));
        }
        await h.settle();
        assert.equal(before, 2);

        const again = await loadoutPrices(h.context('https://volt.test/api/uex/loadout-prices?category=19&refresh=1'));
        assert.equal(again.status, 200, '받아 둔 사본은 한도와 무관하다');

        const ships = await shipPrices(h.context('https://volt.test/api/uex/ship-prices'));
        assert.equal(ships.status, 429);
        assert.equal(ships.headers.get('Retry-After'), '60');
        assert.equal(h.calls(), UEX_UPSTREAM_PER_MINUTE);
    } finally { await h.restore(); }
});

test('한 접속 주소는 자기 몫까지만 원본을 부르고, 다른 방문자는 계속 받는다', async () => {
    const h = harness({ ...TEST_ENV, DB: createSqliteDb(), UEX_API_BASE_URL: 'https://uex.test/2.0' });
    try {
        for (let id = 1; id <= UEX_UPSTREAM_PER_CALLER; id += 1) {
            const response = await locationPrices(h.context(`https://volt.test/api/uex/location-prices?field=id_terminal&id=${id}`, '203.0.113.7'));
            assert.equal(response.status, 200, `id ${id}`);
        }
        const blocked = await locationPrices(h.context('https://volt.test/api/uex/location-prices?field=id_terminal&id=5000', '203.0.113.7'));
        assert.equal(blocked.status, 429);
        assert.equal(h.calls(), UEX_UPSTREAM_PER_CALLER);
        const other = await locationPrices(h.context('https://volt.test/api/uex/location-prices?field=id_terminal&id=5000', '203.0.113.8'));
        assert.equal(other.status, 200, '다른 주소는 막히지 않는다');
    } finally { await h.restore(); }
});

test('한도 중 새로 고침은 1분 넘은 사본도 그대로 주고 원본을 부르지 않는다', async () => {
    const h = harness({ ...TEST_ENV, DB: createSqliteDb(), UEX_API_BASE_URL: 'https://uex.test/2.0' });
    try {
        await locationPrices(h.context('https://volt.test/api/uex/location-prices?field=id_terminal&id=1'));
        await loadoutPrices(h.context('https://volt.test/api/uex/loadout-prices?category=19'));
        await h.settle();
        // 받아 둔 사본을 2분 전 것으로 바꾼다(1분 하한을 지나 새로 고침이 원본을 부르려 하게).
        for (const [url, response] of [...h.store]) {
            if (url.includes('/failed/') || url.includes('derived-state')) continue;
            const body = await response.clone().json();
            if (!body?.meta?.fetchedAt) continue;
            body.meta.fetchedAt = new Date(Date.now() - 120000).toISOString();
            h.store.set(url, new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
        }
        for (let id = 100; h.calls() < UEX_UPSTREAM_PER_MINUTE; id += 1) {
            await locationPrices(h.context(`https://volt.test/api/uex/location-prices?field=id_terminal&id=${id}`));
        }
        await h.settle();
        const before = h.calls();
        const plain = await locationPrices(h.context('https://volt.test/api/uex/location-prices?field=id_terminal&id=1&refresh=1'));
        assert.equal(plain.status, 200);
        assert.equal((await plain.json()).meta.cached, true);
        const derived = await loadoutPrices(h.context('https://volt.test/api/uex/loadout-prices?category=19&refresh=1'));
        assert.equal(derived.status, 200);
        assert.equal((await derived.json()).meta.cached, true);
        assert.equal(h.calls(), before, '원본을 부르지 않았다');
    } finally { await h.restore(); }
});
