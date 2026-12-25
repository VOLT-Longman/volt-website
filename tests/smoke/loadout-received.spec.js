const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { mockApi, gotoSection, trackConsoleErrors, newEnglishContext } = require('./helpers');
const { expandEquipment } = require('./loadout-helpers');

// 링크(?loadout=…)로 연 로드아웃은 보기만 하는 것이다: 저장하거나 내 것을 열기 전까지 내 함선 · 저장해 둔 구성(A/B) · 계정 설정은 그대로다
// (docs/design-system.md 8장, docs/loadout-editor.md).
const LEFT = 'hardpoint_shield_generator_left', SHIELD = 'hardpoint_shield_generator';
const MINE = 'b66a64ca-9c53-40e7-8618-3b66b10a021c', OTHER = '9d309719-800c-4d42-946e-fa6c240bc2df', FRIEND = '69eab676-9cc1-4e42-bacd-3fa9a78081ee'; // 글라디우스 왼쪽 실드에 맞는 부품
const FREELANCER = { mine: 'b14fb966-10f0-4207-8a41-2317798deccc', friend: '39424912-de99-46d1-87a6-0f59696ca60b', other: 'be9729fb-c973-4c49-93cb-6a6f7c877408' };
const C2 = { 'volt-helper-state-v1': { v: 1, ship: 'c2-hercules' } };
const setup = (part) => ({ overrides: part ? { [LEFT]: part } : {}, off: {}, operation: {} });
// current: 지금 쓰는 쪽(slot)의 부품, other: 반대쪽의 부품. null 은 기본 장착, 반대쪽을 적지 않으면 아직 없는 것이다.
const gladius = (current, other, slot = 'A') => ({ 'volt-loadout-v1': { ship: 'aegs_gladius', sets: current ? { aegs_gladius: { [LEFT]: current } } : {}, ...(other === undefined ? {} : { alt: { aegs_gladius: { slot, ...setup(other) } } }) } });

const link = (ship, set) => `?loadout=${ship}${set ? `&set=${encodeURIComponent(set)}` : ''}#loadout`;
const FRIEND_LINK = link('aegs_gladius', `${LEFT}=${FRIEND}`);
const notice = (page) => page.locator('.loadout-shared-notice');
const button = (page, name) => notice(page).locator(`[data-loadout-shared-${name}]`);
const title = (page) => page.locator('#loadout-ship-title');
const side = (page) => page.locator('.loadout-abstate');
const toast = (page) => page.locator('#toast.visible');
const slotButton = (page, slot) => page.locator(`.loadout-identity [data-loadout-ab="${slot}"]`);
const go = (page, hash) => page.evaluate((next) => { window.location.hash = next; }, hash);
const raw = (page) => page.evaluate(() => ['volt-helper-state-v1', 'volt-loadout-v1'].map((key) => window.localStorage.getItem(key)));
const myShip = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('volt-helper-state-v1') || '{}').ship ?? null);
// 저장된 구성(적지 않으면 글라디우스): slot 은 지금 쓰는 쪽, A · B 는 실드 자리의 부품(기본 장착이면 'stock', 아직 없으면 null).
const builds = (page, ship = 'aegs_gladius', shield = LEFT) => page.evaluate(([cls, path]) => {
    const stored = JSON.parse(window.localStorage.getItem('volt-loadout-v1') || '{}'), alt = stored.alt?.[cls], slot = alt?.slot === 'B' ? 'B' : 'A';
    return { slot, [slot]: stored.sets?.[cls]?.[path] || 'stock', [slot === 'A' ? 'B' : 'A']: alt ? alt.overrides[path] || 'stock' : null };
}, [ship, shield]);
const pick = async (page, part) => { await page.locator(`[data-loadout-open="${LEFT}"]`).click(); await page.locator(`[data-loadout-pick="${part}"]`).first().click(); };
const choose = async (page, query, cls) => { await page.locator('#loadout-ship-search').fill(query); await page.locator(`[data-loadout-ship="${cls}"]`).click(); };

async function open(page, values, address, { planner = {}, loading = false, prices = {}, ...options } = {}) {
    // 처음 한 번만 심는다: 새로 고쳐도 화면이 저장한 값을 덮지 않는다.
    await page.addInitScript((list) => {
        if (window.sessionStorage.getItem('seeded')) return;
        window.sessionStorage.setItem('seeded', '1');
        for (const [key, value] of Object.entries(list)) window.localStorage.setItem(key, JSON.stringify(value));
    }, values);
    await mockApi(page, options);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: prices } }));
    await page.route('**/api/fleet/roster?**', (route) => route.fulfill({ json: { available: false, code: 'fleet_roster_unavailable', viewer: 'guest', items: [] } }));
    await page.route('**/api/me/preferences', (route) => route.fulfill({ json: { preferences: { favorites: [], planner } } }));
    await gotoSection(page, address);
    if (!loading) await expect(title(page)).toBeVisible();
}

