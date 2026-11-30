const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// UI 개편 3단계(2026-12): 브라우저 '뒤로'는 화면을 떠나기 전에 열려 있는 겹침 창(대화상자 · 검색 · 메뉴 · 필터 창 · 부품 선택 창)부터 닫는다.
// 다른 방법(Esc · 닫기 단추)으로 닫은 뒤에는 기록이 겹쳐 쌓이지 않아, '뒤로' 한 번에 이전 화면으로 간다 (js/helper-common.js overlay).
const hashNow = (page) => page.evaluate(() => window.location.hash);

// 이전 화면(#about) → 대상 화면으로 온 뒤:
//  ① 열고 '뒤로' → 창만 닫히고 화면과 주소는 그대로  ② 열고 다른 방법으로 닫기를 두 번  ③ '뒤로' 한 번 → #about
async function checkOverlay(page, { hash, ready, open, opened, dismiss }) {
    await gotoSection(page, '#about');
    await page.evaluate((next) => { window.location.hash = next; }, hash);
    const section = hash.replace(/^#/, '').split('?')[0];
    await expect(page.locator(`#${section}`)).toHaveClass(/active/);
    if (ready) await ready();
    const address = await hashNow(page);
    await open();
    await expect(opened()).toBeVisible();
    await page.goBack();
    await expect(opened()).toHaveCount(0);
    await expect(page.locator(`#${section}`)).toHaveClass(/active/);
    expect(await hashNow(page)).toBe(address);
    for (let round = 0; round < 2; round += 1) {
        await open();
        await expect(opened()).toBeVisible();
        await dismiss();
        await expect(opened()).toHaveCount(0);
    }
    await expect(page.locator(`#${section}`)).toHaveClass(/active/);
    await page.goBack();
    await expect.poll(() => hashNow(page)).toBe('#about');
    await expect(page.locator('#about')).toHaveClass(/active/);
    // 앞으로 가면 대상 화면이 창 없이 돌아온다.
    await page.goForward();
    await expect(page.locator(`#${section}`)).toHaveClass(/active/);
    await expect(opened()).toHaveCount(0);
}

test.describe('뒤로 가기는 겹침 창부터 닫는다', () => {
    test('함선 상세 대화상자', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await mockApi(page);
        const name = page.locator('#ships-grid .ship-name-btn').first();
        await checkOverlay(page, {
            hash: '#ships?view=cards',
            ready: () => expect(name).toBeVisible(),
            open: () => name.click(),
            opened: () => page.locator('#global-modal.active .modal-card'),
            dismiss: () => page.keyboard.press('Escape'),
        });
        expect(errors).toEqual([]);
    });

    test('공지 대화상자', async ({ page }) => {
        await mockApi(page);
        await checkOverlay(page, {
            hash: '#notices',
            open: () => page.locator('#notices-list .notice-card').first().click(),
            opened: () => page.locator('#global-modal.active [data-notice-reader-id]'),
            dismiss: () => page.locator('#global-modal .modal-close').click(),
        });
    });

    test('전역 검색', async ({ page }) => {
        await mockApi(page);
        await checkOverlay(page, {
            hash: '#faq',
            open: () => page.locator('#search-toggle').click(),
            opened: () => page.locator('#search-overlay.active'),
            dismiss: () => page.keyboard.press('Escape'),
        });
    });

    test('휴대폰 메뉴 (390px)', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await checkOverlay(page, {
            hash: '#faq',
            open: () => page.locator('#hamburger').click(),
            opened: () => page.locator('#mobileMenu.active'),
            dismiss: () => page.locator('#mobileMenuClose').click(),
        });
    });

    for (const width of [1440, 390]) test(`함선DB 필터 창 (${width}px): 창 안에서 바꾼 필터와 주소는 뒤로 가기로 닫아도 남는다`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await mockApi(page);
        const panel = () => page.locator('#ship-filter-panel[data-open]');
        await checkOverlay(page, {
            hash: '#ships',
            ready: () => expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible(),
            open: () => page.locator('#ship-advanced-toggle').click(),
            opened: panel,
            dismiss: () => page.keyboard.press('Escape'),
        });
        await page.locator('#ship-advanced-toggle').click();
        await panel().locator('.cargo-filter-btn[data-cargo-min="500"]').click();
        await expect.poll(() => hashNow(page)).toContain('cargo=500');
        const filtered = await hashNow(page);
        const count = await page.locator('#ship-results-summary').textContent();
        await page.goBack();
        await expect(panel()).toHaveCount(0);
        await expect(page.locator('#ships')).toHaveClass(/active/);
        expect(await hashNow(page)).toBe(filtered);
        await expect(page.locator('.cargo-filter-btn[data-cargo-min="500"]')).toHaveAttribute('aria-pressed', 'true');
        expect(await page.locator('#ship-results-summary').textContent()).toBe(count);
    });

    test('휴대폰의 필터 시트 (임무, 390px)', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await mockApi(page, { fleet: true });
        const sheet = () => page.locator('#missions-app details.v-sheet-details[open]');
        await checkOverlay(page, {
            hash: '#missions',
            ready: () => expect(page.locator('#missions-app details.v-sheet-details > summary')).toBeVisible(),
            open: () => page.locator('#missions-app details.v-sheet-details > summary').click(),
            opened: sheet,
            dismiss: () => page.keyboard.press('Escape'),
        });
    });

    test('로드아웃 부품 선택 창', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockApi(page);
        await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
        await checkOverlay(page, {
            hash: '#loadout',
            ready: async () => {
                await page.locator('#loadout-ship-search').fill('asgard');
                await page.locator('[data-loadout-ship="anvl_asgard"]').click();
                await expect(page.locator('#loadout-ship-title')).toBeVisible();
            },
            open: () => page.locator('.loadout-slot:not(.is-parent) [data-loadout-open]').first().click(),
            opened: () => page.locator('.loadout-picker.loadout-swap'),
            dismiss: () => page.keyboard.press('Escape'),
        });
    });

    test('내 함선 · 예산 창', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockApi(page, { fleet: true });
        await checkOverlay(page, {
            hash: '#mining',
            ready: () => expect(page.locator('#mining [data-context-bar] .v-context-btn')).toBeVisible(),
            open: () => page.locator('#mining [data-context-bar] .v-context-btn').click(),
            opened: () => page.locator('#v-context-sheet[data-open]'),
            dismiss: () => page.keyboard.press('Escape'),
        });
    });
});

