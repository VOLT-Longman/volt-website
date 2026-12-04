const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 로드아웃 자료 정리 회귀 가드.
// - S3 트랙터 빔 4종: 게임 자료의 종류(Type)는 샐비징 헤드지만 발사 동작이 트랙터 빔뿐이라 화면에는 트랙터 빔으로 보인다.
//   장착 규칙은 게임의 종류(SalvageHead)를 그대로 따른다.
// - "Mining Modules" 기본 정의: 게임 자료에 설명·상점 이름이 비어 있는 견본이라 부품 찾기 목록에서 숨긴다.
const SUREGRIP_S3 = 'ae2b705a-10ff-4551-aa98-c9803194e17a';
const MINING_MODULES_TEMPLATE = 'c771d921-e4b1-4e45-85fa-8b517aca3d70';

async function openFinder(page) {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await gotoSection(page, '#loadout');
    await page.locator('[data-loadout-tab="finder"]').click();
}

test('로드아웃 부품 찾기: S3 트랙터 빔은 트랙터 빔 목록에 있고 샐비징 빔 목록에는 없다', async ({ page }) => {
    await openFinder(page);
    await page.locator('[data-loadout-finder-type="TractorBeam"]').click();
    await page.locator('#loadout-finder-search').fill('S3');
    await expect(page.locator(`.loadout-finderlist [data-loadout-detail="${SUREGRIP_S3}"]`)).toHaveCount(1);
    await page.locator(`.loadout-finderlist [data-loadout-detail="${SUREGRIP_S3}"]`).click();
    await expect(page.locator('.loadout-slot-label').first()).toContainText('트랙터 빔');
    await expect(page.locator('.loadout-slot-label').first()).not.toContainText('샐비징');
    await page.locator('#loadout-detail-close').click();

    await page.locator('[data-loadout-finder-type="SalvageHead"]').click();
    await page.locator('#loadout-finder-search').fill('');
    await expect(page.locator('.loadout-finderlist')).toBeVisible();
    await expect(page.locator(`.loadout-finderlist [data-loadout-detail="${SUREGRIP_S3}"]`)).toHaveCount(0);
});

test('로드아웃 부품 찾기: 게임 자료의 견본 정의(Mining Modules)는 채광 모듈 목록에 보이지 않는다', async ({ page }) => {
    await openFinder(page);
    await page.locator('[data-loadout-finder-type="MiningModifier"]').click();
    await expect(page.locator('.loadout-finderlist tbody tr').first()).toBeVisible();
    // 목록을 끝까지 펼친 뒤 확인한다.
    const more = page.locator('[data-loadout-finder-more]');
    while (await more.count()) await more.click();
    await expect(page.locator(`.loadout-finderlist [data-loadout-detail="${MINING_MODULES_TEMPLATE}"]`)).toHaveCount(0);
});

test('로드아웃 부품 찾기: 트랙터 빔 목록의 S3 트랙터 빔도 실제 종류(샐비징 헤드) 분류의 가격을 불러온다', async ({ page }) => {
    await mockApi(page);
    const categories = [];
    await page.route('**/api/uex/loadout-prices**', (route) => {
        const category = new URL(route.request().url()).searchParams.get('category');
        categories.push(category);
        const data = category === '110' ? { [SUREGRIP_S3]: [{ shop: 'Test Shop', place: 'Area18', system: 'Stanton', price: 12345 }] } : {};
        return route.fulfill({ json: { status: 'ok', data, byName: [] } });
    });
    await gotoSection(page, '#loadout');
    await page.locator('[data-loadout-tab="finder"]').click();
    await page.locator('[data-loadout-finder-type="TractorBeam"]').click();
    await page.locator('#loadout-finder-search').fill('S3');
    const row = page.locator('.loadout-finderlist tr', { has: page.locator(`[data-loadout-detail="${SUREGRIP_S3}"]`) });
    await expect(row.locator('.loadout-price').first()).toContainText('12,345');
    await expect(row.locator('.loadout-price.is-loot')).toHaveCount(0);
    expect(categories).toContain('67');
    expect(categories).toContain('110');
});
