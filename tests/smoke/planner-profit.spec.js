// 무역플래너의 수량과 이익(2026-12-25 고침). 한 가격표를 무역 경로와 무역플래너가 함께 받는다(실제 시세 · 외부 요청 없음).
//   · 파는 곳의 UEX 수량(scu_sell)은 거의 언제나 0 = '보고 없음'이다. 이것으로 거래를 0 으로 만들지 않는다.
//   · 예산을 비우면 제한이 없다. 처음 골라 주는 곳은 실제로 쓸 수 있는 곳이다. 한 화면의 이익은 하나다.
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

const HOUR = 3600;
const ALL = [1, 2, 4, 8, 16, 24, 32];
const LARANITE = 47;
const GOLD = 35;
const PLACES = [
    { id: 1, name: 'Admin - ARC-L1', nick: 'ARC-L1', code: 'ARCL1', system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    { id: 2, name: 'Admin - ARC-L2', nick: 'ARC-L2', code: 'ARCL2', system: 'Stanton', planet: 'ArcCorp', stationId: 2, station: 'ARC-L2 Lively Pathway Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    { id: 3, name: 'Admin - ARC-L3', nick: 'ARC-L3', code: 'ARCL3', system: 'Stanton', planet: 'ArcCorp', stationId: 3, station: 'ARC-L3 Modern Express Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    { id: 4, name: 'Admin - ARC-L4', nick: 'ARC-L4', code: 'ARCL4', system: 'Stanton', planet: 'ArcCorp', stationId: 4, station: 'ARC-L4 Faint Glen Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    { id: 12, name: 'TDD - Area 18', nick: 'TDD Area 18', code: 'TDA18', system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    { id: 49, name: 'Area 18 IO Tower', nick: 'Area 18 IO Tower', code: 'A18IO', system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['freightElevator'], maxBox: 32 },
    { id: 85, name: 'Shubin Mining Facility SMCa-8', nick: 'Shubin SMCa-8', code: 'SMCA8', system: 'Stanton', planet: 'MicroTech', moon: 'Calliope', outpostId: 54, outpost: 'Shubin Mining Facility SMCa-8', flags: ['freightElevator'], maxBox: 32 },
    { id: 778, name: 'Levski', nick: 'Levski', code: 'LEVSKI', system: 'Nyx', planet: 'Delamar', city: 'Levski', flags: ['freightElevator'], maxBox: 32 },
].map((place) => ({ type: 'commodity', live: true, ...place }));
// 라라나이트. 큰 배: ARC-L1 이 가장 많이 번다(500 × 1,500). 작은 배: 더 싼 ARC-L4 가 낫다(재고 12).
const table = (now) => [
    { t: 1, buy: 7000, stock: 500, sb: 5, at: now - 2 * HOUR },
    { t: 4, buy: 6900, stock: 12, sb: 2, at: now - 3 * HOUR },
    { t: 778, buy: 6500, stock: 0, sb: 1, at: now - HOUR },         // 가장 싸지만 품절
    { t: 85, buy: 6000, stock: 900, sb: 6, at: now - 120 * HOUR },  // 더 싸지만 5일 전 보고
    { t: 12, sell: 8500, at: now - 5 * HOUR },                      // 받아 주는 양 보고 없음
    { t: 49, sell: 8800, inv: 100, ss: 7, at: now - 5 * HOUR },     // 더 비싸지만 가득 찼다고 보고됨
].map((row) => ({ c: LARANITE, box: ALL, ...row }));

// 두 번째 상품 금: 100 에 사서 180 에 판다(ARC-L4 는 120). 사는 곳의 재고 보고가 없다.
const gold = (now) => [{ t: 1, buy: 100, at: now - 2 * HOUR }, { t: 4, buy: 120, at: now - 2 * HOUR }, { t: 12, sell: 180, at: now - 2 * HOUR }].map((row) => ({ c: GOLD, box: ALL, ...row }));

async function open(page, { ship = 'c2-hercules', budget = null, hash = '#trade-planner', change = (rows) => rows, ledger = null } = {}) {
    const rows = change(table(Math.floor(Date.now() / 1000)));
    const meta = { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date().toISOString() };
    const answer = (url, data) => page.route(url, (route) => route.fulfill({ json: { status: 'ok', data, meta } }));
    await mockApi(page, { fleet: true });
    await answer('**/api/uex/market**', rows);
    await answer('**/api/uex/terminals**', PLACES);
    await answer('**/api/uex/commodities', [['Laranite', LARANITE, 'LARA'], ['Gold', GOLD, 'GOLD']].map(([name, id, code]) => ({ id, name, code, kind: 'Metal', is_visible: 1, is_available_live: 1, is_illegal: 0 })));
    for (const [id, name, list] of [[LARANITE, 'Laranite', rows], [GOLD, 'Gold', gold(Math.floor(Date.now() / 1000))]]) await answer(`**/api/uex/commodities/${id}/prices*`, list.map((row) => {
        const place = PLACES.find((item) => item.id === row.t);
        return { id_commodity: row.c, commodity_name: name, id_terminal: row.t, terminal_name: place.name, star_system_name: place.system, planet_name: place.planet, moon_name: place.moon, city_name: place.city, space_station_name: place.station, outpost_name: place.outpost,
            price_buy: row.buy || 0, scu_buy: row.stock ?? (row.buy ? null : 0), price_sell: row.sell || 0, scu_sell_stock: row.inv || 0, scu_sell: row.inv ? Math.round(row.inv * 7 / row.ss) : 0, status_sell: row.sell ? row.ss || 1 : 0, date_modified: row.at };
    }));
    await page.addInitScript(([state, saved]) => {
        localStorage.setItem('volt-lang', localStorage.getItem('volt-lang') || 'ko');
        if (!localStorage.getItem('volt-helper-state-v1')) localStorage.setItem('volt-helper-state-v1', JSON.stringify(state));
        if (saved && !localStorage.getItem('volt-trade-ledger')) localStorage.setItem('volt-trade-ledger', JSON.stringify(saved));
    }, [{ v: 1, ship, budget, system: null, maxAgeDays: 3, time: {}, boxes: null }, ledger]);
    await gotoSection(page, hash);
}
async function pick(page, name = 'Laranite') {
    await page.locator('#uex-commodity-search').fill(name);
    await page.locator(`[data-commodity-id="${name === 'Gold' ? GOLD : LARANITE}"]`).click();
    await page.locator('#uex-refresh').click();
    await expect(cards(page, 'buy').first()).toBeVisible();
}
const cards = (page, side) => page.locator('#uex-results .uex-candidate-column').nth(side === 'buy' ? 0 : 1).locator('.uex-candidate-card');
const trip = (page) => page.locator('.journey-trade-result');
// 부드럽게 넘어가던 화면이 멈추고 그것이 창 안에 보일 때까지 기다린 뒤 그 자리(y).
const stands = async (page, selector) => {
    let last = NaN;
    await expect.poll(async () => { const box = await page.locator(selector).boundingBox(), still = box.y === last && box.y >= 0 && box.y + box.height <= page.viewportSize().height; last = box.y; return still; }, { intervals: [250] }).toBe(true);
    return last;
};
const changeShip = async (page, name, id) => {
    await page.locator('#logistics-ship-search').fill(name);
    await page.locator(`#logistics-ship-results [data-planner-ship-id="${id}"]`).click();
};
// 한 화면의 네 금액과 자동 수량. 숨은 요약 카드도 같은 값이어야 한다.
const figures = (page) => page.evaluate(() => {
    const text = (selector) => document.querySelector(selector)?.textContent || '';
    const money = (value) => Number((/-?[\d,]+/.exec(value) || ['NaN'])[0].replace(/,/g, ''));
    const plan = [...document.querySelectorAll('.journey-totals dd')].map((node) => money(node.textContent));
    return { scu: plan[0], plan: plan[3], bar: money(text('#planner-quick-profit strong')), panel: money(text('#profit-selected-profit')), card: money(text('.uex-summary-card:last-child strong')), ledger: document.querySelector('#ledger-qty').value };
});
const same = (page, scu, profit) => expect.poll(() => figures(page)).toEqual({ scu, plan: profit, bar: profit, panel: profit, card: profit, ledger: String(scu) });

for (const [label, budget, scu, profit] of [['예산 없이', null, 500, 750000], ['예산 200만', 2000000, 285, 427500]]) {
    test(`무역 경로에서 보낸 거래는 무역플래너에서도 같은 양 · 같은 이익이다 (${label})`, async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await open(page, { budget, hash: '#routes?from=1&to=12' });
        const send = page.locator('#routes-detail [data-act="planner"]').first();
        await expect(send).toHaveAttribute('data-quantity', String(scu));
        await expect(page.locator('#routes-detail')).toContainText(profit.toLocaleString('en-US'));
        await send.click();
        await expect(page.locator('#trade-planner')).toHaveClass(/active/);
        await same(page, scu, profit);
        // 넘겨받은 두 곳은 직접 고른 곳이다. 배를 바꿔도 남고(자동이라면 8 SCU 에는 더 싼 ARC-L4 를 고른다) 양만 화물칸에 맞춘다.
        await expect(cards(page, 'buy').filter({ hasText: 'ARC-L1' })).toHaveClass(/is-selected/);
        await changeShip(page, 'titan', 'avenger-titan');
        await same(page, 8, 12000);
        await expect(cards(page, 'buy').filter({ hasText: 'ARC-L1' })).toHaveClass(/is-selected/);
        await expect(cards(page, 'buy').first()).toContainText('ARC-L4');
        expect(errors).toEqual([]);
    });
}

test('예산을 비운 방문자도 바로 계산을 보고, 예산을 적거나 지우면 모든 금액이 함께 바뀐다', async ({ page }) => {
    await open(page);
    await pick(page);
    await same(page, 500, 750000);
    await expect(trip(page)).toContainText('보고된 재고가 500 SCU뿐이라 그만큼만 삽니다');
    await expect(trip(page)).toContainText('예산을 정하지 않아');
    await expect(trip(page)).toContainText('판매처가 몇 SCU까지 받아 주는지는 자료에 없습니다');
    await page.locator('#journey-budget').fill('200만');
    await same(page, 285, 427500);
    await expect(trip(page)).toContainText('예산으로 285 SCU까지 매입할 수 있습니다');
    await expect(trip(page)).not.toContainText('예산을 정하지 않아');
    // 읽을 수 없는 예산은 '제한 없음'이 아니다: 알려 주고, 다른 것을 바꿔도 앞의 예산으로 계산한다.
    await page.locator('#journey-budget').fill('abc');
    await page.locator('#journey-budget').blur();
    await expect(page.locator('#journey-budget-error')).toBeVisible();
    await page.locator('#journey-price-age').selectOption('1');
    await expect(page.locator('#journey-budget-error')).toBeVisible();
    await expect(page.locator('#journey-budget')).toHaveValue('abc');
    await same(page, 285, 427500);
    // 계획이 나온 뒤 '제한 없음'을 눌러도 계획이 사라지지 않는다.
    await page.locator('#journey-budget-0').click();
    await same(page, 500, 750000);
    await expect(page.locator('#journey-budget-error')).toBeHidden();
    // 1 SCU 도 못 사는 예산은 까닭을 말한다.
    await page.locator('#journey-budget').fill('5000');
    await same(page, 0, 0);
    await expect(trip(page)).toContainText('예산이 1 SCU 값보다 적어 살 수 없습니다');
    await expect(page.locator('#profit-selection-status')).toHaveText('예산 부족');
});

test('처음 골라 주는 곳은 실제로 버는 곳이고 1번 카드다. 자동으로 고른 곳은 배를 바꾸면 다시 고르고, 누른 곳은 남는다', async ({ page }) => {
    await open(page);
    await pick(page);
    const order = async () => (await cards(page, 'buy').allTextContents()).map((text) => /ARC-L1|ARC-L4|Levski|SMCa-8/.exec(text)[0]);
    expect(await order()).toEqual(['ARC-L1', 'ARC-L4', 'Levski', 'SMCa-8']);
    await expect(cards(page, 'buy').first()).toHaveClass(/is-selected/);
    await expect(cards(page, 'buy').nth(2).locator('.uex-candidate-old')).toHaveText('품절로 보고됨');
    await expect(cards(page, 'buy').nth(3).locator('.uex-candidate-old')).toHaveText('가격 기준보다 오래됨');
    // 파는 쪽: 더 비싸지만 가득 찬 곳은 뒤로 간다. 수량은 0 이 아니라 자료가 없다고 적는다.
    await expect(cards(page, 'sell').first()).toContainText('TDD - Area 18');
    await expect(cards(page, 'sell').first()).toContainText('받아 주는 양: 자료에 없음');
    await expect(cards(page, 'sell').last().locator('.uex-candidate-old')).toHaveText('가득 찼다고 보고됨');
    await expect(page.locator('#trade-planner')).not.toContainText('수요');

    await changeShip(page, 'titan', 'avenger-titan');
    await same(page, 8, 12800);
    expect(await order()).toEqual(['ARC-L4', 'ARC-L1', 'Levski', 'SMCa-8']);
    await expect(cards(page, 'buy').first()).toHaveClass(/is-selected/);

    // 품절인 곳을 일부러 누르면 그대로 두고, 왜 0 인지 말한다.
    await cards(page, 'buy').filter({ hasText: 'Levski' }).locator('.uex-candidate-select').click();
    await same(page, 0, 0);
    await expect(trip(page)).toContainText('이 구매처는 품절로 보고되었습니다. 다른 구매처를 골라 주세요.');
    await expect(page.locator('#profit-selection-status')).toHaveText('품절로 보고됨');
    await changeShip(page, 'C2 Hercules', 'c2-hercules');
    await expect(cards(page, 'buy').filter({ hasText: 'Levski' })).toHaveClass(/is-selected/);
    // 새로고침 뒤에도 누른 곳은 남고, 자동이던 판매처는 다시 고른다.
    await page.reload();
    await expect(cards(page, 'buy').filter({ hasText: 'Levski' })).toHaveClass(/is-selected/);
    await expect(cards(page, 'sell').first()).toHaveClass(/is-selected/);
    // 거른 뒤에도 누른 곳은 목록에 남는다.
    await page.locator('#uex-system-chips [data-uex-system="Stanton"]').click();
    await expect(cards(page, 'buy').filter({ hasText: 'Levski' })).toHaveClass(/is-selected/);
});

test('가득 찬 판매처를 누르면 다 못 팔 수 있다고 알리고, 수량은 줄이지 않는다', async ({ page }) => {
    await open(page);
    await pick(page);
    await expect(trip(page)).not.toContainText('가득 찼다고');
    await cards(page, 'sell').filter({ hasText: 'IO Tower' }).locator('.uex-candidate-select').click();
    await same(page, 500, 900000);
    await expect(trip(page).locator('.journey-note.is-warning')).toHaveText('이 판매처는 가득 찼다고 보고되었습니다. 다 못 팔 수 있습니다.');
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(trip(page)).toContainText('This sell place is reported full.');
    await expect(trip(page)).toContainText('No budget set');
    await expect(page.locator('#trade-planner')).not.toContainText(/demand/i);
    await same(page, 500, 900000);
});

test('이미 가진 상품을 팔 때는 재고와 예산이 끼어들지 않고, 양을 비우면 화물칸만큼이다', async ({ page }) => {
    await open(page, { budget: 5000 });
    await pick(page);
    await same(page, 0, 0);
    await page.locator('#journey-trade-mode').selectOption('sell');
    await expect(page.locator('.journey-totals')).toContainText('696 SCU');
    await expect(page.locator('.journey-totals')).toContainText('5,916,000 aUEC');
    await expect(page.locator('.journey-totals')).not.toContainText('매매 차익');
    // 후보 목록도 판매 금액만 적는다: 사는 값은 이번 거래와 관계가 없다.
    await expect(page.locator('#uex-results')).toContainText('계산 수량 696 SCU 기준 예상 판매 금액: 5,916,000 aUEC');
    await expect(page.locator('#uex-results')).not.toContainText('필요 구매 자금');
    await expect(page.locator('.profit-selection-profit')).toContainText('판매 금액');
    await expect(page.locator('#profit-selected-profit')).toHaveText('5,916,000 aUEC');
    await page.locator('#journey-quantity').fill('20');
    await expect(page.locator('#profit-selected-profit')).toHaveText('170,000 aUEC');
    // 읽을 수 없는 양은 '최대'가 아니다.
    await page.locator('#journey-quantity').fill('-5');
    await expect(page.locator('#journey-quantity-error')).toBeVisible();
    await expect(page.locator('.journey-totals')).toContainText('20 SCU');
    await page.locator('#journey-quantity').fill('');
    await expect(page.locator('#journey-quantity-error')).toBeHidden();
    await expect(page.locator('.journey-totals')).toContainText('696 SCU');
});

test('함선을 고르지 않으면 0 이 아니라 SCU당 값을 보여 주고 할 일을 말한다', async ({ page }) => {
    await open(page, { ship: null });
    await page.locator('#logistics-cargo').fill('');
    await pick(page);
    await expect(trip(page)).toContainText('운송 함선을 고르거나 화물량(SCU)을 입력하세요');
    await expect(page.locator('.journey-totals')).toHaveCount(0);
    for (const place of ['#planner-quick-profit strong', '#profit-selected-profit', '.uex-summary-card:last-child strong']) await expect(page.locator(place)).toHaveText('1,600 aUEC / SCU'); // 화물칸을 모르면 가장 싼 곳부터
    await expect(page.locator('#ledger-qty')).toHaveValue('');
});

test('재고보다 많이 적으면 막대 · 선택 요약 · 저장한 줄이 그렇다고 말하고, 예전 판이 저장한 표도 그대로 열린다', async ({ page }) => {
    const old = { version: 1, items: [{ id: 'old', commodity: 'Gold', buyLoc: 'Port A', buyPrice: 100, sellLoc: 'Port B', sellPrice: 180, qty: 5 }] };
    await open(page, { ledger: old });
    await expect(page.locator('.ledger-table tbody tr')).toHaveCount(1);
    await expect(page.locator('.ledger-table tbody tr td small', { hasText: '재고' })).toHaveCount(0);
    await pick(page);
    await expect(page.locator('#ledger-qty')).toHaveValue('500');
    await page.locator('#ledger-qty').fill('600');
    for (const place of ['#planner-quick-profit small', '#profit-selected-profit-detail']) await expect(page.locator(place)).toContainText('재고 500 SCU보다 많음 · 이론 수익');
    await expect(page.locator('#profit-selected-profit')).toHaveText('900,000 aUEC');
    await expect(page.locator('.journey-totals')).toContainText('500 SCU'); // 계획은 살 수 있는 양 그대로다
    await page.locator('#ledger-add').click();
    const added = page.locator('.ledger-table tbody tr').nth(1);
    await expect(added).toContainText('재고 500 SCU보다 많음');
    const warning = await page.evaluate(() => { const probe = document.body.appendChild(document.createElement('i')); probe.style.color = 'var(--warning)'; const color = getComputedStyle(probe).color; probe.remove(); return color; });
    await expect(added.locator('.ledger-over-stock')).toHaveCSS('color', warning);
    await expect(page.locator('#ledger-qty')).toHaveValue(''); // 같은 거래를 또 담지 않게 비워 둔다
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('volt-trade-ledger')));
    expect(stored.version).toBe(1);
    expect(stored.items.map((item) => item.stock)).toEqual([undefined, 500]);
    await page.reload();
    await expect(page.locator('.ledger-table tbody tr')).toHaveCount(2);
    await expect(added).toContainText('재고 500 SCU보다 많음');
    // 재고 안으로 줄이면 표시가 사라진다.
    await added.locator('[data-ledger-qty]').fill('400');
    await added.locator('[data-ledger-qty]').press('Enter');
    await expect(page.locator('.ledger-table tbody tr').nth(1)).not.toContainText('보다 많음');
});

