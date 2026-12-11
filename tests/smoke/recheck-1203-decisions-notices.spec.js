// 12월 3일 결정 사항 확인 — 공지 화면의 두 탭(함대 공지 / 사이트 업데이트), 첫 화면 최신 공지, 실제 연도 표기.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { mockApi, gotoSection, seedLanguage } = require('./helpers');

const fleet = Array.from({ length: 12 }, (_, index) => ({
    id: `fleet-${index}`, title: `함대 소식 ${index}`, titleEn: `Fleet news ${index}`, content: '함대 작전 안내',
    tag: index < 3 ? '공지' : '작전', tagEn: index < 3 ? 'Notice' : 'Operation',
    pinned: index === 0, published: true, date: `2026-10-${String(index + 1).padStart(2, '0')}`,
}));
const site = Array.from({ length: 14 }, (_, index) => ({
    id: `site-${index}`, title: `사이트 기록 ${index}`, titleEn: `Site log ${index}`, content: '화면 개선 기록',
    tag: index === 0 ? '업데이트' : '시스템', tagEn: index === 0 ? 'Update' : 'System',
    published: true, date: `2026-11-${String(index + 1).padStart(2, '0')}`,
}));

async function open(page, hash = '#notices', items = [...fleet, ...site]) {
    await mockApi(page);
    await page.route('**/api/notices*', (route) => route.fulfill({ json: { items } }));
    await gotoSection(page, hash);
    await expect(page.locator('#notices-list .notice-card').first()).toBeVisible();
}
const tab = (page, group) => page.locator(`#notice-tab-${group}`);
const cards = (page) => page.locator('#notices-list .notice-card');

