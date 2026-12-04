// wave2b:builds — 빌드 모음(#builds): 손님 목록(모의 API), 서버 미적용 시 조용한 안내, 멤버 공개 흐름, 로드아웃에서 열기.
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');
const ko = require('../../data/loadout/ko.json');
const meta = require('../../data/loadout/meta.json');

const BUILDS_API = /\/api\/builds(?:\/[^?]*)?(?:\?.*)?$/;
const LOADOUT_API = /\/api\/me\/loadouts(?:\/[^?]*)?(?:\?.*)?$/;
const ID_PICK = 'build-00000000-0000-0000-0000-000000000001';
const ID_OLD = 'build-00000000-0000-0000-0000-000000000002';

const ITEMS = [
    { id: ID_PICK, ship: 'anvl_asgard', title: '아스가르드 수송 호위', description: '실드 위주', purpose: 'combat', gameBuild: meta.gameVersion, changed: 2, staffPick: true, pickNote: '처음 타는 분께 추천', author: null, createdAt: '2026-12-03T10:00:00.000Z', updatedAt: '2026-12-03T10:00:00.000Z' },
    { id: ID_OLD, ship: 'drak_cutlass_black', title: '커틀러스 화물', description: '', purpose: 'cargo', gameBuild: '4.10.200.58746', changed: 0, staffPick: false, pickNote: '', author: null, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' },
];
const SHIPS = [{ ship: 'anvl_asgard', count: 1 }, { ship: 'drak_cutlass_black', count: 1 }];

// 실제 응답 모양(functions/_shared/shared-builds.js)을 따르는 모의 API.
async function mockBuildsApi(page, { member = false, items = ITEMS, mine = { count: 0, limit: 20 } } = {}) {
    const calls = [];
    await page.route(BUILDS_API, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        calls.push({ method, path: url.pathname, query: url.search, body: request.postData() ? JSON.parse(request.postData()) : null });
        if (method === 'GET' && url.pathname === '/api/builds') {
            if (url.searchParams.get('mine') === '1') return route.fulfill({ json: { available: true, member: true, page: 1, pageSize: 24, hasMore: false, items: [], ...mine } });
            const purpose = url.searchParams.get('purpose');
            const pick = url.searchParams.get('pick') === '1';
            const list = items.filter((item) => (!purpose || item.purpose === purpose) && (!pick || item.staffPick));
            return route.fulfill({ json: { available: true, member, page: 1, pageSize: 24, hasMore: false, items: list, ships: SHIPS } });
        }
        if (method === 'GET') {
            const item = items.find((entry) => entry.id === url.pathname.split('/').pop());
            if (!item) return route.fulfill({ status: 404, json: { error: 'Not found' } });
            return route.fulfill({ json: { available: true, item: { ...item, payload: { overrides: { 'hardpoint_weapon_gun_nose_left/x': 'TEST_ITEM' }, off: { hardpoint_radar: true }, operation: { power: {}, activeModules: {} } } } } });
        }
        if (method === 'POST') {
            const body = JSON.parse(request.postData());
            return route.fulfill({ status: 201, json: { item: { id: 'build-00000000-0000-0000-0000-000000000099', ship: body.ship || 'anvl_asgard', title: body.title, purpose: body.purpose, description: body.description, gameBuild: body.gameBuild, changed: 0, staffPick: false, pickNote: '', author: body.showName ? '테스트 사용자' : null, mine: true, hidden: false, showName: body.showName } } });
        }
        return route.fulfill({ status: 405, json: { error: 'Method not allowed' } });
    });
    return calls;
}