test('휴대폰: 처음 고른 곳이 1번 카드이고, 글이 옆으로 넘치지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await pick(page);
    await expect(cards(page, 'buy')).toHaveCount(3);
    await expect(cards(page, 'buy').first()).toHaveClass(/is-selected/);
    await expect(cards(page, 'buy').first()).toContainText('ARC-L1');
    await same(page, 500, 750000);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // 좁은 휴대폰에서도 '3,500,000 aUEC' 가 단위 한가운데서 끊기지 않는다.
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await page.locator('.journey-totals dd').evaluateAll((list) => list.map((node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getClientRects().length; }))).toEqual([1, 1, 1, 1]);
});

test('휴대폰: 넘겨받은 곳이 뒤 순위여도 목록을 다 펼치지 않고, 앞의 세 곳과 고른 곳을 제 순위로 보여 준다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const at = Math.floor(Date.now() / 1000) - 2 * HOUR;
    const more = [{ t: 2, buy: 7100, stock: 400 }, { t: 3, buy: 7200, stock: 300 }].map((row) => ({ c: LARANITE, box: ALL, sb: 5, at, ...row }));
    const dear = (row) => (row.t === 4 ? { ...row, buy: 7300, stock: 300 } : row); // 넘겨받을 곳: 300 SCU 를 사는 네 곳 가운데 가장 비싸다
    await open(page, { hash: '#routes?from=4&to=12', change: (rows) => [...rows.map(dear), ...more] });
    await page.locator('#routes-detail [data-act="planner"]').first().click();
    await same(page, 300, 360000);
    const ranks = () => cards(page, 'buy').evaluateAll((list) => list.map((card) => [/^\s*(\d+)\./.exec(card.innerText)?.[1], card.classList.contains('is-selected')]));
    expect(await ranks()).toEqual([['1', false], ['2', false], ['3', false], ['4', true]]);
    await expect(cards(page, 'buy').nth(3)).toContainText('ARC-L4');
    await page.locator('#uex-results [data-uex-more="buy"]').click();
    expect(await ranks()).toEqual([['1', false], ['2', false], ['3', false], ['4', true], ['5', false], ['6', false]]);
    await expect(page.locator('#uex-results [data-uex-more="buy"]')).toHaveCount(0);
});

