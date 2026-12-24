const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, openShipFilters, SHIPS_CARDS } = require('./helpers');

// 닫힘 · 불러오기 움직임(디자인 묶음 6).
// 창 · 메뉴 · 시트는 닫히는 모습이 잠깐 남는다. 그동안에도
//   1) 초점은 닫는 순간에 연 단추로 돌아가고,
//   2) 닫히는 요소는 누름도 초점도 받지 않으며(inert · pointer-events: none),
//   3) 모습이 끝나면 화면에서 사라진다.
// '움직임 줄이기' 설정에서는 닫는 그 순간에 사라진다.
const MOBILE = { width: 375, height: 812 };

// Esc 를 누르고 같은 evaluate 안에서 바로 상태를 읽는다(왕복 시간에 닫힘 모션이 끝나 버리지 않게).
const escapeAndRead = async (page, read) => {
    await page.evaluate(() => { window.__pressEscape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    return page.evaluate(read);
};

async function openShipModal(page) {
    await gotoSection(page, SHIPS_CARDS);
    const trigger = page.locator('#ships-grid .ship-name-btn').first();
    await expect(trigger).toBeVisible({ timeout: 20000 });
    await trigger.click();
    await expect(page.locator('#global-modal.active .modal-card')).toBeVisible();
    return trigger;
}

test.describe('닫힘 움직임', () => {
    test.beforeEach(async ({ page }) => { await mockApi(page, { fleet: true }); });

    test('함선 상세 창: Esc 를 누르면 초점이 바로 돌아가고, 닫히는 동안 눌리지 않으며, 끝나면 내용이 비워진다', async ({ page }) => {
        const trigger = await openShipModal(page);
        const during = await escapeAndRead(page, () => {
            window.__pressEscape();
            const modal = document.getElementById('global-modal');
            return {
                active: modal.classList.contains('active'), hidden: modal.getAttribute('aria-hidden'), inert: modal.inert,
                pointer: getComputedStyle(modal).pointerEvents, bodyLock: document.body.style.overflow,
                focusOnTrigger: document.activeElement?.classList.contains('ship-name-btn'),
                // 닫히는 모습을 내려면 내용이 아직 남아 있어야 한다.
                cardStillThere: Boolean(modal.querySelector('.modal-card')),
            };
        });
        expect(during).toEqual({ active: false, hidden: 'true', inert: true, pointer: 'none', bodyLock: '', focusOnTrigger: true, cardStillThere: true });
        await expect(trigger).toBeFocused();
        await expect(page.locator('#global-modal .modal-card')).toHaveCount(0);
        await expect(page.locator('#global-modal')).toBeHidden();
        expect(await page.locator('#global-modal').evaluate((modal) => modal.inert)).toBe(false);
    });

    test('함선 상세 창: 닫히는 중에 다른 함선을 열면 바로 새 창이 뜨고 늦은 정리가 그 창을 비우지 않는다', async ({ page }) => {
        await openShipModal(page);
        await page.evaluate(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            document.querySelectorAll('#ships-grid .ship-name-btn')[1].click();
        });
        await page.waitForTimeout(400);
        await expect(page.locator('#global-modal.active .modal-card')).toHaveCount(1);
        await expect(page.locator('#global-modal.active .modal-title')).toBeVisible();
        expect(await page.locator('#global-modal').evaluate((modal) => modal.inert)).toBe(false);
        await expect(page.locator('#global-modal .modal-close')).toBeFocused();
    });

    test('움직임 줄이기: 함선 상세 창은 Esc 를 누른 그 순간에 비워진다', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openShipModal(page);
        const after = await escapeAndRead(page, () => {
            window.__pressEscape();
            const modal = document.getElementById('global-modal');
            return { cards: modal.querySelectorAll('.modal-card').length, inert: modal.inert, focusOnTrigger: document.activeElement?.classList.contains('ship-name-btn') };
        });
        expect(after).toEqual({ cards: 0, inert: false, focusOnTrigger: true });
        await expect(page.locator('#global-modal')).toBeHidden();
    });

    test('묶음 메뉴: Esc 로 닫으면 초점이 단추로 돌아가고 패널은 눌리지 않다가 사라진다. 다른 묶음으로 옮기면 앞 패널은 바로 사라진다', async ({ page }) => {
        await gotoSection(page, '');
        const toggles = page.locator('.nav-links .nav-group-toggle');
        const first = toggles.nth(0);
        const panel = page.locator('.nav-links .nav-group').nth(0).locator('.nav-panel');
        await first.click();
        await expect(panel).toBeVisible();
        expect(await panel.evaluate((node) => node.inert)).toBe(false);
        await panel.locator('a[href]').first().focus();
        await page.keyboard.press('Escape');
        await expect(first).toBeFocused();
        await expect(first).toHaveAttribute('aria-expanded', 'false');
        expect(await panel.evaluate((node) => ({ inert: node.inert, pointer: getComputedStyle(node).pointerEvents }))).toEqual({ inert: true, pointer: 'none' });
        await expect(panel).toBeHidden();

        // 메뉴에서 메뉴로: 앞 패널의 닫힘 모션은 생략한다(두 패널이 겹쳐 보이지 않게).
        await first.click();
        await expect(panel).toBeVisible();
        await page.waitForTimeout(300);
        const swapped = await page.evaluate(() => {
            const groups = [...document.querySelectorAll('.nav-links .nav-group')];
            groups[1].querySelector('.nav-group-toggle').click();
            return { firstDisplay: getComputedStyle(groups[0].querySelector('.nav-panel')).display, secondOpen: groups[1].querySelector('.nav-panel').classList.contains('active') };
        });
        expect(swapped).toEqual({ firstDisplay: 'none', secondOpen: true });
    });

    test('움직임 줄이기: 묶음 메뉴는 닫는 그 순간에 사라진다', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await gotoSection(page, '');
        const first = page.locator('.nav-links .nav-group-toggle').first();
        await first.click();
        await expect(page.locator('.nav-links .nav-panel.active')).toBeVisible();
        const display = await page.evaluate(() => {
            const group = document.querySelector('.nav-links .nav-group');
            group.querySelector('.nav-group-toggle').click();
            return getComputedStyle(group.querySelector('.nav-panel')).display;
        });
        expect(display).toBe('none');
    });

    test('검색 창: Esc 로 닫으면 초점이 검색 단추로 돌아가고 창은 눌리지 않다가 사라진다', async ({ page }) => {
        await gotoSection(page, '');
        const trigger = page.locator('#search-toggle');
        await trigger.click();
        const overlay = page.locator('#search-overlay');
        await expect(overlay).toBeVisible();
        await expect(page.locator('#global-search-input')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        expect(await overlay.evaluate((node) => ({ inert: node.inert, pointer: getComputedStyle(node).pointerEvents, hidden: node.getAttribute('aria-hidden') }))).toEqual({ inert: true, pointer: 'none', hidden: 'true' });
        await expect(overlay).toBeHidden();
        // 다시 열면 inert 가 풀려 입력할 수 있다.
        await trigger.click();
        await expect(page.locator('#global-search-input')).toBeFocused();
        expect(await overlay.evaluate((node) => node.inert)).toBe(false);
    });

    test('휴대폰 메뉴: 닫으면 초점이 메뉴 단추로 돌아가고, 닫힌 메뉴는 보이지 않으며 화면을 옆으로 넓히지 않는다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true });
        const page = await context.newPage();
        await mockApi(page, { fleet: true });
        await gotoSection(page, '');
        const menu = page.locator('#mobileMenu');
        await expect(menu).toBeHidden();
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(await overflow()).toBeLessThanOrEqual(0);
        await page.locator('#hamburger').click();
        await expect(menu).toBeVisible();
        await expect(page.locator('#mobileMenuClose')).toBeFocused();
        // 다 열린 메뉴는 transform 이 없다(안쪽 고정 요소의 기준이 바뀌지 않는다).
        await expect.poll(() => menu.evaluate((node) => getComputedStyle(node).transform)).toBe('none');
        await page.locator('#mobileMenuClose').click();
        await expect(page.locator('#hamburger')).toBeFocused();
        expect(await menu.evaluate((node) => node.inert)).toBe(true);
        await expect(menu).toBeHidden();
        expect(await overflow()).toBeLessThanOrEqual(0);
        await context.close();
    });

    test('휴대폰 필터 창: 닫으면 초점 · 스크롤 잠금이 바로 풀리고, 내려가는 동안 눌리지 않으며, 끝나면 사라진다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true });
        const page = await context.newPage();
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#ships');
        await expect(page.locator('#ship-advanced-toggle')).toBeVisible({ timeout: 20000 });
        await openShipFilters(page);
        await expect(page.locator('.v-sheet-backdrop')).toHaveCount(1);
        const during = await page.evaluate(() => {
            document.getElementById('ship-filter-apply').click();
            const panel = document.getElementById('ship-filter-panel');
            const shade = document.querySelector('.v-sheet-backdrop');
            return {
                closing: panel.hasAttribute('data-closing'), inert: panel.inert, pointer: getComputedStyle(panel).pointerEvents,
                shadePointer: shade ? getComputedStyle(shade).pointerEvents : 'gone', bodyLock: document.body.classList.contains('v-sheet-open'),
                expanded: document.getElementById('ship-advanced-toggle').getAttribute('aria-expanded'), focus: document.activeElement?.id,
            };
        });
        expect(during).toEqual({ closing: true, inert: true, pointer: 'none', shadePointer: 'none', bodyLock: false, expanded: 'false', focus: 'ship-advanced-toggle' });
        await expect(page.locator('#ship-filter-panel[data-open]')).toHaveCount(0);
        await expect(page.locator('#ship-filter-panel')).toBeHidden();
        await expect(page.locator('.v-sheet-backdrop')).toHaveCount(0);
        expect(await page.locator('#ship-filter-panel').evaluate((node) => node.inert)).toBe(false);

        // 내려가는 중에 다시 열면 바로 열린 상태가 된다(가림막은 하나).
        await openShipFilters(page);
        await page.evaluate(() => {
            document.getElementById('ship-filter-apply').click();
            document.getElementById('ship-advanced-toggle').click();
        });
        await page.waitForTimeout(400);
        const reopened = page.locator('#ship-filter-panel[data-open]:not([data-closing])');
        await expect(reopened).toBeVisible();
        expect(await reopened.evaluate((node) => node.inert)).toBe(false);
        await expect(page.locator('.v-sheet-backdrop')).toHaveCount(1);
        await context.close();
    });

    test('움직임 줄이기: 휴대폰 필터 창은 닫는 그 순간에 사라진다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
        const page = await context.newPage();
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#ships');
        await expect(page.locator('#ship-advanced-toggle')).toBeVisible({ timeout: 20000 });
        await openShipFilters(page);
        const after = await page.evaluate(() => {
            document.getElementById('ship-filter-apply').click();
            const panel = document.getElementById('ship-filter-panel');
            return { open: panel.hasAttribute('data-open'), closing: panel.hasAttribute('data-closing'), inert: panel.inert, shades: document.querySelectorAll('.v-sheet-backdrop').length, focus: document.activeElement?.id };
        });
        expect(after).toEqual({ open: false, closing: false, inert: false, shades: 0, focus: 'ship-advanced-toggle' });
        await context.close();
    });
});

