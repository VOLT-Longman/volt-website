const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// UI 개편 2단계(2026-12) 회귀 가드: 로드아웃 편집기의 디자인 시스템 정렬, 무역 화면의 "내 함선 · 예산" 첫 줄과 조건 칩,
// 휴대폰 한 줄 목록의 화면 길이, 휴대폰 필터 시트. 함선DB는 tests/smoke/ships-density.spec.js.
const HOUR = 3600;
const BOX = [1, 2, 4, 8, 16, 24, 32];
const C2 = { v: 1, ship: 'c2-hercules', budget: null, system: null, maxAgeDays: 3, time: {}, boxes: null };

async function mockTrade(page) {
    const now = Math.floor(Date.now() / 1000);
    const meta = { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() };
    const terminals = [
        { id: 1, type: 'commodity', name: 'Admin - ARC-L1', nick: 'ARC-L1', code: 'ARCL1', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
        { id: 12, type: 'commodity', name: 'TDD - Area 18', nick: 'TDD Area 18', code: 'TDA18', live: true, system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    ];
    const market = [
        { t: 1, c: 47, buy: 7000, stock: 500, sb: 5, box: BOX, at: now - 2 * HOUR },
        { t: 12, c: 47, sell: 8500, box: BOX, at: now - 5 * HOUR },
        { t: 12, c: 70, buy: 4000, stock: 200, sb: 4, box: BOX, at: now - 4 * HOUR },
        { t: 1, c: 70, sell: 5300, box: BOX, at: now - 6 * HOUR },
    ];
    const commodities = [{ id: 47, name: 'Laranite', code: 'LARA', kind: 'Metal', is_illegal: 0 }, { id: 70, name: 'Stims', code: 'STIM', kind: 'Vice', is_illegal: 0 }];
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/market**', (route) => route.fulfill({ json: { status: 'ok', data: market, meta } }));
    await page.route('**/api/uex/terminals**', (route) => route.fulfill({ json: { status: 'ok', data: terminals, meta } }));
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: commodities, meta } }));
    await page.addInitScript((saved) => {
        if (!window.localStorage.getItem('volt-helper-state-v1')) window.localStorage.setItem('volt-helper-state-v1', JSON.stringify(saved));
    }, C2);
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const sectionHeight = (page) => page.evaluate(() => Math.round(document.querySelector('.section.active').getBoundingClientRect().height));
// 색 v3: 조작 색은 시스템 블루(--accent*), 함대 빨강(--brand*)은 브랜드 자리 전용이다.
// isAccent = 둘 중 하나인지: 선택 표시 · 자료가 색이 아니라 밝기(tonal)로 표시되는지 볼 때 쓴다.
const isBrand = (color) => { const [r, g, b] = color.match(/\d+/g).map(Number); return r > 150 && g < 150 && b < 130 && r - g > 70; };
const isTint = (color) => { const [r, g, b] = color.match(/\d+/g).map(Number); return b > 150 && b - r > 70 && b - g > 40; };
const isAccent = (color) => isBrand(color) || isTint(color);

async function openAsgard(page) {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('asgard');
    await page.locator('[data-loadout-ship="anvl_asgard"]').click();
    await expect(page.locator('#loadout-ship-title')).toHaveText('앤빌 아스가르드');
}