for (const width of [1440, 390]) test(`${width}px 멤버: 링크로 연 구성을 보는 동안 내 함선 · 저장해 둔 구성 · 계정 설정은 그대로다`, async ({ page }) => {
    const errors = trackConsoleErrors(page), sent = [];
    page.on('request', (request) => { if (request.method() === 'PUT' && request.url().includes('/api/me/preferences')) sent.push(request.postData()); });
    await page.setViewportSize({ width, height: 900 });
    const own = { ...C2, 'volt-loadout-v1': { ship: 'misc_freelancer', sets: { misc_freelancer: { [SHIELD]: FREELANCER.mine } } } };
    await open(page, own, link('misc_freelancer', `${SHIELD}=${FREELANCER.friend}`), { planner: { shipId: 'c2-hercules', shipSearch: 'C2', cargoConfig: '', cargo: '696' } });
    const untouched = async () => expect(await raw(page)).toEqual(['volt-helper-state-v1', 'volt-loadout-v1'].map((key) => JSON.stringify(own[key])));
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect(notice(page)).toContainText('링크로 연 구성입니다. 내 함선과 저장해 둔 구성은 그대로이고, 여기서 바꾼 내용은 저장해야 남습니다.');
    await untouched();

    // 부품을 바꿔 본다.
    await expandEquipment(page);
    await page.locator(`[data-loadout-open="${SHIELD}"]`).click();
    await page.locator(`[data-loadout-pick="${FREELANCER.other}"]`).first().click();
    const changed = page.locator(`.loadout-slot[data-loadout-slot="${SHIELD}"]`);
    await expect(changed).toContainText('FR-76');
    await untouched();

    // 언어를 바꿔 다시 그려도 링크로 연 구성이다.
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(notice(page)).toContainText('This build was opened from a link.');
    await expect(changed).toContainText('FR-76');
    await page.evaluate(() => window.VOLT_I18N.setLang('ko'));
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    await untouched();

    // 다른 화면에 다녀온다: 무역플래너는 내 함선 그대로 계산하고, 돌아오면 보던 구성이 그대로 있다.
    const back = async () => { await expect(title(page)).toHaveText('MISC 프리랜서'); await expect(notice(page)).toBeVisible(); await expect(changed).toContainText('FR-76'); await untouched(); };
    await go(page, '#trade-planner');
    await expect(page.locator('#logistics-ship')).toHaveValue('c2-hercules');
    await expect(page.locator('#logistics-cargo')).toHaveValue('696');
    await go(page, '#loadout');
    await back();
    // 머리의 함대 보유 현황 · 함선DB 단추도 보기만 하는 것이고, 함선 창의 로드아웃 단추로 돌아와도 같다.
    await page.locator('.loadout-identity [data-volt-open="fleet-ships"]').click();
    await expect(page).toHaveURL(/#fleet-ships\?ship=freelancer$/);
    await go(page, '#loadout');
    await back();
    await page.locator('.loadout-identity [data-volt-open="ship"]').click();
    await page.locator('#global-modal.active [data-volt-open="loadout"]').click();
    await expect(page).toHaveURL(/#loadout$/);
    await back();
    await page.waitForTimeout(1000); // 계정 저장은 0.8초 모았다가 보낸다
    expect(sent).toEqual([]);
    expect(errors).toEqual([]);
});

test('내 구성으로 저장: 저장해 둔 것이 없는 함선은 그대로 저장하고, 내 함선이 바뀌면 알린다', async ({ page }) => {
    await open(page, C2, FRIEND_LINK);
    await button(page, 'save').click();
    await expect(toast(page)).toHaveText('내 구성으로 저장했습니다. 이제 이 함선이 내 함선입니다.');
    await expect(notice(page)).toHaveCount(0);
    expect(await builds(page)).toEqual({ slot: 'A', A: FRIEND, B: null });
    expect(await myShip(page)).toBe('gladius');
});

for (const [name, seeds, saved, kept] of [['A만 있을 때', gladius(MINE), 'B', 'A'], ['A만 있고 B를 보고 있었을 때', gladius(null, MINE, 'B'), 'B', 'A'], ['B만 있을 때', gladius(null, MINE), 'A', 'B']]) {
    test(`내 구성으로 저장: 내 구성이 ${name}는 빈 쪽에 넣어 둘 다 남긴다`, async ({ page }) => {
        await open(page, { ...C2, ...seeds }, FRIEND_LINK);
        await expect(slotButton(page, saved)).toHaveAttribute('aria-pressed', 'true');
        await expect(side(page)).toHaveText('링크로 연 구성');
        await button(page, 'save').click();
        await expect(toast(page)).toHaveText(`구성 ${saved}에 저장했습니다. 전에 만든 구성 ${kept}는 그대로 있습니다. 이제 이 함선이 내 함선입니다.`);
        await expect(side(page)).toHaveText(`구성 ${saved}`);
        expect(await builds(page)).toEqual({ slot: saved, [saved]: FRIEND, [kept]: MINE });
        await page.reload();
        await expect(title(page)).toHaveText('이지스 글라디우스');
        await expect(notice(page)).toHaveCount(0);
        expect(await builds(page)).toEqual({ slot: saved, [saved]: FRIEND, [kept]: MINE });
    });
}

// 머리의 '직전 변경 취소'는 구성만 되돌린다. 알림의 '되돌리기'는 저장하기 전으로 돌아간다: 내 함선도 돌아오고 링크로 연 구성이 다시 보인다.
for (const [slot, whole, undo] of [['A', false, (page) => page.locator('[data-loadout-undo]').click()], ['B', true, (page) => toast(page).getByRole('button', { name: '되돌리기' }).click()]]) {
    test(`내 구성으로 저장: 둘 다 있으면 먼저 묻고, 구성 ${slot}에 덮어쓴 것은 되돌릴 수 있다`, async ({ page }) => {
        await open(page, { ...C2, ...gladius(MINE, OTHER) }, FRIEND_LINK);
        const before = await raw(page);
        // 두 번 눌러도 방금 나온 '덮어쓰기'까지 눌리지 않는다.
        await button(page, 'save').dblclick();
        await expect(notice(page)).toContainText('구성 A(1곳 변경됨)와 구성 B(1곳 변경됨)에 모두 내 구성이 있습니다. 어느 쪽에 덮어쓸까요?');
        await button(page, 'cancel').click();
        await expect(button(page, 'save')).toBeFocused();
        expect(await raw(page)).toEqual(before);

        await button(page, 'save').press('Enter');
        await expect(button(page, 'cancel')).toBeFocused();
        await notice(page).getByRole('button', { name: `구성 ${slot}에 덮어쓰기` }).click();
        await expect(toast(page)).toContainText(`구성 ${slot}에 덮어썼습니다. 이제 이 함선이 내 함선입니다.`);
        await expect(notice(page)).toHaveCount(0);
        expect(await builds(page)).toEqual({ A: MINE, B: OTHER, slot, [slot]: FRIEND });
        await undo(page);
        await expect(toast(page)).toHaveText(whole ? '덮어쓴 구성과 내 함선을 되돌렸습니다. 링크로 연 구성을 다시 보고 있습니다.' : '직전 변경을 취소했습니다.');
        expect(await builds(page)).toEqual({ A: MINE, B: OTHER, slot: whole ? 'A' : slot });
        expect(await myShip(page)).toBe(whole ? 'c2-hercules' : 'gladius');
        if (!whole) return;
        await expect(notice(page)).toContainText('링크로 연 구성입니다.');
        await expect(side(page)).toHaveText('링크로 연 구성');
        await expect(button(page, 'save')).toBeFocused();
        await page.reload();
        await expect(notice(page)).toContainText('링크로 연 구성입니다.');
        // 다시 저장할 수 있다.
        await button(page, 'save').click();
        await notice(page).getByRole('button', { name: `구성 ${slot}에 덮어쓰기` }).click();
        expect(await builds(page)).toEqual({ A: MINE, B: FRIEND, slot });
        expect(await myShip(page)).toBe('gladius');
    });
}

test('내 구성으로 저장: 이미 저장해 둔 구성과 같으면 묻지 않고 그 구성을 연다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE, FRIEND) }, FRIEND_LINK);
    await button(page, 'save').click();
    await expect(toast(page)).toHaveText('구성 B에 이미 저장되어 있는 구성입니다. 이제 이 함선이 내 함선입니다.');
    await expect(side(page)).toHaveText('구성 B');
    expect(await builds(page)).toEqual({ slot: 'B', A: MINE, B: FRIEND });
});

test('내 구성으로 저장: 브라우저에 저장하지 못하면 보던 그대로 두고 알린다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE) }, FRIEND_LINK);
    const before = await raw(page);
    await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'volt-loadout-v1') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, key, value); }; });
    await button(page, 'save').click();
    await expect(toast(page)).toContainText('이 브라우저에 저장하지 못했습니다.');
    await expect(button(page, 'save')).toBeVisible();
    await expect(side(page)).toHaveText('링크로 연 구성');
    expect(await raw(page)).toEqual(before);
    // 저장할 수 없어도 내 구성을 열었으면 새로 고칠 때 링크의 구성으로 돌아가지 않는다.
    await button(page, 'discard').click();
    await expect(notice(page)).toHaveCount(0);
    expect(await visit(page)).toBeNull();
});

test('내 구성 열기는 저장해 둔 내 구성을 연다: 보고 있던 쪽을 열고, 보는 동안 바꾼 내용은 남지 않는다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE, OTHER) }, FRIEND_LINK);
    // A 자리에 링크로 연 구성이 있고 B 는 내 구성이다. 내 구성을 보는 동안에는 저장 단추가 없다.
    await expect(side(page)).toHaveText('링크로 연 구성');
    await slotButton(page, 'B').click();
    await expect(notice(page)).toContainText('내 구성 B입니다. 링크로 연 구성(A)이 열려 있어 여기서 바꾼 내용은 저장되지 않고, 닫으면 사라집니다. 내 구성을 바꾸려면 먼저 링크로 연 구성을 닫으세요.');
    await slotButton(page, 'A').click();
    await expect(toast(page)).toHaveText('링크로 연 구성을 보고 있습니다.');
    await slotButton(page, 'B').click();
    await expect(toast(page)).toHaveText('구성 B로 바꿨습니다.');
    await expect(button(page, 'save')).toHaveCount(0);
    await page.locator('[data-loadout-reset-all]').click();
    await expect(page.locator('.loadout-shipstate')).toContainText('기본 장착 상태');
    expect(await myShip(page)).toBe('c2-hercules');
    await expect(button(page, 'discard')).toHaveText('링크로 연 구성 닫기');
    await button(page, 'discard').click();
    await expect(toast(page)).toHaveText('이제 이 함선이 내 함선입니다.');
    await expect(notice(page)).toHaveCount(0);
    await expect(side(page)).toHaveText('구성 B');
    expect(await builds(page)).toEqual({ slot: 'B', A: MINE, B: OTHER });
});

