// 2026-12-03 라이브 재점검에서 고친 무역 화면(한 번 왕복 · 시세 · 여러 곳 돌기 · 무역플래너) 문제들이 되돌아오지 않게 막는 시험.
// 가격은 모두 가짜 응답이다(실제 시세 · 외부 요청 없음).
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

const HOUR = 3600;
const DAY = 86400;
const ALL = [1, 2, 4, 8, 16, 24, 32];
const PC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const MAX = { v: 1, ship: 'freelancer-max', budget: 500000, system: null, maxAgeDays: 3, time: {}, boxes: null };

function fixtures() {
    const now = Math.floor(Date.now() / 1000);
    const ago = (hours) => now - Math.round(hours * HOUR);
    return {
        terminals: [
            { id: 1, type: 'commodity', name: 'Admin - ARC-L1', nick: 'ARC-L1', code: 'ARCL1', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
            { id: 4, type: 'commodity', name: 'Admin - ARC-L4', nick: 'ARC-L4', code: 'ARCL4', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 4, station: 'ARC-L4 Faint Glen Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
            // 같은 곳(에어리어 18)의 두 거래소
            { id: 12, type: 'commodity', name: 'TDD - Trade and Development Division - Area 18', nick: 'TDD Area 18', code: 'TDA18', live: true, system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
            { id: 49, type: 'commodity', name: 'Area 18 IO Tower', nick: 'Area 18 IO Tower', code: 'A18IO', live: true, system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['freightElevator'], maxBox: 32 },
            { id: 85, type: 'commodity', name: 'Shubin Mining Facility SMCa-8', nick: 'Shubin SMCa-8', code: 'SMCA8', live: true, system: 'Stanton', planet: 'MicroTech', moon: 'Calliope', outpostId: 54, outpost: 'Shubin Mining Facility SMCa-8', flags: ['freightElevator'], maxBox: 24 },
            { id: 778, type: 'commodity', name: 'Levski', nick: 'Levski', code: 'LEVSKI', live: true, system: 'Nyx', planet: 'Delamar', city: 'Levski', flags: ['freightElevator'], maxBox: 32 },
        ],
        market: [
            { t: 1, c: 47, buy: 7000, stock: 500, sb: 5, box: ALL, at: ago(2) },
            { t: 12, c: 47, sell: 8500, box: ALL, at: ago(5) },
            { t: 49, c: 47, sell: 8300, box: ALL, at: ago(5) },
            { t: 1, c: 5, buy: 300, stock: 900, sb: 6, box: ALL, at: ago(2) },
            { t: 4, c: 5, sell: 420, box: ALL, at: ago(1) },
            { t: 85, c: 1, buy: 8000, stock: 46, sb: 2, box: [1, 2, 4, 8, 16], at: ago(30) },
            { t: 12, c: 1, sell: 10000, inv: 100, ss: 7, box: ALL, at: ago(5) },
            { t: 12, c: 70, buy: 4000, stock: 200, sb: 4, box: ALL, at: ago(4) },
            { t: 1, c: 70, sell: 5300, box: ALL, at: ago(6) },
            { t: 778, c: 5, buy: 250, stock: 400, sb: 5, box: ALL, at: ago(3) },
            { t: 778, c: 70, sell: 5600, box: ALL, at: ago(3) },
            { t: 49, c: 5, buy: 310, stock: 300, sb: 5, box: ALL, at: ago(3) },
        ],
        commodities: [
            { id: 47, name: 'Laranite', code: 'LARA', kind: 'Metal', is_illegal: 0 },
            { id: 5, name: 'Aluminum', code: 'ALUM', kind: 'Metal', is_illegal: 0 },
            { id: 1, name: 'Agricium', code: 'AGRI', kind: 'Metal', is_illegal: 0 },
            { id: 70, name: 'Stims', code: 'STIM', kind: 'Vice', is_illegal: 0 },
        ],
    };
}

async function prepare(page, { state = MAX, viewport = PC } = {}) {
    const data = fixtures();
    const meta = { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() };
    const ok = (rows) => ({ json: { status: 'ok', data: rows, meta } });
    await page.setViewportSize(viewport);
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/market**', (route) => route.fulfill(ok(data.market)));
    await page.route('**/api/uex/terminals**', (route) => route.fulfill(ok(data.terminals)));
    await page.route('**/api/uex/commodities', (route) => route.fulfill(ok(data.commodities)));
    await page.addInitScript((saved) => {
        if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', 'ko');
        if (saved && !window.localStorage.getItem('volt-helper-state-v1')) window.localStorage.setItem('volt-helper-state-v1', JSON.stringify(saved));
    }, state);
    return { data, ok };
}

const amount = (text) => Number(text.replace(/[^0-9.-]/g, ''));
const routeRows = (page) => page.locator('#routes-table tbody tr');
const sharedState = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('volt-helper-state-v1') || 'null'));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [label, viewport] of [['PC', PC], ['휴대폰', PHONE]]) {
    test(`한 번 왕복 (${label}): 굵은 숫자가 정렬 기준과 같고, 정렬 고르는 곳은 하나다`, async ({ page }) => {
        await prepare(page, { viewport });
        await gotoSection(page, '#routes');
        await expect(routeRows(page).first()).toBeVisible();

        // 돌아오는 길을 함께 계산하면 굵은 숫자도 머리글도 왕복 값이다. 순위는 그 굵은 숫자 순서다.
        await expect(page.locator('#routes-table thead th').nth(5)).toContainText('왕복 시간당 이익');
        const perHour = (await routeRows(page).evaluateAll((rows) => rows.map((row) => row.querySelectorAll('td.is-num')[2].querySelector('strong').textContent))).map(amount);
        expect(perHour.length).toBeGreaterThan(3);
        expect(perHour).toEqual([...perHour].sort((a, b) => b - a));
        await expect(routeRows(page).first().locator('.routes-legpart').first()).toContainText('가는 길');

        // 정렬 고르는 곳은 결과 바로 위 한 곳뿐이다(예전에는 좁히기 안과 표 위에 따로 있어 서로 다른 말을 했다).
        await expect(page.locator('#routes-sort')).toHaveCount(1);
        await expect(page.locator('#routes-sort')).toBeVisible();
        await expect(page.locator('.volt-sort-mobile.for-routes')).toHaveCount(0);
        const choices = await page.locator('#routes-sort option').evaluateAll((options) => options.map((option) => option.value));
        expect(new Set(choices).size).toBe(choices.length);

        await page.locator('#routes-sort').selectOption('profit');
        await expect(page.locator('#routes-table thead th').nth(3)).toHaveAttribute('aria-sort', 'descending');
        const profit = (await routeRows(page).evaluateAll((rows) => rows.map((row) => row.querySelectorAll('td.is-num')[0].querySelector('strong').textContent))).map(amount);
        expect(profit).toEqual([...profit].sort((a, b) => b - a));
        expect(await sideways(page)).toBeLessThanOrEqual(1);
    });
}