test('손님: 메뉴에서 빌드 모음을 열면 카드(한국어 함선 이름 · 목적 · 게임 빌드 · 임원진 추천)가 보이고 이름은 없다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: false, community: true });
    const calls = await mockBuildsApi(page);
    await gotoSection(page, '');
    await page.locator('#nav-ships-toggle').click();
    await expect(page.locator('#nav-ships-menu a')).toHaveText(['함선DB', '함선 로드아웃', '빌드 모음', '개인 장비', '패치 변경 사항']);
    await page.locator('#nav-ships-menu a[href="#builds"]').click();
    await expect(page.locator('#builds h2')).toHaveText('빌드 모음');
    const cards = page.locator('#builds-app .builds-card');
    await expect(cards).toHaveCount(2);

    const pick = cards.filter({ hasText: '아스가르드 수송 호위' });
    await expect(pick).toHaveClass(/is-pick/);
    await expect(pick.locator('.builds-badge-pick')).toHaveText('임원진 추천');
    await expect(pick.locator('.builds-ship')).toHaveText(ko.ships.anvl_asgard);
    await expect(pick).toContainText('전투');
    await expect(pick).toContainText('처음 타는 분께 추천');
    await expect(pick.locator('.builds-meta')).toContainText('VOLT 멤버');
    await expect(pick.locator('[data-builds-older]')).toHaveCount(0);

    // 지금 로드아웃 자료보다 이전 게임 빌드에서 공개한 빌드는 "이전 빌드 기준"으로만 적는다.
    const old = cards.filter({ hasText: '커틀러스 화물' });
    await expect(old.locator('.builds-ship')).toHaveText(ko.ships.drak_cutlass_black);
    await expect(old.locator('.builds-badge-older')).toHaveText('이전 빌드 기준');
    await expect(old.locator('.builds-build')).toContainText('4.10.3');

    // 손님에게는 "내 빌드" 필터와 삭제 단추가 없다.
    await expect(page.locator('[data-builds-toggle="mine"]')).toHaveCount(0);
    await expect(page.locator('[data-builds-delete]')).toHaveCount(0);
    await expect(page.locator('#builds-app .builds-how')).toContainText('로그인한 멤버에게만');
    // 다음 목록이 없을 때 빈 자리가 "null" 글자로 보이지 않는다.
    expect(await page.locator('#builds-app').evaluate((node) => [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim() === 'null'))).toBe(false);

    // 필터: 목적을 고르면 주소와 요청에 들어간다.
    await page.locator('#builds-purpose').selectOption('cargo');
    await expect(cards).toHaveCount(1);
    await expect(page).toHaveURL(/#builds\?purpose=cargo$/);
    expect(calls.some((call) => call.query.includes('purpose=cargo'))).toBe(true);
    await page.locator('[data-builds-toggle="pick"]').click();
    await expect(page.locator('#builds-app .builds-empty')).toHaveText('조건에 맞는 공개 빌드가 없습니다.');
    expect(errors).toEqual([]);
});

test('서버 테이블 미적용: 짧은 안내만 보이고 콘솔 오류가 없다. 도구를 쓸 수 없는 손님은 함선 자료를 받지 않는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const dataRequests = [];
    page.on('request', (request) => { if (new URL(request.url()).pathname.startsWith('/data/loadout/')) dataRequests.push(request.url()); });
    await mockApi(page, { loggedIn: false, community: false });
    await gotoSection(page, '#builds');
    await expect(page.locator('#builds-app [data-builds-state="unavailable"]')).toHaveText('빌드 모음은 아직 준비 중입니다.');
    expect(dataRequests).toEqual([]);
    expect(errors).toEqual([]);
});

test('로드아웃에서 열기: 공유 링크와 같은 주소로 로드아웃을 열고 받은 구성으로 보여 준다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    await mockBuildsApi(page, { member: true });
    await gotoSection(page, '#builds');
    const navigation = page.waitForRequest((request) => request.isNavigationRequest() && new URL(request.url()).searchParams.get('loadout') === 'anvl_asgard');
    await page.locator(`[data-builds-open="${ID_PICK}"]`).click();
    // 요청 주소에는 #loadout 이 실리지 않는다(브라우저가 보내지 않음). 도착한 화면으로 확인한다.
    const url = new URL((await navigation).url());
    expect(url.searchParams.get('set')).toBe(`${encodeURIComponent('hardpoint_weapon_gun_nose_left/x')}=TEST_ITEM`);
    expect(url.searchParams.get('off')).toBe('hardpoint_radar');
    expect(url.searchParams.has('op')).toBe(false);
    await expect(page.locator('#loadout-ship-title')).toHaveText('앤빌 아스가르드');
    await expect(page.locator('.loadout-shared-notice')).toBeVisible();
    // 적용한 뒤에는 주소에서 공유 값을 지운다(로드아웃 공유 링크와 같은 동작).
    await expect(page).toHaveURL(/\/#loadout$/);
    expect(errors).toEqual([]);
});

