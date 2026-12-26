const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// 첫 화면 경량화(P1-8): 탭 화면 파일은 처음 들어갈 때 VOLT_HELPER.loadTool 이 받는다 (docs/helper-tools.md 1.1).
// 바로 들어온 주소, 다른 화면에서 넘어오는 이동, 파일을 못 받은 뒤 "다시 시도", 홈 스크립트 수 상한을 고정한다.

// 홈이 받는 스크립트 수 상한. 탭 화면 파일을 다시 첫 화면에 올리면 이 수가 늘어 실패한다.
const HOME_SCRIPT_BUDGET = 26;
// Explicit security-only exception: one pinned local DOMPurify request is required before the synchronous shared renderer.
// This must never become a general budget increase for unrelated scripts or optional tab assets.
const REQUIRED_SECURITY_SCRIPT = '/assets/vendor/dompurify/purify.min.js';
const LAZY_FILES = ['starmap.js', 'volt-ai.js', 'loadout.js', 'loadout-calc.js', 'loadout-planner.js', 'loadout-layout.js', 'loadout-account.js' /* wave2a:account-save */, 'mining.js', 'gear.js',
    'ships.js', 'ship-imagery.js', 'trade-engine.js', 'uex.js', 'uex-panel.js', 'trade-planner.js', 'journey-ui.js', 'journey-calc.js'];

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
    expect(scripts.filter(path => path === REQUIRED_SECURITY_SCRIPT)).toEqual([REQUIRED_SECURITY_SCRIPT]);
    expect(scripts.indexOf(REQUIRED_SECURITY_SCRIPT)).toBeLessThan(scripts.indexOf('/js/search-render.js'));
    expect(scripts.filter(path => path !== REQUIRED_SECURITY_SCRIPT).length, scripts.join('\n')).toBeLessThanOrEqual(HOME_SCRIPT_BUDGET);
    expect(await page.evaluate(() => window.DOMPurify?.isSupported === true)).toBe(true);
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
    // 참가 현황은 날짜가 정해진 실제 일정에만 묻는다.
    await page.route(/\/api\/events$/, (route) => route.fulfill({ json: { items: [{ id: 'evt-dated-op', title: '테스트 작전', description: '날짜가 정해진 작전', type: '작전', status: '예정', dateLabel: '2099.01.15', eventDate: '2099-01-15' }] } }));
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

// 운영진이 CMS 에서 숨긴 함선(hidden)은 수록 수에서 빠진다. 실제 사이트의 248(게임 자료) → 244(공개 목록)와 같은 상황을 만든다.
const HIDDEN_SHIPS = ['anvil-ballista-dunestalker', 'anvil-ballista-snowblind', 'dragonfly-yellowjacket', 'nox-kue'];
async function mockOpenGuestWithHiddenShips(page) {
    await mockApi(page, { loggedIn: false });
    await page.route('**/api/tool-access', (route) => route.fulfill({ json: { community: true, helpers: true } }));
    await page.route('**/api/ship-overrides', (route) => route.fulfill({ json: { items: HIDDEN_SHIPS.map((id) => ({ id, shipId: id, hidden: true })) } }));
}
const CANONICAL_PATH = '/data/canonical/ships-canonical.json';

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    test(`홈 공개 모드(${viewport.width}×${viewport.height}): 내려 보기 시작하면 함선 자료를 받아, 카드가 보이기 전에 수(숨긴 함선 제외)가 맞춰진다`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await mockOpenGuestWithHiddenShips(page);
        let canonical = 0;
        page.on('request', (request) => { if (new URL(request.url()).pathname === CANONICAL_PATH) canonical += 1; });
        await gotoSection(page, '');
        // 홈만 보는 동안에는 받지 않는다(첫 화면 경량화).
        await page.waitForTimeout(1000);
        expect(canonical).toBe(0);
        const count = page.locator('[data-landing-count="ships"]');
        const top = () => count.evaluate((node) => node.getBoundingClientRect().top);
        // 조금만 내린다: 카드는 아직 화면 아래 300px 보다 멀다(예전에는 여기서 받지 않아, 다가간 뒤에 고정 숫자 248 이 244 로 바뀌었다).
        // 1224: 카드 제목이 작아지고 등장 이동 거리가 줄어 카드가 조금 올라왔다. 300px 밖에서 시작한다는 전제가 유지되도록,
        // 고정된 거리 대신 지금 카드 자리에서 30px 여유를 남기는 만큼만(10~120px) 내린다.
        const room = (await top()) - (viewport.height + 300);
        await page.mouse.wheel(0, Math.max(10, Math.min(120, Math.floor(room - 30))));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        expect(await top()).toBeGreaterThan(viewport.height + 300);
        await expect.poll(() => canonical).toBe(1);
        await expect(count).toHaveText('244');
        await expect(count).not.toBeInViewport();
        // 카드까지 내려가도 다시 받지 않고, 수는 그대로다.
        await count.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        expect(canonical).toBe(1);
        await expect(count).toHaveText('244');
        await expect.poll(() => page.evaluate(() => window.VOLT_TOOLS.shipName('avenger-titan'))).not.toBe('');
    });
}