test('한 번 왕복: 좁힌 조건은 접혀 있어도 보이고, 결과가 없으면 그 자리에서 지울 수 있다', async ({ page }) => {
    await prepare(page);
    await gotoSection(page, '#routes');
    await expect(routeRows(page).first()).toBeVisible();
    const total = await routeRows(page).count();
    const filters = page.locator('details:has(#routes-filter-title)');
    if (!(await filters.evaluate((node) => node.open))) await page.locator('#routes-filter-title').click();

    // 같은 곳의 두 거래소는 이름으로 구별된다.
    const places = await page.locator('#routes-from option').allTextContents();
    expect(new Set(places).size).toBe(places.length);
    expect(places.filter((name) => name.includes('TDD Area 18'))).toHaveLength(1);
    expect(places.filter((name) => name.includes('Area 18 IO Tower'))).toHaveLength(1);

    await page.locator('#routes-good').selectOption('47');
    await expect(page.locator('#routes-filter-title .routes-filter-on')).toContainText('1개 적용');
    // 라라나이트를 팔지 않는 곳에서 출발 → 결과 없음
    await page.locator('#routes-from').selectOption('85');
    await expect(page.locator('[data-routes-empty]')).toBeVisible();
    await page.locator('#routes-filter-title').click();
    await expect(page.locator('#routes-filter-title .routes-filter-on')).toContainText('2개 적용');
    await page.locator('#routes-clear-empty').click();
    await expect(routeRows(page)).toHaveCount(total);
    await expect(page.locator('#routes-filter-title .routes-filter-on')).toHaveCount(0);
});

