const { test, expect } = require('@playwright/test');
const { mockApi, mockMapTextures, gotoSection, trackConsoleErrors } = require('./helpers');

// UI 개편 3단계(2026-12) 회귀 가드: 상호작용 안정성(초점 유지, 한글 조합, 뒤로 가기와 기록, 주소 정리, 검색).
// "내 함선 · 예산" 공용 선택은 tests/smoke/my-context.spec.js, 겹침 창과 뒤로 가기는 tests/smoke/overlay-history.spec.js.
const HOUR = 3600;
const BOX = [1, 2, 4, 8, 16, 24, 32];
const C2 = { v: 1, ship: 'c2-hercules', budget: null, system: null, maxAgeDays: 3, time: {}, boxes: null };

async function mockTrade(page, { state = C2 } = {}) {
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
    if (state) await page.addInitScript((saved) => {
        if (!window.localStorage.getItem('volt-helper-state-v1')) window.localStorage.setItem('volt-helper-state-v1', JSON.stringify(saved));
    }, state);
}
const hashNow = (page) => page.evaluate(() => window.location.hash);
const focusLost = (page) => page.evaluate(() => !document.activeElement || document.activeElement === document.body);

// 한글 조합(자모만 있는 중간 상태)을 CDP 로 만든다. during() 은 조합이 끝나기 전에 불린다.
async function composeKorean(page, selector, during) {
    const field = page.locator(selector);
    await field.focus();
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Input.imeSetComposition', { text: 'ㅌ', selectionStart: 1, selectionEnd: 1 });
        await page.waitForTimeout(250);
        await during();
        expect(await field.evaluate((node) => node === document.activeElement && node.isConnected)).toBe(true);
        await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
        await cdp.send('Input.insertText', { text: '' });
    } finally { await cdp.detach(); }
}

