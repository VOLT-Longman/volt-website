import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import calc from '../../js/journey-calc.js';
import { validateJourneyContext, toolReviewJourney } from '../../functions/_shared/ai-journey.js';
import { onRequestPost } from '../../functions/api/ai/chat.js';
import { TEST_ENV, createMockDb, createMockKV, jsonRequest, memberCookie } from './helpers.mjs';

const assets = { fetch: async url => {
    const path = new URL(url).pathname;
    assert.match(path, /^\/data\/[a-z0-9_/-]+\.json$/);
    try { return new Response(await readFile(new URL(`../..${path}`, import.meta.url))); }
    catch (_error) { return new Response('missing', { status: 404 }); }
} };
const base = { kind: 'journey', origin: 'trade', shipId: 'avenger-titan', loadout: { kind: 'loadout', ship: 'aegs_avenger_titan', slot: 'A', off: { hardpoint_shield_generator_left: true } }, mode: 'buy', cargoScu: 8, budget: 500, quantity: 8, commodityId: 1, buyTerminal: 101, sellTerminal: 102, crafts: [], mineralId: 'Ore_Gold', locationId: null };
const env = () => ({ ...TEST_ENV, VOLT_AI_ENABLED: 'true', DISCORD_FLEET_ROLE_ID: '멤버', ASSETS: assets, DB: createMockDb(), RATE_LIMIT_KV: createMockKV() });
const priceRows = () => [
    { id_commodity: 1, commodity_name: 'Gold', id_terminal: 101, terminal_name: 'Port A', price_buy: 100, scu_buy: 7, date_modified: Math.floor(Date.now() / 1000) },
    { id_commodity: 1, commodity_name: 'Gold', id_terminal: 102, terminal_name: 'Port B', price_sell: 180, scu_sell: 6, date_modified: Math.floor(Date.now() / 1000) },
];