test('시세: "여기서 출발하는 경로"는 내 조건(행성계)을 바꾸지 않고 그 거래소에서 출발하는 경로를 연다', async ({ page }) => {
    await prepare(page);
    await gotoSection(page, '#market?t=778&tab=stations');
    await expect(page.locator('[data-market-station]')).toBeVisible();
    await page.locator('[data-k="here"]').click();
    await expect(page).toHaveURL(/#routes\?from=778$/);
    await expect(routeRows(page).first()).toBeVisible();
    expect((await sharedState(page)).system ?? null).toBeNull();
});

test('시세 · 화물선 고르기: 표가 틀 안에 들어오고 돈 칸은 하나뿐이다', async ({ page }) => {
    const { ok } = await prepare(page);
    const now = Math.floor(Date.now() / 1000);
    const names = ['MISC Hull A', 'MISC Freelancer MAX', 'RSI Constellation Mk IV Taurus', 'Drake Cutlass Black', 'Crusader C1 Spirit', 'Argo RAFT'];
    await page.route('**/api/uex/vehicle-prices', (route) => route.fulfill(ok({
        terminals: { 149: { name: 'New Deal - Teasa Spaceport - Lorville', place: 'Lorville', system: 'Stanton' }, 150: { name: 'Vantage Rentals - Lorville', place: 'Lorville', system: 'Stanton' } },
        vehicles: names.map((name, index) => ({ id: 100 + index, name, buy: [{ t: 149, price: 150000 + index * 40000, at: now - 5 * DAY }], rent: [{ t: 150, price: 20000 + index * 3000, at: now - 2 * DAY }] })),
    })));
    await gotoSection(page, '#market?tab=ships');
    const table = page.locator('[data-market-budget] table');
    await expect(table.locator('tbody tr').first()).toBeVisible();
    const fit = await page.locator('[data-market-budget] .market-tablewrap').evaluate((wrap) => wrap.querySelector('table').scrollWidth - wrap.clientWidth);
    expect(fit, '표가 틀보다 넓으면 오른쪽 칸이 잘린다').toBeLessThanOrEqual(1);
    await expect(page.locator('#market-app input[data-change="budget"]')).toHaveCount(1);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
});

test('가격 기준 고르기는 한 번 왕복 · 시세 · 여러 곳 돌기 · 무역플래너가 모두 같은 목록이다', async ({ page }) => {
    await prepare(page);
    const texts = (selector) => page.locator(`${selector} option`).allTextContents();
    await gotoSection(page, '#routes');
    await expect(routeRows(page).first()).toBeVisible();
    const routes = await texts('#routes-age');
    expect(routes).toHaveLength(6);
    await gotoSection(page, '#market');
    await expect(page.locator('#market-app [data-k="max-age"]')).toHaveCount(1);
    expect(await texts('#market-app [data-k="max-age"]')).toEqual(routes);
    await gotoSection(page, '#tours');
    await expect(page.locator('#tours-app [data-k="age"]')).toHaveCount(1);
    expect(await texts('#tours-app [data-k="age"]')).toEqual(routes);
    await gotoSection(page, '#trade-planner');
    await expect(page.locator('#journey-price-age')).toHaveCount(1);
    // 무역플래너 칸은 좁아서 '(기본)' 꼬리표만 뺀다. 고르는 값과 순서는 같다.
    expect(await texts('#journey-price-age')).toEqual(routes.map((label) => label.replace(/ \(기본\)$/, '')));
});

// ── 무역플래너 ────────────────────────────────────────────────────────────
async function planner(page, { viewport = PC, failFirst = false } = {}) {
    await prepare(page, { viewport });
    const now = Math.floor(Date.now() / 1000);
    const names = ['Gold', 'Beryl', 'Titanium'];
    let failing = failFirst;
    await page.route(/\/api\/uex\/commodities$/, (route) => {
        if (failing) { failing = false; return route.fulfill({ status: 503, json: { status: 'error' } }); }
        return route.fulfill({ json: { status: 'ok', data: names.map((name, index) => ({ id: index + 1, name, code: name.slice(0, 4).toUpperCase(), category_name: 'Metal', is_visible: 1, is_available_live: 1 })) } });
    });
    await page.route(/\/api\/uex\/commodities\/(\d+)\/prices/, (route) => {
        const id = Number(/commodities\/(\d+)/.exec(route.request().url())[1]);
        const rows = [
            // 가장 싼 곳은 4일 전 보고(가격 기준 3일보다 오래됨), 나머지는 방금 보고
            { id_terminal: 10, terminal_name: 'Old Cheap', space_station_name: 'CRU-L1', star_system_name: 'Stanton', price_buy: 90, scu_buy: 500, date_modified: now - 4 * DAY },
            ...[0, 1, 2, 3, 4].map((index) => ({ id_terminal: 20 + index, terminal_name: `Buy ${index}`, space_station_name: `ST${index}`, star_system_name: 'Stanton', price_buy: 100 + index, scu_buy: 300, date_modified: now - (index + 1) * HOUR })),
            // 실제 자료처럼 파는 곳의 수량(scu_sell)은 모두 0, 곧 '보고 없음'이다. 이것 때문에 의심스러운 상품이 되면 안 된다.
            ...[0, 1, 2, 3, 4].map((index) => ({ id_terminal: 40 + index, terminal_name: `Sell ${index}`, outpost_name: `OP${index}`, star_system_name: 'Stanton', price_sell: 180 - index, scu_sell: 0, status_sell: 1, date_modified: now - (index + 1) * HOUR })),
        ];
        // 베릴(2번)은 차익이 100배 크지만 사는 곳마다 재고가 0으로 보고됨
        if (id === 2) for (const row of rows) { if (row.price_buy) { row.price_buy *= 100; row.scu_buy = 0; } else row.price_sell *= 100; }
        return route.fulfill({ json: { status: 'ok', data: rows } });
    });
    await gotoSection(page, '#trade-planner');
}

async function pickGold(page) {
    await expect(page.locator('#uex-status')).toHaveText(/상품 3종/);
    await page.locator('#uex-commodity-search').fill('Gold');
    await page.locator('[data-commodity-id="1"]').click();
    await page.locator('#uex-refresh').click();
    await expect(page.locator('#uex-results .uex-candidate-card').first()).toBeVisible();
}

test('무역플래너: 처음 골라 주는 후보는 가격 기준 안의 보고이고, 위 요약과 아래 운송 계획이 같은 말을 한다', async ({ page }) => {
    await planner(page);
    await pickGold(page);
    const buy = page.locator('#uex-results .uex-candidate-column').first().locator('.uex-candidate-card');
    // 더 싸지만 오래된 보고는 뒤로 가고 표시가 붙는다.
    await expect(buy.first()).toContainText('Buy 0');
    await expect(buy.first()).toHaveClass(/is-selected/);
    await expect(buy.last()).toContainText('Old Cheap');
    await expect(buy.last().locator('.uex-candidate-old')).toHaveText('가격 기준보다 오래됨');
    await expect(buy.first().locator('.uex-candidate-old')).toHaveCount(0);
    await expect(buy.first()).toContainText('1시간 전');
    expect(await buy.first().evaluate((card) => (card.textContent.match(/선택됨/g) || []).length)).toBe(1);

    await page.locator('#journey-quantity').fill('8');
    const trip = page.locator('.journey-trade-result');
    await expect(trip.locator('.journey-totals')).toContainText('640');
    await expect(trip).not.toContainText('보류');

    // 오래된 후보를 직접 고르면 까닭과 할 일을 말한다("새로 조회"가 아니라 다른 후보 · 가격 기준).
    await buy.last().locator('.uex-candidate-select').click();
    await expect(trip).toContainText('가격 기준(3일)보다 오래되어');
    await expect(trip).not.toContainText('새로 조회');
    // 가격 기준을 늘리면 그 후보로 계산하고 표시도 사라진다.
    await page.locator('#journey-price-age').selectOption('7');
    await expect(trip.locator('.journey-totals')).toContainText('720');
    await expect(page.locator('#uex-results .uex-candidate-old')).toHaveCount(0);
});

test('무역플래너: 추천 카드는 이율을 단가로 계산하고, 재고가 없다고 보고된 상품은 차익이 아무리 커도 맨 뒤에 둔다', async ({ page }) => {
    await planner(page);
    await expect(page.locator('#uex-status')).toHaveText(/상품 3종/);
    await page.locator('.uex-recommend-panel').evaluate((panel) => { panel.open = true; });
    await page.locator('#uex-recommend-refresh').click();
    const cards = page.locator('#uex-recommend-results .uex-recommend-card');
    await expect(cards).toHaveCount(3);
    const beryl = cards.filter({ hasText: '베릴' });
    await expect(beryl.locator('.uex-recommend-grade')).toHaveText('주의');
    await expect(beryl).toContainText('80.0%');
    await expect(beryl).toContainText('보고된 재고0\u00a0SCU');
    await expect(cards.filter({ hasText: '수요' })).toHaveCount(0);
    // 실을 수 없는 상품은 맨 뒤로 간다.
    await expect(cards.last()).toContainText('베릴');
    await expect(cards.filter({ hasText: '티타늄' }).locator('.uex-recommend-grade')).toHaveText('추천');
});

test('무역플래너: 자금 칸은 다른 무역 화면처럼 쉼표 숫자로 고쳐 적고, 잘못 적으면 알려 주며, 빠른 단추가 있다', async ({ page }) => {
    await planner(page);
    const budget = page.locator('#journey-budget');
    await expect(budget).toHaveValue('500,000');
    await budget.fill('200만');
    await budget.blur();
    await expect(budget).toHaveValue('2,000,000');
    expect((await sharedState(page)).budget).toBe(2000000);
    await budget.fill('abc');
    await budget.blur();
    await expect(page.locator('#journey-budget-error')).toBeVisible();
    await expect(page.locator('#journey-budget-error')).toContainText('읽을 수 없는 값');
    expect((await sharedState(page)).budget).toBe(2000000);
    await page.locator('.journey-budget-quick button').first().click();
    await expect(budget).toHaveValue('2,100,000');
    await expect(page.locator('#journey-budget-error')).toBeHidden();
    // 다른 무역 화면과 같은 공용 빠른 단추(+10만 · +100만 · 제한 없음)다.
    await expect(page.locator('.journey-budget-quick button')).toHaveText(['+10만', '+100만', '제한 없음']);
    await page.locator('#journey-budget-0').click();
    await expect(budget).toHaveValue('');
    expect((await sharedState(page)).budget).toBeNull();
    await page.locator('#journey-budget-1000000').click();
    await expect(budget).toHaveValue('1,000,000');
    expect((await sharedState(page)).budget).toBe(1000000);
    await expect(page.locator('label.journey-mode')).toContainText('거래 방식');
});

test('무역플래너: 상품 목록을 못 받으면 다시 받는 단추가 있다', async ({ page }) => {
    await planner(page, { failFirst: true });
    await expect(page.locator('#uex-status')).toContainText('지금 UEX 가격을 받아 올 수 없습니다');
    await expect(page.locator('#uex-commodity-search')).toBeDisabled();
    await page.locator('#uex-commodities-retry').click();
    await expect(page.locator('#uex-status')).toHaveText(/상품 3종/);
    await expect(page.locator('#uex-commodity-search')).toBeEnabled();
    await expect(page.locator('#uex-commodities-retry')).toHaveCount(0);
});

test('무역플래너 (휴대폰): 후보는 3곳씩 먼저 보이고, 거래 위치 칩은 옆으로 잘리지 않는다', async ({ page }) => {
    await planner(page, { viewport: PHONE });
    await pickGold(page);
    const buy = page.locator('#uex-results .uex-candidate-column').first();
    await expect(buy.locator('.uex-candidate-card')).toHaveCount(3);
    await buy.locator('[data-uex-more="buy"]').click();
    await expect(buy.locator('.uex-candidate-card')).toHaveCount(6);
    await expect(buy.locator('[data-uex-more]')).toHaveCount(0);
    const clipped = await page.locator('#trade-planner .uex-loc-filter:not([hidden])').evaluateAll((rows) => rows.filter((row) => row.scrollWidth > row.clientWidth + 1).length);
    expect(clipped).toBe(0);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
});

// ── 2차(2026-12-03): 1차에서 남았던 것 ──────────────────────────────────────
const MONEY_BAD = '읽을 수 없는 값입니다. 숫자나 500k, 2m, 200만처럼 적어 주세요. 저장된 값은 바꾸지 않았습니다.';

test('돈 칸에 잘못 적으면 한 번 왕복 · 시세 · 여러 곳 돌기가 모두 같은 방식으로 알린다', async ({ page }) => {
    await prepare(page);
    const screens = [
        ['#routes', '#routes-budget', '#routes-budget-hint.is-error'],
        ['#market', '#market-app input[data-change="budget"]', '#market-app .market-fieldnote'],
        ['#tours', '#tours-budget', '#tours-app .tours-hint.is-error'],
    ];
    for (const [hash, field, note] of screens) {
        await gotoSection(page, hash);
        for (const wrong of ['abc', '-5']) {
            await page.locator(field).fill(wrong);
            await page.locator(field).press('Tab');
            // 적은 글자는 칸에 남고, 같은 안내가 나오고, 저장된 값은 그대로다.
            await expect(page.locator(note), `${hash} ${wrong}`).toHaveText(MONEY_BAD);
            await expect(page.locator(field)).toHaveValue(wrong);
            await expect(page.locator(field)).toHaveAttribute('aria-invalid', 'true');
            expect((await sharedState(page)).budget).toBe(500000);
        }
        await page.locator(field).fill('200만');
        await page.locator(field).press('Tab');
        await expect(page.locator(field)).toHaveValue('2,000,000');
        await expect(page.locator(note)).toHaveCount(0);
        await page.locator(field).fill('500000');
        await page.locator(field).press('Tab');
        await expect(page.locator(field)).toHaveValue('500,000');
    }
});

test('한 번 왕복: 가격 기준은 행성계 옆에 있고 시간 설정은 내 조건 안에 있다', async ({ page }) => {
    await prepare(page);
    await gotoSection(page, '#routes');
    await expect(routeRows(page).first()).toBeVisible();
    await expect(page.locator('.routes-context #routes-time')).toHaveCount(1);
    await expect(page.locator('#routes-options #routes-age')).toHaveCount(0);
    await expect(page.locator('.routes-context #routes-age')).toHaveCount(1);
});

test('한 번 왕복: 화물칸의 10%도 못 채우는 경로는 이익률 순서에서 맨 뒤로 가고 까닭을 적는다', async ({ page }) => {
    const { data, ok } = await prepare(page);
    const now = Math.floor(Date.now() / 1000);
    // 재고가 1 SCU뿐인 쓰레기: 이익률은 가장 높지만 120 SCU 화물칸의 1%도 못 채운다.
    const market = [...data.market, { t: 4, c: 90, buy: 5, stock: 1, sb: 1, box: ALL, at: now - 2 * HOUR }, { t: 1, c: 90, sell: 340, box: ALL, at: now - 2 * HOUR }];
    await page.route('**/api/uex/market**', (route) => route.fulfill(ok(market)));
    await page.route('**/api/uex/commodities', (route) => route.fulfill(ok([...data.commodities, { id: 90, name: 'Waste', code: 'WAST', kind: 'Waste', is_illegal: 0 }])));
    for (const viewport of [PC, PHONE]) {
        await page.setViewportSize(viewport);
        await gotoSection(page, '#routes?sort=roi');
        await expect(routeRows(page).first()).toBeVisible();
        const count = await routeRows(page).count();
        expect(count).toBeGreaterThan(1);
        await expect(routeRows(page).last()).toContainText(/쓰레기|Waste/);
        await expect(routeRows(page).first()).not.toContainText(/쓰레기|Waste/);
        await expect(page.locator('#routes-small-last')).toHaveText('화물칸의 10%도 채우지 못하는 경로 1개는 맨 뒤에 두었습니다.');
        // 기본 순서(한 번 이익)에서는 옮길 것이 없으므로 안내도 없다.
        await gotoSection(page, '#routes');
        await expect(routeRows(page).first()).toBeVisible();
        await expect(page.locator('#routes-small-last')).toHaveCount(0);
    }
});

test('한 번 왕복 (휴대폰): 경로 상세의 비교 · 다음 경로 · 계산 가정은 접혀 있다', async ({ page }) => {
    await prepare(page, { viewport: PHONE });
    await gotoSection(page, '#routes?d=1.12');
    const detail = page.locator('#routes-detail');
    await expect(detail).toBeVisible();
    const folds = detail.locator('details.routes-block');
    await expect(folds).toHaveCount(3);
    expect(await folds.evaluateAll((list) => list.filter((fold) => fold.open).length)).toBe(0);
    const closed = await detail.evaluate((node) => node.offsetHeight);
    await folds.first().locator(':scope > summary').click();
    await expect(folds.first()).toHaveAttribute('open', '');
    expect(await detail.evaluate((node) => node.offsetHeight)).toBeGreaterThan(closed);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
});

test('시세 (휴대폰): 상품 카드는 이름과 차익이 한 줄이고 한 화면에 넷은 들어온다', async ({ page }) => {
    await prepare(page, { viewport: PHONE });
    await gotoSection(page, '#market');
    const rows = page.locator('#market-app .market-table[data-sort-source="market-prices"] tbody tr');
    await expect(rows.first()).toBeVisible();
    const shape = await rows.evaluateAll((list) => list.map((row) => {
        const name = row.querySelector('th').getBoundingClientRect();
        const margin = row.children[3].getBoundingClientRect();
        return { height: Math.round(row.getBoundingClientRect().height), sameLine: Math.abs((name.top + name.bottom) / 2 - (margin.top + margin.bottom) / 2) < 12 };
    }));
    for (const row of shape) {
        expect(row.sameLine).toBe(true);
        expect(row.height).toBeLessThanOrEqual(210);
    }
    expect(await sideways(page)).toBeLessThanOrEqual(1);
});

test('무역플래너: 장소 · 상품 · 행성계는 다른 무역 화면과 같은 이름이고, 새 가격에는 붉은 띠가 없다', async ({ page }) => {
    await planner(page);
    await page.route(/\/api\/uex\/commodities\/1\/prices/, (route) => {
        const now = Math.floor(Date.now() / 1000);
        return route.fulfill({ json: { status: 'ok', data: [
            { id_terminal: 12, terminal_name: 'TDD - Trade and Development Division - Area 18', city_name: 'Area 18', planet_name: 'ArcCorp', star_system_name: 'Stanton', price_buy: 100, scu_buy: 300, date_modified: now - HOUR },
            { id_terminal: 778, terminal_name: 'Levski', city_name: 'Levski', planet_name: 'Delamar', star_system_name: 'Nyx', price_sell: 180, scu_sell: 400, date_modified: now - 2 * HOUR },
        ] } });
    });
    await expect(page.locator('.uex-live-badge')).toHaveText('UEX 이용자 보고');
    await pickGold(page);
    const columns = page.locator('#uex-results .uex-candidate-column');
    await expect(columns.first()).toContainText('구매처 후보');
    await expect(columns.last()).toContainText('판매처 후보');
    await expect(columns.first().locator('.uex-candidate-card').first()).toContainText('에어리어 18 [Area 18]');
    await expect(columns.first().locator('.uex-candidate-card').first()).toContainText('아크콥 [ArcCorp] · 스탠턴');
    await expect(columns.last().locator('.uex-candidate-card').first()).toContainText('레브스키 [Levski]');
    await expect(columns.last().locator('.uex-candidate-card').first()).toContainText('델라마르 [Delamar] · 닉스');
    await expect(columns.first().locator('.uex-candidate-card').first()).toContainText('갱신 1시간 전');
    await expect(page.locator('#uex-system-filter')).toContainText('스탠턴');
    await expect(page.locator('#uex-system-filter')).not.toContainText('Stanton');
    await expect(page.locator('#uex-commodity-search')).toHaveValue('금');
    await expect(page.locator('#uex-results .uex-stale')).toHaveCount(0);
    await expect(page.locator('#trade-planner')).not.toContainText(/매수|매도|이윤|과적/);
});

test('무역플래너: 수익표에 넣은 줄의 수량을 그 자리에서 고칠 수 있다', async ({ page }) => {
    await planner(page);
    await pickGold(page);
    await page.locator('#ledger-qty').fill('10');
    await page.locator('#ledger-add').click();
    const field = page.locator('.ledger-table [data-ledger-qty]');
    await expect(field).toHaveValue('10');
    await expect(page.locator('.ledger-total-cards')).toContainText('10 / 120 SCU');
    await field.fill('25');
    await field.press('Tab');
    await expect(page.locator('.ledger-total-cards')).toContainText('25 / 120 SCU');
    await expect(page.locator('.ledger-total-cards')).toContainText('2,000 aUEC');
    expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('volt-trade-ledger')).items[0].qty)).toBe(25);
    // 잘못 적으면 알리고 앞의 값으로 되돌린다.
    await page.locator('.ledger-table [data-ledger-qty]').fill('-3');
    await page.locator('.ledger-table [data-ledger-qty]').press('Tab');
    await expect(page.locator('#toast')).toContainText('1 이상');
    await expect(page.locator('.ledger-table [data-ledger-qty]')).toHaveValue('25');
});