test.describe('3단계: 초점을 잃지 않는다', () => {
    test('공지 태그 필터를 눌러도 초점이 그 단추에 남는다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#notices');
        const second = page.locator('#notice-filters .notice-filter-btn').nth(1);
        const tag = await second.getAttribute('data-tag');
        await second.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator(`#notice-filters [data-tag="${tag}"]`)).toHaveAttribute('aria-pressed', 'true');
        expect(await page.evaluate(() => document.activeElement?.getAttribute('data-tag'))).toBe(tag);
        // 다시 전체로: 초점이 '전체' 단추에 남는다.
        await page.locator('#notice-filters [data-tag="all"]').focus();
        await page.keyboard.press('Enter');
        expect(await page.evaluate(() => document.activeElement?.getAttribute('data-tag'))).toBe('all');
    });

    test('공지 목록이 늦게 도착해 태그 단추 줄을 다시 그려도 초점이 같은 단추에 남는다', async ({ page }) => {
        await mockApi(page);
        // 공지 응답을 붙잡아 둔다: 그동안 화면은 저장소의 기본 공지로 단추 줄을 그려 둔다.
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await page.route('**/api/notices', async (route) => { await held; await route.fallback(); });
        await gotoSection(page, '#notices');
        const second = page.locator('#notice-filters .notice-filter-btn').nth(1);
        const tag = await second.getAttribute('data-tag');
        await second.focus();
        await second.evaluate((node) => { node.dataset.before = '1'; });
        const arrived = page.waitForResponse('**/api/notices');
        release();
        await arrived;
        // 줄이 새로 그려졌고(표시해 둔 예전 단추는 사라짐) 초점은 같은 태그의 새 단추에 있다.
        await expect(page.locator('#notice-filters [data-before]')).toHaveCount(0);
        expect(await page.evaluate(() => document.activeElement?.getAttribute('data-tag'))).toBe(tag);
        await page.keyboard.press('Enter');
        await expect(page.locator(`#notice-filters [data-tag="${tag}"]`)).toHaveAttribute('aria-pressed', 'true');
        expect(await page.evaluate(() => document.activeElement?.getAttribute('data-tag'))).toBe(tag);
    });

    test('함선 비교에 넣고 빼도 초점이 화면 안에 남는다', async ({ page }) => {
        await mockApi(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        await gotoSection(page, '#ships?view=cards');
        const toggles = page.locator('#ships-grid [data-compare-ship-id]');
        await toggles.nth(0).focus();
        await page.keyboard.press('Enter');
        expect(await focusLost(page)).toBe(false);
        await toggles.nth(1).focus();
        await page.keyboard.press('Enter');
        expect(await focusLost(page)).toBe(false);
        const chip = page.locator('[data-compare-remove]').first();
        await chip.focus();
        await page.keyboard.press('Enter');
        expect(await focusLost(page)).toBe(false);
        await page.locator('[data-compare-remove]').first().focus();
        await page.keyboard.press('Enter');
        expect(await focusLost(page)).toBe(false);
    });

    test('느린 연결: 함선 상세를 자료가 오기 전에 닫아도 초점이 연 단추로 돌아가고, 늦게 온 자료가 창을 다시 열지 않는다', async ({ page }) => {
        await mockApi(page);
        let release;
        const hold = new Promise((resolve) => { release = resolve; });
        await page.route(/\/data\/ship-(live-stats|market)\.js/, async (route) => { await hold; await route.fallback(); });
        await page.goto('/#ships?view=cards', { waitUntil: 'commit' });
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        const name = page.locator('#ships-grid .ship-name-btn').first();
        await name.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#global-modal.active .modal-card')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#global-modal.active')).toHaveCount(0);
        expect(await name.evaluate((node) => node === document.activeElement)).toBe(true);
        release();
        await page.waitForTimeout(600);
        await expect(page.locator('#global-modal.active')).toHaveCount(0);
        expect(await name.evaluate((node) => node === document.activeElement)).toBe(true);
    });

    test('로드아웃: 단추를 눌러도 초점이 남고, 되돌린 뒤 Ctrl+Shift+Z 로 다시 실행된다', async ({ page }) => {
        await mockApi(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
        await gotoSection(page, '#loadout');
        await page.locator('#loadout-ship-search').fill('asgard');
        await page.locator('[data-loadout-ship="anvl_asgard"]').click();
        await expect(page.locator('#loadout-ship-title')).toBeVisible();
        // 부품 하나를 바꾼다.
        await page.locator('.loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
        const picker = page.locator('.loadout-picker.loadout-swap');
        await expect(picker).toBeVisible();
        await picker.locator('tbody tr:not(.is-current) [data-loadout-pick]').first().click();
        await expect(picker).toHaveCount(0);
        expect(await focusLost(page)).toBe(false);
        const changed = page.locator('.loadout-slot.is-changed, .loadout-slot-row.is-changed');
        await expect(page.locator('[data-loadout-undo]')).toBeEnabled();
        const changedCount = await changed.count();
        // 구성 A/B · 되돌리기 단추: 누른 뒤에도 초점이 body 로 빠지지 않는다.
        await page.locator('[data-loadout-undo]').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('[data-loadout-redo]')).toBeEnabled();
        expect(await focusLost(page)).toBe(false);
        // 초점이 어디에 있든(본문 포함) Ctrl+Shift+Z 가 다시 실행한다.
        await page.keyboard.press('Control+Shift+Z');
        await expect(page.locator('[data-loadout-redo]')).toBeDisabled();
        await expect(page.locator('[data-loadout-undo]')).toBeEnabled();
        expect(await changed.count()).toBe(changedCount);
        await page.keyboard.press('Control+z');
        await expect(page.locator('[data-loadout-redo]')).toBeEnabled();
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('Control+Shift+Z');
        await expect(page.locator('[data-loadout-redo]')).toBeDisabled();
        for (const selector of ['.loadout-abbtn:not(.is-active)', '.loadout-tab:not(.is-active)']) {
            const button = page.locator(selector).first();
            if (!(await button.count())) continue;
            await button.focus();
            await page.keyboard.press('Enter');
            await page.waitForTimeout(150);
            expect(await focusLost(page), selector).toBe(false);
        }
    });

    test('로드아웃 부품 선택 창: 가격이 늦게 도착해도 초점이 창 안에 남는다', async ({ page }) => {
        await mockApi(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        let release;
        const hold = new Promise((resolve) => { release = resolve; });
        await page.route('**/api/uex/loadout-prices**', async (route) => { await hold; await route.fulfill({ json: { status: 'ok', data: {} } }); });
        await gotoSection(page, '#loadout');
        await page.locator('#loadout-ship-search').fill('asgard');
        await page.locator('[data-loadout-ship="anvl_asgard"]').click();
        await expect(page.locator('#loadout-ship-title')).toBeVisible();
        await page.locator('.loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
        const picker = page.locator('.loadout-picker.loadout-swap');
        await expect(picker).toBeVisible();
        const pick = picker.locator('tbody [data-loadout-pick]').nth(2);
        await pick.focus();
        const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest('.loadout-picker')));
        expect(await inside()).toBe(true);
        release();
        await page.waitForTimeout(700);
        await expect(picker).toBeVisible();
        expect(await inside()).toBe(true);
    });
});