test('저장해 둔 구성이 없고 내 함선이 따로 있으면 「내 함선 열기」로 내 함선에 돌아간다', async ({ page, browser }) => {
    await open(page, C2, FRIEND_LINK);
    await expect(button(page, 'discard')).toHaveText('내 함선 열기');
    await button(page, 'discard').click();
    await expect(title(page)).toContainText('C2 허큘리스');
    await expect(notice(page)).toHaveCount(0);
    expect(await myShip(page)).toBe('c2-hercules');
    expect(await builds(page)).toEqual({ slot: 'A', A: 'stock', B: null });

    const context = await newEnglishContext(browser), english = await context.newPage();
    await open(english, C2, FRIEND_LINK);
    await expect(notice(english)).toContainText('This build was opened from a link. "My ship" and your saved builds are unchanged, and changes made here are kept only if you save them.');
    await expect(button(english, 'discard')).toHaveText('Open my ship');
    await button(english, 'save').click();
    await expect(toast(english)).toHaveText('Saved as your build. This ship is now "My ship".');
    await context.close();
});

test('부품이 없는 링크(패치 변경 사항의 「로드아웃에서 보기」): 기본 장착이라고 알리고 똑같이 지킨다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE) }, link('aegs_gladius'));
    const before = await raw(page);
    await expect(notice(page)).toContainText('링크로 연 함선의 기본 장착입니다. 내 함선과 저장해 둔 구성은 그대로이고, 여기서 바꾼 내용은 저장해야 남습니다.');
    await expect(page.locator('.loadout-shipstate')).toContainText('기본 장착 상태');
    await expect(button(page, 'discard')).toHaveText('내 구성 열기');
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(notice(page)).toContainText("This is the ship's stock loadout, opened from a link.");
    await page.evaluate(() => window.VOLT_I18N.setLang('ko'));
    // 부품을 바꾸면 더는 기본 장착이 아니다.
    await page.locator(`[data-loadout-open="${LEFT}"]`).click();
    await page.locator(`[data-loadout-pick="${OTHER}"]`).first().click();
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    expect(await raw(page)).toEqual(before);
    await button(page, 'save').click();
    await expect(toast(page)).toContainText('구성 B에 저장했습니다. 전에 만든 구성 A는 그대로 있습니다.');
    expect(await builds(page)).toEqual({ slot: 'B', A: MINE, B: OTHER });
});

test('보는 동안 다른 화면에서 내 함선을 바꿔도 링크로 연 구성은 남고, 로드아웃에서 고른 함선은 내 함선이 된다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE) }, link('misc_freelancer', `${SHIELD}=${FREELANCER.friend}`));
    await go(page, '#mining');
    await expect(page.locator('#mining.active .v-context-btn')).toContainText('C2 허큘리스');
    await page.evaluate(() => window.VOLT_JOURNEY.context.set({ ship: 'caterpillar' }));
    await go(page, '#loadout');
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect(button(page, 'discard')).toHaveText('내 함선 열기');
    expect(await myShip(page)).toBe('caterpillar');
    // 함선 목록에서 직접 고르면 그 함선과 저장해 둔 구성이 열리고 내 함선이 된다.
    await page.locator('[data-loadout-browse]').click();
    await page.locator('#loadout-ship-search').fill('gladius');
    await page.locator('[data-loadout-ship="aegs_gladius"]').click();
    await expect(title(page)).toHaveText('이지스 글라디우스');
    await expect(notice(page)).toHaveCount(0);
    expect(await myShip(page)).toBe('gladius');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: null });
});

test('링크로 연 구성은 저장해 둔 내 구성과 A/B로 바로 견주고, 그사이 저장한 로드아웃을 불러와도 내 구성은 남는다', async ({ page }) => {
    const seeds = gladius(MINE);
    seeds['volt-loadout-v1'].builds = [{ name: '예비 구성', ship: 'aegs_gladius', ...setup(OTHER), at: 1 }];
    await open(page, { ...C2, ...seeds }, FRIEND_LINK);
    await page.locator('[data-loadout-tab="compare"]').click();
    const head = page.locator('.loadout-abcompare .loadout-comparetable thead');
    await expect(head).toContainText('링크로 연 구성');
    await expect(head).toContainText('구성 A');
    await expect(page.locator('[data-loadout-ab-copy]')).toHaveCount(0); // 보는 동안에는 내 구성에 덮어쓰는 단추를 두지 않는다
    await page.locator('[data-loadout-tab="slots"]').click();
    await page.locator('[data-loadout-builds-toggle]').click();
    await page.locator('[data-loadout-build-load="0"]').click();
    await expect.poll(() => builds(page)).toEqual({ slot: 'B', A: MINE, B: OTHER }); // 함선을 다시 읽은 뒤에 적힌다
    await expect(notice(page)).toHaveCount(0);
});

test('링크를 보던 중 저장한 로드아웃을 불러와 내 구성을 덮으면 알리고, 되돌릴 수 있다', async ({ page }) => {
    const seeds = gladius(MINE, OTHER);
    seeds['volt-loadout-v1'].builds = [{ name: '예비 구성', ship: 'aegs_gladius', ...setup(FRIEND), at: 1 }];
    await open(page, { ...C2, ...seeds }, link('aegs_gladius'));
    await page.locator('[data-loadout-builds-toggle]').click();
    await page.locator('[data-loadout-build-load="0"]').click();
    await expect(toast(page)).toContainText('구성 A에 덮어썼습니다. 이제 이 함선이 내 함선입니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: FRIEND, B: OTHER });
    await toast(page).getByRole('button', { name: '되돌리기' }).click();
    await expect(toast(page)).toHaveText('직전 변경을 취소했습니다. 내 함선은 계속 이지스 글라디우스입니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: OTHER });
});

for (const width of [1440, 360]) test(`${width}px: 링크 안내와 질문은 가로로 넘치지 않고 접근성 검사를 통과한다`, async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width, height: 800 });
    await open(page, { ...C2, ...gladius(MINE, OTHER) }, FRIEND_LINK);
    const check = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const audit = await new AxeBuilder({ page }).include('.loadout-shared-notice').analyze();
        expect(audit.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact))).toEqual([]);
        if (width === 360) for (const box of await notice(page).getByRole('button').evaluateAll((list) => list.map((el) => el.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
    };
    await check();
    await button(page, 'save').click();
    await expect(page.getByRole('group', { name: /어느 쪽에 덮어쓸까요\?$/ })).toBeVisible();
    await check();
    expect(errors).toEqual([]);
});

// 새로 고침: 주소의 값은 연 뒤에 지우므로, 보는 동안만 이 탭에 적어 둔 것(sessionStorage 'volt-loadout-visit')으로 되살린다.
const visit = (page) => page.evaluate(() => window.sessionStorage.getItem('volt-loadout-visit'));

