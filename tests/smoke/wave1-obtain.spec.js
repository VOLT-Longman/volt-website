const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');
const { mockPrivateModelsWhenAbsent } = require('./gear-model-fixture');

// "획득 경로 · 사용처" 묶음 (js/obtain.js) — 로드아웃 부품 상세, 개인 장비 상세 · 부착물, 제작 청사진 상세.
// 실제 data/obtain/index.json 을 쓰고, 판매처(UEX)만 가짜 응답으로 바꾼다.

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const SHOTS = process.env.WAVE1_OBTAIN_SHOTS || '';
const shot = async (page, name, locator) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await (locator || page).screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

const PANTHER = 'bd13235d-1261-4b71-b32f-aed1a8beb526'; // CF-337 판터 리피터: 청사진 있음, 청사진을 주는 임무 여럿, 기본 장착 함선 많음
const DECOY = 'c8797bce-6220-4d1e-bc6d-23da4a366a6d'; // 익스플로러 점프 드라이브: 청사진 · 임무 없음, 판매처 보고도 없음(빈 응답)
const ARCLIGHT = 'klwe_pistol_energy_01'; // 아크라이트 권총: 스킨·버전별 청사진 여럿
const ARCLIGHT_BASE = '0ff9144c-970d-4861-ae27-b27ee3c969a9';
const NO_WAY_HELMET = 'orig_flightsuit_helmet_01'; // 오리진 350r 레이싱 헬멧: 청사진 · 임무 없음, 게임 자료가 전리품에서 빼 둔 물건(CannotGenerateAsLoot)
const shops = (prices) => prices.map((price, at) => ({ shop: `Test Shop ${at + 1}`, place: 'Area18', system: 'Stanton', price, terminalId: 900 + at }));

async function setup(page, { viewport = DESKTOP, lang = 'ko', prices = {} } = {}) {
    await page.setViewportSize(viewport);
    await mockPrivateModelsWhenAbsent(page);
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/loadout-prices**', (route) => {
        const category = new URL(route.request().url()).searchParams.get('category');
        return route.fulfill({ json: { status: 'ok', data: prices[category] || {}, byName: [] } });
    });
    await page.addInitScript((value) => { try { if (!localStorage.getItem('volt-lang')) localStorage.setItem('volt-lang', value); } catch (_error) { /* 저장소 없음 */ } }, lang);
}
const noSidewaysScroll = async (page) => {
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, view: window.innerWidth }));
    expect(widths.doc, 'page must not scroll sideways').toBeLessThanOrEqual(widths.view);
    expect(widths.body, 'body must not be wider than the screen').toBeLessThanOrEqual(widths.view);
};
const axe = async (page, selector) => {
    const result = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
};
const touchTargets = async (block) => {
    const small = await block.locator('a, button, summary').evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length).map((node) => ({ text: node.textContent.trim().slice(0, 30), h: Math.round(node.getBoundingClientRect().height) })).filter((item) => item.h < 44));
    expect(small, '44px touch targets').toEqual([]);
};

async function openGladiusPart(page, id) {
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('gladius');
    await page.locator('[data-loadout-ship="aegs_gladius"]').click();
    await expect(page.locator('#loadout-ship-title')).toBeVisible();
    const { expandEquipment } = require('./loadout-helpers');
    await expandEquipment(page);
    await page.locator(`[data-loadout-detail="${id}"]`).first().click();
    await expect(page.locator('.loadout-detail')).toBeVisible();
    return page.locator('.loadout-detail .obtain');
}

