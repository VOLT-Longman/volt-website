// 2026-12-11 점검 보완 — 첫 화면과 메뉴.
// 공지 가벼운 목록(?fields=summary) · 첫 화면 최신 공지 규칙 · VOLT AI 메뉴 배지 · 스크롤 없이도 보이는 본문 · 그림 크기.
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, seedLanguage, noticeSummary } = require('./helpers');

const NOTICES = [
    { id: 'fleet-new', title: '함대 정기 작전 안내', titleEn: 'Fleet operation briefing', tag: '작전', tagEn: 'Operation', date: '2026-11-20', published: true,
        content: '■ 내용\n\n토요일 밤 정기 작전을 진행합니다.', contentEn: '■ Overview\n\nThe regular operation runs on Saturday night.' },
    { id: 'fleet-old', title: '지난 함대 공지', tag: '공지', date: '2026-10-01', published: true, content: '지난 공지 본문입니다.' },
    { id: 'site-new', title: '사이트 화면 개선', titleEn: 'Site screen update', tag: '시스템', tagEn: 'System', date: '2026-12-05', published: true, content: '화면을 고쳤습니다.' },
];
const summaryOf = noticeSummary;

// 서버(functions/api/notices.js)와 같은 모양으로 답한다: ?fields=summary 는 본문을 빼고 목록 카드용 미리보기를 넣는다.
// fullGate: 전체 목록 응답을 이 약속이 풀릴 때까지 붙잡아 둔다(느린 연결).
async function mockNotices(page, items, { fullStatus = () => 200, fullGate = null } = {}) {
    const requests = [];
    await page.route('**/api/notices*', async (route) => {
        const url = new URL(route.request().url());
        requests.push(url.pathname + url.search);
        if (url.searchParams.get('fields') === 'summary') return route.fulfill({ json: { items: items.map(summaryOf) } });
        if (fullGate) await fullGate;
        const status = fullStatus();
        return status === 200 ? route.fulfill({ json: { items } }) : route.fulfill({ status, json: { items: [], warning: 'notices unavailable' } });
    });
    return requests;
}

