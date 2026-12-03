const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');
const { expandEquipment } = require('./loadout-helpers');

// 2026-12-03 실사이트 재검수(로드아웃)에서 고친 것들의 회귀 가드.
// 수치는 저장소의 data/loadout(게임 파일 추출)에서 그대로 나오고, 가격(UEX)은 빈 응답으로 모의한다.

const PHONE = { width: 390, height: 844 };

async function loadShip(page, cls, query) {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill(query);
    await page.locator(`[data-loadout-ship="${cls}"]`).click();
    await expect(page.locator('#loadout-ship-title')).toBeVisible();
}
const firepower = (page, role) => page.locator('.loadout-firepower-table tr', { has: page.getByRole('rowheader', { name: role, exact: true }) }).locator('td').first();
const number = async (locator) => Number((await locator.innerText()).replace(/[^\d.]/g, ''));

test('E01: 원격 터렛의 무기는 파일럿이 아니라 터렛 화력으로 잡힌다', async ({ page }) => {
    await loadShip(page, 'crus_starlifter_a2', 'a2');
    // A2: 파일럿이 쏘는 것은 위쪽 S5 두 정뿐이고, 나머지 12정은 원격 터렛에 달려 있다.
    const pilot = await number(firepower(page, '파일럿'));
    const turret = await number(firepower(page, '터렛'));
    expect(turret).toBeGreaterThan(pilot);
    expect(pilot).toBeGreaterThan(0);
    await page.locator('[data-loadout-tab="weapons"]').click();
    const who = await page.locator('.loadout-weapontable tbody tr td:nth-child(2)').allInnerTexts();
    expect(who.filter((value) => value === '터렛').length).toBeGreaterThan(who.filter((value) => value === '파일럿').length);

    // 헐 C는 무기가 모두 원격 터렛에 있다.
    await page.locator('[data-loadout-browse]').click();
    await page.locator('#loadout-ship-search').fill('hull c');
    await page.locator('[data-loadout-ship="misc_hull_c"]').click();
    await page.locator('[data-loadout-tab="slots"]').click();
    await expect(firepower(page, '파일럿')).toHaveText('0');
    expect(await number(firepower(page, '터렛'))).toBeGreaterThan(0);

    // 전투기의 짐벌 마운트(종류는 같은 Turret)는 그대로 파일럿 화력이다.
    await page.locator('[data-loadout-browse]').click();
    await page.locator('#loadout-ship-search').fill('gladius');
    await page.locator('[data-loadout-ship="aegs_gladius"]').click();
    await expect(firepower(page, '터렛')).toHaveText('0');
    expect(await number(firepower(page, '파일럿'))).toBeGreaterThan(0);
});

test('E04·N32: 헐 C의 방(Room) 안 부품은 제 종류 패널에 놓이고, 짧은 패널이 옆 패널 높이로 늘어나지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadShip(page, 'misc_hull_c', 'hull c');
    await expect(page.locator('.loadout-group.is-other')).toHaveCount(0);
    await expect(page.locator('.loadout-group.is-cooler .loadout-group-toggle')).toContainText('2곳');
    await expect(page.locator('.loadout-group.is-quantum')).toContainText('카마');
    await expect(page.locator('.loadout-group.is-shield .loadout-group-toggle')).toContainText('4곳');
    await expect(page.locator('.loadout-group.is-power .loadout-group-toggle')).toContainText('2곳');
    await expect(page.locator('.loadout-dashboard')).not.toContainText('Room');
    // 실드(4곳)와 파워 플랜트(2곳)는 같은 줄에 놓이지만 높이는 각자 내용만큼이다.
    const shield = await page.locator('.loadout-group.is-shield').boundingBox();
    const power = await page.locator('.loadout-group.is-power').boundingBox();
    expect(Math.round(power.y)).toBe(Math.round(shield.y));
    expect(power.height).toBeLessThan(shield.height - 100);
});