test('홈 공개 모드: 카드가 보이는 동안 수가 바뀌어도 카드와 옆 글자가 밀리지 않는다', async ({ page }) => {
    // 카드로 바로 내려간 방문 + 늦게 오는 자료: 고정 숫자가 보이는 채로 수가 바뀐다.
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockOpenGuestWithHiddenShips(page);
    await page.route(`**${CANONICAL_PATH}`, async (route) => { await new Promise((resolve) => setTimeout(resolve, 900)); await route.fallback(); });
    await page.addInitScript(() => {
        window.__metricShift = 0;
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                if (entry.hadRecentInput) continue;
                if ((entry.sources || []).some((source) => source.node?.nodeType === 1 && source.node.closest('.landing-card'))) window.__metricShift += entry.value;
            }
        }).observe({ type: 'layout-shift', buffered: true });
    });
    await gotoSection(page, '');
    const count = page.locator('[data-landing-count="ships"]');
    await count.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(count).toBeInViewport();
    await expect(count).toHaveText('248');
    const box = (selector) => page.locator(selector).evaluate((node) => { const rect = node.getBoundingClientRect(); return [rect.x, rect.y + window.scrollY, rect.height].map(Math.round); });
    const cardBefore = await box('.landing-card[href="#ships"]');
    const labelBefore = await box('[data-i18n="landing.ships.metric"]');
    await expect(count).toHaveText('244');
    expect(await box('.landing-card[href="#ships"]')).toEqual(cardBefore);
    expect(await box('[data-i18n="landing.ships.metric"]')).toEqual(labelBefore);
    expect(await page.evaluate(() => window.__metricShift)).toBe(0);
});