test('무역플래너 (휴대폰): 후보 목록은 안쪽 스크롤 상자가 아니어서 "더 보기"가 바로 보인다', async ({ page }) => {
    await planner(page, { viewport: PHONE });
    await pickGold(page);
    const lists = await page.locator('#uex-results .uex-candidate-list').evaluateAll((nodes) => nodes.map((node) => ({ inner: node.scrollHeight - node.clientHeight, overflow: getComputedStyle(node).overflowY })));
    expect(lists.length).toBe(2);
    for (const list of lists) {
        expect(list.inner).toBeLessThanOrEqual(1);
        expect(list.overflow).toBe('visible');
    }
    await expect(page.locator('[data-uex-more="buy"]')).toBeVisible();
});

// ── 2026-12-07 화면 점검: 무역 화면 글 · 칸 정리 ─────────────────────────────
test('여러 곳 돌기 · 혼합 적재: 함선을 안 골랐으면 위의 "내 함선" 칸을 가리킨다', async ({ page }) => {
    await prepare(page, { state: { ...MAX, ship: null } });
    await gotoSection(page, '#tours');
    await expect(page.locator('#tours-app')).toContainText('먼저 위의 "내 함선"에서 함선을 고르세요.');
    await expect(page.locator('#tours-app')).not.toContainText('"내 조건"에서 함선');
});