test.describe('로드아웃 부품 상세', () => {
    test('PC · 한국어: 구매 · 제작 · 임무 보상 칩과 기본 장착 함선을 보여 주고, 칩이 제 갈 곳으로 간다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await setup(page, { prices: { 32: { [PANTHER]: shops([15800, 12500, 14000]) } } });
        const block = await openGladiusPart(page, PANTHER);
        await expect(block.locator('.obtain-title').first()).toHaveText('획득 경로');
        const buy = block.locator('[data-obtain-way="buy"]');
        await expect(buy).toContainText('구매');
        await expect(buy).toContainText('판매처 3곳 · 최저 12,500');
        await expect(buy).toContainText('aUEC');
        const craft = block.locator('a[data-obtain-way="craft"]');
        await expect(craft).toContainText('청사진 있음');
        await expect(craft).toHaveAttribute('href', '#fabricator?bp=BP_CRAFT_KLWE_LaserRepeater_S3');
        const mission = block.locator('button[data-obtain-way="mission"]');
        await expect(mission).toContainText(/임무 \d+개/);
        await expect(mission).toHaveAttribute('aria-expanded', 'false');
        // 사용처: 글라디우스가 들어 있고, 다섯 척 뒤는 접혀 있다
        await expect(block.locator('.obtain-title').nth(1)).toHaveText('사용처');
        await expect(block.locator('.obtain-count')).toContainText(/기본 장착 함선 \d+척/);
        await expect(block.locator('.obtain-ships').first().locator('li')).toHaveCount(5);
        await expect(block.locator('.obtain-fold > summary', { hasText: /외 \d+척/ })).toBeVisible();
        await expect(block.locator('.obtain-ships a', { hasText: '글라디우스' }).first()).toHaveAttribute('href', /#ships\?ship=/);
        await shot(page, 'loadout-pc-ko', page.locator('.loadout-detail'));
        await axe(page, '.loadout-detail .obtain');
        await noSidewaysScroll(page);

        // 키보드: 임무 칩을 Enter 로 펼치면 목록이 열리고, 임무 연결은 임무 화면의 그 임무다
        await mission.focus();
        await page.keyboard.press('Enter');
        await expect(block.locator('button[data-obtain-way="mission"]')).toHaveAttribute('aria-expanded', 'true');
        const missionLink = block.locator('.obtain-fold[open] .obtain-list a').first();
        await expect(missionLink).toBeVisible();
        await expect(missionLink).toHaveAttribute('href', /^#missions\?m=[0-9a-f-]{36}$/);
        await expect(block).toContainText('묶음에서 이 청사진이 꼭 나오는지');
        await shot(page, 'loadout-pc-ko-missions', page.locator('.loadout-detail'));
        // 로드아웃에는 임무 요약 창이 없다: 보통 연결이라 "창이 열린다"고 알리지 않는다.
        await expect(missionLink).not.toHaveAttribute('aria-haspopup', 'dialog');

        // 구매 칩 → 이 화면의 판매처 탭
        await block.locator('[data-obtain-way="buy"]').click();
        await expect(page.locator('#loadout-detail-tab-shops')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('.loadout-detail-shops li')).toHaveCount(3);
        await page.locator('#loadout-detail-tab-stats').click();

        // 제작 칩 → 제작 화면의 그 청사진. 떠 있던 상세 창은 닫힌다.
        await page.locator('.loadout-detail a[data-obtain-way="craft"]').click();
        await expect(page).toHaveURL(/#fabricator\?bp=BP_CRAFT_KLWE_LaserRepeater_S3/);
        await expect(page.locator('#fab-detail-title')).toBeVisible();
        await expect(page.locator('.loadout-detail')).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('구할 방법이 없으면 막다른 길 대신 "자료에 없음"을 적고, 쓰이는 함선은 그대로 보여 준다', async ({ page }) => {
        await setup(page);
        const block = await openGladiusPart(page, DECOY);
        await expect(block.locator('.obtain-empty')).toHaveText('획득 경로가 자료에 없음');
        await expect(block).toContainText('게임 파일의 전리품 표에서 이 물건을 찾지 못했습니다'); // wave2a:loot (예전: "전리품 … 아직 자료가 없어")
        await expect(block.locator('[data-obtain-way]')).toHaveCount(0);
        await expect(block.locator('.obtain-count')).toContainText('기본 장착 함선');
        await shot(page, 'loadout-pc-ko-none', page.locator('.loadout-detail'));
    });

    test('판매처를 확인하지 못했으면 "없다"고 하지 않는다', async ({ page }) => {
        await setup(page);
        await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ status: 503, json: { error: 'down' } }));
        const block = await openGladiusPart(page, PANTHER);
        await expect(block).toContainText('판매처를 확인하지 못했습니다');
        await expect(block.locator('[data-obtain-way="buy"]')).toHaveCount(0);
        await expect(block.locator('.obtain-empty')).toHaveCount(0);
        await expect(block.locator('[data-obtain-way="craft"]')).toBeVisible();
    });

    test('휴대폰 · 영어: 칩이 화면 안에 들어오고 함선 목록은 접혀 있다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await setup(page, { viewport: PHONE, lang: 'en', prices: { 32: { [PANTHER]: shops([15800, 12500]) } } });
        const block = await openGladiusPart(page, PANTHER);
        await expect(block.locator('.obtain-title').first()).toHaveText('How to obtain');
        await expect(block.locator('[data-obtain-way="buy"]')).toContainText('2 shops · from 12,500');
        await expect(block.locator('[data-obtain-way="craft"]')).toContainText('Blueprint');
        await expect(block.locator('[data-obtain-way="mission"]')).toContainText(/\d+ missions/);
        await expect(block.locator('.obtain-title').nth(1)).toHaveText('Used by');
        const ships = block.locator('.obtain-fold', { hasText: /Show the \d+ ships/ });
        await expect(ships).toBeVisible();
        await expect(ships).not.toHaveAttribute('open', '');
        await block.scrollIntoViewIfNeeded();
        await shot(page, 'loadout-phone-en');
        // 칩은 많아야 두 줄
        const rows = await block.locator('.obtain-chips > li').evaluateAll((nodes) => new Set(nodes.map((node) => Math.round(node.getBoundingClientRect().top))).size);
        expect(rows).toBeLessThanOrEqual(2);
        const overflow = await block.evaluate((node) => [...node.querySelectorAll('*')].filter((child) => child.getBoundingClientRect().right > window.innerWidth + 1).length);
        expect(overflow).toBe(0);
        await touchTargets(block);
        await noSidewaysScroll(page);
        await shot(page, 'loadout-phone-en');
        await ships.locator('summary').click();
        await expect(ships.locator('.obtain-ships a', { hasText: 'Gladius' }).first()).toBeVisible();
        await axe(page, '.loadout-detail .obtain');
        await shot(page, 'loadout-phone-en-ships');
        expect(errors).toEqual([]);
    });
});

