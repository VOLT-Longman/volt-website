const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, seedLanguage } = require('./helpers');
const { expandEquipment } = require('./loadout-helpers');

// 2026-12-03 실사이트 재검수(로드아웃)에서 고친 것들의 회귀 가드.
// 수치는 저장소의 data/loadout(게임 파일 추출)에서 그대로 나오고, 가격(UEX)은 빈 응답으로 모의한다.

const PHONE = { width: 390, height: 844 };

async function loadShip(page, cls, query, prices = {}) {
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: prices } }));
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill(query);
    await page.locator(`[data-loadout-ship="${cls}"]`).click();
    await expect(page.locator('#loadout-ship-title')).toBeVisible();
}
const MANTIS = 'b837397c-47b6-45e7-b409-db290a068b47'; // Mantis GT-220 Gatling = 맨티스 GT-220 개틀링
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

// 가격이 도착하면 화면을 다시 그려 요소가 새것으로 바뀐다. 요소를 찾아 둔 뒤에 재면 떨어져 나간 옛 요소를 재어 0 이 나오므로, 찾기와 재기를 한 번에 한다.
const boxes = (page, selector) => page.evaluate((css) => [...document.querySelectorAll(css)].map((el) => { const { x, y, width, height, top, bottom } = el.getBoundingClientRect(); return { x, y, width, height, top, bottom, page: top + window.scrollY }; }), selector);
const box = async (page, selector) => (await boxes(page, selector))[0];
// 교체 시트에서 위쪽 이름 줄과 아래쪽 개수 줄 사이에 온전히 보이는 후보 카드 수
const fullCards = (page) => page.evaluate(() => {
    const list = [...document.querySelectorAll('.loadout-optrows tr')], title = document.querySelector('.loadout-swap .loadout-picker-title').getBoundingClientRect();
    const count = document.querySelector('.loadout-swap .loadout-picker-count').getBoundingClientRect();
    return list.filter((row) => { const box = row.getBoundingClientRect(); return box.top >= title.bottom - 1 && box.bottom <= count.top + 1; }).length;
});

