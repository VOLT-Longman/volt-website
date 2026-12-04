// wave2a:account-save — 로드아웃 계정 저장: 손님 안내, 서버 미적용 시 조용한 대체, 멤버 흐름(모의 API).
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

const LOADOUT_API = /\/api\/me\/loadouts(?:\/[^?]*)?(?:\?.*)?$/;

async function openAsgard(page, options) {
    await mockApi(page, options);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
}
async function pickAsgard(page) {
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('asgard');
    await page.locator('[data-loadout-ship="anvl_asgard"]').click();
    await expect(page.locator('#loadout-ship-title')).toHaveText('앤빌 아스가르드');
}
const openBuilds = (page) => page.locator('[data-loadout-builds-toggle][aria-expanded="false"]').click();

// 서버 대신 메모리에 저장하는 모의 API. 실제 응답 모양(functions/_shared/member-loadouts.js)을 따른다.
function mockAccountApi(page) {
    const store = { items: [], calls: [] };
    let seq = 0;
    const now = () => new Date(Date.UTC(2026, 11, 4, 0, 0, seq++)).toISOString();
    const list = (extra = {}) => ({ available: true, account: 'test-user', limit: 50, items: [...store.items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), ...extra });
    return page.route(LOADOUT_API, async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const method = request.method();
        store.calls.push(`${method} ${path}`);
        const body = request.postData() ? JSON.parse(request.postData()) : null;
        if (method === 'GET' && path === '/api/me/loadouts') return route.fulfill({ json: list() });
        if (method === 'POST' && path === '/api/me/loadouts/import') {
            let imported = 0; let duplicates = 0;
            for (const item of body.items) {
                if (store.items.some((entry) => entry.ship === item.ship && entry.name === item.name)) { duplicates += 1; continue; }
                const stamp = now();
                store.items.push({ id: `loadout-00000000-0000-0000-0000-${String(seq).padStart(12, '0')}`, name: item.name, ship: item.ship, createdAt: stamp, updatedAt: stamp, payload: { overrides: item.overrides, off: item.off, operation: item.operation } });
                imported += 1;
            }
            return route.fulfill({ json: list({ imported, duplicates, invalid: 0, overLimit: 0 }) });
        }
        if (method === 'POST') {
            const existing = store.items.find((entry) => entry.ship === body.ship && entry.name === body.name);
            const stamp = now();
            const payload = { overrides: body.overrides, off: body.off, operation: body.operation };
            if (existing) { Object.assign(existing, { payload, updatedAt: stamp }); return route.fulfill({ json: { created: false, item: existing } }); }
            const item = { id: `loadout-00000000-0000-0000-0000-${String(seq).padStart(12, '0')}`, name: body.name, ship: body.ship, createdAt: stamp, updatedAt: stamp, payload };
            store.items.push(item);
            return route.fulfill({ json: { created: true, item } });
        }
        const id = path.split('/').pop();
        const item = store.items.find((entry) => entry.id === id);
        if (!item) return route.fulfill({ status: 404, json: { error: 'Not found' } });
        if (method === 'PUT') { Object.assign(item, { name: body.name, updatedAt: now() }); return route.fulfill({ json: { item } }); }
        if (method === 'DELETE') { store.items = store.items.filter((entry) => entry.id !== id); return route.fulfill({ json: { deleted: id } }); }
        return route.fulfill({ status: 405, json: { error: 'Method not allowed' } });
    }).then(() => store);
}

test('손님: 브라우저 저장은 그대로이고, 로그인하면 계정에 보관할 수 있다는 안내만 더한다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const calls = [];
    page.on('request', (request) => { if (LOADOUT_API.test(new URL(request.url()).pathname)) calls.push(request.url()); });
    await openAsgard(page, { loggedIn: false, community: true });
    await pickAsgard(page);
    await openBuilds(page);
    await expect(page.locator('[data-loadout-account="guest"]')).toContainText('로그인하면 저장한 로드아웃을 계정에 보관해');
    await expect(page.locator('[data-loadout-acct-save]')).toHaveCount(0);
    await page.locator('#loadout-build-name').fill('손님 구성');
    await page.locator('[data-loadout-build-save]').click();
    await expect(page.locator('[data-loadout-build-load="0"]')).toContainText('손님 구성');
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
});

test('로그인했지만 커뮤니티 멤버 역할이 없음: 가입·역할 안내만 보이고 계정 API를 부르지 않는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const calls = [];
    page.on('request', (request) => { if (LOADOUT_API.test(new URL(request.url()).pathname)) calls.push(request.url()); });
    await openAsgard(page, { loggedIn: true, community: true, communityMember: false });
    await pickAsgard(page);
    await openBuilds(page);
    await expect(page.locator('[data-loadout-account="nonmember"]')).toContainText('커뮤니티 멤버 역할');
    await expect(page.locator('[data-loadout-acct-save]')).toHaveCount(0);
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
});