test.describe('2단계: 로드아웃 편집기', () => {
    test('컨트롤 높이 · 선택 표시 · 주요 실행 하나가 디자인 시스템을 따른다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        await openAsgard(page);
        // 위쪽 컨트롤(함선 고르기 · 바로 가기)과 구성 작업 단추는 44px.
        const heights = await page.locator('.loadout-ship-select, .loadout-jump, .loadout-cart-shortcut, .loadout-work-actions .loadout-actions .btn')
            .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height)));
        expect(heights.length).toBeGreaterThanOrEqual(8);
        expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
        // 선택 표시는 강조색 채움 · 테두리가 아니라 밝은 면이다: 구성 A/B, 탭, 장비 분류.
        for (const selector of ['.loadout-abbtn.is-active', '.loadout-tab.is-active', '.loadout-category.is-active']) {
            const style = await page.locator(selector).first().evaluate((node) => { const cs = getComputedStyle(node); return { bg: cs.backgroundColor, border: cs.borderTopColor, color: cs.color, bottom: cs.borderBottomWidth }; });
            expect(isAccent(style.bg), `${selector} 배경 ${style.bg}`).toBe(false);
            expect(isAccent(style.border), `${selector} 테두리 ${style.border}`).toBe(false);
            expect(isAccent(style.color), `${selector} 글자 ${style.color}`).toBe(false);
        }
        // 탭은 공용 세그먼트 모양(둥근 틀 안의 칸)이고 role=tablist 는 그대로다.
        const tabs = page.locator('.loadout-dashboard .loadout-tabs').first();
        await expect(tabs).toHaveAttribute('role', 'tablist');
        expect(await tabs.evaluate((node) => getComputedStyle(node).borderRadius)).toBe('14px');
        // 구성 작업에서 채운 주요 실행은 '공유 링크 복사' 하나뿐이다.
        const primary = page.locator('.loadout-work-actions .btn-primary');
        await expect(primary).toHaveCount(1);
        await expect(primary).toHaveAttribute('data-loadout-share', '');
        expect(isTint(await primary.evaluate((node) => getComputedStyle(node).backgroundColor))).toBe(true);
        // 크기 꼬리표 · 장비 줄은 주황 채움 · 왼쪽 주황 테두리를 쓰지 않는다.
        const row = page.locator('.loadout-slot:not(.is-parent) .loadout-slot-row').first();
        const rowStyle = await row.evaluate((node) => { const cs = getComputedStyle(node); return { left: cs.borderLeftWidth, radius: cs.borderRadius }; });
        expect(rowStyle).toEqual({ left: '0px', radius: '12px' });
        expect(isAccent(await page.locator('.loadout-size').first().evaluate((node) => getComputedStyle(node).backgroundColor))).toBe(false);
        // 부품을 바꾸면 그 줄에만 강조 막대가 생긴다(현재 상태 표시).
        await page.locator('.loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
        const picker = page.locator('.loadout-picker.loadout-swap');
        await expect(picker).toBeVisible();
        expect(await picker.evaluate((node) => getComputedStyle(node).borderRadius)).toBe('26px');
        const current = picker.locator('tr.is-current').first();
        if (await current.count()) expect(isAccent(await current.evaluate((node) => getComputedStyle(node).backgroundColor))).toBe(false);
        await page.keyboard.press('Escape');
        await expect(picker).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('휴대폰 390px: 한 열, 아래에 붙는 바로 가기 줄, 부품 선택 시트의 필터 칩을 모두 누를 수 있다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openAsgard(page);
        expect(await sideways(page)).toBeLessThanOrEqual(1);
        // 바로 가기(장비 편집 · 전력 분배 · 장바구니)는 화면 아래에 붙어 따라온다.
        const bar = page.locator('.loadout-quickbar');
        await page.evaluate(() => window.scrollTo(0, 2400));
        const barBox = await bar.boundingBox();
        expect(Math.abs(barBox.y + barBox.height - 844)).toBeLessThanOrEqual(1);
        expect(barBox.width).toBe(390);
        await expect(bar.locator('button')).toHaveCount(3);
        // 위에는 함선 고르기와 핵심 수치가 붙어 있다.
        await expect(page.locator('.loadout-topbar .loadout-kpis')).toBeVisible();
        expect((await page.locator('.loadout-ship-select').boundingBox()).y).toBeLessThan(140);

        await bar.locator('[data-loadout-jump="equipment"]').click();
        await page.locator('.loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
        const picker = page.locator('.loadout-picker.loadout-swap');
        await expect(picker).toBeVisible();
        // 아래에서 올라오는 시트: 화면 아래에 붙고 위쪽 모서리가 둥글다.
        const sheet = await picker.boundingBox();
        expect(Math.abs(sheet.y + sheet.height - 844)).toBeLessThanOrEqual(1);
        expect(sheet.y).toBeGreaterThan(20);
        // 필터 칩 줄은 옆으로 미는 한 줄이다: 모든 칩을 화면 안으로 가져와 누를 수 있다(잘려서 못 누르는 칩이 없다).
        const filters = picker.locator(':scope > .loadout-filters');
        const scroll = await filters.evaluate((node) => ({ overflow: getComputedStyle(node).overflowX, wrap: getComputedStyle(node).flexWrap, wide: node.scrollWidth > node.clientWidth }));
        expect(scroll).toEqual({ overflow: 'auto', wrap: 'nowrap', wide: true });
        const chips = filters.locator('.loadout-chip');
        const count = await chips.count();
        expect(count).toBeGreaterThanOrEqual(8);
        for (let index = 0; index < count; index += 1) {
            await chips.nth(index).evaluate((node) => node.scrollIntoView({ block: 'nearest', inline: 'center' }));
            const box = await chips.nth(index).boundingBox();
            expect(box.x, `칩 ${index} 왼쪽`).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, `칩 ${index} 오른쪽`).toBeLessThanOrEqual(390);
            expect(box.height, `칩 ${index} 높이`).toBeGreaterThanOrEqual(44);
        }
        // 맨 끝 칩(상점 판매만)을 실제로 눌러 본다.
        const last = filters.locator('[data-loadout-buyable]');
        await last.click();
        await expect(filters.locator('[data-loadout-buyable]')).toHaveClass(/is-active/);
        expect(await sideways(page)).toBeLessThanOrEqual(1);
    });
});