test.describe('공지: 홈은 가벼운 목록만 받는다', () => {
    test('홈은 ?fields=summary 만 받고, 공지를 열 때 본문을 받아 채운다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        const requests = await mockNotices(page, NOTICES);
        await gotoSection(page, '');
        const hero = page.locator('.hero-notice-link');
        await expect(hero).toContainText('함대 정기 작전 안내');
        await expect(page.locator('.landing-notice-row')).toHaveCount(2);
        await page.waitForTimeout(500);
        expect(requests).toEqual(['/api/notices?fields=summary']);

        await hero.click();
        await expect(page.locator('#global-modal-title')).toHaveText('함대 정기 작전 안내');
        await expect(page.locator('.notice-reader-article')).toContainText('토요일 밤 정기 작전을 진행합니다.');
        await expect(page.locator('.notice-reader-article .notice-body-status')).toHaveCount(0);
        expect(requests).toEqual(['/api/notices?fields=summary', '/api/notices']);
        await page.keyboard.press('Escape');
        await expect(hero).toBeFocused();

        // 한 번 받은 본문은 다시 받지 않는다.
        await page.locator('.landing-notice-row').nth(1).click();
        await expect(page.locator('.notice-reader-article')).toContainText('지난 공지 본문입니다.');
        expect(requests).toHaveLength(2);
    });

    test('본문을 받지 못하면 그렇게 알리고, 다시 열면 한 번 더 받는다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        let status = 503;
        const requests = await mockNotices(page, NOTICES, { fullStatus: () => status });
        await gotoSection(page, '');
        const hero = page.locator('.hero-notice-link');
        await hero.click();
        await expect(page.locator('#global-modal-title')).toHaveText('함대 정기 작전 안내');
        await expect(page.locator('.notice-reader-article .notice-body-status')).toHaveText('본문을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.');
        // 첫 화면의 공지 목록은 그대로 남는다(가벼운 목록은 받았다).
        await page.keyboard.press('Escape');
        await expect(hero).toContainText('함대 정기 작전 안내');
        status = 200;
        await hero.click();
        await expect(page.locator('.notice-reader-article')).toContainText('토요일 밤 정기 작전을 진행합니다.');
        expect(requests.filter((path) => path === '/api/notices')).toHaveLength(2);
    });

    test('홈에서 공지 화면으로 가면 본문이 든 목록을 받아 미리보기와 본문 검색이 된다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        const requests = await mockNotices(page, NOTICES);
        await gotoSection(page, '');
        await expect(page.locator('.hero-notice-link')).toBeVisible();
        await page.evaluate(() => { window.location.hash = '#notices'; });
        await expect(page.locator('#notices-list .notice-card').first().locator('.notice-excerpt')).toHaveText('토요일 밤 정기 작전을 진행합니다.');
        await page.locator('#notice-search').fill('지난 공지 본문');
        await expect(page.locator('#notices-list .notice-card')).toHaveCount(1);
        expect(requests).toEqual(['/api/notices?fields=summary', '/api/notices']);
    });

    // 홈에서 받은 가벼운 목록으로 공지 화면을 먼저 그린 뒤 본문이 든 목록이 늦게 와도 카드가 커지거나 밀리지 않는다.
    const LONG = [
        { id: 'long-1', title: '긴 공지 하나', titleEn: 'First long notice', tag: '공지', tagEn: 'Notice', date: '2026-11-20', published: true, pinned: true,
            content: `■ 내용\n⸻\n${'정기 작전 안내 문장을 길게 이어서 씁니다. '.repeat(30)}`, contentEn: `■ Overview\n\n${'A long English sentence about the regular operation. '.repeat(20)}` },
        { id: 'long-2', title: '한 줄 공지', tag: '공지', date: '2026-11-18', published: true, content: '짧은 한 줄입니다.' },
        { id: 'long-3', title: '두 줄쯤 되는 공지', tag: '작전', date: '2026-11-15', published: true, content: `# 소제목\n${'두 줄쯤 되는 문장을 적당히 이어서 씁니다. '.repeat(6)}` },
        { id: 'long-4', title: '소제목만 있는 공지', tag: '공지', date: '2026-11-10', published: true, content: '■ 내용\n⸻' },
    ];
    const cardBoxes = (page) => page.locator('#notices-list .notice-card').evaluateAll((cards) => cards.map((card) => {
        // 배치 값(offsetTop · offsetHeight)으로 잰다: 등장 효과의 transform 은 자리를 밀지 않는다.
        return { id: card.dataset.noticeId, top: card.offsetTop, height: card.offsetHeight, excerpt: card.querySelector('.notice-excerpt').textContent };
    }));
    for (const [name, viewport, lang] of [['PC', { width: 1366, height: 768 }, 'ko'], ['휴대폰', { width: 390, height: 844 }, 'ko'], ['PC 영어', { width: 1366, height: 768 }, 'en']]) {
        test(`홈 → 공지 화면: 본문이 늦게 와도 카드 글과 높이가 그대로다 (${name})`, async ({ browser }) => {
            const context = await browser.newContext({ viewport, locale: lang === 'en' ? 'en-US' : 'ko-KR' });
            if (lang === 'en') await seedLanguage(context, 'en');
            const page = await context.newPage();
            await mockApi(page, { loggedIn: false });
            let release;
            const fullGate = new Promise((resolve) => { release = resolve; });
            const requests = await mockNotices(page, LONG, { fullGate });
            await gotoSection(page, '');
            await expect(page.locator('.hero-notice-link')).toBeVisible();
            await page.evaluate(() => { window.location.hash = '#notices'; });
            await expect(page.locator('#notices-list .notice-card')).toHaveCount(4);
            await expect.poll(() => requests).toEqual(['/api/notices?fields=summary', '/api/notices']);
            await page.waitForTimeout(700); // 등장 효과가 끝난 뒤에 잰다
            const before = await cardBoxes(page);
            expect(before[0].excerpt.length).toBeGreaterThan(100);
            expect(before[0].excerpt.endsWith('…')).toBe(true);
            expect(before[0].excerpt).toContain(lang === 'en' ? 'A long English sentence' : '정기 작전 안내 문장');
            expect(before[1].excerpt).toBe('짧은 한 줄입니다.');
            expect(before[3].excerpt).toBe('');
            const arrived = page.waitForResponse((response) => response.url().endsWith('/api/notices'));
            release();
            await arrived;
            await page.waitForTimeout(700);
            expect(await cardBoxes(page)).toEqual(before);
            // 본문이 정말 도착했다: 본문에만 있는 낱말로 찾아진다(가벼운 목록에는 본문이 없다).
            await page.locator('#notice-search').fill('소제목');
            await expect(page.locator('#notices-list .notice-card')).toHaveCount(2);
            await context.close();
        });
    }

    test('홈 → 공지 화면: 본문이 든 목록을 받지 못해도 카드 미리보기는 남는다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await mockNotices(page, LONG, { fullStatus: () => 503 });
        await gotoSection(page, '');
        await expect(page.locator('.hero-notice-link')).toBeVisible();
        await page.evaluate(() => { window.location.hash = '#notices'; });
        await expect(page.locator('#notices-list .notice-card')).toHaveCount(4);
        await page.waitForTimeout(500);
        await expect(page.locator('#notices-list .notice-card').nth(1).locator('.notice-excerpt')).toHaveText('짧은 한 줄입니다.');
    });

    test('공지 화면으로 바로 들어오면 전체 목록만 받는다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        const requests = await mockNotices(page, NOTICES);
        await gotoSection(page, '#notices');
        await expect(page.locator('#notices-list .notice-card').first().locator('.notice-excerpt')).toHaveText('토요일 밤 정기 작전을 진행합니다.');
        expect(requests).toEqual(['/api/notices']);
    });
});