test('다른 화면(FAQ)에서 내려 봐도 홈 카드 때문에 함선 자료를 받지 않는다', async ({ page }) => {
    await mockOpenGuestWithHiddenShips(page);
    let canonical = 0;
    page.on('request', (request) => { if (new URL(request.url()).pathname === CANONICAL_PATH) canonical += 1; });
    await gotoSection(page, '#faq');
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    expect(canonical).toBe(0);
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
        await expect(page.locator('#volt-ai-messages')).toContainText('함대원 전용');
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

// ── 3단계: 함선DB · 무역플래너 · 계산 파일(js/trade-engine.js) · 로드아웃/개인 장비 CSS ─────────────────
const GOLD = { id: 1, name: 'Gold', code: 'GOLD', category_name: 'Metal', is_visible: 1, is_available_live: 1 };
const mockGold = (page) => page.route(/\/api\/uex\/commodities$/, (route) => route.fulfill({ json: { status: 'ok', data: [GOLD] } }));

test.describe('바로 들어온 주소로 새로 늦게 받는 화면이 열린다', () => {
    test('#ships: 함선DB 파일과 사진 목록을 받은 뒤 조작 요소와 목록이 나온다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        const scripts = scriptLog(page);
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships-grid [data-compare-ship-id]').first()).toBeVisible({ timeout: 20000 });
        await expect(page.locator('#ships .ships-controls')).toBeVisible();
        await expect(page.locator('#ships .tool-load-notice')).toHaveCount(0);
        expect(scripts.filter((url) => /\/js\/(ships|ship-imagery)\.js$/.test(url)).sort()).toEqual(['/js/ship-imagery.js', '/js/ships.js']);
        // 정렬 선택지 정리(가격 정렬 제거)와 사진은 예전처럼 첫 그리기에 들어 있다.
        await expect(page.locator('#ship-sort option[value^="price"]')).toHaveCount(0);
        await page.locator('#ship-search').fill('C2 Hercules');
        await expect(page.locator('[data-ship-id="c2-hercules"] .ship-photo img')).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('#ships (로그아웃 · 공개 모드)', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await page.route('**/api/tool-access', (route) => route.fulfill({ json: { community: true, helpers: true } }));
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships-grid [data-compare-ship-id]').first()).toBeVisible({ timeout: 20000 });
    });

    test('#ships (권한 없음): 함선DB 파일을 받지 않고 안내만 보인다', async ({ page }) => {
        const scripts = scriptLog(page);
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships .community-gate')).toBeVisible();
        await expect(page.locator('#ships .community-gate a.btn-primary')).toBeVisible();
        await page.waitForTimeout(500);
        expect(scripts).not.toContain('/js/ships.js');
        expect(scripts).not.toContain('/js/ship-imagery.js');
    });

    test('#trade-planner: 플래너 파일을 받은 뒤 입력칸이 나오고 시세 패널이 준비된다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        const scripts = scriptLog(page);
        await mockApi(page);
        await mockGold(page);
        await gotoSection(page, '#trade-planner');
        await expect(page.locator('#uex-status')).toHaveText(/상품 1종/, { timeout: 20000 });
        await expect(page.locator('#trade-planner .tool-load-notice')).toHaveCount(0);
        await expect(page.locator('#logistics-ship-search')).toBeVisible();
        const wanted = ['/js/trade-engine.js', '/js/uex.js', '/js/uex-panel.js', '/js/trade-planner.js'];
        expect(scripts.filter((url) => wanted.includes(url)).sort()).toEqual([...wanted].sort());
        expect(scripts).not.toContain('/js/ships.js');
        // 시세 패널(js/uex-panel.js)의 상품 검색이 연결되어 있다.
        await page.locator('#uex-commodity-search').fill('Gold');
        await expect(page.locator('#uex-commodity-results [data-commodity-id="1"]')).toBeVisible();
        expect(await page.evaluate(() => [typeof window.VOLT_UEX?.fetchUexData, typeof window.VOLT_UEX_PANEL?.openCommodity, typeof window.VOLT_TRADE_PLANNER?.setup, typeof window.VOLT_TRADE_ENGINE?.cargoOptions]))
            .toEqual(['function', 'function', 'function', 'function']);
        expect(errors).toEqual([]);
    });

    for (const [hash, ready] of [
        ['#routes', '#routes-app [class^="routes-"]'],
        ['#market', '#market-app .market-tab'],
        ['#routes?tab=tour', '#tours-app .tours-tabs'],
    ]) {
        test(`${hash}: 계산 파일을 받아 화면이 열린다`, async ({ page }) => {
            const errors = trackConsoleErrors(page);
            const scripts = scriptLog(page);
            await mockApi(page, { fleet: true });
            await gotoSection(page, hash);
            await expect(page.locator(ready).first()).toBeVisible({ timeout: 20000 });
            expect(scripts).toContain('/js/trade-engine.js');
            expect(scripts.some((url) => /\/js\/(routes|market|tours)\.js$/.test(url))).toBe(true);
            expect(await page.evaluate(() => typeof window.VOLT_TRADE_ENGINE?.rankRoutes)).toBe('function');
            expect(scripts).not.toContain('/js/uex-panel.js');
            expect(errors).toEqual([]);
        });
    }

    test('#mining · #loadout: 함께 쓰는 파일(계산 파일 · 사진 목록)을 그 화면이 같이 받는다', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#mining');
        await expect(page.locator('#mining-app .mining-table').first()).toBeVisible({ timeout: 20000 });
        expect(await page.evaluate(() => typeof window.VOLT_TRADE_ENGINE?.state?.get)).toBe('function');
        expect(await page.evaluate(() => Boolean(window.VOLT_SHIP_IMAGERY))).toBe(false);
        await page.evaluate(() => { window.location.hash = '#loadout'; });
        await expect(page.locator('#loadout-ship-search')).toBeVisible({ timeout: 20000 });
        expect(await page.evaluate(() => typeof window.VOLT_SHIP_IMAGERY?.get)).toBe('function');
    });
});

