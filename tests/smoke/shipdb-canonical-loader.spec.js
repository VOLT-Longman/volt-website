const { test, expect } = require('@playwright/test');
const { SHIPS_ALL, mockApi, gotoSection } = require('./helpers');

// ShipDB canonical 로더 — canonical이 유일 경로다(R2에서 듀얼리드 플래그 제거).
// 핵심 계약: core 계층은 manifest SHA-256 검증을 통과해야만 함께 적용된다.
test.describe('ShipDB canonical 로더', () => {
    test('함선DB가 canonical 데이터로 렌더된다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, SHIPS_ALL);
        // Every public canonical ship gets a card (not merely "at least one").
        const expected = await page.evaluate(() => window.VOLT_SHIPDB_CANONICAL.load().then(() => window.VOLT_SHIPDB_CANONICAL.publicShipIds().size));
        expect(expected).toBeGreaterThan(0);
        await expect(page.locator('#ships-grid [data-compare-ship-id]')).toHaveCount(expected);
    });

    test('core 8계층은 무결성 검증으로 함께 로드한다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, SHIPS_ALL);
        const store = await page.evaluate(() => window.VOLT_SHIPDB_CANONICAL.load().then((s) => ({
            canonical: s.canonical && s.canonical.count,
            localization: s.localization && s.localization.count,
            operational: s.operational && s.operational.count,
            aliases: s.editionAliases && s.editionAliases.count,
            rsiOfficial: s.rsiOfficial && s.rsiOfficial.count,
            rsiLocalization: s.rsiLocalization && s.rsiLocalization.count,
            roleLocalization: s.roleLocalization && s.roleLocalization.summary && s.roleLocalization.summary.total,
            filterTaxonomy: s.filterTaxonomy && s.filterTaxonomy.summary && s.filterTaxonomy.summary.totalRoles,
        })));
        expect(store).toEqual({ canonical: 221, localization: 221, operational: 221, aliases: 7, rsiOfficial: 27, rsiLocalization: 27, roleLocalization: 67, filterTaxonomy: 67 });
        expect(await page.evaluate(() => window.VOLT_SHIPDB_CANONICAL.publicShipIds().size)).toBe(248);
    });

    test('canonical 로드가 한 번 실패해도 다시 시도 버튼으로 카드가 복구된다', async ({ page }) => {
        await mockApi(page);
        let failures = 0;
        await page.route('**/data/canonical/ships-canonical.json*', (route) => {
            if (failures === 0) { failures++; return route.fulfill({ status: 503, body: '' }); }
            return route.fallback();
        });
        await gotoSection(page, SHIPS_ALL);
        const retry = page.locator('#ships-grid [data-retry-canonical]');
        await expect(retry).toBeVisible();
        await expect(page.locator('#ships-grid [data-compare-ship-id]')).toHaveCount(0);
        await retry.click();
        await expect(page.locator('#ships-grid [data-compare-ship-id]').first()).toBeVisible();
        expect(await page.locator('#ships-grid [data-compare-ship-id]').count()).toBeGreaterThan(100);
        expect(failures).toBe(1);
    });

    test('canonical 로드 후에도 함선 카드가 정상 렌더된다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, SHIPS_ALL);
        // 소비처 배선(price·crew·cargo·focus·tags·role 이관) 후에도 카드 렌더는 안정적이다.
        // A canonical-only field (role localization) must reach the card.
        const card = page.locator('[data-ship-id="freelancer"]');
        await expect(card.locator('.ship-tag-size')).toHaveCount(1);
        await expect(card.locator('.ship-card-role-detail')).toHaveText('소규모 화물');
    });
});
