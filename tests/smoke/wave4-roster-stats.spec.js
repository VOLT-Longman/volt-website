// wave4:roster — 함대 보유 함선(#fleet-ships)의 함대 통계와 함선별 보유 멤버 조회(모의 API).
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

const ITEMS = [
    { ship: 'c2-hercules', owners: 3, units: 4, names: ['앨리스'] },
    { ship: 'prospector', owners: 2, units: 2, names: [] },
    { ship: 'cutlass-black', owners: 1, units: 1, names: [] },
    { ship: 'no-such-ship', owners: 1, units: 1, names: [] },
];
const MEMBER_NAMES = Array.from({ length: 50 }, (_, index) => `멤버${String(index).padStart(2, '0')}`);

// 서버 응답 모양(functions/_shared/fleet-roster.js)을 따른다. 이름은 viewer 가 member 일 때만 넣는다.
async function mockRoster(page, viewer) {
    const calls = [];
    await page.route(/\/api\/fleet\/roster(?:\?.*)?$/, (route) => {
        const url = new URL(route.request().url());
        calls.push(`${url.pathname}${url.search}`);
        const ship = url.searchParams.get('ship');
        if (ship === null) {
            const items = ITEMS.map((row) => (viewer === 'member' ? row : { ship: row.ship, owners: row.owners, units: row.units }));
            return route.fulfill({ json: { available: true, viewer, totals: { members: 5, units: 8, types: 4 }, items } });
        }
        const row = ITEMS.find((entry) => entry.ship === ship);
        const body = { available: true, viewer, ship, owners: row?.owners || 0, units: row?.units || 0 };
        if (viewer === 'member') {
            const big = ship === 'c2-hercules';
            Object.assign(body, big
                ? { owners: 70, units: 80, names: MEMBER_NAMES, namedCount: 62, hiddenCount: 8, namesLimit: 50 }
                : { names: [], namedCount: 0, hiddenCount: body.owners, namesLimit: 50 });
        }
        return route.fulfill({ json: body });
    });
    await page.route(/\/api\/me\/ships(?:\?.*)?$/, (route) => route.fulfill({ json: { available: true, account: 'test-user', limit: 100, showName: false, items: [] } }));
    return calls;
}

test('함대 통계: 합계와 역할 · 규모 · 제조사별 묶음은 함선DB 분류로 채운다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: false, community: true });
    await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships');
    const stats = page.locator('[data-fleet-stats]');
    await expect(stats.locator('h3')).toHaveText('함대 통계');
    await expect(stats.locator('.fleet-stat-tile strong')).toHaveText(['5명', '8척', '4종']);
    // 기대값은 화면과 같은 함선DB 자료로 계산한다(분류를 테스트에 적어 두지 않는다).
    const expected = await page.evaluate((items) => {
        const core = window.VOLT_FLEET_CORE;
        const group = (keyOf) => {
            const map = new Map();
            for (const item of items) {
                const meta = core.shipMeta(item.ship);
                const key = keyOf(meta) || 'none';
                const entry = map.get(key) || { units: 0, types: 0 };
                entry.units += item.units; entry.types += 1;
                map.set(key, entry);
            }
            return Object.fromEntries(map);
        };
        return { role: group((meta) => meta.role), size: group((meta) => meta.sizeKey), maker: group((meta) => meta.makerKey), hercules: core.shipMeta('c2-hercules') };
    }, ITEMS);
    expect(expected.hercules.sizeKey).toBeTruthy();
    for (const axis of ['role', 'size', 'maker']) {
        const card = stats.locator(`[data-fleet-stat="${axis}"]`);
        await expect(card.locator('.fleet-stat-row')).toHaveCount(Object.keys(expected[axis]).length);
        for (const [key, value] of Object.entries(expected[axis])) {
            await expect(card.locator(`[data-fleet-stat-group="${key}"] .fleet-stat-value`)).toHaveText(`${value.units}척 · ${value.types}종`);
        }
    }
    // 함선DB에 없는 함선은 "분류 없음"으로 묶인다.
    await expect(stats.locator('[data-fleet-stat="size"] [data-fleet-stat-group="none"] .fleet-stat-label')).toHaveText('분류 없음');
    await expect(stats.locator(`[data-fleet-stat="size"] [data-fleet-stat-group="${expected.hercules.sizeKey}"] .fleet-stat-label`)).toHaveText(expected.hercules.sizeLabel);
    // 한국어 화면의 제조사 이름은 함선DB 필터와 같은 한글 표기다(영어 원문 "Crusader"가 아니다).
    await expect(stats.locator('[data-fleet-stat="maker"] [data-fleet-stat-group="crusader-industries"] .fleet-stat-label')).toHaveText('크루세이더 인더스트리');
    expect(errors).toEqual([]);
});

