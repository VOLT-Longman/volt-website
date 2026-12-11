const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 로드아웃 첫 화면의 함선 고르기 목록(사진 221장): 화면 가까이 온 카드의 사진만 받는다.
// 브라우저 기본 지연만 쓰던 때는 PC 폭에서 처음에 90장쯤 받았다.
const cards = (page) => page.locator('#loadout-ship-results .loadout-shipcard');
const withSrc = (page) => page.locator('#loadout-ship-results .loadout-shipcard img[src]');
const waiting = (page) => page.locator('#loadout-ship-results .loadout-shipcard img[data-loadout-thumb]');

async function openLoadout(page) {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await gotoSection(page, '#loadout');
    await expect(cards(page).first()).toBeVisible();
}

test.describe('로드아웃 함선 사진 지연 받기 (PC 1366)', () => {
    test.use({ viewport: { width: 1366, height: 768 } });

    test('처음에는 화면 가까이의 사진만 받고, 자리는 미리 잡혀 있으며, 내려가면 나머지도 받는다', async ({ page }) => {
        await openLoadout(page);
        const total = await cards(page).count();
        expect(total).toBeGreaterThan(150);
        // 화면에 보이는 첫 카드는 사진이 들어온다.
        await expect(cards(page).first().locator('img')).toHaveAttribute('src', /-thumbnail\.webp$/);
        await expect.poll(() => withSrc(page).count()).toBeGreaterThan(5);
        const early = await withSrc(page).count();
        expect(early).toBeLessThan(60);
        expect(await waiting(page).count()).toBe(total - early);
        // 아직 안 받은 사진도 받은 사진과 같은 크기의 자리를 차지한다(받을 때 밀리지 않는다).
        const sizes = await page.evaluate(() => {
            const box = (img) => { const rect = img.getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; };
            return { loaded: box(document.querySelector('#loadout-ship-results img[src]')), pending: box(document.querySelector('#loadout-ship-results img[data-loadout-thumb]')) };
        });
        expect(sizes.pending).toEqual(sizes.loaded);
        expect(sizes.pending[1]).toBeGreaterThan(40);
        // 맨 아래로 내려가면 마지막 카드의 사진도 받는다.
        const last = cards(page).last();
        await last.scrollIntoViewIfNeeded();
        await expect(last.locator('img')).toHaveAttribute('src', /-thumbnail\.webp$/);
        await expect(last.locator('img')).toHaveJSProperty('complete', true);
    });

    test('다시 그려도(검색) 이미 받은 사진은 바로 들어 있다', async ({ page }) => {
        await openLoadout(page);
        const first = cards(page).first();
        await expect(first.locator('img')).toHaveAttribute('src', /-thumbnail\.webp$/);
        const id = await first.getAttribute('data-loadout-ship');
        await page.locator('[data-loadout-ship-kind="ship"]').click();
        // 새로 그린 직후(관찰자가 돌기 전)에도 src 가 있다.
        const same = page.locator(`#loadout-ship-results [data-loadout-ship="${id}"] img`);
        expect(await same.getAttribute('src')).toMatch(/-thumbnail\.webp$/);
    });
});

test.describe('로드아웃 함선 사진 지연 받기 (휴대폰 390)', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('목록 칸 안에서 스크롤해도 사진을 받는다', async ({ page }) => {
        await openLoadout(page);
        await expect(cards(page).first().locator('img')).toHaveAttribute('src', /-thumbnail\.webp$/);
        const total = await cards(page).count();
        expect(await withSrc(page).count()).toBeLessThan(Math.min(40, total));
        const last = cards(page).last();
        await last.scrollIntoViewIfNeeded();
        await expect(last.locator('img')).toHaveAttribute('src', /-thumbnail\.webp$/);
    });
});