test('새로 고쳐도 링크로 연 구성이 다시 나온다: 바꿔 본 부품은 남지 않고, 저장해 둔 것과 내 함선은 그대로다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await open(page, { ...C2, ...gladius(MINE) }, FRIEND_LINK);
    const before = await raw(page), shield = page.locator(`.loadout-slot[data-loadout-slot="${LEFT}"]`), received = await shield.innerText();
    await expect(page).toHaveURL(/\/#loadout$/);
    await page.locator(`[data-loadout-open="${LEFT}"]`).click();
    await page.locator(`[data-loadout-pick="${OTHER}"]`).first().click();
    await expect(shield).not.toHaveText(received);
    // 두 번 새로 고쳐도 같다. 다른 화면에서 새로 고치고 돌아와도 같다.
    for (const hash of ['#loadout', '#loadout', '#mining']) {
        await go(page, hash);
        await page.reload();
        if (hash !== '#loadout') { await expect(page.locator(`${hash}.active`)).toBeVisible(); await go(page, '#loadout'); }
        await expect(title(page)).toHaveText('이지스 글라디우스');
        await expect(notice(page)).toContainText('링크로 연 구성입니다.');
        await expect(side(page)).toHaveText('링크로 연 구성');
        await expect(shield).toHaveText(received, { useInnerText: true });
        await expect(page).toHaveURL(/\/#loadout$/);
        expect(await raw(page)).toEqual(before);
    }
    expect(errors).toEqual([]);
});

for (const [name, leave, ship, slots] of [
    ['저장한', (page) => button(page, 'save').click(), '이지스 글라디우스', { slot: 'B', A: MINE, B: FRIEND }],
    ['내 구성을 연', (page) => button(page, 'discard').click(), '이지스 글라디우스', { slot: 'A', A: MINE, B: null }],
    ['다른 함선을 고른', async (page) => {
        await page.locator('[data-loadout-browse]').click();
        await page.locator('#loadout-ship-search').fill('freelancer');
        await page.locator('[data-loadout-ship="misc_freelancer"]').click();
    }, 'MISC 프리랜서', { slot: 'A', A: MINE, B: null }],
]) {
    test(`링크로 연 구성을 ${name} 뒤에 새로 고치면 그것이 열리고, 받은 구성으로 돌아가지 않는다`, async ({ page }) => {
        await open(page, { ...C2, ...gladius(MINE) }, FRIEND_LINK);
        expect(await visit(page)).toContain('loadout=aegs_gladius');
        await leave(page);
        await expect(title(page)).toHaveText(ship);
        await expect(notice(page)).toHaveCount(0);
        expect(await visit(page)).toBeNull();
        await page.reload();
        await expect(title(page)).toHaveText(ship);
        await expect(notice(page)).toHaveCount(0);
        expect(await builds(page)).toEqual(slots);
    });
}

test('보던 중에 다른 링크를 열면 새 링크가 이기고, 새로 고쳐도 새 링크의 구성이 나온다', async ({ page }) => {
    await open(page, C2, FRIEND_LINK);
    await gotoSection(page, link('misc_freelancer', `${SHIELD}=${FREELANCER.friend}`));
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    await page.reload();
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    expect(await myShip(page)).toBe('c2-hercules');
});

test('탭에 적어 둘 수 없는 브라우저에서도 링크는 열리고, 새로 고치면 내 함선이 열린다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.addInitScript(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) { if (key === 'volt-loadout-visit') throw new DOMException('blocked', 'QuotaExceededError'); return set.call(this, key, value); };
    });
    await open(page, C2, FRIEND_LINK);
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    await page.reload();
    await expect(title(page)).toContainText('C2 허큘리스');
    await expect(notice(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});

const MY_GLADIUS = { 'volt-helper-state-v1': { v: 1, ship: 'gladius' } };

test('링크는 새 탭에서 열린다: 그 탭에서 저장한 구성은 먼저 열어 둔 탭에서 부품을 바꿔도 사라지지 않는다', async ({ page }) => {
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, '#loadout');
    await pick(page, OTHER);
    const undo = page.locator('[data-loadout-undo]');
    await expect(undo).toBeEnabled();
    const second = await page.context().newPage();
    // 다른 함선을 저장한 것은 이 탭과 관계가 없다: 되돌리기도 그대로다.
    await open(second, {}, link('misc_freelancer', `${SHIELD}=${FREELANCER.friend}`));
    await button(second, 'save').click();
    await expect(toast(second)).toContainText('내 구성으로 저장했습니다.');
    await expect(undo).toBeEnabled();
    await expect(title(page)).toHaveText('이지스 글라디우스');
    // 이 함선의 구성 B 로 저장하면 이 탭도 그 구성을 보여 주고, 여기서 바꾼 부품은 B 에만 적힌다.
    await gotoSection(second, FRIEND_LINK);
    await button(second, 'save').click();
    await expect(toast(second)).toContainText('구성 B에 저장했습니다.');
    await expect(slotButton(page, 'B')).toHaveAttribute('aria-pressed', 'true');
    expect(await builds(page)).toEqual({ slot: 'B', A: OTHER, B: FRIEND });
    await pick(page, MINE);
    expect(await builds(page)).toEqual({ slot: 'B', A: OTHER, B: MINE });
});

test('저장한 로드아웃을 다른 함선 위에 불러와도 그 함선의 내 구성은 말없이 사라지지 않는다', async ({ page }) => {
    const saved = (name, part) => ({ name, ship: 'misc_freelancer', overrides: { [SHIELD]: part }, off: {}, operation: {}, at: 1 });
    await open(page, { ...MY_GLADIUS, 'volt-loadout-v1': { ship: 'aegs_gladius', sets: { misc_freelancer: { [SHIELD]: FREELANCER.mine } }, builds: [saved('예비 1', FREELANCER.friend), saved('예비 2', FREELANCER.other)] } }, '#loadout');
    const load = async (index) => { await page.locator('[data-loadout-builds-toggle]').click(); await page.locator(`[data-loadout-build-load="${index}"]`).click(); await expect(title(page)).toHaveText('MISC 프리랜서'); };
    const mine = () => builds(page, 'misc_freelancer', SHIELD);
    // 빈 쪽이 있으면 거기에 놓는다.
    await load(0);
    await expect.poll(mine).toEqual({ slot: 'B', A: FREELANCER.mine, B: FREELANCER.friend });
    // 둘 다 차 있으면 지금 쓰는 쪽을 덮는다: 알리고, 되돌릴 수 있다.
    await page.locator('[data-loadout-browse]').click();
    await choose(page, 'gladius', 'aegs_gladius');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    await load(1);
    await expect(toast(page)).toContainText('구성 B에 덮어썼습니다. 이제 이 함선이 내 함선입니다.');
    expect(await mine()).toEqual({ slot: 'B', A: FREELANCER.mine, B: FREELANCER.other });
    // 머리의 되돌리기 단추가 없는 장바구니 탭에서도 알림의 단추는 정말로 되돌린다.
    await page.locator('[data-loadout-tab="cart"]').click();
    await expect(page.locator('[data-loadout-undo]')).toHaveCount(0);
    await toast(page).getByRole('button', { name: '되돌리기' }).click();
    await expect(toast(page)).toHaveText('직전 변경을 취소했습니다. 내 함선은 계속 MISC 프리랜서입니다.');
    expect(await mine()).toEqual({ slot: 'B', A: FREELANCER.mine, B: FREELANCER.friend });
    // 이미 A 에 있는 구성을 불러오면 그쪽을 연다: 같은 구성을 두 벌 만들거나 다른 쪽을 덮지 않는다.
    await page.locator('[data-loadout-tab="slots"]').click();
    await slotButton(page, 'A').click();
    await page.locator('[data-loadout-builds-toggle]').click();
    await page.locator('#loadout-build-name').fill('예비 3');
    await page.locator('[data-loadout-build-save]').click();
    await page.locator('[data-loadout-browse]').click();
    await choose(page, 'gladius', 'aegs_gladius');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    await page.locator('[data-loadout-build-load] strong').filter({ hasText: '예비 3' }).click(); // 목록은 열린 채로 남아 있다
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect.poll(mine).toEqual({ slot: 'A', A: FREELANCER.mine, B: FREELANCER.friend });
    await expect(toast(page).getByRole('button')).toHaveCount(0);
});

test('링크를 받는 동안 다른 함선을 고르면 그 함선이 남는다: 언어를 바꾸거나 새로 고쳐도 링크의 구성이 되살아나지 않는다', async ({ page }) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/data/loadout/ships/misc_freelancer.json**', async (route) => { await held; await route.continue(); });
    await open(page, C2, link('misc_freelancer', `${SHIELD}=${FREELANCER.friend}`), { loading: true });
    await choose(page, 'gladius', 'aegs_gladius');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    release();
    await expect(page).toHaveURL(/\/#loadout$/);
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(title(page)).toHaveText('Aegis Gladius');
    await expect(notice(page)).toHaveCount(0);
    await page.reload();
    await expect(title(page)).toHaveText('Aegis Gladius');
    await expect(notice(page)).toHaveCount(0);
    expect(await myShip(page)).toBe('gladius');
});

