const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');
const { mockPrivateModelsWhenAbsent } = require('./gear-model-fixture');

// wave2a:loot — "전리품 획득처" (js/obtain.js 의 전리품 칩 · 접는 목록). 실제 data/loot/index.json 을 쓴다.
// 판매처(UEX)는 빈 응답으로 바꾼다. 확률(%)은 어디에도 나오지 않아야 한다.

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const SHOTS = process.env.WAVE2A_LOOT_SHOTS || '';
const shot = async (page, name, locator) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await (locator || page).screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
const REGULUS = '688aab9c-bc62-4774-be7d-065dee7e2187'; // 글라디우스 기본 발전기: 전리품 표에 있다
const DECOY = 'c8797bce-6220-4d1e-bc6d-23da4a366a6d'; // 익스플로러 점프 드라이브: 전리품 표에 없다
const BASIS_KO = '게임 파일 기준 · 확률은 게임 자료에 없음 · 위치는 일부만 확인';

async function setup(page, { viewport = DESKTOP, lang = 'ko' } = {}) {
    await page.setViewportSize(viewport);
    await mockPrivateModelsWhenAbsent(page);
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {}, byName: [] } }));
    await page.addInitScript((value) => { try { if (!localStorage.getItem('volt-lang')) localStorage.setItem('volt-lang', value); } catch (_error) { /* 저장소 없음 */ } }, lang);
}
const axe = async (page, selector) => {
    const result = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
};
const noSidewaysScroll = async (page) => {
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: window.innerWidth }));
    expect(widths.doc).toBeLessThanOrEqual(widths.view);
};
const noPercent = async (block) => expect(await block.textContent()).not.toMatch(/\d\s*%/);
async function openLoot(block) {
    const chip = block.locator('button[data-obtain-way="loot"]');
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute('aria-expanded', 'false');
    await chip.click();
    await expect(chip).toHaveAttribute('aria-expanded', 'true');
    const fold = block.locator('.obtain-fold[open]', { has: block.page().locator('[data-obtain-loot-basis]') });
    await expect(fold).toBeVisible();
    return { chip, fold };
}

test('개인 무기 (P4-AR): 전리품 칩을 누르면 장소 묶음과 NPC 소지품, 등급과 기준 안내가 펼쳐진다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await setup(page);
    await gotoSection(page, '#gear?item=behr_rifle_ballistic_01');
    const block = page.locator('.gear-detail .obtain');
    const { chip, fold } = await openLoot(block);
    await expect(chip).toContainText('전리품');
    await expect(chip).toContainText(/획득처 \d+종/);
    await expect(fold.locator('summary')).toHaveText(/^전리품 획득처 \d+종$/);
    await expect(fold.locator('.obtain-count', { hasText: '보관함 · 장소' })).toBeVisible();
    await expect(fold.locator('.obtain-loot li', { hasText: '동굴' })).toBeVisible();
    await expect(fold.locator('.obtain-count', { hasText: 'NPC' })).toBeVisible();
    await expect(fold.locator('.obtain-loot li', { hasText: '적대 NPC 소지품' })).toBeVisible();
    await expect(fold).toContainText('전리품 등급(게임 자료): 커먼');
    await expect(fold).toContainText(/스킨·버전 \d+종 가운데 \d+종이 전리품 표에 있습니다/);
    await expect(fold).toContainText('NPC가 입고 든 장비는 여기에 넣지 않았습니다');
    await expect(fold.locator('[data-obtain-loot-basis]')).toHaveText(BASIS_KO);
    await noPercent(block);
    // 개인 장비에는 여전히 제목이 하나("획득 경로")다: 전리품은 같은 묶음 안의 한 방법이다.
    await expect(block.locator('.obtain-title')).toHaveCount(1);
    await block.scrollIntoViewIfNeeded();
    await shot(page, 'gear-p4ar-pc-ko', block);
    await axe(page, '.gear-detail .obtain');
    // 다시 그려도 펼친 목록은 그대로다
    await page.evaluate(() => window.VOLT_OBTAIN.fill(document.querySelector('.gear-detail')));
    await expect(block.locator('.obtain-fold[open] [data-obtain-loot-basis]')).toHaveCount(1);
    expect(errors).toEqual([]);
});

test('방어구 (팔라딘 헬멧): 스킨·버전을 합쳐 보여 주고 레어 등급을 적는다', async ({ page }) => {
    await setup(page);
    await gotoSection(page, '#gear?view=armor&item=vgl_armor_medium_helmet_01');
    const block = page.locator('.gear-detail .obtain');
    const { fold } = await openLoot(block);
    await expect(fold).toContainText('스킨·버전 3종 가운데 3종이 전리품 표에 있습니다.');
    await expect(fold).toContainText(/전리품 등급\(게임 자료\): .*레어/);
    await expect(fold.locator('.obtain-loot li', { hasText: '물류 센터' })).toBeVisible();
    await noPercent(block);
    await shot(page, 'gear-paladin-pc-ko', block);
});

