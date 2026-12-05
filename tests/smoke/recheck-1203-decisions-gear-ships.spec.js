// 2026-12-03 재점검 결정 사항(개인 장비 장난감 권총 · 함선 상세의 컨셉 표시 · 자잘한 것)의 회귀 시험.
// 값은 저장소의 게임 자료에서만 온다. 가격은 가짜 응답이다(실제 시세 · 외부 요청 없음).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

const ROOT = path.resolve(__dirname, '..', '..');
const PC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const TOY = 'sasu_pistol_toy_01';
const TOY_MODE = 'sasu_pistol_toy_01~2';

async function useLang(page, lang) {
    await page.addInitScript((value) => { if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', value); }, lang);
}
async function openGear(page, { viewport = PC, lang = 'ko' } = {}) {
    await page.setViewportSize(viewport);
    await useLang(page, lang);
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {}, byName: [] } }));
    await gotoSection(page, '#gear');
    await expect(page.locator('#gear-app .gear-tabs')).toBeVisible();
    await page.locator('#gear-search').fill(lang === 'ko' ? '장난감' : 'Toy Pistol');
    await expect(page.locator('.gear-list tbody tr')).toHaveCount(2);
}
const toyRow = (page, id) => page.locator('.gear-list tbody tr').filter({ has: page.locator(`[data-gear-pick="${id}"]`) });

// ── 1. 장난감 권총 ────────────────────────────────────────────────────────
for (const [name, viewport] of [['PC', PC], ['휴대폰', PHONE]]) {
    test(`장난감 권총 (${name}): 줄에 '장난감 · 순위 제외'가 붙고 순위처럼 보이는 숫자는 없다`, async ({ page }) => {
        await openGear(page, { viewport });
        for (const id of [TOY, TOY_MODE]) {
            const row = toyRow(page, id);
            await expect(row.locator('.gear-toy-label')).toHaveText('장난감 · 순위 제외');
            await expect(row.locator('.gear-toy-label')).toBeVisible();
            // 이론 DPS 칸: 숫자 대신 '순위 제외'
            await expect(row.locator('td.gear-metric')).toHaveText('순위 제외');
            await expect(row).not.toContainText('1,260');
            await expect(row).not.toContainText('≤ 1');
        }
        const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(sideways).toBeLessThanOrEqual(1);
    });
}

test('장난감 권총: 한 발 피해는 게임 자료에 있는 것만 적고, 없으면 "게임 자료에 없음"이라고 적는다', async ({ page }) => {
    await openGear(page);
    const weapons = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'gear', 'weapons.json'), 'utf8'));
    const groups = weapons.groups.filter((group) => /(?:^|_)toy(?:_|$)/i.test(group.id));
    // 장난감은 이 두 묶음뿐이다(늘어나면 이 시험을 다시 본다).
    expect(groups.map((group) => group.id).sort()).toEqual([TOY, TOY_MODE]);
    const byId = Object.fromEntries(groups.map((group) => [group.id, group]));
    expect(byId[TOY].ammo.dmg).toBeUndefined();
    expect(byId[TOY_MODE].ammo.dmg).toEqual({ physical: 1200 });
    // 목록: 피해 칸(4번째 칸)
    await expect(toyRow(page, TOY).locator('td').nth(2)).toHaveText('게임 자료에 없음');
    await expect(toyRow(page, TOY_MODE).locator('td').nth(2)).toHaveText('1,200');

    // 상세: 안내 글 · 이론 DPS '순위 제외' · 발사 방식은 한 줄
    await page.locator(`[data-gear-pick="${TOY}"]`).click();
    const detail = page.locator('#gear-app .gear-detail');
    await expect(detail.locator('.gear-toy-note')).toContainText('장난감 · 순위 제외');
    await expect(detail.locator('.gear-toy-note')).toContainText('화력 순위에서 뺐습니다');
    const stat = (title) => detail.locator('.gear-stats > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${title}$`) }) }).locator('dd');
    await expect(stat('이론 DPS')).toHaveText('순위 제외');
    await expect(stat('한 발 피해')).toHaveText('게임 자료에 없음');
    await expect(detail).not.toContainText('1,260');
    await expect(detail.locator('section table.gear-table').first().locator('tbody tr')).toHaveCount(1);

    await page.locator(`[data-gear-pick="${TOY_MODE}"]`).click();
    await expect(detail.locator('.gear-toy-note')).toBeVisible();
    await expect(stat('이론 DPS')).toHaveText('순위 제외');
    await expect(stat('한 발 피해')).toContainText('1,200');
    await expect(detail).not.toContainText('1,260');
});