test('닫은 뒤 초점은 연 단추에 남는다: 기록을 정리하느라 초점을 잃지 않는다', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#ships?view=cards');
    const name = page.locator('#ships-grid .ship-name-btn').first();
    await name.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#global-modal.active .modal-card')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#global-modal.active')).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(name).toBeFocused();
    // 뒤로 가기로 닫아도 연 단추로 돌아온다.
    await page.keyboard.press('Enter');
    await expect(page.locator('#global-modal.active .modal-card')).toBeVisible();
    await page.goBack();
    await expect(page.locator('#global-modal.active')).toHaveCount(0);
    await expect(name).toBeFocused();
});

test('대화상자 안에서 다른 화면으로 넘어간 뒤: 뒤로 가기 한 번에 원래 화면으로 돌아오고 창은 다시 열리지 않는다', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await gotoSection(page, '#about');
    await page.evaluate(() => { window.location.hash = '#ships?view=cards&q=asgard'; });
    const name = page.locator('#ships-grid .ship-name-btn').first();
    await name.click();
    await page.locator('#global-modal.active [data-volt-open="loadout"]').click();
    await expect(page).toHaveURL(/#loadout$/);
    await expect(page.locator('#loadout-ship-title')).toBeVisible();
    await page.goBack();
    await expect(page.locator('#ships')).toHaveClass(/active/);
    await expect(page.locator('#global-modal.active')).toHaveCount(0);
    await page.goBack();
    await expect.poll(() => hashNow(page)).toBe('#about');
});

test('검색 결과로 공지를 열면: 뒤로 가기는 공지 창을 닫고, 한 번 더 누르면 이전 화면으로 간다', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#about');
    await page.evaluate(() => { window.location.hash = '#faq'; });
    await expect(page.locator('#faq')).toHaveClass(/active/);
    await page.locator('#search-toggle').click();
    await page.locator('#global-search-input').fill(await page.evaluate(() => window.VOLT_DATA.announcements[0].title.slice(0, 8)));
    const result = page.locator('#search-results .search-result[data-search-section="notices"]:not([data-search-item-id=""])').first();
    await expect(result).toBeVisible();
    await result.click();
    await expect(page.locator('#global-modal.active [data-notice-reader-id]')).toBeVisible();
    await page.goBack();
    await expect(page.locator('#global-modal.active')).toHaveCount(0);
    await expect(page.locator('#notices')).toHaveClass(/active/);
    await page.goBack();
    await expect(page.locator('#faq')).toHaveClass(/active/);
});