// ── 검토에서 나온 것(2026-12-25): 앞 거래에서 남은 양이 다음 거래의 조용한 한도가 되던 문제 ──────────────
const recommend = async (page) => {
    await page.locator('.uex-recommend-panel').evaluate((panel) => { panel.open = true; });
    await page.locator('#uex-recommend-refresh').click();
    await expect(page.locator('.uex-recommend-card')).toHaveCount(2);
};
const card = (page, name) => page.locator('.uex-recommend-card', { hasText: name });

test('무역 경로가 보낸 양은 그 상품에만 쓰고, 직접 적은 양은 다른 상품을 골라도 남는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await open(page, { hash: '#routes?from=1&to=12' });
    await page.locator('#routes-detail [data-act="planner"]').first().click();
    await same(page, 500, 750000);
    await expect(page.locator('#journey-quantity')).toHaveValue('500');
    await page.reload(); // 새로고침 뒤에도 보낸 양은 그 상품의 것이다
    await same(page, 500, 750000);
    await pick(page, 'Gold');
    await expect(page.locator('#journey-quantity')).toHaveValue('');
    await same(page, 696, 55680);
    await expect(trip(page)).toContainText('화물칸 크기만큼 잡은 양입니다. 이 구매처의 상자 크기에 따라');
    await page.locator('#journey-quantity').fill('20');
    await same(page, 20, 1600);
    await pick(page);
    await expect(page.locator('#journey-quantity')).toHaveValue('20');
    await same(page, 20, 30000);
    await expect(trip(page)).toContainText("'운송할 양' 칸의 20 SCU로 계산했습니다");
    expect(errors).toEqual([]);
});

