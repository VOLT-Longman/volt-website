const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { mockApi, mockMapTextures, gotoSection, trackConsoleErrors, newEnglishContext } = require('./helpers');

// UI 개편 3단계(2026-12): "내 함선 · 예산"은 모든 도구가 함께 쓰는 하나의 선택이다 (js/journey.js, docs/design-system.md 8장).
// 한 곳에서 정하면 다른 도구가 다시 묻지 않고 같은 값을 보여 주고, 새로 고쳐도 남는다.
const HOUR = 3600;
const BOX = [1, 2, 4, 8, 16, 24, 32];

async function mockTools(page) {
    const now = Math.floor(Date.now() / 1000);
    const meta = { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() };
    const terminals = [
        { id: 1, type: 'commodity', name: 'Admin - ARC-L1', nick: 'ARC-L1', code: 'ARCL1', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
        { id: 12, type: 'commodity', name: 'TDD - Area 18', nick: 'TDD Area 18', code: 'TDA18', live: true, system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    ];
    const market = [
        { t: 1, c: 47, buy: 7000, stock: 500, sb: 5, box: BOX, at: now - 2 * HOUR },
        { t: 12, c: 47, sell: 8500, box: BOX, at: now - 5 * HOUR },
    ];
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/market**', (route) => route.fulfill({ json: { status: 'ok', data: market, meta } }));
    await page.route('**/api/uex/terminals**', (route) => route.fulfill({ json: { status: 'ok', data: terminals, meta } }));
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: [{ id: 47, name: 'Laranite', code: 'LARA', kind: 'Metal', is_illegal: 0 }], meta } }));
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
}
const go = async (page, hash) => { await page.evaluate((next) => { window.location.hash = next; }, hash); };
const bar = (page) => page.locator('.section.active [data-context-bar] .v-context-btn');
const sheet = (page) => page.locator('#v-context-sheet[data-open]');
const stored = (page) => page.evaluate(() => { const raw = JSON.parse(localStorage.getItem('volt-helper-state-v1') || '{}'); return { ship: raw.ship ?? null, budget: raw.budget ?? null }; });

