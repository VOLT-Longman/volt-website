const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection } = require('./helpers');

// 상단 내비게이션 정보 구조(design system v2, docs/design-system.md 4장).
// 함대 / 함선 / 무역 / 활동 묶음 + 지도 · VOLT AI 바로 가기. 모든 화면이 메뉴에서 열리고,
// 현재 화면과 그 묶음이 함께 표시되며, 묶음 메뉴는 키보드와 스크린 리더로 쓸 수 있어야 한다.
const GROUPS = {
    fleet: ['about', 'notices', 'schedule', /* wave2b:roster */ 'fleet-ships', 'leadership', 'timeline', 'policy', 'partner-fleets', 'streamers', 'gallery', 'faq', /* wave1:links */ 'links', 'comms'],
    ships: ['ships', 'loadout', /* wave2b:builds */ 'builds', 'gear', /* wave2a:patch-changes */ 'patch'],
    trade: ['trade-planner', 'routes', 'market', 'hub', 'guide'],
    work: ['missions', 'mining', 'fabricator', 'hauling'],
};
const DIRECT = ['starmap', 'ai'];
const ALL_SECTIONS = [...Object.values(GROUPS).flat(), ...DIRECT];
// 주소에 화면 값이 붙는 화면
const HASH = { hauling: '#missions?tab=hauling' };

async function openDesktop(page, hash = '') {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, { fleet: true });
    await gotoSection(page, hash);
}

