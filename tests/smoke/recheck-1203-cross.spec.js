// 2026-12-03 라이브 재점검에서 "화면 사이를 오갈 때" 나온 문제들이 되돌아오지 않게 막는 시험.
// 가격은 모두 가짜 응답이고(실제 시세 · 외부 요청 없음), 광물 · 임무 · 함선은 저장소의 게임 자료를 그대로 읽는다.
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext, SHIPS_CARDS } = require('./helpers');

const PC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const HOUR = 3600;
const ALL = [1, 2, 4, 8, 16, 24, 32];
const C2 = { v: 1, ship: 'c2-hercules', budget: 500000, system: null, maxAgeDays: 3, time: {}, boxes: null };

// 상품 46가지(더 보기 두 번), 레브스키에서 사고파는 상품 40가지(휴대폰 한 곳 보기의 긴 표).
function tradeFixtures() {
    const now = Math.floor(Date.now() / 1000);
    const terminals = [
        { id: 1, type: 'commodity', name: 'Admin - ARC-L1', nick: 'ARC-L1', code: 'ARCL1', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
        { id: 12, type: 'commodity', name: 'TDD - Trade and Development Division - Area 18', nick: 'TDD Area 18', code: 'TDA18', live: true, system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
        { id: 778, type: 'commodity', name: 'Levski', nick: 'Levski', code: 'LEVSKI', live: true, system: 'Nyx', planet: 'Delamar', city: 'Levski', faction: "People's Alliance", flags: ['freightElevator'], maxBox: 32 },
    ];
    const commodities = [{ id: 5, name: 'Aluminum', code: 'ALUM', kind: 'Metal', is_illegal: 0 }];
    const market = [
        { t: 1, c: 5, buy: 300, stock: 900, sb: 6, box: ALL, at: now - 2 * HOUR },
        { t: 12, c: 5, sell: 420, box: ALL, at: now - HOUR },
    ];
    for (let i = 0; i < 45; i += 1) {
        const c = 200 + i;
        commodities.push({ id: c, name: `Testium ${String(i).padStart(2, '0')}`, code: `T${i}`, kind: 'Metal', is_illegal: 0 });
        market.push({ t: 1, c, buy: 100 + i, stock: 300, sb: 4, box: ALL, at: now - 2 * HOUR }, { t: 12, c, sell: 200 + i * 3, box: ALL, at: now - 2 * HOUR });
        if (i < 40) market.push(i % 2 ? { t: 778, c, buy: 90 + i, stock: 300, sb: 4, box: ALL, at: now - 2 * HOUR } : { t: 778, c, sell: 260 + i * 3, box: ALL, at: now - 2 * HOUR });
    }
    return { terminals, commodities, market };
}

async function prepare(page, { viewport = PC, state = null, api = { fleet: true }, trade = false, ai = false } = {}) {
    await page.setViewportSize(viewport);
    await mockApi(page, api);
    if (trade) {
        const data = tradeFixtures();
        const meta = { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date(Date.now() - 600000).toISOString() };
        await page.route('**/api/uex/market**', (route) => route.fulfill({ json: { status: 'ok', data: data.market, meta } }));
        await page.route('**/api/uex/terminals**', (route) => route.fulfill({ json: { status: 'ok', data: data.terminals, meta } }));
        await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: data.commodities, meta } }));
    }
    if (ai) {
        // 손님도 도구 화면을 볼 수 있는 공개 설정 + VOLT AI 가 켜진 상태(라이브와 같은 조건).
        await page.route('**/api/tool-access', (route) => route.fulfill({ json: { community: true, helpers: true } }));
        await page.route('**/api/ai/chat', (route) => route.fulfill({ json: { enabled: true, memberOnly: true, dailyLimit: 20 } }));
    }
    await page.addInitScript((saved) => {
        if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', 'ko');
        if (saved && !window.localStorage.getItem('volt-helper-state-v1')) window.localStorage.setItem('volt-helper-state-v1', JSON.stringify(saved));
    }, state);
}
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));
const hash = (page) => page.evaluate(() => window.location.hash);
const topOf = (locator) => locator.evaluate((node) => Math.round(node.getBoundingClientRect().top));
const miningReady = (page) => expect(page.locator('#mining-app .mining-tab').first()).toBeVisible({ timeout: 20000 });