test('링크의 함선이 게임 자료에서 빠졌으면 그렇다고 알리고 내 함선을 연다. 새로 고치면 다시 알리지 않는다', async ({ page }) => {
    await open(page, C2, link('anvl_ballista_dunestalker', `${SHIELD}=${FRIEND}`));
    await expect(toast(page)).toHaveText('링크의 함선이 지금 게임 자료에 없어 받은 구성을 열 수 없습니다.');
    await expect(title(page)).toContainText('C2 허큘리스');
    await expect(notice(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/#loadout$/);
    expect(await myShip(page)).toBe('c2-hercules');
    await page.reload();
    await expect(title(page)).toContainText('C2 허큘리스');
    await expect(toast(page)).toHaveCount(0);
});

test('처음 온 방문자가 링크를 열면 「내 구성 열기」를 두지 않는다: 열 것이 없는데 누르면 기본 장착이 열리고 내 함선이 정해졌다', async ({ page }) => {
    await open(page, {}, FRIEND_LINK);
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    await expect(notice(page).getByRole('button')).toHaveText(['내 구성으로 저장']);
    expect(await myShip(page)).toBeNull();
    await button(page, 'save').click();
    await expect(toast(page)).toHaveText('내 구성으로 저장했습니다. 이제 이 함선이 내 함선입니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: FRIEND, B: null });
});

test('덮어쓴 뒤에 다른 것을 바꿨으면 알림의 「되돌리기」는 되돌리지 않고, 그렇다고 알린다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE, OTHER) }, FRIEND_LINK);
    await button(page, 'save').click();
    await notice(page).getByRole('button', { name: '구성 B에 덮어쓰기' }).click();
    const undo = toast(page).getByRole('button', { name: '되돌리기' });
    await expect(undo).toBeVisible();
    await page.locator('[data-loadout-browse]').click();
    await choose(page, 'freelancer', 'misc_freelancer');
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await undo.click();
    await expect(toast(page)).toHaveText('그 뒤에 다른 것을 바꿔서 되돌리지 않았습니다.');
    expect(await builds(page)).toEqual({ slot: 'B', A: MINE, B: FRIEND });
    expect(await myShip(page)).toBe('freelancer');
});

test('덮어쓴 뒤에 다른 화면에서 고른 내 함선은 「되돌리기」가 바꾸지 않는다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE, OTHER) }, FRIEND_LINK);
    await button(page, 'save').click();
    await notice(page).getByRole('button', { name: '구성 B에 덮어쓰기' }).click();
    await expect(toast(page)).toContainText('이제 이 함선이 내 함선입니다.');
    await go(page, '#ships');
    await page.evaluate(() => window.VOLT_JOURNEY.context.set({ ship: 'caterpillar' }));
    await toast(page).getByRole('button', { name: '되돌리기' }).click();
    await expect(toast(page)).toHaveText('덮어쓴 구성을 되돌렸습니다. 링크로 연 구성을 다시 보고 있습니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: OTHER });
    expect(await myShip(page)).toBe('caterpillar');
});

test('전체 초기화의 「되돌리기」는 장바구니 탭에서도 되돌린다', async ({ page }) => {
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, '#loadout');
    await page.locator('[data-loadout-reset-all]').first().click();
    expect(await builds(page)).toEqual({ slot: 'A', A: 'stock', B: null });
    await page.locator('[data-loadout-tab="cart"]').click();
    await toast(page).getByRole('button', { name: '되돌리기' }).click();
    await expect(toast(page)).toHaveText('직전 변경을 취소했습니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: null });
});

test('링크를 받지 못한 채 다른 화면에 다녀와도 링크를 버리지 않고 다시 연다', async ({ page }) => {
    let broken = true;
    await page.route('**/data/loadout/ships/aegs_gladius.json**', (route) => (broken ? route.fulfill({ status: 503, body: '' }) : route.continue()));
    await open(page, C2, FRIEND_LINK, { loading: true });
    await expect(page.locator('[data-loadout-retry]')).toBeVisible();
    await go(page, '#mining');
    await expect(page.locator('#mining')).toBeVisible();
    broken = false;
    await go(page, '#loadout');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    expect(await myShip(page)).toBe('c2-hercules');
});

test('링크를 받는 동안 고른 함선을 받지 못했으면 「다시 시도」는 링크가 아니라 고른 함선을 연다', async ({ page }) => {
    let broken = true;
    await page.route('**/data/loadout/ships/aegs_gladius.json**', () => { /* 링크의 함선은 끝내 오지 않는다 */ });
    await page.route('**/data/loadout/ships/misc_freelancer.json**', (route) => (broken ? route.fulfill({ status: 503, body: '' }) : route.continue()));
    await open(page, C2, FRIEND_LINK, { loading: true });
    await choose(page, 'freelancer', 'misc_freelancer');
    await expect(page.locator('[data-loadout-retry]')).toBeVisible();
    broken = false;
    await page.locator('[data-loadout-retry]').click();
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect(notice(page)).toHaveCount(0);
    expect(await myShip(page)).toBe('freelancer');
});

for (const width of [1440, 390]) test(`${width}px 탭 둘: 열어 둔 부품 창의 자리가 다른 탭에서 없어지면 창을 닫고 화면도 다시 스크롤된다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const mount = { hardpoint_gun_nose: '5eeb75ed-8fd9-488f-b5ff-c88d85d2adb3' };
    await open(page, { ...MY_GLADIUS, 'volt-loadout-v1': { ship: 'aegs_gladius', builds: [{ name: '다른 마운트', ship: 'aegs_gladius', overrides: mount, off: {}, operation: {}, at: 1 }] } }, '#loadout');
    const second = await page.context().newPage();
    await open(second, {}, '#loadout');
    await page.locator('[data-loadout-open="hardpoint_gun_nose/hardpoint_class_2"]').first().evaluate((node) => node.click());
    const locked = () => page.evaluate(() => getComputedStyle(document.body).overflow === 'hidden' || document.body.className.includes('open') || document.documentElement.className.includes('open'));
    await expect(page.locator('.loadout-picker').first()).toBeVisible();
    expect(await locked()).toBe(true);
    await second.locator('[data-loadout-builds-toggle]').click();
    await second.locator('[data-loadout-build-load="0"]').click();
    await expect(page.locator('.loadout-picker')).toHaveCount(0);
    expect(await locked()).toBe(false);
});

test('탭 둘: 저장한 로드아웃 목록이 열려 있으면 다른 탭에서 저장한 것이 바로 보이고, 「지우기」는 보이는 그 구성을 지운다', async ({ page }) => {
    const saved = (name) => ({ name, ship: 'aegs_gladius', overrides: { [LEFT]: MINE }, off: {}, operation: {}, at: 1 });
    await open(page, { ...MY_GLADIUS, 'volt-loadout-v1': { ship: 'aegs_gladius', builds: [saved('하나'), saved('둘')] } }, '#loadout');
    const names = page.locator('[data-loadout-build-load] strong');
    await page.locator('[data-loadout-builds-toggle]').click();
    await expect(names).toHaveText(['하나', '둘']);
    const second = await page.context().newPage();
    await open(second, {}, '#loadout');
    await second.locator('[data-loadout-builds-toggle]').click();
    await second.locator('#loadout-build-name').fill('새것');
    await second.locator('[data-loadout-build-save]').click();
    await expect(names).toHaveText(['새것', '하나', '둘']);
    await page.locator('.loadout-buildlist li', { hasText: '하나' }).locator('[data-loadout-build-delete]').click();
    await expect(names).toHaveText(['새것', '둘']);
});

test('다른 탭을 따라 다시 그리는 탭은 내 함선을 바꾸지 않는다', async ({ page }) => {
    await open(page, { ...MY_GLADIUS, ...gladius(MINE, OTHER) }, '#loadout');
    // window.open 으로 연 탭은 같은 프로세스에서 돈다: 뒤의 탭이 저장소 소식을 바로 받는다.
    const [second] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open('about:blank'); })]);
    await open(second, {}, '#ships', { loading: true });
    await second.evaluate(() => window.VOLT_JOURNEY.context.set({ ship: 'c2-hercules' }));
    await gotoSection(second, FRIEND_LINK);
    await button(second, 'save').click();
    await notice(second).getByRole('button', { name: '구성 B에 덮어쓰기' }).click();
    await toast(second).getByRole('button', { name: '되돌리기' }).click();
    await expect(toast(second)).toHaveText('덮어쓴 구성과 내 함선을 되돌렸습니다. 링크로 연 구성을 다시 보고 있습니다.');
    await expect(slotButton(page, 'A')).toHaveAttribute('aria-pressed', 'true');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: OTHER });
    expect(await myShip(page)).toBe('c2-hercules');
});

test('링크를 보는 동안 다른 탭이 빈 쪽을 채웠으면 저장할 때 먼저 묻는다', async ({ page }) => {
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, FRIEND_LINK);
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    const second = await page.context().newPage();
    await open(second, {}, link('aegs_gladius', `${LEFT}=${OTHER}`));
    await button(second, 'save').click();
    await expect(toast(second)).toContainText('구성 B에 저장했습니다.');
    await button(page, 'save').click();
    await expect(notice(page)).toContainText('어느 쪽에 덮어쓸까요?');
    expect(await builds(page)).toEqual({ slot: 'B', A: MINE, B: OTHER });
});

test('게임 자료에서 빠진 함선의 링크를 처음 온 방문자가 열어도 이유를 알리고 주소를 정리한다', async ({ page }) => {
    await open(page, {}, link('anvl_ballista_dunestalker'), { loading: true });
    await expect(toast(page)).toHaveText('링크의 함선이 지금 게임 자료에 없어 받은 구성을 열 수 없습니다.');
    await expect(page).toHaveURL(/\/#loadout$/);
    await expect(page.locator('#loadout-ship-search')).toBeVisible();
    expect(await myShip(page)).toBeNull();
});

test('링크를 보다가 함선DB에서 새로 고친 뒤에도 그 함선의 로드아웃 단추는 보던 구성으로 돌아가고 내 함선은 그대로다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE) }, FRIEND_LINK);
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    const window_ = page.locator('#global-modal.active');
    const reloadAt = async (hash) => { await go(page, hash); await expect(window_).toBeVisible(); await page.reload(); await expect(window_).toBeVisible(); };
    await reloadAt('#ships?ship=gladius');
    await window_.locator('[data-volt-open="loadout"]').click();
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    expect(await myShip(page)).toBe('c2-hercules');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: null });
    // 다른 함선의 로드아웃 단추는 전과 같다: 그 함선을 열고, 그 함선이 내 함선이 된다.
    await reloadAt('#ships?ship=freelancer');
    await window_.locator('[data-volt-open="loadout"]').click();
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect(notice(page)).toHaveCount(0);
    expect(await myShip(page)).toBe('freelancer');
    await page.reload();
    await expect(title(page)).toHaveText('MISC 프리랜서');
    await expect(notice(page)).toHaveCount(0);
});

test('덮어쓰기를 되돌리면 내 함선에 골라 둔 카고 모듈도 돌아온다', async ({ page }) => {
    await open(page, { 'volt-helper-state-v1': { v: 1, ship: 'retaliator', cargoConfig: 'retaliator-both' }, ...gladius(MINE, OTHER) }, FRIEND_LINK);
    await button(page, 'save').click();
    await notice(page).getByRole('button', { name: '구성 B에 덮어쓰기' }).click();
    await expect.poll(() => myShip(page)).toBe('gladius');
    await toast(page).getByRole('button', { name: '되돌리기' }).click();
    await expect(toast(page)).toContainText('덮어쓴 구성과 내 함선을 되돌렸습니다.');
    const kept = await page.evaluate(() => JSON.parse(window.localStorage.getItem('volt-helper-state-v1')));
    expect([kept.ship, kept.cargoConfig]).toEqual(['retaliator', 'retaliator-both']);
});

// 받지 못한 뒤 · 받는 동안 · 다른 탭을 따른 뒤 -----------------------------------------
const SHIP_FILE = (cls) => `**/data/loadout/ships/${cls}.json**`;
const shipWindow = (page) => page.locator('#global-modal.active');
const setMyShip = (page, ship) => page.evaluate((id) => window.VOLT_JOURNEY.context.set({ ship: id }), ship);

test('저장한 로드아웃의 함선이 게임 자료에서 빠졌으면 까닭을 알리고, 보던 함선은 그대로 둔다', async ({ page }) => {
    const gone = { name: '빠진 함선', ship: 'anvl_ballista_dunestalker', overrides: {}, off: {}, operation: {}, at: 1 };
    await open(page, { ...MY_GLADIUS, 'volt-loadout-v1': { ...gladius(MINE)['volt-loadout-v1'], builds: [gone] } }, '#loadout');
    await page.locator('[data-loadout-builds-toggle]').click();
    await page.locator('[data-loadout-build-load="0"]').click();
    await expect(toast(page)).toHaveText('저장된 구성의 함선이 지금 게임 자료에 없어 열 수 없습니다. 다른 함선을 골라 주세요.');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    await expect(page.locator('.loadout-error')).toHaveCount(0);
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: null });
    expect(await myShip(page)).toBe('gladius');
});

for (const width of [1440, 390]) test(`${width}px: 고른 함선을 끝내 받지 못해도 보던 구성으로 돌아갈 수 있다: 링크에서 바꾼 부품도 남아 있다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route(SHIP_FILE('misc_freelancer'), (route) => route.fulfill({ status: 503, body: '' }));
    await open(page, { ...C2, ...gladius(MINE) }, FRIEND_LINK);
    await expandEquipment(page);
    await pick(page, OTHER);
    const changed = page.locator(`.loadout-slot[data-loadout-slot="${LEFT}"]`), shown = await changed.innerText();
    await page.locator('[data-loadout-browse]').click();
    await choose(page, 'freelancer', 'misc_freelancer');
    await expect(page.locator('.loadout-error')).toContainText('로드아웃 자료를 불러오지 못했습니다.');
    await page.locator('[data-loadout-retry]').click(); // 다시 받아도 안 된다
    const back = page.getByRole('button', { name: '보던 함선으로 돌아가기: 이지스 글라디우스' });
    await expect(back).toBeVisible();
    expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(width === 390 ? 40 : 24);
    await back.click();
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    expect(await changed.innerText()).toBe(shown);
    await expect(page.locator('[data-loadout-browse]')).toBeFocused();
    expect(await myShip(page)).toBe('c2-hercules');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: null });
});

