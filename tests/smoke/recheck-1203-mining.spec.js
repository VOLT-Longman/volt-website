const { test, expect } = require('@playwright/test');
const { mockMapTextures, mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// 2026-12-03 점검에서 나온 채광 · 성계지도 문제의 되풀이 방지.
// 시세는 가짜 응답을 쓰고, 장소 · 광물은 저장소의 게임 자료(data/mining, data/starmap)를 그대로 읽는다.

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

const PRICES = [{ name: 'Gold', price_sell: 28870 }, { name: 'Quantainium', price_sell: 148409 }];
const AT = Math.floor(Date.now() / 1000) - 3 * 86400;
const TERMINALS = [
    { id: 246, type: 'refinery', name: 'Refinement Processing - ARC-L1', nick: 'ARC-L1', live: true, system: 'Stanton', station: 'ARC-L1 Wide Forest Station' },
    { id: 788, type: 'refinery', name: 'Refinement Center - Levski', nick: 'Levski', live: true, system: 'Nyx', city: 'Levski' },
];
const REFINERIES = {
    methods: [{ id: 1, name: 'Cormack', code: 'COR', yield: 1, cost: 2, speed: 3 }],
    commodities: { 34: 'Gold (Ore)', 59: 'Quantainium (Raw)' },
    yields: [{ t: 246, c: 34, v: -3, at: AT }, { t: 246, c: 59, v: 3, at: AT }, { t: 788, c: 34, v: 5, at: AT }],
};
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function openMining(page, hash = '#mining', lang = 'ko') {
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: PRICES } }));
    await page.route('**/api/uex/market*', (route) => route.fulfill({ json: { status: 'ok', data: [], meta: { source: 'uex', fetchedAt: new Date().toISOString() } } }));
    await page.route('**/api/uex/refineries*', (route) => route.fulfill({ json: { status: 'ok', data: REFINERIES, meta: { source: 'uex', fetchedAt: new Date().toISOString() } } }));
    await page.route('**/api/uex/terminals*', (route) => route.fulfill({ json: { status: 'ok', data: TERMINALS, meta: { source: 'uex' } } }));
    await gotoSection(page, `?lang=${lang}${hash}`);
    await expect(page.locator('#mining-app .mining-tab').first()).toBeVisible();
}
async function openMap(page, hash) {
    await mockMapTextures(page);
    await mockApi(page, { fleet: true });
    await gotoSection(page, hash);
    await expect(page.locator('#starmap-app .starmap-tab').first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.starmap-tree .starmap-row').first()).toBeVisible({ timeout: 20000 });
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const hash = (page) => page.evaluate(() => location.hash);

test('I01 지도 검색: 채광 구역(아론 헤일로 · 글레시엠 고리)을 찾고, 고르면 그 구역이 열리고 검색이 비워진다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openMap(page, '#starmap');
    const search = page.locator('#starmap-q');
    for (const [query, id] of [['아론', 'AaronHalo'], ['aaron', 'AaronHalo'], ['글레시엠', 'Nyx_GlaciemRing']]) {
        await search.fill(query);
        await expect(page.locator('.starmap-results [data-act="area"]').first()).toBeVisible();
        if (id === 'AaronHalo') await expect(page.locator(`.starmap-results [data-act="area"][data-id="${id}"]`)).toContainText('아론 헤일로');
        else await expect(page.locator('.starmap-results [data-act="area"]').first()).toContainText('글레시엠 고리');
    }
    await search.fill('아론');
    await page.locator('.starmap-results [data-act="area"][data-id="AaronHalo"]').click();
    await expect.poll(() => hash(page)).toContain('area=AaronHalo');
    await expect(search).toHaveValue('');
    await expect(page.locator('.starmap-results [data-act]')).toHaveCount(0);
    // 목록의 소행성 묶음에도 같은 구역 줄이 있고, 지금 고른 줄로 표시된다.
    const row = page.locator('.starmap-tree [data-act="area"][data-id="AaronHalo"]');
    await expect(row).toHaveAttribute('aria-current', 'true');
    await expect(row).toBeFocused();
    await expect(page.locator('[data-over="area"]')).toContainText('아론 헤일로');
    expect(errors).toEqual([]);
});

test('I02 지도 "채광" 거르기: 닉스에서 맞는 곳만 남고, 하나도 없으면 안내가 나온다', async ({ page }) => {
    await openMap(page, '#starmap?sys=nyx&with=mine');
    const top = page.locator('.starmap-tree .starmap-list.is-root > li > .starmap-row');
    // 채광과 무관한 항성 · 행성 줄은 빠진다.
    await expect(page.locator('.starmap-tree [data-act="pick"][data-id="Nyx1"]')).toHaveCount(0);
    await expect(top.filter({ hasText: '소행성 · 채광 구역' })).toHaveCount(1);
    const group = page.locator('.starmap-tree .starmap-toggle[data-id="g:asteroid"]');
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
    const areas = page.locator('.starmap-tree [data-act="area"]');
    await expect(areas.filter({ hasText: '글레시엠 고리' })).toHaveCount(1);
    await expect(areas.filter({ hasText: '키거 소행성대' })).toHaveCount(1);
    await expect(areas.first().locator('.starmap-tag.is-mine')).toHaveText('채광');
    // 남은 줄은 모두 "채광" 꼬리표가 있거나, 묶음 줄이다.
    const untagged = await page.locator('.starmap-tree .starmap-row:not(.is-group)').evaluateAll((rows) => rows.filter((row) => !row.querySelector('.is-mine')).map((row) => row.textContent.trim()));
    expect(untagged).toEqual([]);
    await page.goto('/#starmap?sys=nyx&with=mine&off=asteroid,station');
    await expect(page.locator('.starmap-none')).toHaveText('이 항성계에는 고른 할 일에 맞는 곳이 없습니다.');
    await expect(page.locator('.starmap-tree .starmap-row')).toHaveCount(0);
});

for (const [name, lang, use] of [['PC 한국어', 'ko', { viewport: { width: 1440, height: 900 } }], ['PC 영어', 'en', { viewport: { width: 1440, height: 900 } }], ['휴대폰', 'ko', PHONE]]) {
    test.describe(`캐는 곳 표 (${name})`, () => {
        test.use(use);
        test('I03 · I04 · N15 광물 상세: 같은 장소가 두 줄로 나오지 않고, 표가 옆으로 잘리지 않는다', async ({ page }) => {
            await openMining(page, '#mining?m=Ore_Gold', lang);
            const table = page.locator('#mining-where-table');
            await expect(table.locator('tbody tr').first()).toBeVisible();
            const keys = await table.locator('tbody tr').evaluateAll((rows) => rows.map((row) => `${row.querySelector('[data-mining-location]')?.dataset.miningLocation}|${row.cells[1]?.textContent.trim()}`));
            expect(keys.length).toBeGreaterThan(3);
            expect(new Set(keys).size).toBe(keys.length);
            // 한 장소에 딸린 여러 부분은 한 칸 안에 범위로 묶는다.
            await expect(table.locator('.mining-range').first()).toBeVisible();
            expect(await overflow(page)).toBeLessThanOrEqual(0);
            const cut = await table.evaluate((node) => { const box = node.closest('.mining-table-wrap, .mining-side, .mining-detail') || node.parentElement; return Math.round(node.getBoundingClientRect().right - box.getBoundingClientRect().right); });
            expect(cut).toBeLessThanOrEqual(1);
            if (use === PHONE) {
                // 휴대폰에서는 줄마다 카드로 바뀌고 칸 이름이 값 앞에 붙는다.
                expect(await table.locator('thead').evaluate((node) => node.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
                expect(await table.locator('tbody td[data-label]').first().evaluate((cell) => getComputedStyle(cell, '::before').content)).not.toBe('none');
            }
        });
    });
}

test('I05 채광 화면 안에서 옮겨 다닌 기록이 남아, 뒤로 가기가 바로 앞 화면으로 돌아간다', async ({ page }) => {
    await openMining(page);
    await page.locator('#mining-search').fill('gold');
    await page.locator('[data-mining-mineral="Ore_Gold"]').first().click();
    await expect(page.locator('.mining-detail h3')).toContainText('캐는 곳');
    await expect.poll(() => hash(page)).toContain('m=Ore_Gold');
    await page.locator('[data-mining-view="sig"]').click();
    await expect(page.locator('#mining-view-sig')).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(page.locator('#mining-view-mineral')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.mining-detail h3')).toContainText('캐는 곳');
    await expect.poll(() => hash(page)).toContain('m=Ore_Gold');
    // 처음 주소(#mining)까지 돌아가면 첫 화면이다.
    await page.goBack();
    await expect.poll(() => hash(page)).toBe('#mining?q=gold');
    await expect(page.locator('.mining-detail h3')).toHaveCount(0);
    await expect(page.locator('#mining')).toBeVisible();
});

test.describe('휴대폰', () => {
    test.use(PHONE);
    test('I07 광물을 누르면 상세가 화면 안으로 올라온다', async ({ page }) => {
        await openMining(page);
        await page.locator('[data-mining-mineral="Ore_Gold"]').first().click();
        await expect(page.locator('.mining-detail h3')).toBeFocused();
        await expect.poll(() => page.locator('.mining-side').evaluate((node) => Math.round(node.getBoundingClientRect().top))).toBeLessThan(200);
        expect(await page.locator('.mining-side').evaluate((node) => Math.round(node.getBoundingClientRect().top))).toBeGreaterThanOrEqual(50);
        expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test('N16 정제소 표는 휴대폰에서 정제소마다 카드 한 장이고 옆으로 넘치지 않는다', async ({ page }) => {
        await openMining(page, '#mining?tab=ref&ores=34,59');
        const table = page.locator('#mining-app .mining-cards').first();
        await expect(table.locator('tbody tr').first()).toBeVisible();
        expect(await table.locator('thead').evaluate((node) => node.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
        expect(await table.locator('tbody td[data-label]').count()).toBeGreaterThan(0);
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        const outside = await table.locator('tbody :is(th, td)').evaluateAll((cells) => cells.filter((cell) => { const box = cell.getBoundingClientRect(); return box.width > 0 && (box.left < -1 || box.right > innerWidth + 1); }).length);
        expect(outside).toBe(0);
    });
});

test('I08 항성계 이름: 한국어 화면은 한글, 영어 화면은 영어로 한 가지만 쓴다', async ({ page }) => {
    await openMining(page, '#mining?tab=location');
    const titles = page.locator('.mining-system h3');
    await expect(titles.filter({ hasText: '스탠턴' }).first()).toBeVisible();
    await expect(page.locator('[data-mining-chip="sys"][data-mining-chip-id="Pyro"]')).toHaveText(/파이로/);
    await expect(page.locator('.mining-filter-name', { hasText: '항성계' })).toHaveCount(1);
    for (const word of ['Stanton', 'Pyro', 'Nyx']) await expect(page.locator('.mining-system h3', { hasText: word })).toHaveCount(0);
    await page.goto('/#mining?m=Ore_Gold');
    await expect(page.locator('#mining-where-table tbody tr').first()).toBeVisible();
    expect(await page.locator('#mining-where-table').innerText()).not.toMatch(/Stanton|Pyro|Nyx/);
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(page.locator('#mining-where-table')).toContainText(/Stanton|Pyro|Nyx/);
});
