const { test, expect } = require('@playwright/test');
const { mockApi, mockMapTextures, gotoSection, newEnglishContext } = require('./helpers');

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

    // 내용이 짧은 화면의 맺음 띠(.section-end, css/styles.css): 잡아 둔 화면 높이의 맨 아래에 붙어 빈 검은 면 대신 첫 화면을 닫는다.
    // 띠가 생겨도 바닥글 자리와 밀림은 그대로여야 한다. 넓은 화면(1920×1080)은 빈 면이 가장 컸던 곳이다.
    const BAND_SECTIONS = ['gallery', 'schedule', 'leadership', 'partner-fleets', 'builds', 'ai', 'fleet-ships'];
    const BAND_CLS_LIMIT = 0.05;
    for (const viewport of [DESKTOP, { width: 1920, height: 1080 }, MOBILE]) {
        test(`짧은 화면의 맺음 띠(${viewport.width}×${viewport.height}): 첫 화면 맨 아래에 붙고, 내용과 겹치지 않고, 밀림이 ${BAND_CLS_LIMIT} 이하다`, async ({ browser }) => {
            test.setTimeout(90000);
            for (const id of BAND_SECTIONS) {
                const context = await browser.newContext({ viewport, ...(viewport === MOBILE ? { isMobile: true, hasTouch: true } : {}) });
                const page = await context.newPage();
                await mockGuestWithOpenTools(page);
                await watchLayoutShift(page);
                await openDirect(page, id);
                const shift = await readShift(page);
                expect(shift.value, `#${id} 밀린 요소: ${shift.sources.slice(0, 6).join(', ')}`).toBeLessThanOrEqual(BAND_CLS_LIMIT);
                expect(await footerTop(page), `#${id} 바닥글 자리`).toBeGreaterThanOrEqual(viewport.height);
                const band = page.locator(`#${id} .section-end`);
                await expect(band.locator('a[data-section]'), `#${id} 띠의 링크`).toHaveCount(3);
                const layout = await band.evaluate((node) => {
                    const row = node.querySelector('.section-end-row').getBoundingClientRect();
                    const before = node.previousElementSibling.getBoundingClientRect();
                    const section = node.closest('.section').getBoundingClientRect();
                    // 방문자가 보는 좌우 선은 제목 칸이다(빌드 모음 · 함대 보유 함선 · VOLT AI 는 가운데 좁은 칸).
                    const header = node.closest('.section').querySelector('.section-header').getBoundingClientRect();
                    return {
                        rowTop: row.top + window.scrollY, rowBottom: row.bottom + window.scrollY, contentBottom: before.bottom + window.scrollY,
                        sectionBottom: section.bottom + window.scrollY, pageWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
                        rowLeft: row.left, rowRight: row.right,
                        columnLeft: header.left, columnRight: header.right,
                    };
                });
                // 내용과 띠 사이에 숨 쉴 틈이 있고, 띠는 화면(섹션) 안에서 끝난다.
                expect(layout.rowTop - layout.contentBottom, `#${id} 내용과 띠 사이`).toBeGreaterThanOrEqual(24);
                expect(layout.rowBottom, `#${id} 띠 끝`).toBeLessThanOrEqual(layout.sectionBottom);
                // 띠는 제목 · 내용과 같은 좌우 선을 쓴다.
                expect(Math.abs(layout.rowLeft - layout.columnLeft), `#${id} 띠 왼쪽 선`).toBeLessThanOrEqual(1);
                expect(Math.abs(layout.rowRight - layout.columnRight), `#${id} 띠 오른쪽 선`).toBeLessThanOrEqual(1);
                expect(layout.scrollWidth, `#${id} 가로 넘침`).toBeLessThanOrEqual(layout.pageWidth);
                // 내용이 화면보다 짧으면 띠가 첫 화면 맨 아래에서 화면을 닫는다(그 아래는 바닥글).
                if (layout.contentBottom + 200 < viewport.height) {
                    expect(layout.rowBottom, `#${id} 띠가 첫 화면 안`).toBeLessThanOrEqual(viewport.height);
                    expect(viewport.height - layout.rowBottom, `#${id} 띠 아래 여백`).toBeLessThanOrEqual(48);
                }
                await context.close();
            }
        });
    }

    test('맺음 띠의 링크는 그 화면을 열고, 영어에서는 영어로 적힌다', async ({ browser }) => {
        const context = await newEnglishContext(browser, { viewport: DESKTOP });
        const page = await context.newPage();
        await mockGuestWithOpenTools(page);
        await openDirect(page, 'gallery');
        const band = page.locator('#gallery .section-end');
        await expect(band).toHaveAttribute('aria-label', 'Keep exploring');
        await expect(band.locator('.section-end-label')).toHaveText('Keep exploring');
        await expect(band.locator('a')).toHaveText(['Notices', 'Schedule', 'Join']);
        await band.locator('a[data-section="schedule"]').click();
        await expect(page.locator('#schedule')).toHaveClass(/\bactive\b/);
        await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#schedule');
        await expect(page.locator('#schedule .section-end')).toBeVisible();
        await expect(page.locator('#gallery .section-end')).toBeHidden();
        await context.close();
    });

    test('갤러리 제목은 다른 화면처럼 왼쪽에 있고, 사진은 제목과 같은 왼쪽 선에서 시작한다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
        const page = await context.newPage();
        await mockGuestWithOpenTools(page);
        await page.route('**/api/gallery', (route) => route.fulfill({ json: { items: [1, 2].map((index) => ({ id: `photo-${index}`, title: `VOLT 활동 사진 ${index}`, date: '2026-10-05', src: '/assets/images/landing/hero-01-m.webp' })) } }));
        await openDirect(page, 'gallery');
        const left = (selector) => page.locator(selector).first().evaluate((node) => Math.round(node.getBoundingClientRect().left));
        const align = (selector) => page.locator(selector).evaluate((node) => getComputedStyle(node).textAlign);
        expect(['left', 'start']).toContain(await align('#gallery .section-header'));
        expect(await align('#gallery .section-header')).toBe(await align('#schedule .section-header'));
        await expect(page.locator('#gallery .gallery-item')).toHaveCount(2);
        expect(await left('#gallery .gallery-item')).toBe(await left('#gallery .section-header h2'));
        await context.close();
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

// 위 검사는 응답이 곧바로 오는 빠른 기기 기준이라, 자료가 늦게 올 때만 생기는 밀림을 못 잡는다.
// (실제로 놓친 것: 휴대폰 첫 화면의 공지 줄 0.105, 휴대폰 #mining 의 화면 머리 0.20)
// 여기서는 느린 휴대폰을 흉내 낸다: 자료 · API 응답을 늦추고, 나중에 받는 스크립트 · 스타일도 늦추고, CPU 를 4배 느리게 한다.
const SLOW_DATA_MS = 600;
const SLOW_FILE_MS = 400;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 가짜 응답(mockApi)보다 나중에 걸어야 먼저 불린다. 기다린 뒤 원래 응답으로 넘긴다.
async function slowDown(page) {
    await page.route(/.*/, async (route) => {
        const type = route.request().resourceType();
        if (type === 'fetch' || type === 'xhr') await sleep(SLOW_DATA_MS);
        else if (type === 'script' || type === 'stylesheet') await sleep(SLOW_FILE_MS);
        await route.fallback();
    });
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

async function newPhonePage(browser, mock = mockGuestWithOpenTools) {
    const context = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await mock(page);
    await mockMapTextures(page);
    return { context, page };
}

// 응답 하나를 붙잡아 두었다가 release() 를 부르면 보낸다. '오기 전'과 '온 뒤'의 자리를 따로 잴 때 쓴다.
async function holdResponse(page, pattern) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await page.route(pattern, async (route) => {
        await gate;
        await route.fallback().catch(() => {});
    });
    return release;
}

const pageTops = (page, selectors) => page.evaluate((list) => Object.fromEntries(list.map((selector) => {
    const node = document.querySelector(selector);
    if (!node) return [selector, null];
    const rect = node.getBoundingClientRect();
    return [selector, [Math.round(rect.top + window.scrollY), Math.round(rect.height)]];
})), selectors);
const onlyTops = (parts) => Object.fromEntries(Object.entries(parts).map(([selector, box]) => [selector, box?.[0]]));

test.describe('느린 휴대폰에서 바로 열 때 화면 밀림(CLS)', () => {
    // 첫 화면 · 채광 · 도구 화면 여덟 곳 · 글 화면 두 곳.
    const SLOW_SECTIONS = ['', 'mining', 'ships', 'loadout', 'trade-planner', 'gear', 'missions', 'starmap', 'routes', 'market', 'notices', 'patch'];
    for (const id of SLOW_SECTIONS) {
        test(`느린 응답 + 느린 CPU: ${id ? `#${id}` : '첫 화면'} 을 390×844 에서 열어도 밀림이 ${CLS_LIMIT} 이하다`, async ({ browser }) => {
            test.setTimeout(90000);
            const { context, page } = await newPhonePage(browser);
            await slowDown(page);
            await watchLayoutShift(page);
            await page.goto(`/${id ? `#${id}` : ''}`);
            await page.waitForFunction(() => Boolean(window.VOLT_APP), null, { timeout: 60000 });
            if (id) await expect(page.locator(`#${id}`)).toHaveClass(/\bactive\b/);
            else await expect(page.locator('#home')).toBeVisible();
            await page.waitForLoadState('networkidle').catch(() => {});
            // 늦춘 응답이 화면에 그려질 때까지 넉넉히 기다린다(CPU 가 4배 느리다).
            await page.waitForTimeout(2500);
            if (id === 'mining') await expect(page.locator('#mining-filter-toggle')).toBeVisible();
            if (!id) await expect(page.locator('.hero-notice-link')).toBeVisible();
            const shift = await readShift(page);
            expect(shift.value, `밀린 요소: ${shift.sources.slice(0, 6).join(', ')}`).toBeLessThanOrEqual(CLS_LIMIT);
            await context.close();
        });
    }

    // 첫 화면의 '최신 공지' 줄은 /api/notices 가 온 뒤에 채워진다. 자리는 처음부터 잡혀 있어야 한다(css/styles.css .hero-news[hidden]).
    const HERO_PARTS = ['#home h1', '#home .hero-buttons', '#hero-news', '#hero-cine', '#home-highlights'];
    for (const viewport of [MOBILE, DESKTOP, { width: 1920, height: 1080 }]) {
        test(`첫 화면(${viewport.width}×${viewport.height}): 공지가 늦게 와도 제목 · 단추 · 사진 · 아래 내용이 제자리다`, async ({ browser }) => {
            const context = await browser.newContext({ viewport, reducedMotion: 'reduce', ...(viewport === MOBILE ? { isMobile: true, hasTouch: true } : {}) });
            const page = await context.newPage();
            await mockGuestWithOpenTools(page);
            const release = await holdResponse(page, /\/api\/notices\?fields=summary$/);
            await gotoSection(page, '');
            await page.evaluate(() => document.fonts.ready);
            const slot = page.locator('#hero-news');
            // 오기 전: 보이지 않고(눌리지도 읽히지도 않고) 자리만 차지한다.
            await expect(slot).toBeHidden();
            expect(await slot.evaluate((node) => node.hidden)).toBe(true);
            expect(await slot.evaluate((node) => getComputedStyle(node).visibility)).toBe('hidden');
            const before = await pageTops(page, HERO_PARTS);
            expect(before['#hero-news'][1], '잡아 둔 공지 줄 높이').toBeGreaterThan(80);
            release();
            await expect(page.locator('.hero-notice-link')).toBeVisible();
            await expect(slot).toBeVisible();
            // 아래 내용(#home-highlights)은 공지 목록이 채워지며 길어지므로 시작 자리만 본다.
            expect(onlyTops(await pageTops(page, HERO_PARTS))).toEqual(onlyTops(before));
            expect((await pageTops(page, ['#hero-news']))['#hero-news'][1], '공지 줄 높이').toBe(before['#hero-news'][1]);
            await context.close();
        });
    }

    test('첫 화면: 공지가 하나도 없으면 공지 줄은 숨긴 채 자리만 두고, 화면은 밀리지 않는다', async ({ browser }) => {
        const { context, page } = await newPhonePage(browser);
        // 공지 응답을 붙잡아 두었다가 빈 목록으로 보낸다.
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        await page.route(/\/api\/notices(?:\?.*)?$/, async (route) => {
            await gate;
            await route.fulfill({ json: { items: [] } }).catch(() => {});
        });
        await watchLayoutShift(page);
        await gotoSection(page, '');
        await page.evaluate(() => document.fonts.ready);
        const parts = ['#home .hero-buttons', '#hero-cine', '#home-highlights'];
        const before = await pageTops(page, parts);
        const answered = page.waitForResponse(/\/api\/notices(?:\?.*)?$/);
        release();
        await answered;
        await page.waitForTimeout(500);
        await expect(page.locator('#hero-news')).toBeHidden();
        await expect(page.locator('.hero-notice-link')).toHaveCount(0);
        // 숨긴 공지 줄의 링크는 초점을 받지 않는다.
        expect(await page.locator('#hero-news a').first().evaluate((node) => { node.focus(); return document.activeElement === node; })).toBe(false);
        expect(onlyTops(await pageTops(page, parts))).toEqual(onlyTops(before));
        expect((await readShift(page)).value).toBeLessThanOrEqual(0.01);
        await context.close();
    });

    test('스크립트가 꺼져 있으면 채워지지 않을 공지 줄은 자리도 차지하지 않는다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: MOBILE, javaScriptEnabled: false });
        const page = await context.newPage();
        await page.goto('/');
        await expect(page.locator('#home .hero-copy .hero-buttons')).toBeVisible();
        expect(await page.locator('#hero-news').evaluate((node) => node.getBoundingClientRect().height)).toBe(0);
        await context.close();
    });

    // 채광 화면 머리(제목 + '내 함선 · 예산' 단추 한 줄)는 목록이 그려지기 전과 뒤가 같은 높이여야 한다.
    // 예전에는 목록이 그려진 뒤에만 생기는 단추(#mining-filter-toggle)에 규칙이 걸려 있어, 목록이 뜰 때 94px 당겨졌다.
    for (const [name, hash, ready] of [['광물별', '#mining', '#mining-filter-toggle'], ['장소별', '#mining?tab=location', '#mining-view-location[aria-selected="true"]'], ['정제소 찾기', '#mining?tab=ref', '#mining-view-ref[aria-selected="true"]']]) {
        test(`채광 ${name}(390×844): 목록이 늦게 떠도 화면 머리와 목록 자리가 그대로다`, async ({ browser }) => {
            const { context, page } = await newPhonePage(browser);
            const release = await holdResponse(page, /\/data\/mining\/helper\.json/);
            await watchLayoutShift(page);
            await gotoSection(page, hash);
            await expect(page.locator('#mining')).toHaveClass(/\bactive\b/);
            await expect(page.locator('#mining .v-context')).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            await expect(page.locator('#mining .mining-toolbar')).toHaveCount(0);
            const parts = ['#mining .section-header', '#mining .section-header h2', '#mining .v-context'];
            const before = await pageTops(page, parts);
            const appBefore = (await pageTops(page, ['#mining-app']))['#mining-app'];
            // 목록이 뜨기 전에도 목록 칸이 첫 화면을 채워, 그 아래 띠(#journey-mining)가 보였다가 밀려 나가지 않는다.
            expect(appBefore[0] + appBefore[1] + 16, '목록 칸 아래 끝').toBeGreaterThanOrEqual(MOBILE.height);
            release();
            await expect(page.locator(ready)).toBeVisible();
            await page.waitForTimeout(300);
            expect(await pageTops(page, parts)).toEqual(before);
            expect((await pageTops(page, ['#mining-app']))['#mining-app'][0]).toBe(appBefore[0]);
            const shift = await readShift(page);
            expect(shift.value, `밀린 요소: ${shift.sources.slice(0, 6).join(', ')}`).toBeLessThanOrEqual(0.02);
            await context.close();
        });
    }
});