test('함선별 보유 멤버: 손님은 수만 보고 이름 · 비공개 수가 없으며, 주소로 바로 열 수 있다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: false, community: true });
    const calls = await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships?ship=prospector');
    const lookup = page.locator('[data-fleet-lookup]');
    await expect(lookup.locator('#fleet-lookup-ship')).toHaveValue('prospector');
    await expect(lookup.locator('[data-fleet-lookup-count]')).toContainText('보유 멤버 2명 · 함선 2척');
    await expect(lookup).toContainText('멤버 이름은 로그인한 커뮤니티 멤버에게만');
    await expect(lookup.locator('[data-fleet-lookup-names]')).toHaveCount(0);
    await expect(lookup.locator('[data-fleet-lookup-hidden]')).toHaveCount(0);
    expect(calls).toContain('/api/fleet/roster?ship=prospector');

    // 목록에서 고르면 주소도 바뀐다. 아무도 없는 함선은 그렇게 알린다.
    await lookup.locator('#fleet-lookup-search').fill('javelin');
    await lookup.locator('#fleet-lookup-ship').selectOption('javelin');
    await expect(lookup.locator('[data-fleet-lookup-count]')).toContainText('이 함선을 등록한 멤버가 없습니다.');
    await expect(page).toHaveURL(/#fleet-ships\?ship=javelin$/);
    await expect(page.locator('#fleet-ships-app')).not.toContainText('앨리스');
    expect(errors).toEqual([]);
});

test('함선별 보유 멤버: 커뮤니티 멤버는 공개 이름(최대 50명)과 이름 비공개 멤버 수를 본다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: true });
    await mockRoster(page, 'member');
    await gotoSection(page, '#fleet-ships');
    const lookup = page.locator('[data-fleet-lookup]');
    await expect(lookup.locator('#fleet-lookup-ship option').nth(1)).toBeAttached();
    await lookup.locator('#fleet-lookup-ship').selectOption('c2-hercules');
    await expect(lookup.locator('[data-fleet-lookup-count]')).toContainText('보유 멤버 70명 · 함선 80척');
    await expect(lookup.locator('[data-fleet-lookup-names] li')).toHaveCount(51);
    await expect(lookup.locator('[data-fleet-lookup-names] li').first()).toHaveText('멤버00');
    await expect(lookup.locator('[data-fleet-lookup-names] .is-more')).toHaveText('외 12명');
    await expect(lookup.locator('[data-fleet-lookup-hidden]')).toHaveText('이름 비공개 멤버 8명');
    await lookup.locator('#fleet-lookup-ship').selectOption('prospector');
    await expect(lookup.locator('[data-fleet-lookup-names]')).toHaveCount(0);
    await expect(lookup.locator('[data-fleet-lookup-hidden]')).toHaveText('이름 비공개 멤버 2명');
    expect(errors).toEqual([]);
});

