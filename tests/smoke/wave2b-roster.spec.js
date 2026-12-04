// wave2b:roster — 함대 보유 함선(#fleet-ships), "내 함선" 선택, 일정의 작전 배치: 손님 · 역할 없는 계정 · 멤버(모의 API).
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

const EVENT = { id: 'op-roster', title: '합동 운송 작전', description: '작전 설명', type: '작전', status: '예정', dateLabel: '2099.01.15', eventDate: '2099-01-15', published: true };

// 서버 응답 모양(functions/_shared/fleet-roster.js)을 따르는 모의 API. viewer 별로 이름을 넣고 뺀다.
async function mockRoster(page, viewer) {
    const store = { mine: [], showName: false, calls: [], deploy: [], deployShowName: false };
    const aggregate = () => {
        const base = [{ ship: 'c2-hercules', owners: 2, units: 3, names: ['앨리스'] }, { ship: 'prospector', owners: 1, units: 1, names: [] }];
        for (const item of store.mine) {
            const row = base.find((entry) => entry.ship === item.ship);
            if (row) { row.owners += 1; row.units += item.units; } else base.push({ ship: item.ship, owners: 1, units: item.units, names: [] });
        }
        const items = base.map((row) => (viewer === 'member' ? row : { ship: row.ship, owners: row.owners, units: row.units }));
        return { available: true, viewer, totals: { members: 3 + (store.mine.length ? 1 : 0), units: items.reduce((sum, row) => sum + row.units, 0), types: items.length }, items };
    };
    const myList = () => ({ available: true, account: 'test-user', limit: 100, showName: store.showName, items: store.mine.map((item) => ({ ...item, note: item.note || '', updatedAt: '2026-12-04T00:00:00.000Z' })) });
    const eventBody = () => {
        const totals = { members: 2 + (store.deploy.length ? 1 : 0), ships: 2 + store.deploy.length };
        if (viewer !== 'member') return { available: true, found: true, viewer, totals };
        return { available: true, found: true, viewer, totals, limit: 5, mine: store.deploy, mineShowName: store.deployShowName,
            byShip: [{ ship: 'c2-hercules', units: 2, roles: [{ role: '화물 운송', count: 1 }, { role: '호위', count: 1 }], names: ['앨리스'] }] };
    };
    await page.route(/\/api\/fleet\/roster$/, (route) => { store.calls.push('GET roster'); return route.fulfill({ json: aggregate() }); });
    await page.route(/\/api\/me\/ships(?:\?.*)?$/, async (route) => {
        const request = route.request();
        const method = request.method();
        const url = new URL(request.url());
        store.calls.push(`${method} ${url.pathname}${url.search}`);
        const body = request.postData() ? JSON.parse(request.postData()) : null;
        if (viewer !== 'member') return route.fulfill({ status: 403, json: { error: 'Forbidden' } });
        if (method === 'POST') {
            const existing = store.mine.find((item) => item.ship === body.ship);
            if (existing) Object.assign(existing, { units: body.units, note: body.note });
            else store.mine.push({ ship: body.ship, units: body.units, note: body.note });
        } else if (method === 'PUT') {
            if (typeof body.showName === 'boolean') store.showName = body.showName;
        } else if (method === 'DELETE') {
            const ship = url.searchParams.get('ship');
            store.mine = ship ? store.mine.filter((item) => item.ship !== ship) : [];
        }
        return route.fulfill({ json: myList() });
    });
    await page.route(/\/api\/events\/[^/]+\/ships$/, async (route) => {
        const request = route.request();
        const method = request.method();
        store.calls.push(`${method} ${new URL(request.url()).pathname}`);
        if (method === 'PUT') { const body = JSON.parse(request.postData()); store.deploy = body.items.map((item) => ({ ship: item.ship, role: item.role || '' })); store.deployShowName = body.showName; }
        if (method === 'DELETE') store.deploy = [];
        return route.fulfill({ json: eventBody() });
    });
    await page.route(/\/api\/events$/, (route) => route.fulfill({ json: { items: [EVENT] } }));
    return store;
}

async function openSchedule(page) {
    await gotoSection(page, '#schedule');
    const toggle = page.locator(`[data-schedule-event-id="${EVENT.id}"] .schedule-item-toggle`);
    await expect(toggle).toBeVisible();
    await toggle.click();
    return page.locator(`[data-deploy-event-id="${EVENT.id}"]`);
}

