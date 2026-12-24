const { test, expect } = require('@playwright/test');
const { mockApi, mockMapTextures, gotoSection } = require('./helpers');

// 디자인 다듬기(1224): 눌림 반응 · 깨져 보이던 곳과 글자 최소 크기 · 홈 첫인상.

// 지금 실제 사이트의 손님 상태: 로그인하지 않았고 도구는 모두 열려 있다.
async function mockGuestWithOpenTools(page) {
    await mockMapTextures(page);
    await mockApi(page, { loggedIn: false, community: true });
    await page.route('**/api/tool-access', (route) => route.fulfill({ json: { community: true, helpers: true } }));
    await page.route(/\/auth\/me(?:\?.*)?$/, (route) => route.fulfill({
        json: { logged_in: false, features: { communityTools: true, communityConfigured: true, helperTools: true, gunModding: true, starmap: true, fleetConfigured: true } },
    }));
}

// 손가락 · 마우스로 누르고 있는 상태(:active)를 그대로 만든다. 놓을 때는 release() 를 부른다.
async function press(page, locator) {
    const session = await page.context().newCDPSession(page);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    await session.send('DOM.getDocument', { depth: 0 });
    const handle = await locator.elementHandle();
    await handle.evaluate((el) => { window.__pressTarget = el; });
    const target = await session.send('Runtime.evaluate', { expression: 'window.__pressTarget' });
    const { nodeId } = await session.send('DOM.requestNode', { objectId: target.result.objectId });
    await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] });
    return { release: () => session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }) };
}
const firstShown = (page, selector) => page.locator(selector).filter({ visible: true }).first();
// 목록을 받아 다시 그리는 화면: 다 그려진 뒤에 누른다(누르는 도중에 요소가 새것으로 바뀌면 눌림 상태가 사라진다).
async function openSettled(page, hash) {
    await gotoSection(page, hash);
    await page.waitForLoadState('networkidle').catch(() => {});
}
// 같은 요소가 0.4초 동안 그대로 남아 있을 때까지 기다린 뒤 돌려준다.
async function settled(page, selector) {
    const control = firstShown(page, selector);
    await expect(async () => {
        await expect(control, selector).toBeVisible();
        const token = String(Math.random());
        await control.evaluate((el, mark) => { el.dataset.settleMark = mark; }, token);
        await page.waitForTimeout(400);
        expect(await control.evaluate((el) => el.dataset.settleMark), `${selector} 가 다시 그려지는 중`).toBe(token);
    }).toPass({ timeout: 10000 });
    return control;
}

// 화면마다 실제로 보이는 조작 요소를 하나씩 골라 눌러 본다. [화면, 선택자, 눌렸을 때 scale]
const PRESSABLE = [
    ['', '#home .hero-action.btn-primary', '0.97'],
    ['', '.nav-join-cta', '0.97'],
    ['', '.nav-group-toggle', '0.97'],
    ['', '.nav-icon-button', '0.97'],
    ['', '.lang-btn:not(.lang-active)', '0.97'],
    ['', '#home .landing-card', '0.992'],
    ['#ships', '#ships .ship-planner-toggle', '0.97'],
    ['#ships', '#ships .ship-compare-toggle', '0.97'],
    ['#ships', '#ships .ship-card', '0.992'],
    ['#ships', '#ships .ship-advanced-toggle', '0.97'],
    ['#ships', '#ships .tool-view-links > a:not([aria-current="page"])', '0.97'],
    ['#ships', '#ships .v-seg > button[aria-pressed="false"]', '0.97'],
    ['#ships', '#ships .hangar-toggle-btn', '0.97'],
    ['#notices', '#notices .notice-filter-btn:not(.active)', '0.97'],
    ['#notices', '#notices .notice-card', '0.994'],
    ['#notices', '#notices .notice-group-btn[aria-selected="false"]', '0.97'],
    ['#mining', '#mining .mining-tab:not(.is-active)', '0.97'],
    ['#mining', '#mining .mining-chip:not(.is-active)', '0.97'],
    ['#market', '#market .market-tab:not(.is-active)', '0.97'],
    ['#market', '#market .market-btn', '0.97'],
    ['#gear', '#gear .gear-tab:not(.is-active)', '0.97'],
    ['#missions', '#missions .missions-toggle:not(.is-on, :disabled)', '0.97'],
    ['#missions', '#missions .missions-tab[aria-selected="false"]', '0.97'],
    ['#fabricator', '#fabricator .fab-chip:not(.is-active)', '0.97'],
    ['#fabricator', '#fabricator .fab-tab:not(.is-active)', '0.97'],
    ['#routes', '#routes .routes-btn', '0.97'],
    ['#trade-planner', '#trade-planner .uex-loc-btn', '0.97'],
    ['#starmap', '#starmap .starmap-chip', '0.97'],
    ['#starmap', '#starmap .starmap-tab[aria-pressed="false"]', '0.97'],
    ['#starmap', '#starmap .starmap-tool', '0.97'],
    ['#patch', '#patch .v-chip', '0.97'],
    ['#patch', '#patch .patch-summary-card', '0.985'],
    ['#leadership', '#leadership .leader-card', '0.992'],
];