test('데스크톱: 모든 화면이 묶음 메뉴에서 열리고, 화면과 묶음이 함께 표시된다', async ({ page }) => {
    test.setTimeout(120000);
    await openDesktop(page);
    await expect(page.locator('.nav-links .nav-group-toggle')).toHaveText(['함대', '함선', '무역', '활동']);

    for (const [group, sections] of Object.entries(GROUPS)) {
        const toggle = page.locator(`#nav-${group}-toggle`);
        const panel = page.locator(`#nav-${group}-menu`);
        await expect(panel.locator('a[data-section]')).toHaveCount(sections.length);
        for (const section of sections) {
            await toggle.click();
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            await expect(panel).toBeVisible();
            const link = panel.locator(`a[data-section="${section}"]`);
            await link.click();
            await expect(panel).toBeHidden();
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            await expect(page.locator(`section#${section}`)).toHaveClass(/active/);
            await expect(page).toHaveURL(new RegExp(`${(HASH[section] || `#${section}`).replace(/[?]/g, '\\?')}$`));
            // 현재 화면: 링크는 aria-current="page", 묶음 버튼은 aria-current="true" + nav-active
            await expect(link).toHaveAttribute('aria-current', 'page');
            await expect(toggle).toHaveClass(/nav-active/);
            await expect(toggle).toHaveAttribute('aria-current', 'true');
            // 다른 묶음은 표시되지 않는다
            await expect(page.locator('.nav-links .nav-group-toggle.nav-active')).toHaveCount(1);
            await expect(page.locator('.nav-links a[aria-current="page"]')).toHaveCount(1);
        }
    }
    for (const section of DIRECT) {
        const link = page.locator(`.nav-links > li > a[data-section="${section}"]`);
        await link.click();
        await expect(page.locator(`section#${section}`)).toHaveClass(/active/);
        await expect(link).toHaveAttribute('aria-current', 'page');
        await expect(page.locator('.nav-links .nav-group-toggle.nav-active')).toHaveCount(0);
    }
});

test('딥링크로 들어와도 화면과 묶음이 표시된다 (#loadout, #routes?tab=tour, #comms)', async ({ page }) => {
    await openDesktop(page, '#loadout');
    await expect(page.locator('#nav-ships-toggle')).toHaveClass(/nav-active/);
    await expect(page.locator('#nav-ships-menu a[href="#loadout"]')).toHaveAttribute('aria-current', 'page');
    // 현재 위치는 색만으로 알리지 않는다: 묶음 버튼 아래 막대가 그려진다.
    const bar = await page.locator('#nav-ships-toggle').evaluate((node) => {
        const style = getComputedStyle(node, '::before');
        return { content: style.content, height: parseFloat(style.height) };
    });
    expect(bar.content).not.toBe('none');
    expect(bar.height).toBeGreaterThanOrEqual(2);

    await page.evaluate(() => { location.hash = 'routes?tab=tour'; });
    await expect(page.locator('#nav-trade-toggle')).toHaveClass(/nav-active/);
    await expect(page.locator('#nav-ships-toggle')).not.toHaveClass(/nav-active/);

    await page.evaluate(() => { location.hash = 'comms'; });
    await expect(page.locator('#nav-fleet-toggle')).toHaveClass(/nav-active/);
    await expect(page.locator('#nav-trade-toggle')).not.toHaveClass(/nav-active/);
});

test('묶음 메뉴는 키보드로 쓸 수 있다 (화살표 · Home/End · Esc · Tab · 옆 묶음)', async ({ page }) => {
    await openDesktop(page);
    const toggle = page.locator('#nav-ships-toggle');
    const panel = page.locator('#nav-ships-menu');
    const links = panel.locator('a');
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('href') || document.activeElement?.id || '');

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await focused()).toBe('nav-ships-toggle');   // 여는 것만으로 초점을 옮기지 않는다
    await page.keyboard.press('Enter');
    await expect(panel).toBeHidden();

    await page.keyboard.press('ArrowDown');
    await expect(panel).toBeVisible();
    await expect(links.nth(0)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(links.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(links.last()).toBeFocused(); // wave2a:patch-changes — 묶음의 마지막 링크(패치 변경 사항)
    await page.keyboard.press('ArrowDown');
    await expect(links.nth(0)).toBeFocused();   // 끝에서 처음으로
    await page.keyboard.press('ArrowUp');
    await expect(links.last()).toBeFocused(); // wave2a:patch-changes — 묶음의 마지막 링크(패치 변경 사항)
    await page.keyboard.press('Home');
    await expect(links.nth(0)).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(toggle).toBeFocused();

    // 열린 채로 → 를 누르면 옆 묶음이 열린다 (한 번에 하나만 열림)
    await page.keyboard.press('ArrowUp');
    await expect(links.last()).toBeFocused(); // wave2a:patch-changes — 묶음의 마지막 링크(패치 변경 사항)
    await toggle.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#nav-trade-toggle')).toBeFocused();
    await expect(page.locator('#nav-trade-menu')).toBeVisible();
    await expect(panel).toBeHidden();
    await expect(page.locator('.nav-links .nav-group-toggle[aria-expanded="true"]')).toHaveCount(1);

    // Tab 으로 패널을 지나가면 닫힌다
    for (let step = 0; step < 6; step++) await page.keyboard.press('Tab');
    await expect(page.locator('#nav-trade-menu')).toBeHidden();
    await expect(page.locator('#nav-work-toggle')).toBeFocused();

    // 링크에서 Enter = 이동
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('section#mining')).toHaveClass(/active/);
    await expect(page.locator('#nav-work-menu')).toBeHidden();
});

test('묶음 메뉴: 바깥을 누르면 닫히고, 다른 묶음을 열면 앞의 것이 닫힌다', async ({ page }) => {
    await openDesktop(page, '#about');
    await page.locator('#nav-fleet-toggle').click();
    await expect(page.locator('#nav-fleet-menu')).toBeVisible();
    await page.locator('#nav-work-toggle').click();
    await expect(page.locator('#nav-fleet-menu')).toBeHidden();
    await expect(page.locator('#nav-work-menu')).toBeVisible();
    // 메뉴가 열려 있는 동안은 화면 위에 어두운 가림막이 있다. 그 위(본문 자리)를 누른다.
    await page.mouse.click(720, 640);
    await expect(page.locator('#nav-work-menu')).toBeHidden();
    await expect(page.locator('body')).not.toHaveClass(/nav-menu-open/);
});

test('묶음 메뉴 구조: 버튼이 패널을 가리키고, 패널은 이름 있는 링크 목록이다 (axe 포함)', async ({ page }) => {
    await openDesktop(page, '#market');
    for (const group of Object.keys(GROUPS)) {
        const toggle = page.locator(`#nav-${group}-toggle`);
        await expect(toggle).toHaveAttribute('aria-controls', `nav-${group}-menu`);
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        // role=menu 를 쓰지 않는다: 링크는 링크로 읽혀야 한다.
        await expect(page.locator(`#nav-${group}-menu [role="menu"], #nav-${group}-menu [role="menuitem"]`)).toHaveCount(0);
    }
    await page.locator('#nav-trade-toggle').click();
    await expect(page.getByRole('list', { name: '무역' }).getByRole('link')).toHaveText(['무역플래너', '무역 경로', '시세', '무역허브', '무역가이드']);
    // 줄 전체가 누를 자리이고 44px 이상이다.
    const rows = await page.locator('#nav-trade-menu li').evaluateAll((items) => items.map((item) => {
        const row = item.getBoundingClientRect();
        const hit = getComputedStyle(item.querySelector('a'), '::after');
        return { height: row.height, hitInset: hit.inset, hitPosition: hit.position };
    }));
    for (const row of rows) {
        expect(row.height).toBeGreaterThanOrEqual(44);
        expect(row.hitPosition).toBe('absolute');
        expect(row.hitInset).toBe('0px');
    }
    const results = await new AxeBuilder({ page }).include('#nav').analyze();
    expect(results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact)).map((violation) => violation.id)).toEqual([]);
});

