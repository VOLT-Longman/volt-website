// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, newEnglishContext, trackConsoleErrors } = require('./helpers');

// wave1:links — 공식·외부 도구 화면(#links), 들어가는 길(메뉴·푸터·허브·가이드·검색), 푸터 이용 안내 문구.
const ROOT = path.join(__dirname, '..', '..');
const SHOTS = process.env.WAVE1_LINKS_SHOTS || '';
// 금지어는 이 파일에도 그대로 적지 않는다(저장소 전체 검색에 걸리지 않도록 조합해서 쓴다).
const BANNED = new RegExp(['er', 'kul'].join(''), 'i');
const GROUPS = ['official', 'hangar', 'ccu', 'maps', 'trade', 'wiki'];
const HOSTS = [
    'status.robertsspaceindustries.com', 'robertsspaceindustries.com', 'issue-council.robertsspaceindustries.com',
    'hangar.link', 'ccugame.app', 'maps.adi.sc', 'loot-verse.com', 'style-citizen.com',
    'uexcorp.space', 'sc-trade.tools', 'sc-cargo.space', 'starcitizen.tools', 'www.spviewer.eu', 'scmdb.net', 'scminer.rocks',
];
const LINK_COUNT = 19;
const SIZES = [
    { name: 'pc', viewport: { width: 1440, height: 900 } },
    { name: 'phone', viewport: { width: 390, height: 844 } },
];

