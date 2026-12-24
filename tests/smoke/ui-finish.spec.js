const { test, expect } = require('@playwright/test');
const { mockApi, mockMapTextures, gotoSection, newEnglishContext } = require('./helpers');

// UI 4차 마무리(2026-12) 회귀 가드.
// 1) 360px 에서 어떤 화면도 옆으로 넘치지 않는다(body 가 overflow-x: clip 이라 넘친 내용은 스크롤이 아니라 잘린다).
// 2) 손가락 화면에서 공용 컨트롤은 44px 자리를 가진다.
// 3) 점검에서 무너져 있던 줄(VOLT AI 입력, 격납고 줄, 일정 카드, 탭 줄, 토스트, 저장 창)이 다시 무너지지 않는다.

const SCREENS = [
    '', '#about', '#join', '#notices', '#schedule', '#gallery', '#leadership', '#timeline', '#partner-fleets', '#streamers',
    '#policy', '#faq', '#comms', '#mypage', '#hub', '#guide', '#ai', '#ships', '#ships?view=cards', '#loadout', '#gear',
    '#trade-planner', '#routes', '#routes?tab=tour', '#routes?tab=mix', '#market', '#market?tab=ships', '#missions',
    '#missions?view=table', '#missions?tab=rank', '#hauling', '#mining', '#mining?tab=location', '#mining?tab=ref',
    '#fabricator', '#fabricator?tab=mats', '#starmap',
];
// 화면 너비를 넘는 내용의 폭(px). 문서와 body 둘 다 본다.
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);