test.describe('첫 화면 최신 공지: 오래된 함대 공지 대신 새 사이트 업데이트', () => {
    const stale = [
        { id: 'fleet-june', title: '6월 함대 공지', tag: '공지', date: '2026-06-17', published: true, content: '본문' },
        { id: 'site-dec', title: '12월 사이트 개선', titleEn: 'December site update', tag: '시스템', tagEn: 'System', date: '2026-12-05', published: true, content: '본문' },
    ];
    test('함대 공지가 45일 넘게 뒤처지면 사이트 업데이트를 종류와 함께 보여 준다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await mockNotices(page, stale);
        await gotoSection(page, '');
        const hero = page.locator('.hero-notice-link');
        await expect(hero).toContainText('12월 사이트 개선');
        await expect(hero.locator('.hero-notice-kind')).toBeVisible();
        await expect(hero.locator('.hero-notice-kind')).toHaveText('사이트 업데이트');
        await expect(hero).toContainText('2026.12.05');
        // 아래 '최신 소식' 목록은 그대로 함대 공지만 보여 준다.
        await expect(page.locator('#landing-notices-list')).toContainText('6월 함대 공지');
        await expect(page.locator('#landing-notices-list')).not.toContainText('12월 사이트 개선');
        // 누르면 그 글이 열린다.
        await hero.click();
        await expect(page.locator('#global-modal-title')).toHaveText('12월 사이트 개선');
    });

    test('함대 공지가 45일 안쪽이면 함대 공지가 먼저다 (종류 표시는 없다)', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await mockNotices(page, NOTICES); // 함대 11.20 · 사이트 12.05 → 15일 차이
        await gotoSection(page, '');
        const hero = page.locator('.hero-notice-link');
        await expect(hero).toContainText('함대 정기 작전 안내');
        await expect(hero.locator('.hero-notice-kind')).toHaveCount(0);
    });

    test('영어 화면: 종류와 제목이 영어로 나오고, 영어 제목이 없는 글은 한국어라고 표시한다', async ({ browser }) => {
        const context = await browser.newContext({ locale: 'en-US' });
        await seedLanguage(context, 'en');
        const page = await context.newPage();
        await mockApi(page, { loggedIn: false });
        await mockNotices(page, stale);
        await gotoSection(page, '');
        const hero = page.locator('.hero-notice-link');
        await expect(hero.locator('.hero-notice-kind')).toHaveText('Site updates');
        await expect(hero.locator('.hero-notice-title')).toHaveText('December site update');
        await expect(hero.locator('.hero-notice-title')).not.toHaveAttribute('lang', 'ko');
        await expect(page.locator('#landing-notices-list .landing-notice-title').first()).toHaveAttribute('lang', 'ko');
        // 영어 부제는 한글용 좁은 자간을 쓰지 않는다.
        const spacing = await page.locator('#home .subtitle').evaluate((node) => parseFloat(getComputedStyle(node).letterSpacing) / parseFloat(getComputedStyle(node).fontSize));
        expect(spacing).toBeGreaterThan(-0.02);
        await context.close();
    });
});