test('함선DB 파일을 받는 동안에는 조작 요소를 가리고 "불러오는 중"만 보여 준다', async ({ page }) => {
    await mockApi(page);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(/\/js\/ships\.js\?/, async (route) => { await held; await route.fallback(); });
    // The held script would keep the window `load` event from firing, so do not wait for it.
    await page.goto('/#ships', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    await expect(page.locator('#ships .tool-load-notice [role="status"]')).toHaveText('불러오는 중…');
    await expect(page.locator('#ships .section-header')).toBeVisible();
    await expect(page.locator('#ships .ships-controls')).toBeHidden();
    await expect(page.locator('#ships-grid')).toBeHidden();
    release();
    await expect(page.locator('#ships-grid [data-compare-ship-id]').first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#ships .ships-controls')).toBeVisible();
    await expect(page.locator('#ships .tool-load-notice')).toHaveCount(0);
});

test('홈의 전역 검색에서 아직 받지 않은 함선DB의 함선 상세가 열린다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const scripts = scriptLog(page);
    await mockApi(page);
    await gotoSection(page, '');
    await page.locator('#search-toggle').click();
    await page.locator('#global-search-input').fill('Asgard');
    const result = page.locator('.search-result[data-search-section="ships"]').first();
    await expect(result).toBeVisible();
    expect(scripts).not.toContain('/js/ships.js');
    await result.click();
    await expect(page.locator('#ships')).toHaveClass(/active/);
    await expect(page.locator('#global-modal')).toHaveClass(/active/, { timeout: 20000 });
    await expect(page.locator('#global-modal')).toContainText('Asgard');
    await expect(page.locator('#global-modal .ship-photo-detail img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#ships-grid [data-compare-ship-id]').first()).toBeVisible();
    expect(errors).toEqual([]);
});

test('무역플래너의 추천 함선 카드: 함선DB 파일을 받기 전에도 "플래너에서 사용"과 "함선 상세"가 동작한다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const scripts = scriptLog(page);
    await mockApi(page);
    await gotoSection(page, '#trade-planner');
    await page.locator('.recommended-trade-ships > summary').click();
    const card = page.locator('#recommended-trade-grid .recommended-trade-card', { hasText: 'Caterpillar' }).first();
    await expect(card).toBeVisible({ timeout: 20000 });
    expect(scripts).not.toContain('/js/ships.js');
    await card.locator('[data-use-planner-ship-id]').click();
    await expect(page.locator('#logistics-ship')).toHaveValue('caterpillar');
    await expect(page.locator('#logistics-ship-summary')).toBeVisible();
    expect(scripts).not.toContain('/js/ships.js');
    await card.locator('[data-open-ship-id]').click();
    await expect(page.locator('#global-modal')).toHaveClass(/active/, { timeout: 20000 });
    await expect(page.locator('#global-modal')).toContainText('Caterpillar');
    expect(scripts).toContain('/js/ships.js');
    expect(errors).toEqual([]);
});

test('함선 상세에서 아직 받지 않은 무역플래너로 넘어가면 그 함선과 화물량이 적용된다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const scripts = scriptLog(page);
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#ships');
    await page.locator('#ship-search').fill('C2 Hercules');
    await page.locator('[data-ship-id="c2-hercules"] .ship-name-btn').click();
    await expect(page.locator('#global-modal')).toHaveClass(/active/);
    expect(scripts).not.toContain('/js/trade-engine.js');
    expect(scripts).not.toContain('/js/uex-panel.js');
    await page.locator('#global-modal [data-use-planner-ship-id]').click();
    await expect(page.locator('#trade-planner')).toHaveClass(/active/);
    await expect(page.locator('#logistics-ship')).toHaveValue('c2-hercules', { timeout: 20000 });
    await expect(page.locator('#logistics-cargo')).toHaveValue('696');
    await expect(page.locator('#logistics-ship-summary')).toContainText('696 SCU');
    expect(scripts).toContain('/js/uex-panel.js');
    expect(errors).toEqual([]);
});

test('함선 상세에서 무역 경로로: 계산 파일을 받기 전이어도 고른 함선이 공용 선택값에 적힌다', async ({ page }) => {
    const scripts = scriptLog(page);
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#ships');
    await page.locator('#ship-search').fill('C2 Hercules');
    await page.locator('[data-ship-id="c2-hercules"] .ship-name-btn').click();
    await expect(page.locator('#global-modal')).toHaveClass(/active/);
    expect(scripts).not.toContain('/js/trade-engine.js');
    await page.locator('#global-modal [data-volt-open="routes"]').click();
    await expect(page.locator('#routes-ship')).toHaveValue('c2-hercules', { timeout: 20000 });
    await expect(page.locator('#global-modal')).not.toHaveClass(/active/);
    expect(await page.evaluate(() => window.VOLT_TRADE_ENGINE.state.get().ship)).toBe('c2-hercules');
});