test.describe('눌림 반응: 누르는 순간 살짝 들어간다', () => {
    const pages = [...new Set(PRESSABLE.map(([hash]) => hash))];
    for (const hash of pages) {
        test(`${hash || '홈'} 의 버튼 · 칩 · 탭 · 카드는 누르면 줄어든다`, async ({ page }) => {
            await mockGuestWithOpenTools(page);
            await openSettled(page, hash);
            for (const [, selector, scale] of PRESSABLE.filter(([entry]) => entry === hash)) {
                const control = await settled(page, selector);
                await expect(control, `${selector} 평소`).toHaveCSS('scale', 'none');
                const held = await press(page, control);
                await expect(control, `${selector} 눌림`).toHaveCSS('scale', scale);
                await held.release();
                await expect(control, `${selector} 놓음`).toHaveCSS('scale', 'none');
            }
        });
    }

    // 선택 표시는 화면마다 다르게 적혀 있다(.is-active · .is-on · aria-selected · aria-pressed · aria-current · .lang-active).
    const SELECTED_TABS = [
        ['#mining', '#mining .volt-sort-head'],
        ['#mining', '#mining .mining-tab.is-active'],
        ['#notices', '#notices .notice-group-btn[aria-selected="true"]'],
        ['#ships', '#ships .tool-view-links > a[aria-current="page"]'],
        ['#ships', '#ships .v-seg > button[aria-pressed="true"]'],
        ['#missions', '#missions .missions-tab[aria-selected="true"]'],
        ['#missions', '#missions .missions-viewswitch > .is-on'],
        ['#fabricator', '#fabricator .fab-tab.is-active'],
        ['#starmap', '#starmap .starmap-tab[aria-pressed="true"]'],
        ['', '.lang-btn.lang-active'],
    ];
    test('표 머리 정렬 버튼과 선택된 탭(화면을 바꾸는 알약)은 줄어들지 않는다', async ({ page }) => {
        test.setTimeout(60000);
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockGuestWithOpenTools(page);
        for (const hash of [...new Set(SELECTED_TABS.map(([entry]) => entry))]) {
            await gotoSection(page, hash);
            for (const [, selector] of SELECTED_TABS.filter(([entry]) => entry === hash)) {
                const control = firstShown(page, selector);
                await expect(control, selector).toBeVisible();
                const held = await press(page, control);
                await page.waitForTimeout(250);
                await expect(control, selector).toHaveCSS('scale', 'none');
                await held.release();
            }
        }
    });

    test('켜고 끄는 칩은 선택된 상태에서도 눌린다', async ({ page }) => {
        await mockGuestWithOpenTools(page);
        for (const [hash, selector] of [['#mining', '#mining .mining-chip.is-active'], ['#loadout', '#loadout .loadout-chip.is-active'], ['#notices', '#notices .notice-filter-btn.active']]) {
            await openSettled(page, hash);
            const control = await settled(page, selector);
            const held = await press(page, control);
            await expect(control, selector).toHaveCSS('scale', '0.97');
            await held.release();
        }
    });

    test('눌림은 뚝 끊기지 않고 이어진다: 줄어드는 조작 요소에는 scale 전환이 있다', async ({ page }) => {
        test.setTimeout(60000);
        const eased = (control) => control.evaluate((el) => {
            const style = getComputedStyle(el);
            const names = style.transitionProperty.split(', '), times = style.transitionDuration.split(', ');
            const at = names.findIndex((name) => name === 'scale' || name === 'all');
            return at >= 0 && parseFloat(times[at % times.length]) > 0;
        });
        await mockGuestWithOpenTools(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        for (const [hash, selector] of [...PRESSABLE, ['#hub', '#hub .hub-tool'], ['#gear', '#gear .gear-add'], ['#loadout', '#loadout .loadout-chip'], ['#loadout', '#loadout .loadout-shipcard'], ['#ships', '#ships .v-context-btn'], ['#hauling', '#hauling .hauling-rank']]) {
            if (!page.url().endsWith(hash || '/') || hash === '') await openSettled(page, hash);
            const control = firstShown(page, selector);
            await expect(control, selector).toBeVisible();
            await expect.poll(() => eased(control), { message: selector }).toBe(true);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await gotoSection(page, '');
        await expect.poll(() => eased(page.locator('.hamburger')), { message: '.hamburger' }).toBe(true);
        await openSettled(page, '#ships');
        await expect.poll(() => eased(firstShown(page, '#ships .ship-compare-toggle')), { message: '휴대폰 목록의 비교 버튼' }).toBe(true);
    });

    test('큰 카드는 가장자리 3px 안쪽을 눌러도 그 누름이 카드에 닿는다', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockGuestWithOpenTools(page);
        for (const [hash, selector] of [['', '#home .landing-card'], ['#notices', '#notices .notice-card']]) {
            await openSettled(page, hash);
            const card = await settled(page, selector);
            await card.scrollIntoViewIfNeeded();
            await expect(card).toHaveCSS('opacity', '1');
            await page.waitForTimeout(800); // 등장 모션이 끝난 뒤의 자리에서 잰다
            await page.evaluate((target) => {
                window.__clicked = null;
                document.addEventListener('click', (event) => {
                    window.__clicked = Boolean(event.target.closest(target));
                    event.preventDefault();
                    event.stopPropagation();
                }, true);
            }, selector);
            const edges = { left: (box) => [box.x + 3.5, box.y + box.height / 2], right: (box) => [box.x + box.width - 3.5, box.y + box.height / 2], bottom: (box) => [box.x + box.width / 2, box.y + box.height - 3.5] };
            for (const [edge, point] of Object.entries(edges)) {
                await page.mouse.move(4, 4);
                await page.waitForTimeout(350); // 떠오른 카드가 제자리로 돌아온 뒤
                const [x, y] = point(await card.boundingBox());
                await page.evaluate(() => { window.__clicked = null; });
                await page.mouse.move(x, y);
                await page.waitForTimeout(300);
                await page.mouse.down();
                await page.waitForTimeout(250); // 다 줄어든 상태에서 뗀다
                await page.mouse.up();
                await expect.poll(() => page.evaluate(() => window.__clicked), { message: `${selector} ${edge}` }).toBe(true);
            }
        }
    });

    test('함선 카드 안의 버튼을 누를 때는 카드까지 줄어들지 않는다', async ({ page }) => {
        await mockGuestWithOpenTools(page);
        await gotoSection(page, '#ships');
        const card = firstShown(page, '#ships .ship-card');
        const inner = card.locator('.ship-compare-toggle');
        const heldCard = await press(page, card);
        await expect(card).toHaveCSS('scale', '0.992');
        const heldInner = await press(page, inner);
        await expect(inner).toHaveCSS('scale', '0.97');
        await expect(card).toHaveCSS('scale', 'none');
        await heldInner.release();
        await heldCard.release();
    });

    test('줄 · 링크는 줄어들지 않고 바탕색으로 알리며, 움직임 줄이기 설정에서도 보인다', async ({ page }) => {
        await mockGuestWithOpenTools(page);
        for (const reducedMotion of ['no-preference', 'reduce']) {
            await page.emulateMedia({ reducedMotion });
            await gotoSection(page, '#faq');
            const row = firstShown(page, '#faq .faq-question');
            const held = await press(page, row);
            await expect(row, reducedMotion).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.08)');
            await expect(row, reducedMotion).toHaveCSS('scale', 'none');
            await held.release();
        }
        // 움직임 줄이기: 버튼은 줄어들지 않는다(기존 동작 유지).
        await gotoSection(page, '');
        const button = firstShown(page, '#home .hero-action');
        const held = await press(page, button);
        await page.waitForTimeout(200);
        await expect(button).toHaveCSS('scale', 'none');
        await held.release();
    });

    // 올려 둔 채로 눌러도(마우스) 보인다: 화면이 따로 정한 hover 바탕에 가려지지 않는다.
    test('줄 · 표 안의 이름은 마우스를 올린 채 눌러도 바탕색이 한 단계 더 밝아진다', async ({ page }) => {
        test.setTimeout(90000);
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockGuestWithOpenTools(page);
        for (const [hash, selector] of [['', '#home .landing-notice-row'], ['#starmap', '#starmap .starmap-row:not([aria-current="true"])'], ['#mining', '#mining .mining-rowbtn'], ['#ships?view=list', '#ships .ship-list .ship-name-btn']]) {
            await openSettled(page, hash);
            const row = await settled(page, selector);
            await row.scrollIntoViewIfNeeded();
            // 스크롤로 막 등장한 줄은 아직 움직이는 중이다: 멈춘 뒤에 올려야 마우스가 그 줄 위에 남는다.
            await expect(async () => {
                await page.waitForTimeout(400);
                await row.hover();
                await page.waitForTimeout(300);
                expect(await row.evaluate((el) => el.matches(':hover')), `${selector} 위에 마우스`).toBe(true);
            }).toPass({ timeout: 15000 });
            const hovered = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
            await page.mouse.down();
            await expect.poll(() => row.evaluate((el) => getComputedStyle(el).backgroundColor), { message: selector }).toMatch(/^rgba\(255, 255, 255, 0\.(08|14)\)$/);
            expect(await row.evaluate((el) => getComputedStyle(el).backgroundColor), selector).not.toBe(hovered);
            await page.mouse.move(2, 2); // 밖에서 떼어 누름이 실행되지 않게 한다
            await page.mouse.up();
        }
    });

    test('휴대폰: 청록색 네모 깜빡임이 없고, 손가락을 뗀 뒤 떠 있는 채로 남지 않는다', async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ko-KR' });
        const page = await context.newPage();
        await mockGuestWithOpenTools(page);
        await gotoSection(page, '');
        expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(false);
        // 눌림 반응은 터치 화면에서도 그대로 나온다(청록 강조만 지우고 반응을 빼먹지 않는다).
        const button = firstShown(page, '#home .hero-action');
        await expect(button).toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)');
        const held = await press(page, button);
        await expect(button).toHaveCSS('scale', '0.97');
        await held.release();
        // 손가락을 뗀 뒤에 남는 :hover 로 히어로 버튼 색이 바뀐 채 남지 않는다.
        const session = await context.newCDPSession(page);
        await session.send('DOM.enable');
        await session.send('CSS.enable');
        await session.send('DOM.getDocument', { depth: 0 });
        for (const selector of ['#home .hero-join-cta', '#home .hero-action.btn-secondary']) {
            const action = firstShown(page, selector);
            const resting = await action.evaluate((el) => getComputedStyle(el).backgroundColor);
            await action.evaluate((el) => { window.__hoverTarget = el; });
            const target = await session.send('Runtime.evaluate', { expression: 'window.__hoverTarget' });
            const { nodeId } = await session.send('DOM.requestNode', { objectId: target.result.objectId });
            await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
            await page.waitForTimeout(300);
            expect(await action.evaluate((el) => getComputedStyle(el).backgroundColor), selector).toBe(resting);
            await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
        }
        // 터치 뒤에 남는 :hover 로는 움직이지 않는다.
        const moved = await page.evaluate(() => {
            const found = [];
            for (const sheet of document.styleSheets) {
                const walk = (rules, gated) => {
                    for (const rule of rules) {
                        if (rule.media) { walk(rule.cssRules, gated || /hover:\s*hover/.test(rule.media.mediaText)); continue; }
                        if (rule.cssRules?.length && !rule.selectorText) { walk(rule.cssRules, gated); continue; }
                        if (!rule.selectorText?.includes(':hover') || gated) continue;
                        const value = rule.style.transform;
                        if (value && value !== 'none') found.push(`${rule.selectorText} { transform: ${value} }`);
                    }
                };
                walk(sheet.cssRules, false);
            }
            return found;
        });
        expect(moved).toEqual([]);
        await context.close();
    });
});