test.describe('FAQ 펼침 · 접힘', () => {
    test.beforeEach(async ({ page }) => { await mockApi(page); });

    test('펼치면 답이 보이고, 접으면 답은 바로 초점 · 누름을 받지 않다가 사라진다', async ({ page }) => {
        await gotoSection(page, '#faq');
        const question = page.locator('.faq-question').first();
        const answer = page.locator('.faq-answer').first();
        await expect(answer).toBeHidden();
        await question.click();
        await expect(question).toHaveAttribute('aria-expanded', 'true');
        await expect(answer).toBeVisible();
        // 다 펼쳐지면 글이 잘리지 않는다.
        await expect.poll(() => answer.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
        expect(await answer.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(40);
        const during = await page.evaluate(() => {
            const button = document.querySelector('.faq-question');
            button.click();
            const node = button.nextElementSibling;
            return { expanded: button.getAttribute('aria-expanded'), hidden: node.hidden, inert: node.inert };
        });
        expect(during).toEqual({ expanded: 'false', hidden: true, inert: true });
        await expect(answer).toBeHidden();
        // 다른 질문을 열면 앞 질문은 접힌다(한 번에 하나).
        await question.click();
        await page.locator('.faq-question').nth(1).click();
        await expect(question).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('.faq-answer').nth(1)).toBeVisible();
        await expect(answer).toBeHidden();
    });

    test('움직임 줄이기: 접는 그 순간에 답이 사라진다', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await gotoSection(page, '#faq');
        await page.locator('.faq-question').first().click();
        await expect(page.locator('.faq-answer').first()).toBeVisible();
        const display = await page.evaluate(() => {
            const button = document.querySelector('.faq-question');
            button.click();
            return getComputedStyle(button.nextElementSibling).display;
        });
        expect(display).toBe('none');
    });
});