test('손님: 함선별 수만 보이고 이름 · 편집 칸이 없으며, 작전 배치는 수만 보인다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: false, community: true });
    const store = await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships');
    await expect(page.locator('#fleet-ships')).toHaveClass(/active/);
    await expect(page.locator('#fleet-ships h2')).toHaveText('함대 보유 함선');
    await expect(page.locator('[data-fleet-totals]')).toHaveText('등록 멤버 3명 · 함선 4척 · 2종');
    await expect(page.locator('.fleet-table tbody tr')).toHaveCount(2);
    await expect(page.locator('.fleet-table thead th')).toHaveText(['함선', '제조사', '역할', '보유 수', '보유 멤버']);
    await expect(page.locator('#fleet-ships-app')).not.toContainText('앨리스');
    await expect(page.locator('[data-fleet-mine-view="guest"]')).toContainText('로그인한 커뮤니티 멤버는');
    await expect(page.locator('[data-fleet-add]')).toHaveCount(0);
    // 함선DB 자료로 이름 · 제조사를 채운다.
    const name = await page.evaluate(() => window.VOLT_TOOLS.shipName('c2-hercules'));
    await expect(page.locator('[data-fleet-ship="c2-hercules"] th')).toHaveText(name);
    // 필터 · 정렬
    await page.locator('#fleet-ships-sort').selectOption('name');
    await page.locator('#fleet-ships-search').fill('prospector');
    await expect(page.locator('.fleet-table tbody tr')).toHaveCount(1);
    await page.locator('#fleet-ships-search').fill('없는 함선');
    await expect(page.locator('.fleet-results')).toContainText('선택한 필터에 맞는 함선이 없습니다.');
    expect(store.calls.filter((call) => call.includes('/api/me/ships'))).toEqual([]);

    const deploy = await openSchedule(page);
    await expect(deploy).toContainText('작전 배치');
    await expect(deploy.locator('[data-deploy-counts]')).toHaveText('배치 멤버 2명 · 함선 2척');
    await expect(deploy).not.toContainText('앨리스');
    await expect(deploy.locator('form')).toHaveCount(0);
    // 빈 자리가 "null" 글자로 보이지 않는다(wave2b integration).
    await expect(deploy).not.toContainText('null');
    expect(errors).toEqual([]);
});

test('커뮤니티 역할 없는 계정: 이름 없이 수만 보이고 역할 안내를 둔다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: true, community: true, communityMember: false });
    const store = await mockRoster(page, 'nonmember');
    await gotoSection(page, '#fleet-ships');
    await expect(page.locator('[data-fleet-mine-view="nonmember"]')).toContainText('커뮤니티 멤버 역할');
    await expect(page.locator('.fleet-table thead th')).toHaveCount(5);
    await expect(page.locator('#fleet-ships-app')).not.toContainText('앨리스');
    const deploy = await openSchedule(page);
    await expect(deploy.locator('[data-deploy-counts]')).toHaveText('배치 멤버 2명 · 함선 2척');
    await expect(deploy).toContainText('커뮤니티 멤버 역할이 있는 계정');
    expect(store.calls.filter((call) => call.includes('/api/me/ships'))).toEqual([]);
    expect(errors).toEqual([]);
});

