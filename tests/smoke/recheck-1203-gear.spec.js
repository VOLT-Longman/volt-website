const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 2026-12-03 재점검(개인 장비)에서 고친 것들의 회귀 시험. 가격은 UEX 프록시를 모의한다(실제 시세 · 네트워크에 기대지 않는다).
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const ARCLIGHT = 'klwe_pistol_energy_01';
const ARCLIGHT_BASE = '0ff9144c-970d-4861-ae27-b27ee3c969a9';
const P4AR = 'behr_rifle_ballistic_01';
const SHOPS = [{ shop: 'Cubby Blast', place: 'Area18', system: 'Stanton', price: 5130 }, { shop: 'Live Fire Weapons', place: 'Port Tressler', system: 'Stanton', price: 5400 }];

async function openGear(page, { viewport = DESKTOP, hash = '#gear', fleet = false } = {}) {
    await page.setViewportSize(viewport);
    await mockApi(page, { fleet });
    await page.route('**/api/uex/loadout-prices**', (route) => {
        const category = new URL(route.request().url()).searchParams.get('category');
        return route.fulfill({ json: { status: 'ok', data: category === '18' ? { [ARCLIGHT_BASE]: SHOPS } : {}, byName: [] } });
    });
    await gotoSection(page, hash);
    if (hash) await expect(page.locator('#gear-app .gear-tabs')).toBeVisible();
}
const edges = (locator) => locator.evaluate((node) => { const box = node.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth }; });
const countLine = (page) => page.locator('.gear-list .gear-count');

for (const [name, viewport] of [['휴대폰', PHONE], ['PC', DESKTOP]]) {
    test(`재점검 F01·F02 (${name}): 스킨·버전 표의 담기 단추가 틀 안에 있고, 상세를 연 목록도 옆으로 넘치지 않는다`, async ({ page }) => {
        await openGear(page, { viewport });
        await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
        const wrap = await edges(page.locator('.gear-variants .gear-tablewrap'));
        expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth + 1);
        for (const button of await page.locator('.gear-variants [data-gear-add]').all()) {
            const box = await edges(button);
            expect(box.left).toBeGreaterThanOrEqual(wrap.left);
            expect(box.right).toBeLessThanOrEqual(wrap.right);
        }
        // 판매처가 좁은 칸에 눌려 한 줄이 200px 가까이 되던 것: 판매처는 줄 아래에 따로 선다.
        expect((await page.locator('.gear-variants tbody tr').first().boundingBox()).height).toBeLessThan(140);
        const list = await edges(page.locator('.gear-list .gear-tablewrap'));
        expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth + 1);
        // 최저가 칸이 목록 틀 안에 보인다.
        const price = await edges(page.locator('.gear-list tbody tr').first().locator('td').last());
        expect(price.right).toBeLessThanOrEqual(list.right + 1);
        await expect(page.locator('.gear-list tbody tr').first().locator('td').last()).toBeVisible();
    });
}

