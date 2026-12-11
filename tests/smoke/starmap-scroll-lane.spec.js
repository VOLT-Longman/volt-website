const { test, expect } = require('@playwright/test');
const { mockApi, mockMapTextures, gotoSection } = require('./helpers');

// WebGL 이 필요한 테스트는 소프트웨어 렌더러를 쓴다 (tests/smoke/starmap.spec.js 와 같다).
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

// 성계지도: 휴대폰에서 지도 위의 손가락은 지도를 움직인다(tests/smoke/starmap.spec.js). 지도 오른쪽 끝의 띠는 캔버스가 아니라서
// 그 띠를 위로 밀면 페이지가 넘어간다 — 지도가 화면을 덮어도 지나갈 수 있다.
test.describe('성계지도: 휴대폰에서 화면 넘기는 자리', () => {

    test('지도 오른쪽 띠를 밀면 페이지가 넘어가고, 지도 안에서 밀면 지도만 움직인다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'ko-KR' });
        const page = await context.newPage();
        await mockMapTextures(page);
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#starmap');
        const canvas = page.locator('#starmap-app .starmap-canvas');
        await expect(canvas).toBeVisible({ timeout: 20000 });
        await expect.poll(() => page.evaluate(() => window.VOLT_STARMAP?.debug?.().viewer?.ready), { timeout: 30000 }).toBe(true);
        await page.evaluate(() => { const view = document.querySelector('#starmap-app .starmap-view'); window.scrollTo({ top: view.getBoundingClientRect().top + window.scrollY - 90, behavior: 'instant' }); });
        await page.waitForTimeout(300);
        const view = await page.locator('#starmap-app .starmap-view').boundingBox();
        // 띠: 지도 오른쪽 끝 28px. 그 자리의 맨 위 요소는 캔버스가 아니다(캔버스만 touch-action: none).
        const lane = { x: view.x + view.width - 14, y: view.y + view.height * 0.7 };
        const hit = await page.evaluate(({ x, y }) => {
            const node = document.elementFromPoint(x, y);
            return { cls: node.className, touch: getComputedStyle(node).touchAction, lane: parseFloat(getComputedStyle(document.querySelector('#starmap-app .starmap-view'), '::after').width) };
        }, lane);
        expect(hit.cls).toContain('starmap-view');
        expect(hit.touch).toBe('auto');
        expect(hit.lane).toBeGreaterThanOrEqual(28);
        expect(await canvas.evaluate((node) => getComputedStyle(node).touchAction)).toBe('none');

        const cdp = await context.newCDPSession(page);
        const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
        const drag = async (from) => {
            await touch('touchStart', [[from.x, from.y]]);
            for (let step = 1; step <= 10; step++) { await touch('touchMove', [[from.x, from.y - step * 14]]); await page.waitForTimeout(16); }
            await touch('touchEnd', []);
            await page.waitForTimeout(400);
        };
        const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
        const start = await scrollY();
        await drag(lane);
        const afterLane = await scrollY();
        expect(afterLane).toBeGreaterThan(start + 60);

        // 지도 안(띠 밖)에서 같은 동작: 페이지는 그대로다.
        const inside = await page.locator('#starmap-app .starmap-view').boundingBox();
        await drag({ x: inside.x + inside.width / 2, y: Math.min(700, inside.y + inside.height * 0.7) });
        expect(await scrollY()).toBe(afterLane);
        await context.close();
    });

    test('가로로 든 휴대폰(844×390): 지도가 화면을 다 덮지 않는다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'ko-KR' });
        const page = await context.newPage();
        await mockMapTextures(page);
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#starmap');
        const view = page.locator('#starmap-app .starmap-view');
        await expect(view).toBeVisible({ timeout: 20000 });
        const height = (await view.boundingBox()).height;
        expect(height).toBeGreaterThanOrEqual(200);
        expect(height).toBeLessThanOrEqual(390 * 0.6);
        await context.close();
    });
});