// 청록색 네모(-webkit-tap-highlight-color)를 지운 조작 요소는 반드시 스스로 눌림 반응을 보여야 한다.
// 이름 목록에 없는 요소는 브라우저 기본 강조가 남아 있으면 된다. 선택된 탭처럼 일부러 반응을 뺀 것도 기본 강조는 남는다.
const TOUCH_SCREENS = ['', '#ships', '#notices', '#mining', '#gear', '#market', '#missions', '#fabricator', '#starmap', '#routes', '#hauling', '#trade-planner', '#loadout', '#faq', '#schedule', '#hub', '#patch'];
test.describe('휴대폰: 눌러도 아무 반응이 없는 조작 요소가 없다', () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
        for (const hash of TOUCH_SCREENS) {
            if (reducedMotion === 'reduce' && !['', '#ships', '#mining', '#starmap'].includes(hash)) continue;
            test(`${hash || '홈'}${reducedMotion === 'reduce' ? ' (움직임 줄이기)' : ''}`, async ({ browser }) => {
                test.setTimeout(90000);
                const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ko-KR', reducedMotion, serviceWorkers: 'block' });
                const page = await context.newPage();
                await mockGuestWithOpenTools(page);
                await gotoSection(page, hash);
                await page.waitForLoadState('networkidle').catch(() => {});
                const session = await context.newCDPSession(page);
                const silent = [];
                const scan = async (label) => {
                    await session.send('DOM.enable');
                    await session.send('CSS.enable');
                    await session.send('DOM.getDocument', { depth: 0 });
                    // 모양이 같은(태그 + 클래스 + 선택 상태) 요소는 하나만 본다.
                    const count = await page.evaluate(() => {
                        window.__controls = [];
                        const seen = new Set();
                        for (const el of document.querySelectorAll('a[href], button:not(:disabled), summary, [role="button"], [role="tab"]')) {
                            const rect = el.getBoundingClientRect();
                            if (!rect.width || !rect.height || !el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
                            const state = ['aria-pressed', 'aria-selected', 'aria-current'].map((name) => el.getAttribute(name) || '').join('/');
                            const key = `${el.tagName.toLowerCase()}.${[...el.classList].sort().join('.') || `(${el.parentElement.className})`} ${state}`;
                            if (seen.has(key)) continue;
                            seen.add(key);
                            window.__controls.push([key, el]);
                        }
                        return window.__controls.length;
                    });
                    const look = (index) => page.evaluate((at) => {
                        const style = getComputedStyle(window.__controls[at][1]);
                        return { tap: style.webkitTapHighlightColor, shown: [style.scale, style.backgroundColor, style.color, style.opacity, style.borderTopColor, style.boxShadow, style.filter].join('|') };
                    }, index);
                    for (let index = 0; index < count; index += 1) {
                        const before = await look(index);
                        if (before.tap !== 'rgba(0, 0, 0, 0)') continue;
                        const target = await session.send('Runtime.evaluate', { expression: `window.__controls[${index}][1]` });
                        const { nodeId } = await session.send('DOM.requestNode', { objectId: target.result.objectId });
                        await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] });
                        await page.waitForTimeout(120);
                        const after = await look(index);
                        await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
                        if (after.shown === before.shown) silent.push(`${label}: ${await page.evaluate((at) => window.__controls[at][0], index)}`);
                    }
                    return count;
                };
                expect(await scan(hash || '홈')).toBeGreaterThan(5);
                if (hash === '') {
                    await page.locator('.hamburger').click();
                    await expect(page.locator('.mobile-menu')).toHaveClass(/active/);
                    await page.waitForTimeout(300);
                    await scan('메뉴');
                }
                expect(silent).toEqual([]);
                await context.close();
            });
        }
    }

    test('이름 목록에 든 조작 요소는 청록 강조 대신 눌림 반응을 쓴다(목록이 어긋나지 않는다)', async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ko-KR', serviceWorkers: 'block' });
        const page = await context.newPage();
        await mockGuestWithOpenTools(page);
        for (const [hash, selector] of [['#mining', '#mining .mining-rowbtn'], ['#mining', '#mining .mining-tab:not(.is-active)'], ['#fabricator', '#fabricator .fab-tab:not(.is-active)'], ['#missions', '#missions .missions-tab[aria-selected="false"]'], ['#notices', '#notices .notice-group-btn[aria-selected="false"]'], ['#notices', '#notices .notice-card'], ['', '#home .hero-notice-link'], ['', '.hamburger']]) {
            if (!page.url().endsWith(hash || '/') || hash === '') await gotoSection(page, hash);
            const control = firstShown(page, selector);
            await expect(control, selector).toBeVisible();
            await expect(control, selector).toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)');
        }
        // 선택된 탭은 눌림 반응을 일부러 뺐으므로 브라우저 기본 강조를 그대로 둔다.
        await gotoSection(page, '#mining');
        await expect(firstShown(page, '#mining .mining-tab.is-active')).not.toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)');
        await context.close();
    });
});

