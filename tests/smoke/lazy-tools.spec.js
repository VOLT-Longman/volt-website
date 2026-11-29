const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// 첫 화면 경량화(P1-8): 탭 화면 파일은 처음 들어갈 때 VOLT_HELPER.loadTool 이 받는다 (docs/helper-tools.md 1.1).
// 바로 들어온 주소, 다른 화면에서 넘어오는 이동, 파일을 못 받은 뒤 "다시 시도", 홈 스크립트 수 상한을 고정한다.

// 홈이 받는 스크립트 수 상한. 탭 화면 파일을 다시 첫 화면에 올리면 이 수가 늘어 실패한다.
const HOME_SCRIPT_BUDGET = 33;
const LAZY_FILES = ['starmap.js', 'volt-ai.js', 'loadout.js', 'loadout-calc.js', 'loadout-planner.js', 'loadout-layout.js', 'mining.js', 'gear.js'];

function scriptLog(page) {
    const scripts = [];
    page.on('request', (request) => { if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname); });
    return scripts;
}

test('홈: 탭 화면 파일을 받지 않고 스크립트 수가 상한 이내다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const scripts = scriptLog(page);
    await mockApi(page, { fleet: true });
    await gotoSection(page, '');
    await page.waitForLoadState('load');
    await page.waitForTimeout(1500);
    expect(scripts.length, scripts.join('\n')).toBeLessThanOrEqual(HOME_SCRIPT_BUDGET);
    for (const file of LAZY_FILES) expect(scripts, file).not.toContain(`/js/${file}`);
    expect(await page.evaluate(() => typeof window.VOLT_STARMAP?.links?.button)).toBe('function');
    expect(errors).toEqual([]);
});

test('홈은 공지만 받고, 다른 자료는 쓰는 섹션·검색을 처음 열 때 받는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const requests = [];
    page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (/^\/(api|data\/canonical)\//.test(path)) requests.push(path);
    });
    await mockApi(page, { loggedIn: true });
    await gotoSection(page, '');
    await expect(page.locator('#landing-notices-list > *').first()).toBeVisible();
    await page.waitForTimeout(1500);
    const deferred = /^\/api\/(events|gallery|partner-fleets|ship-overrides|leadership|timeline|uex\/commodities|me\/)|^\/api\/events\/.+\/rsvp$|^\/data\/canonical\//;
    expect(requests.filter((path) => deferred.test(path))).toEqual([]);
    expect(requests).toContain('/api/notices');
    await page.evaluate(() => { window.location.hash = '#schedule'; });
    await expect.poll(() => requests.includes('/api/events')).toBe(true);
    await expect.poll(() => requests.some((path) => /^\/api\/events\/.+\/rsvp$/.test(path))).toBe(true);
    expect(requests.some((path) => path.startsWith('/data/canonical/'))).toBe(false);
    await page.evaluate(() => { window.location.hash = '#trade-planner'; });
    await expect.poll(() => requests.includes('/api/uex/commodities')).toBe(true);
    await expect.poll(() => requests.includes('/data/canonical/ships-canonical.json')).toBe(true);
    expect(requests).toContain('/api/me/preferences');
    await page.locator('#search-toggle').click();
    await expect.poll(() => ['/api/timeline', '/api/leadership', '/api/gallery', '/api/partner-fleets'].every((path) => requests.includes(path))).toBe(true);
    expect(errors).toEqual([]);
});

test('홈 공개 모드: 함선 수 카드가 화면에 다가오면 함선 자료를 받아 수를 맞춘다', async ({ page }) => {
    await mockApi(page, { loggedIn: false });
    await page.route('**/api/tool-access', (route) => route.fulfill({ json: { community: true, helpers: true } }));
    let canonical = 0;
    page.on('request', (request) => { if (new URL(request.url()).pathname === '/data/canonical/ships-canonical.json') canonical += 1; });
    await gotoSection(page, '');
    await page.waitForTimeout(1000);
    expect(canonical).toBe(0);
    await page.locator('[data-landing-count="ships"]').scrollIntoViewIfNeeded();
    await expect.poll(() => canonical).toBe(1);
    await expect.poll(() => page.locator('[data-landing-count="ships"]').textContent()).toBe('248');
    await expect.poll(() => page.evaluate(() => window.VOLT_TOOLS.shipName('avenger-titan'))).not.toBe('');
});

test('도구 CSS 는 홈에서 받지 않고, 화면을 처음 그리기 전에 원래 순서 자리에 실린다', async ({ page }) => {
    const styles = [];
    page.on('request', (request) => { if (request.resourceType() === 'stylesheet') styles.push(new URL(request.url()).pathname); });
    await mockApi(page, { fleet: true });
    await page.addInitScript(() => {
        // 화면 내용이 처음 생기는 순간에 그 화면 CSS 가 이미 적용돼 있었는지 기록한다.
        window.__firstDraw = {};
        new MutationObserver(() => {
            for (const [mount, name] of [['market-app', 'market'], ['routes-app', 'routes']]) {
                const node = document.getElementById(mount);
                if (!node || window.__firstDraw[name] !== undefined || !node.querySelector('[class^="' + name + '-"]')) continue;
                window.__firstDraw[name] = Boolean(document.querySelector('link[data-tool-style="' + name + '"]')?.sheet);
            }
        }).observe(document, { childList: true, subtree: true });
    });
    await gotoSection(page, '');
    await page.waitForTimeout(500);
    expect(styles.sort()).toEqual(['/css/motion.css', '/css/styles.css']);
    await page.evaluate(() => { window.location.hash = '#market'; });
    await expect(page.locator('#market-app .market-tab').first()).toBeVisible({ timeout: 20000 });
    await page.evaluate(() => { window.location.hash = '#routes'; });
    await expect(page.locator('#routes-app [class^="routes-"]').first()).toBeVisible({ timeout: 20000 });
    expect(await page.evaluate(() => window.__firstDraw)).toEqual({ market: true, routes: true });
    // routes.css 가 나중에 실렸어도 <head> 안에서는 예전 index.html 순서(motion → routes → market)대로 놓인다.
    expect(await page.evaluate(() => [...document.querySelectorAll('head link[rel="stylesheet"]')].map((link) => link.getAttribute('href').split('?')[0])))
        .toEqual(['css/styles.css', 'css/motion.css', '/css/routes.css', '/css/market.css']);
});

