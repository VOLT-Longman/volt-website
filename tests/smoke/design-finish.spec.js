const { test, expect } = require('@playwright/test');
const { mockApi, mockMapTextures, gotoSection } = require('./helpers');

// 디자인 마감(1211): 잠김 화면 통일, 404 서체, 작은 글자, 제목 정렬, 운영진 모노그램, 대체 서체.

const box = (locator) => locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), height: Math.round(rect.height) };
});
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// 보이는 글자 가운데 12px 보다 작은 것(화면 낭독 전용 · 장식 제외).
const tinyText = (page, rootSelector) => page.evaluate((selector) => {
    const found = [];
    for (const root of document.querySelectorAll(selector)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const node = walker.currentNode;
            const el = node.parentElement;
            if (!node.nodeValue.trim() || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
            if (el.closest('.sr-only, .visually-hidden, [aria-hidden="true"]')) continue;
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height) continue;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (size < 12) found.push(`${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/)[0]} ${size}px`);
        }
    }
    return [...new Set(found)];
}, rootSelector);

test.describe('잠김 화면: 함대원 전용 화면도 커뮤니티 잠김 화면과 같은 카드 구성', () => {
    for (const [section, title] of [['starmap', '성계지도'], ['mining', '채광'], ['missions', '임무'], ['market', '시세']]) {
        test(`로그인 안 함: ${section} 은 화면 이름 · 세 단계 · 로그인 단추를 보여 준다`, async ({ page }) => {
            await mockMapTextures(page);
            await mockApi(page, { loggedIn: false });
            await gotoSection(page, `?lang=ko#${section}`);
            const gate = page.locator(`section#${section} .helper-access`);
            await expect(gate).toHaveClass(/helper-gate-card/);
            await expect(gate.locator('.community-gate-label')).toHaveText('로그인 필요');
            await expect(gate.getByRole('heading', { level: 2 })).toHaveText(title);
            await expect(gate.locator('.community-gate-description')).toHaveText('함대원 전용 기능입니다.');
            await expect(gate.locator('.community-gate-steps li')).toHaveText(['Discord 계정으로 로그인', 'VOLT 함대 Discord 참여', '가입 안내에 따라 함대원 역할 받기']);
            await expect(gate.locator('.community-gate-status')).toHaveText('로그인하면 함대원 권한을 확인하고 이 화면으로 돌아옵니다.');
            // 문은 그대로: 링크는 로그인 하나뿐이고, 돌아올 곳은 이 화면이다.
            await expect(gate.getByRole('link')).toHaveCount(1);
            await expect(gate.getByRole('link')).toHaveAttribute('href', `/auth/discord/login?returnTo=${encodeURIComponent(`/#${section}`)}`);
            await expect(page.locator(`section#${section} > .section-content:not(.helper-access)`)).toBeHidden();
        });
    }

    test('역할 없음: 단추 없이 무엇이 필요한지 알려 준다', async ({ page }) => {
        await mockApi(page, { fleet: false });
        await gotoSection(page, '?lang=ko#routes');
        const gate = page.locator('section#routes .helper-access');
        await expect(gate.locator('.community-gate-label')).toHaveText('함대원 역할 필요');
        await expect(gate.locator('.community-gate-description')).toHaveText('함대원 역할이 필요합니다.');
        await expect(gate.locator('.community-gate-status')).toContainText('함대원 역할이 확인되지 않았습니다');
        await expect(gate.getByRole('link')).toHaveCount(0);
        await expect(gate.getByRole('button')).toHaveCount(0);
    });

    test('영어: 같은 구성으로 번역된다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '?lang=en#missions');
        const gate = page.locator('section#missions .helper-access');
        await expect(gate.locator('.community-gate-label')).toHaveText('Sign-in required');
        await expect(gate.getByRole('heading', { level: 2 })).toHaveText('Missions');
        await expect(gate.locator('.community-gate-steps li')).toHaveCount(3);
        await expect(gate.locator('.community-gate-steps li').last()).toHaveText('Follow the join guide to receive the fleet member role');
    });

    test('무역플래너 잠김 카드와 테두리 · 여백 · 제목 크기 · 정렬이 같다', async ({ page }) => {
        await page.setViewportSize({ width: 1366, height: 768 });
        await mockApi(page, { loggedIn: false });
        const look = (locator) => locator.evaluate((el) => {
            const style = getComputedStyle(el);
            const heading = getComputedStyle(el.querySelector('h2'));
            return { padding: style.padding, borderTop: style.borderTop, background: style.backgroundColor, radius: style.borderRadius, textAlign: style.textAlign, headingSize: heading.fontSize, headingWeight: heading.fontWeight };
        });
        await gotoSection(page, '?lang=ko#trade-planner');
        const community = page.locator('#trade-planner .community-gate');
        await expect(community.locator('.community-gate-steps li')).toHaveCount(3);
        const expected = await look(community);
        await gotoSection(page, '?lang=ko#starmap');
        const gate = page.locator('section#starmap .helper-access.helper-gate-card');
        await expect(gate.locator('.community-gate-steps li')).toHaveCount(3);
        expect(await look(gate)).toEqual(expected);
        // 글과 단추는 카드 왼쪽에서 시작한다(가운데 정렬 한 줄 안내가 아니다).
        const card = await box(gate);
        // 카드 폭과 자리도 같다: 760px, 화면 가운데(넓은 화면에서 화면 폭만큼 늘어나지 않는다).
        expect(Math.round(card.width)).toBe(760);
        expect(Math.abs((card.left + card.right) / 2 - 1366 / 2)).toBeLessThanOrEqual(8);
        const heading = await box(gate.locator('h2'));
        const login = await box(gate.getByRole('link'));
        expect(heading.left - card.left).toBeLessThanOrEqual(60);
        expect(login.left).toBe(heading.left);
    });

    test('390px: 카드가 옆으로 넘치지 않고 로그인 단추는 44px 이상', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '?lang=ko#fabricator');
        const gate = page.locator('section#fabricator .helper-access.helper-gate-card');
        await expect(gate.getByRole('link')).toBeVisible();
        expect(await sideways(page)).toBeLessThanOrEqual(1);
        expect((await box(gate.getByRole('link'))).height).toBeGreaterThanOrEqual(44);
    });
});