test.describe('3단계: 한글 조합 중에 "결과 없음"이 깜빡이지 않는다', () => {
    test('공지 검색', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#notices');
        const cards = page.locator('#notices-list .notice-card');
        const before = await cards.count();
        expect(before).toBeGreaterThan(0);
        await composeKorean(page, '#notice-search', async () => {
            await expect(page.locator('#notices-list .notice-empty')).toHaveCount(0);
            expect(await cards.count()).toBe(before);
        });
    });

    test('함선DB 검색', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const rows = page.locator('#ships-grid [data-ship-id]');
        await expect(rows.first()).toBeVisible();
        const before = await rows.count();
        await composeKorean(page, '#ship-search', async () => { expect(await rows.count()).toBe(before); });
    });

    test('채광 검색', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#mining');
        await expect(page.locator('#mining-search')).toBeVisible();
        await composeKorean(page, '#mining-search', async () => { await expect(page.locator('#mining-app .mining-empty')).toHaveCount(0); });
    });

    test('제작 청사진 검색', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#fabricator');
        await expect(page.locator('#fab-q')).toBeVisible();
        await composeKorean(page, '#fab-q', async () => { await expect(page.locator('#fabricator-app .fab-empty')).toHaveCount(0); });
    });

    test('성계지도 검색', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await mockMapTextures(page);
        await gotoSection(page, '#starmap');
        await expect(page.locator('#starmap-q')).toBeVisible();
        await composeKorean(page, '#starmap-q', async () => { await expect(page.locator('#starmap-app')).not.toContainText('맞는 곳이 없습니다'); });
    });
});

test.describe('3단계: 뒤로 가기 기록이 겹치지 않는다', () => {
    test('무역 경로: 자세히를 열고 닫기를 되풀이해도 뒤로 가기 한 번에 이전 화면으로 간다', async ({ page }) => {
        await mockTrade(page);
        await gotoSection(page, '#about');
        await page.evaluate(() => { window.location.hash = '#routes'; });
        const open = page.locator('#routes-app [data-act="open"]').first();
        await expect(open).toBeVisible();
        for (let round = 0; round < 2; round += 1) {
            await page.locator('#routes-app [data-act="open"]').first().click();
            await expect(page.locator('#routes-detail')).toBeVisible();
            await page.locator('#routes-detail [data-act="close"]').first().click();
            await expect(page.locator('#routes-detail')).toHaveCount(0);
        }
        await expect.poll(() => hashNow(page)).toBe('#routes');
        // 닫은 뒤 초점은 보던 줄에 있다.
        await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-act'))).toBe('open');
        await page.goBack();
        await expect.poll(() => hashNow(page)).toBe('#about');
    });

    test('무역 경로: 자세히에서 브라우저 뒤로 가기는 목록으로 돌아온다', async ({ page }) => {
        await mockTrade(page);
        await gotoSection(page, '#routes');
        await page.locator('#routes-app [data-act="open"]').first().click();
        await expect(page.locator('#routes-detail')).toBeVisible();
        await page.goBack();
        await expect(page.locator('#routes-detail')).toHaveCount(0);
        await expect(page.locator('#routes')).toHaveClass(/active/);
    });

    test('임무: "목록으로" 뒤에 뒤로 가기를 눌러도 상세가 다시 열리지 않는다', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#about');
        await page.evaluate(() => { window.location.hash = '#missions'; });
        const row = page.locator('#missions-app [data-ms-open]').first();
        await expect(row).toBeVisible();
        await row.click();
        await expect(page.locator('#missions-app [data-ms-back]').first()).toBeVisible();
        await page.locator('#missions-app [data-ms-back]').first().click();
        await expect(page.locator('#missions-app [data-ms-back]')).toHaveCount(0);
        await page.goBack();
        await expect.poll(() => hashNow(page)).toBe('#about');
    });

    test('제작 청사진: "목록으로" 뒤에 뒤로 가기를 눌러도 상세가 다시 열리지 않는다', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await page.setViewportSize({ width: 390, height: 844 }); // 좁은 화면에서만 목록과 상세가 갈린다
        await gotoSection(page, '#about');
        await page.evaluate(() => { window.location.hash = '#fabricator'; });
        const row = page.locator('#fabricator-app [data-act="bp"]').first();
        await expect(row).toBeVisible();
        await row.click();
        const back = page.locator('#fabricator-app [data-act="back"]').first();
        await expect(back).toBeVisible();
        await back.click();
        await expect(page.locator('#fabricator-app [data-act="back"]')).toHaveCount(0);
        expect(await focusLost(page)).toBe(false);
        await page.goBack();
        await expect.poll(() => hashNow(page)).toBe('#about');
    });
});

