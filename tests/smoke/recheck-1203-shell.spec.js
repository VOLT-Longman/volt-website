const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 2026-12-03 재점검(공통 틀: 머리줄 · 메뉴 · 검색 · 바닥글)에서 고친 것을 고정한다.
const PC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const top = (page, selector) => page.locator(selector).evaluate((node) => Math.round(node.getBoundingClientRect().top));

async function openSearch(page, phone) {
    await page.locator(phone ? '#header-search-toggle' : '#search-toggle').click();
    await expect(page.locator('#global-search-input')).toBeFocused();
}

test('재점검 A03: 검색은 제목이 맞는 것을 본문만 맞는 것보다 위에 놓고, 빈 검색칸에는 화면 바로가기만 보인다', async ({ page }) => {
    await page.setViewportSize(PC);
    await mockApi(page);
    await page.route('**/api/notices', (route) => route.fulfill({ json: { items: [
        { id: 'body-only', title: '정기 운송 작전 안내', content: '이번 작전은 C2 편대가 금 화물을 나릅니다.', date: '2026-12-01', published: true },
    ] } }));
    await gotoSection(page, '#about');
    await openSearch(page, false);
    const results = page.locator('#search-results .search-result');
    // 빈 검색칸: 자주 쓰는 화면 6개만. 최신 공지를 추천처럼 늘어놓지 않는다.
    await expect(results).toHaveCount(6);
    await expect(page.locator('#search-results .search-result[data-search-section="notices"]')).toHaveCount(0);

    const input = page.locator('#global-search-input');
    await input.fill('C2');
    const notice = page.locator('#search-results .search-result[data-search-item-id="body-only"]');
    await expect(notice).toBeVisible();
    await expect(results.first()).toHaveAttribute('data-search-section', 'ships');
    await expect(results.first().locator('.search-result-title')).toContainText('C2');
    const order = await results.evaluateAll((nodes) => nodes.map((node) => node.dataset.searchItemId));
    const lastTitleMatch = await results.evaluateAll((nodes) => nodes.map((node) => /c2/i.test(node.querySelector('.search-result-title').textContent)).lastIndexOf(true));
    expect(order.indexOf('body-only')).toBeGreaterThan(lastTitleMatch);

    // '금': 이름이 '금'인 무역품이 먼저, 본문에만 금이 있는 공지는 그 뒤.
    await input.fill('금');
    await expect(results.first().locator('.search-result-title')).toHaveText('금');
    await expect(page.locator('#search-count')).toContainText('12');
});