test('채광에서 "팔 곳 찾기"로 아직 받지 않은 무역플래너의 시세 패널이 그 상품으로 열린다', async ({ page }) => {
    const scripts = scriptLog(page);
    await mockApi(page, { fleet: true });
    const now = Math.floor(Date.now() / 1000);
    await page.route('**/api/uex/**', (route) => {
        const url = new URL(route.request().url());
        const data = url.pathname === '/api/uex/commodities' ? [GOLD]
            : /\/commodities\/1\/prices/.test(url.pathname) ? [
                { id_terminal: 101, terminal_name: 'Port A', id_commodity: 1, commodity_name: 'Gold', price_buy: 100, price_sell: 0, date_modified: now },
                { id_terminal: 102, terminal_name: 'Port B', id_commodity: 1, commodity_name: 'Gold', price_buy: 0, price_sell: 180, date_modified: now }] : [];
        return route.fulfill({ json: { status: 'ok', data } });
    });
    await gotoSection(page, '#mining?m=Ore_Gold');
    const sell = page.locator('#mining-app .journey-mining-next').getByRole('button', { name: '팔 곳 찾기' });
    await expect(sell).toBeVisible({ timeout: 20000 });
    expect(scripts).not.toContain('/js/uex-panel.js');
    await sell.click();
    await expect(page.locator('#trade-planner')).toHaveClass(/active/, { timeout: 20000 });
    await expect(page.locator('#uex-commodity-select')).toHaveValue('1', { timeout: 20000 });
    await expect(page.locator('#uex-results')).toContainText('Port B');
    expect(await page.evaluate(() => window.VOLT_UEX_PANEL.getCurrentModel()?.commodity?.id)).toBe(1);
});

for (const [name, hash, file, ready] of [
    ['함선DB', '#ships', 'ships.js', '#ships-grid [data-compare-ship-id]'],
    ['무역플래너', '#trade-planner', 'uex-panel.js', '#logistics-ship-search'],
    ['무역플래너(계산 파일)', '#trade-planner', 'trade-engine.js', '#logistics-ship-search'],
    ['무역 경로(계산 파일)', '#routes', 'trade-engine.js', '#routes-app [class^="routes-"]'],
    ['로드아웃(이어서 보기 화면 파일)', '#loadout', 'journey-ui.js', '#loadout-ship-search'],
    ['채광(운송 계획 계산 파일)', '#mining', 'journey-calc.js', '#mining-app .mining-table'],
]) {
    test(`${name}: ${file} 을 받지 못하면 실패 안내와 "다시 시도"가 나오고, 다시 시도하면 열린다`, async ({ page }) => {
        await mockApi(page, { fleet: true });
        let fail = true;
        await page.route(new RegExp(`/js/${file.replace('.', '\\.')}\\?`), (route) => (fail ? route.abort() : route.fallback()));
        await gotoSection(page, hash);
        await expect(page.locator(`${hash} [role="alert"]:not([hidden])`)).toContainText('화면을 불러오지 못했습니다', { timeout: 20000 });
        await expect(page.locator(ready).first()).toBeHidden();
        fail = false;
        await page.locator(`${hash} button`, { hasText: '다시 시도' }).click();
        await expect(page.locator(ready).first()).toBeVisible({ timeout: 20000 });
        await expect(page.locator(`${hash} [role="alert"]:not([hidden])`)).toHaveCount(0);
    });
}

test('다른 화면에서 함선 상세를 열 때 함선DB 파일을 받지 못하면 알리고, 다시 누르면 열린다', async ({ page }) => {
    await mockApi(page);
    let fail = true;
    await page.route(/\/js\/ships\.js\?/, (route) => (fail ? route.abort() : route.fallback()));
    await gotoSection(page, '#trade-planner');
    await page.locator('.recommended-trade-ships > summary').click();
    const open = page.locator('#recommended-trade-grid [data-open-ship-id="caterpillar"]').first();
    await expect(open).toBeVisible({ timeout: 20000 });
    await open.click();
    await expect(page.getByText('함선DB를 불러오지 못했습니다')).toBeVisible();
    await expect(page.locator('#global-modal.active')).toHaveCount(0);
    fail = false;
    await open.click();
    await expect(page.locator('#global-modal')).toHaveClass(/active/, { timeout: 20000 });
    await expect(page.locator('#global-modal')).toContainText('Caterpillar');
});