test.describe('불러오는 중 자리표시', () => {
    test('도구 파일이 늦으면 화면 모양의 자리표시가 150ms 뒤에 나타나고, 안내 글자는 화면 낭독용으로 남는다', async ({ page }) => {
        await mockApi(page, { fleet: true });
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await page.route(/\/js\/routes\.js\?/, async (route) => { await held; await route.fallback(); });
        await page.goto('/#routes', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        const status = page.locator('#routes-app > p[role="status"]');
        await expect(status).toHaveText('불러오는 중…');
        await expect(status).toHaveAttribute('data-slow', '');
        // 자리표시는 투명도 0 에서 밝아진다: 보이기 시작한 뒤에 잰다.
        await expect.poll(() => page.locator('#routes-app').evaluate((mount) => Number(getComputedStyle(mount, '::after').opacity))).toBeGreaterThan(0);
        const shape = await page.locator('#routes-app').evaluate((mount) => {
            const bar = getComputedStyle(mount, '::before');
            const rows = getComputedStyle(mount, '::after');
            const text = mount.querySelector('p').getBoundingClientRect();
            return { noBar: bar.display === 'none', rows: parseFloat(rows.height), rowsShown: Number(rows.opacity) > 0, textWidth: text.width, mountHeight: mount.getBoundingClientRect().height, viewport: window.innerHeight };
        });
        // 무역 경로는 탭 줄이 이미 화면에 있어 도구 줄 자리표시는 두지 않는다.
        expect(shape.noBar).toBe(true);
        expect(shape.rowsShown).toBe(true);
        // 무역 경로는 입력 칸 패널 모양(form)이다.
        await expect(status).toHaveAttribute('data-wait', 'form');
        expect(shape.rows).toBe(340);
        expect(shape.textWidth).toBeLessThanOrEqual(1);
        // 받은 뒤의 화면과 같은 자리(.helper-app 의 min-height)를 잡아 두어 아래쪽이 밀리지 않는다.
        expect(shape.mountHeight).toBeGreaterThanOrEqual(shape.viewport);
        release();
        await expect(page.locator('#routes-app > p[role="status"][data-slow]')).toHaveCount(0, { timeout: 20000 });
        await expect.poll(() => page.locator('#routes-app').evaluate((mount) => getComputedStyle(mount, '::after').content)).toBe('none');
    });

    test('움직임 줄이기: 자리표시는 깜빡이지 않고 멈춰 있다', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await mockApi(page, { fleet: true });
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await page.route(/\/js\/ships\.js\?/, async (route) => { await held; await route.fallback(); });
        await page.goto('/#ships', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        const notice = page.locator('#ships .tool-load-notice');
        await expect(notice.locator('p[role="status"][data-wait="cards"]')).toHaveAttribute('data-slow', '');
        const rows = await notice.evaluate((node) => { const style = getComputedStyle(node, '::after'); return { animation: style.animationName, opacity: style.opacity, height: style.height }; });
        expect(rows).toEqual({ animation: 'none', opacity: '1', height: '448px' });
        release();
        await expect(page.locator('#ships .tool-load-notice')).toHaveCount(0, { timeout: 20000 });
    });
});

test('도구가 자료를 받는 동안 띄우는 안내 문장은 자리표시에 가려지지 않고 글자로 보인다', async ({ page }) => {
    await mockApi(page, { fleet: true });
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    // 화면 파일은 바로 오고 자료(JSON)만 늦는다: 이때 mount 에는 도구가 쓴 role=status 한 줄만 있다.
    await page.route(/\/data\/.*\.json(\?|$)/, async (route) => { await held; await route.fallback(); });
    await page.goto('/#mining', { waitUntil: 'domcontentloaded' });
    const status = page.locator('#mining-app > p[role="status"]:not([data-wait])');
    await expect(status).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(300);
    const shown = await page.locator('#mining-app').evaluate((mount) => {
        const line = mount.querySelector('p[role="status"]');
        const box = line.getBoundingClientRect();
        return { clip: getComputedStyle(line).clipPath, wide: box.width > 100, tall: box.height > 10, skeleton: getComputedStyle(mount, '::after').content };
    });
    expect(shown).toEqual({ clip: 'none', wide: true, tall: true, skeleton: 'none' });
    release();
});

test('움직임 줄이기: 휴대폰 메뉴를 열면 초점이 닫기 단추로 간다', async ({ browser }) => {
    const context = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await mockApi(page, { fleet: true });
    await gotoSection(page, '');
    await page.locator('#hamburger').click();
    await expect(page.locator('#mobileMenu')).toBeVisible();
    await expect(page.locator('#mobileMenuClose')).toBeFocused();
    await page.locator('#mobileMenuClose').click();
    await expect(page.locator('#hamburger')).toBeFocused();
    await expect(page.locator('#mobileMenu')).toBeHidden();
    await context.close();
});

test.describe('휴대폰 필터 시트(details)', () => {
    const openGearSheet = async (browser, options = {}) => {
        const context = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true, ...options });
        const page = await context.newPage();
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#gear');
        const summary = page.locator('#gear-app .gear-filters > summary');
        await expect(summary).toBeVisible({ timeout: 20000 });
        await summary.click();
        await expect(page.locator('#gear-app .gear-filters[open] [data-sheet-done]')).toBeVisible();
        return { context, page };
    };

    test('손잡이 막대가 있고, 닫으면 초점 · 스크롤 잠금이 바로 풀리며 내려간 뒤에 접힌다', async ({ browser }) => {
        const { context, page } = await openGearSheet(browser);
        const grabber = await page.locator('#gear-app .gear-filters > summary').evaluate((node) => { const style = getComputedStyle(node, '::before'); return { width: style.width, height: style.height }; });
        expect(grabber).toEqual({ width: '36px', height: '4px' });
        expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
        const during = await page.evaluate(() => {
            document.querySelector('#gear-app .gear-filters [data-sheet-done]').click();
            const sheet = document.querySelector('#gear-app .gear-filters');
            return {
                open: sheet.open, closing: sheet.hasAttribute('data-closing'), pointer: getComputedStyle(sheet).pointerEvents,
                animation: getComputedStyle(sheet).animationName, bodyLock: getComputedStyle(document.body).overflow === 'hidden',
                focusOnHead: document.activeElement === sheet.querySelector('summary'),
            };
        });
        expect(during).toEqual({ open: true, closing: true, pointer: 'none', animation: 'v-sheet-details-down', bodyLock: false, focusOnHead: true });
        await expect(page.locator('#gear-app .gear-filters')).not.toHaveAttribute('open');
        await expect(page.locator('#gear-app .gear-filters[data-closing]')).toHaveCount(0);

        // 머리를 눌러 닫아도 같은 닫힘 모습을 거친다.
        await page.locator('#gear-app .gear-filters > summary').click();
        await expect(page.locator('#gear-app .gear-filters[open] [data-sheet-done]')).toBeVisible();
        const viaHead = await page.evaluate(() => {
            const sheet = document.querySelector('#gear-app .gear-filters');
            sheet.querySelector('summary').click();
            return { open: sheet.open, closing: sheet.hasAttribute('data-closing') };
        });
        expect(viaHead).toEqual({ open: true, closing: true });
        await expect(page.locator('#gear-app .gear-filters')).not.toHaveAttribute('open');
        await context.close();
    });

    test('움직임 줄이기: 닫는 그 순간에 접힌다', async ({ browser }) => {
        const { context, page } = await openGearSheet(browser, { reducedMotion: 'reduce' });
        const after = await page.evaluate(() => {
            document.querySelector('#gear-app .gear-filters [data-sheet-done]').click();
            const sheet = document.querySelector('#gear-app .gear-filters');
            return { open: Boolean(sheet?.open), closing: Boolean(sheet?.hasAttribute('data-closing')) };
        });
        expect(after).toEqual({ open: false, closing: false });
        await context.close();
    });
});

test('상세 패널의 등장 모션은 그 항목을 처음 열 때만 붙는다(다시 그릴 때는 붙지 않는다)', async ({ page }) => {
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#gear');
    const pick = page.locator('#gear-app [data-gear-pick]').first();
    await expect(pick).toBeVisible({ timeout: 20000 });
    await pick.click();
    await expect(page.locator('#gear-app .gear-detail.is-entering')).toHaveCount(1);
    // 같은 항목을 다시 그리면(언어 전환) 표시가 없다.
    await page.evaluate(() => window.VOLT_SEARCH_RENDER(document.querySelector('#gear-app .gear-columns'), document.querySelector('#gear-app .gear-columns').innerHTML.replace(' is-entering', '')));
    await expect(page.locator('#gear-app .gear-detail')).toHaveCount(1);
    await expect(page.locator('#gear-app .gear-detail.is-entering')).toHaveCount(0);
});