test.describe('공지 탭: 함대 공지 / 사이트 업데이트', () => {
    test('기본 탭은 함대 공지이고, 사이트 업데이트(시스템·업데이트)는 섞이지 않는다', async ({ page }) => {
        await open(page);
        await expect(page.locator('#notice-groups')).toHaveAttribute('role', 'tablist');
        await expect(tab(page, 'fleet')).toHaveAttribute('aria-selected', 'true');
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'false');
        await expect(tab(page, 'fleet')).toHaveText('함대 공지12');
        await expect(tab(page, 'site')).toHaveText('사이트 업데이트14');
        // 한 쪽에 10개.
        await expect(cards(page)).toHaveCount(10);
        await expect(page.locator('#notice-results')).toHaveText('10 / 12개 공지');
        await expect(page.locator('#notices-list')).not.toContainText('사이트 기록');
        await expect(page.locator('#notices-list .notice-tag')).not.toContainText(['시스템']);
        // 태그 단추는 이 탭의 태그만: 전체 12 · 공지 3 · 작전 9.
        await expect(page.locator('#notice-filters .notice-filter-btn')).toHaveText(['전체12', '공지3', '작전9']);
        await expect(page.locator('#notice-filters [data-tag="시스템"]')).toHaveCount(0);
        await expect(page.locator('#notices-list')).toHaveAttribute('aria-labelledby', 'notice-tab-fleet');
    });

    test('탭을 바꾸면 목록·태그·개수·주소가 함께 바뀌고, 검색·태그·더 보기와 같이 동작한다', async ({ page }) => {
        await open(page);
        await page.locator('#notice-filters [data-tag="작전"]').click();
        await expect(page.locator('#notice-results')).toHaveText('9 / 9개 공지');
        await tab(page, 'site').click();
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'true');
        await expect(tab(page, 'fleet')).toHaveAttribute('aria-selected', 'false');
        expect(new URL(page.url()).hash).toBe('#notices?tab=site');
        // 탭을 바꾸면 태그는 '전체'로 돌아간다.
        await expect(page.locator('#notice-filters [data-tag="all"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#notice-filters [data-tag="작전"]')).toHaveCount(0);
        await expect(page.locator('#notice-results')).toHaveText('10 / 14개 공지');
        await expect(page.locator('#notices-list')).not.toContainText('함대 소식');
        await expect(page.locator('#notices-list')).toHaveAttribute('aria-labelledby', 'notice-tab-site');
        await page.locator('#notice-load-more').click();
        await expect(cards(page)).toHaveCount(14);
        // 태그 + 검색은 탭 안에서만 거른다.
        await page.locator('#notice-filters [data-tag="업데이트"]').click();
        await expect(cards(page)).toHaveCount(1);
        await page.locator('#notice-reset').click();
        await page.locator('#notice-search').fill('함대 소식');
        await expect(page.locator('.notice-empty')).toBeVisible();
        await page.locator('#notice-search').fill('업데이트');
        await expect(cards(page)).toHaveCount(1);
        // 검색어는 탭을 바꿔도 남는다: 함대 공지에는 해당 글이 없다.
        await tab(page, 'fleet').click();
        expect(new URL(page.url()).hash).toBe('#notices');
        await expect(page.locator('.notice-empty')).toBeVisible();
        await page.locator('#notice-reset').click();
        await expect(page.locator('#notice-results')).toHaveText('10 / 12개 공지');
    });

    test('주소로 탭을 연다: 새로 고침 · 공유 · 뒤로 가기', async ({ page }) => {
        await open(page, '#notices?tab=site');
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#notices')).toHaveClass(/active/);
        await expect(page.locator('#notice-results')).toHaveText('10 / 14개 공지');
        await page.reload();
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#notices-list')).toContainText('사이트 기록');
        // 메뉴의 '공지'는 함대 공지 탭으로 간다.
        await page.locator('#nav-fleet-toggle').click();
        await page.locator('#nav-fleet-menu a[href="#notices"]').click();
        await expect(tab(page, 'fleet')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#notices-list')).toContainText('함대 소식');
        await page.goBack();
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#notices-list')).toContainText('사이트 기록');
    });

    test('키보드: 탭 하나만 Tab 순서에 들고 화살표 · Home · End 로 옮긴다', async ({ page }) => {
        await open(page);
        await expect(tab(page, 'fleet')).toHaveAttribute('tabindex', '0');
        await expect(tab(page, 'site')).toHaveAttribute('tabindex', '-1');
        await tab(page, 'fleet').focus();
        await page.keyboard.press('ArrowRight');
        await expect(tab(page, 'site')).toBeFocused();
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('#notices-list')).toContainText('사이트 기록');
        await page.keyboard.press('Home');
        await expect(tab(page, 'fleet')).toBeFocused();
        await expect(tab(page, 'fleet')).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('End');
        await expect(tab(page, 'site')).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await expect(tab(page, 'fleet')).toBeFocused();
    });

    test('?notice= 로 받은 공지는 그 공지가 든 탭을 열고, 링크 복사도 탭을 담는다', async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await open(page, '?notice=site-13#notices');
        await expect(page.locator('#global-modal-title')).toHaveText('사이트 기록 13');
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'true');
        await page.locator('.notice-copy-link').click();
        const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
        expect(copied.searchParams.get('notice')).toBe('site-13');
        expect(copied.hash).toBe('#notices?tab=site');
        await page.keyboard.press('Escape');
        expect(new URL(page.url()).searchParams.has('notice')).toBe(false);
        expect(new URL(page.url()).hash).toBe('#notices?tab=site');
        await expect(page.locator('#notices-list')).toContainText('사이트 기록 13');
        // 함대 공지 링크는 사이트 업데이트 탭 주소로 받아도 함대 공지 탭을 연다.
        await page.goto('/?notice=fleet-11#notices?tab=site');
        await expect(page.locator('#global-modal-title')).toHaveText('함대 소식 11');
        await expect(tab(page, 'fleet')).toHaveAttribute('aria-selected', 'true');
        expect(new URL(page.url()).hash).toBe('#notices');
    });

    test('함대 공지가 하나도 없으면 사이트 업데이트를 먼저 보여 준다(직접 고르면 빈 탭도 열린다)', async ({ page }) => {
        await open(page, '#notices', site);
        await expect(tab(page, 'site')).toHaveAttribute('aria-selected', 'true');
        await expect(tab(page, 'fleet')).toHaveText('함대 공지0');
        await expect(cards(page)).toHaveCount(10);
        await tab(page, 'fleet').click();
        await expect(tab(page, 'fleet')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('.notice-empty')).toBeVisible();
    });

    test('영어: Fleet notices / Site updates, 영어 태그(System · Update)도 사이트 업데이트로 간다', async ({ browser }) => {
        const context = await browser.newContext({ locale: 'en-US' });
        await seedLanguage(context, 'en');
        const page = await context.newPage();
        await open(page, '#notices', [...fleet,
            { id: 'en-sys', title: 'Maintenance log', content: 'log', tag: 'System', published: true, date: '2026-11-20' },
            { id: 'en-upd', title: 'Screen update log', content: 'log', tag: 'update', published: true, date: '2026-11-21' }]);
        await expect(tab(page, 'fleet')).toHaveText('Fleet notices12');
        await expect(tab(page, 'site')).toHaveText('Site updates2');
        await expect(page.locator('#notice-groups')).toHaveAttribute('aria-label', 'Notice type');
        await expect(page.locator('#notices-list')).not.toContainText('log');
        await tab(page, 'site').click();
        await expect(cards(page)).toHaveCount(2);
        await expect(page.locator('#notice-results')).toHaveText('2 of 2 notices');
        await context.close();
    });

    test('휴대폰(390px): 탭은 44px 이상이고 화면 밖으로 넘치지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page);
        for (const group of ['fleet', 'site']) {
            const box = await tab(page, group).boundingBox();
            expect(box.height, group).toBeGreaterThanOrEqual(44);
            expect(box.x, group).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, group).toBeLessThanOrEqual(390);
        }
        await tab(page, 'site').click();
        await expect(page.locator('#notices-list')).toContainText('사이트 기록');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
});

