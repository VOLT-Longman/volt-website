const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');
const { expandEquipment } = require('./loadout-helpers');

// 로드아웃: 게임 자료에 이미 있는 수치를 그대로 보여 주는 칸(실드 저항·흡수, 파워 플랜트·쿨러 시그니쳐,
// 채광 레이저 거리, 탄창 피해·비우는 시간, 탄 도달 거리)의 회귀 가드.
// 합친 유효 내구도·과열 위험처럼 게임 자료에 없는 계산은 만들지 않는다.
const PREDATOR = 'fac5a97f-64bf-450e-a2f2-90e4da5ccf73'; // APAR_BallisticScatterGun_S3: 발당 발열 0인 실탄 무기

async function openShip(page, query, cls) {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill(query);
    await page.locator(`[data-loadout-ship="${cls}"]`).click();
    await expandEquipment(page);
}

test('로드아웃 무기 상세: 탄 도달 거리, 탄창 피해·비우는 시간을 따로 보여 주고 지속 DPS는 그대로다', async ({ page }) => {
    await openShip(page, 'asgard', 'anvl_asgard');
    const sustainBefore = await page.locator('.loadout-kpi', { hasText: '지속 DPS' }).locator('strong').innerText();
    await page.locator('[data-loadout-tab="weapons"]').click();
    const table = page.locator('.loadout-weapontable');
    await expect(table.locator('thead')).toContainText('탄 도달 거리');
    await expect(table.locator('thead')).not.toContainText('사거리');
    await expect(table.locator('thead')).toContainText('탄창 피해');
    await expect(table.locator('thead')).toContainText('탄창 비우는 시간');
    // 옐로재킷 GT-210: 탄약 4,440발 × 1발 피해 → 탄창 피해, 분당 발사로 다 쏘는 시간
    const gatling = table.locator('tbody tr', { has: page.locator('td[data-label="탄약"]', { hasText: /^4,440$/ }) });
    await expect(gatling.locator('td[data-label="탄창 피해"]')).toHaveText('33,566');
    await expect(gatling.locator('td[data-label="탄창 비우는 시간"]')).toHaveText('166.5초');
    // 에너지 무기(탄약 없음)는 탄창 칸이 비어 있다.
    const panther = table.locator('tbody tr', { hasText: 'CF-337' });
    await expect(panther.locator('td[data-label="탄창 피해"]')).toHaveText('—');
    await expect(page.locator('.loadout-weapon-notes')).toContainText('실제로 맞힐 수 있는 거리');
    await expect(page.locator('.loadout-kpi', { hasText: '지속 DPS' }).locator('strong')).toHaveText(sustainBefore);
});

test('로드아웃: 발당 발열 자료가 없는 실탄 무기는 「실탄 무기: 발열 자료 없음」으로 표시한다', async ({ page }) => {
    await openShip(page, 'asgard', 'anvl_asgard');
    await page.locator('.loadout-slot:not(.is-parent)', { hasText: 'CF-337 판터 리피터' }).first().locator('[data-loadout-open]').click();
    await page.locator(`.loadout-optrows [data-loadout-pick="${PREDATOR}"]`).click();
    await page.locator('[data-loadout-tab="weapons"]').click();
    const row = page.locator('.loadout-weapontable tbody tr', { has: page.locator('td[data-label="오래 쏠 때"]', { hasText: '실탄 무기: 발열 자료 없음' }) });
    await expect(row).toHaveCount(1);
    // 산탄: 순간 DPS와 지속 DPS가 같다(탄약 소진을 지속 DPS에 넣지 않는다).
    await expect(row.locator('td[data-label="DPS"]')).toHaveText(await row.locator('td[data-label="지속 DPS"]').innerText());
    await expect(row.locator('td[data-label="탄창 피해"]')).not.toHaveText('—');
});

