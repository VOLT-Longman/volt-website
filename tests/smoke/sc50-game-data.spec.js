// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 5.0.205.33738 자료 갱신 뒤 고친 화면의 회귀 검사. 기대값은 저장소의 게임 자료에서 읽는다(네트워크 없음).
const read = (file) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8'));
const canon = read('data/canonical/ships-canonical.json');
const gone = canon.ships.filter((ship) => ship.gameMissing);
const BUILD = canon.gameVersion;

test.describe('게임 파일에서 빠진 함선', () => {
    test('카드와 상세가 "어느 빌드부터 게임 자료에 없음"을 적고, 숫자를 지어내지 않으며, 로드아웃 단추가 없다', async ({ page }) => {
        expect(gone.map((ship) => ship.id)).toEqual(['anvil-ballista-dunestalker', 'anvil-ballista-snowblind']);
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
        await expect.poll(() => page.evaluate(() => Boolean(window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET))).toBe(true);
        await page.locator('#ship-search').fill('Ballista Snowblind');
        const card = page.locator('#ships-grid [data-ship-id="anvil-ballista-snowblind"]');
        await expect(card).toBeVisible();
        await expect(card.locator('.ship-game-missing')).toHaveText(`빌드 ${BUILD}부터 게임 자료에 없음`);
        // 승무원 · 화물 칸: 0 이 아니라 "게임 자료에 없음".
        const stats = await card.locator('.ship-stat-value').allTextContents();
        expect(stats.length).toBeGreaterThan(0);
        for (const value of stats) expect(value.trim()).not.toMatch(/^0(\s|$)/);
        expect(stats.map((value) => value.trim())).toContain('게임 자료에 없음');
        await card.click();
        const dialog = page.locator('#global-modal .modal-card');
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(`빌드 ${BUILD}부터 게임 자료에 없음`);
        await expect(dialog).toContainText('이전 빌드의 값을 가져오지 않습니다');
        await expect(dialog.locator('[data-volt-open="loadout"]')).toHaveCount(0);
    });

    test('승무원 순 정렬에서 맨 뒤로 간다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
        await expect.poll(() => page.evaluate(() => Boolean(window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET))).toBe(true);
        await page.locator('#ship-search').fill('Ballista');
        await page.locator('#ship-sort').selectOption('crew-asc');
        const order = await page.locator('#ships-grid [data-ship-id]').evaluateAll((list) => list.map((item) => item.dataset.shipId));
        expect(order.length).toBe(3);
        expect(order[0]).toBe('ballista');
        expect(order.slice(1).sort()).toEqual(['anvil-ballista-dunestalker', 'anvil-ballista-snowblind']);
    });

    test('마지막으로 보던 로드아웃 함선이 자료에서 빠졌으면 까닭을 알리고 함선 고르기로 돌아간다', async ({ page }) => {
        await mockApi(page);
        await page.addInitScript(() => { try { localStorage.setItem('volt-loadout-v1', JSON.stringify({ ship: 'anvl_ballista_snowblind' })); } catch (_error) { /* ignore */ } });
        await gotoSection(page, '#loadout');
        await expect(page.locator('#toast')).toContainText('함선이 지금 게임 자료에 없어 열 수 없습니다');
        await expect(page.locator('#loadout-ship-results [data-loadout-ship]').first()).toBeVisible();
        await expect(page.locator('#loadout-ship-results [data-loadout-ship="anvl_ballista_snowblind"]')).toHaveCount(0);
    });
});

test.describe('패치 변경 사항 (실제 5.0 자료)', () => {
    const changes = read(`data/patch-changes/${BUILD}.json`);

    test('항목 이름은 자료의 내부 키가 아니라 읽을 수 있는 이름이고, 빠진 함선은 삭제로 나온다', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#patch');
        const app = page.locator('#patch-app');
        await expect(app.locator('.patch-title-line')).toContainText(`이번: 5.0.0 (빌드 ${BUILD.split('.').pop()})`);
        for (const key of Object.keys(changes.categories || {})) {
            const card = app.locator(`[data-patch-summary="${key}"]`);
            if (!(await card.count())) continue;
            await card.click();
            const heads = await app.locator('.patch-table tbody th').allTextContents();
            // 내부 키는 "w.dmg.energy" 처럼 점으로 이은 영문이다.
            for (const head of heads) expect(head, `${key}: ${head}`).not.toMatch(/^[A-Za-z]+(\.[A-Za-z0-9]+)+$/);
            await card.click();
        }
        await app.locator('[data-patch-summary="ships"]').click();
        await app.locator('[data-patch-kind-filter="removed"]').click();
        const removed = app.locator('.patch-entry[data-patch-kind="removed"]');
        await expect(removed).toHaveCount(2);
        expect((await removed.evaluateAll((list) => list.map((item) => item.dataset.patchId))).sort()).toEqual(['anvil-ballista-dunestalker', 'anvil-ballista-snowblind']);
        // 삭제된 함선에는 로드아웃으로 가는 죽은 링크를 달지 않는다.
        await expect(removed.locator('a[href*="#loadout"]')).toHaveCount(0);
    });
});

test.describe('임무 찾기 (실제 5.0 자료)', () => {
    test('제목이 채워지지 않은 임무는 {Title} 같은 글자를 그대로 보여 주지 않는다', async ({ page }) => {
        const missions = read('data/contracts/missions.json');
        expect(missions.contracts.filter((c) => c.tRaw).length).toBe(5);
        const blank = missions.contracts.find((c) => c.tRaw);
        await mockApi(page, { fleet: true });
        await gotoSection(page, `#missions?m=${blank.id}`);
        const detail = page.locator('.missions-detail');
        await expect(detail.locator('h3').first()).toHaveText('이름 없는 임무');
        await expect(detail.locator('h3').first()).not.toContainText('{');
    });
});

test.describe('로드아웃 (실제 5.0 자료)', () => {
    test('탄 자료가 게임 파일에 없는 무기는 화력을 0 이 아니라 "게임 자료에 없음"으로 적는다', async ({ page }) => {
        const items = read('data/loadout/items.json').items;
        const [banu] = Object.entries(items).find(([, item]) => item.cls === 'BANU_EnergyRepeater_S2');
        expect(items[banu].w.dmg).toBeUndefined();
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockApi(page);
        await gotoSection(page, '#loadout');
        await page.locator('#loadout-ship-search').fill('eclipse');
        await page.locator('[data-loadout-ship="aegs_eclipse"]').click();
        await page.locator('.loadout-group.is-weapon .loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
        const row = page.locator('.loadout-picker .loadout-optrows tr', { has: page.locator(`[data-loadout-pick="${banu}"]`) });
        await expect(row).toHaveCount(1);
        const cells = await row.locator('.loadout-cmp-cell').allInnerTexts();
        expect(cells.length).toBeGreaterThan(0);
        expect(cells.filter((text) => text.includes('게임 자료에 없음')).length).toBeGreaterThanOrEqual(3);
        for (const text of cells) expect(text.replace(/\s+/g, ' ')).not.toMatch(/DPS 0(\s|$)/);
    });
});