test.describe('첫 화면 최신 공지', () => {
    test('함대 공지만 보여 준다(사이트 업데이트가 더 새 글이어도)', async ({ page }) => {
        await mockApi(page);
        await page.route('**/api/notices*', (route) => route.fulfill({ json: { items: [...fleet, ...site] } }));
        await gotoSection(page, '');
        await expect(page.locator('.hero-notice-link')).toContainText('함대 소식 11');
        await expect(page.locator('.landing-notice-row')).toHaveCount(3);
        await expect(page.locator('#landing-notices-list')).toContainText('함대 소식 0');
        await expect(page.locator('#landing-notices-list')).not.toContainText('사이트 기록');
        await expect(page.locator('#hero-notice')).not.toContainText('사이트 기록');
    });

    test('함대 공지가 없으면 사이트 업데이트를 대신 보여 준다', async ({ page }) => {
        await mockApi(page);
        await page.route('**/api/notices*', (route) => route.fulfill({ json: { items: site } }));
        await gotoSection(page, '');
        await expect(page.locator('.hero-notice-link')).toContainText('사이트 기록 13');
        await expect(page.locator('.landing-notice-row')).toHaveCount(3);
    });
});

test.describe('연도는 실제 연도로 적는다', () => {
    test('첫 화면 · 소개 · 바닥글 · 구조화 데이터', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '');
        await expect(page.locator('.hero-proof dd').first()).toHaveText('2023');
        await expect(page.locator('footer [data-i18n="footer.copyright"]')).toHaveText('© 2023–2026 VOLT FLEET · ALL RIGHTS RESERVED');
        const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
        expect(ld).toContain('"foundingDate": "2023-06-18"');
        await page.locator('.nav-lang [data-set-lang="en"]').click();
        await expect(page.locator('footer [data-i18n="footer.copyright"]')).toHaveText('© 2023–2026 VOLT FLEET · ALL RIGHTS RESERVED');
        await gotoSection(page, '#about');
        await expect(page.locator('#about .info-value').filter({ hasText: '06.18' })).toHaveText('2023.06.18');
    });

    test('정적 파일에 게임 속 연도(295x)가 남아 있지 않다', async () => {
        const root = path.join(__dirname, '../..');
        for (const file of ['index.html', 'guide/index.html', 'js/i18n.js']) {
            expect(fs.readFileSync(path.join(root, file), 'utf8'), file).not.toMatch(/29[5-6]\d[.\-–]/);
        }
        const data = fs.readFileSync(path.join(root, 'data/volt-data.js'), 'utf8');
        expect(data).toContain('founded: "2023.06.18"');
        expect(data).not.toMatch(/(?:founded|date): "29\d\d/);
    });

    test('연혁: 기본 자료는 실제 연도이고, CMS 에 남은 게임 속 연도(2900 이상)는 화면에서 930 을 빼서 보여 준다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#timeline');
        const dates = page.locator('#timeline-list .timeline-date');
        await expect(dates.first()).toHaveText('2023.06.18');
        for (const text of await dates.allTextContents()) expect(text).toMatch(/^202\d/);

        await page.route('**/api/timeline', (route) => route.fulfill({ json: { items: [
            { id: 't1', date: '2953.06.18', title: '창설', description: '설명' },
            { id: 't2', date: '2956.10.05', title: '게임 속 연도로 적은 줄', description: '설명' },
            { id: 't3', date: '2956', title: '연도만', description: '설명' },
            { id: 't4', date: '2956년 5월', title: '한글 표기', description: '설명' },
            { id: 't5', date: '2026.05', title: '실제 연도', description: '설명' },
            { id: 't6', date: '2899.12', title: '2900 미만', description: '설명' },
            { id: 't7', date: '29560', title: '연도가 아닌 숫자', description: '설명' },
            { id: 't8', date: '제 2956기', title: '맨 앞이 아닌 숫자', description: '설명' },
        ] } }));
        await page.reload();
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        await expect(dates).toHaveText(['2023.06.18', '2026.10.05', '2026', '2026년 5월', '2026.05', '2899.12', '29560', '제 2956기']);
    });
});