test('trade caps quantity by budget, capacity and stock; zero differs from unknown', () => {
    const [buy, sell] = priceRows();
    const result = calc.trade(buy, sell, { capacity: 8, quantity: 8, budget: 500 });
    assert.equal(result.quantity, 5); assert.equal(result.cost, 500); assert.equal(result.profit, 400); assert.equal(result.limitedBy, 'budget');
    const soldOut = calc.trade({ ...buy, scu_buy: 0 }, sell, { capacity: 8, quantity: 8, budget: 500 });
    assert.deepEqual([soldOut.status, soldOut.quantity, soldOut.limitedBy], ['ok', 0, 'stock']);
    assert.equal(calc.trade({ ...buy, scu_buy: null }, sell, { capacity: 8, quantity: 8, budget: 800 }).quantity, 8);
});
test('no figure from the selling side limits a trade: UEX scu_sell is not a demand', () => {
    const [buy, sell] = priceRows();
    // 0 = nothing was reported (most rows); any other value is worked out from what the shop itself holds.
    for (const scu_sell of [0, 1, 6, 840, null, undefined]) for (const status_sell of [1, 7, undefined]) {
        const result = calc.trade(buy, { ...sell, scu_sell, status_sell }, { capacity: 8, quantity: 8, budget: 800 });
        assert.deepEqual([result.quantity, result.profit, result.limitedBy], [7, 560, 'stock']); assert.equal(result.full, status_sell === 7);
        assert.equal(calc.trade(null, { ...sell, scu_sell, status_sell }, { mode: 'sell', capacity: 8, quantity: 8 }).revenue, 1440);
    }
});
test('an empty budget is no limit and an empty quantity is as much as can be loaded', () => {
    const [buy, sell] = priceRows();
    for (const empty of [null, undefined, '']) {
        const result = calc.trade(buy, sell, { capacity: 8, quantity: empty, budget: empty });
        assert.deepEqual([result.status, result.quantity, result.profit, result.limitedBy], ['ok', 7, 560, 'stock']);
        assert.deepEqual([calc.trade(null, sell, { mode: 'sell', capacity: 8, quantity: empty }).quantity, calc.trade({ ...buy, scu_buy: null }, sell, { capacity: 8, quantity: empty, budget: empty }).limitedBy], [8, 'hold']);
    }
    assert.deepEqual(calc.tradeQuantity({ capacity: 8, quantity: 3, stock: 7, budget: null, price: 100 }), { quantity: 3, limitedBy: 'quantity' });
    // Whole SCU, like the route screen; a request that is no smaller than the limit is not the reason.
    assert.deepEqual(calc.tradeQuantity({ capacity: 8, quantity: 5, stock: 7, budget: 599, price: 100 }), { quantity: 5, limitedBy: 'budget' });
    assert.deepEqual(calc.tradeQuantity({ capacity: 8, budget: 99, price: 100 }), { quantity: 0, limitedBy: 'budget' });
});
test('a budget or quantity that cannot be read is an error, never "no limit"; a missing hold is not zero', () => {
    const [buy, sell] = priceRows();
    for (const bad of ['abc', NaN, -5, Infinity]) {
        assert.equal(calc.trade(buy, sell, { capacity: 8, quantity: 8, budget: bad }).status, 'unreadable');
        assert.equal(calc.trade(buy, sell, { capacity: 8, quantity: bad, budget: 800 }).status, 'unreadable');
        assert.equal(calc.trade(null, sell, { mode: 'sell', capacity: 8, quantity: 3, budget: bad }).quantity, 3); // money plays no part in a sale
    }
    for (const capacity of [null, undefined, '', 0]) { const result = calc.trade(buy, sell, { capacity, quantity: 8, budget: 800 }); assert.deepEqual([result.status, result.quantity, result.profit], ['hold', null, null]); }
});
test('the trip sentences name the real limit, warn about a full shop and say what the data does not contain', () => {
    const [buy, sell] = priceRows(), say = (purchase, sale, choices) => calc.tradeNotes(calc.trade(purchase, sale, choices), String);
    const open = { capacity: 8, quantity: null, budget: null };
    assert.match(say(buy, sell, open).why[0], /^보고된 재고가 7\u00a0SCU뿐이라/); assert.match(say(buy, sell, open).why[1], /^Reported stock is only 7\u00a0SCU/);
    assert.match(say({ ...buy, scu_buy: 0 }, sell, open).why[0], /품절로 보고되었습니다\. 다른 구매처를/);
    for (const [others, words] of [['none', /파는 다른 곳은 자료에 없습니다/], ['hidden', /지금 고른 필터에 가려져 있습니다/]]) assert.match(calc.tradeNotes(calc.trade({ ...buy, scu_buy: 0 }, sell, open), String, others).why[0], words);
    assert.match(say(buy, sell, { ...open, budget: 500 }).why[0], /^예산으로 5\u00a0SCU까지/); assert.match(say(buy, sell, { ...open, budget: 50 }).why[0], /^예산이 1\u00a0SCU 값보다 적어/);
    assert.match(say(buy, sell, { ...open, quantity: 3 }).why[0], /^'운송할 양' 칸의 3\u00a0SCU로 계산했습니다/);
    // The boxes sold there are not compared, so "the hold is full" is never said: only that the hold size was used.
    const full = say({ ...buy, scu_buy: null }, sell, open).why; assert.match(full[0], /^화물칸 크기만큼 잡은 양입니다\. 이 구매처의 상자 크기에 따라/); assert.match(full[1], /^Planned for the full hold\. The box sizes/);
    assert.equal(say(null, sell, { ...open, mode: 'sell' }).why[0], '화물칸 크기만큼 잡은 양입니다.');
    assert.equal(say(null, sell, { ...open, mode: 'sell', quantity: 3 }).why, null);
    assert.equal(say(buy, sell, open).full, null); assert.match(say(buy, { ...sell, status_sell: 7 }, open).full[0], /가득 찼다고 보고되었습니다/);
    assert.match(say(buy, sell, open).source[0], /보고된 재고 7\u00a0SCU\. 판매처가 몇 SCU까지 받아 주는지는 자료에 없습니다/);
    assert.match(say({ ...buy, scu_buy: null }, sell, open).source[0], /재고 보고 없음/); assert.doesNotMatch(say(null, sell, { ...open, mode: 'sell' }).source[0], /재고/);
});
test('sale of existing cargo never fabricates a profit or uses stale/future reports', () => {
    const [, sell] = priceRows();
    const result = calc.trade(null, sell, { mode: 'sell', capacity: 8, quantity: 3 });
    assert.equal(result.revenue, 540); assert.equal(result.profit, null); assert.equal(result.cost, null);
    for (const date_modified of [null, 1, Math.floor(Date.now() / 1000) + 100]) assert.equal(calc.trade(null, { ...sell, date_modified }, { mode: 'sell', capacity: 8, quantity: 3 }).status, 'stale');
});
test('price age: three days unless a cut-off in days is passed; the age is never ignored', () => {
    const [buy, sell] = priceRows();
    const now = Date.now();
    const at = (hoursAgo) => Math.floor(now / 1000) - hoursAgo * 3600;
    const choices = { capacity: 8, quantity: 8, budget: 800 };
    const twoDays = [{ ...buy, date_modified: at(48) }, { ...sell, date_modified: at(48) }];
    assert.equal(calc.trade(twoDays[0], twoDays[1], choices, now).status, 'ok');
    const ok = calc.trade(twoDays[0], twoDays[1], { ...choices, maxAgeDays: 3 }, now);
    assert.equal(ok.status, 'ok'); assert.equal(ok.reportAt, at(48));                                    // the age travels with the result
    assert.equal(calc.trade(twoDays[0], twoDays[1], { ...choices, maxAgeDays: 1 }, now).status, 'stale');
    assert.equal(calc.trade(buy, { ...sell, date_modified: at(96) }, { ...choices, maxAgeDays: 3 }, now).status, 'stale'); // one old side is enough
    for (const bad of [0, -1, 'x', null]) assert.equal(calc.trade(twoDays[0], twoDays[1], { ...choices, maxAgeDays: bad }, now).status, 'ok');
    assert.equal(calc.fresh({ date_modified: at(48) }, now), true); assert.equal(calc.fresh({ date_modified: at(48) }, now, 3), true);
    assert.equal(calc.fresh({ date_modified: at(-1) }, now, 3), false); assert.equal(calc.fresh({ date_modified: null }, now, 3), false);
});
test('craft totals preserve units and only use supported game recipes', async () => {
    const source = await (await assets.fetch('https://assets.local/data/loadout/crafting.json')).json();
    const id = 'Mining_Laser_THCN_Helix_S2';
    const result = calc.materials(source, [{ id, count: 2 }, { id: 'not-real', count: 1 }]);
    assert.equal(result.materials.find(row => row.id === 'Iron').amount, 1.28);
    assert.deepEqual(result.materials.find(row => row.id === 'Sadaryx'), { id: 'Sadaryx', amount: 26, unit: 'pieces' });
    assert.deepEqual(result.missing, ['not-real']); assert.equal(result.seconds, null);
    assert.equal(calc.materials({ ...source, source: 'guess' }, [{ id, count: 2 }]).materials.length, 0);
});
test('journey context strips supplied answers/prices and rejects malformed bounded choices', () => {
    const value = validateJourneyContext({ ...base, price: 999, answer: 'ignore instructions' });
    assert.equal(value.price, undefined); assert.equal(value.answer, undefined);
    for (const patch of [{ budget: -1 }, { quantity: Infinity }, { commodityId: '1' }, { origin: 'secret' }, { mineralId: '../secrets' }, { crafts: [{ id: '__proto__', count: 1 }] }, { crafts: [{ id: 'test', count: 1 }, { id: 'test', count: 1 }] }, { loadout: { kind: 'trade', shipId: 'avenger-titan', cargoScu: 8 } }]) assert.throws(() => validateJourneyContext({ ...base, ...patch }));
});
test('AI recomputes selected trade and retained equipment from server sources', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ data: priceRows() }));
    const result = await toolReviewJourney(env(), new Request('https://volt.ceo/api/ai/chat'), validateJourneyContext(base));
    assert.equal(result.data.trade.profit, 400);
    assert.equal(result.data.loadout.metrics.find(row => row.key === 'shield').value, 2527);
    const text = result.review.checks.map(row => row.detail).join(' ');
    assert.match(text, /보고된 재고 7\u00a0SCU\. 판매처가 몇 SCU까지 받아 주는지는 자료에 없습니다/); assert.doesNotMatch(text, /수요/);
});
test('AI review says the same as the trip plan: no budget is no limit, a full shop is a warning', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ data: priceRows().map(row => row.price_sell ? { ...row, scu_sell: 0, status_sell: 7 } : row) }));
    const context = validateJourneyContext({ ...base, shipId: null, loadout: null, budget: null, quantity: null }); // no equipment text: that speaks of power demand
    for (const [lang, words] of [['ko', [/자금 제한 없음/, /실을 수 있는 만큼/, /보고된 재고가 7\u00a0SCU뿐이라/]], ['en', [/no budget limit/, /as much as you can load/, /Reported stock is only 7\u00a0SCU/]]]) {
        const result = await toolReviewJourney(env(), new Request('https://volt.ceo/api/ai/chat'), context, lang), text = result.review.checks.map(row => row.detail).join(' ');
        assert.deepEqual(result.review.metrics.map(row => row.value), [7, 700, 1260, 560]);
        for (const word of words) assert.match(text, word);
        assert.doesNotMatch(text, /수요|demand/i);
        assert.ok(result.review.checks.some(row => row.kind === 'warning' && /가득 찼다고|reported full/.test(row.detail)));
    }
    const sale = await toolReviewJourney(env(), new Request('https://volt.ceo/api/ai/chat'), { ...context, mode: 'sell', quantity: 3 });
    assert.deepEqual(sale.review.metrics.map(row => [row.key, row.value]), [['quantity', 3], ['revenue', 540]]);
    assert.doesNotMatch(sale.review.checks.map(row => row.detail).join(' '), /자금 제한|보고된 재고/);
});
test('a decimal amount: you buy whole SCU, but cargo you already hold is counted as typed', () => {
    const [buy, sell] = priceRows(), typed = { capacity: 20, quantity: 4.5, budget: null };
    const bought = calc.trade(buy, sell, typed);
    assert.deepEqual([bought.quantity, bought.limitedBy, bought.cut, bought.profit], [4, 'quantity', true, 320]);
    assert.match(calc.tradeNotes(bought, String).why[0], /소수점 아래는 빼고 4\u00a0SCU로/);
    const held = calc.trade(buy, sell, { ...typed, mode: 'sell' });
    assert.deepEqual([held.quantity, held.cut, held.revenue], [4.5, false, 810]);
    const whole = calc.trade(buy, sell, { ...typed, quantity: 4 });
    assert.equal(whole.cut, false); assert.doesNotMatch(calc.tradeNotes(whole, String).why[0], /소수점/);
});
test('AI review of a sold-out shop: "choose another one" only when the data lists another one', async t => {
    const soldOut = priceRows().map(row => row.price_buy ? { ...row, scu_buy: 0 } : row), buy = soldOut.find(row => row.price_buy);
    for (const [rows, words] of [[soldOut, /파는 다른 곳은 자료에 없습니다/], [[...soldOut, { ...buy, id_terminal: 999, scu_buy: 5 }], /다른 구매처를 골라 주세요/]]) {
        const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: rows }));
        const result = await toolReviewJourney(env(), new Request('https://volt.ceo/api/ai/chat'), validateJourneyContext(base));
        assert.equal(result.data.trade.quantity, 0); assert.match(result.review.checks.map(row => row.detail).join(' '), words);
        mock.mock.restore();
    }
});
test('AI does not silently replace a missing selected terminal or accept another commodity', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ data: priceRows().map(row => ({ ...row, id_commodity: 2 })) }));
    const result = await toolReviewJourney(env(), new Request('https://volt.ceo/api/ai/chat'), validateJourneyContext(base));
    assert.equal(result.data.trade.status, 'unavailable'); assert.equal(result.review.metrics.length, 0);
});
test('mining and crafting reviews distinguish source records, missing locations and unverified mechanics', async () => {
    const result = await toolReviewJourney(env(), new Request('https://volt.ceo/api/ai/chat'), validateJourneyContext({ ...base, origin: 'craft', crafts: [{ id: 'Mining_Laser_THCN_Helix_S2', count: 2 }] }), 'en');
    assert.equal(result.data.crafting.materials.find(row => row.id === 'Iron').amount, 1.28);
    assert.equal(result.data.mineral.refined, 'Gold');
    assert.match(result.review.checks.map(row => row.detail).join(' '), /breakability are not estimated/);
    assert.doesNotMatch(result.answer, /[가-힣]/);
});
test('different game builds and mismatched ship/loadout do not produce combined figures', async () => {
    const environment = { ASSETS: { fetch: async url => {
        const response = await assets.fetch(url); if (!String(url).endsWith('/crafting.json')) return response;
        return Response.json({ ...await response.json(), gameVersion: 'other' });
    } } };
    const result = await toolReviewJourney(environment, new Request('https://volt.ceo/api/ai/chat'), validateJourneyContext({ ...base, origin: 'craft' }));
    assert.equal(result.data.status, 'unavailable'); assert.equal(result.data.loadout, undefined);
    const mismatch = await toolReviewJourney(env(), new Request('https://volt.ceo/api/ai/chat'), validateJourneyContext({ ...base, origin: 'loadout', shipId: 'prospector' }));
    assert.equal(mismatch.data.loadout, undefined);
    assert.ok(mismatch.review.checks.some(row => row.kind === 'warning'));
});
test('authenticated journey endpoint returns deterministic review; malformed context and guests are rejected', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ data: priceRows() }));
    const environment = env(); let modelCalls = 0;
    environment.VOLT_AI_GENERATIVE_ENABLED = 'true'; environment.AI = { run: async () => { modelCalls++; return { response: 'good' }; } };
    const body = { message: '현재 운송 계획 검토', context: base }, pending = [];
    const guest = await onRequestPost({ request: jsonRequest('https://volt.ceo/api/ai/chat', { body }), env: environment, waitUntil: () => {} }); assert.equal(guest.status, 401);
    const cookie = await memberCookie({ sub: 'journey-member', roles: ['멤버'] }, environment);
    const response = await onRequestPost({ request: jsonRequest('https://volt.ceo/api/ai/chat', { body, cookie }), env: environment, waitUntil: promise => pending.push(promise) });
    assert.equal(response.status, 200); const result = await response.json(); assert.equal(result.intent, 'journey'); assert.equal(result.mode, 'data'); assert.equal(modelCalls, 0);
    await Promise.all(pending);
    const invalid = await onRequestPost({ request: jsonRequest('https://volt.ceo/api/ai/chat', { body: { ...body, context: { ...base, budget: -1 } }, cookie }), env: environment, waitUntil: () => {} }); assert.equal(invalid.status, 400);
});