test('다른 함선을 받지 못한 안내가 떠 있어도 함선DB의 로드아웃 단추는 보던 함선을 연다', async ({ page }) => {
    await page.route(SHIP_FILE('misc_freelancer'), (route) => route.fulfill({ status: 503, body: '' }));
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, '#loadout');
    await page.locator('[data-loadout-browse]').click();
    await choose(page, 'freelancer', 'misc_freelancer');
    await expect(page.locator('.loadout-error')).toBeVisible();
    await go(page, '#ships?ship=gladius');
    await shipWindow(page).locator('[data-volt-open="loadout"]').click();
    await expect(title(page)).toHaveText('이지스 글라디우스');
    await expect(page.locator('.loadout-error')).toHaveCount(0);
});

test('다른 화면에서 고른 내 함선은 그 자료를 받지 못해도, 보던 함선으로 돌아가도 그대로다', async ({ page }) => {
    await page.route(SHIP_FILE('misc_freelancer'), (route) => route.fulfill({ status: 503, body: '' }));
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, '#loadout');
    await go(page, '#mining');
    await setMyShip(page, 'freelancer');
    await go(page, '#loadout');
    await expect(page.locator('.loadout-error')).toBeVisible();
    expect(await myShip(page)).toBe('freelancer');
    await page.locator('[data-loadout-error-back]').click();
    await expect(title(page)).toHaveText('이지스 글라디우스');
    expect(await myShip(page)).toBe('freelancer');
});

