const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, SHIPS_ALL, openShipFilters, closeShipFilters } = require('./helpers');

// 커밋 C: 2축 태그 필터(규모·플랫폼 + 역할) + 세부 역할 검색. 같은 축 OR·축 간 AND·세부는 원문 role 단일.
async function onShips(page) {
    await mockApi(page);
    // 전체 목록(248척)을 펼친 카드 보기로 열고, 필터 창을 연다(필터는 '필터' 단추 안에 있다).
    await gotoSection(page, SHIPS_ALL);
    await expect.poll(async () => page.locator('#ships-grid [data-compare-ship-id]').count()).toBe(248);
    await openShipFilters(page);
}
// 보이는 카드가 특정 태그(클래스+라벨)를 가졌는지: card 텍스트로 판별
async function visibleCardTagTexts(page, sel) {
    return page.$$eval(`#ships-grid .ship-card ${sel}`, (els) => els.map((e) => e.textContent.trim()));
}
async function visibleCanonicalRoles(page) {
    return page.$$eval('#ships-grid .ship-card', (cards) => cards.map((card) => card.dataset.canonicalRole || ''));
}

test.describe('2축 태그 필터 (규모·플랫폼 + 역할, 커밋 C)', () => {
    test('ON: 규모·플랫폼 축(지상+4규모)·역할 축(정제 포함)·세부 역할 검색', async ({ page }) => {
        await onShips(page);
        // 규모·플랫폼: 지상 + 소형/중형/대형/캐피탈
        for (const k of ['ground', 'small', 'medium', 'large', 'capital']) {
            expect(await page.locator(`[data-size-tag="${k}"]`).count()).toBe(1);
        }
        // 역할: 전투와 정제는 공식 역할 값으로 노출
        expect(await page.locator('[data-role-tag="combat"]').count()).toBe(1);
        expect(await page.locator('[data-role-tag="refining"]').count()).toBe(1);
        // 세부 역할 검색 콤보박스
        await expect(page.locator('#ship-role-search[role="combobox"]')).toBeVisible();
    });

    test('ON 규모: 지상 선택 → 보이는 카드 전부 지상(cyclone-tr 포함, freelancer 제외)', async ({ page }) => {
        await onShips(page);
        await page.locator('[data-size-tag="ground"]').click();
        await expect.poll(async () => {
            const sizes = await visibleCardTagTexts(page, '.ship-tag-size');
            return sizes.length > 0 && sizes.every((t) => t === '지상');
        }).toBe(true);
        // 필터를 바꾸면 다시 24척부터 보여 준다. 지상 33척을 다 펼친 뒤에 센다(이름 순서에 기대지 않는다). 5.0.205.33738: 게임 파일에서 빠진 발리스타 두 변형은 플랫폼 값이 없어 빠진다.
        await closeShipFilters(page);
        await page.locator('#ships-grid [data-ships-more]').click();
        await expect(page.locator('#ships-grid [data-ship-id]')).toHaveCount(33);
        expect(await page.locator('[data-ship-id="cyclone-tr"]').count()).toBe(1);
        expect(await page.locator('[data-ship-id="freelancer"]').count()).toBe(0);
    });

    test('ON 역할: 전투 선택 → 보이는 카드 전부 전투 태그', async ({ page }) => {
        await onShips(page);
        await page.locator('[data-role-tag="combat"]').click();
        await expect.poll(async () => {
            const roleTags = await page.$$eval('#ships-grid .ship-card', (cards) =>
                cards.map((c) => [...c.querySelectorAll('.ship-tag-role')].map((r) => r.textContent.trim())));
            return roleTags.length > 0 && roleTags.every((tags) => tags.includes('전투'));
        }).toBe(true);
    });

    test('ON 같은 축 OR: 지상 + 소형 → 보이는 카드는 지상 또는 소형', async ({ page }) => {
        await onShips(page);
        await page.locator('[data-size-tag="ground"]').click();
        await page.locator('[data-size-tag="small"]').click();
        await expect.poll(async () => {
            const sizes = await visibleCardTagTexts(page, '.ship-tag-size');
            return sizes.length > 0 && sizes.every((t) => t === '지상' || t === '소형');
        }).toBe(true);
        // 순수 소형 우주선(freelancer는 중형이라 제외될 수 있음) — cyclone-tr(지상) 포함.
        // 필터를 바꾸면 첫 24척부터 다시 보여 주므로 대상 함선은 검색으로 불러온다.
        await page.locator('#ship-search').fill('Cyclone TR');
        await expect(page.locator('[data-ship-id="cyclone-tr"]')).toHaveCount(1);
    });

    test('ON 축 간 AND: 지상(규모) + 전투(역할) → 지상이면서 전투', async ({ page }) => {
        await onShips(page);
        await page.locator('[data-size-tag="ground"]').click();
        await page.locator('[data-role-tag="combat"]').click();
        await expect.poll(async () => {
            const cards = await page.$$eval('#ships-grid .ship-card', (cs) => cs.map((c) => ({
                size: c.querySelector('.ship-tag-size')?.textContent.trim(),
                roles: [...c.querySelectorAll('.ship-tag-role')].map((r) => r.textContent.trim()),
            })));
            return cards.length > 0 && cards.every((c) => c.size === '지상' && c.roles.includes('전투'));
        }).toBe(true);
    });

    test('ON 세부 역할 검색: 태그 결과를 추가로 좁힘 + 초기화(축별 전체)', async ({ page }) => {
        await onShips(page);
        // 역할=전투 선택 후 세부로 Light Fighter만
        await page.locator('[data-role-tag="combat"]').click();
        const input = page.locator('#ship-role-search');
        await input.click();
        await page.locator('[data-role-option="Light Fighter"]').click();
        await expect.poll(async () => {
            const roles = await visibleCanonicalRoles(page);
            return roles.length > 0 && roles.every((role) => role === 'Light Fighter');
        }).toBe(true);
        // 역할 축 전체 → 역할 태그 해제(세부는 유지되어 여전히 경 전투기)
        await page.locator('[data-axis-clear="role"]').click();
        // The result set is the same before and after, so prove the click actually cleared the axis.
        await expect(page.locator('[data-role-tag="combat"]')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('[data-axis-clear="role"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#ship-role-search')).toHaveValue(/\S/);
        await expect.poll(async () => {
            const roles = await visibleCanonicalRoles(page);
            return roles.length > 0 && roles.every((role) => role === 'Light Fighter');
        }).toBe(true);
    });

    test('ON 카드 태그: 규모·플랫폼 1 + 역할 최대 2 + 원문 KO 라벨', async ({ page }) => {
        await onShips(page);
        const card = page.locator('[data-ship-id="freelancer"]');
        expect(await card.locator('.ship-tag-size').count()).toBe(1);
        expect(await card.locator('.ship-tag-role').count()).toBeLessThanOrEqual(2);
        await expect(card.locator('.ship-card-role-detail')).toHaveText('소규모 화물');
    });

    test('ON 모바일 390px: 축 가로 스크롤 + 태그 선택 동작', async ({ page }) => {
        // 휴대폰에서는 필터가 아래에서 올라오는 시트 안에 있다: 닫혀 있을 때는 목록이 바로 보이고,
        // 시트 안의 칩은 줄을 바꿔 모두 보인다(옆으로 밀어야 보이는 칩이 없다).
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(page.locator('#ship-tag-filters')).toBeHidden();
        await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeInViewport();
        await openShipFilters(page);
        const options = page.locator('.ship-filter-axis-options').first();
        expect(await options.evaluate((el) => getComputedStyle(el).flexWrap)).toBe('wrap');
        expect(await options.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await page.locator('[data-size-tag="ground"]').click();
        await expect(page.locator('#ship-filter-count')).toHaveText('1');
        const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        expect(noOverflow).toBe(true);
    });
});