// ---------------------------------------------------------------------------
// 깨져 보이던 곳과 글자 최소 크기
// ---------------------------------------------------------------------------
// 보이는 글자 가운데 limit 보다 작은 것.
const smallText = (page, rootSelector, limit) => page.evaluate(({ selector, min }) => {
    const found = [];
    for (const root of document.querySelectorAll(selector)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const node = walker.currentNode;
            const el = node.parentElement;
            if (!node.nodeValue.trim() || !el || !el.checkVisibility({ checkVisibilityCSS: true })) continue;
            if (el.closest('.sr-only, .visually-hidden')) continue;
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height) continue;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (size < min) found.push(`${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/)[0]} ${size}px "${node.nodeValue.trim().slice(0, 16)}"`);
        }
    }
    return [...new Set(found)];
}, { selector: rootSelector, min: limit });

test.describe('깨져 보이던 곳', () => {
    test('공용 입력칸(.v-field)은 글자가 테두리에 붙지 않는다', async ({ page }) => {
        for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
            await page.setViewportSize(viewport);
            await mockGuestWithOpenTools(page);
            await gotoSection(page, '#patch');
            const fields = page.locator('#patch .v-field').filter({ visible: true });
            await expect(fields.first()).toBeVisible();
            const paddings = await fields.evaluateAll((list) => list.map((el) => {
                const style = getComputedStyle(el);
                return { tag: el.tagName, left: parseFloat(style.paddingLeft), right: parseFloat(style.paddingRight), height: Math.round(el.getBoundingClientRect().height) };
            }));
            expect(paddings.length).toBeGreaterThanOrEqual(3);
            for (const field of paddings) {
                expect(field.left, JSON.stringify(field)).toBeGreaterThanOrEqual(12);
                expect(field.right, JSON.stringify(field)).toBeGreaterThanOrEqual(8);
                expect(field.height, JSON.stringify(field)).toBe(44); // 높이는 그대로
            }
        }
    });

    test('함선 상세의 역할 줄은 빈 알약처럼 보이지 않고, 카드의 숫자는 라벨보다 밝다', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockGuestWithOpenTools(page);
        await gotoSection(page, '#ships?view=cards');
        const card = firstShown(page, '#ships .ship-card');
        await expect(card).toBeVisible();
        const tone = await card.evaluate((el) => {
            const lightness = (node) => getComputedStyle(node).color.match(/\d+/g).slice(0, 3).reduce((sum, value) => sum + Number(value), 0);
            return { label: lightness(el.querySelector('.ship-stat-label')), value: lightness(el.querySelector('.ship-stat-value')) };
        });
        expect(tone.value).toBeGreaterThan(tone.label);
        await card.locator('.ship-name-btn').click();
        const role = page.locator('.ship-reader-overview > .ship-modal-grid:has(> :only-child) .ship-modal-stat').first();
        await expect(role).toBeVisible();
        await expect(role).toHaveCSS('border-top-width', '0px');
        await expect(role).toHaveCSS('border-radius', '0px');
        await expect(role.locator('span').first()).toHaveCSS('font-size', '12px');
    });

    test('히어로 가입하기는 마우스를 올려도 흰 알약으로 남고, 카드 화살표 배지는 동그랗다', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockGuestWithOpenTools(page);
        await gotoSection(page, '');
        const join = page.locator('#home .hero-join-cta');
        await expect(join).toHaveCSS('background-color', 'rgb(245, 245, 247)');
        await join.hover();
        await expect(join).toHaveCSS('background-color', 'rgb(222, 222, 227)');
        await expect(join).toHaveCSS('color', 'rgb(29, 29, 31)');
        const arrows = await page.locator('#home .landing-card-arrow').evaluateAll((list) => list.map((el) => `${el.offsetWidth}x${el.offsetHeight}`));
        expect(arrows).toEqual(['36x36', '36x36', '36x36']);
    });

    test('12px 보다 작은 글자가 없다(데스크톱): 홈 · 소개 · 운영진 · 공지 · 허브 · 운송 계약 · 무역플래너 · 검색', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockGuestWithOpenTools(page);
        for (const section of ['home', 'about', 'leadership', 'notices', 'hub', 'hauling', 'trade-planner', 'mining']) {
            await gotoSection(page, section === 'home' ? '' : `#${section}`);
            await expect(page.locator(`#${section}`)).toBeVisible();
            await page.waitForLoadState('networkidle').catch(() => {});
            expect(await smallText(page, `#${section}`, 12), section).toEqual([]);
        }
        await gotoSection(page, '');
        await page.locator('#search-toggle').click();
        await page.locator('#global-search-input').fill('a');
        await expect(page.locator('.search-result').first()).toBeVisible();
        expect(await smallText(page, '#search-overlay', 12)).toEqual([]);
        // 안내 글자(placeholder)는 본문 보조색으로 읽힌다.
        await page.locator('#global-search-input').fill('');
        expect(await page.locator('#global-search-input').evaluate((el) => getComputedStyle(el, '::placeholder').color)).toBe('rgb(161, 161, 166)');
    });

    test('휴대폰: 히어로 꼬리말은 11px 이고 360px 폭에서도 한 줄이며, 공지 자리는 내용 높이만큼 잡혀 있다', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 780 });
        await mockGuestWithOpenTools(page);
        await gotoSection(page, '');
        const tagline = page.locator('#home .hero-tagline');
        await expect(tagline).toHaveCSS('font-size', '11px');
        expect((await tagline.boundingBox()).height).toBeLessThan(22);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
        await expect(page.locator('.hero-notice-link')).toBeVisible();
        const slot = await page.evaluate(() => ({
            reserved: parseFloat(getComputedStyle(document.getElementById('hero-notice')).minHeight),
            content: document.querySelector('.hero-notice-link').getBoundingClientRect().height,
        }));
        expect(slot.content).toBeLessThanOrEqual(slot.reserved + 0.5);
    });

    test('<small> 은 12px 아래로 내려가지 않고, 큰 글자 옆에서는 여전히 한 단계 작다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#faq');
        const sizes = await page.evaluate(() => {
            const host = document.createElement('div');
            const probe = (parent) => {
                const outer = document.createElement('p');
                outer.style.fontSize = `${parent}px`;
                const small = document.createElement('small');
                small.textContent = '1';
                outer.append(small);
                host.append(outer);
                return parseFloat(getComputedStyle(small).fontSize);
            };
            document.body.append(host);
            const result = { from12: probe(12), from14: probe(14), from24: probe(24) };
            host.remove();
            return result;
        });
        expect(sizes.from12).toBe(12);
        expect(sizes.from14).toBe(12);
        expect(sizes.from24).toBeCloseTo(20, 0);
    });
});