test('추천 카드는 누른 뒤의 계획과 같은 양 · 같은 이익이고, 함선이나 예산을 바꾸면 카드도 바뀐다', async ({ page }) => {
    await open(page);
    await pick(page);
    await page.locator('#journey-quantity').fill('20');
    await page.locator('#journey-trade-mode').selectOption('sell');
    await recommend(page);
    await expect(card(page, '금')).toContainText('696 SCU 기준 예상 수익55,680 aUEC');
    await card(page, '금').getByRole('button').click(); // 앞 거래의 20 SCU 와 '이미 가진 상품 판매'를 물려받지 않는다
    await expect(page.locator('#journey-trade-mode')).toHaveValue('buy');
    await same(page, 696, 55680);
    await expect(card(page, '라라나이트')).toContainText('500 SCU 기준 예상 수익750,000 aUEC');
    await page.locator('#journey-budget').fill('200만');
    await expect(card(page, '라라나이트')).toContainText('285 SCU 기준 예상 수익427,500 aUEC');
    await changeShip(page, 'titan', 'avenger-titan');
    await expect(card(page, '금')).toContainText('8 SCU 기준 예상 수익640 aUEC');
    await expect(card(page, '라라나이트')).toContainText('8 SCU 기준 예상 수익12,800 aUEC');
    await card(page, '라라나이트').getByRole('button').click();
    await same(page, 8, 12800);
});

test('적은 양을 적으면 그 양을 가장 싸게 살 수 있는 곳을 고른다', async ({ page }) => {
    await open(page);
    await pick(page);
    await expect(cards(page, 'buy').first()).toContainText('ARC-L1');
    await page.locator('#journey-quantity').fill('10'); // ARC-L4 는 재고가 12 뿐이지만 10 은 살 수 있고 더 싸다
    await expect(cards(page, 'buy').first()).toContainText('ARC-L4');
    await same(page, 10, 16000);
    await page.locator('#journey-quantity').fill('');
    await expect(cards(page, 'buy').first()).toContainText('ARC-L1');
    await same(page, 500, 750000);
});

test('표의 수량 칸에 적은 수는 다른 상품 · 보낸 거래 · 입력 초기화 뒤에 남지 않는다', async ({ page }) => {
    await open(page);
    await pick(page);
    await page.locator('#ledger-qty').fill('5');
    await expect(page.locator('#profit-selected-profit')).toHaveText('7,500 aUEC');
    await pick(page, 'Gold');
    await same(page, 696, 55680);
    await page.locator('#ledger-qty').fill('5');
    await page.evaluate(() => { location.hash = '#routes?from=1&to=12'; });
    await page.locator('#routes-detail [data-act="planner"]').first().click();
    await same(page, 500, 750000);
    await page.locator('#ledger-qty').fill('5');
    await page.locator('#planner-reset').click();
    await expect(page.locator('#journey-quantity')).toHaveValue('');
    await changeShip(page, 'titan', 'avenger-titan');
    await expect(page.locator('#ledger-qty')).toHaveValue('8');
    await expect(page.locator('.journey-totals dd').first()).toHaveText('8 SCU');
});

test('함선 없이 화물칸 크기만 적은 경로를 보내도 같은 양 · 같은 이익이 나온다', async ({ page }) => {
    await open(page, { ship: null, hash: '#routes' });
    await page.locator('#routes-quick-scu').fill('100');
    await page.locator('#routes-quick-scu').press('Enter');
    await page.evaluate(() => { location.hash = '#routes?from=1&to=12'; });
    const send = page.locator('#routes-detail [data-act="planner"]').first();
    await expect(send).toHaveAttribute('data-quantity', '100');
    await send.click();
    await expect(page.locator('#logistics-cargo')).toHaveValue('100');
    await same(page, 100, 150000);
    // 크기를 바꿔 다시 보내면 그 크기로 온다: 앞에 보낸 경로의 크기로 잘리지 않는다.
    for (const [hold, profit] of [[300, 450000], [50, 75000]]) {
        await page.evaluate(() => { location.hash = '#routes'; });
        await page.locator('#routes-quick-scu').fill(String(hold));
        await page.locator('#routes-quick-scu').press('Enter');
        await page.evaluate(() => { location.hash = '#routes?from=1&to=12'; });
        await expect(send).toHaveAttribute('data-quantity', String(hold));
        await send.click();
        await expect(page.locator('#logistics-cargo')).toHaveValue(String(hold));
        await same(page, hold, profit);
    }
});

test('플래너에 화물칸 크기를 작게 적어 두었어도 보낸 경로는 그 경로의 양 그대로다', async ({ page }) => {
    await open(page);
    const hold = page.locator('#logistics-cargo'), send = async () => {
        await page.evaluate(() => { location.hash = '#routes?from=1&to=12'; });
        await page.locator('#routes-detail [data-act="planner"]').first().click();
        await same(page, 500, 750000);
    };
    await expect(hold).toHaveValue('696'); // 함선의 화물칸이 들어온 뒤에 적는다
    await hold.fill('46');
    await send();
    await expect(hold).toHaveValue('696'); // 경로가 쓴 화물칸
    // 보낸 양이 들어가면 적어 둔 크기를 바꾸지 않는다.
    await hold.fill('600');
    await send();
    await expect(hold).toHaveValue('600');
});

test('다른 무역 화면에서 바꾼 가격 기준이 플래너의 칸에도 보이고, 미뤄 둔 수량은 칸을 떠날 때 들어간다', async ({ page }) => {
    await open(page);
    await pick(page);
    await page.evaluate(() => window.VOLT_TRADE_ENGINE.state.set({ maxAgeDays: 7 }));
    await expect(page.locator('#journey-price-age')).toHaveValue('7');
    await page.evaluate(() => window.VOLT_TRADE_ENGINE.state.set({ maxAgeDays: 9 })); // 목록에 없는 기간도 빈칸이 되지 않는다
    await expect(page.locator('#journey-price-age option:checked')).toHaveText('9일 이내');
    // 5일 전 보고(6,000 · 재고 900)도 이제 기준 안이다: 696 × 2,500
    await same(page, 696, 1740000);
    await page.locator('#ledger-qty').focus();
    await page.evaluate(() => window.VOLT_TRADE_ENGINE.state.set({ maxAgeDays: 3 }));
    await expect(page.locator('.journey-totals dd').first()).toHaveText('500 SCU');
    await expect(page.locator('#ledger-qty')).toHaveValue('696'); // 커서가 있는 칸은 건드리지 않는다
    await page.locator('#ledger-qty').blur();
    await same(page, 500, 750000);
});

// 예산 +10만에 누른 가게(ARC-L1)가 1번에서 4번 카드로 밀려 카드가 셋에서 넷이 된다.
const SHUFFLE = (rows) => { const now = rows[0].at; return [...rows.filter((row) => row.t !== 4 && row.t !== 778 && row.t !== 85), ...[[2, 6900, 20], [3, 6500, 15], [4, 6950, 18]].map(([t, buy, stock]) => ({ c: LARANITE, box: ALL, t, buy, stock, sb: 3, at: now }))]; };