test('장난감 권총: 이론 DPS 높은 순으로 놓아도 맨 위에 오지 않고, 다른 무기의 숫자는 그대로다', async ({ page }) => {
    await openGear(page);
    await page.locator('#gear-search').fill('');
    await page.locator('#gear-sort').selectOption('dps');
    const first = page.locator('.gear-list tbody tr').first();
    await expect(first.locator('.gear-toy-label')).toHaveCount(0);
    await expect(first.locator('td.gear-metric')).toHaveText(/\d/);
    // 장난감이 아닌 무기에는 표시가 붙지 않는다.
    await page.locator('#gear-search').fill('P4-AR');
    await expect(page.locator('.gear-list tbody tr').first()).toBeVisible();
    await expect(page.locator('.gear-list .gear-toy-label')).toHaveCount(0);
});

test('장난감 권총 (영어): Toy · not ranked / Not in the game data', async ({ page }) => {
    await openGear(page, { lang: 'en' });
    await expect(toyRow(page, TOY).locator('.gear-toy-label')).toHaveText('Toy · not ranked');
    await expect(toyRow(page, TOY).locator('td.gear-metric')).toHaveText('Not ranked');
    await expect(toyRow(page, TOY).locator('td').nth(2)).toHaveText('Not in the game data');
    await page.locator(`[data-gear-pick="${TOY_MODE}"]`).click();
    await expect(page.locator('#gear-app .gear-detail .gear-toy-note')).toContainText('Toy · not ranked');
    await expect(page.locator('#gear-app .gear-detail')).not.toContainText('1,260');
});

// ── 2. 함선 상세 창의 컨셉 표시 ──────────────────────────────────────────
async function openShip(page, id, query, { lang = 'ko', viewport = PC } = {}) {
    await page.setViewportSize(viewport);
    await useLang(page, lang);
    await mockApi(page);
    await gotoSection(page, '#ships');
    await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET))).toBe(true);
    await page.locator('#ship-search').fill(query);
    await page.locator(`#ships-grid [data-ship-id="${id}"] .ship-name-btn`).click();
    const dialog = page.locator('#global-modal.active .modal-card');
    await expect(dialog.locator('.ship-reader-header')).toBeVisible();
    return dialog;
}

