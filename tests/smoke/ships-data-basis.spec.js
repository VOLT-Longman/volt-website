const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext } = require('./helpers');

// 함선DB 자료 기준 줄: 목록 아래와 상세 창에 게임 빌드가 나오고, 가격 옆에는 UEX 에서 받아 온 날이 나온다.
// 함선 자료 파일(ships-canonical.json)에는 추출 날짜가 없다 — 그 파일의 checkedAt(출시 상태 확인일)을 '추출'로 적지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const canonical = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'canonical', 'ships-canonical.json'), 'utf8'));
const market = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'external', 'uex', 'ship-market.json'), 'utf8'));
const BUILD = canonical.gameVersion;
// 한국 시간 날짜
const kst = new Date(Date.parse(market.checkedAt) + 9 * 3600000);
const two = (value) => String(value).padStart(2, '0');
const PRICE_DAY = [kst.getUTCFullYear(), two(kst.getUTCMonth() + 1), two(kst.getUTCDate())];

async function openShip(page, query) {
    const stale = await page.locator('#ships-grid > *').first().elementHandle();
    await page.locator('#ship-search').fill(query);
    await expect.poll(() => stale.evaluate((node) => node.isConnected)).toBe(false);
    await page.locator('#ships-grid [data-ship-id] .ship-name-btn').first().click();
    const modal = page.locator('#global-modal');
    await expect(modal).toHaveClass(/active/);
    return modal;
}

test.describe('함선DB 자료 기준 줄', () => {
    test('목록 아래에 게임 빌드와 가격을 받아 온 날이 나오고, 추출 날짜는 지어내지 않는다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const box = page.locator('#ship-data-source');
        await expect(box).toBeVisible();
        const stamp = box.locator('.v-data-stamp');
        await expect(stamp).toHaveAttribute('data-game-version', BUILD);
        await expect(stamp).toContainText('게임 자료 기준');
        await expect(stamp).toContainText(BUILD.split('.').pop());
        await expect(stamp).not.toContainText('추출');
        await expect(box.locator('.ship-data-price')).toHaveText(`가격: UEX 이용자 보고 · ${PRICE_DAY.join('.')} 받아 옴. 게임 안 가격과 다를 수 있습니다.`);
        // 목록 바로 뒤에 하나만 있다(다시 그려도 늘지 않는다).
        await page.locator('#ship-search').fill('Asgard');
        await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
        await expect(page.locator('#ship-data-source')).toHaveCount(1);
        await expect(page.locator('#ships-grid + #ship-data-source')).toHaveCount(1);
    });

    test('상세 창: 구매처 아래에 가격 날짜, 본문 끝에 게임 빌드가 나온다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShip(page, 'Asgard');
        await expect(modal.locator('.ship-market-panel .ship-market-date')).toContainText(`${PRICE_DAY.join('.')} 받아 옴`);
        const stamp = modal.locator('.ship-reader-body > .v-data-stamp');
        await expect(stamp).toHaveAttribute('data-game-version', BUILD);
        await expect(stamp).not.toContainText('추출');
    });

    test('상세 창: 화물을 모르는 함선은 화물 칸이 빠지지 않고 "게임 자료에 없음"으로 나온다', async ({ page }) => {
        expect(canonical.ships.find((ship) => ship.id === 'f7c-hornet-mk-i').cargoScu).toBeNull();
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShip(page, 'F7C Hornet Mk I');
        const cargo = modal.locator('.ship-live-summary .ship-modal-stat').filter({ hasText: '화물' });
        await expect(cargo).toHaveCount(1);
        await expect(cargo.locator('strong')).toHaveText('게임 자료에 없음');
    });

    test('순위 보기로 가면 목록의 자료 기준 줄은 숨고 순위 보기의 줄이 같은 빌드를 적는다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(page.locator('#ship-data-source')).toBeVisible();
        await page.goto('/#ships?tab=rank');
        const rankStamp = page.locator('#ship-rank-app .ship-rank-source .v-data-stamp');
        await expect(rankStamp).toHaveAttribute('data-game-version', BUILD);
        await expect(rankStamp).not.toContainText('추출');
        await expect(page.locator('#ship-data-source')).toBeHidden();
    });

    test('영어 화면에서도 같은 줄이 영어로 나온다', async ({ browser }) => {
        const context = await newEnglishContext(browser);
        const page = await context.newPage();
        await mockApi(page);
        await gotoSection(page, '#ships');
        const box = page.locator('#ship-data-source');
        await expect(box.locator('.v-data-stamp')).toHaveAttribute('data-game-version', BUILD);
        await expect(box.locator('.ship-data-price')).toHaveText(`Prices: UEX player reports · fetched ${PRICE_DAY.join('-')}. In-game prices may differ.`);
        await context.close();
    });
});