test('멤버 · 서버 테이블 미적용: 계정 목록을 숨기고 브라우저 저장만 쓴다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openAsgard(page);
    await page.route(LOADOUT_API, (route) => route.fulfill({ json: { available: false, code: 'account_loadouts_unavailable', account: 'test-user', items: [] } }));
    await pickAsgard(page);
    const listed = page.waitForRequest((request) => LOADOUT_API.test(new URL(request.url()).pathname));
    await openBuilds(page);
    await listed;
    await expect(page.locator('[data-loadout-account]')).toHaveCount(0);
    await page.locator('#loadout-build-name').fill('로컬 구성');
    await page.locator('[data-loadout-build-save]').click();
    await expect(page.locator('[data-loadout-build-load="0"]')).toContainText('로컬 구성');
    await expect(page.locator('[data-loadout-account]')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('멤버: 브라우저 로드아웃 가져오기 → 계정 저장 → 이름 변경 → 불러오기 → 삭제, 브라우저 사본은 남는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openAsgard(page);
    const store = await mockAccountApi(page);
    await pickAsgard(page);
    await openBuilds(page);
    // 브라우저에 먼저 하나 저장해 둔다.
    await page.locator('#loadout-build-name').fill('브라우저 구성');
    await page.locator('[data-loadout-build-save]').click();
    const account = page.locator('[data-loadout-account="member"]');
    await expect(account).toContainText('계정에 저장한 로드아웃');
    await expect(account).toContainText('계정에 저장한 로드아웃이 없습니다.');

    // 한 번만 쓰는 가져오기.
    await page.locator('[data-loadout-acct-import]').click();
    await expect(page.locator('.toast').last()).toContainText('가져오기 완료: 새로 저장 1개');
    await expect(account.locator('.loadout-buildlist li')).toHaveCount(1);
    await expect(page.locator('[data-loadout-acct-import]')).toHaveCount(0);
    const local = await page.evaluate(() => JSON.parse(localStorage.getItem('volt-loadout-v1')).builds.map((build) => build.name));
    expect(local).toEqual(['브라우저 구성']);

    // 현재 구성을 계정에 저장(이름 칸 공유).
    await page.locator('#loadout-build-name').fill('계정 구성');
    await page.locator('[data-loadout-acct-save]').click();
    await expect(page.locator('.toast').last()).toContainText('계정에 저장했습니다.');
    await expect(account.locator('.loadout-buildlist li')).toHaveCount(2);
    await expect(account.locator('.loadout-buildlist li').first()).toContainText('계정 구성');
    await expect(account).toContainText('2 / 50개');

    // 이름 변경(Enter로 저장).
    await account.locator('.loadout-buildlist li').first().locator('[data-loadout-acct-rename]').click();
    await page.locator('#loadout-acct-rename-input').fill('계정 구성 2');
    await page.locator('#loadout-acct-rename-input').press('Enter');
    await expect(account.locator('.loadout-buildlist li').first()).toContainText('계정 구성 2');

    // 삭제는 확인 단계를 거친다.
    await account.locator('.loadout-buildlist li').first().locator('[data-loadout-acct-delete]').click();
    await expect(account).toContainText('계정에서 삭제합니다: 계정 구성 2');
    await page.locator('[data-loadout-acct-delete-confirm]').click();
    await expect(account.locator('.loadout-buildlist li')).toHaveCount(1);
    expect(store.items.map((item) => item.name)).toEqual(['브라우저 구성']);

    // 계정 항목 불러오기: 같은 함선 화면으로 돌아오고 패널이 닫힌다.
    await account.locator('[data-loadout-acct-load]').first().click();
    await expect(page.locator('#loadout-ship-title')).toHaveText('앤빌 아스가르드');
    await expect(page.locator('[data-loadout-builds-toggle]')).toHaveAttribute('aria-expanded', 'false');

    // 브라우저 사본은 지우지 않는다.
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('volt-loadout-v1')).builds.map((build) => build.name));
    expect(after).toEqual(['브라우저 구성']);
    expect(store.calls.filter((call) => call.startsWith('DELETE'))).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('계정 저장 파일을 받지 못해도 로드아웃 화면과 브라우저 저장은 그대로 쓴다', async ({ page }) => {
    await openAsgard(page);
    await page.route('**/js/loadout-account.js**', (route) => route.abort());
    await pickAsgard(page);
    await openBuilds(page);
    await page.locator('#loadout-build-name').fill('대체 구성');
    await page.locator('[data-loadout-build-save]').click();
    await expect(page.locator('[data-loadout-build-load="0"]')).toContainText('대체 구성');
    await expect(page.locator('[data-loadout-account]')).toHaveCount(0);
});

test('멤버: 저장 한도·미적용 응답은 안내만 하고 브라우저 저장을 막지 않는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openAsgard(page);
    await page.route(LOADOUT_API, (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { available: true, account: 'test-user', limit: 50, items: [] } });
        return route.fulfill({ status: 409, json: { error: 'limit', code: 'limit', limit: 50 } });
    });
    await pickAsgard(page);
    await openBuilds(page);
    await page.locator('[data-loadout-acct-save]').click();
    await expect(page.locator('.toast').last()).toContainText('계정에는 로드아웃을 50개까지 저장할 수 있습니다.');
    await expect(page.locator('[data-loadout-acct-save]')).toBeEnabled();
    await page.locator('[data-loadout-build-save]').click();
    await expect(page.locator('[data-loadout-build-load="0"]')).toBeVisible();
    // 409는 의도한 응답이지만 브라우저가 콘솔에 실패한 요청으로 남긴다. 그 밖의 오류는 없어야 한다.
    expect(errors.filter((message) => !/409/.test(message))).toEqual([]);
});