test.describe('바로 들어온 주소(차가운 로드)로 탭 화면이 열린다', () => {
    test('#loadout', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        const scripts = scriptLog(page);
        await mockApi(page);
        await gotoSection(page, '#loadout');
        await expect(page.locator('#loadout-ship-search')).toBeVisible({ timeout: 20000 });
        expect(scripts.filter((url) => /\/js\/loadout(-calc|-planner|-layout)?\.js$/.test(url)).sort()).toEqual(['/js/loadout-calc.js', '/js/loadout-layout.js', '/js/loadout-planner.js', '/js/loadout.js']);
        expect(errors).toEqual([]);
    });

    test('#mining?… (주소 값 포함)', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await mockApi(page, { fleet: true });
        await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: [] } }));
        await gotoSection(page, '#mining?q=gold');
        await expect(page.locator('#mining-app .mining-table').first()).toBeVisible({ timeout: 20000 });
        await expect(page.locator('#mining-search')).toHaveValue('gold');
        expect(errors).toEqual([]);
    });

    test('#gear', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await mockApi(page);
        await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {}, byName: [] } }));
        await gotoSection(page, '#gear');
        await expect(page.locator('#gear-app .gear-table').first()).toBeVisible({ timeout: 20000 });
        expect(errors).toEqual([]);
    });

    test('#starmap?focus=…', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#starmap?focus=Stanton1_Lorville');
        await expect(page.locator('#starmap-app .starmap-tab').first()).toBeVisible({ timeout: 20000 });
        await expect.poll(() => page.evaluate(() => window.VOLT_STARMAP.debug?.().state.focus), { timeout: 20000 }).toBe('Stanton1_Lorville');
    });

    test('#ai', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await page.route('**/api/ai/chat', (route) => route.fulfill({ json: { enabled: true, mode: 'data', memberOnly: true } }));
        await gotoSection(page, '#ai');
        await expect(page.locator('#volt-ai-messages')).toContainText('Discord 멤버 전용');
    });
});

test('다른 화면에서 아직 받지 않은 로드아웃으로 넘어가면 그 함선이 열린다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const scripts = scriptLog(page);
    await mockApi(page);
    await gotoSection(page, '#ships');
    await page.locator('#ship-search').fill('Avenger Titan');
    await page.locator('#ships-grid .ship-card .ship-name-btn').first().click();
    await expect(page.locator('#global-modal')).toHaveClass(/active/);
    expect(scripts).not.toContain('/js/loadout.js');
    await page.locator('#global-modal [data-volt-open="loadout"]').click();
    await expect(page).toHaveURL(/#loadout$/);
    await expect(page.locator('#loadout-ship-title')).toContainText('어벤저 타이탄', { timeout: 20000 });
    expect(errors).toEqual([]);
});

test('다른 도구의 "지도에서 보기"로 아직 받지 않은 성계지도가 그 장소로 열리고, 돌아가기 링크가 남는다', async ({ page }) => {
    const scripts = scriptLog(page);
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: [] } }));
    await gotoSection(page, '#mining?m=Ore_Gold');
    const link = page.locator('#mining-app a.volt-map-link').first();
    await expect(link).toBeVisible({ timeout: 20000 });
    expect(scripts).not.toContain('/js/starmap.js');
    const href = await link.getAttribute('href');
    await link.click();
    await expect(page.locator('section#starmap')).toHaveClass(/active/);
    await expect.poll(() => page.evaluate(() => window.VOLT_STARMAP.debug?.().phase), { timeout: 20000 }).toBe('ready');
    expect(decodeURIComponent(page.url())).toContain(decodeURIComponent(href));
    await expect(page.locator('#starmap-app .starmap-share a.btn')).toHaveAttribute('href', /^#mining/);
});

for (const [name, hash, file, ready] of [
    ['로드아웃', '#loadout', 'loadout.js', '#loadout-ship-search'],
    ['성계지도', '#starmap', 'starmap.js', '#starmap-app .starmap-tab'],
]) {
    test(`${name}: 파일을 받지 못하면 실패 안내와 "다시 시도"가 나오고, 다시 시도하면 열린다`, async ({ page }) => {
        await mockApi(page, { fleet: true });
        let fail = true;
        await page.route(new RegExp(`/js/${file.replace('.', '\\.')}\\?`), (route) => (fail ? route.abort() : route.fallback()));
        await gotoSection(page, hash);
        const mount = page.locator(`${hash} [role="alert"]`);
        await expect(mount).toContainText('화면을 불러오지 못했습니다', { timeout: 20000 });
        fail = false;
        await page.locator(`${hash} button`, { hasText: '다시 시도' }).click();
        await expect(page.locator(ready).first()).toBeVisible({ timeout: 20000 });
    });
}