test('로드아웃 실드: 방어 구역과 교체창에 피해 종류별 저항·흡수와 붕괴 후 재생 지연을 보여 준다', async ({ page }) => {
    await openShip(page, 'asgard', 'anvl_asgard');
    const defense = page.locator('.loadout-overview-column.is-defense');
    // 피해 종류(열)마다 저항·흡수(행)를 게임 자료의 최소–최대 범위로 적는다.
    const resist = defense.locator('.loadout-shield-resist');
    await expect(resist.locator('thead th')).toHaveText(['물리', '에너지', '디스토션']);
    await expect(resist.locator('tbody th')).toHaveText(['저항', '흡수']);
    for (const cell of await resist.locator('tbody td').all()) await expect(cell).toHaveText(/^\d+(–\d+)?%(, \d+(–\d+)?%)*$/);
    await expect(defense).not.toContainText('유효 내구도');
    await page.locator('.loadout-group.is-shield .loadout-slot').first().locator('[data-loadout-open]').click();
    const head = page.locator('.loadout-opttable thead');
    await expect(head).toContainText('물리 저항 (%)');
    // 다섯째 열부터는 「상세 수치」를 켜야 보인다.
    await expect(page.locator('.loadout-opttable thead th', { hasText: '물리 흡수 (%)' })).toBeHidden();
    await page.locator('.loadout-picker-baseline summary').click();
    await page.locator('#loadout-all-metrics').check();
    await expect(page.locator('.loadout-opttable thead th', { hasText: '물리 흡수 (%)' })).toBeVisible();
    await expect(head).toContainText('에너지 흡수 (%)');
    await expect(head).toContainText('실드 붕괴 후 재생 지연 (s)');
    // 저항은 게임 자료의 최소–최대 범위로 적는다.
    await expect(page.locator('.loadout-optrows tr.is-current .loadout-cmp-cell', { hasText: '물리 저항' }).locator('b')).toHaveText(/^\d+(–\d+)?$/);
});

test('로드아웃 파워 플랜트·쿨러 교체창: EM·IR 시그니쳐와 부품 내구도 열, 냉각 사용량은 고정 값 없음으로 안내', async ({ page }) => {
    await openShip(page, 'asgard', 'anvl_asgard');
    await expect(page.locator('.loadout-cooling-use').first()).toContainText('냉각 사용량');
    await expect(page.locator('.loadout-cooling-use').first()).toContainText('고정 값 없음');
    for (const group of ['power', 'cooler']) {
        await page.locator(`.loadout-group.is-${group} .loadout-slot`).first().locator('[data-loadout-open]').click();
        const head = page.locator('.loadout-opttable thead');
        await expect(head).toContainText('EM 시그니쳐');
        await expect(head).toContainText('IR 시그니쳐');
        await expect(head).toContainText('부품 내구도');
        await page.keyboard.press('Escape');
        await expect(page.locator('.loadout-picker')).toHaveCount(0);
    }
});

test('로드아웃 채광 레이저: 최적 거리·최대 거리·최소 레이저 스로틀로 적고 탄 도달 거리라고 부르지 않는다', async ({ page }) => {
    await openShip(page, 'prospector', 'misc_prospector');
    const mining = page.locator('.loadout-group.is-mining');
    await expect(mining).toContainText('최적 거리');
    await expect(mining).toContainText('최대 거리');
    await expect(mining).not.toContainText('탄 도달 거리');
    await page.locator('[data-loadout-tab="finder"]').click();
    await page.locator('[data-loadout-finder-type="WeaponMining"]').click();
    const first = page.locator('.loadout-finderlist tbody tr').first();
    await expect(first).toContainText('최적 거리');
    await expect(first).toContainText('최소 레이저 스로틀');
    await expect(first).not.toContainText('사거리');
});