test.describe('2단계: 무역 화면의 내 함선 · 예산 첫 줄과 조건 칩', () => {
    for (const [name, hash, root] of [['한 번 왕복', '#routes', '#routes-app .routes-mine'], ['여러 곳 돌기', '#routes?tab=tour', '#tours-app .tours-mine'], ['시세', '#market', '#market-app .market-mine']]) {
        for (const width of [1440, 390]) {
            test(`${name} ${width}px: 함선과 예산이 첫 화면에 바로 보이고, 조건 칩 줄이 넘치지 않는다`, async ({ page }) => {
                const errors = trackConsoleErrors(page);
                await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
                await mockTrade(page);
                await gotoSection(page, hash);
                const mine = page.locator(root);
                await expect(mine).toBeVisible();
                // "바꾸기"를 누르지 않아도 함선 선택과 예산 입력이 화면 안에 있다.
                const ship = mine.locator('select').first();
                const budget = mine.locator('input[type="text"]').first();
                await expect(ship).toBeInViewport();
                await expect(budget).toBeInViewport();
                await expect(ship).toHaveValue('c2-hercules');
                // 조건 줄은 접혀 있고, 나머지 조건이 칩으로 보인다.
                const details = mine.locator('details').first();
                await expect(details).not.toHaveAttribute('open');
                const row = details.locator('> summary.helper-condition');
                await expect(row.locator('.helper-cond-chip')).toHaveText(['전체 항성계', '3일 이내 가격']);
                // 화면 · 구역 · 줄 어디에서도 옆으로 넘치지 않는다.
                expect(await sideways(page)).toBeLessThanOrEqual(1);
                const fit = await row.evaluate((node) => {
                    const panel = node.closest('section').getBoundingClientRect();
                    return [...node.children].every((child) => { const box = child.getBoundingClientRect(); return box.left >= panel.left - 1 && box.right <= panel.right + 1; });
                });
                expect(fit).toBe(true);
                expect(await mine.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
                // 칩을 누르면 구역이 펼쳐지고 그 조건의 입력으로 초점이 간다.
                await row.locator('.helper-cond-chip[data-cond="system"]').click();
                await expect(details).toHaveAttribute('open', '');
                await expect(mine.locator('[data-cond-field="system"]')).toBeFocused();
                // 키보드: 줄(summary)에서 Enter 로 접고 편다.
                await row.focus();
                await page.keyboard.press('Enter');
                await expect(details).not.toHaveAttribute('open');
                expect(await sideways(page)).toBeLessThanOrEqual(1);
                expect(errors).toEqual([]);
            });
        }
    }

    test('영문 390px: 긴 낱말에도 내 함선 · 예산 구역이 옆으로 넘치지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addInitScript(() => { if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', 'en'); });
        await mockTrade(page);
        for (const [hash, root] of [['#routes', '#routes-app .routes-mine'], ['#routes?tab=tour', '#tours-app .tours-mine'], ['#market', '#market-app .market-mine']]) {
            await gotoSection(page, hash);
            const mine = page.locator(root);
            await expect(mine.locator('.helper-cond-chip').first()).toHaveText('All systems');
            expect(await mine.evaluate((node) => node.scrollWidth - node.clientWidth), hash).toBeLessThanOrEqual(1);
            // 예산 입력과 빠른 단추가 구역 안에 있다.
            const fit = await mine.evaluate((node) => {
                const panel = node.getBoundingClientRect();
                return [...node.querySelectorAll('select, input, .trade-budget-actions button')].filter((child) => child.getClientRects().length)
                    .every((child) => child.getBoundingClientRect().right <= panel.right - 8);
            });
            expect(fit, hash).toBe(true);
            expect(await sideways(page), hash).toBeLessThanOrEqual(1);
        }
    });

    test('무역 경로 390px: 결과 카드는 핵심 숫자(시간당 이익 · 이익)가 맨 위에 온다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockTrade(page);
        await gotoSection(page, '#routes');
        const card = page.locator('#routes-table tbody tr').first();
        await expect(card).toBeVisible();
        const tops = await card.evaluate((row) => {
            const top = (selector) => Math.round(row.querySelector(selector).getBoundingClientRect().top);
            return { perHour: top('td:nth-child(6)'), profit: top('td:nth-child(4)'), route: top('th'), cargo: top('td:nth-child(3)') };
        });
        expect(tops.perHour).toBe(tops.profit);
        expect(tops.perHour).toBeLessThan(tops.route);
        expect(tops.route).toBeLessThan(tops.cargo);
        // 이익은 색이 아니라 굵기로 강조한다.
        const strong = await card.locator('td:nth-child(6) > strong').evaluate((node) => { const cs = getComputedStyle(node); return { weight: Number(cs.fontWeight), color: cs.color }; });
        expect(strong.weight).toBeGreaterThanOrEqual(700);
        expect(isAccent(strong.color)).toBe(false);
    });

    test('무역 플래너 390px: 화면 제목과 겹치는 안쪽 제목 · 단계 줄 · 모바일 안내가 없다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoSection(page, '#trade-planner');
        await expect(page.locator('#trade-planner .section-header h2')).toBeVisible();
        await expect(page.locator('#trade-planner .trade-planner-header h3')).toBeHidden();
        await expect(page.locator('#trade-planner .planner-steps')).toBeHidden();
        await expect(page.locator('#trade-planner .planner-mobile-hint')).toBeHidden();
        // 첫 필수 입력(함선 검색)이 첫 화면 안에 있다.
        await expect(page.locator('#logistics-ship-picker input').first()).toBeInViewport();
        // 넓은 화면에서는 안쪽 제목과 단계 줄이 그대로 있다.
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(page.locator('#trade-planner .trade-planner-header h3')).toBeVisible();
        await expect(page.locator('#trade-planner .planner-steps')).toBeVisible();
    });
});