test('한 번 왕복: 예산을 비워 두면 예산 안내가 같은 말을 두 번 하지 않는다', async ({ page }) => {
    await prepare(page, { state: { ...MAX, budget: null } });
    await gotoSection(page, '#routes');
    await expect(page.locator('#routes-budget-hint')).toHaveText('예: 500k, 2m, 200만. 비워 두면 돈으로 수량을 줄이지 않습니다.');
    await page.locator('#routes-budget').fill('200만');
    await page.locator('#routes-budget').press('Tab');
    await expect(page.locator('#routes-budget-hint')).toContainText('2,000,000');
});

test('시세 (휴대폰): 예산 칸 자리 글은 짧은 예이고, 긴 설명은 칸 아래 줄에 있다', async ({ page }) => {
    await prepare(page, { viewport: PHONE, state: { ...MAX, budget: null } });
    await gotoSection(page, '#market');
    const field = page.locator('#market-my-money');
    await expect(field).toHaveAttribute('placeholder', '예: 100만');
    await expect(page.locator('#market-my-money-hint')).toHaveText('비워 두면 돈 제한 없이 계산합니다.');
    await expect(field).toHaveAttribute('aria-describedby', 'market-my-money-hint');
    // 자리 글이 칸 안에 다 들어간다.
    const fits = await field.evaluate((input) => {
        const probe = document.createElement('span');
        const style = getComputedStyle(input);
        probe.textContent = input.placeholder; probe.style.font = style.font; probe.style.position = 'absolute'; probe.style.whiteSpace = 'nowrap';
        document.body.append(probe); const width = probe.getBoundingClientRect().width; probe.remove();
        return width <= input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });
    expect(fits).toBe(true);
});

