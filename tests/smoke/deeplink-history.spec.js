const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// 사이트 평가(2026-12-11) 후속: 열어 둔 공지 · 함선도 주소와 탭 제목에 남는다.
//  · 공지를 열면 주소가 #notices?notice=<번호> 로 바뀐다 — 새로고침 · 뒤로/앞으로 · 주소 복사가 모두 같은 공지를 가리킨다.
//  · 닫기 단추 · Esc 로 닫은 함선 상세 · 공지는 브라우저 '앞으로'로 다시 열린다.
//  · 탭 제목 맨 앞에 함선 · 공지 이름이 붙고, 닫으면 화면 제목으로 돌아온다(KO · EN).
//  · 휴대폰 메뉴에서 언어를 고르면 메뉴가 닫힌다. 현재 화면은 aria-current 와 눈에 보이는 표시를 함께 갖는다.
const hashNow = (page) => page.evaluate(() => window.location.hash);
const BASE_TITLE = 'VOLT - Voyagers of Logistics and Trade | 한국 스타시티즌 함대';
const reader = (page) => page.locator('#global-modal.active [data-notice-reader-id]');
const shipDialog = (page) => page.locator('#global-modal.active .ship-reader-header');

test.describe('공지: 열어 둔 공지가 주소에 남는다', () => {
    test('공지를 열면 주소와 제목이 바뀌고, 닫으면 돌아오며, 앞으로 가기로 다시 열린다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await mockApi(page);
        await gotoSection(page, '#about');
        await page.evaluate(() => { window.location.hash = '#notices'; });
        const card = page.locator('#notices-list .notice-card[data-notice-id="ann-005"]');
        await expect(card).toBeVisible();
        await card.click();
        await expect(reader(page)).toHaveAttribute('data-notice-reader-id', 'ann-005');
        await expect.poll(() => hashNow(page)).toBe('#notices?notice=ann-005');
        await expect(page).toHaveTitle(`VOLT 운영정책 정식 시행 | 공지 | ${BASE_TITLE}`);

        // 닫기 단추: 목록 주소 · 화면 제목으로 돌아오고, 초점은 연 카드로 간다.
        await page.locator('#global-modal .modal-close').click();
        await expect(reader(page)).toHaveCount(0);
        await expect.poll(() => hashNow(page)).toBe('#notices');
        await expect(page).toHaveTitle(`공지 | ${BASE_TITLE}`);
        await expect(card).toBeFocused();

        // 앞으로: 같은 공지가 다시 열린다. 뒤로: 창만 닫힌다(공지 화면에 남는다).
        await page.goForward();
        await expect(reader(page)).toHaveAttribute('data-notice-reader-id', 'ann-005');
        await expect.poll(() => hashNow(page)).toBe('#notices?notice=ann-005');
        await page.goBack();
        await expect(reader(page)).toHaveCount(0);
        await expect(page.locator('#notices')).toHaveClass(/active/);
        await expect.poll(() => hashNow(page)).toBe('#notices');

        // 한 번 더 뒤로 가면 이전 화면이다: 열고 닫은 기록이 겹쳐 쌓이지 않는다.
        await page.goBack();
        await expect.poll(() => hashNow(page)).toBe('#about');
        expect(errors).toEqual([]);
    });

    test('주소(#notices?notice=<번호>)로 바로 열고, 새로고침해도 같은 공지가 열린다', async ({ page }) => {
        await mockApi(page);
        // 사이트 업데이트 글(태그 '시스템')은 탭 값 없이 들어와도 그 탭을 열고 주소에 탭을 적는다.
        await gotoSection(page, '#notices?notice=ann-003');
        await expect(reader(page)).toHaveAttribute('data-notice-reader-id', 'ann-003');
        await expect(page.locator('#global-modal .modal-title')).toHaveText('VOLT AI 봇 공식 오픈');
        await expect.poll(() => hashNow(page)).toBe('#notices?notice=ann-003&tab=site');
        await expect(page).toHaveTitle(`VOLT AI 봇 공식 오픈 | 공지 | ${BASE_TITLE}`);
        await page.reload();
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        await expect(reader(page)).toHaveAttribute('data-notice-reader-id', 'ann-003');
        await expect.poll(() => hashNow(page)).toBe('#notices?notice=ann-003&tab=site');

        // Esc 로 닫으면 그 공지가 든 탭의 목록 주소가 남고, 다시 새로고침해도 창은 열리지 않는다.
        await page.keyboard.press('Escape');
        await expect(reader(page)).toHaveCount(0);
        await expect.poll(() => hashNow(page)).toBe('#notices?tab=site');
        await expect(page.locator('#notice-tab-site')).toHaveAttribute('aria-selected', 'true');
        await page.reload();
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        await expect(page.locator('#notices-list .notice-card').first()).toBeVisible();
        await expect(reader(page)).toHaveCount(0);
    });

    test('없는 공지 번호는 알리고 주소에서 지운다. 예전 링크(?notice=)는 그대로 열린다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#notices?notice=no-such-notice');
        await expect(page.locator('.toast, [role="status"]').filter({ hasText: '삭제되었거나 없는 공지입니다.' }).first()).toBeVisible();
        await expect.poll(() => hashNow(page)).toBe('#notices');
        await expect(reader(page)).toHaveCount(0);

        await gotoSection(page, '?notice=ann-005#notices');
        await expect(reader(page)).toHaveAttribute('data-notice-reader-id', 'ann-005');
        // 예전 링크는 주소를 두 번 적지 않는다.
        expect(await hashNow(page)).toBe('#notices');
        await page.locator('#global-modal .modal-close').click();
        await expect(reader(page)).toHaveCount(0);
        await expect(page).toHaveURL(/\/#notices$/);
    });

    test('영어: 제목은 영어 화면 이름을 쓰고, 언어를 바꾸면 열린 공지 제목을 따라간다', async ({ page }) => {
        await mockApi(page);
        await page.route('**/api/notices**', (route) => route.fulfill({ json: { items: [
            { id: 'n-en', title: '정기 작전 안내', titleEn: 'Weekly operation', content: '본문', contentEn: 'Body', tag: '작전', tagEn: 'Operation', date: '2026-12-01', published: true },
        ] } }));
        await gotoSection(page, '#notices');
        await page.locator('#notices-list .notice-card[data-notice-id="n-en"]').click();
        await expect(page).toHaveTitle(/^정기 작전 안내 \| 공지 \| VOLT/);
        // 창이 열려 있는 동안 언어 단추는 창 뒤에 있다: 같은 일을 하는 함수로 바꾼다.
        await page.evaluate(() => window.VOLT_I18N.setLang('en'));
        await expect(page.locator('#global-modal .modal-title')).toHaveText('Weekly operation');
        await expect(page).toHaveTitle(/^Weekly operation \| Notices \| VOLT/);
        await page.keyboard.press('Escape');
        await expect(reader(page)).toHaveCount(0);
        await expect(page).toHaveTitle(/^Notices \| VOLT/);
    });
});