for (const [name, viewport] of [['PC', PC], ['휴대폰', PHONE]]) {
    test(`재점검 N03 · A12: 같은 화면 안 위치 링크가 그 자리로 내려간다 (${name})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await mockApi(page);
        await gotoSection(page, '#policy');
        await expect(page.locator('#policy-section-4')).toBeAttached();
        await page.evaluate(() => { window.location.hash = '#policy-section-4'; });
        // 고정 메뉴 바로 아래(scroll-margin 76px)에 온다. 등장 효과로 밀려 메뉴 밑에 가리지 않는다.
        await expect.poll(() => top(page, '#policy-section-4')).toBeGreaterThanOrEqual(70);
        await expect.poll(() => top(page, '#policy-section-4')).toBeLessThanOrEqual(82);

        await gotoSection(page, '#comms');
        await page.locator('#comms a[href="#comms-usage"]').first().click();
        await expect.poll(() => top(page, '#comms-usage')).toBeLessThanOrEqual(104);
        await expect.poll(() => top(page, '#comms-usage')).toBeGreaterThanOrEqual(96);
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

        // 다른 화면에서 정책 조항으로, 그리고 첫 화면의 '제공하는 것' 자리로.
        await gotoSection(page, '#timeline');
        await page.evaluate(() => { window.location.hash = '#policy-section-3'; });
        await expect(page.locator('#policy')).toHaveClass(/active/);
        await expect.poll(() => top(page, '#policy-section-3')).toBeLessThanOrEqual(82);
        await expect.poll(() => top(page, '#policy-section-3')).toBeGreaterThanOrEqual(70);
        await page.evaluate(() => { window.location.hash = '#home-highlights'; });
        await expect(page.locator('#home')).toBeVisible();
        await expect.poll(() => top(page, '#home-highlights')).toBeLessThanOrEqual(82);
        await expect.poll(() => top(page, '#home-highlights')).toBeGreaterThanOrEqual(70);

        // 주소로 바로 열어도 같은 자리: 브라우저가 로딩 끝에 한 번 더 옮겨 제목이 메뉴 밑에 가리지 않는다.
        await page.goto('about:blank');
        await gotoSection(page, '#policy-section-3');
        await page.waitForLoadState('load');
        await expect.poll(() => top(page, '#policy-section-3')).toBeLessThanOrEqual(82);
        await expect.poll(() => top(page, '#policy-section-3')).toBeGreaterThanOrEqual(70);
        await page.waitForTimeout(600);
        expect(await top(page, '#policy-section-3')).toBeGreaterThanOrEqual(70);
    });
}

test('재점검 A06 · N20 · A14: 바닥글은 위 메뉴와 같은 묶음이고 휴대폰에서 두 화면을 넘지 않는다', async ({ page }) => {
    await page.setViewportSize(PC);
    await mockApi(page);
    await gotoSection(page, '#faq');
    const footer = page.locator('footer.footer');
    await expect(page.locator('main footer')).toHaveCount(0);
    await expect(footer.locator('.footer-section h2')).toHaveText(['함대', '함대 더 알아보기', '함선', '무역', '활동', '지도 · AI', '커뮤니티', '스트리머 채널']);
    // 위 메뉴가 가는 화면은 바닥글에도 한 번씩 있다.
    const menu = await page.locator('.nav-panel a[href^="#"], .nav-link[href^="#"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')));
    const links = await footer.locator('.footer-section a[href^="#"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')));
    for (const href of menu) expect(links.filter((link) => link === href), href).toHaveLength(1);

    await page.setViewportSize(PHONE);
    expect(await footer.evaluate((node) => node.offsetHeight)).toBeLessThan(1300);
    const credit = footer.locator('.footer-image-credit a').first();
    expect(await credit.evaluate((node) => node.getBoundingClientRect().height + 2 * Number.parseFloat(getComputedStyle(node).paddingBlockStart))).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

    // 영어 화면: 묶음 제목과 언어 단추 묶음 이름까지 영어.
    await page.setViewportSize(PC);
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(footer.locator('.footer-section h2')).toHaveText(['Fleet', 'More about the fleet', 'Ships', 'Trade', 'Activities', 'Map · AI', 'Community', 'Streamer channels']);
    await expect(page.locator('.nav-lang .lang-switch')).toHaveAttribute('aria-label', 'Language');
});

test('재점검 A18: 화면이 바뀌면 초점이 새 화면 제목으로 가고, 주소로 바로 열면 Tab 이 맨 위에서 시작한다', async ({ page }) => {
    await page.setViewportSize(PC);
    await mockApi(page);
    await gotoSection(page, '#about');
    await page.waitForLoadState('load');
    await expect.poll(async () => {
        await page.keyboard.press('Tab');
        return page.evaluate(() => document.activeElement.className);
    }).toBe('skip-nav');

    await page.locator('#nav-fleet-toggle').focus();
    await page.keyboard.press('Enter');
    await page.locator('#nav-fleet-menu a[href="#timeline"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#timeline .section-header h2')).toBeFocused();
    // 주소(#화면)로 옮겨도 초점이 문서로 떨어지지 않는다.
    await page.evaluate(() => { window.location.hash = '#faq'; });
    await expect(page.locator('#faq .section-header h2')).toBeFocused();
    await expect(page.locator('h1:visible, h1.sr-only:not([hidden])')).toHaveCount(1);

    // 첫 화면의 h1 은 히어로 제목 하나.
    await page.locator('.nav-logo').click();
    await expect(page.locator('#home h1')).toBeFocused();
    await expect(page.locator('#site-title')).toBeHidden();
    expect(await page.locator('h1').evaluateAll((nodes) => nodes.filter((node) => !node.hidden && !node.closest('noscript')).length)).toBe(1);
});

test('재점검 N21 · A04: 휴대폰 검색 창은 화면 높이를 다 쓰고, 메뉴 맨 위에서 언어와 로그인을 고른다', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await mockApi(page, { loggedIn: false });
    await gotoSection(page, '#faq');
    await openSearch(page, true);
    await page.locator('#global-search-input').fill('무역');
    await expect(page.locator('#search-more')).toBeVisible();
    // 여는 움직임이 끝나면 창 아래 끝이 화면 아래 끝이다.
    await expect.poll(() => page.locator('.search-panel').evaluate((node) => Math.round(node.getBoundingClientRect().bottom))).toBe(PHONE.height);
    const box = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
        const scroll = document.querySelector('.search-scroll');
        return {
            listBottom: Math.round(rect('#search-results').bottom),
            moreTop: Math.round(rect('#search-more').top),
            moreInside: scroll.contains(document.getElementById('search-more')),
            sideways: scroll.scrollWidth - scroll.clientWidth,
            font: getComputedStyle(document.querySelector('.search-result')).fontFamily,
            body: getComputedStyle(document.body).fontFamily,
        };
    });
    expect(box.moreInside).toBe(true);
    expect(box.moreTop).toBeGreaterThanOrEqual(box.listBottom);
    expect(box.sideways).toBeLessThanOrEqual(1);
    expect(box.font).toBe(box.body);
    await page.keyboard.press('Escape');

    await page.locator('#hamburger').click();
    const menu = page.locator('#mobileMenu');
    await expect(menu).toHaveClass(/active/);
    await expect(page.locator('#mobileMenuClose')).toBeFocused();
    const lang = await menu.locator('.lang-switch-mobile').boundingBox();
    const login = await menu.locator('#volt-auth-mobile .volt-auth-login').boundingBox();
    expect(lang.y + lang.height).toBeLessThan(70);
    expect(login.y).toBeLessThan(220);
    expect(login.height).toBeGreaterThanOrEqual(44);
    await menu.locator('.lang-switch-mobile [data-set-lang="en"]').click();
    await expect(menu.locator('.mobile-menu-header strong')).toHaveText('VOLT Menu');
});