test('J01 휴대폰: 광물이 적힌 주소로 채광 화면에 오면 그 광물의 상세가 바로 보인다 (직접 열기 · 제작 화면에서 넘어오기 · 뒤로 가기)', async ({ page }) => {
    await prepare(page, { viewport: PHONE });
    await gotoSection(page, '#mining?m=Ore_Iron');
    await miningReady(page);
    const title = page.locator('#mining-detail-title');
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    // 뒤늦게 오는 자료(가격 · 지도 연결)로 다시 그려도 상세가 밀려나지 않는다.
    await page.waitForTimeout(1200);
    const settled = await topOf(title);
    expect(settled).toBeGreaterThan(60);
    expect(settled).toBeLessThan(420);

    // 상세의 "정제소 찾기" → 뒤로: 광물 상세로 돌아온다(목록 한가운데가 아니다).
    await page.locator('.mining-detail [data-mining-refine]').first().click();
    await expect.poll(() => hash(page)).toContain('tab=ref');
    await page.goBack();
    await expect.poll(() => hash(page)).toBe('#mining?m=Ore_Iron');
    await expect(title).toBeInViewport();

    // 제작 화면의 "캐는 곳 보기"로 넘어와도 같다.
    await gotoSection(page, '#fabricator?bp=BP_CRAFT_Mining_Laser_SHIN_Klein_S0');
    const toMine = page.locator('#fabricator-app a[href^="#mining?m="]').first();
    await expect(toMine).toBeVisible({ timeout: 20000 });
    await toMine.click();
    await miningReady(page);
    await expect(title).toBeInViewport();
    await expect(title).toBeFocused();

    // 값 없는 채광 주소는 맨 위 첫 화면이다(상세로 끌고 가지 않는다).
    await page.evaluate(() => { window.location.hash = '#mining'; });
    await expect.poll(() => scrollY(page)).toBeLessThan(200);
});

test('J01 PC: 상세가 옆 칸에 바로 보이므로 화면을 옮기지 않는다', async ({ page }) => {
    await prepare(page, { viewport: PC });
    await gotoSection(page, '#mining?m=Ore_Iron');
    await miningReady(page);
    await expect(page.locator('#mining-detail-title')).toBeInViewport();
    expect(await scrollY(page)).toBe(0);
});

test('N01 휴대폰: 임무 상세의 청사진 보상 링크는 글자를 누르면 그 줄의 청사진이 열린다 (아랫줄이 윗줄을 덮지 않는다)', async ({ browser }) => {
    const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#missions?flag=bp&m=48c283cc-ab8f-45a8-ba52-20913315b90c');
    const links = page.locator('.missions-bps a');
    await expect(links.first()).toBeVisible({ timeout: 20000 });
    const count = await links.count();
    expect(count).toBeGreaterThan(1);
    for (let index = 0; index < count; index += 1) {
        const hit = await links.nth(index).evaluate((link) => {
            link.scrollIntoView({ block: 'center', behavior: 'instant' });
            const range = document.createRange();
            range.selectNodeContents(link);
            const text = range.getBoundingClientRect();
            const at = document.elementFromPoint(text.left + text.width / 2, text.top + text.height / 2);
            return { same: at === link || link.contains(at), row: Math.round(link.closest('li').getBoundingClientRect().height) };
        });
        expect(hit.same, `link ${index}`).toBe(true);
        expect(hit.row).toBeGreaterThanOrEqual(44);
    }
    const first = await links.first().getAttribute('href');
    await links.first().tap();
    await expect.poll(() => hash(page)).toBe(first);
    await context.close();
});