test.describe('360px: 옆으로 넘치는 화면이 없다', () => {
    test.describe.configure({ mode: 'parallel' });
    for (const hash of SCREENS) {
        test(`360px ${hash || '#home'}`, async ({ page }) => {
            await page.setViewportSize({ width: 360, height: 740 });
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await mockMapTextures(page);
            await mockApi(page, { fleet: true });
            await gotoSection(page, hash);
            const section = (hash.match(/^#([\w-]+)/) || [])[1];
            // 지연 로드 화면은 자료를 그린 뒤에 잰다.
            if (section) await expect(page.locator('main .section.active')).toBeVisible();
            await page.waitForLoadState('networkidle');
            await page.waitForTimeout(200);
            expect(await sideways(page)).toBeLessThanOrEqual(1);
        });
    }
    for (const path of ['/guide/', '/404.html']) {
        test(`360px ${path}`, async ({ page }) => {
            await page.setViewportSize({ width: 360, height: 740 });
            await page.goto(path);
            expect(await sideways(page)).toBeLessThanOrEqual(1);
        });
    }
});

test.describe('390px: 손가락 자리 44px', () => {
    // 눌러서 닿는 자리를 잰다: 가운데에서 위아래 · 좌우로 22px 안의 점이 그 요소(또는 그 안)에 닿는지.
    const hitSize = (locator) => locator.evaluate((el) => {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
        const inside = (x, y) => { const hit = document.elementFromPoint(x, y); return Boolean(hit && (hit === el || el.contains(hit))); };
        const extent = (dx, dy) => { let n = 0; for (let d = 1; d <= 22; d += 1) { if (inside(cx + dx * d, cy + dy * d)) n = d; else break; } return n; };
        return { w: extent(-1, 0) + extent(1, 0) + 1, h: extent(0, -1) + extent(0, 1) + 1 };
    });
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('바닥글 링크 · 검색 닫기 · 대화상자 닫기', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#leadership');
        const footer = page.locator('footer .footer-section a');
        for (const index of [0, 3, await footer.count() - 1]) {
            const size = await hitSize(footer.nth(index));
            expect(size.h, `바닥글 링크 ${index} 높이`).toBeGreaterThanOrEqual(44);
            expect(size.w, `바닥글 링크 ${index} 너비`).toBeGreaterThanOrEqual(44);
        }
        await page.locator('#leadership .leader-card').first().click();
        const close = page.locator('#global-modal .modal-close');
        await expect(close).toBeVisible();
        expect(await hitSize(close)).toEqual({ w: 44, h: 44 });
        await close.click();
        await page.locator('.mobile-search-toggle, #search-toggle, .nav-search-btn').first().evaluate((node) => node.click());
        const searchClose = page.locator('#search-close');
        if (await searchClose.isVisible()) expect(await hitSize(searchClose)).toEqual({ w: 44, h: 44 });
    });

    test('함선DB 목록: 비교 · 이름 단추, 걸러 본 칩', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships?view=list&cargo=50');
        await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
        expect((await hitSize(page.locator('#ships-grid .ship-compare-toggle').first())).h).toBeGreaterThanOrEqual(44);
        expect((await hitSize(page.locator('#ships-grid .ship-name-btn').first())).h).toBeGreaterThanOrEqual(44);
        const chip = page.locator('#ship-active-filters .v-chip.is-removable').first();
        await expect(chip).toBeVisible();
        expect((await chip.boundingBox()).height).toBeGreaterThanOrEqual(44);
    });

    test('표 머리 정렬 단추는 너비도 44px', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await page.setViewportSize({ width: 768, height: 1024 });
        await gotoSection(page, '#mining');
        const head = page.locator('#mining-app .mining-table thead .volt-sort-head').first();
        await expect(head).toBeVisible();
        // 자료가 도착하면 표를 다시 그리므로, 그때 화면에 있는 단추를 다시 찾아 잰다.
        await expect.poll(async () => (await head.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
        await expect.poll(async () => (await head.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    });
});

test.describe('무너지던 줄', () => {
    test('VOLT AI 입력 줄: 휴대폰에서 입력 칸이 남는 너비를 쓰고 전송 단추가 옆에 있다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoSection(page, '#ai');
        await expect(page.locator('#volt-ai-input')).toBeVisible(); // 화면을 그린 뒤에 잰다
        const input = await page.locator('#volt-ai-input').boundingBox();
        const send = await page.locator('.volt-ai-send-button').boundingBox();
        expect(input.width).toBeGreaterThan(180);
        expect(send.x).toBeGreaterThanOrEqual(input.x + input.width);
        expect(send.x + send.width).toBeLessThanOrEqual(390);
    });

    test('일정 카드: 휴대폰에서 본문이 카드 너비를 다 쓴다(참석 단추 줄이 카드마다 같다)', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoSection(page, '#schedule');
        const widths = await page.locator('#schedule .schedule-item').evaluateAll((items) => items.map((item) => {
            const body = item.querySelector('.schedule-body');
            const cs = getComputedStyle(item);
            return Math.round(item.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - body.getBoundingClientRect().width);
        }));
        expect(widths.length).toBeGreaterThan(0);
        for (const gap of widths) expect(Math.abs(gap)).toBeLessThanOrEqual(1);
    });

    test('시세(영문 390px): 고른 탭이 탭 줄 안에 다 보인다', async ({ browser }) => {
        const context = await newEnglishContext(browser, { viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#market?tab=ships');
        const row = page.locator('#market-app .market-tabs');
        await expect(row.locator('.is-active')).toBeVisible();
        await expect.poll(() => row.evaluate((node) => {
            const active = node.querySelector('.is-active').getBoundingClientRect();
            const box = node.getBoundingClientRect();
            return active.left >= box.left - 1 && active.right <= box.right + 1;
        })).toBe(true);
        await context.close();
    });

    test('토스트: 휴대폰에서 화면 절반에 갇히지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoSection(page, '');
        const width = await page.evaluate(() => {
            const toast = document.createElement('div');
            toast.className = 'toast visible';
            toast.textContent = '로그인에 실패했습니다. 잠시 뒤 다시 시도해 주세요.';
            document.body.append(toast);
            const box = toast.getBoundingClientRect();
            toast.remove();
            return { width: box.width, left: box.left, right: box.right };
        });
        expect(width.width).toBeGreaterThan(260);
        expect(width.left).toBeGreaterThanOrEqual(0);
        expect(width.right).toBeLessThanOrEqual(390);
    });

    test('잠긴 도구 화면과 불러오지 못한 화면이 공용 빈 상태 상자를 쓴다', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await mockApi(page, { fleet: true });
        await page.route('**/js/market.js*', (route) => route.abort());
        await gotoSection(page, '#market');
        const mount = page.locator('#market-app');
        await expect(mount.locator('[role="alert"]')).toBeVisible();
        const style = await mount.evaluate((node) => { const cs = getComputedStyle(node); return { align: cs.textAlign, radius: cs.borderTopLeftRadius, bar: cs.boxShadow.includes('inset') }; });
        expect(style).toEqual({ align: 'center', radius: '18px', bar: true });
        const retry = await mount.locator('button').boundingBox();
        expect(retry.width).toBeLessThan(400);
    });
});

// 다듬기(2026-12-02): 옆으로 밀리는 표는 가려진 쪽 가장자리를 흐리게 해 내용이 더 있음을 알린다.
test.describe('옆으로 밀리는 표의 가장자리 표시', () => {
    test('휴대폰 폭의 임무 표: 처음엔 오른쪽, 끝까지 밀면 왼쪽만 흐리다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#missions?view=table');
        const wrap = page.locator('#missions-app .missions-tablewrap').first();
        await expect(wrap).toHaveAttribute('data-scroll-x', 'start');
        expect(await wrap.evaluate((node) => getComputedStyle(node).maskImage || getComputedStyle(node).webkitMaskImage)).toContain('linear-gradient');
        await wrap.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
        await expect(wrap).toHaveAttribute('data-scroll-x', 'end');
        await wrap.evaluate((node) => { node.scrollLeft = 40; });
        await expect(wrap).toHaveAttribute('data-scroll-x', 'mid');
    });

    test('넓은 화면에서 넘치지 않는 표에는 표시를 붙이지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#missions?view=table');
        const wrap = page.locator('#missions-app .missions-tablewrap').first();
        await expect(wrap).toBeVisible();
        await page.waitForTimeout(400);
        await expect(wrap).not.toHaveAttribute('data-scroll-x', /.+/);
    });
});