test.describe('휴대폰 390px', () => {
    test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

    test('N04(영문): 교체 시트를 열자마자 후보가 석 장 이상 보이고 검색·정렬이 한 줄이다', async ({ page, context }) => {
        await seedLanguage(context, 'en');
        await loadShip(page, 'aegs_gladius', 'gladius');
        await expandEquipment(page);
        for (const group of ['weapon', 'shield']) {
            await page.locator(`.loadout-group.is-${group} .loadout-slot:not(.is-parent) [data-loadout-open]`).first().click();
            await expect(page.locator('.loadout-picker.loadout-swap')).toBeVisible();
            expect(await fullCards(page)).toBeGreaterThanOrEqual(3);
            const [search] = await boxes(page, '#loadout-picker-search'), [sort] = await boxes(page, '#loadout-picker-sort');
            // 같은 줄: 두 칸의 세로 가운데가 서로의 높이 안에 든다(칸 높이는 조금 달라도 된다).
            expect(Math.abs((search.y + search.height / 2) - (sort.y + sort.height / 2))).toBeLessThan(Math.min(search.height, sort.height) / 2);
            expect(search.width).toBeGreaterThan(120);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
            await page.locator('.loadout-swap .loadout-close').click();
            await expect(page.locator('.loadout-picker')).toHaveCount(0);
        }
    });

    test('E08: 전력 칸은 40px 이상, − / + 단추는 44px 이상이다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        const sizes = (await boxes(page, '.loadout-power-pips > button')).map((pip) => pip.height);
        expect(sizes.length).toBeGreaterThan(5);
        expect(Math.min(...sizes)).toBeGreaterThanOrEqual(40);
        const steps = (await boxes(page, '.loadout-power-adjust button')).map((step) => step.height);
        expect(Math.min(...steps)).toBeGreaterThanOrEqual(44);
    });

    test('2026-12-07: 보기 체크 상자 · UEX 링크는 40px 이상이고, 단추 줄은 화면 밖으로 잘리지 않는다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        await expandEquipment(page);
        for (const id of ['loadout-compact', 'loadout-changed-only']) {
            expect((await box(page, `label:has(#${id})`)).height).toBeGreaterThanOrEqual(40);
        }
        const sources = page.locator('#loadout-sources');
        if (!(await sources.evaluate((node) => node.open))) await sources.locator('summary').click();
        const uex = await sources.getByRole('link', { name: 'UEX' }).boundingBox();
        expect(uex.height).toBeGreaterThanOrEqual(40);
        expect(uex.width).toBeGreaterThanOrEqual(40);
        for (const row of ['.loadout-identity .volt-tool-links', '.loadout-app > .loadout-tabs, .loadout-dashboard .loadout-tabs']) {
            const fits = await page.locator(row).first().evaluate((node) => node.scrollWidth <= node.clientWidth + 1);
            expect(fits, row).toBe(true);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
    });

    test('E07(미사일): 미사일·폭탄 표도 옆으로 밀지 않는 카드로 나온다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        await page.locator('[data-loadout-tab="weapons"]').click();
        const wrap = page.locator('.loadout-table-wrap', { has: page.locator('.loadout-missiletable') });
        expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const cell = page.locator('.loadout-missiletable tbody tr').first().locator('td[data-label="피해"]');
        await expect(cell).toBeVisible();
        expect(await cell.evaluate((el) => getComputedStyle(el, '::before').content)).toContain('피해');
    });

    test('E02·N05·E06: 장비 패널은 접힌 채 탭 줄 바로 아래에 오고, 탭을 누르면 내용이 바로 아래에 나온다', async ({ page }) => {
        await loadShip(page, 'aegs_gladius', 'gladius');
        const top = async (selector) => (await box(page, selector)).page;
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
        // 후보 한 장: 전에는 197px 이상이었다. 이름·판매처 + 장착 단추, 그 아래 핵심 수치 두 개.
        expect((await box(page, '.loadout-optrows tr')).height).toBeLessThan(125);
        await expect(rows.first().locator('.loadout-cmp-cell:visible')).toHaveCount(2);
        // 열자마자(스크롤 전) 후보가 석 장 이상 온전히 보인다.
        expect(await fullCards(page)).toBeGreaterThanOrEqual(3);
        // 검색과 정렬은 한 줄에 놓인다.
        const search = await box(page, '#loadout-picker-search'), sort = await box(page, '#loadout-picker-sort');
        expect(Math.abs(search.y - sort.y)).toBeLessThan(4);
        // 옵션 안의 선택 줄도 손가락으로 누를 만한 높이(44px)다.
        await page.locator('.loadout-picker-baseline > summary').click();
        // 시트 안 레이아웃은 소수점 높이(예: 43.99997px)가 나올 수 있어 0.01px 이내 반올림 오차는 같은 44px로 본다.
        const labels = await boxes(page, '.loadout-picker-baseline label');
        expect(labels.length).toBeGreaterThan(0);
        for (const label of labels) expect(label.height).toBeGreaterThanOrEqual(44 - 0.01);
        await page.locator('.loadout-picker-baseline > summary').click();
        // 시트가 스크롤 주인이다: 내리면 이름·닫기와 개수 줄만 남고 목록이 화면 대부분을 쓴다.
        expect(await sheet.evaluate((el) => el.scrollHeight > el.clientHeight + 200)).toBe(true);
        await sheet.evaluate((el) => { el.scrollTop = 400; });
        expect(await fullCards(page)).toBeGreaterThanOrEqual(5);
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
    // 유틸리티 터렛: 맞는 부품이 지금 달린 것 하나뿐이라 '변경' 단추 대신 고를 것이 없다고 적는다.
    const turret = page.locator('.loadout-slot[data-loadout-slot="hardpoint_mining_arm/hardpoint_mining_laser"]');
    await expect(turret.locator('[data-loadout-open]')).toHaveCount(0);
    await expect(turret.locator('.loadout-fixed')).toHaveText('바꿀 수 있는 다른 부품 없음');
    // 열림 상태 값은 언제나 true / false 다.
    await expect(page.locator('[aria-expanded="undefined"]')).toHaveCount(0);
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

for (const lang of ['ko', 'en']) {
    test(`E16(${lang}): 무기·미사일 표는 본문 칸이 좁으면 카드로, 넓으면 표로 나오고 어느 너비에서도 옆으로 넘치지 않는다`, async ({ page, context }) => {
        if (lang === 'en') await seedLanguage(context, 'en');
        await page.setViewportSize({ width: 1920, height: 1000 });
        await loadShip(page, 'crus_starlifter_a2', 'a2');
        await page.locator('[data-loadout-tab="weapons"]').click();
        const table = page.locator('.loadout-weapontable');
        await expect(table).toBeVisible();
        const overflow = () => page.locator('.loadout-view .loadout-table-wrap').evaluateAll((list) => Math.max(...list.map((el) => el.scrollWidth - el.clientWidth)));
        // 넓은 칸(1,410px): 머리글이 있는 표 그대로
        expect(await table.evaluate((el) => getComputedStyle(el).display)).toBe('table');
        expect(await overflow()).toBeLessThanOrEqual(1);
        for (const width of [1440, 1280, 1100, 1001, 800]) {
            await page.setViewportSize({ width, height: 900 });
            // 좁은 칸: 줄마다 이름표가 붙은 카드
            await expect.poll(() => table.evaluate((el) => getComputedStyle(el).display)).toBe('block');
            expect(await overflow(), `${width}px`).toBeLessThanOrEqual(1);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width}px 화면`).toBeLessThanOrEqual(0);
        }
        const label = await table.locator('tbody tr').first().locator('td').nth(4).evaluate((el) => getComputedStyle(el, '::before').content);
        expect(label).toContain('DPS');
    });
}

test('E11·E14·E15·N30: 단추 이름과 알림이 실제 동작을 말한다', async ({ page }) => {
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
    const stockDps = await number(firepower(page, '파일럿'));
    expect(stockDps).toBeGreaterThan(0);
    await page.locator('[data-loadout-power-clear]').click();
    // 최소 전력을 받지 못한 장비는 꺼진 것으로 계산한다: 화력·실드가 0이 되고, 그렇게 계산했다고 알린다.
    await expect(page.locator('.loadout-power-unfunded')).toContainText('꺼진 것으로');
    await expect(firepower(page, '파일럿')).toHaveText(/^0(\D|$)/);
    await expect(page.locator('.loadout-kpi', { hasText: '실드' }).locator('strong')).toHaveText(/^0(\D|$)/);
    await expect(page.locator('.loadout-shipstate')).toContainText('전력 못 받음');
    await page.locator('[data-loadout-power-auto]').click();
    await expect(page.locator('.loadout-power-unfunded')).toHaveCount(0);
    expect(await number(firepower(page, '파일럿'))).toBe(stockDps);
    await expect(page.locator('.loadout-shipstate')).not.toContainText('전력 못 받음');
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

test('마운트 변경 창: 함선별 마운트 사본은 한 줄로 묶이고 개수 줄이 목록과 맞으며, 800px에서도 장착 단추가 창 안에 있다', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await loadShip(page, 'aegs_gladius', 'gladius');
    await page.locator('.loadout-group.is-weapon .loadout-slot:not(.is-parent) [data-loadout-open]').first().click();
    const wrap = page.locator('.loadout-optwrap');
    const fits = async () => {
        expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const sheet = await page.locator('.loadout-picker.loadout-swap').boundingBox();
        const equip = await page.locator('.loadout-optrows .loadout-equip').first().boundingBox();
        expect(equip.x + equip.width).toBeLessThanOrEqual(sheet.x + sheet.width);
    };
    await fits();
    await page.locator('.loadout-mountnote [data-loadout-open]').click();
    await expect(page.locator('.loadout-mountnote').first()).toContainText('마운트는 목록 위쪽에 있습니다');
    const rows = page.locator('.loadout-optrows tr');
    // 무기 후보의 다섯째 수치부터는 숨긴 채(상세 수치를 켜야 보임)라 표가 창을 넘지 않는다.
    await fits();
    // 내부 이름만 다른 바리퍽 S3 사본 7종은 기본 마운트 아래로 묶인다(전에는 같은 이름이 열 줄).
    const varipuck = rows.filter({ has: page.locator('.loadout-part-link', { hasText: /^바리퍽 S3 짐벌 마운트$/ }) });
    expect(await varipuck.count()).toBeLessThanOrEqual(3);
    await expect(varipuck.first().locator('[data-loadout-family]')).toContainText('7종');
    // 개수 줄은 목록의 줄 수와 같다.
    const count = Number((await page.locator('.loadout-picker-count').innerText()).match(/(\d+)종/)[1]);
    expect(count).toBe(await rows.count());
});

test('E13: 채광 단추는 채광 헤드가 달린 함선에서만 보인다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadShip(page, 'aegs_gladius', 'gladius');
    const links = page.locator('#journey-loadout button');
    await expect(links.filter({ hasText: '제작 계획' })).toHaveCount(1);
    await expect(page.locator('#journey-loadout').getByRole('button', { name: '채광', exact: true })).toHaveCount(0);
    await page.locator('[data-loadout-browse]').click();
    await page.locator('#loadout-ship-search').fill('prospector');
    await page.locator('[data-loadout-ship="misc_prospector"]').click();
    await expect(page.locator('#journey-loadout').getByRole('button', { name: '채광', exact: true })).toHaveCount(1);
});

test('N31: 전체 기본값은 알림 안의 단추로 바로 되돌릴 수 있고, 3곳 이상 바꿨으면 먼저 묻는다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadShip(page, 'aegs_gladius', 'gladius');
    const toast = page.locator('#toast');
    const changed = page.locator('.loadout-slot.is-changed');
    const swap = async (group) => {
        await page.locator(`.loadout-group.is-${group} .loadout-slot:not(.is-parent) [data-loadout-open]`).first().click();
        await page.locator('.loadout-optrows tr:not(.is-current) [data-loadout-pick]').first().click();
        await expect(page.locator('.loadout-picker')).toHaveCount(0);
    };
    const dialogs = [];
    let accept = false;
    page.on('dialog', (dialog) => { dialogs.push(dialog.message()); return accept ? dialog.accept() : dialog.dismiss(); });
    // 한 곳만 바꿨을 때: 묻지 않고 되돌리며, 알림 안의 '되돌리기'로 바로 살린다.
    await swap('shield');
    await expect(changed).toHaveCount(1);
    await page.locator('[data-loadout-reset-all]').click();
    expect(dialogs).toHaveLength(0);
    await expect(changed).toHaveCount(0);
    await expect(toast).toContainText('기본 장착으로 되돌렸습니다.');
    const undo = toast.getByRole('button', { name: '되돌리기' });
    expect((await undo.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await undo.click();
    await expect(changed).toHaveCount(1);
    await expect(toast.locator('button')).toHaveCount(0);
    // 세 곳을 바꿨을 때: 먼저 묻는다. 취소하면 그대로, 확인하면 되돌린다.
    await swap('cooler');
    await swap('power');
    await expect(page.locator('.loadout-shipstate')).toContainText('3곳 변경됨');
    await page.locator('[data-loadout-reset-all]').click();
    expect(dialogs).toEqual(['바꾼 곳 3곳을 모두 기본 장착으로 되돌릴까요?']);
    await expect(page.locator('.loadout-shipstate')).toContainText('3곳 변경됨');
    accept = true;
    await page.locator('[data-loadout-reset-all]').click();
    await expect(page.locator('.loadout-shipstate')).toContainText('기본 장착 상태');
    await expect(toast.getByRole('button', { name: '되돌리기' })).toBeVisible();
});

test('E14: 종류 이름은 패치의 다수 표기(제너레이터)를 쓰고, 판매처는 한글 패치 이름으로 적으며, 들를 곳이 하나면 순서 단추가 없다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadShip(page, 'aegs_gladius', 'gladius', { [MANTIS]: [{ shop: 'CenterMass - Area 18', place: 'Area 18', system: 'Stanton', price: 23500 }] });
    await page.locator('[data-loadout-tab="finder"]').click();
    const chips = page.locator('.loadout-view > .loadout-filters').first();
    await expect(chips).toContainText('퀀텀 차단 제너레이터');
    await expect(chips).not.toContainText('제네레이터');
    // 판매처: 장소·행성계는 무역 화면과 같은 한글 패치 이름
    await page.locator('.loadout-view input[type="search"]').fill('Mantis');
    await page.locator(`.loadout-finderlist [data-loadout-cart-add="${MANTIS}"]`).click();
    await page.locator('[data-loadout-tab="cart"]').click();
    const stops = page.locator('.loadout-shoplist li');
    await expect(stops).toHaveCount(1);
    await expect(stops.first()).toContainText('에어리어 18 [Area 18]');
    await expect(stops.first()).toContainText('스탠턴');
    // 들를 상점이 한 곳뿐이면 '앞으로 이동 / 뒤로 이동'을 그리지 않는다.
    await expect(page.locator('[data-loadout-route-move]')).toHaveCount(0);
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