test.describe('VOLT AI 메뉴 배지', () => {
    for (const [lang, label] of [['ko', '함대원 전용'], ['en', 'Members only']]) {
        test(`손님 첫 화면: '준비 중'이 아니라 '${label}' (${lang})`, async ({ browser }) => {
            const context = await browser.newContext({ locale: lang === 'en' ? 'en-US' : 'ko-KR' });
            if (lang === 'en') await seedLanguage(context, 'en');
            const page = await context.newPage();
            await mockApi(page, { loggedIn: false });
            await gotoSection(page, '');
            const badges = page.locator('a[href="#ai"] .nav-soon-tag');
            await expect(badges.first()).toHaveText(label);
            for (const text of await badges.allTextContents()) expect(text).toBe(label);
            await expect(page.locator('#nav')).not.toContainText(/준비 중|coming soon/i);
            await context.close();
        });
    }
});

test.describe('스크롤하지 않아도 첫 화면 본문이 보인다', () => {
    const hiddenCount = (page) => page.evaluate(() => [...document.querySelectorAll('#home .reveal')]
        .filter((node) => node.getClientRects().length && getComputedStyle(node).opacity === '0').length);

    for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
        test(`기다리면 모두 보이고, 스크롤하면 아래쪽은 등장 모션으로 들어온다 (${viewport.width}px)`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await mockApi(page, { loggedIn: false });
            await gotoSection(page, '');
            expect(await page.locator('#home .reveal').count()).toBeGreaterThan(3);
            // 스크롤 없이: 잠시 뒤 숨은 요소가 없다(전체 화면 캡처에 본문이 나온다).
            await expect.poll(() => hiddenCount(page), { timeout: 6000 }).toBe(0);
            expect(await page.evaluate(() => window.scrollY)).toBe(0);
            // 스크롤을 시작하면 아직 화면 아래에 있는 것은 다시 등장을 기다린다.
            const cta = page.locator('#home .landing-briefing');
            await page.mouse.wheel(0, 120);
            await expect(cta).toHaveClass(/motion-ready/);
            await expect(cta).not.toHaveClass(/revealed/);
            // 화면에 들어오면 등장하고, 끝까지 내려가면 숨은 것이 없다.
            await cta.scrollIntoViewIfNeeded();
            await expect(cta).toHaveClass(/revealed/);
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            await expect.poll(() => hiddenCount(page), { timeout: 6000 }).toBe(0);
        });
    }

    test('동작 줄이기: 처음부터 숨기지 않는다', async ({ browser }) => {
        const context = await browser.newContext({ reducedMotion: 'reduce' });
        const page = await context.newPage();
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '');
        expect(await hiddenCount(page)).toBe(0);
        await context.close();
    });
});

