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
    await expect(page.locator('.starmap-none')).toHaveText('이 행성계에는 고른 할 일에 맞는 곳이 없습니다.');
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
    await expect(page.locator('.mining-detail h3')).toContainText('채광 위치');
    await expect.poll(() => hash(page)).toContain('m=Ore_Gold');
    await page.locator('[data-mining-view="sig"]').click();
    await expect(page.locator('#mining-view-sig')).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(page.locator('#mining-view-mineral')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.mining-detail h3')).toContainText('채광 위치');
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

test('I08 행성계 이름: 한국어 화면은 한글, 영어 화면은 영어로 한 가지만 쓴다', async ({ page }) => {
    await openMining(page, '#mining?tab=location');
    const titles = page.locator('.mining-system h3');
    await expect(titles.filter({ hasText: '스탠턴' }).first()).toBeVisible();
    await expect(page.locator('[data-mining-chip="sys"][data-mining-chip-id="Pyro"]')).toHaveText(/파이로/);
    await expect(page.locator('.mining-filter-name', { hasText: '행성계' })).toHaveCount(1);
    for (const word of ['Stanton', 'Pyro', 'Nyx']) await expect(page.locator('.mining-system h3', { hasText: word })).toHaveCount(0);
    await page.goto('/#mining?m=Ore_Gold');
    await expect(page.locator('#mining-where-table tbody tr').first()).toBeVisible();
    expect(await page.locator('#mining-where-table').innerText()).not.toMatch(/Stanton|Pyro|Nyx/);
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(page.locator('#mining-where-table')).toContainText(/Stanton|Pyro|Nyx/);
});

// ── 2차 (남은 항목) ─────────────────────────────────────────────────────────
test.describe('휴대폰 2차', () => {
    test.use(PHONE);
    test('I07 광물을 고르면 상세가 목록 위에 놓인다 (긴 목록 아래가 아니다)', async ({ page }) => {
        await openMining(page);
        const firstBlock = () => page.locator('.mining-columns').evaluate((node) => node.firstElementChild.className);
        expect(await firstBlock()).toBe('mining-list');
        await page.locator('.mining-list [data-mining-mineral="Ore_Gold"]').click();
        await expect(page.locator('.mining-detail h3')).toBeFocused();
        expect(await firstBlock()).toBe('mining-side');
        const tops = await page.evaluate(() => ({ side: document.querySelector('.mining-side').getBoundingClientRect().bottom, list: document.querySelector('.mining-list').getBoundingClientRect().top }));
        expect(tops.list).toBeGreaterThanOrEqual(tops.side);
        // 목록으로 돌아가면 고른 줄에 초점이 간다.
        await page.locator('[data-mining-return]').click();
        await expect(page.locator('.mining-list [data-mining-mineral="Ore_Gold"]')).toBeFocused();
    });

    test('N17 장소 상세의 표(암석 · 채집 식물 · 품질 분포)는 휴대폰에서 옆으로 밀지 않는다', async ({ page }) => {
        await openMining(page, '#mining?tab=location&loc=Stanton2b');
        await expect(page.locator('.mining-detail h3')).toBeVisible();
        const tables = await page.locator('.mining-side .mining-tablewrap').evaluateAll((wraps) => wraps.map((wrap) => wrap.scrollWidth - wrap.clientWidth));
        expect(tables.length).toBeGreaterThanOrEqual(5);
        expect(Math.max(...tables)).toBeLessThanOrEqual(0);
        expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
});

test('I12 광물 상세: 다음에 할 일은 "채광 다음 단계" 한 묶음에 한 번씩만 있고, 띠가 처음부터 있어 고를 때 목록이 밀리지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openMining(page);
    const bar = page.locator('#journey-mining');
    await expect(bar).toBeVisible();
    const listTop = () => page.locator('.mining-list').evaluate((node) => Math.round(node.getBoundingClientRect().top + window.scrollY));
    const before = await listTop();
    await page.locator('.mining-list [data-mining-mineral="Raw_Quantainium"]').click();
    const next = page.locator('.mining-detail .journey-mining-next');
    await expect(next.locator('strong')).toHaveText('채광 다음 단계');
    await expect(next.getByRole('button')).toHaveText(['정제소 찾기', '팔 곳 찾기', '제작에 쓰는 부품 보기', /AI로 채광 계획 검토/]);
    expect(await listTop()).toBe(before);
    // 같은 목적의 두 번째 단추 · 링크는 없다.
    await expect(page.locator('.mining-detail button, .mining-detail a').filter({ hasText: /정제소 찾기|팔 곳|시세 화면|청사진|부품 보기/ })).toHaveCount(3);
    await expect(page.locator('.mining-detail :is(a[href^="#market"], a[href^="#fabricator"])')).toHaveCount(0);
    await expect(page.locator('.mining-detail .mining-detail-actions')).toHaveCount(0);
    await next.getByRole('button', { name: '정제소 찾기' }).click();
    await expect(page.locator('#mining-view-ref')).toHaveAttribute('aria-selected', 'true');
});

test('N18 신호값: 잘못된 값 안내는 처음 한 번만 알림(role=alert)이고, 이어 입력하는 동안에는 되풀이하지 않는다', async ({ page }) => {
    await openMining(page, '#mining?tab=sig');
    const input = page.locator('#mining-sig-value');
    await input.pressSequentially('a');
    await expect(page.locator('#mining-sig-bad')).toHaveAttribute('role', 'alert');
    await input.pressSequentially('b');
    await expect(input).toHaveValue('ab');
    await expect.poll(() => page.locator('#mining-sig-bad').getAttribute('role')).toBeNull();
    await expect(page.locator('#mining-sig-value')).toHaveAttribute('aria-describedby', 'mining-sig-bad');
    await page.locator('#mining-sig-value').fill('3170');
    await expect(page.locator('#mining-sig-bad')).toHaveCount(0);
    await page.locator('#mining-sig-value').fill('x');
    await expect(page.locator('#mining-sig-bad')).toHaveAttribute('role', 'alert');
});

test('I07 쌓인 화면에서 상세 아래 목록을 보는 중 다시 그려져도 보던 자리가 그대로다', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await openMining(page, '#mining?m=Ore_Gold');
    await expect(page.locator('.mining-market dd')).not.toContainText('확인 중');
    const top = (selector) => page.locator(selector).evaluate((node) => Math.round(node.getBoundingClientRect().top));
    // 목록 안의 가격 보고 기준을 바꾼다 (목록과 상세를 모두 다시 그린다).
    await page.locator('#mining-age').evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const ageTop = await top('#mining-age');
    await page.locator('#mining-age').selectOption('7');
    await expect(page.locator('.mining-market dt')).toContainText('7일 이내');
    expect(Math.abs(await top('#mining-age') - ageTop)).toBeLessThanOrEqual(1);
    // 다른 화면에서 바뀐 값으로 뒤에서 다시 그릴 때.
    const row = '.mining-list tbody tr:nth-child(11) [data-mining-mineral]';
    await page.locator(row).evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const rowTop = await top(row);
    await page.evaluate(() => window.VOLT_TRADE_ENGINE.state.set({ maxAgeDays: 14 }));
    await expect(page.locator('.mining-market dt')).toContainText('14일 이내');
    expect(Math.abs(await top(row) - rowTop)).toBeLessThanOrEqual(1);
});

// ── 3차 (휴대폰 화면 점검) ──────────────────────────────────────────────────
test.describe('휴대폰 3차', () => {
    test.use(PHONE);
    test('광물 목록은 15줄씩 보이고 "더 보기"로 펼친다. 고르기 전 빈 안내 칸은 없다', async ({ page }) => {
        await openMining(page);
        const rows = page.locator('.mining-list tbody tr');
        const total = await rows.count();
        expect(total).toBeGreaterThan(30);
        const visible = () => rows.evaluateAll((list) => list.filter((row) => row.getBoundingClientRect().height > 0).length);
        expect(await visible()).toBe(15);
        const more = page.locator('[data-mining-more]');
        await expect(more).toHaveText('15개 더 보기');
        await more.click();
        expect(await visible()).toBe(30);
        // 새로 펼친 첫 줄로 초점이 간다.
        await expect(page.locator('.mining-list tbody tr:nth-child(16) .mining-rowbtn')).toBeFocused();
        await expect(more).toHaveText(`${total - 30}개 더 보기`);
        await more.click();
        expect(await visible()).toBe(total);
        await expect(more).toHaveCount(0);
        // 아무것도 고르지 않았을 때의 '고르면 나옵니다' 안내는 휴대폰에서 보이지 않는다.
        await expect(page.locator('.mining-pick')).toBeHidden();
        // 표 내보내기(CSV · 표 복사)는 접힌 줄까지 모두 담는다: 줄은 모두 그려져 있다.
        expect(await rows.count()).toBe(total);
        expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test('보기 탭 다섯 개는 같은 너비로 3 + 2 칸에 놓인다', async ({ page }) => {
        await openMining(page);
        // 찾기와 재기를 한 번에 한다: 자료가 도착해 화면을 다시 그리면 떨어져 나간 옛 단추를 재어 0 이 나온다.
        const boxes = await page.evaluate(() => [...document.querySelectorAll('#mining-app .mining-tab')].map((tab) => { const box = tab.getBoundingClientRect(); return { top: Math.round(box.top), width: Math.round(box.width), right: box.right }; }));
        expect(boxes).toHaveLength(5);
        const widths = boxes.map((box) => box.width);
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
        expect(new Set(boxes.slice(0, 3).map((box) => box.top)).size).toBe(1);
        expect(boxes[3].top).toBeGreaterThan(boxes[0].top);
        expect(boxes[3].top).toBe(boxes[4].top);
        expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(390);
    });
});