test('처음 온 방문자가 고른 함선을 받지 못하면 함선 목록으로 돌아갈 수 있다', async ({ page }) => {
    await page.route(SHIP_FILE('misc_freelancer'), (route) => route.fulfill({ status: 503, body: '' }));
    await open(page, {}, '#loadout', { loading: true });
    await choose(page, 'freelancer', 'misc_freelancer');
    await expect(page.locator('.loadout-error')).toBeVisible();
    await page.getByRole('button', { name: '함선 선택', exact: true }).click();
    await expect(page.locator('.loadout-error')).toHaveCount(0);
    await choose(page, 'gladius', 'aegs_gladius');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    expect(await myShip(page)).toBe('gladius');
});

test('목록에서 고른 함선을 다 받기 전에 다른 화면으로 가도 그 함선이 내 함선이 된다. 그사이 다른 함선을 고르면 그것이 남는다', async ({ page }) => {
    let send = null;
    await page.route(SHIP_FILE('misc_freelancer'), async (route) => { await new Promise((resolve) => { send = resolve; }); await route.continue(); });
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, '#loadout');
    await page.locator('[data-loadout-browse]').click();
    await choose(page, 'freelancer', 'misc_freelancer');
    await go(page, '#mining');
    await expect.poll(() => Boolean(send)).toBe(true);
    expect(await myShip(page)).toBe('gladius');
    send();
    await expect.poll(() => myShip(page)).toBe('freelancer');
    await go(page, '#loadout');
    await expect(title(page)).toHaveText(/프리랜서/);
    // 받는 동안 다른 화면에서 다른 함선을 골랐다.
    await page.route(SHIP_FILE('misc_prospector'), async (route) => { await new Promise((resolve) => { send = resolve; }); await route.continue(); });
    send = null;
    await page.locator('[data-loadout-browse]').click();
    await choose(page, 'prospector', 'misc_prospector');
    await go(page, '#mining');
    await setMyShip(page, 'c2-hercules');
    await expect.poll(() => Boolean(send)).toBe(true);
    const arrived = page.waitForResponse(/misc_prospector\.json/);
    send();
    await arrived;
    await page.waitForTimeout(300);
    expect(await myShip(page)).toBe('c2-hercules');
});

test('첫 함선을 받지 못한 채 다른 화면에서 내 함선을 바꾸면, 돌아왔을 때 바꾼 함선이 열린다', async ({ page }) => {
    let broken = true;
    await page.route(SHIP_FILE('aegs_gladius'), (route) => (broken ? route.fulfill({ status: 503, body: '' }) : route.continue()));
    await open(page, MY_GLADIUS, '#loadout', { loading: true });
    await expect(page.locator('[data-loadout-retry]')).toBeVisible();
    broken = false;
    await go(page, '#mining');
    await setMyShip(page, 'c2-hercules');
    await go(page, '#loadout');
    await expect(title(page)).toContainText('C2 허큘리스');
    expect(await myShip(page)).toBe('c2-hercules');
});

test('바꾸지 않고 돌아오면 받지 못한 그 함선을 다시 받는다: 링크를 받는 동안 고른 함선도 같다', async ({ page }) => {
    let broken = true;
    await page.route(SHIP_FILE('aegs_gladius'), () => { /* 링크의 함선은 끝내 오지 않는다 */ });
    await page.route(SHIP_FILE('misc_freelancer'), (route) => (broken ? route.fulfill({ status: 503, body: '' }) : route.continue()));
    await open(page, C2, FRIEND_LINK, { loading: true });
    await choose(page, 'freelancer', 'misc_freelancer');
    await expect(page.locator('[data-loadout-retry]')).toBeVisible();
    broken = false;
    await go(page, '#mining');
    await expect(page.locator('#mining')).toBeVisible();
    await go(page, '#loadout');
    await expect(title(page)).toHaveText('MISC 프리랜서');
});

test('기본 자료를 받지 못한 링크도 로드아웃으로 돌아오면 다시 받는다', async ({ page }) => {
    let broken = true;
    await page.route('**/data/loadout/index.json**', (route) => (broken ? route.fulfill({ status: 503, body: '' }) : route.continue()));
    await open(page, C2, FRIEND_LINK, { loading: true });
    await expect(page.locator('[data-loadout-retry]')).toBeVisible();
    broken = false;
    await go(page, '#mining');
    await expect(page.locator('#mining')).toBeVisible();
    await go(page, '#loadout');
    await expect(notice(page)).toContainText('링크로 연 구성입니다.');
    expect(await myShip(page)).toBe('c2-hercules');
});

const RETALIATOR = { 'volt-helper-state-v1': { v: 1, ship: 'retaliator', cargoConfig: 'retaliator-both' }, ...gladius(MINE) };
const kept = async (page) => { const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('volt-helper-state-v1'))); return [stored.ship, stored.cargoConfig]; };
test('링크를 받지 못했을 때도 그 함선의 로드아웃 단추는 링크를 열고, 내 함선과 화물 모듈은 그대로다', async ({ page }) => {
    let broken = true;
    await page.route(SHIP_FILE('aegs_gladius'), (route) => (broken ? route.fulfill({ status: 503, body: '' }) : route.continue()));
    await open(page, RETALIATOR, FRIEND_LINK, { loading: true });
    await expect(page.locator('[data-loadout-retry]')).toBeVisible();
    await go(page, '#ships?ship=gladius');
    await shipWindow(page).locator('[data-volt-open="loadout"]').click(); // 아직 받지 못한다
    await expect(toast(page)).toHaveText('함선 자료를 불러오지 못했습니다.');
    expect(await kept(page)).toEqual(['retaliator', 'retaliator-both']);
    broken = false;
    await shipWindow(page).locator('[data-volt-open="loadout"]').click();
    await expect(notice(page)).toContainText('내 함선과 저장해 둔 구성은 그대로이고');
    expect(await kept(page)).toEqual(['retaliator', 'retaliator-both']);
});

test('새로 고친 뒤 자료가 늦어 로드아웃 단추를 두 번 눌러도 내 함선은 그대로다', async ({ page }) => {
    await open(page, RETALIATOR, FRIEND_LINK);
    await go(page, '#ships?ship=gladius');
    await expect(shipWindow(page)).toBeVisible();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(SHIP_FILE('aegs_gladius'), async (route) => { await held; await route.continue(); });
    await page.reload();
    const press = shipWindow(page).locator('[data-volt-open="loadout"]');
    const asked = page.waitForRequest((request) => request.url().includes('/ships/aegs_gladius.json'));
    await press.click();
    await asked;
    await press.click();
    release();
    await expect(notice(page)).toContainText('내 함선과 저장해 둔 구성은 그대로이고');
    expect(await kept(page)).toEqual(['retaliator', 'retaliator-both']);
});

test('로드아웃 단추가 자료를 받는 동안 다른 화면에서 고른 내 함선은 그대로 남는다', async ({ page }) => {
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, FRIEND_LINK);
    await go(page, '#ships?ship=freelancer');
    await expect(shipWindow(page)).toBeVisible();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(SHIP_FILE('misc_freelancer'), async (route) => { await held; await route.continue(); });
    await page.reload();
    const asked = page.waitForRequest((request) => request.url().includes('/ships/misc_freelancer.json')), got = page.waitForResponse((response) => response.url().includes('/ships/misc_freelancer.json'));
    await shipWindow(page).locator('[data-volt-open="loadout"]').click();
    await asked;
    await go(page, '#mining');
    await setMyShip(page, 'c2-hercules');
    release();
    await got;
    await page.waitForTimeout(300);
    expect(await myShip(page)).toBe('c2-hercules');
    await go(page, '#loadout');
    await expect(title(page)).toContainText('C2 허큘리스');
});