test('시세 · 화물선 선택: 아래 화물칸 보기는 위의 "내 함선"을 따라가고, 다른 함선 보기로 적혀 있다', async ({ page }) => {
    await prepare(page);
    await gotoSection(page, '#market?tab=ships');
    const hold = page.locator('#market-app [data-k="hold-ship"]');
    await expect(hold).toHaveValue(await page.locator('#market-app [data-k="my-ship"]').inputValue());
    await expect(hold).toHaveValue('freelancer-max');
    await expect(page.locator('#market-app [data-market-hold] .market-field > span')).toHaveText('다른 함선 화물칸 보기');
    await expect(page.locator('#market-app [data-k="hold-follow"]')).toHaveCount(0);
});

test('시세 · 화물선 선택: 내 함선이 없으면 아래 칸은 "함선 선택"이고 위 칸을 고르라고 알린다', async ({ page }) => {
    await prepare(page, { state: { ...MAX, ship: null } });
    await gotoSection(page, '#market?tab=ships');
    await expect(page.locator('#market-app [data-market-hold] .market-field > span')).toHaveText('함선 선택');
    await expect(page.locator('#market-app [data-k="hold-follow"]')).toHaveText('위의 "내 함선"을 고르면 여기에도 그 함선의 화물칸이 나옵니다.');
});