test('멤버: 내 보유 함선 등록 · 이름 공개 · 내 함선 선택 · 작전 배치 저장 · 모두 삭제', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: true });
    const store = await mockRoster(page, 'member');
    await gotoSection(page, '#fleet-ships');
    await expect(page.locator('.fleet-table thead th').last()).toHaveText('이름 공개 멤버');
    await expect(page.locator('[data-fleet-ship="c2-hercules"] .fleet-names')).toHaveText('앨리스');
    const mine = page.locator('[data-fleet-mine-view="member"]');
    await expect(mine).toContainText('등록한 함선이 없습니다.');
    await expect(page.locator('#fleet-mine-show-name')).toBeDisabled();

    await page.locator('#fleet-mine-search').fill('prospector');
    await expect(page.locator('#fleet-mine-ship')).toHaveValue('prospector');
    await page.locator('#fleet-mine-units').fill('2');
    await page.locator('#fleet-mine-note').fill('채광 전용');
    await page.locator('[data-fleet-add] button[type="submit"]').click();
    await expect(page.locator('[data-fleet-status]')).toHaveText('내 보유 함선을 저장했습니다.');
    await expect(page.locator('[data-fleet-mine="prospector"]')).toContainText('채광 전용');
    await expect(page.locator('[data-fleet-mine="prospector"] input[type="number"]')).toHaveValue('2');
    await expect(page.locator('[data-fleet-totals]')).toHaveText('등록 멤버 4명 · 함선 6척 · 2종');
    expect(store.calls).toContain('POST /api/me/ships');

    await page.locator('#fleet-mine-show-name').check();
    await expect(page.locator('#fleet-mine-show-name')).toBeChecked();
    expect(store.showName).toBe(true);

    // "내 함선 · 예산" 창: 내 보유 함선 묶음이 먼저 나온다.
    await gotoSection(page, '#ships');
    const chip = page.locator('.section.active [data-context-bar] .v-context-btn');
    await expect(chip).toBeVisible();
    await chip.click();
    const group = page.locator('#v-context-sheet[data-open] #v-context-ship optgroup').first();
    await expect(group).toHaveAttribute('label', '내 보유 함선');
    await expect(group.locator('option')).toHaveCount(1);
    await expect(group.locator('option')).toHaveAttribute('value', 'prospector');
    await page.keyboard.press('Escape');

    // 작전 배치: 내 보유 함선에서 고르고 역할을 적어 저장한다.
    const deploy = await openSchedule(page);
    await expect(deploy.locator('[data-deploy-ship="c2-hercules"]')).toContainText('화물 운송 1 · 호위 1');
    await expect(deploy.locator('[data-deploy-ship="c2-hercules"]')).toContainText('이름 공개: 앨리스');
    // wave2b:roster review — 운영진에게는 이름이 늘 보인다는 점을 저장 전에 알린다.
    await expect(deploy.locator('[data-deploy-staff-note]')).toContainText('운영진은 작전 배치를 짜기 위해');
    await deploy.locator('[data-deploy-pick="prospector"]').check();
    await deploy.locator('[data-deploy-role="prospector"]').fill('채광');
    await deploy.locator('button[type="submit"]').click();
    await expect(deploy.locator('.deploy-status')).toHaveText('작전 배치를 저장했습니다.');
    expect(store.deploy).toEqual([{ ship: 'prospector', role: '채광' }]);
    await expect(deploy.locator('[data-deploy-counts]')).toHaveText('배치 멤버 3명 · 함선 3척');
    await deploy.locator('[data-deploy-clear]').click();
    await expect(deploy.locator('.deploy-status')).toHaveText('내 배치를 뺐습니다.');
    expect(store.deploy).toEqual([]);

    // 내 자료 모두 삭제: 확인 단계를 거친다.
    await gotoSection(page, '#fleet-ships');
    await page.locator('[data-fleet-clear]').click();
    await expect(page.locator('.fleet-clear-confirm')).toContainText('되돌릴 수 없습니다');
    await page.locator('[data-fleet-clear-confirm]').click();
    await expect(page.locator('[data-fleet-status]')).toHaveText('내 보유 함선과 작전 배치를 모두 삭제했습니다.');
    await expect(page.locator('[data-fleet-mine-view="member"]')).toContainText('등록한 함선이 없습니다.');
    expect(store.calls).toContain('DELETE /api/me/ships');
    expect(errors).toEqual([]);
});

test('서버 미적용: 짧은 안내만 두고 작전 배치는 숨기며 콘솔 오류가 없다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: true });
    await page.route(/\/api\/events$/, (route) => route.fulfill({ json: { items: [EVENT] } }));
    await page.route(/\/api\/me\/ships(?:\?.*)?$/, (route) => route.fulfill({ json: { available: false, code: 'fleet_roster_unavailable', account: 'test-user', items: [] } }));
    await gotoSection(page, '#fleet-ships');
    await expect(page.locator('[data-fleet-unavailable]')).toHaveText('함대 보유 함선 기능은 준비 중입니다.');
    await expect(page.locator('.fleet-table')).toHaveCount(0);
    await expect(page.locator('[data-fleet-add]')).toHaveCount(0);
    await gotoSection(page, '#schedule');
    await page.locator(`[data-schedule-event-id="${EVENT.id}"] .schedule-item-toggle`).click();
    await expect(page.locator(`[data-schedule-event-id="${EVENT.id}"] .schedule-item-detail`)).toBeVisible();
    await expect(page.locator(`[data-deploy-event-id="${EVENT.id}"]`)).toBeHidden();
    expect(errors).toEqual([]);
});

test('영어 화면: 제목과 표 머리가 영어로 바뀐다', async ({ page }) => {
    await mockApi(page, { loggedIn: false, community: true });
    await mockRoster(page, 'guest');
    await gotoSection(page, '#fleet-ships');
    await expect(page.locator('.fleet-table tbody tr')).toHaveCount(2);
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(page.locator('#fleet-ships h2')).toHaveText('Fleet ships');
    await expect(page.locator('.fleet-table thead th')).toHaveText(['Ship', 'Manufacturer', 'Role', 'Ships', 'Owners']);
    await expect(page).toHaveTitle(/^Fleet ships \|/);
});