// ---------------------------------------------------------------------------
// 홈 첫인상
// ---------------------------------------------------------------------------
const HERO_TARGETS = { join: '#home .hero-join-cta', ships: '#home .hero-action[href="#ships"]', title: '#home h1 .hero-title-line', notice: '#hero-news', heading: '#home-highlights .landing-header' };
// 첫 그림부터 매 프레임, 화면 안에서 실제로 보이는 정도(조상의 opacity 를 곱한 값)를 적는다.
async function recordVisibility(page, duration) {
    await page.addInitScript(({ targets, ms }) => {
        const started = performance.now();
        window.__seen = [];
        const shown = (el) => {
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height || rect.top >= window.innerHeight || rect.bottom <= 0) return 0;
            let opacity = 1;
            for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
                const style = getComputedStyle(node);
                if (style.display === 'none' || style.visibility === 'hidden') return 0;
                opacity *= parseFloat(style.opacity);
            }
            return opacity;
        };
        const tick = () => {
            const row = { t: Math.round(performance.now() - started) };
            for (const [name, selector] of Object.entries(targets)) {
                const el = document.querySelector(selector);
                row[name] = el ? shown(el) : 0;
            }
            window.__seen.push(row);
            if (performance.now() - started < ms) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }, { targets: HERO_TARGETS, ms: duration });
}
// 한 번 다 보인(0.95 이상) 뒤에 다시 흐려진(0.6 미만) 적이 있는 요소.
const flickered = (rows) => Object.keys(HERO_TARGETS).filter((name) => {
    let seen = false;
    return rows.some((row) => {
        if (row[name] >= 0.95) seen = true;
        return seen && row[name] < 0.6;
    });
});
const everShown = (rows, name) => rows.some((row) => row[name] >= 0.95);