test('무역플래너 (휴대폰): 가격 기준 칸의 글이 화살표 밑으로 들어가지 않는다', async ({ page }) => {
    await planner(page, { viewport: PHONE });
    const select = page.locator('#journey-price-age');
    await expect(select.locator('option:checked')).toHaveText('3일 이내');
    const room = await select.evaluate((node) => {
        const probe = document.createElement('span');
        const style = getComputedStyle(node);
        probe.textContent = node.selectedOptions[0].textContent; probe.style.font = style.font; probe.style.position = 'absolute'; probe.style.whiteSpace = 'nowrap';
        document.body.append(probe); const width = probe.getBoundingClientRect().width; probe.remove();
        return node.clientWidth - parseFloat(style.paddingLeft) - width;
    });
    // 화살표 자리(약 20px)가 남는다.
    expect(room).toBeGreaterThanOrEqual(20);
});

test('무역플래너 (휴대폰): 예산 빠른 단추 셋이 서로 겹치지 않고 예산 칸 안에 있다', async ({ page }) => {
    await planner(page, { viewport: PHONE });
    const buttons = page.locator('.journey-budget-quick button');
    await expect(buttons).toHaveText(['+10만', '+100만', '제한 없음']);
    const boxes = await buttons.evaluateAll((nodes) => nodes.map((node) => {
        const rect = node.getBoundingClientRect(); const cell = node.closest('.journey-budget-cell').getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, inside: rect.left >= cell.left - 1 && rect.right <= cell.right + 1, clipped: node.scrollWidth > node.clientWidth + 1 };
    }));
    for (const box of boxes) { expect(box.inside).toBe(true); expect(box.clipped).toBe(false); }
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
        const [a, b] = [boxes[i], boxes[j]];
        const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        expect(overlap, `${i}-${j}`).toBe(false);
    }
});