test.describe('함선 상세: 없는 함선 번호', () => {
    for (const [lang, message] of [['ko', '함선DB에 없는 함선입니다.'], ['en', 'That ship is not in the ship database.']]) {
        test(`없는 함선 번호(ship=)는 없는 공지처럼 알리고 주소에서 지운다 (${lang})`, async ({ page }) => {
            const errors = trackConsoleErrors(page);
            await page.addInitScript((value) => { try { if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', value); } catch (_e) { /* 저장소가 막힌 쪽 */ } }, lang);
            await mockApi(page);
            await gotoSection(page, '#ships?ship=__no-such-ship__');
            await expect(page.locator('.toast.visible')).toHaveText(message);
            await expect.poll(() => hashNow(page)).toBe('#ships');
            await expect(shipDialog(page)).toHaveCount(0);
            await expect(page.locator('#ships-grid .ship-name-btn').first()).toBeVisible();
            expect(errors).toEqual([]);
        });
    }

    test('있는 함선 번호는 알림 없이 상세 창을 연다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships?ship=avenger-titan');
        await expect(shipDialog(page)).toBeVisible();
        await expect.poll(() => hashNow(page)).toContain('ship=avenger-titan');
        await expect(page.locator('.toast.visible')).toHaveCount(0);
    });
});

test.describe('함선 상세: 닫은 뒤에도 앞으로 가기로 다시 열린다', () => {
    test('Esc 로 닫고 앞으로 → 같은 함선 상세, 제목에 함선 이름', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await mockApi(page);
        await gotoSection(page, '#about');
        await page.evaluate(() => { window.location.hash = '#ships?q=cutlass&view=cards'; });
        const name = page.locator('#ships-grid .ship-name-btn').first();
        await expect(name).toBeVisible();
        const listHash = await hashNow(page);
        const shipName = (await name.textContent()).trim();
        await name.click();
        await expect(shipDialog(page)).toBeVisible();
        await expect.poll(() => hashNow(page)).toContain('ship=');
        const shipHash = await hashNow(page);
        await expect(page).toHaveTitle(`${shipName} | 함선DB | ${BASE_TITLE}`);

        await page.keyboard.press('Escape');
        await expect(shipDialog(page)).toHaveCount(0);
        await expect.poll(() => hashNow(page)).toBe(listHash);
        await expect(page).toHaveTitle(`함선DB | ${BASE_TITLE}`);
        await expect(name).toBeFocused();

        await page.goForward();
        await expect(shipDialog(page)).toBeVisible();
        await expect.poll(() => hashNow(page)).toBe(shipHash);
        await expect(page).toHaveTitle(`${shipName} | 함선DB | ${BASE_TITLE}`);

        // 닫기 단추로 닫아도 같다. 그 뒤 '뒤로' 한 번이면 이전 화면이다.
        await page.locator('#global-modal .modal-close').click();
        await expect(shipDialog(page)).toHaveCount(0);
        await expect.poll(() => hashNow(page)).toBe(listHash);
        await page.goBack();
        await expect.poll(() => hashNow(page)).toBe('#about');
        await expect(page).toHaveTitle(`소개 | ${BASE_TITLE}`);
        expect(errors).toEqual([]);
    });

    test('창 안에서 다른 화면으로 넘어갈 때는 기록을 물러나지 않는다(뒤로 한 번에 함선DB)', async ({ page }) => {
        await mockApi(page);
        await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
        await gotoSection(page, '#ships?view=cards&q=asgard');
        await page.locator('#ships-grid .ship-name-btn').first().click();
        await page.locator('#global-modal.active [data-volt-open="loadout"]').click();
        await expect(page).toHaveURL(/#loadout$/);
        await expect(page).toHaveTitle(/^함선 로드아웃 \| VOLT/);
        await page.goBack();
        await expect(page.locator('#ships')).toHaveClass(/active/);
        await expect(shipDialog(page)).toHaveCount(0);
        await expect(page).toHaveTitle(`함선DB | ${BASE_TITLE}`);
    });

    test('영어 제목', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '?lang=en#ships?q=cutlass&view=cards');
        const name = page.locator('#ships-grid .ship-name-btn').first();
        const shipName = (await name.textContent()).trim();
        await name.click();
        await expect(shipDialog(page)).toBeVisible();
        await expect.poll(() => page.title()).toMatch(new RegExp(`^${shipName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\| Ship DB \\| VOLT`));
    });
});