test.describe('첫 화면 그림 크기', () => {
    test('로고는 384px 사본을 쓴다 (1000px 원본을 받지 않는다)', async ({ page }) => {
        const images = [];
        page.on('request', (request) => { if (request.resourceType() === 'image') images.push(new URL(request.url()).pathname); });
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '');
        const logo = page.locator('.nav-logo img');
        await expect.poll(() => logo.evaluate((image) => image.naturalWidth)).toBe(384);
        await page.locator('footer').scrollIntoViewIfNeeded();
        await expect.poll(() => page.locator('.footer-brand img').evaluate((image) => image.naturalWidth)).toBe(384);
        expect(images).not.toContain('/assets/images/VOLT_logo.webp');
        expect(await page.locator('link[rel="preload"][as="image"]').getAttribute('href')).toBe('assets/images/VOLT_logo-384.webp');
    });

    test('휴대폰(390px · 화면 배율 3)은 카드 사진을 1600px 대신 1200px 로 받는다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
        const page = await context.newPage();
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '');
        const photos = page.locator('.landing-card-photo');
        await expect(photos).toHaveCount(3);
        for (let index = 0; index < 3; index += 1) {
            await photos.nth(index).scrollIntoViewIfNeeded();
            await expect.poll(() => photos.nth(index).evaluate((image) => (image.complete ? image.currentSrc : ''))).toMatch(/-1200\.webp$/);
        }
        await context.close();
    });
});

test.describe('첫 화면 소개: 무엇을 하는 곳인지 휴대폰에서도 보인다', () => {
    const LEAD = { ko: '한국 기반 Star Citizen 물류·무역 전문 함대.', en: 'A Korea-based Star Citizen fleet specializing in logistics and trade.' };
    const REST = { ko: '핵심 가치로 운영됩니다', en: 'reliable intel sharing' };
    for (const lang of ['ko', 'en']) {
        for (const viewport of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
            test(`소개의 첫 문장이 표어와 버튼 사이에 있고, 버튼과 최신 공지는 첫 화면에 남는다 (${lang} · ${viewport.width}px)`, async ({ browser }) => {
                // 등장 모션이 줄마다 몇 px 씩 밀어 두므로, 멈춘 자리에서 잰다.
                const context = await browser.newContext({ viewport, locale: lang === 'en' ? 'en-US' : 'ko-KR', isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
                if (lang === 'en') await seedLanguage(context, 'en');
                const page = await context.newPage();
                await mockApi(page, { loggedIn: false });
                await mockNotices(page, NOTICES);
                await gotoSection(page, '');
                const intro = page.locator('#home .hero-copy .description');
                await expect(intro).toBeVisible();
                expect((await intro.innerText()).trim()).toBe(LEAD[lang]);
                await expect(page.locator('#hero-news')).toBeVisible();
                const [slogan, line, buttons, news] = await page.evaluate(() => ['.subtitle', '.description', '.hero-buttons', '#hero-news'].map((s) => { const box = document.querySelector(`#home .hero-copy ${s}`).getBoundingClientRect(); return { top: box.top, bottom: box.bottom }; }));
                expect(slogan.bottom).toBeLessThanOrEqual(line.top);
                expect(line.bottom).toBeLessThanOrEqual(buttons.top);
                expect(news.bottom).toBeLessThanOrEqual(viewport.height);
                expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
                await context.close();
            });
        }
    }

    test('넓은 화면은 두 문장을 모두 보여 준다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '');
        const intro = page.locator('#home .hero-copy .description');
        await expect(intro).toContainText(LEAD.ko);
        await expect(page.locator('#home .hero-rest')).toBeVisible();
        expect(await intro.innerText()).toContain(REST.ko);
    });
});