test('함선DB에서 한 번 정한 내 함선 · 예산을 무역 경로 · 시세 · 로드아웃 · 무역플래너가 다시 묻지 않고 쓰고, 새로 고쳐도 남는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockTools(page);
    await gotoSection(page, '#ships');
    // 아직 정하지 않았다.
    await expect(bar(page)).toContainText('내 함선');
    await expect(bar(page)).toContainText('선택');
    await expect(bar(page)).toContainText('제한 없음');
    await bar(page).click();
    await expect(sheet(page)).toBeVisible();
    await sheet(page).locator('#v-context-ship').selectOption('c2-hercules');
    await sheet(page).locator('#v-context-budget').fill('150만');
    await sheet(page).locator('#v-context-budget').press('Enter');
    await expect(sheet(page).locator('#v-context-budget')).toHaveValue('1,500,000');
    await sheet(page).getByRole('button', { name: '완료' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(bar(page)).toContainText('C2 허큘리스');
    await expect(bar(page)).toContainText('696 SCU');
    await expect(bar(page)).toContainText('150만 aUEC');
    expect(await stored(page)).toEqual({ ship: 'c2-hercules', budget: 1500000 });

    const everywhere = async () => {
        // 무역 경로: 화면 안의 입력 줄이 같은 값을 보여 준다(같은 조작을 머리에 한 번 더 두지 않는다).
        await go(page, '#routes');
        await expect(page.locator('#routes-ship')).toHaveValue('c2-hercules');
        await expect(page.locator('#routes-budget')).toHaveValue('1,500,000');
        await expect(page.locator('#routes [data-context-bar]')).toHaveCount(0);
        // 시세
        await go(page, '#market');
        await expect(page.locator('#market-app select[data-k="my-ship"]')).toHaveValue('c2-hercules');
        await expect(page.locator('#market-my-money')).toHaveValue('1,500,000');
        // 로드아웃: 내 함선의 구성이 바로 열린다.
        await go(page, '#loadout');
        await expect(page.locator('#loadout-ship-title')).toContainText('C2 허큘리스');
        // 무역플래너: 운송 함선과 사용할 자금.
        await go(page, '#trade-planner');
        await expect(page.locator('#logistics-ship')).toHaveValue('c2-hercules');
        await expect(page.locator('#logistics-cargo')).toHaveValue('696');
        await expect(page.locator('#journey-budget')).toHaveValue('1,500,000');
        // 채광의 머리 단추도 같은 값이다.
        await go(page, '#mining');
        await expect(bar(page)).toContainText('C2 허큘리스');
        await expect(bar(page)).toContainText('150만 aUEC');
    };
    await everywhere();
    await page.reload();
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    await expect(bar(page)).toContainText('C2 허큘리스');
    await everywhere();
    expect(errors).toEqual([]);
});

test('다른 도구에서 바꾼 함선 · 예산도 모든 곳이 따라온다 (무역 경로 → 무역플래너 → 함선DB), 지우면 함께 지워진다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockTools(page);
    await page.addInitScript(() => { if (!localStorage.getItem('volt-helper-state-v1')) localStorage.setItem('volt-helper-state-v1', JSON.stringify({ v: 1, ship: 'c2-hercules', budget: 500000 })); });
    await gotoSection(page, '#routes');
    await page.locator('#routes-ship').selectOption('caterpillar');
    await page.locator('#routes-budget').fill('1억 5천만');
    await page.locator('#routes-budget').press('Enter');
    await expect(page.locator('#routes-budget')).toHaveValue('150,000,000');
    await go(page, '#trade-planner');
    await expect(page.locator('#logistics-ship')).toHaveValue('caterpillar');
    await expect(page.locator('#journey-budget')).toHaveValue('150,000,000');
    // 무역플래너에서 예산을 한국식 표기로 고치고 운송 함선을 바꾼다.
    await page.locator('#journey-budget').fill('200만원');
    await page.locator('#logistics-ship-search').fill('hull c');
    await page.locator('#logistics-ship-results [data-planner-ship-id="hull-c"]').click();
    expect(await stored(page)).toEqual({ ship: 'hull-c', budget: 2000000 });
    await go(page, '#routes');
    await expect(page.locator('#routes-ship')).toHaveValue('hull-c');
    await expect(page.locator('#routes-budget')).toHaveValue('2,000,000');
    await go(page, '#ships');
    await expect(bar(page)).toContainText('헐 C');
    await expect(bar(page)).toContainText('200만 aUEC');
    // 모두 지우기
    await bar(page).click();
    await sheet(page).getByRole('button', { name: '모두 지우기' }).click();
    await expect(sheet(page).locator('#v-context-ship')).toHaveValue('');
    await expect(sheet(page).locator('#v-context-ship')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(bar(page)).toContainText('선택');
    expect(await stored(page)).toEqual({ ship: null, budget: null });
    await go(page, '#routes');
    await expect(page.locator('#routes-ship')).toHaveValue('');
    await expect(page.locator('#routes-budget')).toHaveValue('');
});

test('화물칸이 없는 함선(전투기)을 내 함선으로 골라 두면, 새로 열어도 플래너가 기억하는 운송 함선으로 바뀌지 않는다', async ({ page }) => {
    await mockApi(page, { loggedIn: false, community: true });
    await gotoSection(page, '#trade-planner');
    await page.evaluate(() => window.VOLT_JOURNEY.context.set({ ship: 'c2-hercules' }));
    await expect(page.locator('#logistics-ship')).toHaveValue('c2-hercules');
    await go(page, '#ships');
    await bar(page).click();
    await sheet(page).locator('#v-context-ship').selectOption('gladius');
    await sheet(page).getByRole('button', { name: '완료' }).click();
    await expect(bar(page)).toContainText('글라디우스');
    await page.reload();
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    // 운송 함선은 플래너에 따로 남아 있고 내 함선은 그대로다.
    await go(page, '#trade-planner');
    await expect(page.locator('#logistics-ship')).toHaveValue('c2-hercules');
    expect((await stored(page)).ship).toBe('gladius');
    // 이 화면을 바로 열어도 '이어서 보기' 띠에 내 함선의 이름과 따로 쓰는 운송 함선이 나온다(띠는 함선 이름을 받기 전에 처음 그려진다).
    await page.reload();
    const selection = page.locator('#journey-trade .journey-selection');
    await expect(selection.locator('strong')).toHaveText('이지스 글라디우스');
    await expect(selection).toContainText('운송 함선: 크루세이더 C2 허큘리스');
    await go(page, '#ships');
    await expect(bar(page)).toContainText('글라디우스');
});

test('함선 상세에서 함대 보유 현황을 보는 것만으로는 내 함선이 바뀌지 않는다', async ({ page }) => {
    await mockApi(page, { loggedIn: false, community: true });
    await page.route('**/api/fleet/roster**', (route) => route.fulfill({ json: { available: false, code: 'fleet_roster_unavailable', viewer: 'guest', items: [] } }));
    await gotoSection(page, '#ships');
    await page.evaluate(() => window.VOLT_JOURNEY.context.set({ ship: 'c2-hercules' }));
    for (const ship of ['freelancer', 'gladius']) {
        await page.waitForFunction((id) => Boolean(window.VOLT_TOOLS.shipInfo(id)), ship); // 함선 목록이 아직 오지 않았으면 상세가 열리지 않는다
        await page.evaluate((id) => window.VOLT_TOOLS.open('ship', id), ship);
        await page.locator('#global-modal.active [data-volt-open="fleet-ships"]').click();
        await expect(page).toHaveURL(new RegExp(`#fleet-ships\\?ship=${ship}$`));
        await go(page, '#ships');
        await expect(bar(page)).toContainText('C2 허큘리스');
        expect((await stored(page)).ship).toBe('c2-hercules');
    }
});

test('읽을 수 없는 예산은 저장하지 않고 이유를 알린다', async ({ page }) => {
    await mockTools(page);
    await page.addInitScript(() => { if (!localStorage.getItem('volt-helper-state-v1')) localStorage.setItem('volt-helper-state-v1', JSON.stringify({ v: 1, ship: null, budget: 500000 })); });
    await gotoSection(page, '#ships');
    await bar(page).click();
    const input = sheet(page).locator('#v-context-budget');
    await expect(input).toHaveValue('500,000');
    await input.fill('많이');
    await input.press('Enter');
    // 빈 값(aria-invalid="")은 보조 기술에 '오류 아님'으로 읽히므로 "true"로 적는다.
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(sheet(page).locator('#v-context-budget-hint')).toHaveAttribute('role', 'alert');
    await expect(sheet(page).locator('#v-context-budget-hint')).toContainText('읽지 못했습니다');
    expect(await stored(page)).toEqual({ ship: null, budget: 500000 });
    // 빠른 단추와 올바른 값은 바로 적용된다.
    await input.fill('500000');
    await sheet(page).getByRole('button', { name: '+100만' }).click();
    await expect(input).toHaveValue('1,500,000');
    await expect(input).not.toHaveAttribute('aria-invalid');
    expect(await stored(page)).toEqual({ ship: null, budget: 1500000 });
    await sheet(page).getByRole('button', { name: '제한 없음' }).click();
    expect(await stored(page)).toEqual({ ship: null, budget: null });
});

test('내 함선 · 예산 단추는 키보드로 열고 닫는다: 대화상자 이름, 초점 가둠, Esc, 초점 복귀', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockTools(page);
    await gotoSection(page, '#ships');
    const button = bar(page);
    await expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = sheet(page);
    await expect(dialog).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(page.getByRole('dialog', { name: '내 함선 · 예산' })).toBeVisible();
    // 넓은 화면: 단추 아래에 붙는 팝오버(뒤 화면을 막지 않는다).
    const [buttonBox, dialogBox] = [await button.boundingBox(), await dialog.boundingBox()];
    expect(dialogBox.y).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height);
    expect(dialogBox.y - (buttonBox.y + buttonBox.height)).toBeLessThanOrEqual(16);
    expect(dialogBox.width).toBeLessThanOrEqual(400);
    await expect(dialog).not.toHaveAttribute('aria-modal', 'true');
    // 초점은 창 안에서만 돈다.
    await expect(dialog).toBeFocused();
    const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest('#v-context-sheet')));
    for (let step = 0; step < 12; step += 1) { await page.keyboard.press('Tab'); expect(await inside()).toBe(true); }
    for (let step = 0; step < 12; step += 1) { await page.keyboard.press('Shift+Tab'); expect(await inside()).toBe(true); }
    // 키보드로 고른다.
    await dialog.locator('#v-context-ship').focus();
    await dialog.locator('#v-context-ship').selectOption('caterpillar');
    await expect(button).toContainText('캐터필러');
    const audit = await new AxeBuilder({ page }).include('#ships .section-header').analyze();
    expect(audit.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact))).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    // 단추를 다시 누르면 열리고, 한 번 더 누르면 닫힌다.
    await page.keyboard.press('Space');
    await expect(sheet(page)).toBeVisible();
    await button.click();
    await expect(sheet(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('휴대폰 390px: 단추는 설명 아래 한 줄, 창은 아래 시트이고 가로로 넘치지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockTools(page);
    await page.addInitScript(() => { if (!localStorage.getItem('volt-helper-state-v1')) localStorage.setItem('volt-helper-state-v1', JSON.stringify({ v: 1, ship: 'c2-hercules', budget: 12345678 })); });
    await gotoSection(page, '#mining');
    const button = bar(page);
    await expect(button).toContainText('C2 허큘리스');
    const box = await button.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(15);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    // 숫자와 단위는 한 줄에 있다(줄바꿈으로 갈라지지 않는다).
    const lines = await button.locator('.v-context-value').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))));
    expect(lines).toEqual([1, 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await button.click();
    const dialog = sheet(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    const sheetBox = await dialog.boundingBox();
    expect(sheetBox.width).toBe(390);
    expect(Math.abs(sheetBox.y + sheetBox.height - 844)).toBeLessThanOrEqual(1);
    await expect(page.locator('.v-sheet-backdrop')).toBeVisible();
    for (const control of await dialog.locator('select, input, button').all()) expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const audit = await new AxeBuilder({ page }).include('#v-context-sheet').analyze();
    expect(audit.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact))).toEqual([]);
    await page.locator('.v-sheet-backdrop').click({ position: { x: 20, y: 20 } });
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
});

