const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 상세필터: 인게임 구매/렌탈 가능(Erkul market 레이어 보유) 함선만 표시.
test.describe('함선 상세필터: 인게임 구매/렌탈 가능', () => {
    // 목록은 24척씩 나눠 그리므로 결과 수는 화면의 "검색 결과 N척"으로 센다.
    const total = async (page) => Number((await page.locator('#ship-results-summary strong').textContent()).replace(/\D/g, ''));

    test('토글 시 시장 없는 함선 제외, 있는 함선 유지', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships-grid .ship-card').first()).toBeVisible();
        await expect.poll(() => total(page)).toBe(248);

        await page.locator('#ship-advanced-toggle').click();
        const marketOnly = page.locator('#ship-market-only');
        await expect(marketOnly).toBeVisible();
        await marketOnly.check();

        // market 레이어 로드 완료 후 필터가 반영되면 결과 수가 줄어든다.
        await expect.poll(() => total(page), { timeout: 10000 }).toBeLessThan(248);
        // 창의 '보기' 단추에도 같은 수가 적힌다.
        await expect(page.locator('#ship-filter-apply')).toHaveText(`${await total(page)}척 보기`);
        // 활성 필터 카운트 배지 + 지울 수 있는 칩(사람이 읽는 이름).
        await expect(page.locator('#ship-filter-count')).toHaveText('1');
        await page.locator('#ship-filter-apply').click();
        await expect(page.locator('#ship-active-filters .v-chip')).toHaveText(['인게임 구매/렌탈 가능×']);
        // 시장 있는 함선(100i)은 유지, 시장 없는 함선(Javelin)은 제외.
        await page.locator('#ship-search').fill('Javelin');
        await expect(page.locator('#ships-grid .ship-card')).toHaveCount(0);
        await page.locator('#ship-search').fill('100i');
        await expect(page.locator('#ships-grid .ship-card', { hasText: '100i' })).toHaveCount(1);
    });

    test('필터 초기화로 해제', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships-grid .ship-card').first()).toBeVisible();
        await expect.poll(() => total(page)).toBe(248);

        await page.locator('#ship-advanced-toggle').click();
        await page.locator('#ship-market-only').check();
        await expect.poll(() => total(page), { timeout: 10000 }).toBeLessThan(248);

        await page.locator('#ship-filter-reset').click();
        await expect(page.locator('#ship-market-only')).not.toBeChecked();
        await expect.poll(() => total(page)).toBe(248);
        await expect(page.locator('#ship-filter-count')).toBeHidden();
    });
});