// ── 4단계: "이어서 보기"(js/journey.js 상태 + js/journey-ui.js 화면) ─────────────────────────────────────────
test('이어서 보기: 화면 파일을 받기 전에 적은 선택이 남고 저장되며, 화면을 열면 그 값으로 그린다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const scripts = scriptLog(page);
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: [] } }));
    await gotoSection(page, '');
    await page.waitForLoadState('load');
    const before = await page.evaluate(() => {
        const journey = window.VOLT_JOURNEY;
        journey.ship('lazy-test-ship', 'Lazy Test Ship', { slot: 2 });
        journey.transport('other-ship', 'Other Ship');
        return { ui: typeof journey.renderTrade, selection: journey.getSelection(), context: journey.currentContext('test'), stored: JSON.parse(sessionStorage.getItem('volt-journey-v1')) };
    });
    expect(before.ui).toBe('undefined');
    expect(scripts).not.toContain('/js/journey-ui.js');
    expect(before.selection).toMatchObject({ shipId: 'lazy-test-ship', shipLabel: 'Lazy Test Ship', loadout: { slot: 2 }, mode: 'buy', crafts: [] });
    expect(before.stored).toEqual(before.selection);
    expect(before.context).toMatchObject({ kind: 'journey', origin: 'test', maxAgeDays: 3, shipId: 'lazy-test-ship', loadout: { slot: 2 }, cargoScu: null, crafts: [] });

    await page.evaluate(() => { window.location.hash = '#mining'; });
    await expect(page.locator('#mining-app .mining-table').first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#journey-mining .journey-selection')).toContainText('Lazy Test Ship');
    await expect(page.locator('#journey-mining .journey-selection')).toContainText('장착 구성 2 유지');
    expect(scripts.filter((url) => /\/js\/journey/.test(url)).sort()).toEqual(['/js/journey-calc.js', '/js/journey-ui.js', '/js/journey.js']);
    const after = await page.evaluate(() => ({ ui: typeof window.VOLT_JOURNEY.renderTrade, selection: window.VOLT_JOURNEY.getSelection(), context: window.VOLT_JOURNEY.currentContext('test') }));
    expect(after.ui).toBe('function');
    expect(after.selection).toMatchObject({ shipId: 'lazy-test-ship', shipLabel: 'Lazy Test Ship', loadout: { slot: 2 } });
    // 계산 파일을 받기 전과 받은 뒤의 AI 검토 입력이 같다(같은 수 규칙).
    expect(after.context).toEqual({ ...before.context, mineralId: after.context.mineralId, locationId: after.context.locationId });

    // 새로 고쳐도(같은 탭 세션) 선택이 돌아온다.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    expect(await page.evaluate(() => window.VOLT_JOURNEY.getSelection())).toMatchObject({ shipId: 'lazy-test-ship', shipLabel: 'Lazy Test Ship', loadout: { slot: 2 } });
    expect(errors).toEqual([]);
});

test('이어서 보기: 화면 파일을 받기 전에 부른 화면 메서드는 받은 뒤에 실행된다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: [] } }));
    await gotoSection(page, '');
    await page.waitForLoadState('load');
    expect(await page.evaluate(() => typeof window.VOLT_JOURNEY.renderTrade)).toBe('undefined');
    await page.evaluate(() => { window.VOLT_JOURNEY.open('craft'); });
    await expect(page.locator('#mining')).toHaveClass(/active/, { timeout: 20000 });
    await expect(page.locator('#journey-crafts h3')).toBeVisible({ timeout: 20000 });
    expect(errors).toEqual([]);
});