test('성계지도는 내 함선으로 이동 시간을 어림하고, 머리 단추에서 바꾼 함선을 바로 쓴다', async ({ page }) => {
    await mockTools(page);
    await mockMapTextures(page);
    await page.addInitScript(() => { if (!localStorage.getItem('volt-helper-state-v1')) localStorage.setItem('volt-helper-state-v1', JSON.stringify({ v: 1, ship: 'c2-hercules', budget: null })); });
    await gotoSection(page, '#starmap');
    await expect(bar(page)).toContainText('C2 허큘리스');
    await bar(page).click();
    await sheet(page).locator('#v-context-ship').selectOption('caterpillar');
    await page.keyboard.press('Escape');
    await expect(bar(page)).toContainText('캐터필러');
    expect((await stored(page)).ship).toBe('caterpillar');
    expect(await page.evaluate(() => window.VOLT_TRADE_ENGINE.state.get().ship)).toBe('caterpillar');
});

test('무역허브: 허브 안내와 Discord 단추가 먼저, 그 아래 상단 메뉴와 같은 묶음의 도구 바로가기 (허브에서 쓰지 않는 내 함선 · 예산 단추는 없다)', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockTools(page);
    await gotoSection(page, '#hub');
    await expect(page.locator('#hub .section-header h2')).toHaveText('무역허브');
    await expect(page.locator('#hub [data-context-bar]')).toHaveCount(0);
    const groups = page.locator('#hub .hub-launch .hub-group');
    await expect(groups).toHaveCount(4);
    await expect(groups.locator('h4')).toHaveText(['함선', '무역', '활동', '지도 · AI']);
    const tools = page.locator('#hub .hub-launch .hub-tool');
    await expect(tools).toHaveCount(16); // wave1:links — 공식·외부 도구 카드 1장 추가 · wave1:payout — 수익 분배 카드 1장 추가 · wave2a:patch-changes — 패치 변경 사항 카드 1장 추가
    // 카드마다 이름과 한 줄 설명이 있고, 상단 메뉴가 가는 곳과 같은 주소다.
    const cards = await tools.evaluateAll((nodes) => nodes.map((node) => ({ href: node.getAttribute('href'), name: node.querySelector('strong').textContent.trim(), desc: node.querySelector('span').textContent.trim() })));
    for (const card of cards) { expect(card.name.length, card.href).toBeGreaterThan(0); expect(card.desc.length, card.href).toBeGreaterThan(3); }
    const navLinks = await page.locator('.nav-panel a[href^="#"], .nav-link[href="#starmap"], .nav-link[href="#ai"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')));
    for (const card of cards) expect(navLinks, card.href).toContain(card.href);
    // 허브 안내와 Discord 단추가 첫 화면(스크롤 없이)에 보이고, 도구 바로가기는 그 아래다.
    expect((await page.locator('#hub .hub-content h3').boundingBox()).y).toBeLessThan(400);
    const discord = page.locator('#hub .hub-content .hub-discord');
    await expect(discord).toHaveAttribute('href', 'https://discord.com/channels/1120507931457237092/1347135124680085535');
    expect((await discord.boundingBox()).y).toBeLessThan(600);
    expect((await page.locator('#hub .hub-launch').boundingBox()).y).toBeGreaterThan((await page.locator('#hub .hub-content').boundingBox()).y);
    await expect(page.locator('#hub .hub-content')).toContainText('VOLT-무역허브 소개');
    await expect(page.locator('#hub-features .hub-feature')).toHaveCount(3);
    await expect(page.locator('#hub .hub-notice')).toBeVisible();
    // 허브 안내가 첫 화면에 있어 등장 효과가 곧바로 돈다: 다 나타난 뒤에 대비를 잰다(나타나는 중에는 글자가 흐리다).
    await expect(page.locator('#hub-features .hub-feature').last()).toHaveCSS('opacity', '1');
    const audit = await new AxeBuilder({ page }).include('#hub').analyze();
    expect(audit.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact))).toEqual([]);
    await tools.filter({ hasText: '무역 경로' }).click();
    await expect(page).toHaveURL(/#routes$/);
    await expect(page.locator('#routes')).toHaveClass(/active/);
    expect(errors).toEqual([]);
});