async function shot(page, name) {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function openLinks(page, hash = '#links') {
    await mockApi(page);
    await gotoSection(page, hash);
    await expect(page.locator('#links')).toHaveClass(/active/);
    await expect(page.locator('#links-app .links-group')).toHaveCount(GROUPS.length);
}

for (const size of SIZES) {
    for (const lang of ['ko', 'en']) {
        test(`#links ${size.name} ${lang}: 묶음·링크·접근성·옆 넘침 없음`, async ({ browser }) => {
            const context = lang === 'en' ? await newEnglishContext(browser, { viewport: size.viewport }) : await browser.newContext({ viewport: size.viewport, locale: 'ko-KR' });
            const page = await context.newPage();
            const errors = trackConsoleErrors(page);
            await openLinks(page);

            await expect(page.locator('#links .section-header h2')).toHaveText(lang === 'en' ? 'Official & community tools' : '공식·외부 도구');
            await expect(page).toHaveTitle(lang === 'en' ? /^Official & community tools \| / : /^공식·외부 도구 \| /);
            expect(await page.locator('#links-app .links-group').evaluateAll((nodes) => nodes.map((node) => node.dataset.linksGroup))).toEqual(GROUPS);
            await expect(page.locator('#links-app .links-notice')).toContainText(lang === 'en' ? 'VOLT does not run' : 'VOLT가 운영하지 않습니다');

            // 바깥 링크: 새 탭 + noopener noreferrer, https, 정해 둔 주소만. 로고·틀 없음.
            const external = await page.locator('#links-app a[target="_blank"]').evaluateAll((links) => links.map((a) => ({ href: a.href, rel: a.rel, host: new URL(a.href).host, protocol: new URL(a.href).protocol })));
            expect(external.length).toBe(LINK_COUNT);
            for (const link of external) {
                expect(link.rel).toBe('noopener noreferrer');
                expect(link.protocol).toBe('https:');
                expect(HOSTS).toContain(link.host);
            }
            expect([...new Set(external.map((link) => link.host))].sort()).toEqual([...HOSTS].sort());
            await expect(page.locator('#links-app :is(img, iframe, svg, picture, video, object, embed)')).toHaveCount(0);
            await expect(page.locator('#links')).not.toContainText(BANNED);
            expect(external.filter((link) => BANNED.test(link.href))).toEqual([]);
            // 화면 안 링크(VOLT 화면으로 가는 것)는 모두 아는 화면이다.
            const internal = await page.locator('#links-app a:not([target])').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
            expect(internal.every((href) => /^#(links\?g=\w+|join|ships|gear|market(\?tab=ships)?|routes|missions|mining)$/.test(href || ''))).toBe(true);

            // CCU 입문: 무엇인지, USD 가격을 보여 주지 않는다는 것, 어디서 계획하는지
            const ccu = page.locator('[data-links-group="ccu"]');
            await expect(ccu.locator('dt')).toHaveCount(5);
            await expect(ccu).toContainText('Cross-Chassis Upgrade');
            await expect(ccu).toContainText(lang === 'en' ? 'VOLT shows no pledge (USD) prices' : 'VOLT는 후원(USD) 가격을 보여 주지 않습니다');
            await expect(ccu).toContainText('CCU Game');
            await expect(page.locator('[data-links-group="hangar"]')).toContainText(lang === 'en' ? 'Korean interface' : '한국어 화면');
            // 과제에 적힌 커뮤니티 도구가 모두 있다(이름은 글자 링크로만)
            const names = await page.locator('#links-app a.links-name .links-name-text').allTextContents();
            for (const name of ['Hangar.Link', 'CCU Game', 'ADI Ship Maps', 'Loot Verse', 'Style Citizen', 'UEX', 'Star Citizen Wiki', 'SPViewer', 'sc-cargo.space', 'SCMINER', 'SCMDB', 'SC Trade Tools']) expect(names).toContain(name);

            // 옆으로 넘치지 않는다(body 는 잘라 내므로 문서와 body 를 모두 본다).
            const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - window.innerWidth, body: document.body.scrollWidth - window.innerWidth }));
            expect(overflow.doc).toBeLessThanOrEqual(0);
            expect(overflow.body).toBeLessThanOrEqual(0);
            const outside = await page.locator('#links-app :is(.links-card, .links-guide, .links-notice, h3, .links-desc)').evaluateAll((nodes) => nodes.filter((node) => { const box = node.getBoundingClientRect(); return box.right > window.innerWidth + 0.5 || box.left < -0.5; }).length);
            expect(outside).toBe(0);
            // 누르는 자리는 44px 이상
            const small = await page.locator('#links-app :is(a, summary)').evaluateAll((nodes) => nodes.map((node) => ({ text: node.textContent.trim().slice(0, 24), height: node.getBoundingClientRect().height })).filter((box) => box.height < 43.5));
            expect(small).toEqual([]);

            // "쓰는 법"은 접혀 있다가 열린다
            const howto = page.locator('#links-app details.links-howto').first();
            await expect(howto.locator('ol')).toBeHidden();
            // 접힌 줄임을 눈으로 알 수 있게 +/− 표시가 있다
            const marker = () => howto.locator('summary').evaluate((node) => getComputedStyle(node, '::before').content);
            expect(await marker()).toContain('+');
            await howto.locator('summary').click();
            await expect(howto.locator('ol li').first()).toBeVisible();
            expect(await marker()).toContain('−');

            const results = await new AxeBuilder({ page }).include('#links').analyze();
            expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.length}`)).toEqual([]);
            await shot(page, `links-${size.name}-${lang}`);
            expect(errors).toEqual([]);
            await context.close();
        });
    }
}

test('#links: 키보드로 묶음 바로 가기 → 첫 바깥 링크까지 간다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLinks(page);
    const chip = page.locator('#links-app .links-jump a').nth(1);
    await chip.focus();
    await expect(chip).toHaveAttribute('href', '#links?g=hangar');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#links\?g=hangar$/);
    await expect(page.locator('#links-g-hangar')).toBeFocused();
    await expect(page.locator('#links-g-hangar')).toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-links-group="hangar"] a.links-name').first()).toBeFocused();
    await expect(page.locator('[data-links-group="hangar"] a.links-name').first()).toHaveAttribute('href', 'https://hangar.link/');
});

test('#links?g=trade 로 바로 열면 그 묶음으로 가고, 모르는 값은 조용히 무시한다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = trackConsoleErrors(page);
    await openLinks(page, '#links?g=trade');
    await expect(page.locator('#links-g-trade')).toBeInViewport();
    await expect(page.locator('#links-g-trade')).toBeFocused();
    await shot(page, 'links-phone-ko-trade-anchor');
    await page.goto('/#links?g=nope&x=1');
    await expect(page.locator('#links')).toHaveClass(/active/);
    await expect(page.locator('#links-app .links-group')).toHaveCount(GROUPS.length);
    expect(errors).toEqual([]);
});

test('언어를 바꾸면 화면 글이 함께 바뀐다', async ({ page }) => {
    await openLinks(page);
    await expect(page.locator('#links-g-official')).toHaveText('공식 (RSI)');
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(page.locator('#links-g-official')).toHaveText('Official (RSI)');
    await expect(page.locator('#links-app .links-howto summary').first()).toHaveText('How to use it');
    await expect(page.locator('#links-app')).not.toContainText(/[가-힣]/);
});

test('들어가는 길: 메뉴(넓은 화면)·푸터·허브·가이드', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    await gotoSection(page, '');
    // 화면 파일은 첫 화면에서 받지 않는다(처음 열 때 받는다).
    expect(await page.evaluate(() => Boolean(window.VOLT_LINKS) || Boolean(document.querySelector('script[src*="/js/links.js"], link[href*="/css/links.css"]')))).toBe(false);
    await page.locator('#nav-fleet-toggle').click();
    const menuLink = page.locator('#nav-fleet-menu a[data-section="links"]');
    await expect(menuLink).toHaveText('공식·외부 도구');
    await menuLink.click();
    await expect(page.locator('#links')).toHaveClass(/active/);
    await expect(page.locator('#links-app .links-group')).toHaveCount(GROUPS.length);
    await expect(page.locator('#nav-fleet-toggle')).toHaveAttribute('aria-current', 'true');
    await shot(page, 'links-pc-ko-top');

    await expect(page.locator('footer a[data-section="links"]')).toHaveAttribute('href', '#links');
    await page.goto('/#hub');
    const hubCard = page.locator('#hub .hub-launch a.hub-tool[href="#links"]');
    await expect(hubCard.locator('strong')).toHaveText('공식·외부 도구');
    await expect(hubCard.locator('span')).toHaveText('RSI 공식 페이지와 커뮤니티 도구 안내');

    await page.goto('/#guide');
    const all = page.locator('#guide .guide-tools a[href="#links?g=trade"]');
    await expect(all).toHaveText('공식·외부 도구 전체 보기');
    expect((await all.boundingBox())?.height).toBeGreaterThanOrEqual(43.5);
    // 가이드 카드의 주소는 모음 화면의 주소와 같다(한 목록).
    const guideHrefs = await page.locator('#guide .guide-tool-card').evaluateAll((cards) => cards.map((a) => new URL(a.href).href.replace(/\/$/, '')));
    await all.scrollIntoViewIfNeeded();
    await shot(page, 'guide-tools-pc-ko');
    await all.click();
    await expect(page.locator('#links')).toHaveClass(/active/);
    await expect(page.locator('#links-g-trade')).toBeInViewport();
    const hubHrefs = await page.locator('#links-app a[target="_blank"]').evaluateAll((links) => links.map((a) => a.href.replace(/\/$/, '')));
    for (const href of guideHrefs) expect(hubHrefs).toContain(href);
});

test('휴대폰 메뉴에도 줄이 있고 눌러서 들어간다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await gotoSection(page, '');
    const link = page.locator('#mobileMenu a[data-section="links"]');
    await expect(link).toHaveCount(1);
    await page.evaluate(() => { window.location.hash = '#links'; });
    await expect(page.locator('#links')).toHaveClass(/active/);
    await expect(page.locator('#links-app .links-jump')).toBeVisible();
    // 첫 묶음 제목이 스크롤 없이 보인다
    await expect(page.locator('#links-g-official')).toBeInViewport();
    await shot(page, 'links-phone-ko-top');
});

for (const [query, lang] of [['CCU', 'ko'], ['hangar link', 'ko'], ['외부 도구', 'ko'], ['patch notes', 'en'], ['Loot Verse', 'en'], ['SCMINER', 'ko']]) {
    test(`사이트 검색: "${query}" (${lang}) → 공식·외부 도구`, async ({ browser }) => {
        const context = lang === 'en' ? await newEnglishContext(browser, { viewport: { width: 1440, height: 900 } }) : await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
        const page = await context.newPage();
        await mockApi(page);
        await gotoSection(page, '');
        await page.locator('#header-search-toggle, #search-toggle').locator('visible=true').first().click();
        await page.locator('#global-search-input').fill(query);
        const result = page.locator('#search-results [data-search-section="links"]').first();
        await expect(result).toBeVisible();
        await expect(result).toContainText(lang === 'en' ? 'Official & community tools' : '공식·외부 도구');
        await result.click();
        await expect(page.locator('#links')).toHaveClass(/active/);
        await expect(page.locator('#links-app .links-group')).toHaveCount(GROUPS.length);
        await context.close();
    });
}

test('사이트 검색: 금지한 도구 이름으로는 이 화면이 나오지 않는다', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '');
    await page.locator('#header-search-toggle, #search-toggle').locator('visible=true').first().click();
    await page.locator('#global-search-input').fill(['er', 'kul'].join(''));
    await expect(page.locator('#search-results [data-search-section="links"]')).toHaveCount(0);
});

for (const lang of ['ko', 'en']) {
    test(`푸터 이용 안내 문구 (${lang}): VOLT AI 를 뺀 모든 도구`, async ({ browser }) => {
        const context = lang === 'en' ? await newEnglishContext(browser) : await browser.newContext({ locale: 'ko-KR' });
        const page = await context.newPage();
        await mockApi(page);
        await gotoSection(page, '');
        await expect(page.locator('.footer-access-note')).toHaveText(lang === 'en'
            ? 'For now, every tool except VOLT AI is open to everyone. After the full release of Star Citizen they will be for VOLT Discord members only.'
            : '지금은 VOLT AI를 뺀 모든 도구를 누구나 쓸 수 있습니다. Star Citizen 정식 출시 뒤에는 VOLT 디스코드 가입자 전용으로 바뀔 예정입니다.');
        await context.close();
    });
}

test('정적 본문(index.html)의 기본 문구가 한국어 사전과 같다', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain('data-i18n="footer.accessNote">지금은 VOLT AI를 뺀 모든 도구를 누구나 쓸 수 있습니다. Star Citizen 정식 출시 뒤에는 VOLT 디스코드 가입자 전용으로 바뀔 예정입니다.</p>');
    const source = fs.readFileSync(path.join(ROOT, 'js', 'links.js'), 'utf8');
    expect(source).not.toMatch(BANNED);
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|<iframe|<img/);
    // 모든 바깥 주소는 https 이고, 주소에 개인 정보나 추적 값이 붙지 않는다.
    const urls = [...source.matchAll(/url: '([^']+)'/g)].map((match) => match[1]);
    expect(urls.length).toBe(LINK_COUNT);
    for (const url of urls) expect(url).toMatch(/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9/_-]*$/);
});