test('함선DB 상세의 "함대 보유 현황" 단추는 그 함선의 보유 멤버 조회로 간다', async ({ page }) => {
    await mockApi(page, { loggedIn: false, community: true });
    const calls = await mockRoster(page, 'guest');
    await gotoSection(page, '#ships');
    await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
    await page.locator('#ship-search').fill('Prospector');
    await page.locator('#ships-grid [data-ship-id="prospector"] .ship-name-btn').click();
    const dialog = page.locator('#global-modal.active .modal-card');
    await dialog.locator('[data-volt-open="fleet-ships"]').click();
    await expect(page.locator('#fleet-ships')).toHaveClass(/active/);
    await expect(page.locator('#global-modal.active')).toHaveCount(0);
    await expect(page.locator('#fleet-lookup-ship')).toHaveValue('prospector');
    await expect(page.locator('[data-fleet-lookup-count]')).toContainText('보유 멤버 2명');
    expect(calls).toContain('/api/fleet/roster?ship=prospector');
});

test('함대 통계 · 보유 멤버 조회: 영어 화면', async ({ page }) => {
    await mockApi(page, { loggedIn: false, community: true });
    await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships?ship=prospector');
    await expect(page.locator('[data-fleet-lookup-count]')).toContainText('보유 멤버 2명');
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(page.locator('[data-fleet-stats] h3')).toHaveText('Fleet statistics');
    await expect(page.locator('[data-fleet-lookup] h3')).toHaveText('Who owns this ship');
    await expect(page.locator('[data-fleet-lookup-count]')).toContainText('Owners: 2 · Ships: 2');
    await expect(page.locator('[data-fleet-stat="role"] .fleet-stat-value').first()).toContainText(/^Ships: \d+ · Types: \d+$/);
});

test('함대 통계 · 보유 멤버 조회: 화면 읽기 도구용 비율 글, 알림 영역은 보유 수 줄만', async ({ page }) => {
    await mockApi(page, { loggedIn: true });
    await mockRoster(page, 'member');
    await gotoSection(page, '#fleet-ships?ship=c2-hercules');
    // 각 묶음의 비율(막대)은 숨은 글로도 있다.
    const share = page.locator('[data-fleet-stat="role"] .fleet-stat-row [data-fleet-stat-share]').first();
    await expect(share).toHaveClass(/sr-only/);
    await expect(share).toHaveText(/ · 전체 함선의 \d+%$/);
    // 알림 영역(role=status)에는 보유 수 줄만 있고, 이름 목록은 밖에 있다.
    const live = page.locator('[data-fleet-lookup] [data-fleet-lookup-live]');
    await expect(live).toHaveAttribute('role', 'status');
    await expect(live.locator('[data-fleet-lookup-count]')).toContainText('보유 멤버 70명');
    await expect(live.locator('[data-fleet-lookup-names]')).toHaveCount(0);
    await expect(page.locator('[data-fleet-lookup] [data-fleet-lookup-details] [data-fleet-lookup-names] li')).toHaveCount(51);
    await expect(page.locator('[data-fleet-lookup-result][role="status"]')).toHaveCount(0);
});