test.describe('휴대폰 390px', () => {
    test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

    test('E02·N05·E06: 장비 패널은 접힌 채 탭 줄 바로 아래에 오고, 탭을 누르면 내용이 바로 아래에 나온다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        const top = (selector) => page.locator(selector).first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
        // 순서: 탭 줄 → 장비 목록 → 구성 작업 → 전력 분배
        const tabs = await top('.loadout-tabs');
        const slots = await top('.loadout-slots');
        expect(slots - tabs).toBeLessThan(120);
        expect(await top('.loadout-work-actions')).toBeGreaterThan(await top('.loadout-systems-column'));
        expect(await top('.loadout-power-plan')).toBeGreaterThan(await top('.loadout-work-actions'));
        // 패널은 제목과 개수만 보이게 접혀 있다.
        const toggles = page.locator('.loadout-group-toggle');
        expect(await toggles.count()).toBeGreaterThan(4);
        for (const toggle of await toggles.all()) await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('.loadout-group.is-weapon .loadout-group-toggle')).toContainText('곳');
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(9000);
        // '장비 편집' 바로가기는 도착한 패널을 펴서 보여 준다.
        await page.locator('.loadout-quickbar [data-loadout-jump="equipment"]').click();
        await expect(page.locator('.loadout-group.is-weapon .loadout-group-toggle')).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('.loadout-group.is-weapon .loadout-item-name').first()).toBeInViewport();
        await expect(page.locator('.loadout-group.is-shield .loadout-group-toggle')).toHaveAttribute('aria-expanded', 'false');
        // 탭을 누르면 표가 탭 줄 바로 아래(같은 화면 안)에 나온다.
        const weaponsTab = page.locator('[data-loadout-tab="weapons"]');
        await weaponsTab.scrollIntoViewIfNeeded();
        await weaponsTab.click();
        const table = page.locator('.loadout-weapontable');
        await expect(table).toBeVisible();
        const gap = await page.evaluate(() => document.querySelector('.loadout-weapontable').getBoundingClientRect().top - document.querySelector('.loadout-tabs').getBoundingClientRect().bottom);
        expect(gap).toBeGreaterThanOrEqual(0);
        expect(gap).toBeLessThan(120);
    });

    test('E07: 무기 상세는 옆으로 밀지 않는 카드로 나오고 DPS가 이름 바로 아래에 보인다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        await page.locator('[data-loadout-tab="weapons"]').click();
        const wrap = page.locator('.loadout-table-wrap', { has: page.locator('.loadout-weapontable') });
        expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const row = page.locator('.loadout-weapontable tbody tr').first();
        const name = await row.locator('td').first().boundingBox();
        for (const label of ['DPS', '지속 DPS', 'DPS 합']) {
            const cell = row.locator(`td[data-label="${label}"]`);
            await expect(cell).toBeVisible();
            const box = await cell.boundingBox();
            expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
            expect(box.y - (name.y + name.height)).toBeLessThan(24);
            // 이름표가 칸 안에 함께 보인다.
            expect(await cell.evaluate((el) => getComputedStyle(el, '::before').content)).toContain(label);
        }
        await expect(page.locator('.loadout-weapontable tfoot')).toContainText('지속 DPS');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
    });

    test('E05·N04: 부품 교체 시트는 통째로 스크롤되어 후보가 여러 장 보이고, 부품 찾기 칩은 한 줄로 민다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        await expandEquipment(page);
        await page.locator('.loadout-group.is-weapon .loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
        const sheet = page.locator('.loadout-picker.loadout-swap');
        await expect(sheet).toBeVisible();
        const rows = page.locator('.loadout-optrows tr');
        expect(await rows.count()).toBeGreaterThan(8);
        // 후보 한 장: 전에는 197px 이상이었다.
        expect((await rows.first().boundingBox()).height).toBeLessThan(170);
        // 시트가 스크롤 주인이다: 내리면 이름·닫기와 개수 줄만 남고 목록이 화면 대부분을 쓴다.
        expect(await sheet.evaluate((el) => el.scrollHeight > el.clientHeight + 200)).toBe(true);
        await sheet.evaluate((el) => { el.scrollTop = 400; });
        const fully = await rows.evaluateAll((list) => {
            const title = document.querySelector('.loadout-swap .loadout-picker-title').getBoundingClientRect();
            const count = document.querySelector('.loadout-swap .loadout-picker-count').getBoundingClientRect();
            return list.filter((row) => { const box = row.getBoundingClientRect(); return box.top >= title.bottom - 1 && box.bottom <= count.top + 1; }).length;
        });
        expect(fully).toBeGreaterThanOrEqual(3);
        await expect(page.locator('#loadout-picker-close, .loadout-swap .loadout-close').first()).toBeInViewport();
        await expect(page.locator('.loadout-swap .loadout-picker-count')).toBeInViewport();
        // 후보를 고르면 그대로 장착된다.
        await rows.nth(0).locator('[data-loadout-pick]').click();
        await expect(page.locator('.loadout-picker')).toHaveCount(0);

        // 부품 찾기: 종류 칩이 세로로 잘리지 않고 한 줄에서 옆으로 밀린다.
        await page.locator('[data-loadout-tab="finder"]').click();
        const chips = page.locator('.loadout-view > .loadout-filters').first();
        await expect(chips).toBeVisible();
        const size = await chips.evaluate((el) => ({ cut: el.scrollHeight - el.clientHeight, wide: el.scrollWidth - el.clientWidth }));
        expect(size.cut).toBeLessThanOrEqual(1);
        expect(size.wide).toBeGreaterThan(100);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
    });

    test('E10: 하위 장비가 달린 부품(퀀텀 드라이브) 이름도 다른 카드와 같은 굵기다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        await expandEquipment(page);
        const weight = (selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontWeight);
        expect(await weight('.loadout-group.is-quantum .loadout-assembly-parent .loadout-item-name')).toBe(await weight('.loadout-group.is-shield .loadout-item-name'));
        expect(await weight('.loadout-group.is-quantum .loadout-assembly-parent .loadout-item-name')).toBe('700');
    });
});