test('이어서 보기: 화면 파일을 받지 못해도 선택은 적히고, 다시 시도해 열면 그 값으로 그린다', async ({ page }) => {
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: [] } }));
    let fail = true;
    await page.route(/\/js\/journey-ui\.js\?/, (route) => (fail ? route.abort() : route.fallback()));
    await gotoSection(page, '#mining');
    await expect(page.locator('#mining [role="alert"]')).toContainText('화면을 불러오지 못했습니다', { timeout: 20000 });
    await page.evaluate(() => { window.VOLT_JOURNEY.ship('lazy-test-ship', 'Lazy Test Ship'); });
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('volt-journey-v1')).shipId)).toBe('lazy-test-ship');
    fail = false;
    await page.locator('#mining button', { hasText: '다시 시도' }).click();
    await expect(page.locator('#mining-app .mining-table').first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#journey-mining .journey-selection')).toContainText('Lazy Test Ship');
});

test('로드아웃 · 개인 장비 CSS 는 홈에서 받지 않고, 화면을 처음 그리기 전에 styles.css 와 motion.css 사이에 실린다', async ({ page }) => {
    const styles = [];
    page.on('request', (request) => { if (request.resourceType() === 'stylesheet') styles.push(new URL(request.url()).pathname); });
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {}, byName: [] } }));
    await page.addInitScript(() => {
        // 화면 내용이 처음 생기는 순간에 그 화면 CSS 가 이미 적용돼 있었는지 기록한다.
        window.__firstDraw = {};
        new MutationObserver(() => {
            for (const name of ['loadout', 'gear']) {
                const node = document.getElementById(name + '-app');
                if (!node || window.__firstDraw[name] !== undefined || !node.querySelector('[class^="' + name + '-"]')) continue;
                window.__firstDraw[name] = Boolean(document.querySelector('link[data-tool-style="' + name + '"]')?.sheet);
            }
        }).observe(document, { childList: true, subtree: true });
    });
    await gotoSection(page, '');
    await page.waitForTimeout(500);
    expect(styles.sort()).toEqual(['/css/motion.css', '/css/styles.css']);
    await page.evaluate(() => { window.location.hash = '#gear'; });
    await expect(page.locator('#gear-app .gear-table').first()).toBeVisible({ timeout: 20000 });
    await page.evaluate(() => { window.location.hash = '#market'; });
    await expect(page.locator('#market-app .market-tab').first()).toBeVisible({ timeout: 20000 });
    await page.evaluate(() => { window.location.hash = '#loadout'; });
    await expect(page.locator('#loadout-ship-search')).toBeVisible({ timeout: 20000 });
    expect(await page.evaluate(() => window.__firstDraw)).toEqual({ gear: true, loadout: true });
    // 받은 순서(gear → market → loadout)와 상관없이 예전 규칙 순서대로 놓인다: styles → loadout → gear → motion → 도구 CSS.
    expect(await page.evaluate(() => [...document.querySelectorAll('head link[rel="stylesheet"]')].map((link) => link.getAttribute('href').split('?')[0])))
        .toEqual(['css/styles.css', '/css/loadout.css', '/css/gear.css', 'css/motion.css', '/css/market.css']);
    // 떼어 낸 규칙이 실제로 적용된다: 이 값들은 loadout.css · gear.css 에만 있다.
    expect(await page.locator('#loadout-app .loadout-shippicker').evaluate((node) => getComputedStyle(node).display)).toBe('grid');
    expect(await page.evaluate(() => [...document.styleSheets].filter((sheet) => /\/css\/(loadout|gear)\.css/.test(sheet.href || '')).map((sheet) => sheet.cssRules.length > 100))).toEqual([true, true]);
});

test('로드아웃 CSS 를 받지 못하면 화면을 그리지 않고 "다시 시도"를 보여 주며, 다시 시도하면 꾸며진 화면이 열린다', async ({ page }) => {
    await mockApi(page);
    let fail = true;
    await page.route(/\/css\/loadout\.css\?/, (route) => (fail ? route.abort() : route.fallback()));
    await gotoSection(page, '#loadout');
    await expect(page.locator('#loadout [role="alert"]')).toContainText('화면을 불러오지 못했습니다', { timeout: 20000 });
    await expect(page.locator('#loadout-ship-search')).toHaveCount(0);
    fail = false;
    await page.locator('#loadout button', { hasText: '다시 시도' }).click();
    await expect(page.locator('#loadout-ship-search')).toBeVisible({ timeout: 20000 });
    expect(await page.evaluate(() => Boolean(document.querySelector('link[data-tool-style="loadout"]')?.sheet))).toBe(true);
});