test('무역허브: 로그인하지 않은 방문자에게도 허브 안내와 도구 바로가기가 보이고 좁은 화면에서 넘치지 않는다', async ({ page }) => {
    await mockApi(page, { loggedIn: false });
    await gotoSection(page, '#hub');
    await expect(page.locator('#hub .hub-launch .hub-tool')).toHaveCount(16); // wave1:links · wave1:payout · wave2a:patch-changes
    await expect(page.locator('#hub .hub-content h3')).toBeVisible();
    for (const width of [390, 360]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    }
});

test('English: the context control and hub read in English and numbers keep their units', async ({ browser }) => {
    const context = await newEnglishContext(browser, { viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await mockTools(page);
    await page.addInitScript(() => { if (!localStorage.getItem('volt-helper-state-v1')) localStorage.setItem('volt-helper-state-v1', JSON.stringify({ v: 1, ship: 'c2-hercules', budget: 2500000 })); });
    await gotoSection(page, '#hub');
    await expect(page.locator('#hub .section-header h2')).toHaveText('Trade Hub');
    await expect(page.locator('#hub .hub-discord')).toHaveText('Open the Discord trade channel ↗');
    await expect(page.locator('#hub .hub-launch .hub-group h4')).toHaveText(['Ships', 'Trade', 'Activities', 'Map · AI']);
    await go(page, '#mining');
    await expect(bar(page)).toContainText('My ship');
    await expect(bar(page)).toContainText('C2 Hercules');
    await expect(bar(page)).toContainText('696 SCU');
    await expect(bar(page)).toContainText('2.5M aUEC');
    await bar(page).click();
    await expect(page.getByRole('dialog', { name: 'My ship and budget' })).toBeVisible();
    await expect(sheet(page).getByRole('button', { name: 'Clear both' })).toBeVisible();
    await context.close();
});

test('홈에서는 내 함선 · 예산이 화면 파일이나 함선 자료를 받지 않는다', async ({ page }) => {
    const requests = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await mockTools(page);
    await page.addInitScript(() => { if (!localStorage.getItem('volt-helper-state-v1')) localStorage.setItem('volt-helper-state-v1', JSON.stringify({ v: 1, ship: 'c2-hercules', budget: 2500000 })); });
    await gotoSection(page, '');
    await page.waitForLoadState('load');
    await page.waitForTimeout(1200);
    expect(requests.filter((path) => /journey-ui|journey-calc|trade-engine|\/data\/canonical\//.test(path))).toEqual([]);
    // 저장된 선택은 화면 파일 없이도 읽힌다.
    expect(await page.evaluate(() => window.VOLT_JOURNEY.context.get())).toEqual({ ship: 'c2-hercules', budget: 2500000 });
    expect(await page.evaluate(() => window.VOLT_JOURNEY.getSelection().shipId)).toBe('c2-hercules');
});
