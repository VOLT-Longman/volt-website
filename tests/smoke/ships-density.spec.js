const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, openShipFilters, trackConsoleErrors } = require('./helpers');

// 함선DB 2단계 개편: 보기 방식(카드/목록) 기억, 24척씩 나눠 그리기, 필터 창(팝오버·시트), 주소(#ships?…) 상태, 비교함.
const grid = (page) => page.locator('#ships-grid');
const items = (page) => page.locator('#ships-grid [data-ship-id]');
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));
// 구매처 · 제원(지연 로드)이 오면 목록을 한 번 더 그린다. 줄을 붙잡고 재는 검사는 그 뒤에 시작한다(그리는 도중에 잡은 줄이 사라지지 않게).
async function gotoShipsSettled(page, hash) {
    await gotoSection(page, hash);
    await page.waitForFunction(() => Boolean(window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET));
}
const params = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(window.location.hash.split('?')[1] || '')));

test.describe('함선DB: 보기 방식 · 나눠 보기 · 필터 창 · 주소 상태', () => {
    test('보기 방식: 넓은 화면은 카드, 휴대폰은 목록이 기본이고 고른 방식은 다시 열어도 유지된다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await mockApi(page);
        await gotoSection(page, '#ships');
        await expect(grid(page)).toHaveAttribute('data-view', 'cards');
        await expect(page.locator('[data-ship-density="cards"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#ships-grid .ship-card')).toHaveCount(24);

        // 키보드로 목록 보기를 고른다.
        await page.locator('[data-ship-density="list"]').focus();
        await page.keyboard.press('Enter');
        await expect(grid(page)).toHaveAttribute('data-view', 'list');
        await expect(page.locator('[data-ship-density="list"]')).toHaveAttribute('aria-pressed', 'true');
        const rows = page.locator('#ships-grid .ship-list tbody tr');
        await expect(rows).toHaveCount(24);
        // 한 줄 약 56px, 이름 · 제조사 · 크기 · 역할 · 화물 · 승무원 · 가격 칸.
        const heights = await rows.evaluateAll((list) => list.slice(0, 8).map((row) => Math.round(row.getBoundingClientRect().height)));
        expect(Math.max(...heights)).toBeLessThanOrEqual(60);
        expect(Math.min(...heights)).toBeGreaterThanOrEqual(56);
        await expect(page.locator('#ships-grid .ship-list thead th')).toHaveText([/함선/, '제조사', /크기/, '역할', /화물/, /승무원/, /최저 구매가/, /격납고/]);
        expect((await params(page)).view).toBe('list');

        // 주소 값 없이 다시 열어도 기억한 방식으로 연다.
        await gotoSection(page, '#notices');
        await gotoSection(page, '#ships');
        await page.reload();
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        await expect(grid(page)).toHaveAttribute('data-view', 'list');
        await expect(rows).toHaveCount(24);
        expect(errors).toEqual([]);
    });

    test('휴대폰 390px: 기본이 한 줄 목록이고 화면 길이가 예전(카드 24장 14,594px)의 절반 아래다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoShipsSettled(page, '#ships');
        await expect(grid(page)).toHaveAttribute('data-view', 'list');
        await expect(items(page)).toHaveCount(24);
        // 목록이 첫 화면에서 바로 시작한다(필터가 여러 줄을 차지하지 않는다).
        // wave1:ranking — 위에 하위 보기 줄(함선 목록 · 순위 · 표로 비교 · 크기 비교, 44px 손가락 자리) 한 줄이 생겨 520 → 600.
        expect((await items(page).first().boundingBox()).y).toBeLessThan(600);
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(7297);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        // 줄을 누르면 상세가 열린다.
        await items(page).first().locator('.ship-name-btn').click();
        await expect(page.locator('#global-modal')).toHaveClass(/active/);
    });

    for (const view of ['cards', 'list']) {
        test(`나눠 보기(${view}): 더 보기 · 비교 추가에도 화면이 튀지 않고 초점이 이어진다`, async ({ page }) => {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await mockApi(page);
            await gotoShipsSettled(page, `#ships?view=${view}`);
            await expect(items(page)).toHaveCount(24);
            await expect(page.locator('.ships-pager-count')).toHaveText('248척 중 24척 표시');

            const more = page.locator('#ships-grid [data-ships-more]');
            await more.scrollIntoViewIfNeeded();
            const before = await scrollY(page);
            const anchor = items(page).nth(23);
            const anchorTop = (await anchor.boundingBox()).y;
            await more.click();
            await expect(items(page)).toHaveCount(48);
            await expect(page.locator('.ships-pager-count')).toHaveText('248척 중 48척 표시');
            await expect(more).toHaveText('더 보기 (200척 남음)');
            // 화면 위치와 보던 항목의 자리가 그대로다.
            expect(Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(2);
            expect(Math.abs((await anchor.boundingBox()).y - anchorTop)).toBeLessThanOrEqual(2);
            // 새로 나타난 첫 함선으로 초점이 옮겨 간다.
            await expect(items(page).nth(24).locator('.ship-name-btn')).toBeFocused();
            expect((await params(page)).n).toBe('48');

            // 비교 추가: 비교함은 목록 아래에 붙어 나타나므로 목록이 밀리지 않는다.
            const target = items(page).nth(30);
            await target.scrollIntoViewIfNeeded();
            const compare = target.locator('[data-compare-ship-id]');
            const y = await scrollY(page);
            const top = (await target.boundingBox()).y;
            await compare.click();
            await expect(compare).toHaveAttribute('aria-pressed', 'true');
            await expect(compare).toBeFocused();
            const bar = page.locator('#ship-compare-bar');
            await expect(bar).toBeVisible();
            await expect(page.locator('#ship-compare-summary')).toHaveText('1 / 3척 선택');
            expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(2);
            expect(Math.abs((await target.boundingBox()).y - top)).toBeLessThanOrEqual(2);
            // 화면 아래에 붙어 보인다.
            const box = await bar.boundingBox();
            expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
            await expect(items(page)).toHaveCount(48);
        });
    }

    test('비교함: 결과가 0척이어도 고른 수가 그대로 보이고, 이름 칩으로 뺄 수 있다', async ({ page }) => {
        await mockApi(page);
        await gotoShipsSettled(page, '#ships');
        await items(page).nth(0).locator('[data-compare-ship-id]').click();
        await items(page).nth(1).locator('[data-compare-ship-id]').click();
        await expect(page.locator('#ship-compare-summary')).toHaveText('2 / 3척 선택');
        await expect(page.locator('#ship-compare-open')).toBeEnabled();

        await page.locator('#ship-search').fill('zzzz-없는-함선');
        await expect(page.locator('#ship-results-summary strong')).toHaveText('0척');
        await expect(page.locator('#ship-compare-bar')).toBeVisible();
        await expect(page.locator('#ship-compare-summary')).toHaveText('2 / 3척 선택');
        const chips = page.locator('#ship-compare-names [data-compare-remove]');
        await expect(chips).toHaveCount(2);
        await chips.first().click();
        await expect(page.locator('#ship-compare-summary')).toHaveText('1 / 3척 선택');
        await expect(page.locator('#ship-compare-open')).toBeDisabled();
        await page.locator('#ship-compare-clear').click();
        await expect(page.locator('#ship-compare-bar')).toBeHidden();
        // 빈 결과에서 바로 되돌릴 수 있다.
        await page.locator('#ships-grid [data-ship-reset]').click();
        await expect(page.locator('#ship-results-summary strong')).toHaveText('248척');
        await expect(page.locator('#ship-search')).toBeFocused();
    });

    test('필터 창(넓은 화면 팝오버): 키보드로 열고, 초점이 안에서 돌고, Esc 로 닫으면 단추로 돌아온다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const toggle = page.locator('#ship-advanced-toggle');
        const panel = page.locator('#ship-filter-panel');
        await expect(panel).toBeHidden();
        await toggle.focus();
        await page.keyboard.press('Enter');
        await expect(panel).toBeVisible();
        await expect(panel).toHaveAttribute('role', 'dialog');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(panel).toBeFocused();

        // 초점 가둠: 첫 요소에서 Shift+Tab → 마지막(결과 보기), 거기서 Tab → 첫 요소(닫기).
        await page.keyboard.press('Tab');
        await expect(panel.locator('.v-sheet-close')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator('#ship-filter-apply')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(panel.locator('.v-sheet-close')).toBeFocused();

        // 칩을 키보드로 켠다: 결과 수 · 배지 · '보기' 단추가 함께 바뀐다.
        await page.locator('[data-size-tag="capital"]').focus();
        await page.keyboard.press('Space');
        await expect(page.locator('[data-size-tag="capital"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('[data-size-tag="capital"]')).toBeFocused();
        await expect(page.locator('#ship-filter-count')).toHaveText('1');
        const total = (await page.locator('#ship-results-summary strong').textContent()).trim();
        await expect(page.locator('#ship-filter-apply')).toHaveText(`${total} 보기`);

        await page.keyboard.press('Escape');
        await expect(panel).toBeHidden();
        await expect(toggle).toBeFocused();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');

        // 적용한 필터는 사람이 읽는 이름의 칩으로 보이고, 칩을 누르면 풀린다.
        const chips = page.locator('#ship-active-filters .v-chip');
        await expect(chips).toHaveText(['캐피탈×']);
        await expect(chips.first()).toHaveAttribute('aria-label', '캐피탈 필터 해제');
        await chips.first().focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#ship-active-filters')).toBeHidden();
        await expect(page.locator('#ship-results-summary strong')).toHaveText('248척');
        await expect(toggle).toBeFocused();

        // 바깥을 누르면 닫히고, 그 누름은 그대로 전달된다(뒤 화면을 막지 않는다).
        await toggle.click();
        await expect(panel).toBeVisible();
        await page.locator('#ship-search').click();
        await expect(panel).toBeHidden();
        await expect(page.locator('#ship-search')).toBeFocused();
    });

    test('필터 시트(휴대폰 390px): 아래에서 올라오는 대화상자, 제조사 포함, 사람이 읽는 칩 이름', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await mockApi(page);
        await gotoSection(page, '#ships');
        const toggle = page.locator('#ship-advanced-toggle');
        const panel = page.locator('#ship-filter-panel');
        // 닫혀 있을 때 도구막대에는 검색 · 정렬 · 필터 · 보기 방식만 있다.
        await expect(page.locator('.ships-toolbar #ship-manufacturer')).toHaveCount(0);
        await toggle.click();
        await expect(panel).toBeVisible();
        await expect(panel).toHaveAttribute('aria-modal', 'true');
        await expect(page.locator('.v-sheet-backdrop')).toBeVisible();
        const box = await panel.boundingBox();
        expect(Math.abs(box.y + box.height - 844)).toBeLessThanOrEqual(1);
        expect(box.width).toBe(390);

        const manufacturer = panel.locator('#ship-manufacturer');
        await expect(manufacturer).toBeVisible();
        await manufacturer.selectOption('drake-interplanetary');
        await panel.locator('[data-size-tag="large"]').click();
        await panel.locator('.cargo-filter-btn[data-cargo-min="100"]').click();
        await expect(page.locator('#ship-filter-count')).toHaveText('3');
        // 시트 안의 모든 조작 요소는 44px 이상.
        const small = await panel.locator('button:visible, select:visible').evaluateAll((nodes) => nodes
            .filter((node) => node.getBoundingClientRect().height < 44).map((node) => node.textContent.trim() || node.id));
        expect(small).toEqual([]);

        await page.keyboard.press('Escape');
        await expect(panel).toBeHidden();
        await expect(page.locator('.v-sheet-backdrop')).toHaveCount(0);
        await expect(toggle).toBeFocused();
        // 날것의 키(drake-interplanetary)가 아니라 화면 이름으로 보인다.
        await expect(page.locator('#ship-active-filters .v-chip')).toHaveText(['드레이크 인터플래네터리×', '대형×', '100 SCU+×']);
        await expect(page.locator('#ship-active-filters')).not.toContainText('drake-interplanetary');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

        // '초기화' 는 창 안에서 모든 조건을 지우고, 'N척 보기' 는 창을 닫는다.
        await toggle.click();
        await page.locator('#ship-filter-reset').click();
        await expect(page.locator('#ship-filter-apply')).toHaveText('248척 보기');
        await page.locator('#ship-filter-apply').click();
        await expect(panel).toBeHidden();
        await expect(page.locator('#ship-active-filters')).toBeHidden();
    });

    test('주소 상태: 검색 · 필터 · 정렬 · 보기 방식 · 펼친 수가 #ships?… 에 남고 다시 열면 그대로다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#notices');
        await gotoSection(page, '#ships');
        await page.locator('#ship-sort').selectOption('cargo-desc');
        await openShipFilters(page);
        await page.locator('[data-role-tag="combat"]').click();
        await page.locator('#ship-hide-unreleased').check();
        await page.locator('#ship-filter-apply').click();
        await page.locator('[data-ship-density="list"]').click();
        const total = Number((await page.locator('#ship-results-summary strong').textContent()).replace(/\D/g, ''));
        expect(total).toBeGreaterThan(24);
        await page.locator('#ships-grid [data-ships-more]').click();
        const shown = Math.min(48, total);
        await expect(items(page)).toHaveCount(shown);

        expect(await params(page)).toEqual({ sort: 'cargo-desc', role: 'combat', unrel: '1', view: 'list', n: String(shown) });
        const ids = await items(page).evaluateAll((rows) => rows.map((row) => row.dataset.shipId));
        const hash = await page.evaluate(() => window.location.hash);

        // 필터를 바꾸는 동안 뒤로 가기 기록은 늘지 않는다: 뒤로 가면 앞 화면이다.
        await page.goBack();
        await expect(page.locator('#notices')).toHaveClass(/active/);

        // 공유한 주소를 새로 열면 같은 상태다.
        await page.goto(`/${hash}`);
        await page.reload();
        await page.waitForFunction(() => Boolean(window.VOLT_APP));
        await expect(grid(page)).toHaveAttribute('data-view', 'list');
        await expect(items(page)).toHaveCount(shown);
        expect(await items(page).evaluateAll((rows) => rows.map((row) => row.dataset.shipId))).toEqual(ids);
        await expect(page.locator('#ship-sort')).toHaveValue('cargo-desc');
        await expect(page.locator('#ship-filter-count')).toHaveText('2');
        await expect(page.locator('#ship-active-filters .v-chip')).toHaveText(['전투×', '미구현 제외×']);
        await expect(page.locator('#ships-grid th[aria-sort="descending"]')).toContainText('화물');
        await openShipFilters(page);
        await expect(page.locator('[data-role-tag="combat"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#ship-hide-unreleased')).toBeChecked();

        // 목록 머리로 정렬을 바꾸면 선택 상자와 주소가 함께 바뀌고, 초점은 그 머리에 남는다.
        await page.keyboard.press('Escape');
        await page.locator('#ships-grid [data-ship-sort="name"]').click();
        await expect(page.locator('#ship-sort')).toHaveValue('name-asc');
        await expect(page.locator('#ships-grid [data-ship-sort="name"]')).toBeFocused();
        expect((await params(page)).sort).toBeUndefined();
        // 메뉴의 #ships 로 다시 들어와도 상태를 잃지 않는다.
        await page.evaluate(() => { window.location.hash = '#ships'; });
        await expect.poll(async () => (await params(page)).role).toBe('combat');
        await expect(page.locator('#ship-filter-count')).toHaveText('2');

        // 제조사 · 검색어 · 최소 화물도 주소에서 되살아난다.
        await gotoSection(page, '#ships?mfr=aegis-dynamics&q=' + encodeURIComponent('뱅가드') + '&cargo=100&view=cards');
        await expect(page.locator('#ship-manufacturer')).toHaveValue('aegis-dynamics');
        await expect(page.locator('#ship-search')).toHaveValue('뱅가드');
        await expect(page.locator('#ship-active-filters .v-chip')).toHaveText(['이지스 다이나믹스×', '100 SCU+×']);
        await expect(grid(page)).toHaveAttribute('data-view', 'cards');
    });
});