test.describe('2단계: 휴대폰 한 줄 목록과 필터 시트', () => {
    // 화면 본문(섹션) 높이 예산. 개편 전(390×844): 채광 7,289 · 개인 장비 7,522 · 임무 8,567 · 제작 2,248 · 운송 계약 4,188px.
    for (const [hash, budget, rows] of [
        ['#mining', 4800, '.mining-table tbody tr'],
        ['#gear', 2700, '.gear-list tbody tr'],
        ['#missions', 4300, '.missions-tile'],
        ['#fabricator', 2100, '.fab-list > li'],
        ['#hauling', 3100, '.hauling-table tbody tr'],
    ]) {
        test(`${hash} 390px: 본문 길이가 ${budget}px 아래이고 옆으로 넘치지 않는다`, async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 844 });
            await mockApi(page, { fleet: true });
            await gotoSection(page, hash);
            await expect(page.locator(rows).first()).toBeVisible({ timeout: 15000 });
            await page.evaluate(() => document.fonts.ready);
            expect(await sectionHeight(page)).toBeLessThan(budget);
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            // 한 줄(카드)이 화면 폭을 넘지 않는다.
            const wide = await page.locator(rows).evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().right > window.innerWidth + 1).length);
            expect(wide).toBe(0);
        });
    }

    test('임무 390px: 걸러 보기는 아래 시트로 열리고 Esc · 바깥 누르기 · 결과 보기로 닫힌다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#missions');
        const tiles = page.locator('.missions-tile');
        await expect(tiles.first()).toBeVisible({ timeout: 15000 });
        await expect(tiles).toHaveCount(15); // 휴대폰은 15건씩
        const filters = page.locator('details.missions-filters');
        const summary = filters.locator('> summary');
        await expect(filters).not.toHaveAttribute('open');
        await summary.focus();
        await page.keyboard.press('Enter');
        await expect(filters).toHaveAttribute('open', '');
        const box = await filters.boundingBox();
        expect(Math.abs(box.y + box.height - 844)).toBeLessThanOrEqual(1);
        expect(box.width).toBe(390);
        expect(await filters.evaluate((node) => getComputedStyle(node).position)).toBe('fixed');
        // 초점은 시트 안에서 돈다: 머리에서 Shift+Tab → 마지막(결과 보기), 거기서 Tab → 머리.
        await summary.focus();
        await page.keyboard.press('Shift+Tab');
        await expect(filters.locator('[data-sheet-done]')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(summary).toBeFocused();
        // 칩 하나를 켜면 머리에 적용한 수가 적힌다.
        await filters.locator('.missions-chip').first().click();
        await expect(filters).toHaveAttribute('open', '');
        await expect(summary).toContainText('1');
        // Esc: 닫히고 초점은 머리로.
        await page.keyboard.press('Escape');
        await expect(filters).not.toHaveAttribute('open');
        await expect(summary).toBeFocused();
        await expect(summary).toContainText('1');
        // 바깥 누르기: 시트만 닫히고 뒤의 임무는 열리지 않는다.
        await summary.click();
        await expect(filters).toHaveAttribute('open', '');
        await page.mouse.click(195, 60);
        await expect(filters).not.toHaveAttribute('open');
        await expect(page.locator('#missions-detail-title, [data-ms-detail]')).toHaveCount(0);
        // 결과 보기 단추.
        await summary.click();
        await filters.locator('[data-sheet-done]').click();
        await expect(filters).not.toHaveAttribute('open');
        expect(await sideways(page)).toBeLessThanOrEqual(1);
    });

    test('넓은 화면에서는 필터가 예전처럼 그 자리에서 펼쳐진다(시트 아님)', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#missions');
        const filters = page.locator('details.missions-filters');
        await expect(page.locator('.missions-tile').first()).toBeVisible({ timeout: 15000 });
        await expect(page.locator('.missions-tile')).toHaveCount(30);
        await filters.locator('> summary').click();
        await expect(filters).toHaveAttribute('open', '');
        expect(await filters.evaluate((node) => getComputedStyle(node).position)).not.toBe('fixed');
        await expect(filters.locator('[data-sheet-done]')).toBeHidden();
    });
});