test('E18: 붙박이 띠는 사이트 메뉴 바로 아래에 붙는다 (틈 없음)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadShip(page, 'misc_hull_c', 'hull c');
    await page.evaluate(() => window.scrollTo(0, 1400));
    await expect(page.locator('.loadout-topbar')).toHaveClass(/is-scrolled/);
    const gap = await page.evaluate(() => document.querySelector('.loadout-topbar').getBoundingClientRect().top - document.getElementById('nav').getBoundingClientRect().bottom);
    expect(Math.abs(gap)).toBeLessThanOrEqual(1);
});

test('E09·E16·E17: 해당 없는 수치·대역 후보를 빼고, 무기 상세 표는 PC 본문 칸 안에 들어온다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadShip(page, 'misc_prospector', 'prospector');
    // 채광 레이저 후보 표에는 탄을 쏘는 무기의 수치가 없다.
    await page.locator('.loadout-slot[data-loadout-slot$="hardpoint_mining_laser/hardpoint_mining_laser"] [data-loadout-open]').click();
    const heads = await page.locator('.loadout-opttable thead th').allInnerTexts();
    expect(heads.join('|')).toContain('레이저 출력');
    for (const label of ['분당 발사', '탄속', '탄창']) expect(heads.join('|')).not.toContain(label);
    await page.keyboard.press('Escape');
    // 유틸리티 터렛: 다른 함선의 내장 마운트가 이름 없는 둘째 후보로 섞이지 않는다.
    await page.locator('.loadout-slot[data-loadout-slot="hardpoint_mining_arm/hardpoint_mining_laser"] [data-loadout-open]').click();
    await expect(page.locator('.loadout-optrows tr')).toHaveCount(1);
    await page.keyboard.press('Escape');
    // 레이더: 이름이 종류 낱말뿐인 기본 대역은 후보에 없다.
    await page.locator('.loadout-group.is-radar [data-loadout-open]').first().click();
    expect(await page.locator('.loadout-optrows tr').count()).toBeGreaterThan(5);
    await expect(page.locator('.loadout-optrows .loadout-origin', { hasText: /^Radar$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // 전투기 A/B 비교에는 채광 줄이 없다. 채광선에는 있다.
    await page.locator('.loadout-identity [data-loadout-ab="B"]').click();
    await page.locator('[data-loadout-tab="compare"]').click();
    await expect(page.locator('.loadout-comparetable tbody')).toContainText('레이저 출력');
    await page.locator('[data-loadout-browse]').click();
    await page.locator('#loadout-ship-search').fill('gladius');
    await page.locator('[data-loadout-ship="aegs_gladius"]').click();
    await page.locator('[data-loadout-tab="slots"]').click();
    await page.locator('.loadout-identity [data-loadout-ab="B"]').click();
    await page.locator('[data-loadout-tab="compare"]').click();
    const compare = page.locator('.loadout-comparetable tbody');
    await expect(compare).toContainText('남은 전력');
    await expect(compare).not.toContainText('레이저 출력');
    await expect(compare).not.toContainText('추출 출력');

    // 무기 상세 표가 본문 칸보다 넓지 않다(1440px).
    await page.locator('[data-loadout-tab="weapons"]').click();
    const wrap = page.locator('.loadout-table-wrap', { has: page.locator('.loadout-weapontable') });
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('E11·E14·E15·N30·N31: 단추 이름과 알림이 실제 동작을 말한다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadShip(page, 'aegs_gladius', 'gladius');
    const toast = page.locator('#toast');
    // 위아래로 쌓인 두 묶음 사이의 이동은 '열'이 아니라 위·아래 묶음이다.
    await page.locator('[data-panel-key="weapon"] [data-panel-handle]').click();
    await expect(page.locator('[data-panel-key="weapon"] [data-panel-move="other"]')).toHaveText('아래 묶음으로 이동');
    await page.keyboard.press('Escape');
    await page.locator('[data-panel-key="shield"] [data-panel-handle]').click();
    await expect(page.locator('[data-panel-key="shield"] [data-panel-move="other"]')).toHaveText('위 묶음으로 이동');
    await page.keyboard.press('Escape');
    // 전력을 모두 비우면 수치에 반영되지 않는다는 안내가 패널 위쪽에 나온다.
    await expect(page.locator('.loadout-power-unfunded')).toHaveCount(0);
    await page.locator('[data-loadout-power-clear]').click();
    await expect(page.locator('.loadout-power-unfunded')).toContainText('부품 기본 수치');
    await page.locator('[data-loadout-power-auto]').click();
    await expect(page.locator('.loadout-power-unfunded')).toHaveCount(0);
    // 마운트 변경 창: 마운트가 위에 모이고, 무기를 바로 달면 마운트가 빠진다고 알린다.
    await page.locator('.loadout-group.is-weapon .loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
    await page.locator('.loadout-mountnote [data-loadout-open]').click();
    await expect(page.locator('.loadout-mountnote').first()).toContainText('마운트는 목록 위쪽에 있습니다');
    await expect(page.locator('.loadout-optrows tr').first()).toContainText('마운트');
    await page.locator('.loadout-optrows tr', { hasText: '도미넌스-3 스캐터건' }).first().locator('[data-loadout-pick]').click();
    await expect(toast).toHaveText('바리퍽 S3 짐벌 마운트 분리 · 도미넌스-3 스캐터건 장착 완료');
    // 자리를 비우면 '비어 있음 장착 완료'가 아니라 비웠다고 말한다.
    await page.locator('.loadout-group.is-weapon .loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
    await page.locator('.loadout-picker-count [data-loadout-pick=""]').click();
    await expect(toast).toHaveText('자리를 비웠습니다');
    // 전체 기본값: 되돌리는 방법을 알림이 알려 주고, 실제로 되돌아간다.
    await page.locator('[data-loadout-reset-all]').click();
    await expect(toast).toContainText('직전 변경 취소');
    await page.locator('[data-loadout-undo]').click();
    await expect(page.locator('.loadout-slot.is-changed').first()).toBeVisible();
    // 부품 찾기에서 결과가 없을 때는 '자리' 얘기를 하지 않는다.
    await page.locator('[data-loadout-tab="finder"]').click();
    await page.locator('.loadout-view input[type="search"]').fill('zzzz');
    await expect(page.locator('.loadout-finderlist')).toContainText('조건에 맞는 부품이 없습니다.');
    // 장바구니 비우기는 되돌릴 수 있다.
    await page.locator('.loadout-view input[type="search"]').fill('');
    await page.locator('.loadout-finderlist [data-loadout-cart-add]').first().click();
    await page.locator('[data-loadout-tab="cart"]').click();
    await page.locator('[data-loadout-cart-clear]').click();
    await expect(page.locator('[data-loadout-tab="cart"] .loadout-badge')).toHaveCount(0);
    await page.locator('[data-loadout-cart-restore]').click();
    await expect(page.locator('[data-loadout-tab="cart"] .loadout-badge')).toHaveText('1');
});

test('E12·E13: 손님의 AI 단추에는 멤버 전용 표시가 붙고, 제작 계획으로 가면 이어서 보기 줄에서 제작 계획이 켜진다', async ({ page }) => {
    await mockApi(page, { loggedIn: false, community: true });
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('prospector');
    await page.locator('[data-loadout-ship="misc_prospector"]').click();
    await expect(page.locator('.loadout-identity .is-ai')).toContainText('멤버 전용');

    await mockApi(page, { fleet: true });
    await page.reload();
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    await expect(page.locator('.loadout-identity .is-ai')).toBeVisible();
    await expect(page.locator('.loadout-identity .is-ai')).not.toContainText('멤버 전용');
    await page.locator('#journey-loadout button', { hasText: '제작 계획' }).click();
    const bar = page.locator('#journey-mining .journey-links');
    await expect(bar.locator('button', { hasText: '제작 계획' })).toHaveAttribute('aria-current', 'page');
    await expect(bar.getByRole('button', { name: '채광', exact: true })).not.toHaveAttribute('aria-current', 'page');
    await bar.getByRole('button', { name: '채광', exact: true }).click();
    await expect(bar.getByRole('button', { name: '채광', exact: true })).toHaveAttribute('aria-current', 'page');
    // 제작 계획으로 들어왔다가 다른 화면을 거쳐 채광으로 돌아오면 다시 '채광'이 켜진다.
    await bar.locator('button', { hasText: '제작 계획' }).click();
    await expect(bar.locator('button', { hasText: '제작 계획' })).toHaveAttribute('aria-current', 'page');
    await page.evaluate(() => { location.hash = '#loadout'; });
    await expect(page.locator('#loadout-ship-title')).toBeVisible();
    await page.evaluate(() => { location.hash = '#mining'; });
    await expect(bar.getByRole('button', { name: '채광', exact: true })).toHaveAttribute('aria-current', 'page');
});

for (const loggedIn of [true, false]) {
    test(`E12: 공개 도구에서 로그인 확인이 늦어도 손님이라고 단정하지 않는다 (${loggedIn ? '멤버' : '손님'})`, async ({ page }) => {
        await mockApi(page, { loggedIn, community: true });
        await page.route('**/api/tool-access', (route) => route.fulfill({ json: { community: true, helpers: false } }));
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await page.route(/\/auth\/me(?:\?.*)?$/, async (route) => { await held; await route.fallback(); });
        await gotoSection(page, '#loadout');
        await page.locator('#loadout-ship-search').fill('prospector');
        await page.locator('[data-loadout-ship="misc_prospector"]').click();
        const ai = page.locator('.loadout-identity .is-ai');
        // 로그인 확인 전에는 '멤버 전용'을 붙이지 않는다.
        await expect(ai).toBeVisible();
        await expect(ai.locator('.loadout-ai-members')).toHaveCount(0);
        release();
        if (loggedIn) await expect(page.locator('#nav')).toContainText('테스트 사용자');
        await expect(ai.locator('.loadout-ai-members')).toHaveCount(loggedIn ? 0 : 1);
    });
}