test.describe('홈 첫인상: 보였다가 다시 사라지지 않는다', () => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        test(`${viewport.width}px: 히어로 버튼 · 제목 · 공지 줄 · 첫 구역 제목은 한 번 나타나면 그대로 있다`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await mockGuestWithOpenTools(page);
            await recordVisibility(page, 3500);
            await page.goto('/');
            await page.waitForFunction(() => window.__seen?.length && window.__seen.at(-1).t >= 3500);
            const rows = await page.evaluate(() => window.__seen);
            expect(flickered(rows)).toEqual([]);
            for (const name of ['join', 'ships', 'title', 'notice']) expect(everShown(rows, name), name).toBe(true);
            // 스크립트가 숨김 시간(1초) 안에 오면 등장 모션을, 늦으면 그대로 두기(.hero-settled)를 고른다 — 어느 쪽이든 위에서 본 대로 깜빡이지 않는다.
            await expect(page.locator('#home')).toHaveClass(/hero-enter/);
        });
    }

    test('스크립트가 늦게 와도(2.5초) 이미 보이던 글과 버튼을 다시 숨기지 않는다', async ({ page }) => {
        await mockGuestWithOpenTools(page);
        await page.route('**/js/main.js*', async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 2500));
            await route.continue();
        });
        await recordVisibility(page, 5000);
        await page.goto('/');
        await page.waitForFunction(() => window.__seen?.length && window.__seen.at(-1).t >= 5000);
        const rows = await page.evaluate(() => window.__seen);
        expect(flickered(rows)).toEqual([]);
        // 스크립트를 기다리지 않고 1초쯤에 저절로 나타난다.
        const firstShown = rows.find((row) => row.join >= 0.95).t;
        expect(firstShown).toBeLessThan(1800);
        await expect(page.locator('#home')).toHaveClass(/hero-settled/);
    });

    test('스크립트가 모두 실패해도 버튼은 1초쯤 뒤에 보인다', async ({ page }) => {
        await page.route('**/*.js*', (route) => route.abort());
        await page.goto('/');
        const join = page.locator('#home .hero-join-cta');
        await expect(join).toBeVisible();
        await expect.poll(() => join.evaluate((el) => getComputedStyle(el.closest('.hero-copy > *')).opacity), { timeout: 4000 }).toBe('1');
        await expect(page.locator('#home h1')).toHaveCSS('opacity', '1');
    });

    test('움직임 줄이기: 처음부터 그대로 보인다(숨겨 두지 않는다)', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await mockGuestWithOpenTools(page);
        await page.route('**/js/main.js*', (route) => route.abort());
        await page.goto('/');
        await expect(page.locator('#home h1')).toHaveCSS('opacity', '1');
        await expect(page.locator('#home .hero-copy .hero-buttons')).toHaveCSS('opacity', '1');
        await expect(page.locator('#home .hero-copy .hero-buttons')).not.toHaveCSS('animation-name', 'volt-hero-hold');
    });

    test('이미 화면 안에 있는 등장 요소는 숨기지 않고, 화면 아래 요소만 등장을 기다린다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockGuestWithOpenTools(page);
        await gotoSection(page, '');
        const heading = page.locator('#home-highlights .landing-header');
        expect((await heading.boundingBox()).y).toBeLessThan(844);
        await expect(heading).not.toHaveClass(/motion-ready/);
        await expect(heading).toHaveCSS('opacity', '1');
        await expect(page.locator('#home .landing-briefing')).toHaveClass(/motion-ready|motion-rest/);
    });
});