test('함대 통계: 휴대폰 화면에서 합계 칸은 한 줄에 하나씩, 가로로 넘치지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockApi(page, { loggedIn: false, community: true });
    await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships');
    const tiles = page.locator('[data-fleet-stats] .fleet-stat-tile');
    await expect(tiles).toHaveCount(3);
    const boxes = await tiles.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()).map((rect) => ({ top: Math.round(rect.top), width: Math.round(rect.width) })));
    expect(new Set(boxes.map((box) => box.top)).size).toBe(3);
    expect(Math.min(...boxes.map((box) => box.width))).toBeGreaterThan(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// 2026-12-07 UI 점검: 함선DB 자료(커뮤니티 멤버 전용)를 받을 수 없는 손님 · 역할 없는 계정에게
// 함선 ID · "분류 없음" · 끝나지 않는 "불러오는 중" 대신 잠금 안내와 전체 수만 보인다.
for (const who of [
    { name: '손님', options: { loggedIn: false, community: false }, viewer: 'guest', access: 'signedOut', button: '디스코드로 로그인' },
    { name: '역할 없는 계정', options: { loggedIn: true, community: false, communityMember: false, roles: [] }, viewer: 'nonmember', access: 'missingRole', button: '권한 다시 확인' },
]) {
    test(`함선 자료 잠금(${who.name}): 함선 ID · 분류 없음 · 불러오는 중 없이 잠금 안내를 둔다`, async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page, who.options);
        await mockRoster(page, who.viewer);
        await gotoSection(page, '#fleet-ships');
        const app = page.locator('#fleet-ships-app');
        await expect(app.locator(`[data-fleet-locked="${who.access}"]`)).toBeVisible();
        await expect(app.locator('[data-fleet-locked] h3')).toHaveText('함선 이름과 함대 통계는 커뮤니티 멤버에게만 열립니다');
        await expect(app.locator('[data-fleet-totals]')).toHaveText('등록 멤버 5명 · 함선 8척 · 4종');
        await expect(app.locator('[data-fleet-locked]').getByRole(who.access === 'signedOut' ? 'link' : 'button', { name: who.button })).toBeVisible();
        await expect(app.locator('.fleet-table')).toHaveCount(0);
        await expect(app.locator('[data-fleet-stats]')).toHaveCount(0);
        await expect(app).not.toContainText('c2-hercules');
        await expect(app).not.toContainText('분류 없음');
        await expect(app).not.toContainText('불러오는 중');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        if (who.access === 'missingRole') {
            await expect(app.locator('[data-fleet-locked]')).toContainText('커뮤니티 멤버 역할이 확인되지 않았습니다');
            // '권한 다시 확인'은 함선DB 잠금 안내와 같은 확인(refresh=1)을 부른다.
            const refresh = page.waitForRequest((request) => request.url().includes('/auth/me?refresh=1'));
            await app.getByRole('button', { name: '권한 다시 확인' }).click();
            await refresh;
        }
        expect(errors).toEqual([]);
    });
}

test('함대 보유 함선: 휴대폰 표는 줄마다 카드로 쌓여 보유 수 · 보유 멤버가 잘리지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, { loggedIn: false, community: true });
    await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships');
    const row = page.locator('[data-fleet-ship="c2-hercules"]');
    await expect(row).toBeVisible();
    const wrap = page.locator('.fleet-table-wrap');
    expect(await wrap.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    for (const cell of ['.fleet-col-units', '.fleet-col-owners']) {
        const box = await row.locator(cell).boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    await expect(row.locator('.fleet-col-units')).toHaveText('4척');
    await expect(row.locator('.fleet-col-owners')).toHaveText('3명');
    // 보유 수 · 보유 멤버가 제조사 · 역할보다 먼저(위에) 온다.
    const units = await row.locator('.fleet-col-units').boundingBox();
    const maker = await row.locator('.fleet-col-maker').boundingBox();
    expect(units.y).toBeLessThan(maker.y);
});

test('함대 보유 함선: 두 찾기 칸은 이름 · 예시가 다르고, 안내 글은 한 번만 쓴다', async ({ page }) => {
    await mockApi(page, { loggedIn: false, community: true });
    await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships');
    await expect(page.locator('label[for="fleet-lookup-search"] span')).toHaveText('함선별 보유 멤버 찾기');
    await expect(page.locator('#fleet-lookup-search')).toHaveAttribute('placeholder', '함선 이름 입력');
    await expect(page.locator('label[for="fleet-ships-search"] span')).toHaveText('목록에서 함선 찾기');
    await expect(page.locator('#fleet-ships-search')).toHaveAttribute('placeholder', '예: 허큘리스, 프로스펙터');
    await expect(page.locator('.fleet-notice')).toHaveText('멤버 이름은 로그인한 커뮤니티 멤버에게만, 본인이 공개를 고른 경우에만 보입니다.');
    await expect(page.locator('#fleet-lookup-ship option').first()).toHaveText('함선을 선택하세요');
});
