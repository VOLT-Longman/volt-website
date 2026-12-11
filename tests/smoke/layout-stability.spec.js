const { test, expect } = require('@playwright/test');
const { mockApi, mockMapTextures, gotoSection } = require('./helpers');

// 화면 주소(#ships 등)로 바로 열 때 화면이 덜컹거리지 않는지 잰다.
// 예전에는 본문이 빈 채로 바닥글이 첫 화면에 그려졌다가, 화면이 켜지고 내용이 채워지면서 밀려났다(CLS 0.4~1.1).
// css/styles.css 의 #main-content { min-height: 100vh } 가 본문 자리를 미리 잡아 둔다.
const CLS_LIMIT = 0.1;
const DESKTOP = { width: 1366, height: 768 };
const MOBILE = { width: 390, height: 844 };
// 도구 화면 · 글 화면 · 내용이 짧은 화면을 고루 넣는다.
const SECTIONS = ['ships', 'loadout', 'trade-planner', 'gear', 'mining', 'missions', 'starmap', 'patch', 'builds', 'notices', 'timeline', 'links', 'faq', 'ai', 'gallery', 'fleet-ships', 'partner-fleets'];
const SHORT_SECTIONS = ['gallery', 'builds', 'fleet-ships', 'partner-fleets', 'ai'];

// 지금 실제 사이트의 손님 상태: 로그인하지 않았고 도구는 모두 열려 있다.
async function mockGuestWithOpenTools(page) {
    await mockApi(page, { loggedIn: false, community: true });
    await page.route('**/api/tool-access', (route) => route.fulfill({ json: { community: true, helpers: true } }));
    await page.route(/\/auth\/me(?:\?.*)?$/, (route) => route.fulfill({
        json: { logged_in: false, features: { communityTools: true, communityConfigured: true, helperTools: true, gunModding: true, starmap: true, fleetConfigured: true } },
    }));
}

const VISITORS = {
    '손님(도구 공개)': mockGuestWithOpenTools,
    '함대원': (page) => mockApi(page, { loggedIn: true, fleet: true }),
};

// 방문자가 건드리지 않았는데 생긴 밀림만 더한다(hadRecentInput 제외).
async function watchLayoutShift(page) {
    await page.addInitScript(() => {
        window.__layoutShift = { value: 0, sources: [] };
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                if (entry.hadRecentInput) continue;
                window.__layoutShift.value += entry.value;
                for (const source of entry.sources || []) {
                    const node = source.node;
                    const name = node ? `${node.nodeName}${node.id ? `#${node.id}` : ''}` : '?';
                    window.__layoutShift.sources.push(`${name} ${Math.round(source.previousRect.y)}→${Math.round(source.currentRect.y)} (${entry.value.toFixed(3)})`);
                }
            }
        }).observe({ type: 'layout-shift', buffered: true });
    });
}

async function openDirect(page, id) {
    await gotoSection(page, `#${id}`);
    await expect(page.locator(`#${id}`)).toHaveClass(/\bactive\b/);
    // 늦게 오는 자료(목록 · 표 · 지도)가 채워질 때까지 기다린 뒤에 읽는다.
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(700);
}

const readShift = (page) => page.evaluate(() => window.__layoutShift);
const footerTop = (page) => page.evaluate(() => Math.round(document.querySelector('footer.footer').getBoundingClientRect().top + window.scrollY));

test.describe('주소로 바로 열 때 화면 밀림(CLS)', () => {
    for (const [visitor, mock] of Object.entries(VISITORS)) {
        for (const id of SECTIONS) {
            test(`${visitor}: #${id} 를 1366×768 에서 바로 열어도 밀림이 ${CLS_LIMIT} 이하다`, async ({ browser }) => {
                const context = await browser.newContext({ viewport: DESKTOP });
                const page = await context.newPage();
                await mock(page);
                await mockMapTextures(page);
                await watchLayoutShift(page);
                await openDirect(page, id);
                const shift = await readShift(page);
                expect(shift.value, `밀린 요소: ${shift.sources.slice(0, 6).join(', ')}`).toBeLessThanOrEqual(CLS_LIMIT);
                // 바닥글은 첫 화면 아래에서 시작한다(내용이 짧은 화면도).
                expect(await footerTop(page)).toBeGreaterThanOrEqual(DESKTOP.height);
                await context.close();
            });
        }
    }

    test('휴대폰 폭(390×844)에서도 바로 열 때 밀리지 않고 바닥글이 첫 화면 아래에 있다', async ({ browser }) => {
        test.setTimeout(90000);
        for (const id of ['ships', 'loadout', 'notices', 'faq', ...SHORT_SECTIONS]) {
            const context = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true });
            const page = await context.newPage();
            await mockGuestWithOpenTools(page);
            await watchLayoutShift(page);
            await openDirect(page, id);
            const shift = await readShift(page);
            expect(shift.value, `#${id} 밀린 요소: ${shift.sources.slice(0, 6).join(', ')}`).toBeLessThanOrEqual(CLS_LIMIT);
            expect(await footerTop(page), `#${id} 바닥글 자리`).toBeGreaterThanOrEqual(MOBILE.height);
            await context.close();
        }
    });

    test('첫 화면(주소에 # 없음)은 그대로다: 히어로가 보이고 밀리지 않는다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: DESKTOP });
        const page = await context.newPage();
        await mockGuestWithOpenTools(page);
        await watchLayoutShift(page);
        await gotoSection(page, '');
        await page.waitForLoadState('networkidle').catch(() => {});
        await page.waitForTimeout(700);
        await expect(page.locator('#home')).toBeVisible();
        const shift = await readShift(page);
        expect(shift.value, shift.sources.slice(0, 6).join(', ')).toBeLessThanOrEqual(CLS_LIMIT);
        await context.close();
    });

    test('스크립트가 꺼져 있어도 첫 화면 내용과 바닥글이 그대로 보인다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: DESKTOP, javaScriptEnabled: false });
        const page = await context.newPage();
        await page.goto('/');
        await expect(page.locator('#home')).toBeVisible();
        await expect(page.locator('.noscript-fallback')).toBeVisible();
        await expect(page.locator('footer.footer')).toBeVisible();
        await context.close();
    });

    test('긴 화면에서 내려 본 뒤 짧은 화면으로 옮기면 맨 위에서 시작하고, 뒤로·앞으로 가기도 제 화면을 연다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce' });
        const page = await context.newPage();
        await mockGuestWithOpenTools(page);
        await openDirect(page, 'faq');
        await page.evaluate(() => window.scrollTo(0, 500));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
        // 바닥글의 사이트 지도 링크로 짧은 화면(갤러리)을 연다.
        await page.locator('footer.footer a[data-section="gallery"]').first().click();
        await expect(page.locator('#gallery')).toHaveClass(/\bactive\b/);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        await expect(page.locator('#gallery .section-header h2')).toBeInViewport();
        expect(await footerTop(page)).toBeGreaterThanOrEqual(DESKTOP.height);
        await page.goBack();
        await expect(page.locator('#faq')).toHaveClass(/\bactive\b/);
        await expect(page.locator('#gallery')).not.toHaveClass(/\bactive\b/);
        await page.goForward();
        await expect(page.locator('#gallery')).toHaveClass(/\bactive\b/);
        await expect(page.locator('#gallery .section-header h2')).toBeInViewport();
        await context.close();
    });
});