test('로드아웃 부품 찾기: 한 종류의 부품을 교체창과 같은 열의 표로 견주고, 열 제목으로 정렬한다', async ({ page }) => {
    await openShip(page, 'prospector', 'misc_prospector');
    await page.locator('[data-loadout-tab="finder"]').click();
    await page.locator('[data-loadout-finder-type="Shield"]').click();
    const table = page.locator('table.loadout-finderlist');
    await expect(table.locator('thead [data-loadout-finder-sort="m0"]')).toHaveText('실드');
    // 열 제목을 누르면 그 수치로 정렬된다(유리한 값이 위). 다시 누르면 방향이 바뀐다.
    await table.locator('thead [data-loadout-finder-sort="m0"]').click();
    await expect(table.locator('thead th').nth(1)).toHaveAttribute('aria-sort', 'descending');
    await expect(page.locator('#loadout-finder-sort')).toHaveValue('m0');
    const values = async () => (await table.locator('tbody tr td:nth-child(2) b').allInnerTexts()).map((value) => Number(value.replace(/[^\d.]/g, '')));
    const down = await values();
    expect(down.length).toBeGreaterThan(1);
    expect(down.every((value, index) => index === 0 || down[index - 1] >= value)).toBe(true);
    await table.locator('thead [data-loadout-finder-sort="m0"]').click();
    await expect(table.locator('thead th').nth(1)).toHaveAttribute('aria-sort', 'ascending');
    const up = await values();
    expect(up.every((value, index) => index === 0 || up[index - 1] <= value)).toBe(true);
    // 저항·흡수 같은 다섯째 이후 열은 '상세 수치 모두 보기'를 켜야 보인다.
    const extra = table.locator('thead th.is-extra-metric').first();
    await expect(extra).toBeHidden();
    await page.locator('#loadout-finder-all-metrics').check();
    await expect(extra).toBeVisible();
    // 크기 거르기·담기는 그대로 동작한다.
    await page.locator('[data-loadout-finder-size="1"]').click();
    await table.locator('tbody tr').first().locator('[data-loadout-cart-add]').click();
    await expect(table.locator('tbody tr').first().locator('.loadout-delta')).toHaveText('담음 1');
});

test('로드아웃 부품 찾기 표: 휴대폰 너비에서도 화면 전체가 옆으로 밀리지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openShip(page, 'prospector', 'misc_prospector');
    await page.locator('[data-loadout-tab="finder"]').click();
    await page.locator('[data-loadout-finder-type="WeaponGun"]').click();
    await expect(page.locator('table.loadout-finderlist tbody tr').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
});

test('로드아웃 채광 함선: 광물 특성 칸에서 고른 광물의 게임 파일 값만 보여 준다', async ({ page }) => {
    await openShip(page, 'prospector', 'misc_prospector');
    const panel = page.locator('.loadout-group.is-mining [data-loadout-ore]');
    await expect(panel.locator('h5')).toHaveText('광물 특성');
    const select = panel.locator('#loadout-ore-select');
    // 함선 채광 광물만 고를 수 있다(손 채광 하다나이트, 차량 채광 베라돔은 없다).
    await expect(select.locator('option[value="Ore_Agricium"]')).toHaveCount(1);
    await expect(select.locator('option[value="Hadanite"]')).toHaveCount(0);
    await expect(select.locator('option[value="Beradom"]')).toHaveCount(0);
    await select.selectOption('Ore_Agricium');
    const traits = panel.locator('.loadout-ore-traits');
    await expect(traits.locator('div').filter({ hasText: '불안정성' }).locator('dd')).toHaveText('350');
    await expect(traits.locator('div').filter({ hasText: /^저항/ }).locator('dd')).toHaveText('0.5');
    await expect(traits.locator('dt')).toHaveText(['불안정성', '저항', '최적 구간 위치', '최적 구간 좁기', '폭발 보정값']);
    // 레이저와 합친 판정(깰 수 있음/없음)은 만들지 않는다.
    await expect(panel).not.toContainText('깰 수 있습니다');
});

test('로드아웃 지상 채광 차량(ROC): 광물 특성 칸은 차량 채광 광물을 보여 준다', async ({ page }) => {
    await openShip(page, 'roc', 'grin_roc');
    const select = page.locator('.loadout-group.is-mining #loadout-ore-select');
    await expect(select.locator('option[value="Beradom"]')).toHaveCount(1);
    await expect(select.locator('option[value="Ore_Agricium"]')).toHaveCount(0);
});