test('휴대폰: 예산을 바꿔 가게 카드 수가 달라져도 누르던 단추는 손가락 밑에 그대로 있다', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ko-KR', serviceWorkers: 'block' });
    const page = await context.newPage();
    await open(page, { change: SHUFFLE });
    await pick(page);
    await cards(page, 'buy').first().locator('.uex-candidate-select').tap(); // 1번을 직접 골라 둔다
    const plus = page.locator('.journey-budget-quick button').first(), budget = page.locator('#journey-budget');
    await plus.scrollIntoViewIfNeeded();
    const at = await plus.boundingBox(), x = at.x + at.width / 2, y = at.y + at.height / 2;
    const still = async () => expect(Math.abs((await plus.boundingBox()).y - at.y)).toBeLessThanOrEqual(1);
    await page.touchscreen.tap(x, y);
    await expect(budget).toHaveValue('100,000');
    await expect(cards(page, 'buy')).toHaveCount(4);
    await still();
    await page.touchscreen.tap(x, y);
    await expect(budget).toHaveValue('200,000');
    await expect(cards(page, 'buy')).toHaveCount(3);
    await still();
    // 아이폰은 누른 단추에 초점을 주지 않는다. 그래도 계획은 제자리에 있다.
    await page.evaluate(() => { document.activeElement.blur(); });
    await budget.evaluate((input) => { input.value = '100000'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect(cards(page, 'buy')).toHaveCount(4);
    await still();
    await context.close();
});

test('가게를 고르거나 예산을 적어도 목록 위치와 초점은 그대로다', async ({ page }) => {
    await open(page);
    await pick(page);
    const list = page.locator('#uex-results .uex-candidate-list').first(), last = cards(page, 'buy').last().locator('.uex-candidate-select');
    await list.evaluate((node) => { node.style.maxHeight = '180px'; }); // 네 곳으로도 목록이 스크롤되게 한다
    await page.addStyleTag({ content: '#uex-results .uex-candidate-list { max-height: 180px !important; overflow-y: auto !important; }' });
    await last.focus();
    const scrolled = await list.evaluate((node) => { node.scrollTop = node.scrollHeight; return node.scrollTop; });
    expect(scrolled).toBeGreaterThan(50);
    await last.press('Enter');
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(last).toBeFocused();
    expect(await list.evaluate((node) => node.scrollTop)).toBe(scrolled);
    await page.locator('#journey-budget').fill('300000');
    await expect(page.locator('#journey-budget')).toBeFocused();
    expect(await list.evaluate((node) => node.scrollTop)).toBe(scrolled);
});

for (const [name, side] of [['파는 상점이 없는', 'buy'], ['사 주는 곳이 없는', 'sell']]) test(`${name} 상품은 총액을 적지 않는다: 필요 자금 0 이나 매출 0 이 아니라 자료에 없는 것이다`, async ({ page }) => {
    await open(page, { change: (rows) => rows.filter((row) => !(side in row)) });
    await page.locator('#uex-commodity-search').fill('Laranite');
    await page.locator(`[data-commodity-id="${LARANITE}"]`).click();
    await page.locator('#uex-refresh').click();
    await expect(cards(page, side === 'buy' ? 'sell' : 'buy').first()).toBeVisible();
    await expect(page.locator('.uex-summary-card:last-child strong')).toHaveText('자료에 없음');
    for (const word of ['필요 자금', '필요 구매 자금', '예상 매출', '예상 판매 금액', '계산 수량']) await expect(page.locator('#uex-results')).not.toContainText(word);
    await expect(trip(page)).toContainText('사는 값 또는 파는 값 자료가 없습니다.');
});

test('살 수 없을 때 막대의 단추와 안내는 그 까닭을 고칠 곳으로 보낸다: 품절 · 예산 부족', async ({ page }) => {
    await open(page);
    await pick(page);
    const bar = page.locator('#planner-quick-profit button'), toast = page.locator('#toast.visible');
    // 품절인 곳: 다른 구매처로 보낸다.
    await cards(page, 'buy').nth(2).locator('.uex-candidate-select').click();
    await expect(trip(page).locator('.journey-note.is-warning')).toHaveText('이 구매처는 품절로 보고되었습니다. 다른 구매처를 골라 주세요.');
    await expect(bar).toHaveText('다른 구매처 보기');
    await page.locator('#ledger-add').click();
    await expect(toast).toContainText('이 구매처는 품절로 보고되어 담을 양이 0\u00a0SCU입니다.');
    await bar.click();
    await expect(cards(page, 'buy').first().locator('.uex-candidate-select')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(bar).toHaveText('표에 추가');
    // 예산이 1 SCU 값보다 적다: 예산 칸으로 보낸다.
    await page.locator('#journey-budget').fill('5000');
    await expect(trip(page).locator('.journey-note.is-warning')).toHaveText('예산이 1\u00a0SCU 값보다 적어 살 수 없습니다.');
    await expect(bar).toHaveText('예산 고치기');
    await page.locator('#ledger-add').click();
    await expect(toast).toContainText('예산이 1\u00a0SCU 값보다 적어 담을 양이 0\u00a0SCU입니다.');
    await bar.click();
    await expect(page.locator('#journey-budget')).toBeFocused();
});

test('파는 곳이 하나뿐인데 품절이면 다른 구매처를 고르라고 하지 않는다', async ({ page }) => {
    await open(page, { change: (rows) => rows.filter((row) => !row.buy || row.t === 778) });
    await pick(page);
    await expect(trip(page)).toContainText('이 상품을 파는 다른 곳은 자료에 없습니다.');
    const bar = page.locator('#planner-quick-profit button');
    await expect(bar).toHaveText('다른 상품 보기');
    await bar.click();
    await expect(page.locator('#uex-commodity-search')).toBeFocused();
});

test('손해 보는 조합은 계획이 있어도 경고가 보인다', async ({ page }) => {
    await open(page, { change: (rows) => rows.map((row) => (row.sell ? { ...row, sell: 5000 } : row)) });
    await pick(page);
    await expect(page.locator('#uex-results .uex-warning', { hasText: '손실이 발생할 수 있습니다' })).toBeVisible();
});

for (const width of [320, 390, 720, 1440]) test(`${width}px: 이번 운송 계획과 아래 막대의 금액은 숫자나 단위 한가운데서 끊기지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, { change: (rows) => rows.map((row) => (row.sell ? { ...row, sell: 88000 } : { ...row, stock: row.stock && 700 })) }); // 여덟 자리 금액
    await pick(page);
    await expect(page.locator('.journey-totals dd').nth(2)).toContainText('61,248,000');
    const lines = await page.evaluate(() => [...document.querySelectorAll('.journey-totals dd, #planner-quick-profit strong')].map((node) => { const range = document.createRange(); range.selectNodeContents(node); return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size; }));
    expect(lines).toEqual([1, 1, 1, 1, 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('추천 카드는 재고만 짧게 적고, 화물칸을 모르면 0 SCU 줄을 두지 않는다', async ({ page }) => {
    await open(page, { ship: null });
    await recommend(page);
    const laranite = card(page, '라라나이트');
    await expect(laranite).toContainText('보고된 재고');
    await expect(laranite).not.toContainText('SCU 기준 예상 수익');
    await expect(laranite).not.toContainText('받아 주는 양');
    await expect(card(page, '금')).toContainText('보고된 재고자료에 없음');
    await changeShip(page, 'C2', 'c2-hercules');
    await expect(laranite).toContainText('500\u00a0SCU 기준 예상 수익');
    await expect(laranite).toContainText('보고된 재고500\u00a0SCU');
});

test('필터가 다른 구매처를 가렸으면 안내와 단추가 필터를 가리킨다', async ({ page }) => {
    await open(page, { change: (rows) => [...rows, { c: LARANITE, box: ALL, t: 778, sell: 8200, at: rows[0].at }] });
    await pick(page);
    const nyx = page.locator('#uex-system-chips [data-uex-system="Nyx"]'), bar = page.locator('#planner-quick-profit button');
    await nyx.click(); // 닉스에서 파는 곳은 품절인 레브스키뿐이다
    await expect(cards(page, 'buy')).toHaveCount(1);
    await expect(trip(page).locator('.journey-note.is-warning')).toHaveText('이 구매처는 품절로 보고되었습니다. 이 상품을 파는 다른 곳은 지금 고른 필터에 가려져 있습니다.');
    await expect(bar).toHaveText('필터 바꾸기');
    await bar.click();
    await expect(nyx).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(bar).toHaveText('표에 추가');
});

test('수량 칸을 비우고 막대의 「수량 설정」을 누르면 칸으로 간다: 표에 줄이 생기지 않는다', async ({ page }) => {
    await open(page);
    await pick(page);
    const bar = page.locator('#planner-quick-profit button'), quantity = page.locator('#ledger-qty');
    await expect(quantity).toHaveValue('500');
    await quantity.fill('');
    await expect(bar).toHaveText('수량 설정');
    await bar.click(); // 누르는 순간 수량 칸이 초점을 잃고 자동 값이 들어간다
    await expect(quantity).toBeFocused();
    await expect(page.locator('[data-ledger-remove]')).toHaveCount(0);
    // 자동 값이 들어간 뒤의 단추는 적힌 대로 표에 추가한다.
    await expect(bar).toHaveText('표에 추가');
    await bar.click();
    await expect(page.locator('.ledger-table tbody tr')).toHaveCount(1);
});

test('소수로 적은 양: 살 때는 1 SCU 단위로 세고, 가진 상품을 팔 때는 적은 그대로다. 어느 쪽이든 한 화면의 금액은 하나다', async ({ page }) => {
    await open(page);
    await pick(page);
    const detail = page.locator('#profit-selected-profit-detail');
    await expect(detail).toHaveText('500 SCU 기준 · 1,500 aUEC / SCU · 이익률 21.4%');
    await page.locator('#journey-quantity').fill('10.5');
    await same(page, 10, 16000); // 10 SCU 는 더 싼 ARC-L4 에서 다 산다
    await expect(trip(page)).toContainText("사는 양은 1 SCU 단위라 '운송할 양' 칸의 소수점 아래는 빼고 10 SCU로 계산했습니다.");
    await page.locator('#journey-quantity').fill('12.34');
    await page.locator('#journey-trade-mode').selectOption('sell');
    for (const text of ['12.34 SCU', '104,890 aUEC']) await expect(page.locator('.journey-totals')).toContainText(text);
    for (const place of ['#planner-quick-profit strong', '#profit-selected-profit']) await expect(page.locator(place)).toHaveText('104,890 aUEC');
    await expect(page.locator('#planner-quick-profit small')).toHaveText('판매 금액 · 12.34 SCU');
    await expect(detail).toHaveText('12.34 SCU 기준 · SCU당 8,500 aUEC');
    // 표에는 1 SCU 단위로 담는다. 표의 칸에 직접 적으면 그 양으로 계산한다.
    await expect(page.locator('#ledger-qty')).toHaveValue('12');
    await page.locator('#ledger-qty').fill('3');
    await expect(page.locator('#profit-selected-profit')).toHaveText('25,500 aUEC');
});

test('화물량을 적고 바로 가게 카드를 눌러도 눌린다: 칸을 떠나는 순간 카드를 새로 그리지 않는다', async ({ page }) => {
    await open(page);
    await pick(page);
    await page.locator('#logistics-cargo').click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('46');
    const levski = cards(page, 'buy').filter({ hasText: 'Levski' }), choose = levski.locator('.uex-candidate-select');
    await choose.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(page.locator('#logistics-cargo')).toBeFocused();
    const box = await choose.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(60);
    await page.mouse.up();
    await expect(levski).toHaveClass(/is-selected/);
});

for (const phone of ['안드로이드', '아이폰']) test(`휴대폰(${phone}): 가게를 누르거나 가격 기준을 바꿔 안내가 늘거나 줄어도 누르던 것은 제자리에 있다`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ko-KR', serviceWorkers: 'block' });
    const page = await context.newPage();
    if (phone === '아이폰') await likeIphone(page);
    await open(page);
    await pick(page);
    const center = (target) => target.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' })), top = async (target) => (await target.boundingBox()).y;
    if (await page.locator('[data-uex-more="buy"]').count()) await page.locator('[data-uex-more="buy"]').tap();
    // 5일 전 보고인 SMCa-8 을 누르면 계획의 금액이 사라지고 요약 카드가 나온다. 품절인 레브스키는 안내가 한 줄 는다.
    for (const name of ['SMCa-8', 'ARC-L1', 'Levski', 'ARC-L4']) {
        const shop = cards(page, 'buy').filter({ hasText: name }), choose = shop.locator('.uex-candidate-select');
        await center(choose);
        const before = await top(choose);
        await choose.tap();
        await expect(shop).toHaveClass(/is-selected/);
        expect(Math.abs(await top(choose) - before), name).toBeLessThanOrEqual(2);
    }
    await cards(page, 'buy').filter({ hasText: 'SMCa-8' }).locator('.uex-candidate-select').tap();
    const age = page.locator('#journey-price-age');
    for (const days of ['7', '1', '3']) {
        await center(age);
        const before = await top(age);
        await age.selectOption(days);
        await expect(cards(page, 'buy').filter({ hasText: 'SMCa-8' }).locator('.uex-candidate-old')).toHaveCount(days === '7' ? 0 : 1);
        expect(Math.abs(await top(age) - before), `${days}일`).toBeLessThanOrEqual(2);
    }
    // 이미 가진 상품을 팔 때는 아래 막대가 사라진다.
    await cards(page, 'buy').filter({ hasText: 'ARC-L1' }).locator('.uex-candidate-select').tap();
    const mode = page.locator('#journey-trade-mode'), bar = page.locator('#planner-quick-profit');
    await expect(bar).toBeVisible();
    for (const kind of ['sell', 'buy']) {
        await center(mode);
        const before = await top(mode);
        await mode.selectOption(kind);
        await expect(bar).toBeVisible({ visible: kind === 'buy' });
        expect(Math.abs(await top(mode) - before), kind).toBeLessThanOrEqual(4);
    }
    await context.close();
});

test('자동 수량은 표에 담고 남은 화물칸까지이고, 「가능한 양 채우기」는 바로 다시 계산한다', async ({ page }) => {
    await open(page, { ledger: { version: 1, items: [{ id: 'a', commodity: 'Gold', buyLoc: 'Port A', buyPrice: 100, sellLoc: 'Port B', sellPrice: 180, qty: 600 }] } });
    await pick(page);
    await expect(page.locator('#ledger-qty')).toHaveValue('96'); // 계획은 500 SCU 지만 화물칸 696 가운데 600 을 이미 담았다
    await expect(page.locator('.journey-totals')).toContainText('500 SCU');
    await page.locator('#journey-quantity').fill('10');
    await expect(page.locator('.journey-totals')).toContainText('10 SCU');
    await page.getByRole('button', { name: '가능한 양 채우기' }).click();
    await expect(page.locator('#journey-quantity')).toHaveValue('696');
    await expect(page.locator('.journey-totals')).toContainText('500 SCU');
});

test('수익표에 담은 양 때문에 막대의 이익이 계획보다 적으면 남은 화물칸으로 셌다고 적고, 다 찼으면 가득 찼다고 알린다', async ({ page }) => {
    await open(page, { ledger: { version: 1, items: [{ id: 'a', commodity: 'Gold', buyLoc: 'Port A', buyPrice: 100, sellLoc: 'Port B', sellPrice: 180, qty: 600 }] } });
    await pick(page);
    const bar = page.locator('#planner-quick-profit'), detail = page.locator('#profit-selected-profit-detail'), field = page.locator('#ledger-qty'), status = page.locator('#profit-selection-status');
    await expect(page.locator('.journey-totals')).toContainText('750,000 aUEC'); // 계획: 500 SCU
    await expect(trip(page)).toContainText('표에 담은 양은 이 계획의 화물칸과 예산에서 빼지 않습니다.');
    await expect(bar.locator('strong')).toHaveText('144,000 aUEC'); // 막대: 696 가운데 600 을 담고 남은 96 SCU
    await expect(bar.locator('small')).toHaveText('예상 이익 · 남은 화물칸 96\u00a0SCU');
    await expect(detail).toHaveText('남은 화물칸 96\u00a0SCU 기준 · 1,500 aUEC / SCU · 이익률 21.4%');
    await field.fill('20'); // 직접 적은 양은 그 사람이 아는 수다
    await expect(bar.locator('small')).toHaveText('예상 이익 · 20\u00a0SCU');
    await field.fill('96');
    await page.locator('#ledger-add').click();
    await expect(status).toHaveText('화물칸 가득 참');
    await expect(bar.locator('small')).toHaveText('화물칸 가득 참 · 예상 이익');
    await expect(bar.locator('strong')).toHaveText('1,500 aUEC / SCU');
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(bar.locator('small')).toHaveText('Cargo full · Est. profit');
    await page.locator('[data-ledger-remove]:visible').last().click(); // 방금 담은 줄을 지우면 다시 남은 칸으로 센다
    await expect(bar.locator('small')).toHaveText('Est. profit · remaining 96\u00a0SCU');
    await expect(detail).toContainText('Based on remaining 96\u00a0SCU');
    await field.fill('97');
    await expect(status).toHaveText('Overloaded');
    await page.evaluate(() => document.querySelectorAll('[data-ledger-remove]').forEach((button) => { button.click(); }));
    await field.fill('');
    await field.blur();
    await expect(bar.locator('small')).toHaveText('Est. profit · 500\u00a0SCU');
});

test('자동으로 고른 곳은 새로 고친 뒤에도 자동이고, 직접 누른 곳은 그 상품에만 남는다', async ({ page }) => {
    await open(page);
    await pick(page);
    await same(page, 500, 750000);
    await page.reload();
    await same(page, 500, 750000);
    await changeShip(page, 'titan', 'avenger-titan'); // 작은 배에는 ARC-L4 가 낫다
    await same(page, 8, 12800);
    await changeShip(page, 'C2 Hercules', 'c2-hercules');
    await cards(page, 'buy').filter({ hasText: 'ARC-L4' }).locator('.uex-candidate-select').click();
    await same(page, 12, 19200);
    await pick(page, 'Gold');
    await expect(cards(page, 'buy').filter({ hasText: 'ARC-L1' })).toHaveClass(/is-selected/);
    await same(page, 696, 55680);
});

test('추천 카드는 나중에 누른 위치 필터도 따르고, 누른 카드의 초점은 남는다', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { document.querySelector('.uex-recommend-panel').open = true; });
    await page.locator('#uex-recommend-refresh').click();
    const recommended = page.locator('.uex-recommend-card'), filter = (name) => page.locator(`[data-uex-loc="${name}"]`);
    await expect(recommended).toHaveCount(2);
    await filter('ground').click(); // 두 상품 모두 지상기지에서 살 곳과 팔 곳이 함께 있지 않다
    await expect(recommended).toHaveCount(0);
    await expect(page.locator('#uex-recommend-results')).toContainText('현재 선택한 위치 조건에서 추천 가능한 무역품이 없습니다.');
    await filter('all').click();
    await expect(recommended).toHaveCount(2);
    const choose = recommended.filter({ hasText: '금' }).getByRole('button');
    await choose.click();
    await same(page, 696, 55680);
    await expect(choose).toBeFocused();
});

// 아이폰은 누른 단추에 초점을 주지 않고, 위의 내용이 늘어도 브라우저가 자리를 지켜 주지 않는다.
const likeIphone = (page) => page.addInitScript(() => {
    document.addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault(); }, true);
    document.addEventListener('DOMContentLoaded', () => { const sheet = new CSSStyleSheet(); sheet.replaceSync('* { overflow-anchor: none !important; }'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; });
});

for (const device of ['PC', '안드로이드', '아이폰']) test(`${device}: 추천 카드를 누를 때 시세가 새로 와도 카드 자리와 초점은 그대로고 금액만 바뀐다. 순서는 조건을 바꿀 때 다시 정한다`, async ({ browser }) => {
    const phone = device !== 'PC';
    const context = await browser.newContext({ locale: 'ko-KR', serviceWorkers: 'block', ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } }) });
    const page = await context.newPage();
    if (device === '아이폰') await likeIphone(page);
    await open(page);
    await pick(page);
    await recommend(page);
    const names = () => page.locator('.uex-recommend-card strong').allTextContents(), before = await names();
    expect(before).toHaveLength(2);
    expect(before[1]).toContain('금');
    // 31분 뒤에는 받아 둔 시세를 쓰지 않는다. 그사이 금값이 크게 올라 첫째가 될 만하다.
    const url = `/api/uex/commodities/${GOLD}/prices`, later = await page.evaluate((path) => fetch(path).then((answer) => answer.json()), url);
    for (const row of later.data) if (row.price_sell) row.price_sell = 9000;
    await page.route(`**${url}*`, (route) => route.fulfill({ json: later }));
    await page.evaluate(() => { const real = Date.now.bind(Date); Date.now = () => real() + 31 * 60000; });
    const choose = card(page, '금').getByRole('button');
    await choose.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const top = (await choose.boundingBox()).y;
    await (phone ? choose.tap() : choose.click());
    await expect(card(page, '금')).toContainText('696 SCU 기준 예상 수익6,194,400 aUEC');
    await same(page, 696, 6194400);
    expect(await names()).toEqual(before);
    expect(Math.abs((await choose.boundingBox()).y - top)).toBeLessThanOrEqual(2);
    if (!phone) await expect(choose).toBeFocused();
    await page.locator('#journey-budget').fill('1000만');
    await expect.poll(names).toEqual([...before].reverse());
    await context.close();
});

test('아주 좁은 화면: 비운 수량 칸에 커서를 둔 채 「수량 설정」을 누르면 단추가 다음 줄로 내려가도 칸으로 간다. 표에는 담기지 않는다', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true, locale: 'ko-KR', serviceWorkers: 'block' });
    const page = await context.newPage(), old = Math.floor(Date.now() / 1000) - 20 * 24 * HOUR;
    await open(page, { change: (rows) => rows.map((row) => ({ ...row, at: old, ...(row.buy ? { stock: 900 } : {}) })) });
    await pick(page);
    const field = page.locator('#ledger-qty'), button = page.locator('#planner-quick-profit button');
    const middle = async () => { const box = await button.boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    await field.fill('5');
    await field.fill('');
    await cards(page, 'buy').nth(1).evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(button).toHaveText('수량 설정');
    const [x, y] = await middle();
    await page.touchscreen.tap(x, y);
    await expect(field).toBeInViewport();
    await expect(field).toBeFocused();
    expect(Math.abs((await middle())[1] - y)).toBeGreaterThan(10); // 단추는 정말로 내려갔다
    expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('volt-trade-ledger') || '{}').items || []).length)).toBe(0);
    await context.close();
});

test('아이폰: 누른 추천 카드의 시세를 받지 못해도 카드는 제자리다. 이익이 나지 않게 된 상품은 빠졌다가 시세가 돌아오면 다시 나온다', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'ko-KR', serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await likeIphone(page);
    await open(page);
    await pick(page);
    await recommend(page);
    const count = page.locator('.uex-recommend-card'), choose = card(page, '금').getByRole('button'), url = `/api/uex/commodities/${GOLD}/prices`;
    await expect(count).toHaveCount(2);
    const good = await page.evaluate((path) => fetch(path).then((answer) => answer.json()), url);
    const answer = async (reply) => { await page.unroute(`**${url}*`); await page.route(`**${url}*`, (route) => route.fulfill(reply)); };
    const later = () => page.evaluate(() => { const real = Date.now.bind(Date); Date.now = () => real() + 31 * 60000; }); // 받아 둔 시세를 쓰지 않게 한다
    await answer({ status: 502, json: { error: 'down' } });
    await later();
    await choose.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const top = (await choose.boundingBox()).y;
    await choose.tap();
    await expect(page.locator('[data-uex-retry]')).toBeVisible();
    expect(Math.abs((await choose.boundingBox()).y - top)).toBeLessThanOrEqual(2);
    // 사 주는 곳이 없어졌다가 돌아온다.
    await answer({ json: { ...good, data: good.data.filter((row) => !row.price_sell) } });
    await page.locator('[data-uex-retry]').tap();
    await expect(count).toHaveCount(1);
    await answer({ json: good });
    await later();
    await page.locator('#uex-refresh').tap();
    await expect(count).toHaveCount(2);
    await context.close();
});

test('PC: 막대의 단추를 눌렀다가 밖으로 끌고 나가 놓으면 그만둔 것이다. 제자리에서 놓으면 담긴다', async ({ page }) => {
    await open(page);
    await pick(page);
    const rows = () => page.evaluate(() => (JSON.parse(localStorage.getItem('volt-trade-ledger') || '{}').items || []).length);
    const middle = async (selector) => { const box = await page.locator(selector).boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    await expect(page.locator('#planner-quick-profit button')).toHaveText('표에 추가');
    await page.locator('#planner-quick-profit').scrollIntoViewIfNeeded();
    await stands(page, '#planner-quick-profit');
    const button = await middle('#planner-quick-profit button'), amount = await middle('#planner-quick-profit strong');
    await page.mouse.move(...button);
    await page.mouse.down();
    await page.mouse.move(...amount, { steps: 4 });
    await page.mouse.up();
    expect(await rows()).toBe(0);
    await page.mouse.click(...amount);
    expect(await rows()).toBe(0);
    await page.mouse.click(...button);
    expect(await rows()).toBe(1);
});

test('새로 연 화면에서 처음 보낸 경로도 두 번째와 같은 자리에서 멈춘다: 그 위의 가게 목록이 아니라 보낸 거래의 계획이다', async ({ page }) => {
    // 전에 보던 거래(금)가 남아 있는 채로 무역 경로에서 새로 고친 화면이다.
    await page.addInitScript(([key, id]) => { if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, JSON.stringify({ commodityId: id, mode: 'buy' })); }, ['volt-journey-v1', GOLD]);
    await open(page, { hash: '#routes?from=1&to=12' });
    expect(await page.evaluate(() => Boolean(window.VOLT_UEX_PANEL))).toBe(false);
    const mode = page.locator('#journey-trade-mode'), stops = [];
    for (const time of ['처음', '두 번째']) {
        await page.locator('#routes-detail [data-act="planner"]').first().click();
        await expect(page.locator('#trade-planner')).toHaveClass(/active/);
        await same(page, 500, 750000);
        await expect(mode, time).toBeFocused();
        await expect(page.locator('#uex-commodity-search')).toHaveValue(/라라나이트/);
        stops.push(await stands(page, '#journey-trade-mode'));
        await page.evaluate(() => { window.location.hash = '#routes?from=1&to=12'; });
        await expect(page.locator('#routes')).toHaveClass(/active/);
    }
    expect(Math.abs(stops[0] - stops[1]), stops.join(' · ')).toBeLessThanOrEqual(5);
});

test('플래너에 다른 함선이 있으면 보낸 경로의 화물칸 크기를 그 함선 옆에 적지 않는다', async ({ page }) => {
    await open(page, { ship: 'cutlass-black' });
    await pick(page);
    await expect(page.locator('#logistics-cargo')).toHaveValue('46');
    // 글라디우스는 화물칸이 없어 플래너에서 고를 수 없다. 화물칸 크기 200 을 적어 만든 경로다.
    await page.evaluate((id) => window.VOLT_JOURNEY.openRoute({ shipId: 'gladius', hold: 200, budget: null, quantity: 155, commodityId: id, buyTerminal: 1, sellTerminal: 12 }), LARANITE);
    await expect(page.locator('#logistics-ship')).toHaveValue('cutlass-black');
    await expect(page.locator('#logistics-cargo')).toHaveValue('46');
    await same(page, 46, 69000);
});

test('다른 상품을 넘겨받으면 시세를 받지 못해도 행성계 필터는 풀려 있다', async ({ page }) => {
    await open(page);
    await pick(page);
    const chip = page.locator('[data-uex-system="Nyx"]');
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await page.route(`**/api/uex/commodities/${GOLD}/prices*`, (route) => route.fulfill({ status: 502, json: { error: 'down' } }));
    await page.evaluate((id) => window.VOLT_UEX_PANEL.openCommodity({ id }), GOLD);
    await expect(page.locator('[data-uex-retry]')).toBeVisible();
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
});

test('언어를 바꾸면 추천 카드의 단추 글도 바뀐다', async ({ page }) => {
    await open(page);
    await recommend(page);
    const button = page.locator('.uex-recommend-card').first().getByRole('button');
    await expect(button).toHaveText('이 상품 선택');
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(button).not.toHaveText('이 상품 선택');
    await expect(page.locator('.uex-recommend-card').first()).not.toContainText(/[가-힣]/);
});

test('행성계 단추를 키보드로 눌러도 초점은 그 단추에 남는다', async ({ page }) => {
    await open(page);
    await pick(page);
    const chip = page.locator('[data-uex-system="Nyx"]');
    await expect(page.locator('#uex-system-chips button')).toHaveText(['전체', '닉스', '스탠턴']);
    await chip.focus();
    await page.keyboard.press('Enter');
    await expect(cards(page, 'buy').filter({ hasText: 'ARC-L4' })).toHaveCount(0);
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(chip).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-uex-system="Stanton"]')).toBeFocused();
});

test('시세가 늦게 와도 그사이 적고 있던 예산을 끊지 않는다', async ({ page }) => {
    await open(page);
    await expect(page.locator('#uex-commodity-select option')).toHaveCount(3);
    let arrive; const late = new Promise((resolve) => { arrive = resolve; });
    await page.route(`**/api/uex/commodities/${LARANITE}/prices*`, async (route) => { await late; await route.fallback(); });
    await page.evaluate((id) => { window.VOLT_UEX_PANEL.openCommodity({ id, buyTerminal: 1, sellTerminal: 12 }); }, LARANITE); // 다른 화면에서 넘어온 상품
    const budget = page.locator('#journey-budget');
    await budget.click();
    await page.keyboard.type('200');
    const top = (await budget.boundingBox()).y;
    arrive();
    await expect(cards(page, 'buy').first()).toBeVisible();
    await expect(budget).toBeFocused();
    expect(Math.abs((await budget.boundingBox()).y - top)).toBeLessThanOrEqual(4); // 위에 후보 목록이 생겨도 적던 칸은 제자리다
    await page.keyboard.type('0000');
    await expect(budget).toHaveValue('2000000');
    await same(page, 285, 427500);
});

test('고른 시세가 가격 기준보다 오래되면 막대와 선택 요약도 그렇다고 적는다', async ({ page }) => {
    await open(page);
    await pick(page);
    const detail = page.locator('#profit-selected-profit-detail'), bar = page.locator('#planner-quick-profit small');
    await expect(bar).toContainText('예상 이익 · ');
    await expect(bar).not.toContainText('오래됨');
    await expect(detail).not.toContainText('오래됨');
    await cards(page, 'buy').filter({ hasText: 'SMCa-8' }).locator('.uex-candidate-select').click();
    await expect(trip(page)).toContainText('금액 계산을 보류합니다');
    await expect(detail).toContainText('가격 기준보다 오래됨');
    await expect(bar).toHaveText('가격 기준보다 오래됨 · 예상 이익 · 696\u00a0SCU');
    await expect(page.locator('#profit-selection-status')).toHaveText('추가 가능'); // 표에는 담을 수 있다
    // 이미 가진 상품을 팔 때는 사는 곳의 시세를 쓰지 않는다.
    await page.locator('#journey-trade-mode').selectOption('sell');
    await expect(bar).not.toContainText('오래됨');
    await expect(detail).not.toContainText('오래됨');
});