test.describe('개인 장비 상세', () => {
    test('PC · 한국어: 스킨·버전별 청사진과 임무를 보여 주고, 구매 칩은 판매처 표로 간다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await setup(page, { prices: { 18: { [ARCLIGHT_BASE]: shops([2300, 1900]) } } });
        await gotoSection(page, `#gear?item=${ARCLIGHT}`);
        const block = page.locator('.gear-detail .obtain');
        await expect(block.locator('[data-obtain-way="buy"]')).toContainText('판매처 2곳 · 최저 1,900');
        const craft = block.locator('a[data-obtain-way="craft"]');
        await expect(craft).toContainText(/청사진 \d+개/);
        await expect(craft).toHaveAttribute('href', '#fabricator?bp=BP_CRAFT_klwe_pistol_energy_01');
        const list = block.locator('.obtain-fold', { hasText: '스킨·버전별 청사진' }).first();
        await list.locator('summary').first().click();
        await expect(list.locator('.obtain-list a').first()).toHaveText('아크라이트 권총');
        await expect(list.locator('.obtain-list a').nth(1)).toHaveAttribute('href', /^#fabricator\?bp=/);
        await expect(block.locator('[data-obtain-way="mission"]')).toContainText(/임무 \d+개/);
        await expect(block.locator('.obtain-title')).toHaveCount(1); // 개인 장비에는 "사용처"가 없다
        await block.scrollIntoViewIfNeeded();
        await shot(page, 'gear-pc-ko');
        await axe(page, '.gear-detail .obtain');
        await noSidewaysScroll(page);
        // 다시 그려도(가격 다시 받기 등) 펼쳐 둔 목록은 그대로다
        await page.evaluate(() => window.VOLT_OBTAIN.fill(document.querySelector('.gear-detail')));
        await expect(block.locator('.obtain-fold[open]', { hasText: '스킨·버전별 청사진' })).toHaveCount(1);
        await block.locator('[data-obtain-way="buy"]').click();
        await expect(page.locator('.gear-variants')).toBeInViewport();
        expect(errors).toEqual([]);
    });

    test('휴대폰 · 영어: 구할 방법이 자료에 없는 방어구', async ({ page }) => {
        await setup(page, { viewport: PHONE, lang: 'en' });
        await gotoSection(page, `#gear?view=armor&item=${NO_WAY_HELMET}`);
        const block = page.locator('.gear-detail .obtain');
        await expect(block.locator('.obtain-empty')).toHaveText('No acquisition source in the data');
        await expect(block).toContainText('loot');
        await block.scrollIntoViewIfNeeded();
        await noSidewaysScroll(page);
        await axe(page, '.gear-detail .obtain');
        await shot(page, 'gear-phone-en-none');
    });

    test('무기 개조의 부착물: 탄창은 청사진이 있으면 제작 칩이 나온다', async ({ page }) => {
        await setup(page, { viewport: DESKTOP });
        await gotoSection(page, '#gear?mod=behr_rifle_ballistic_01');
        await expect(page.locator('#gear-mod-weapon')).toBeVisible();
        // 고른 부품이 있는 칸이면 묶음이 나온다. 없으면 부품 하나를 끼운다.
        if (!(await page.locator('.gear-mod-parts .obtain').count())) await page.locator('[data-gear-mod-part]').first().click();
        const block = page.locator('.gear-mod-parts .obtain');
        await expect(block.locator('.obtain-title').first()).toHaveText('획득 경로');
        await expect(block.locator('.obtain-empty, [data-obtain-way]').first()).toBeVisible();
        await expect(block).toContainText('이 종류는 판매처 자료가 없습니다');
        await shot(page, 'gear-mod-pc-ko', page.locator('.gear-mod-parts'));
        await axe(page, '.gear-mod-parts .obtain');
    });
});