for (const [label, viewport] of [['PC', PC], ['휴대폰', PHONE]]) {
    test(`J04 함선 상세 창 (${label}): 뒤로 가기로 닫아도 보던 목록 자리에 남는다`, async ({ page }) => {
        await prepare(page, { viewport });
        await gotoSection(page, '#home');
        await page.evaluate(() => { window.location.hash = '#ships'; });
        const names = page.locator('#ships .ship-name-btn');
        await expect(names.nth(12)).toBeVisible({ timeout: 20000 });
        await page.waitForFunction(() => !document.querySelector('#ships [data-tool-loading]'));
        await page.evaluate(() => window.scrollTo({ top: 1400, behavior: 'instant' }));
        await expect.poll(() => scrollY(page)).toBeGreaterThan(900);
        const index = await names.evaluateAll((nodes) => nodes.findIndex((node) => { const box = node.getBoundingClientRect(); return box.top > 150 && box.top < window.innerHeight - 120; }));
        expect(index).toBeGreaterThanOrEqual(0);
        const before = await scrollY(page);
        await names.nth(index).click();
        await expect(page.locator('#global-modal.active .modal-card')).toBeVisible();
        await expect.poll(() => hash(page)).toContain('ship=');
        await page.goBack();
        await expect(page.locator('#global-modal.active')).toHaveCount(0);
        expect(await hash(page)).toBe('#ships');
        // 브라우저가 #ships 화면 맨 위로 올리려는 움직임이 끝날 만큼 기다린 뒤에도 그대로다.
        await page.waitForTimeout(700);
        expect(Math.abs(await scrollY(page) - before)).toBeLessThanOrEqual(2);
        // 2차: '앞으로'로 그 함선 창에 돌아와도 목록은 보던 자리 그대로다(맨 위로 올라가지 않는다).
        await page.goForward();
        await expect(page.locator('#global-modal.active .ship-reader-header')).toBeVisible();
        await expect.poll(() => hash(page)).toContain('ship=');
        await page.waitForTimeout(700);
        expect(Math.abs(await scrollY(page) - before)).toBeLessThanOrEqual(2);
        await page.goBack();
        await expect(page.locator('#global-modal.active')).toHaveCount(0);
        await page.waitForTimeout(700);
        expect(Math.abs(await scrollY(page) - before)).toBeLessThanOrEqual(2);
    });

    test(`J05 시세 목록 (${label}): "더 보기"로 펼친 줄과 보던 자리가 상품을 보고 돌아와도 그대로다`, async ({ page }) => {
        await prepare(page, { viewport, trade: true });
        await gotoSection(page, '#market');
        const rows = page.locator('#market-app [data-market-paged] tbody > tr');
        await expect(rows.first()).toBeVisible({ timeout: 20000 });
        const page1 = await rows.count();
        await page.locator('#market-app [data-act="more"]').click();
        await expect.poll(() => rows.count()).toBe(page1 * 2);
        expect(await hash(page)).toBe(`#market?n=${page1 * 2}`);
        const link = rows.nth(page1 * 2 - 2).locator('a').first();
        await link.scrollIntoViewIfNeeded();
        const before = await scrollY(page);
        expect(before).toBeGreaterThan(600);
        await link.click();
        await expect(page.locator('#market-app [data-market-commodity]')).toBeVisible();
        await page.goBack();
        await expect.poll(() => rows.count()).toBe(page1 * 2);
        await expect.poll(() => scrollY(page)).toBe(before);
        // 검색어를 넣으면 펼친 줄 수는 처음으로 돌아가고 주소에서도 빠진다.
        await page.locator('#market-app [data-input="q"]').fill('Testium 1');
        await expect.poll(() => hash(page)).not.toContain('n=');
    });
}

test('N18 휴대폰: 거래소 · 상품 한 곳 보기의 표는 처음 6줄만 그리고 "더 보기"로 늘린다 (PC 는 모두 보여 준다)', async ({ page }) => {
    await prepare(page, { viewport: PHONE, trade: true });
    await gotoSection(page, '#market?t=778&tab=stations');
    const buys = page.locator('#market-app [data-market-rows="buy"] tbody > tr');
    const sells = page.locator('#market-app [data-market-rows="sell"] tbody > tr');
    await expect(buys.first()).toBeVisible({ timeout: 20000 });
    await expect(buys).toHaveCount(6);
    await expect(sells).toHaveCount(6);
    // 팔 수 있는 상품 표가 화면 몇 장 안에 있다(예전에는 표 하나가 만 px 넘게 이어졌다).
    const sellTop = await page.locator('#market-app [data-market-rows="sell"]').evaluate((node) => Math.round(node.getBoundingClientRect().top + window.scrollY));
    expect(sellTop).toBeLessThan(4200);
    await page.locator('#market-app [data-act="more-rows"][data-v="buy"]').click();
    await expect(buys).toHaveCount(18);
    await expect(sells).toHaveCount(6);
    await expect(buys.nth(6).locator('a').first()).toBeFocused();
    // J11: UEX 세력 이름이 게임 자료의 관할 이름과 같으면 한국어 패치 표기로 적는다.
    await expect(page.locator('#market-app .market-traits')).toContainText('인민 연합');
    await expect(page.locator('#market-app .market-traits')).not.toContainText("People's Alliance");

    await page.setViewportSize(PC);
    await page.reload();
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    await expect(buys).toHaveCount(20);
    await expect(page.locator('#market-app [data-act="more-rows"]')).toHaveCount(0);
});