test('덮어쓴 구성을 되돌린 뒤의 알림은 그사이 바뀐 내 함선을 틀리게 적지 않는다', async ({ page }) => {
    const saved = { name: '친구 것', ship: 'misc_freelancer', overrides: { [SHIELD]: FREELANCER.friend }, off: {}, operation: {}, at: 1 };
    const side = (part) => ({ overrides: { [SHIELD]: part }, off: {}, operation: {} });
    await open(page, { ...MY_GLADIUS, 'volt-loadout-v1': { ship: 'aegs_gladius', sets: { misc_freelancer: { [SHIELD]: FREELANCER.mine } }, alt: { misc_freelancer: { slot: 'A', ...side(FREELANCER.other) } }, builds: [saved] } }, '#loadout');
    await page.locator('[data-loadout-builds-toggle]').click();
    await page.locator('[data-loadout-build-load="0"]').click();
    await expect(title(page)).toHaveText('MISC 프리랜서');
    const undo = toast(page).getByRole('button', { name: '되돌리기' });
    await expect(undo).toBeVisible();
    await go(page, '#mining');
    await setMyShip(page, 'c2-hercules');
    await undo.click();
    await expect(toast(page)).toHaveText('직전 변경을 취소했습니다.');
    expect(await builds(page, 'misc_freelancer', SHIELD)).toEqual({ slot: 'A', A: FREELANCER.mine, B: FREELANCER.other });
    expect(await myShip(page)).toBe('c2-hercules');
});

test('보고 있던 내 구성 위에 저장한 로드아웃을 불러오면 알리고 되돌릴 수 있다. 이미 저장해 둔 구성이었으면 알리지 않는다', async ({ page }) => {
    const saved = (name, part) => ({ name, ship: 'aegs_gladius', overrides: { [LEFT]: part }, off: {}, operation: {}, at: 1 });
    const mine = gladius(MINE, OTHER)['volt-loadout-v1'];
    await open(page, { ...MY_GLADIUS, 'volt-loadout-v1': { ...mine, builds: [saved('친구 것', FRIEND), saved('예비', OTHER)] } }, '#loadout');
    const load = async (index) => { if (!await page.locator('[data-loadout-build-load]').count()) await page.locator('[data-loadout-builds-toggle]').click(); await page.locator(`[data-loadout-build-load="${index}"]`).click(); };
    await load(0);
    await expect(toast(page)).toContainText('구성 A에 덮어썼습니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: FRIEND, B: OTHER });
    await toast(page).getByRole('button', { name: '되돌리기' }).click();
    await expect(toast(page)).toHaveText('직전 변경을 취소했습니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: OTHER });
    expect(await myShip(page)).toBe('gladius');
    await load(0);
    await expect(toast(page)).toContainText('구성 A에 덮어썼습니다.');
    await page.evaluate(() => document.getElementById('toast').classList.remove('visible'));
    await load(1); // '친구 것'은 목록에 남아 있다: 잃는 것이 없다
    await expect.poll(() => builds(page)).toEqual({ slot: 'A', A: OTHER, B: OTHER });
    await expect(toast(page)).toHaveCount(0);
    // 이어서 두 개를 불러왔어도 처음의 내 구성까지 되돌아간다.
    await page.locator('[data-loadout-undo]').first().click();
    expect(await builds(page)).toEqual({ slot: 'A', A: FRIEND, B: OTHER });
    await page.locator('[data-loadout-undo]').first().click();
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: OTHER });
});

test('저장 공간이 없어 저장하지 못했으면 덮어썼다고 하지 않고, 저장하지 못했다고 알린다', async ({ page }) => {
    const build = { name: '친구 것', ship: 'aegs_gladius', overrides: { [LEFT]: FRIEND }, off: {}, operation: {}, at: 1 };
    await open(page, { ...MY_GLADIUS, 'volt-loadout-v1': { ...gladius(MINE)['volt-loadout-v1'], builds: [build] } }, '#loadout');
    await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'volt-loadout-v1') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, key, value); }; });
    await page.locator('[data-loadout-builds-toggle]').click();
    await page.locator('[data-loadout-build-load="0"]').click();
    await expect(toast(page)).toContainText('이 브라우저에 저장하지 못했습니다.');
    expect(await builds(page)).toEqual({ slot: 'A', A: MINE, B: null });
});

test('링크를 보다가 로드아웃 단추를 두 함선에서 이어 누르면 나중에 누른 함선이 내 함선이 된다', async ({ page }) => {
    const waiting = {};
    for (const cls of ['misc_freelancer', 'misc_prospector']) await page.route(SHIP_FILE(cls), async (route) => { await new Promise((resolve) => { waiting[cls] = resolve; }); await route.continue(); });
    await open(page, C2, FRIEND_LINK);
    for (const [ship, cls] of [['freelancer', 'misc_freelancer'], ['prospector', 'misc_prospector']]) {
        await go(page, `#ships?ship=${ship}`);
        await shipWindow(page).locator(`[data-volt-open="loadout"][data-volt-ship-id="${ship}"]`).click();
        await expect.poll(() => Boolean(waiting[cls])).toBe(true);
        await page.keyboard.press('Escape');
        await expect(shipWindow(page)).toHaveCount(0);
        await go(page, '#mining');
    }
    const first = page.waitForResponse(/misc_freelancer\.json/);
    waiting.misc_freelancer();
    await first;
    await page.waitForTimeout(300);
    expect(await myShip(page)).toBe('c2-hercules'); // 앞에 누른 것은 지나갔다
    waiting.misc_prospector();
    await expect.poll(() => myShip(page)).toBe('prospector');
});

test('탭 둘: 다른 탭이 저장한 구성을 따르면 그 부품의 가격도 받아 같은 합계를 적는다', async ({ page }) => {
    const offer = (price) => [{ shop: 'Dumper\'s Depot', place: 'Area18', system: 'Stanton', terminalId: 11, price, updatedAt: Math.floor(Date.now() / 1000) - 3600 }];
    const prices = { [FRIEND]: offer(33000) }, cost = (tab) => tab.locator('.loadout-statpair', { hasText: '바꾼 부품 구매 비용' }).locator('xpath=..');
    await open(page, MY_GLADIUS, '#loadout', { prices });
    const second = await page.context().newPage();
    await open(second, {}, FRIEND_LINK, { prices });
    await button(second, 'save').click();
    for (const tab of [second, page]) { await expect(cost(tab)).toContainText('33,000 aUEC'); await expect(cost(tab)).not.toContainText('판매처 정보 없음'); }
});

test('늦게 온 가격은 그사이 바꾼 내 함선을 되돌리지 않는다', async ({ page }) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await open(page, { ...MY_GLADIUS, ...gladius(MINE) }, '#mining', { loading: true });
    await page.route('**/api/uex/loadout-prices**', async (route) => { await held; await route.fulfill({ json: { status: 'ok', data: {} } }); });
    const asked = page.waitForRequest((request) => request.url().includes('/api/uex/loadout-prices')), got = page.waitForResponse((response) => response.url().includes('/api/uex/loadout-prices'));
    await go(page, '#loadout');
    await expect(title(page)).toHaveText('이지스 글라디우스');
    await asked;
    await setMyShip(page, 'c2-hercules'); // 다른 탭에서 바꾼 것과 같다: 이 화면은 그대로 떠 있다
    release();
    await got;
    await page.waitForTimeout(300);
    expect(await myShip(page)).toBe('c2-hercules');
});

test('부품은 같고 전력 분배만 다른 링크는 이미 저장한 구성이 아니다: 빈 쪽에 저장한다', async ({ page }) => {
    await open(page, { ...C2, ...gladius(MINE) }, `?loadout=aegs_gladius&set=${encodeURIComponent(`${LEFT}=${MINE}`)}&op=${encodeURIComponent(JSON.stringify({ power: { engines: 1 } }))}#loadout`);
    await button(page, 'save').click();
    await expect(toast(page)).toContainText('구성 B에 저장했습니다. 전에 만든 구성 A는 그대로 있습니다.');
    expect(await builds(page)).toEqual({ slot: 'B', A: MINE, B: MINE });
});
