const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');
const { expandEquipment } = require('./loadout-helpers');

// 로드아웃 샐비징: 헤드(SWeaponActionFireSalvageRepairParams)와 스크래퍼 모듈(SSalvageModifier)의
// 게임 자료 원래 값만 보여 준다. 헤드와 모듈을 합친 결합 효율·분당 SCU는 공식이 없어 만들지 않는다.
const ABRADE = '98e0e5ac-3a76-4f3f-be2f-7fabf65a8826'; // 어브레이드 스크래퍼 모듈: 추출 속도 0.15, 반경 3.5, 추출 효율 90%
const BALER = 'f8aabcb1-83b9-4b08-8846-acc77082cd4d'; // 베일러 샐비징 헤드

async function openVulture(page) {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('vulture');
    await page.locator('[data-loadout-ship="drak_vulture"]').click();
    await expandEquipment(page);
}

test('로드아웃 샐비징: 스크래퍼 모듈 교체창은 추출 속도·반경 배수·추출 효율을 원래 값으로 견주고 결합 효율은 계산하지 않는다', async ({ page }) => {
    await openVulture(page);
    await page.locator('[data-loadout-open*="hardpoint_salvage_subItem01"]').first().click();
    const head = page.locator('.loadout-opttable thead');
    await expect(head).toContainText('추출 속도 ×');
    await expect(head).toContainText('반경 배수 ×');
    await expect(head).toContainText('추출 효율 (%)');
    await expect(page.locator('.loadout-picker [data-loadout-salvage-note]')).toContainText('결합 효율은 게임 자료에 공식이 없어 계산하지 않습니다');
    const abrade = page.locator('.loadout-optrows tr', { has: page.locator(`[data-loadout-pick="${ABRADE}"]`) });
    await expect(abrade).toContainText('0.15');
    await expect(abrade).toContainText('3.5');
    await expect(abrade).toContainText('90');
    await expect(page.locator('.loadout-picker')).not.toContainText('SCU/분');
});

test('로드아웃 샐비징: 장착된 헤드 줄과 상세에 재료 효율·빔 최대 거리 원래 값과 안내를 보여 준다', async ({ page }) => {
    await openVulture(page);
    const headRow = page.locator('.loadout-slot', { hasText: '베일러 샐비징 헤드' }).first();
    await expect(headRow).toContainText('재료 효율');
    await headRow.locator('[data-loadout-open]').first().click();
    await expect(page.locator('.loadout-current-metrics')).toContainText('빔 최대 거리 (m)');
    await expect(page.locator('.loadout-current-metrics')).toContainText('150');
    await expect(page.locator('.loadout-current-metrics')).toContainText('최대 수리 속도');
    await page.locator(`.loadout-picker [data-loadout-detail="${BALER}"]`).first().click();
    const detail = page.locator('.loadout-detail');
    await expect(detail).toContainText('재료 효율 ×');
    await expect(detail).toContainText('출력 상승 시간 (s)');
    await expect(detail.locator('[data-loadout-salvage-note]')).toBeVisible();
});