test.describe('404 화면은 본 사이트와 같은 서체 · 단추를 쓴다', () => {
    test('서체 순서가 본 사이트와 같고, 갈 곳 세 개를 준다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '');
        const siteFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
        await page.goto('/404.html');
        for (const selector of ['body', 'h1', '.code', '.doc-tag', '.btn']) {
            expect(await page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily), selector).toBe(siteFont);
        }
        const actions = page.getByRole('navigation').getByRole('link');
        await expect(actions).toHaveText(['함대 본부로 귀환', '함선DB', '공지']);
        expect(await actions.evaluateAll((links) => links.map((link) => link.getAttribute('href')))).toEqual(['/', '/#ships', '/#notices']);
        for (const link of await actions.all()) expect((await box(link)).height).toBeGreaterThanOrEqual(44);
        await expect(page.locator('p[lang="en"] a')).toHaveAttribute('href', '/?lang=en');
    });

    test('390px: 단추가 한 줄씩 쌓이고 옆으로 넘치지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/404.html');
        expect(await sideways(page)).toBeLessThanOrEqual(1);
        const widths = await page.locator('.actions .btn').evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().width)));
        expect(new Set(widths).size).toBe(1);
    });
});

test.describe('데스크톱 작은 글자: 12px 아래로 내려가지 않는다', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockApi(page, { fleet: true });
    });

    test('함선DB 카드와 위쪽 메뉴', async ({ page }) => {
        await gotoSection(page, '#ships');
        await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
        expect(await tinyText(page, '#ships, nav.nav')).toEqual([]);
        // 카드 머리글이 넘치지 않는다: 꼬리표 줄이 카드 안에 들어 있다.
        const overflowing = await page.locator('#ships-grid [data-ship-id]').evaluateAll((cards) => cards.filter((card) => card.scrollWidth > card.clientWidth + 1).length);
        expect(overflowing).toBe(0);
    });

    test('개인 장비 목록', async ({ page }) => {
        await gotoSection(page, '#gear');
        await expect(page.locator('#gear .gear-rowbtn').first()).toBeVisible();
        expect(await tinyText(page, '#gear')).toEqual([]);
    });
});