test('재점검 N07·F04 (휴대폰): 탭 줄이 한 줄에 들어오고, 담으면 알림 띠가 뜨며, 장바구니는 품목마다 묶여 넘치지 않고 비우기를 되돌릴 수 있다', async ({ page }) => {
    await openGear(page, { viewport: PHONE });
    const tabs = await edges(page.locator('.gear-tabs'));
    expect(tabs.scrollWidth).toBeLessThanOrEqual(tabs.clientWidth + 1);
    await expect(page.locator('[data-gear-view="fit"]')).toHaveText('착용·피해 테스트');
    await expect(page.locator('[data-gear-view="fit"] .gear-tab-cut')).toBeHidden();
    await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
    await page.locator(`[data-gear-add="${ARCLIGHT_BASE}"]`).click();
    const bar = page.locator('.gear-cartbar');
    await expect(bar).toContainText('아크라이트 권총 담음 · 장바구니 1개');
    await expect(bar).toBeInViewport();
    await expect(page.locator('#gear-app + [role="status"]')).toHaveText('아크라이트 권총 담음 · 장바구니 1개');
    await expect(page.locator(`[data-gear-add="${ARCLIGHT_BASE}"]`)).toBeFocused();
    await bar.getByRole('button', { name: '장바구니 보기' }).click();
    await expect(page.locator('[data-gear-view="cart"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-gear-view="cart"]')).toBeInViewport();
    const wrap = await edges(page.locator('.gear-special .gear-tablewrap'));
    expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth + 1);
    for (const selector of ['[data-gear-remove]', '.gear-cart-shop', '.gear-cart-sum']) {
        const box = await edges(page.locator(selector).first());
        expect(box.right, selector).toBeLessThanOrEqual(wrap.right);
        await expect(page.locator(selector).first()).toBeVisible();
    }
    await expect(page.locator('.gear-cart-shop').first()).toContainText('Cubby Blast');
    for (const button of await page.locator('.gear-qty button, [data-gear-remove], [data-gear-clear-cart]').all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // 비우기 → 되돌리기
    await page.locator('[data-gear-clear-cart]').click();
    await expect(page.locator('.gear-cart-table')).toHaveCount(0);
    await expect(page.locator('.gear-cart-undo')).toContainText('장바구니를 비웠습니다.');
    await expect(page.locator('[data-gear-cart-undo]')).toBeFocused();
    await page.locator('[data-gear-cart-undo]').click();
    await expect(page.locator('.gear-cart-table tbody tr')).toHaveCount(1);
    expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('volt.gear.cart.v1')))).toEqual({ [ARCLIGHT_BASE]: 1 });
    // 품목 이름으로 원래 장비 상세로 간다.
    await page.locator(`[data-gear-open="${ARCLIGHT_BASE}"]`).click();
    await expect(page.locator('#gear-detail-title')).toHaveText('아크라이트 권총');
});