for (const lang of ['ko', 'en']) {
    test(`상단 바는 1201px 에서도 한 줄에 들어간다 (${lang}, 로그인 상태)`, async ({ page }) => {
        await page.setViewportSize({ width: 1201, height: 800 });
        await mockApi(page, { fleet: true });
        await gotoSection(page, `?lang=${lang}`);
        await expect(page.locator('#volt-auth-desktop .volt-auth-user')).toBeVisible();
        const box = await page.locator('.nav-container').evaluate((node) => ({
            overflow: node.scrollWidth - node.clientWidth,
            tops: [...node.querySelectorAll('.nav-links > li')].filter((item) => item.offsetWidth).map((item) => Math.round(item.getBoundingClientRect().top + item.getBoundingClientRect().height / 2)),
            right: Math.round(node.querySelector('.nav-join-cta').getBoundingClientRect().right),
        }));
        expect(box.overflow).toBeLessThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(1201);
        expect(Math.max(...box.tops) - Math.min(...box.tops)).toBeLessThanOrEqual(2);   // 줄바꿈 없음
        if (lang === 'en') await expect(page.locator('.nav-links .nav-group-toggle')).toHaveText(['Fleet', 'Ships', 'Trade', 'Activities']);
    });
}

test('휴대폰 메뉴: 묶음별 목록에 모든 화면이 한 번씩 있고, 줄은 크고 잘리지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#loadout');
    await page.locator('#hamburger').click();
    const menu = page.locator('#mobileMenu');
    await expect(menu).toHaveClass(/active/);

    const sections = await menu.locator('.mobile-menu-group a[data-section]').evaluateAll((links) => links.map((link) => link.dataset.section));
    expect([...sections].sort()).toEqual([...ALL_SECTIONS].sort());   // 빠진 화면도, 두 번 나온 화면도 없다
    await expect(menu.locator('a[data-section="join"]')).toHaveCount(1);

    // 묶음마다 제목(h2)이 목록의 이름이다.
    await expect(menu.locator('.mobile-menu-group-label')).toHaveText(['함대', '함선', '무역', '활동', '지도', '함대 더 알아보기']);
    await expect(menu.getByRole('list', { name: '활동' }).getByRole('link')).toHaveText(['임무', '채광', '수익 분배', '제작', '운송 계약']);

    // 현재 화면
    await expect(menu.locator('a[data-section="loadout"]')).toHaveAttribute('aria-current', 'page');
    await expect(menu.locator('a[aria-current="page"]')).toHaveCount(1);

    // 줄: 한 칸짜리 목록, 48px 이상, 글자가 잘리지 않음, 옆으로 밀리지 않음
    await expect.poll(() => menu.locator('.mobile-menu-scroll').evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    const rows = await menu.locator('.mobile-menu-group a').evaluateAll((links) => links.map((link) => {
        const rect = link.getBoundingClientRect();
        return { left: Math.round(rect.left), width: Math.round(rect.width), height: rect.height, clipped: link.scrollWidth > link.clientWidth + 1 };
    }));
    expect(new Set(rows.map((row) => row.left)).size).toBe(1);
    expect(new Set(rows.map((row) => row.width)).size).toBe(1);
    for (const row of rows) {
        expect(row.height).toBeGreaterThanOrEqual(48);
        expect(row.clipped).toBe(false);
    }

    const results = await new AxeBuilder({ page }).include('#mobileMenu').analyze();
    expect(results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact)).map((violation) => violation.id)).toEqual([]);

    // 운송 계약(주소에 화면 값이 붙는 화면)도 메뉴에서 열린다.
    const hauling = menu.locator('a[data-section="hauling"]');
    await hauling.scrollIntoViewIfNeeded();
    await hauling.click();
    await expect(menu).not.toHaveClass(/active/);
    await expect(page.locator('section#hauling')).toHaveClass(/active/);
    await expect(page).toHaveURL(/#missions\?tab=hauling$/);
});

test('휴대폰 메뉴: 영어에서도 줄이 잘리지 않고 Esc 로 닫으면 메뉴 버튼으로 돌아간다', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await mockApi(page, { fleet: true });
    await gotoSection(page, '?lang=en');
    await page.locator('#hamburger').click();
    const menu = page.locator('#mobileMenu');
    await expect(menu).toHaveClass(/active/);
    await expect(menu.locator('.mobile-menu-group-label')).toHaveText(['Fleet', 'Ships', 'Trade', 'Activities', 'Map', 'More about the fleet']);
    const clipped = await menu.locator('.mobile-menu-group a, .mobile-menu-actions :is(a, button)').evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent.trim()));
    expect(clipped).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveClass(/active/);
    await expect(page.locator('#hamburger')).toBeFocused();
});