test('J12 무역 경로 상세: 시세 · 거래소 링크가 상세 머리 바로 아래에 있다', async ({ page }) => {
    await prepare(page, { viewport: PC, trade: true, state: { ...C2, ship: 'freelancer-max' } });
    await gotoSection(page, '#routes?d=1.12');
    const quick = page.locator('#routes-detail .routes-marketlinks');
    await expect(quick).toBeVisible({ timeout: 20000 });
    await expect(quick.locator('a[href="#market?t=1&tab=stations"]')).toHaveCount(1);
    await expect(quick.locator('a[href="#market?t=12&tab=stations"]')).toHaveCount(1);
    expect(await quick.locator('a[href^="#market?c="]').count()).toBeGreaterThan(0);
    const firstBlock = await topOf(page.locator('#routes-detail .routes-block').first());
    expect(await topOf(quick)).toBeLessThan(firstBlock);
    // 같은 링크를 맨 끝 묶음에 한 번 더 두지 않는다.
    await expect(page.locator('#routes-detail a[href*="#market?"]')).toHaveCount(await quick.locator('a').count());
});

test('J13 · N53 손님: AI 단추에 "멤버 전용" 표시가 있고, 넘어간 화면은 넘겨받은 광물과 로그인 단추를 먼저 보여 준다', async ({ page }) => {
    await prepare(page, { viewport: PHONE, state: C2, api: { loggedIn: false, community: true }, ai: true });
    await gotoSection(page, '#mining?m=Ore_Iron');
    await miningReady(page);
    const review = page.locator('#mining .journey-mining-next [data-journey-ai]');
    await expect(review).toContainText('멤버 전용');
    await expect(page.locator('#journey-mining [data-journey-ai]')).toContainText('멤버 전용');
    await review.click();
    await expect.poll(() => hash(page)).toBe('#ai');
    const context = page.locator('#volt-ai-context');
    await expect(context.locator('.volt-ai-context-heading strong')).toContainText('철');
    // "선택 해제"는 사이트 공통 단추 모양이다(#ai 에서는 받지 않는 로드아웃 전용 모양 이름을 쓰지 않는다).
    await expect(context.locator('.volt-ai-context-heading button')).toHaveClass(/btn-secondary/);
    const login = page.locator('.volt-ai-login-link');
    await expect(login).toHaveAttribute('href', '/auth/discord/login');
    await expect(login).toHaveClass(/btn-primary/);
    expect((await login.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // 휴대폰: 안쪽 머리(VOLT AI · 설명 · 배지)는 화면 제목과 겹치므로 손님 화면에는 없고, 로그인 안내가 입력 칸보다 위에 있다.
    await expect(page.locator('#ai .volt-ai-chat-header')).toBeHidden();
    // 두 위치는 같은 순간에 잰다(따로 재면 그 사이 화면이 움직여 값이 어긋날 수 있다).
    expect(await page.evaluate(() => document.querySelector('.volt-ai-login-link').getBoundingClientRect().top
        < document.querySelector('#volt-ai-form').getBoundingClientRect().top)).toBe(true);
});

test('J13 멤버: AI 단추에 "멤버 전용" 표시가 없다', async ({ page }) => {
    await prepare(page, { viewport: PC, state: C2 });
    await gotoSection(page, '#mining?m=Ore_Iron');
    await miningReady(page);
    const review = page.locator('#mining .journey-mining-next [data-journey-ai]');
    await expect(review).toBeVisible();
    await expect(review).not.toContainText('멤버 전용');
});

test('J20 채광: 주소의 광물 · 장소가 지금 자료에 없으면 한 줄로 알린다', async ({ page }) => {
    await prepare(page, { viewport: PC });
    await gotoSection(page, '#mining?m=NOPE');
    await miningReady(page);
    await expect(page.locator('#mining-app [data-mining-gone]')).toHaveText('주소에 있던 광물을 지금 자료에서 찾지 못했습니다.');
    await page.evaluate(() => { window.location.hash = '#mining?loc=NOPE'; });
    await expect(page.locator('#mining-app [data-mining-gone]')).toHaveText('주소에 있던 장소를 지금 자료에서 찾지 못했습니다.');
    // 다른 것을 누르면 사라진다.
    await page.locator('#mining-view-mineral').click();
    await expect(page.locator('#mining-app [data-mining-gone]')).toHaveCount(0);
});

test('N51 사이트 검색: 결과가 없으면 임무 찾기(검색어 포함) · 성계지도로 가는 길을 보여 준다', async ({ page }) => {
    await prepare(page, { viewport: PC });
    await gotoSection(page, '#home');
    await expect(page.locator('#search-title')).toHaveText('사이트 검색');
    await page.locator('#search-toggle, [data-search-open]').first().click();
    const input = page.locator('#global-search-input');
    await input.fill('zzqx레브스키');
    await expect(page.locator('#search-results .search-empty')).toHaveText('검색 결과가 없습니다.');
    const ways = page.locator('#search-results [data-search-go]');
    await expect(ways).toHaveCount(2);
    await expect(ways.first()).toContainText('zzqx레브스키');
    await input.press('Enter');
    await expect.poll(() => hash(page)).toContain('#missions?q=');
    await expect(page.locator('#search-overlay')).not.toHaveClass(/active/);
});

test('J18 · N55 · N54: 검색 칸 · 메뉴 단추 · 보기 줄에 이름이 있고, 지도의 접는 줄에 펼침 표시가 있다', async ({ page }) => {
    await prepare(page, { viewport: PHONE, state: C2 });
    await gotoSection(page, '#ships');
    await expect(page.locator('#ship-search')).toHaveAttribute('aria-label', '함선 검색');
    await expect(page.locator('#hamburger')).toHaveAttribute('aria-label', '메뉴');
    expect(await page.locator('nav.tool-view-links:not([aria-label])').count()).toBe(0);
    // 휴대폰의 "이어서 보기" 줄은 옆으로 넘치지 않고 두 줄로 접힌다.
    await page.evaluate(() => { window.location.hash = '#mining'; });
    const bar = page.locator('#journey-mining .journey-links');
    await expect(bar).toBeVisible({ timeout: 20000 });
    expect(await bar.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    const firstMineral = page.locator('.mining-list tbody tr').first();
    await expect(firstMineral.locator('[data-mining-mineral]')).toBeInViewport();
    await expect(firstMineral.locator('.mining-mobile-price').first()).toBeInViewport();
    await bar.scrollIntoViewIfNeeded();
    await expect(bar.locator('[data-journey-ai]')).toBeInViewport();
});

test('N55 성계지도: "종류로 거르기"에 펼침 표시(▸ / ▾)가 있다', async ({ page }) => {
    await prepare(page, { viewport: PC });
    await gotoSection(page, '#starmap');
    const summary = page.locator('.starmap-filters > summary');
    await expect(summary).toBeVisible({ timeout: 30000 });
    // 표시는 테두리로 그린 꺾쇠다: 닫히면 오른쪽(-45도), 열리면 아래(45도)를 가리킨다.
    const mark = () => summary.evaluate((node) => { const style = getComputedStyle(node, '::before'); return { width: style.width, turn: Math.round(Math.atan2(new DOMMatrix(style.transform).b, new DOMMatrix(style.transform).a) * 180 / Math.PI) }; });
    await expect.poll(mark).toEqual({ width: '8px', turn: -45 });
    await summary.click();
    await expect.poll(mark).toEqual({ width: '8px', turn: 45 });
});

test('J17 · N56 영어 함선 카드: 한글 이름 줄이 없고, 두 단추가 한 줄에 놓인다', async ({ browser }) => {
    const context = await newEnglishContext(browser, { viewport: PC });
    const page = await context.newPage();
    await mockApi(page, { fleet: true });
    await gotoSection(page, SHIPS_CARDS);
    const cards = page.locator('#ships .ship-card');
    await expect(cards.nth(3)).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#ships .ship-card .ship-name-en')).toHaveCount(0);
    const card = cards.filter({ has: page.locator('.ship-planner-toggle') }).first();
    const planner = await topOf(card.locator('.ship-planner-toggle'));
    const compare = await topOf(card.locator('.ship-compare-toggle'));
    expect(Math.abs(planner - compare)).toBeLessThanOrEqual(1);
    await context.close();
});

// ── 2차 ─────────────────────────────────────────────────────────────────────
test('2차 J08: 임무 화면으로 바로 들어오면 첫 화면 그림 · 공지 · 디스코드 인원 · 함선 자료를 받지 않고, 첫 화면에 가면 그때 받는다', async ({ page }) => {
    const requests = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await prepare(page, { viewport: PC });
    await gotoSection(page, '#missions');
    await expect(page.locator('#missions-app .missions-source')).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(800);
    const unwanted = /hercules-hero|^\/api\/(notices|discord-stats|ship-overrides|me\/)|^\/data\/canonical\//;
    expect(requests.filter((path) => unwanted.test(path))).toEqual([]);
    // 첫 화면은 숨겨져 있어 잠깐 비치지도 않는다.
    await expect(page.locator('#home')).toBeHidden();
    await page.locator('.nav-logo').click();
    await expect(page.locator('#home')).toBeVisible();
    await expect.poll(() => page.locator('.hero-cine-image').evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(page.locator('#landing-notices-list > *').first()).toBeVisible();
    await expect(page.locator('[data-landing-count="members"]')).toHaveText('1,230+');
    expect(requests.filter((path) => path === '/api/notices')).toHaveLength(1);
});

test('2차 J08: 첫 화면으로 들어오면 첫 화면 그림을 딱 한 번 받는다', async ({ page }) => {
    await prepare(page, { viewport: PC });
    await gotoSection(page, '');
    await expect.poll(() => page.locator('.hero-cine-image').evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    const hero = await page.evaluate(() => performance.getEntriesByType('resource').filter((entry) => /hercules-hero-\d+\.webp/.test(entry.name)).map((entry) => [entry.initiatorType, entry.name]));
    expect(hero.map((entry) => entry[0])).toEqual(['img']);
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-direct-entry'))).toBe(false);
});

test('2차 J10: 같은 것은 한 이름 — 행성계 · 예산 · 채광 · 메뉴 이름을 쓴다', async ({ page }) => {
    await prepare(page, { viewport: PC, state: C2, trade: true });
    await gotoSection(page, '#routes?setup=1');
    const routes = page.locator('#routes-app');
    await expect(routes.locator('label, .routes-field').filter({ hasText: '예산 (aUEC)' }).first()).toBeVisible({ timeout: 20000 });
    await expect(routes).not.toContainText('항성계');
    await expect(routes).not.toContainText('쓸 수 있는 돈');
    await page.evaluate(() => { window.location.hash = '#market'; });
    const market = page.locator('#market-app');
    await expect(market.getByText('예산 (aUEC)').first()).toBeVisible({ timeout: 20000 });
    await expect(market).not.toContainText('항성계');
    // 첫 화면 단추와 무역플래너 안쪽 제목도 메뉴 이름을 쓴다.
    await page.evaluate(() => { window.location.hash = '#trade-planner'; });
    await expect(page.locator('#trade-planner .trade-planner-header h3')).toHaveText('사용 순서');
    await expect(page.locator('label[for="journey-budget"], #journey-budget').first()).toBeAttached({ timeout: 20000 });
    await expect(page.locator('#trade-planner')).not.toContainText('사용할 자금');
    await expect(page.locator('#trade-planner .uex-system-filter .uex-loc-filter-label')).toHaveText('행성계');
    await page.locator('.nav-logo').click();
    await expect(page.locator('#home [data-i18n="audit.ledger"]')).toHaveText('무역플래너 열기');
});

for (const [label, viewport] of [['PC', PC], ['휴대폰', PHONE]]) {
    test(`2차 N54 (${label}): 함선을 고른 상태면 함선DB 에도 "이어서 보기" 띠가 있어 채광 · 무역플래너와 오갈 수 있다`, async ({ page }) => {
        await prepare(page, { viewport, state: C2 });
        await gotoSection(page, '#ships');
        const bar = page.locator('#journey-ship');
        await expect(bar).toBeVisible({ timeout: 20000 });
        await expect(bar.locator('button')).toHaveText(['함선DB', '함선 로드아웃', '무역플래너', '채광', '제작 계획', 'AI로 현재 계획 검토']);
        await expect(bar.getByRole('button', { name: '함선DB', exact: true })).toHaveAttribute('aria-current', 'page');
        expect(await bar.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        for (const button of await bar.locator('button').all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await bar.getByRole('button', { name: '채광', exact: true }).click();
        await miningReady(page);
        const back = page.locator('#journey-mining').getByRole('button', { name: '함선DB', exact: true });
        await expect(back).toBeVisible();
        await back.click();
        await expect.poll(() => hash(page)).toBe('#ships?ship=c2-hercules');
        await page.keyboard.press('Escape');
        await expect(bar).toBeVisible();
    });
}

test('2차 N54: 함선을 고르지 않았으면 함선DB 에 띠가 없고 띠의 화면 파일도 받지 않는다', async ({ page }) => {
    const requests = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await prepare(page, { viewport: PC });
    await gotoSection(page, '#ships');
    await expect(page.locator('#ships .ship-name-btn').first()).toBeVisible({ timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('#ships [data-tool-loading]'));
    await expect(page.locator('#journey-ship')).toHaveCount(0);
    expect(requests.some((path) => path.endsWith('/journey-ui.js'))).toBe(false);
});

test('2차 N52 휴대폰: 떠 있는 "검색·필터로" 단추는 오른쪽 "맨 위로" 단추 바로 위에 쌓인다', async ({ page }) => {
    await prepare(page, { viewport: PHONE });
    await gotoSection(page, '#mining');
    await miningReady(page);
    await page.evaluate(() => window.scrollTo({ top: 1600, behavior: 'instant' }));
    const filters = page.locator('#return-to-filters');
    await expect(filters).toBeVisible();
    await expect(page.locator('#scroll-to-top')).toHaveClass(/visible/);
    // '맨 위로' 단추가 올라오는 움직임(0.3초)이 끝난 뒤의 자리로 잰다: 두 단추 사이는 8px 이다.
    await expect.poll(async () => { const top = await page.locator('#scroll-to-top').boundingBox(); const box = await filters.boundingBox(); return Math.round(top.y - (box.y + box.height)); }).toBe(8);
    const box = await filters.boundingBox();
    const top = await page.locator('#scroll-to-top').boundingBox();
    expect(Math.round(box.x + box.width)).toBe(Math.round(top.x + top.width));
    // 왼쪽 정렬인 목록의 이름 · 단추 글을 덮지 않는다.
    expect(box.x).toBeGreaterThan(PHONE.width / 2);
});

test('2차 J21 채광: 쓰는 곳을 찾지 못한 내부 목록은 광물 상세 표 아래에 접혀 있고, 머리의 장소 수와 표의 줄 수가 같다', async ({ page }) => {
    await prepare(page, { viewport: PC });
    await gotoSection(page, '#mining?m=Ore_Iron');
    await miningReady(page);
    const rows = page.locator('#mining-where-table tbody tr');
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    await expect(page.locator('.mining-detail-head')).toContainText(`${count}곳`);
    await expect(page.locator('#mining-where-table')).not.toContainText('Lagrange G');
    const fold = page.locator('.mining-where-unplaced');
    await expect(fold).toHaveJSProperty('open', false);
    await expect(fold.locator('summary')).toHaveText(/쓰는 곳을 찾지 못한 목록 \(\d+\)/);
    await fold.locator('summary').click();
    await expect(fold.locator('tbody tr').first()).toContainText('Lagrange');
    await expect(fold).toContainText('갈 수 있는 장소가 아닐 수 있습니다');
});

test('2차 J13: "멤버 전용" 꼬리표는 단추 글과 붙여 읽히지 않는다', async ({ page }) => {
    await prepare(page, { viewport: PC, api: { loggedIn: false }, ai: true });
    await gotoSection(page, '#mining?m=Ore_Iron');
    await miningReady(page);
    await expect(page.locator('#journey-mining [data-journey-ai]')).toHaveAccessibleName('AI로 현재 계획 검토 멤버 전용');
});
