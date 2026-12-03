const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');
const pilot = require('../../data/ship-imagery.json').records;
// Failure injection must reach the network instead of the offline cache.
test.use({ serviceWorkers: 'block' });

// Reuse a page per batch so every reviewed model is tested without hundreds of reloads.
for (let offset = 0; offset < pilot.length; offset += 12) {
    const batch = pilot.slice(offset, offset + 12);
    test(`공식 사진 전수: ${offset + 1}–${offset + batch.length} 카드·상세·출처`, async ({ page }) => {
        test.setTimeout(90000);
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect.poll(() => page.evaluate(() => Boolean(window.VOLT_SHIP_LIVE_STATS))).toBe(true);
        for (const ship of batch) {
            // 검색은 150ms 묶어 그린다. 앞 검색 결과에 남아 있던 같은 함선 카드(Fury → Fury LX)를 잡지 않게 목록이 새로 그려질 때까지 기다린다.
            const stale = await page.locator('#ships-grid > *').first().elementHandle();
            await page.locator('#ship-search').fill(ship.productName.trim());
            await expect.poll(() => stale.evaluate((node) => node.isConnected)).toBe(false);
            const card = page.locator(`[data-ship-id="${ship.id}"]`);
            const image = card.locator('[data-ship-image]');
            await expect(image).toHaveAttribute('src', ship.thumbnail.path);
            await expect(image).toHaveAttribute('loading', 'lazy');
            await image.scrollIntoViewIfNeeded();
            await expect.poll(() => image.evaluate((img) => img.complete && img.naturalWidth === 640)).toBe(true);
            await card.locator('.ship-name-btn').click();
            const detail = page.locator('#global-modal .ship-photo-detail');
            await expect(detail.locator('img')).toHaveAttribute('src', ship.detail.path);
            await expect(detail.locator('a')).toHaveAttribute('href', ship.sourcePage);
            await expect.poll(() => detail.locator('img').evaluate((img) => img.complete && img.naturalWidth === 1280)).toBe(true);
            const photoBox = await detail.boundingBox();
            const statsBox = await page.locator('.ship-reader-overview').boundingBox();
            // 넓은 화면에서는 제원이 왼쪽, 사진이 오른쪽에 나란히 놓인다(창을 열자마자 핵심 숫자가 보이게). 서로 겹치지 않아야 한다.
            expect(statsBox.x + statsBox.width, ship.id).toBeLessThanOrEqual(photoBox.x);
            expect(statsBox.y, ship.id).toBeLessThan(photoBox.y + photoBox.height);
            await page.keyboard.press('Escape');
            await expect(page.locator('#global-modal')).not.toHaveClass(/active/);
        }
    });
}

test('파생형·미등록 함선에는 다른 모델 사진을 상속하지 않음', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#ships');
    expect(await page.evaluate(() => ['c2', 'c2-hercules-bis', 'aurora-mk-iii', 'cutlass-unknown', 'freelancer-max-unknown', 'hull-z', '__proto__', 'constructor'].map((id) => window.VOLT_SHIP_IMAGERY.get(id)))).toEqual(Array(8).fill(null));
    await page.locator('#ship-search').fill('F8A Lightning');
    await expect(page.locator('[data-ship-id="f8a-lightning"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.VOLT_SHIPDB_CANONICAL.getShip('f8a-lightning'))).toBeNull();
});

test('이미지 요청 실패 시 카드·상세 사양과 조작 유지', async ({ page }) => {
    await page.route('**/assets/images/ships/**', (route) => route.abort());
    await mockApi(page);
    await gotoSection(page, '#ships');
    await page.locator('#ship-search').fill('C2 Hercules');
    const card = page.locator('[data-ship-id="c2-hercules"]');
    await card.scrollIntoViewIfNeeded();
    // 깨진 사진은 지우고 그 자리는 빈 자리 표시로 남긴다(사진 있는 카드와 높이가 같게).
    await expect(card.locator('.ship-photo img')).toHaveCount(0);
    await expect(card.locator('.ship-photo.ship-photo-empty')).toHaveCount(1);
    await card.locator('.ship-name-btn').click();
    await expect(page.locator('#global-modal .ship-photo')).toHaveCount(0);
    await expect(page.locator('#global-modal')).toContainText('696 SCU');
    await page.keyboard.press('Escape');
    await expect(page.locator('#global-modal')).not.toHaveClass(/active/);
});

test('사진 모듈 실패에도 함선 검색과 상세 사양 사용 가능', async ({ page }) => {
    await page.route('**/js/ship-imagery.js*', (route) => route.abort());
    await mockApi(page);
    await gotoSection(page, '#ships');
    await page.locator('#ship-search').fill('C2 Hercules');
    await page.locator('[data-ship-id="c2-hercules"] .ship-name-btn').click();
    await expect(page.locator('#global-modal')).toContainText('696 SCU');
});

test('모바일 영어 상세: 사진·출처 번역 및 가로 넘침 없음', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('volt-lang', 'en'));
    await mockApi(page);
    await gotoSection(page, '#ships');
    await page.locator('#ship-search').fill('C1 Spirit');
    await page.locator('[data-ship-id="c1-spirit"] .ship-name-btn').click();
    const photo = page.locator('#global-modal .ship-photo-detail');
    await expect(photo.locator('img')).toHaveAttribute('alt', 'C1 Spirit spacecraft');
    await expect(photo.locator('a')).toHaveText('Image source ↗');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = await photo.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
});
