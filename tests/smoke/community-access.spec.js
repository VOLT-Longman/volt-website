const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, TEST_USER, newEnglishContext } = require('./helpers');

for (const [section, search] of [['ships', '#ship-search'], ['trade-planner', '#logistics-ship-search'], ['loadout', '#loadout-ship-search']]) {
    test(`Temporary public mode: guest can use ${section} without being signed in`, async ({ page }) => {
        await mockApi(page, { loggedIn: false, community: true });
        const privateRequests = [];
        page.on('request', (req) => { if (/\/api\/me\//.test(req.url())) privateRequests.push(req.url()); });
        await gotoSection(page, `#${section}`);
        await expect(page.locator(`#${section} .community-gate`)).toBeHidden();
        await expect(page.locator(search)).toBeVisible();
        await page.locator(search).fill('Hull');
        if (section === 'ships') await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
        if (section === 'trade-planner') {
            await page.locator('#logistics-ship-results [role="option"]').first().click();
            await expect(page.locator('#logistics-ship-summary')).toBeVisible();
        }
        if (section === 'loadout') {
            await page.locator('[data-loadout-ship]').first().click();
            await expect(page.locator('#loadout-ship-title')).toBeVisible();
        }
        expect(privateRequests).toEqual([]);
    });
}

for (const section of ['ships', 'trade-planner', 'loadout']) {
    test(`Guest: ${section} is locked before any protected data request`, async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        const requests = [];
        page.on('request', (req) => { if (/\/(?:data\/(?:loadout|canonical|ship-live-stats|ship-market)|api\/uex)/.test(req.url())) requests.push(req.url()); });
        await gotoSection(page, `#${section}`);
        const gate = page.locator(`#${section} .community-gate`);
        await expect(gate).toBeVisible();
        await expect(gate).toContainText('커뮤니티 멤버');
        await expect(page.locator(`#${section} [data-community-content]`)).toBeHidden();
        await expect(gate.locator('a[href^="/auth/discord/login"]')).toHaveAttribute('href', `/auth/discord/login?returnTo=${encodeURIComponent(`/#${section}`)}`);
        expect(requests).toEqual([]);
    });
}

// 잠김 카드의 폭: 넓은 화면(1400px 이상)의 '본문 칸은 화면 폭 전체' 규칙이 커뮤니티 잠김 카드까지 넓혀서
// 1440px 에서 1354px 가 됐었다(함대원 전용 화면의 잠김 카드는 760px). 어느 폭에서도 두 카드는 같은 자리 · 같은 폭이다.
for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    test(`Guest: the community gate card is as wide as the fleet gate card at ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await mockApi(page, { loggedIn: false });
        const box = async (section, selector) => {
            await gotoSection(page, `#${section}`);
            const gate = page.locator(`#${section} ${selector}`);
            await expect(gate).toBeVisible();
            const rect = await gate.boundingBox();
            return { x: Math.round(rect.x), width: Math.round(rect.width) };
        };
        const fleet = await box('mining', '.helper-access.helper-gate-card');
        expect(fleet.width).toBeLessThanOrEqual(760);
        for (const section of ['ships', 'trade-planner', 'loadout']) {
            expect(await box(section, '.community-gate'), `#${section}`).toEqual(fleet);
        }
    });
}

test('An unrelated role does not unlock the tools; role assignment opens the current tool without reloading', async ({ page }) => {
    await mockApi(page, { loggedIn: true, community: false, roles: ['대표이사'] });
    await gotoSection(page, '#loadout');
    const gate = page.locator('#loadout .community-gate');
    await expect(gate).toContainText('역할이 확인되지 않았습니다');
    await expect(page.locator('#loadout-ship-search')).toHaveCount(0);
    await page.route('**/auth/me?refresh=1', (route) => route.fulfill({ json: {
        logged_in: true, user: TEST_USER, features: { communityTools: true, communityConfigured: true }
    } }));
    await gate.getByRole('button', { name: '권한 다시 확인' }).click();
    await expect(gate).toBeHidden();
    await expect(page.locator('#loadout-ship-search')).toBeVisible();
});

test('Revocation closes an already open ship detail and relocks the tools on resume', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#ships');
    await page.locator('#ship-search').fill('asgard');
    await page.locator('#ships-grid [data-ship-id]').first().click();
    await expect(page.locator('#global-modal')).toHaveClass(/active/);
    await page.route(/\/auth\/me(?:\?.*)?$/, (route) => route.fulfill({ json: {
        logged_in: true, user: TEST_USER, features: { communityTools: false, communityConfigured: true }
    } }));
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect(page.locator('#ships .community-gate')).toBeVisible();
    await expect(page.locator('#ships [data-community-content]')).toBeHidden();
    await expect(page.locator('#global-modal')).not.toHaveClass(/active/);
});

test('Auth failure and missing role configuration both keep content locked with a usable retry', async ({ page }) => {
    await mockApi(page, { loggedIn: true, community: false, configured: false });
    await gotoSection(page, '#trade-planner');
    const gate = page.locator('#trade-planner .community-gate');
    await expect(gate).toContainText('역할 연결을 준비 중');
    await page.route('**/auth/me?refresh=1', (route) => route.fulfill({ status: 503, json: {} }));
    await gate.getByRole('button', { name: '권한 다시 확인' }).click();
    await expect(gate).toContainText('권한을 확인하지 못했습니다');
    await expect(page.locator('#trade-planner [data-community-content]')).toBeHidden();
    await expect(gate.getByRole('button', { name: '권한 다시 확인' })).toBeEnabled();
});

test('Mobile English access gate fits the viewport and passes accessibility checks', async ({ browser }) => {
    const context = await newEnglishContext(browser, { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await mockApi(page, { loggedIn: false });
    await gotoSection(page, '#loadout');
    const gate = page.locator('#loadout .community-gate');
    await expect(gate).toContainText('Community members only');
    await expect(gate).toContainText('Check access again');
    expect(await gate.innerText()).not.toMatch(/[가-힣]/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const result = await new AxeBuilder({ page }).include('#loadout').analyze();
    expect(result.violations).toEqual([]);
    await context.close();
});