test.describe('제작 청사진 상세', () => {
    test('PC · 한국어: 함선 부품 청사진 — 판매처는 스스로 묻고, 임무와 기본 장착 함선을 보여 준다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await setup(page, { prices: { 32: { [PANTHER]: shops([15800, 12500, 14000]) } } });
        await gotoSection(page, '#fabricator?bp=BP_CRAFT_KLWE_LaserRepeater_S3');
        const block = page.locator('.fab-detail .obtain');
        await expect(block.locator('.obtain-title').first()).toHaveText('제작품 획득 경로');
        await expect(block.locator('[data-obtain-way="buy"]')).toContainText('판매처 3곳 · 최저 12,500');
        await expect(block).toContainText('최저가: Test Shop 2 · Area18 · Stanton');
        const craft = block.locator('[data-obtain-way="craft"]');
        await expect(craft).toContainText('지금 보는 청사진');
        await expect(craft).toHaveAttribute('aria-current', 'true');
        await expect(block.locator('[data-obtain-way="mission"]')).toContainText(/임무 \d+개/);
        await expect(block.locator('.obtain-count')).toContainText(/기본 장착 함선 \d+척/);
        await block.scrollIntoViewIfNeeded();
        await shot(page, 'fabricator-pc-ko');
        await axe(page, '.fab-detail .obtain');
        await noSidewaysScroll(page);

        // 제작 화면의 다른 임무 연결과 같이, 임무 연결은 화면을 떠나지 않고 임무 요약 창부터 연다.
        await block.locator('[data-obtain-way="mission"]').click();
        const missionLink = block.locator('.obtain-fold[open] .obtain-list a').first();
        await expect(missionLink).toHaveAttribute('aria-haspopup', 'dialog');
        await missionLink.click();
        const preview = page.locator('dialog.mission-preview');
        await expect(preview).toBeVisible();
        await expect(preview.locator('a.btn')).toHaveAttribute('href', /#missions\?m=/);
        await page.keyboard.press('Escape');
        await expect(preview).toHaveCount(0);
        await expect(page).toHaveURL(/#fabricator\?bp=BP_CRAFT_KLWE_LaserRepeater_S3/);
        await expect(missionLink).toBeFocused();
        expect(errors).toEqual([]);
    });

    test('휴대폰 · 영어: 개인 무기 청사진 — 구매 칩이 개인 장비 화면의 그 장비로 간다', async ({ page }) => {
        await setup(page, { viewport: PHONE, lang: 'en', prices: { 18: { [ARCLIGHT_BASE]: shops([1900]) } } });
        await gotoSection(page, '#fabricator?bp=BP_CRAFT_klwe_pistol_energy_01');
        const block = page.locator('.fab-detail .obtain');
        const buy = block.locator('a[data-obtain-way="buy"]');
        await expect(buy).toContainText('1 shop · 1,900');
        await expect(buy).toHaveAttribute('href', `#gear?item=${ARCLIGHT}`);
        await expect(block.locator('[data-obtain-way="craft"]')).toContainText('The blueprint you are viewing');
        await block.scrollIntoViewIfNeeded();
        await touchTargets(block);
        await noSidewaysScroll(page);
        await axe(page, '.fab-detail .obtain');
        await shot(page, 'fabricator-phone-en');
    });

    test('만드는 물건을 우리 자료에서 찾지 못한 청사진에는 묶음을 그리지 않는다', async ({ page }) => {
        await setup(page);
        await gotoSection(page, '');
        const id = await page.evaluate(async () => {
            const [index, blueprints] = await Promise.all([fetch('/data/obtain/index.json').then((r) => r.json()), fetch('/data/crafting/blueprints.json').then((r) => r.json())]);
            const known = new Set(index.bps.map((row) => row[0]));
            return blueprints.blueprints.find((bp) => !known.has(bp.id) && !bp.noOutput).id;
        }).catch(() => null);
        test.skip(!id, 'every blueprint is linked to an item');
        await gotoSection(page, `#fabricator?bp=${id}`);
        await expect(page.locator('#fab-detail-title')).toBeVisible();
        await expect(page.locator('.fab-detail [data-obtain-kind]')).toBeHidden();
    });
});

test('표를 받지 못하면 다시 시도 단추를 보여 주고, 다시 받으면 채운다', async ({ page }) => {
    await setup(page);
    let fail = true;
    await page.route('**/data/obtain/index.json*', (route) => (fail ? route.fulfill({ status: 500, body: 'no' }) : route.fallback()));
    await gotoSection(page, `#gear?item=${ARCLIGHT}`);
    const block = page.locator('.gear-detail .obtain');
    await expect(block.locator('[role="alert"]')).toContainText('획득 경로 자료를 불러오지 못했습니다');
    fail = false;
    await block.locator('.obtain-retry').click();
    await expect(block.locator('[data-obtain-way="craft"]')).toBeVisible();
});

test('첫 화면에서는 이 묶음의 파일을 받지 않는다', async ({ page }) => {
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    await setup(page);
    await gotoSection(page, '');
    await page.waitForLoadState('networkidle');
    expect(requests.filter((url) => /obtain/.test(url))).toEqual([]);
});