test.describe('휴대폰 메뉴 (390px)', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('언어를 고르면 메뉴가 닫히고 바뀐 화면이 보인다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#faq');
        const menu = page.locator('#mobileMenu');
        await page.locator('#hamburger').click();
        await expect(menu).toHaveClass(/active/);
        await menu.locator('[data-set-lang="en"]').click();
        await expect(menu).not.toHaveClass(/active/);
        await expect(menu).toHaveAttribute('aria-hidden', 'true');
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(page.locator('#hamburger')).toBeFocused();
        await expect(page.locator('#hamburger')).toHaveAttribute('aria-expanded', 'false');
        expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
        // 메뉴가 쓴 뒤로 가기 칸이 남지 않는다: 다시 열고 '뒤로'를 누르면 메뉴만 닫힌다.
        await page.locator('#hamburger').click();
        await menu.locator('[data-set-lang="ko"]').click();
        await expect(menu).not.toHaveClass(/active/);
        await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
        await expect(page.locator('#faq')).toHaveClass(/active/);
    });

    test('현재 화면은 aria-current 와 눈에 보이는 표시(배경 · 왼쪽 막대)를 함께 갖는다', async ({ page }) => {
        await mockApi(page, { fleet: true });
        for (const [hash, section] of [['#ships', 'ships'], ['#notices', 'notices'], ['#routes?tab=tour', 'routes'], ['#missions?tab=hauling', 'hauling']]) {
            await gotoSection(page, hash);
            await page.locator('#hamburger').click();
            const menu = page.locator('#mobileMenu');
            await expect(menu).toHaveClass(/active/);
            const current = menu.locator('a[aria-current="page"]');
            await expect(current).toHaveCount(1);
            await expect(current).toHaveAttribute('data-section', section);
            const look = await current.evaluate((node) => {
                const other = [...node.closest('nav').querySelectorAll('.mobile-menu-group a')].find((link) => !link.hasAttribute('aria-current'));
                const bar = getComputedStyle(node, '::before');
                return { background: getComputedStyle(node).backgroundColor, otherBackground: getComputedStyle(other).backgroundColor, barWidth: parseFloat(bar.width), barColor: bar.backgroundColor };
            });
            expect(look.background).not.toBe(look.otherBackground);
            expect(look.barWidth).toBeGreaterThanOrEqual(3);
            expect(look.barColor).not.toBe('rgba(0, 0, 0, 0)');
            await page.keyboard.press('Escape');
            await expect(menu).not.toHaveClass(/active/);
        }
    });
});