test('재점검 F05·N35: 숫자 필터는 치는 동안 적용되고, 입력 직후의 첫 클릭이 사라지지 않으며, 걸러진 장비의 상세는 닫힌다', async ({ page }) => {
    await openGear(page);
    const total = (await countLine(page).innerText()).split('/')[1].trim();
    const mag = page.locator('#gear-min-mag');
    // 치기만 해도(엔터 · 탭 없이) 목록이 걸러지고, 입력칸은 그대로 초점을 가진다.
    await mag.click();
    await page.keyboard.type('20');
    await expect(countLine(page)).not.toHaveText(`62 / ${total}`);
    await expect(mag).toBeFocused();
    await expect(mag).toHaveValue('20');
    // 입력 직후 목록 줄을 한 번만 눌러도 상세가 열린다.
    await mag.fill('');
    await mag.pressSequentially('20', { delay: 0 });
    await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
    await expect(page.locator('#gear-detail-title')).toHaveText('아크라이트 권총');
    await expect(page).toHaveURL(/#gear\?item=klwe_pistol_energy_01&mag=20$/);
    // 입력 직후 '필터 초기화'를 한 번만 눌러도 값이 지워진다.
    await mag.fill('');
    await mag.pressSequentially('100', { delay: 0 });
    await page.locator('.gear-filters [data-gear-reset-filters]').click();
    await expect(page.locator('#gear-min-mag')).toHaveValue('');
    await expect(countLine(page)).toHaveText(`62 / ${total}`);
    // 음수는 필터로 치지 않는다(칩 · 필터 개수에 잡히지 않는다).
    await page.locator('#gear-min-mag').fill('-5');
    await page.locator('#gear-min-mag').press('Tab');
    await expect(page.locator('#gear-min-mag')).toHaveValue('');
    await expect(page.locator('.gear-filter-chips button')).toHaveCount(0);
    await expect(countLine(page)).toHaveText(`62 / ${total}`);
    // 필터에 걸러진 장비의 상세는 남지 않는다.
    await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
    await expect(page.locator('#gear-detail-title')).toBeVisible();
    await page.locator('#gear-kind').selectOption('shotgun');
    await expect(page.locator('.gear-detail')).toHaveCount(0);
    await expect(page.locator('.gear-list tbody tr')).not.toHaveCount(0);
    await expect(page.locator('.gear-list .gear-tag').first()).toHaveText('산탄총');
});

test('재점검 F06: 탭 · 상세 · 필터가 주소와 방문 기록에 남아 뒤로 가기와 새로 고침이 보던 화면으로 돌아간다', async ({ page }) => {
    await openGear(page, { hash: '' });
    await page.locator('a[data-section="gear"]').first().evaluate((link) => link.click());
    await expect(page.locator('.gear-list tbody tr').first()).toBeVisible();
    await page.locator('[data-gear-view="armor"]').click();
    await expect(page).toHaveURL(/#gear\?view=armor$/);
    await expect(page.locator('.gear-list tbody tr').first()).toBeVisible();
    const second = page.locator('.gear-list [data-gear-pick]').nth(1);
    const id = await second.getAttribute('data-gear-pick');
    const name = await second.innerText();
    await second.click();
    await expect(page).toHaveURL(new RegExp(`#gear\\?view=armor&item=${id}$`));
    // Esc 로 상세를 닫으면 목록의 보던 줄로 돌아간다.
    await page.keyboard.press('Escape');
    await expect(page.locator('.gear-detail')).toHaveCount(0);
    await expect(page).toHaveURL(/#gear\?view=armor$/);
    await expect(page.locator(`[data-gear-pick="${id}"]`)).toBeFocused();
    // 뒤로 가기: 상세 → 목록 → 이전 탭 → 이전 화면
    await page.locator(`[data-gear-pick="${id}"]`).click();
    await expect(page.locator('#gear-detail-title')).toHaveText(name);
    await page.goBack();
    await expect(page.locator('.gear-detail')).toHaveCount(0);
    await expect(page.locator('#gear')).toHaveClass(/active/);
    await expect(page.locator('[data-gear-view="armor"]')).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(page).toHaveURL(/#gear$/);
    await expect(page.locator('[data-gear-view="weapon"]')).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(page.locator('#gear')).not.toHaveClass(/active/);
    await page.goForward();
    await page.goForward();
    await expect(page.locator('[data-gear-view="armor"]')).toHaveAttribute('aria-selected', 'true');
    // 필터 · 검색은 기록을 쌓지 않고 주소만 고친다. 새로 고침해도 그대로다.
    const before = await page.evaluate(() => window.history.length);
    await page.locator('#gear-slot').selectOption('core');
    await page.locator('#gear-search').fill('ADP');
    await expect(page).toHaveURL(/#gear\?view=armor&q=ADP&slot=core$/);
    expect(await page.evaluate(() => window.history.length)).toBe(before);
    const shown = await countLine(page).innerText();
    await page.locator('.gear-list [data-gear-pick]').first().click();
    const detailUrl = page.url();
    const title = await page.locator('#gear-detail-title').innerText();
    await page.reload();
    await expect(page.locator('#gear-detail-title')).toHaveText(title);
    expect(page.url()).toBe(detailUrl);
    await expect(page.locator('#gear-search')).toHaveValue('ADP');
    await expect(page.locator('#gear-slot')).toHaveValue('core');
    await expect(countLine(page)).toHaveText(shown);
    // 주소로 바로 들어온 상세의 '목록으로 돌아가기'는 화면을 떠나지 않고 목록으로 돌아간다.
    await page.locator('[data-gear-back]').click();
    await expect(page.locator('.gear-detail')).toHaveCount(0);
    await expect(page).toHaveURL(/#gear\?view=armor&q=ADP&slot=core$/);
    // 피해 테스트 탭도 새로 고침 뒤에 남는다.
    await page.locator('[data-gear-view="fit"]').click();
    await expect(page).toHaveURL(/#gear\?view=fit$/);
    await page.reload();
    await expect(page.locator('[data-gear-view="fit"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.gear-fit')).toBeVisible();
});

test('재점검 F06·F11·F07 (휴대폰 개조): 총을 바꾸면 기록이 쌓이고, 부품 목록은 페이지와 함께 밀리며 종류로 거르고, 같은 이름은 구분된다', async ({ page }) => {
    await openGear(page, { viewport: PHONE, fleet: true });
    await page.locator('[data-gear-view="mod"]').click();
    await expect(page).toHaveURL(/#gear\?view=mod$/);
    const picker = page.locator('#gear-mod-weapon');
    await picker.selectOption(P4AR);
    await expect(page).toHaveURL(/#gear\?mod=behr_rifle_ballistic_01&/);
    await page.locator('#gear-mod-weapon').selectOption(ARCLIGHT);
    await expect(page).toHaveURL(/#gear\?mod=klwe_pistol_energy_01&/);
    await page.goBack();
    await expect(page.locator('#gear-mod-weapon')).toHaveValue(P4AR);
    await expect(page.locator('#gear')).toHaveClass(/active/);
    // 선택 상자에 똑같은 이름이 두 번 나오지 않고, 부착물 자리가 없는 도구는 표시된다.
    const names = await page.locator('#gear-mod-weapon option').allTextContents();
    expect(names.filter((item, index) => names.indexOf(item) !== index)).toEqual([]);
    expect(names.filter((item) => item.startsWith('APX 소화기'))).toHaveLength(2);
    expect(names.filter((item) => item.startsWith('APX 소화기')).every((item) => item.includes('같은 이름') && !item.includes('kegr_') && item.includes('부착물 자리 없음'))).toBe(true);
    // 부품 목록: 안쪽 스크롤 상자가 아니다.
    const list = page.locator('.gear-mod-partlist');
    const all = await list.locator('.gear-mod-part').count();
    expect(all).toBeGreaterThan(10);
    expect(await list.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
    // 종류로 거른다.
    const types = page.locator('.gear-mod-types button');
    await expect(types.first()).toHaveAttribute('aria-pressed', 'true');
    await types.filter({ hasText: '레드닷' }).click();
    await expect(types.filter({ hasText: '레드닷' })).toHaveAttribute('aria-pressed', 'true');
    await expect(types.filter({ hasText: '레드닷' })).toBeFocused();
    const some = await list.locator('.gear-mod-part').count();
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(all);
    for (const meta of await list.locator('.gear-mod-part small').allTextContents()) expect(meta).toContain('레드닷');
    await types.first().click();
    await expect(list.locator('.gear-mod-part')).toHaveCount(all);
});

test('재점검 F09·F12·N08 (휴대폰 피해 테스트): 고르는 칸이 결과보다 먼저 오고, 카드와 요약이 같은 발 수를 말하며, 표의 발 수가 화면 안에 있다', async ({ page }) => {
    await openGear(page, { viewport: PHONE });
    await page.locator('[data-gear-view="fit"]').click();
    await page.locator('[data-gear-preset="heavy"]').click();
    await page.locator('#gear-fit-weapon').selectOption(P4AR);
    const top = (selector) => page.locator(selector).first().evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
    const weaponTop = await top('#gear-fit-weapon');
    expect(await top('[data-gear-preset]')).toBeLessThan(weaponTop);
    expect(weaponTop).toBeLessThan(await top('.gear-fit-body'));
    expect(await top('.gear-fit-body')).toBeLessThan(await top('.gear-fit-table'));
    // 문서 순서도 같다(초점 이동 순서 = 보이는 순서).
    expect(await page.evaluate(() => [...document.querySelector('.gear-fit').children].map((node) => node.className.replace('gear-fit-main ', '')))).toEqual(['gear-fit-pick', 'gear-fit-body', 'gear-fit-result']);
    // 머리: 카드 · 요약 · 표가 같은 값.
    const headline = await page.locator('.gear-fit-headline dd').first().innerText();
    expect(headline).toMatch(/^\d+발$/);
    const head = page.locator('[data-gear-part="head"]');
    await expect(head.locator('.gear-body-label strong')).toHaveText(headline);
    await expect(head).toContainText('전체 체력 70 기준');
    await expect(head).toContainText('부위 체력 10');
    await expect(head).not.toContainText('HP');
    await expect(head.locator('meter')).toHaveCount(0);
    const row = page.locator('.gear-fit-table tbody tr').first();
    await expect(row.locator('td:visible')).toHaveCount(2);
    await expect(row.locator('td:visible').last()).toHaveText(headline);
    const wrap = await edges(page.locator('.gear-fit-result .gear-tablewrap'));
    expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth + 1);
    // 거리 칸을 비우면 0 이 아니라 기본값 10 으로 돌아간다.
    await page.locator('#gear-fit-distance').fill('');
    await page.locator('#gear-fit-distance').press('Tab');
    await expect(page.locator('#gear-fit-distance')).toHaveValue('10');
    // 선택 상자에 똑같은 이름이 두 번 나오지 않는다.
    for (const select of await page.locator('.gear-fit select').all()) {
        const names = await select.locator('option').allTextContents();
        expect(names.filter((item, index) => names.indexOf(item) !== index)).toEqual([]);
    }
});

test('재점검 N36 (PC 피해 테스트): 결과 표 7열이 틀 안에 다 들어온다', async ({ page }) => {
    await openGear(page);
    await page.locator('[data-gear-view="fit"]').click();
    await page.locator('[data-gear-preset="heavy"]').click();
    await page.locator('#gear-fit-weapon').selectOption(P4AR);
    await expect(page.locator('.gear-fit-table thead th:visible')).toHaveCount(7);
    const wrap = await edges(page.locator('.gear-fit-result .gear-tablewrap'));
    expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth + 1);
});

test('재점검 F07: 목록과 스킨·버전 표에서 이름이 같은 줄은 덧붙인 글로 구분된다', async ({ page }) => {
    await openGear(page);
    await page.locator('#gear-search').fill('소화기');
    const rows = page.locator('.gear-list tbody th');
    await expect(rows).toHaveCount(2);
    // 게임 파일의 내부 이름 대신 '같은 이름 1/2'처럼 몇 번째인지로 가른다.
    await expect(rows.nth(0)).toContainText('같은 이름 1/2');
    await expect(rows.nth(1)).toContainText('같은 이름 2/2');
    await expect(page.locator('.gear-list tbody')).not.toContainText('kegr_');
    await page.locator('#gear-search').fill('RYT 멀티툴');
    await page.locator('[data-gear-pick="grin_multitool_01"]').click();
    const names = await page.locator('.gear-variants tbody th').allInnerTexts();
    expect(names.length).toBeGreaterThan(8);
    expect(names.filter((item, index) => names.indexOf(item) !== index)).toEqual([]);
    const labels = await page.locator('.gear-variants [data-gear-add]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
    expect(labels.filter((item, index) => labels.indexOf(item) !== index)).toEqual([]);
});

test('재점검 F06 (무기 탭): 상세를 닫으면 초점이 보던 줄로 돌아가고, 필터를 바꾼 뒤 닫아도 필터가 남으며, 긴 탭 이름이 벌어지지 않는다', async ({ page }) => {
    await openGear(page);
    // 탭 이름의 토막 사이에 틈(단추의 gap)이 끼지 않는다.
    expect(await page.locator('[data-gear-view="fit"]').evaluate((tab) => tab.children.length)).toBe(1);
    const row = page.locator(`[data-gear-pick="${ARCLIGHT}"]`);
    // 값 없는 #gear 로 돌아가는 경우: 브라우저가 초점을 지운 뒤에도 보던 줄에 초점이 있다.
    await row.click();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#gear$/);
    await expect(row).toBeFocused();
    // 상세를 연 채 필터를 바꾸면 넓은 화면에는 상세가 옆에 남는다. 그때 '목록으로 돌아가기'는 필터를 되돌리지 않는다.
    await row.click();
    await page.locator('#gear-kind').selectOption('pistol');
    await page.locator('[data-gear-back]').click();
    await expect(page.locator('.gear-detail')).toHaveCount(0);
    await expect(page).toHaveURL(/#gear\?kind=pistol$/);
    await expect(page.locator('#gear-kind')).toHaveValue('pistol');
});

test('재점검 2차 F07·F13: 묶음 이름은 색 이름을 뺀 기본 이름이고, 이름이 같은 묶음은 들어 있는 스킨으로 구분하며, 방어구 이름은 한글이다', async ({ page }) => {
    await openGear(page);
    await page.locator('#gear-search').fill('장난감 권총');
    const toy = page.locator('.gear-list tbody th');
    await expect(toy).toHaveCount(2);
    await expect(toy.nth(0).locator('.gear-rowbtn')).toHaveText('와우블라스트 데스페라도 장난감 권총');
    await expect(toy.nth(0)).toContainText('스킨·버전 5종');
    await expect(toy.nth(1)).toContainText('별도 게임 모드 설정');
    await page.locator('[data-gear-view="armor"]').click();
    await page.locator('#gear-search').fill('벤처 헬멧');
    const rows = page.locator('.gear-list tbody th');
    await expect(rows.nth(0).locator('.gear-rowbtn')).toHaveText('벤처 헬멧');
    await expect(rows.nth(0)).toContainText('레드 외 25종');
    await expect(rows.nth(1).locator('.gear-rowbtn')).toHaveText('벤처 헬멧');
    await expect(rows.nth(1)).toContainText('올리브 외 1종');
    // 목록 전체: 줄 글이 똑같은 것이 없고, 한글 이름이 없는 묶음도 없다.
    await page.locator('#gear-search').fill('');
    await expect(countLine(page)).toContainText('488');
    const data = await page.evaluate(() => fetch('/data/gear/armor.json').then((response) => response.json()));
    expect(data.groups.filter((group) => !group.name.ko).map((group) => group.name.en)).toEqual([]);
    // 착용·피해 테스트 선택 상자: 같은 글이 두 번 나오지 않고 영어뿐인 이름이 없다.
    await page.locator('[data-gear-view="fit"]').click();
    for (const slot of ['helmet', 'core', 'arms', 'legs', 'undersuit']) {
        const names = await page.locator(`select[data-gear-slot="${slot}"] option`).allTextContents();
        expect(names.filter((item, index) => names.indexOf(item) !== index), slot).toEqual([]);
        expect(names.filter((item) => !/[가-힣]/.test(item)), slot).toEqual([]);
    }
    await expect(page.locator('select[data-gear-slot="helmet"]')).toContainText('호라이즌 헬멧');
    await expect(page.locator('select[data-gear-slot="helmet"]')).toContainText('ORC-mkX 헬멧 (아틱 외 5종)');
});

test('재점검 2차 F13: 제조사는 한글과 영어를 함께 보여 주고, 없으면 없다고 적으며, 발사 방식 표기는 한국어 패치 낱말이다', async ({ page }) => {
    await openGear(page);
    const makers = await page.locator('#gear-maker option').allTextContents();
    expect(makers).toContain('클라우스 & 베르너 (Klaus & Werner)');
    expect(makers).toContain('제조사 미상');
    expect(makers.filter((item) => !/[가-힣]/.test(item))).toEqual([]);
    await page.locator('#gear-search').fill('베르너');
    await expect(page.locator(`[data-gear-pick="${ARCLIGHT}"]`)).toBeVisible();
    await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
    await expect(page.locator('.gear-detail .gear-stats').first()).toContainText('클라우스 & 베르너 (Klaus & Werner)');
    const modes = await page.locator('.gear-detail .gear-tablewrap').first().locator('tbody th').allInnerTexts();
    expect(modes.map((item) => item.replace(/\s+/g, ' '))).toEqual(['점사', '단발 반자동']);
    await page.locator('#gear-search').fill('');
    await page.locator('[data-gear-pick="volt_pistol_energy_01"]').click();
    await expect(page.locator('.gear-detail .gear-stats').first()).toContainText('제조사게임 자료에 없음');
    // 개조 부품의 제조사도 같은 한글 이름을 쓴다.
    await page.goto('about:blank');
    await openGear(page, { hash: '#gear?mod=behr_rifle_ballistic_01&barrel=arma_barrel_comp_s2_03', fleet: true });
    await expect(page.locator('.gear-mod-part small').filter({ hasText: '제미니' }).first()).toBeVisible();
    await expect(page.locator('.gear-mod-partlist')).not.toContainText('Gemini ·');
});

test('재점검 2차 F11: 개조한 부품의 기록값이 기본 수치 칸에 꼬리표로 붙고, 설명문과 다른 값은 표시되며, 휴대폰 그림에는 부품이 안 나온다고 알린다', async ({ page }) => {
    await openGear(page, { viewport: PHONE, hash: '#gear?mod=behr_rifle_ballistic_01&barrel=arma_barrel_comp_s2_03&underbarrel=nvtc_ubarrel_lasr_s1', fleet: true });
    const base = page.locator('.gear-mod-stats .gear-stats');
    await expect(base).toContainText('물리 12');
    await expect(base.locator('.gear-mod-touch')).toHaveText(['부착물 기록값: +5% (토렌트 보정기2)', '부착물 기록값: +35% (토렌트 보정기2)']);
    await expect(page.locator('.gear-mod-table tbody tr').filter({ hasText: '조준 시간' })).toContainText('설명문과 다름');
    await expect(page.locator('.gear-mod-table tbody tr').filter({ hasText: '피해량' })).not.toContainText('설명문과 다름');
    // 레이저 포인터: 설명문은 '탄분산 -12.5%', 기록값은 −11.5%.
    await expect(page.locator('.gear-mod-table tbody tr').filter({ hasText: '최소 탄분산' }).filter({ hasText: '250-E 레이저 포인터' })).toContainText('−11.5% 설명문과 다름');
    // 게임 모드 전용 묶음은 선택 상자에서도 표시된다.
    await expect(page.locator('#gear-mod-weapon')).toContainText('와우블라스트 데스페라도 장난감 권총 레드 (별도 게임 모드 설정)');
    await expect(page.locator('.gear-mod-why')).toHaveText('화면이 작거나 터치 기기에서는 3D 대신 그림으로 보여 줍니다.');
    await expect(page.locator('.gear-mod-stillnote')).toContainText('장착한 부품은 그림에 나타나지 않고');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator('[data-gear-mod-strip]').click();
    await expect(base.locator('.gear-mod-touch')).toHaveCount(0);
});

test('재점검 2차 (PC): 상세를 연 채 필터를 바꾸면 주소에 장비가 남아 새로 고쳐도 상세가 열려 있다', async ({ page }) => {
    await openGear(page);
    await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
    await page.locator('#gear-kind').selectOption('pistol');
    await expect(page).toHaveURL(/#gear\?item=klwe_pistol_energy_01&kind=pistol$/);
    await page.reload();
    await expect(page.locator('#gear-detail-title')).toContainText('아크라이트 권총');
    await expect(page.locator('#gear-kind')).toHaveValue('pistol');
    // 필터에 걸러져 목록에서 빠지면 상세도 주소도 함께 닫힌다.
    await page.locator('#gear-kind').selectOption('rifle');
    await expect(page.locator('.gear-detail')).toHaveCount(0);
    await expect(page).toHaveURL(/#gear\?kind=rifle$/);
});

test('재점검 2차: 묶어 그린 표도 표로 읽히고, 휴대폰 장바구니의 숨은 머리글에 초점이 가지 않으며, 수량 단추는 줄 앞쪽에 선다', async ({ page }) => {
    await openGear(page, { viewport: PHONE });
    await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
    await expect(page.getByRole('table').filter({ has: page.locator('[data-gear-add]') }).getByRole('row')).toHaveCount(11);
    await expect(page.getByRole('rowheader', { name: '아크라이트 권총', exact: true })).toBeVisible();
    await page.locator(`[data-gear-add="${ARCLIGHT_BASE}"]`).click();
    await page.locator('[data-gear-view="cart"]').click();
    const cart = page.locator('.gear-cart-table');
    await expect(cart).toHaveAttribute('role', 'table');
    await expect(cart.getByRole('row')).toHaveCount(1);
    await expect(cart.getByRole('cell')).toHaveCount(5);
    expect(await cart.locator('thead').evaluate((head) => [...head.querySelectorAll('button')].filter((button) => button.getClientRects().length).length)).toBe(0);
    const row = await edges(cart.locator('tbody tr'));
    const qty = await edges(cart.locator('.gear-qty'));
    expect(qty.left - row.left).toBeLessThan(20);
});

for (const width of [820, 1024, 1200, 1280]) {
    test(`재점검 2차 (${width}px): 목록과 피해 테스트 표가 틀 안에서 옆으로 밀리지 않는다`, async ({ page }) => {
        await openGear(page, { viewport: { width, height: 900 } });
        for (const view of ['weapon', 'armor']) {
            await page.locator(`[data-gear-view="${view}"]`).click();
            await expect(page.locator('.gear-list tbody tr').first()).toBeVisible();
            const list = await edges(page.locator('.gear-list .gear-tablewrap'));
            expect(list.scrollWidth, view).toBeLessThanOrEqual(list.clientWidth + 1);
        }
        await page.locator('[data-gear-view="fit"]').click();
        await page.locator('#gear-fit-weapon').selectOption(ARCLIGHT);
        const fit = await edges(page.locator('.gear-special .gear-tablewrap'));
        expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth + 1);
    });
}

test('재점검 2차 F05: 숫자 필터에 치는 도중 늦게 도착한 자료가 화면을 다시 그려도 치던 글자가 남는다', async ({ page }) => {
    // 그림 목록 응답을 붙잡아 두었다가 "2"를 친 뒤에 보낸다(느린 연결에서 생기던 일: 다시 그리며 "2"가 지워져 "0"만 남았다).
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/data/gear/images.json*', async (route) => { await held; await route.fallback(); });
    await openGear(page);
    const mag = page.locator('#gear-min-mag');
    await mag.click();
    await page.keyboard.type('2');
    const arrived = page.waitForResponse('**/data/gear/images.json*');
    release();
    await arrived;
    await expect(page.locator('.gear-list img.gear-thumb').first()).toBeAttached();
    await page.keyboard.type('0');
    await expect(mag).toHaveValue('20');
    await expect(mag).toBeFocused();
    await expect(page).toHaveURL(/#gear\?mag=20$/);
});

test('재점검 2차 N57: 목록을 다시 그려도 이미 받은 그림 요소를 그대로 쓴다(같은 그림을 다시 요청하지 않는다)', async ({ page }) => {
    await openGear(page);
    const thumb = page.locator(`[data-gear-pick="${ARCLIGHT}"]`).locator('xpath=ancestor::tr').locator('img.gear-thumb');
    await expect(thumb).toBeAttached();
    await thumb.evaluate((node) => { node.keptMark = true; });
    // 상세 열기는 화면 전체를, 숫자 필터는 목록 쪽만 다시 그린다. 두 경우 모두 그림 요소가 바뀌지 않는다.
    await page.locator(`[data-gear-pick="${ARCLIGHT}"]`).click();
    await expect(page.locator('#gear-detail-title')).toHaveText('아크라이트 권총');
    expect(await thumb.evaluate((node) => node.keptMark === true)).toBe(true);
    await page.locator('#gear-min-mag').fill('20');
    await expect(countLine(page)).not.toHaveText(/^62 \//);
    expect(await thumb.evaluate((node) => node.keptMark === true)).toBe(true);
});