test.describe('3단계: 주소와 검색', () => {
    test('?notice= 는 공지 창을 닫으면(단추 · Esc · 뒤로 가기) 주소에서 사라진다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#notices');
        const id = await page.locator('#notices-list [data-notice-id]').first().getAttribute('data-notice-id');
        for (const close of ['button', 'escape']) {
            await page.goto(`/?notice=${encodeURIComponent(id)}#notices`);
            await expect(page.locator('#global-modal.active [data-notice-reader-id]')).toBeVisible();
            if (close === 'button') await page.locator('#global-modal .modal-close').click();
            else await page.keyboard.press('Escape');
            await expect(page.locator('#global-modal.active')).toHaveCount(0);
            expect(new URL(page.url()).searchParams.has('notice'), close).toBe(false);
            expect(new URL(page.url()).hash).toBe('#notices');
            // 새로고침해도 다시 열리지 않는다.
            await page.reload();
            await page.waitForFunction(() => Boolean(window.VOLT_APP));
            await expect(page.locator('#global-modal.active')).toHaveCount(0);
        }
    });

    test('전역 검색: ↓ 로 모든 결과를 차례로 지나가고 ↑ 로 검색칸에 돌아온다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#about');
        await page.locator('#search-toggle').click();
        const input = page.locator('#global-search-input');
        await expect(input).toBeFocused();
        await input.fill('무역');
        const results = page.locator('#search-results .search-result');
        const count = await results.count();
        expect(count).toBeGreaterThanOrEqual(4);
        for (let index = 0; index < count; index += 1) {
            await page.keyboard.press('ArrowDown');
            await expect(results.nth(index)).toBeFocused();
        }
        await page.keyboard.press('ArrowDown');
        await expect(results.nth(count - 1)).toBeFocused();
        for (let index = count - 1; index > 0; index -= 1) await page.keyboard.press('ArrowUp');
        await expect(results.first()).toBeFocused();
        await page.keyboard.press('ArrowUp');
        await expect(input).toBeFocused();
    });

    test('전역 검색: 상품 결과는 사람이 읽는 이름으로 나오고, 고르면 그 상품을 고른 무역플래너가 열린다', async ({ page }) => {
        await mockApi(page);
        await page.route(/\/api\/uex\/commodities$/, (route) => route.fulfill({ json: { status: 'ok', data: [
            { id: 1, name: 'Gold', code: 'GOLD', category_name: 'Metal', is_visible: 1, is_available_live: 1 },
            { id: 2, name: 'Agricium', code: 'AGRI', category_name: 'Metal', is_visible: 1, is_available_live: 1 }] } }));
        await page.route(/\/api\/uex\/commodities\/2\/prices/, (route) => route.fulfill({ json: { status: 'ok', data: [
            { id_terminal: 101, terminal_name: 'Port A', id_commodity: 2, commodity_name: 'Agricium', price_buy: 100, price_sell: 0, date_modified: Math.floor(Date.now() / 1000) }] } }));
        await gotoSection(page, '#about');
        await page.locator('#search-toggle').click();
        await page.locator('#global-search-input').fill('아그리슘');
        const result = page.locator('#search-results .search-result', { has: page.locator('.search-result-type', { hasText: '무역품' }) }).first();
        await expect(result).toBeVisible();
        const title = (await result.locator('.search-result-title').textContent()).trim();
        expect(title).not.toMatch(/[_]|^[a-z]/);
        expect(title).toBe('아그리슘');
        await result.click();
        await expect(page).toHaveURL(/#trade-planner$/);
        await expect(page.locator('#uex-commodity-select')).toHaveValue('2');
    });
});

test.describe('3단계: 숫자와 단위는 줄바꿈으로 갈라지지 않는다', () => {
    test('공용 서식(SCU · aUEC)과 무역 화면의 글자는 줄바꿈 없는 공백을 쓴다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await mockTrade(page);
        await gotoSection(page, '#routes');
        await expect(page.locator('#routes-app [data-act="open"]').first()).toBeVisible();
        const formatted = await page.evaluate(() => [window.VOLT_HELPER.scu(184), window.VOLT_HELPER.price(12500), window.VOLT_HELPER.price(12500, { compact: true })]);
        expect(formatted[0]).toBe('184 SCU');
        expect(formatted[1]).toBe('12,500 aUEC');
        expect(formatted[2]).toMatch(/ aUEC$/);
        // 화면에 그려진 글자에 "숫자 + 보통 공백 + 단위"가 남아 있지 않다.
        const loose = await page.evaluate(() => {
            const found = [];
            const walker = document.createTreeWalker(document.getElementById('routes'), NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const match = /\d (SCU|aUEC)\b/.exec(node.nodeValue);
                if (match) found.push(node.nodeValue.trim().slice(0, 60));
            }
            return found;
        });
        expect(loose).toEqual([]);
        expect(errors).toEqual([]);
    });
});
