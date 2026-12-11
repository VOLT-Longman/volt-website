const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 함선 검색: 같은 낱말을 한글로 다르게 적어도(커틀라스 · 커틀러스) 같은 함선들이 나온다.
// 표기는 함선 별칭 자료(data/volt-localization.js)에 이미 있는 것만 쓴다 — js/main.js getShipSpellingTable.
const names = (page) => page.locator('#ships-grid .ship-name-btn').evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()).sort());

async function search(page, query) {
    await page.locator('#ship-search').fill(query);
    await expect.poll(() => page.evaluate(() => window.location.hash)).toContain(`q=${encodeURIComponent(query).replace(/%20/g, "+")}`);
    await expect(page.locator('#ships-grid .ship-name-btn').first()).toBeVisible();
    return names(page);
}

test('다른 한글 표기로 찾아도 같은 함선들이 나온다 (커틀라스 · 커틀러스, 컨스텔레이션 · 컨스틸레이션)', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#ships?view=cards');
    await expect(page.locator('#ships-grid .ship-name-btn').first()).toBeVisible();

    // 영문 이름으로 찾은 것과 같다(이 낱말은 설명에 나오지 않아 이름으로만 걸린다).
    const cutlass = await search(page, 'cutlass');
    expect(cutlass.length).toBeGreaterThanOrEqual(4);
    expect(await search(page, '커틀러스')).toEqual(cutlass);
    expect(await search(page, '커틀라스')).toEqual(cutlass);

    // 사이트 표기는 '컨스틸레이션'이다. 다른 표기로 쳐도 그 이름의 함선이 모두 나온다
    // (사이트 표기로 치면 설명에 그 낱말이 든 함선도 함께 나오므로, 이름에 든 함선만 견준다).
    const named = (await search(page, '컨스틸레이션')).filter((name) => name.includes('컨스틸레이션'));
    expect(named.length).toBeGreaterThanOrEqual(4);
    expect(await search(page, '컨스텔레이션')).toEqual(named);
    // 낱말을 이어 써도, 다른 낱말과 함께 써도 된다.
    expect(await search(page, '커틀라스 블랙')).toEqual(await search(page, '커틀러스 블랙'));
});

test('전역 검색도 다른 표기로 함선을 찾는다', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#about');
    await page.locator('#search-toggle').click();
    await page.locator('#global-search-input').fill('커틀라스');
    await expect(page.locator('#search-results .search-result[data-search-section="ships"]').nth(3)).toBeVisible();
});