test.describe('화면 제목은 본문과 같은 자리에서 시작한다', () => {
    test('1366px 무역플래너: 제목과 본문 카드의 왼쪽 끝이 같다', async ({ page }) => {
        await page.setViewportSize({ width: 1366, height: 768 });
        await mockApi(page);
        await gotoSection(page, '#trade-planner');
        const heading = page.locator('#trade-planner .section-header h2');
        await expect(heading).toBeVisible();
        expect((await box(heading)).left).toBe((await box(page.locator('#trade-planner .trade-planner'))).left);
    });

    test('1440px · 1920px 운영진 · 공지: 다른 화면과 같은 왼쪽 끝에서 시작한다', async ({ page }) => {
        await mockApi(page);
        for (const width of [1440, 1920]) {
            await page.setViewportSize({ width, height: 900 });
            await gotoSection(page, '#partner-fleets');
            const shared = (await box(page.locator('#partner-fleets .section-header h2'))).left;
            await gotoSection(page, '#leadership');
            expect((await box(page.locator('#leadership .section-header h2'))).left, `leadership ${width}`).toBe(shared);
            expect((await box(page.locator('#leadership .leadership-grid'))).left, `leadership grid ${width}`).toBe(shared);
            if (width === 1920) {
                await gotoSection(page, '#notices');
                expect((await box(page.locator('#notices .section-header h2'))).left, `notices ${width}`).toBe(shared);
                // 분류 칩 줄도 검색 줄과 같은 왼쪽 끝에서 시작한다(전에는 가운데 920px 칸에 남아 있었다).
                await expect(page.locator('#notices .notice-filters')).toBeVisible();
                expect((await box(page.locator('#notices .notice-filters'))).left, `notice filters ${width}`).toBe(shared);
                expect((await box(page.locator('#notices .notice-tools'))).left, `notice tools ${width}`).toBe(shared);
            }
        }
    });
});

test('운영진: 사진이 없으면 굵은 머리글자 모노그램을 보여 준다', async ({ page }) => {
    await mockApi(page);
    await page.route(/\/api\/leadership$/, (route) => route.fulfill({ json: { items: [{ id: 'a', name: '가온', role: '운영진', description: '설명' }, { id: 'b', name: 'Bravo', role: '운영진', description: '설명', avatarUrl: '/assets/images/VOLT_logo-384.webp' }] } }));
    await gotoSection(page, '#leadership');
    const fallback = page.locator('#leadership .leader-avatar-fallback');
    await expect(fallback).toHaveCount(1);
    await expect(fallback).toHaveText('가');
    const look = await fallback.evaluate((el) => {
        const style = getComputedStyle(el);
        return { size: parseFloat(style.fontSize), disc: el.getBoundingClientRect().width, weight: Number(style.fontWeight), shadow: style.boxShadow, image: style.backgroundImage };
    });
    // 글자가 원의 1/3 이상을 차지하고(전에는 104px 원에 18px 글자), 브랜드 색 받침이 있다.
    expect(look.size / look.disc).toBeGreaterThanOrEqual(0.33);
    expect(look.weight).toBeGreaterThanOrEqual(700);
    expect(look.shadow).toContain('rgb(232, 72, 47)');
    expect(look.image).toContain('radial-gradient');
    await expect(page.locator('#leadership img.leader-avatar-image')).toHaveCount(1);
});

test.describe('대체 서체: 앞쪽 서체가 없는 기기에서도 화면이 깨지지 않는다', () => {
    for (const [width, height] of [[1366, 768], [390, 844]]) {
        test(`${width}px: Noto Sans KR · Apple SD Gothic Neo 없이도 옆으로 넘치지 않는다`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.emulateMedia({ reducedMotion: 'reduce' });
            // Windows 10 처럼 맨 앞 두 서체가 없는 기기를 흉내 낸다(다음 순서인 맑은 고딕 · 기기 기본 서체로 내려간다).
            await page.route('**/css/styles.css*', async (route) => {
                const response = await route.fetch();
                const body = (await response.text()).replace(/"Noto Sans KR",\s*"Apple SD Gothic Neo",\s*/g, '');
                await route.fulfill({ response, body });
            });
            await mockApi(page, { fleet: true });
            for (const hash of ['', '#ships', '#notices', '#join']) {
                await gotoSection(page, hash);
                await page.waitForLoadState('networkidle');
                expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily), hash).not.toContain('Noto Sans KR');
                expect(await sideways(page), hash || '#home').toBeLessThanOrEqual(1);
                expect((await box(page.locator('nav.nav'))).height, hash || '#home').toBeLessThanOrEqual(58);
            }
        });
    }
});
