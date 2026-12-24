/* Shared, deterministic calculations. Choices are inputs; prices and recipes come from sources. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.VOLT_JOURNEY_CALC = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
    'use strict';
    const amount = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
    const round = value => Math.round(value * 1000000) / 1000000;
    // maxAgeDays: the player's price-age cut-off in days (owner rule 2026-11-19: default 3, shared with the helper tools).
    function fresh(row, now = Date.now(), maxAgeDays = 3) {
        const at = amount(row?.date_modified);
        const limit = amount(maxAgeDays) > 0 ? Number(maxAgeDays) * 86400000 : 3 * 86400000;
        return at !== null && at > 0 && at * 1000 <= now && now - at * 1000 <= limit;
    }
    // 계산할 양(SCU)과 그 양을 정한 것. 한도는 넷뿐이다: 적은 양 · 화물칸 · 사는 곳의 보고된 재고 · 예산. 양을 비우면 실을 수 있는 만큼이다.
    // 모르는 값(null)은 한도가 아니고, 0 으로 보고된 재고는 진짜 품절이다. 파는 곳의 scu_sell 은 '받아 주는 양'이 아니라서 쓰지 않는다 (docs/uex-endpoints.md).
    // 사는 양은 무역 경로(js/trade-engine.js)처럼 1 SCU 단위로 센다. 이미 가진 상품을 팔 때는 적은 양 그대로다: 캔 광물은 12.34 SCU 처럼 남는다.
    // 무역플래너의 후보 계산(js/uex.js)도 이 식을 쓴다.
    function tradeQuantity({ capacity, quantity = null, stock = null, budget = null, price, selling = false }) {
        let scu = Math.floor(capacity), limitedBy = 'hold';
        for (const [name, limit] of [['stock', stock], ['budget', budget === null ? null : budget / price]]) {
            if (limit !== null && Math.floor(limit) < scu) { scu = Math.floor(limit); limitedBy = name; }
        }
        const wanted = quantity === null || selling ? quantity : Math.floor(quantity);
        if (wanted !== null && wanted < scu) { scu = wanted; limitedBy = 'quantity'; }
        return { quantity: scu, limitedBy };
    }
    function trade(buy, sell, choices = {}, now = Date.now()) {
        const selling = choices.mode === 'sell';
        const purchase = selling ? null : amount(buy?.price_buy), price = amount(sell?.price_sell);
        // 이미 가진 상품을 팔 때는 재고와 예산이 끼어들지 않는다.
        const capacity = amount(choices.capacity), stock = selling ? null : amount(buy?.scu_buy), budget = selling ? null : amount(choices.budget);
        const result = { status: 'unavailable', quantity: null, cost: null, revenue: null, profit: null, stock, full: Number(sell?.status_sell) === 7, capacity, budget, selling };
        if ((!selling && !(purchase > 0)) || !(price > 0)) return result;
        if (!fresh(sell, now, choices.maxAgeDays) || (!selling && !fresh(buy, now, choices.maxAgeDays))) return { ...result, status: 'stale' };
        // 빈 예산은 '제한 없음', 빈 양은 '실을 수 있는 만큼'이다. 적었는데 읽을 수 없는 값은 빈칸이 아니므로 계산하지 않는다.
        const unreadable = value => value !== null && value !== undefined && value !== '' && amount(value) === null;
        if (unreadable(choices.quantity) || (!selling && unreadable(choices.budget))) return { ...result, status: 'unreadable' };
        if (!(capacity > 0)) return { ...result, status: 'hold' };
        const { quantity, limitedBy } = tradeQuantity({ capacity, quantity: amount(choices.quantity), stock, budget, price: purchase, selling });
        const cut = limitedBy === 'quantity' && quantity !== amount(choices.quantity); // 적은 양의 소수점 아래를 뺐다
        const cost = selling ? null : round(quantity * purchase), revenue = round(quantity * price);
        return { ...result, status: 'ok', quantity, limitedBy, cut, cost, revenue, profit: selling ? null : round(revenue - cost), reportAt: Math.min(Number(sell.date_modified), selling ? Infinity : Number(buy.date_modified)) };
    }
    // 이번 운송 계획(js/journey-ui.js)과 VOLT AI 검토(functions/_shared/ai-journey.js)가 같은 말을 하도록 함께 쓰는 문장 [한국어, 영어].
    // 무역 경로(js/routes.js)의 whyStock · whyBudget · destFull · destUnknown 과 같은 말이다. format 은 숫자를 그 화면의 꼴로 적는 함수, others 는 이 상품을 파는 다른 곳이 'shown' 보이는지 · 'hidden' 필터에 가려졌는지 · 'none' 자료에 없는지다.
    // 여기서는 상자 크기를 맞춰 보지 않으므로 무역 경로의 '화물칸이 꽉 찰 만큼 실었습니다'(whyHold)는 쓰지 않는다: 큰 상자만 파는 곳에서는 덜 실리거나 못 싣는다.
    function tradeNotes(result, format, others = 'shown') {
        const scu = value => `${format(value)}\u00a0SCU`, n = scu(result.quantity), none = result.quantity === 0;
        const why = {
            stock: none ? {
                none: ['이 구매처는 품절로 보고되었습니다. 이 상품을 파는 다른 곳은 자료에 없습니다.', 'This buy place is reported sold out. The data lists no other place that sells this commodity.'],
                hidden: ['이 구매처는 품절로 보고되었습니다. 이 상품을 파는 다른 곳은 지금 고른 필터에 가려져 있습니다.', 'This buy place is reported sold out. Your filters hide the other places that sell this commodity.'],
                shown: ['이 구매처는 품절로 보고되었습니다. 다른 구매처를 골라 주세요.', 'This buy place is reported sold out. Choose another one.'],
            }[others]
                : [`보고된 재고가 ${n}뿐이라 그만큼만 삽니다.`, `Reported stock is only ${n}, so that is all you buy.`],
            budget: none ? ['예산이 1\u00a0SCU 값보다 적어 살 수 없습니다.', 'Your budget does not cover 1\u00a0SCU.']
                : [`예산으로 ${n}까지 매입할 수 있습니다.`, `Your budget covers up to ${n}.`],
            hold: result.selling ? ['화물칸 크기만큼 잡은 양입니다.', 'Planned for the full hold.']
                : ['화물칸 크기만큼 잡은 양입니다. 이 구매처의 상자 크기에 따라 덜 실리거나 못 실을 수 있습니다.', 'Planned for the full hold. The box sizes sold here may let you load less, or nothing.'],
            quantity: result.selling ? null : result.cut ? [`사는 양은 1\u00a0SCU 단위라 '운송할 양' 칸의 소수점 아래는 빼고 ${n}로 계산했습니다. 칸을 비우면 화물칸 크기·재고·예산에 맞춰 계산합니다.`, `Planned for ${n}: you buy whole SCU, so decimals in the quantity field are dropped. Clear it to plan by hold size, stock and budget.`]
                : [`'운송할 양' 칸의 ${n}로 계산했습니다. 칸을 비우면 화물칸 크기·재고·예산에 맞춰 계산합니다.`, `Planned for the ${n} in the quantity field. Clear it to plan by hold size, stock and budget.`],
        }[result.limitedBy] || null;
        const reports = result.selling ? ['UEX 시세 제보', 'UEX price reports']
            : result.stock === null ? ['UEX 시세·재고 제보 · 재고 보고 없음', 'UEX price/stock reports · stock not reported']
                : [`UEX 시세·재고 제보 · 보고된 재고 ${scu(result.stock)}`, `UEX price/stock reports · reported stock ${scu(result.stock)}`];
        return {
            why,
            full: result.full ? ['이 판매처는 가득 찼다고 보고되었습니다. 다 못 팔 수 있습니다.', 'This sell place is reported full. You may not be able to sell everything.'] : null,
            source: [`${reports[0]}. 판매처가 몇 SCU까지 받아 주는지는 자료에 없습니다. 실제 거래 가능량을 보장하지 않습니다.`, `${reports[1]}. How many SCU the sell place will take is not in the data. Availability is not guaranteed.`],
        };
    }
    function materials(catalog, choices) {
        const totals = new Map(), missing = [], recipes = [];
        if (catalog?.source !== 'game-files' || !catalog.gameVersion) return { materials: [], recipes, missing: choices.map(row => row.id), seconds: null };
        let seconds = 0, durationKnown = true;
        for (const row of choices) {
            const recipe = Object.hasOwn(catalog.recipes || {}, row.id) ? catalog.recipes[row.id] : null;
            if (!recipe || recipe.tier !== 0 || !Number.isInteger(row.count) || row.count < 1 || row.count > 100) { missing.push(row.id); continue; }
            recipes.push({ id: row.id, count: row.count });
            if (amount(recipe.s) === null) durationKnown = false;
            else seconds += recipe.s * row.count;
            for (const [field, unit] of [['m', 'SCU'], ['p', 'pieces']]) {
                for (const [id, value] of recipe[field] || []) {
                    if (amount(value) === null) { missing.push(row.id); continue; }
                    const key = `${id}:${unit}`, previous = totals.get(key);
                    totals.set(key, { id, unit, amount: round((previous?.amount || 0) + value * row.count) });
                }
            }
        }
        return { materials: [...totals.values()], recipes, missing: [...new Set(missing)], seconds: durationKnown && !missing.length ? seconds : null };
    }
    function mineralLocations(data, mineralId) {
        if (data?.source !== 'game-files') return [];
        return data.locations.filter(place => place.groups.some(group => group.rocks.some(rock => rock.minerals.some(part => part.id === mineralId))));
    }
    return { amount, fresh, tradeQuantity, trade, tradeNotes, materials, mineralLocations };
});