test.describe('홈 첫인상: 사진 아래가 한 장으로 이어진다', () => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 390, height: 844 }]) {
        test(`${viewport.width}px: 검은 판이 없고 본문 왼쪽 선이 내비와 같다`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await mockGuestWithOpenTools(page);
            await gotoSection(page, '');
            const look = await page.evaluate(() => {
                const left = (selector) => Math.round(document.querySelector(selector).getBoundingClientRect().left);
                const landing = getComputedStyle(document.querySelector('#home .landing'));
                return {
                    home: getComputedStyle(document.getElementById('home')).backgroundColor,
                    body: getComputedStyle(document.body).backgroundColor,
                    landing: landing.backgroundColor,
                    border: landing.borderTopWidth,
                    nav: left('.nav-logo'),
                    header: left('#home .landing-header'),
                    grid: left('#home .landing-grid'),
                    briefing: left('#home .landing-briefing'),
                    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                };
            });
            expect(look.home).toBe(look.body);
            expect(look.landing).toBe('rgba(0, 0, 0, 0)');
            expect(look.border).toBe('0px');
            expect([look.header, look.grid, look.briefing]).toEqual([look.nav, look.nav, look.nav]);
            expect(look.sideways).toBe(0);
        });
    }

    test('홈의 버튼은 알약 하나, 구역 제목은 두 단계(48 · 40), 카드 제목은 28px', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await mockGuestWithOpenTools(page);
        await gotoSection(page, '');
        const radius = (selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).borderRadius);
        expect(await radius('#home .landing-cta .btn')).toBe(await radius('#home .hero-action'));
        const size = (selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontSize);
        expect(await size('#home .landing-header h2')).toBe('48px');
        expect(await size('#home .landing-notices-head h2')).toBe('40px');
        expect(await size('#home .landing-cta h2')).toBe('40px');
        expect(await size('#home .landing-card h3')).toBe('28px');
        expect(await size('#home .landing-card p')).toBe('15px');
    });
});