test('멤버: 로드아웃의 저장·불러오기에서 지금 구성과 계정 로드아웃을 빌드 모음에 공개한다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    const saved = { id: 'loadout-00000000-0000-0000-0000-000000000007', name: '계정 구성', ship: 'anvl_asgard', createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2026-12-04T00:00:00.000Z', payload: { overrides: {}, off: {}, operation: {} } };
    await page.route(LOADOUT_API, (route) => route.fulfill({ json: { available: true, account: 'test-user', limit: 50, items: [saved] } }));
    const calls = await mockBuildsApi(page, { member: true, mine: { count: 3, limit: 20 } });
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('asgard');
    await page.locator('[data-loadout-ship="anvl_asgard"]').click();
    await expect(page.locator('#loadout-ship-title')).toHaveText('앤빌 아스가르드');
    await page.locator('[data-loadout-builds-toggle][aria-expanded="false"]').click();

    const panel = page.locator('[data-loadout-publish]');
    await expect(panel).toContainText('빌드 모음에 공개');
    await expect(panel).toContainText('공개한 빌드 3 / 20개');
    await page.locator('[data-loadout-pub-open="current"]').click();
    await expect(page.locator('#loadout-pub-title')).toBeFocused();
    await page.locator('#loadout-pub-title').fill('아스가르드 호위 구성');
    await page.locator('#loadout-pub-purpose').selectOption('rescue');
    await page.locator('#loadout-pub-desc').fill('구조 임무용');
    await page.locator('#loadout-pub-name').check();
    await page.locator('[data-loadout-pub-submit]').click();
    await expect(page.locator('.toast').last()).toContainText('빌드 모음에 공개했습니다.');
    await expect(panel).toContainText('공개한 빌드 4 / 20개');
    const posted = calls.filter((call) => call.method === 'POST');
    expect(posted).toHaveLength(1);
    expect(posted[0].body).toMatchObject({ title: '아스가르드 호위 구성', purpose: 'rescue', description: '구조 임무용', showName: true, ship: 'anvl_asgard', gameBuild: meta.gameVersion });
    expect(posted[0].body).toHaveProperty('overrides');
    expect(posted[0].body).not.toHaveProperty('fromLoadout');

    // 계정에 저장한 로드아웃을 공개: 이름이 제목 칸에 미리 들어가고, 서버에는 그 저장본 id만 보낸다.
    await page.locator(`[data-loadout-pub-open="${saved.id}"]`).click();
    await expect(page.locator('#loadout-pub-title')).toHaveValue('계정 구성');
    await expect(panel).toContainText('공개할 구성: 계정에 저장한 「계정 구성」');
    // 이름 표시 선택은 이 화면에 있는 동안 남는다(보이는 체크 상자 그대로). 이번에는 끈다.
    await expect(page.locator('#loadout-pub-name')).toBeChecked();
    await page.locator('#loadout-pub-name').uncheck();
    await page.locator('[data-loadout-pub-submit]').click();
    await expect(panel).toContainText('공개한 빌드 5 / 20개');
    const second = calls.filter((call) => call.method === 'POST')[1].body;
    expect(second).toMatchObject({ title: '계정 구성', fromLoadout: saved.id, showName: false });
    expect(second).not.toHaveProperty('overrides');
    expect(errors).toEqual([]);
});

test('로그인했지만 커뮤니티 멤버 역할이 없으면 공개 단추가 없고 빌드 모음 API(내 빌드)를 부르지 않는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: true, community: true, communityMember: false });
    await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
    const calls = await mockBuildsApi(page);
    await gotoSection(page, '#loadout');
    await page.locator('#loadout-ship-search').fill('asgard');
    await page.locator('[data-loadout-ship="anvl_asgard"]').click();
    await page.locator('[data-loadout-builds-toggle][aria-expanded="false"]').click();
    await expect(page.locator('[data-loadout-account="nonmember"]')).toBeVisible();
    await expect(page.locator('[data-loadout-publish]')).toHaveCount(0);
    expect(calls.filter((call) => call.query.includes('mine=1'))).toEqual([]);
    expect(errors).toEqual([]);
});