test('로드아웃 부품 상세 (레귤러스 발전기): 전리품 칩이 다른 방법과 같은 줄에 나온다', async ({ page }) => {
    await setup(page);
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('gladius');
    await page.locator('[data-loadout-ship="aegs_gladius"]').click();
    await expect(page.locator('#loadout-ship-title')).toBeVisible();
    const { expandEquipment } = require('./loadout-helpers');
    await expandEquipment(page);
    await page.locator(`[data-loadout-detail="${REGULUS}"]`).first().click();
    const block = page.locator('.loadout-detail .obtain');
    const { fold } = await openLoot(block);
    await expect(fold.locator('.obtain-loot li').first()).toBeVisible();
    await expect(fold.locator('[data-obtain-loot-basis]')).toHaveText(BASIS_KO);
    await expect(block.locator('.obtain-title').nth(1)).toHaveText('사용처');
    await noPercent(block);
    await shot(page, 'loadout-regulus-pc-ko', page.locator('.loadout-detail'));
    await axe(page, '.loadout-detail .obtain');
});

test('전리품 표에 없는 부품은 "찾지 못했습니다"라고만 적고 칩을 만들지 않는다', async ({ page }) => {
    await setup(page);
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('gladius');
    await page.locator('[data-loadout-ship="aegs_gladius"]').click();
    const { expandEquipment } = require('./loadout-helpers');
    await expandEquipment(page);
    await page.locator(`[data-loadout-detail="${DECOY}"]`).first().click();
    const block = page.locator('.loadout-detail .obtain');
    await expect(block).toContainText('게임 파일의 전리품 표에서 이 물건을 찾지 못했습니다.');
    await expect(block.locator('[data-obtain-way="loot"]')).toHaveCount(0);
});

test('전리품 표의 게임 빌드가 다른 자료와 다르면 "찾지 못했습니다"에 그 빌드를 적는다', async ({ page }) => {
    await setup(page);
    const { gameVersion } = require('../../data/obtain/index.json');
    const saved = require('../../data/loot/index.json');
    expect(saved.gameVersion).toBe(gameVersion);
    let build = '4.10.201.48085';
    await page.route('**/data/loot/index.json*', (route) => route.fulfill({ json: { ...saved, gameVersion: build, items: {} } }));
    const line = page.locator('.gear-detail .obtain .obtain-note', { hasText: /찾지 못했습니다|not found/ });
    await gotoSection(page, '#gear?item=behr_rifle_ballistic_03');
    await expect(line).toHaveText(/게임 빌드 4\.10\.201\.48085의 전리품 표에서 이 물건을 찾지 못했습니다\. 지금 게임과 다를 수 있습니다\.$/);
    await page.evaluate(() => localStorage.setItem('volt-lang', 'en'));
    await page.reload();
    await expect(line).toHaveText(/This item was not found in the loot tables of game build 4\.10\.201\.48085\. The current game may differ\.$/);
    // 같은 빌드면 예전 문장 그대로다
    build = gameVersion;
    await page.reload();
    await expect(line).toHaveText(/This item was not found in the loot tables of the game files\.$/);
});

test('휴대폰 · 영어 (Karna): 칩과 목록이 화면 안에 들어오고 영어 기준 안내가 나온다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await setup(page, { viewport: PHONE, lang: 'en' });
    await gotoSection(page, '#gear?item=ksar_rifle_energy_01');
    const block = page.locator('.gear-detail .obtain');
    const { chip, fold } = await openLoot(block);
    await expect(chip).toContainText('Loot');
    await expect(chip).toContainText(/\d+ sources/);
    await expect(fold.locator('summary')).toHaveText(/^\d+ loot sources$/);
    await expect(fold.locator('.obtain-loot li', { hasText: 'Caves' })).toBeVisible();
    await expect(fold.locator('[data-obtain-loot-basis]')).toHaveText('From the game files · drop chances are not in the game data · locations are only partly known');
    await noPercent(block);
    const overflow = await block.evaluate((node) => [...node.querySelectorAll('*')].filter((child) => child.getBoundingClientRect().right > window.innerWidth + 1).length);
    expect(overflow).toBe(0);
    await noSidewaysScroll(page);
    await block.scrollIntoViewIfNeeded();
    await shot(page, 'gear-karna-phone-en', block);
    await axe(page, '.gear-detail .obtain');
    expect(errors).toEqual([]);
});

test('전리품 자료를 받지 못해도 다른 방법은 그대로 보이고, 받지 못했다고 적는다', async ({ page }) => {
    await setup(page);
    await page.route('**/data/loot/index.json*', (route) => route.fulfill({ status: 500, body: 'no' }));
    await gotoSection(page, '#gear?item=klwe_pistol_energy_01');
    const block = page.locator('.gear-detail .obtain');
    await expect(block.locator('[data-obtain-way="craft"]')).toBeVisible();
    await expect(block).toContainText('전리품 자료를 불러오지 못했습니다.');
    await expect(block.locator('[data-obtain-way="loot"]')).toHaveCount(0);
});

test('사이트 검색: "전리품"으로 개인 장비 · 로드아웃 바로가기를 찾는다', async ({ page }) => {
    await setup(page);
    await gotoSection(page, '');
    await page.locator('#header-search-toggle, #search-toggle').locator('visible=true').first().click();
    await page.locator('#global-search-input').fill('전리품');
    await expect(page.locator('#search-results [data-search-section="gear"]').first()).toBeVisible();
    await expect(page.locator('#search-results [data-search-section="loadout"]').first()).toBeVisible();
});