for (const [name, viewport] of [['PC', PC], ['휴대폰', PHONE]]) {
    test(`함선 상세 (${name}): 컨셉 함선은 창 머리에 '컨셉' 표시가 있고, 한글 패치에 이름이 없으면 영어 이름 그대로다`, async ({ page }) => {
        const dialog = await openShip(page, 'orion', 'Orion', { viewport });
        const badge = dialog.locator('.ship-reader-header .ship-reader-status .ship-rsi-status-concept');
        await expect(badge).toBeVisible();
        await expect(badge).toHaveText('컨셉 · RSI 공식 사양 · 변경 가능');
        // 잘리지 않는다(글이 다 보인다).
        expect(await badge.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        // 한글 패치에 이름이 없는 함선: 지어낸 한글 이름 없이 영어 이름.
        await expect(dialog.locator('.modal-title')).toHaveText('Orion');
        await expect(dialog.locator('.modal-subtitle-en')).toHaveCount(0);
        const header = await dialog.locator('.ship-reader-header').evaluate((node) => node.scrollWidth - node.clientWidth);
        expect(header).toBeLessThanOrEqual(1);
    });
}

test('함선 상세: 출시된 RSI 공식 함선은 "출시", 공식 출시가 확인된 게임 파일 함선(Hyun)과 보통 함선은 표시가 없다', async ({ page }) => {
    let dialog = await openShip(page, 'atls', 'ATLS');
    await expect(dialog.locator('.ship-reader-status .ship-rsi-status-flight-ready')).toHaveText('출시 · RSI 공식 사양');
    await expect(dialog.locator('.ship-reader-status')).not.toContainText('컨셉');
    await dialog.locator('.modal-close').click();

    await page.locator('#ship-search').fill('현');
    await page.locator('#ships-grid [data-ship-id="hyun"] .ship-name-btn').click();
    dialog = page.locator('#global-modal.active .modal-card');
    await expect(dialog.locator('.modal-title')).toBeVisible();
    await expect(dialog.locator('.ship-reader-status')).toHaveCount(0);
    await dialog.locator('.modal-close').click();

    await page.locator('#ship-search').fill('Aurora');
    await page.locator('#ships-grid [data-ship-id] .ship-name-btn').first().click();
    dialog = page.locator('#global-modal.active .modal-card');
    await expect(dialog.locator('.ship-reader-header')).toBeVisible();
    await expect(dialog.locator('.ship-reader-status')).toHaveCount(0);
});

test('함선 상세 (영어): Concept 표시', async ({ page }) => {
    const dialog = await openShip(page, 'javelin', 'Javelin', { lang: 'en' });
    await expect(dialog.locator('.ship-reader-status .ship-rsi-status-concept')).toHaveText('Concept · Official RSI spec · Subject to change');
    await expect(dialog.locator('.modal-title')).toHaveText('Javelin');
});

// ── 3. 자잘한 것 ─────────────────────────────────────────────────────────
const HOUR = 3600;
const ALL = [1, 2, 4, 8, 16, 24, 32];
async function prepareTrade(page, budget) {
    const now = Math.floor(Date.now() / 1000);
    const meta = { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() };
    const ok = (rows) => ({ json: { status: 'ok', data: rows, meta } });
    const terminals = [
        { id: 1, type: 'commodity', name: 'Admin - ARC-L1', nick: 'ARC-L1', code: 'ARCL1', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
        { id: 12, type: 'commodity', name: 'TDD - Trade and Development Division - Area 18', nick: 'TDD Area 18', code: 'TDA18', live: true, system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
    ];
    const market = [
        { t: 1, c: 47, buy: 7000, stock: 500, sb: 5, box: ALL, at: now - 2 * HOUR },
        { t: 12, c: 47, sell: 8500, box: ALL, at: now - 5 * HOUR },
    ];
    const commodities = [{ id: 47, name: 'Laranite', code: 'LARA', kind: 'Metal', is_illegal: 0 }];
    await page.setViewportSize(PC);
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/market**', (route) => route.fulfill(ok(market)));
    await page.route('**/api/uex/terminals**', (route) => route.fulfill(ok(terminals)));
    await page.route('**/api/uex/commodities', (route) => route.fulfill(ok(commodities)));
    await page.addInitScript((saved) => {
        if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', 'ko');
        if (!window.localStorage.getItem('volt-helper-state-v1')) window.localStorage.setItem('volt-helper-state-v1', JSON.stringify(saved));
    }, { v: 1, ship: 'freelancer-max', budget, system: null, maxAgeDays: 3, time: {}, boxes: null });
}
const sharedState = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('volt-helper-state-v1') || 'null'));
const MONEY_SCREENS = [
    ['#routes', '#routes-budget', '#routes-budget-hint.is-error'],
    ['#market', '#market-my-money', '#market-app .market-fieldnote'],
    ['#tours', '#tours-budget', '#tours-app .tours-hint.is-error'],
];

for (const [hash, field, note] of MONEY_SCREENS) {
    test(`돈 칸이 오류 상태여도 +10만 · +100만 단추가 듣는다 (${hash})`, async ({ page }) => {
        await prepareTrade(page, 500000);
        await gotoSection(page, hash);
        const input = page.locator(field);
        await expect(input).toHaveValue('500,000');
        await input.fill('abc');
        await input.press('Tab');
        await expect(page.locator(note)).toContainText('읽을 수 없는 값');
        expect((await sharedState(page)).budget).toBe(500000);
        // 마지막으로 읽을 수 있었던 값(500,000)에서 더한다. 오류 표시는 사라진다.
        await page.locator(`${field}-100000`).click();
        await expect(input).toHaveValue('600,000');
        await expect(page.locator(note)).toHaveCount(0);
        await expect(input).not.toHaveAttribute('aria-invalid', 'true');
        expect((await sharedState(page)).budget).toBe(600000);
        // 한 번 더 틀리게 적고 +100만
        await input.fill('-5');
        await input.press('Tab');
        await expect(page.locator(note)).toContainText('읽을 수 없는 값');
        await page.locator(`${field}-1000000`).click();
        await expect(input).toHaveValue('1,600,000');
        await expect(page.locator(note)).toHaveCount(0);
        expect((await sharedState(page)).budget).toBe(1600000);
    });
}

test('돈 칸: 저장된 값이 없을 때(제한 없음) 틀리게 적고 단추를 누르면 0에서 시작한다', async ({ page }) => {
    await prepareTrade(page, null);
    await gotoSection(page, '#routes');
    const input = page.locator('#routes-budget');
    await expect(input).toHaveValue('');
    await input.fill('많이');
    await input.press('Tab');
    await expect(page.locator('#routes-budget-hint.is-error')).toBeVisible();
    await page.locator('#routes-budget-1000000').click();
    await expect(input).toHaveValue('1,000,000');
    await expect(page.locator('#routes-budget-hint.is-error')).toHaveCount(0);
    expect((await sharedState(page)).budget).toBe(1000000);
});

test('제작 (영어): 설계도가 하나인 묶음은 "1 blueprint inside"로 적는다', async ({ page }) => {
    await page.setViewportSize(PC);
    await useLang(page, 'en');
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#fabricator?tab=pools');
    const meta = page.locator('#fabricator-app .fab-list .fab-meta');
    await expect(meta.first()).toBeVisible();
    const texts = await meta.allTextContents();
    expect(texts.some((line) => /^1 blueprint inside/.test(line))).toBe(true);
    expect(texts.filter((line) => /^1 blueprints inside/.test(line))).toEqual([]);
    expect(texts.some((line) => /^\d{2,} blueprints inside/.test(line) || /^[2-9] blueprints inside/.test(line))).toBe(true);
    // 묶음 상세의 제목도 같다.
    const single = page.locator('#fabricator-app .fab-list > li').filter({ hasText: /1 blueprint inside/ }).first();
    await single.locator('[data-act="pool"]').click();
    await expect(page.locator('#fabricator-app .fab-blocktitle').filter({ hasText: 'inside' })).toHaveText('1 blueprint inside');
});

test('자료 표기: 앱 바로가기 설명은 메뉴 이름(함선DB)을 쓰고, 설계도 자료의 제조사는 "써마이트 컨선"이다', async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const shortcut = manifest.shortcuts.find((item) => item.name === '함선DB');
    expect(shortcut.description).toContain('함선DB');
    expect(JSON.stringify(manifest)).not.toContain('함선 데이터베이스');
    const blueprints = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'crafting', 'blueprints.json'), 'utf8'));
    expect(blueprints.makers.find((maker) => maker.id === 'THCN').name).toEqual({ en: 'Thermyte Concern', ko: '써마이트 컨선' });
    expect(JSON.stringify(blueprints)).not.toContain('써마이트 컨션');
    // 만드는 스크립트도 같은 규칙을 쓴다(다시 만들어도 되돌아가지 않는다).
    expect(fs.readFileSync(path.join(ROOT, 'scripts', 'crafting', 'build-blueprints-data.mjs'), 'utf8')).toContain("replace(/써마이트 컨션/g, '써마이트 컨선')");
});
