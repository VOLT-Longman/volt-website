const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext } = require('./helpers');

// 마이페이지 '내 자료': 역할이 없어도 자기 자료 수를 보고, 두 번 눌러 종류별로 지운다(/api/me/data).
async function routeMyData(page, summary) {
    const calls = [];
    let current = summary;
    await page.route('**/api/me/data**', (route) => {
        const request = route.request();
        calls.push({ method: request.method(), url: request.url() });
        if (request.method() === 'DELETE') {
            const kind = new URL(request.url()).searchParams.get('kind');
            const removed = current.kinds[kind] || 0;
            current = { ...current, kinds: { ...current.kinds, [kind]: 0 } };
            return route.fulfill({ json: { kind, removed, ...current } });
        }
        return route.fulfill({ json: current });
    });
    return calls;
}

// 첫 누름 뒤 이 시간 안의 누름은 확인으로 치지 않는다(js/mypage.js CONFIRM_GUARD_MS = 700).
const GUARD_WAIT = 800;

test.describe('마이페이지 내 자료', () => {
    test('역할 없는 계정: 가려짐 안내와 자료 수, 두 번 눌러야 지운다', async ({ page }) => {
        await mockApi(page, { loggedIn: true, community: false, communityMember: false, roles: [] });
        const calls = await routeMyData(page, { kinds: { ships: 2, builds: 1, loadouts: 0, comments: 3, rsvps: 0 }, hidden: true });
        await gotoSection(page, '#mypage');

        const card = page.locator('#mypage-data');
        await expect(card.locator('.mypage-data-hidden')).toContainText('다른 사람에게 보이지 않습니다');
        await expect(card).toContainText('공유한 빌드 · 1개');
        await expect(card.locator('[data-mypage-data-delete="loadouts"]')).toBeDisabled();

        const builds = card.locator('[data-mypage-data-delete="builds"]');
        await builds.click();
        await expect(builds).toHaveText('한 번 더 눌러 지우기');
        expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);
        await page.waitForTimeout(GUARD_WAIT);
        await builds.click();
        await expect(card.locator('.mypage-data-status')).toHaveText('공유한 빌드 1개를 지웠습니다.');
        await expect(card).toContainText('공유한 빌드 · 0개');
        await expect(card.locator('[data-mypage-data-delete="builds"]')).toBeDisabled();
        const deletes = calls.filter((call) => call.method === 'DELETE');
        expect(deletes).toHaveLength(1);
        expect(new URL(deletes[0].url).searchParams.get('kind')).toBe('builds');
    });

    test('역할 있는 계정: 가려짐 안내 없이 자료 수만 (EN)', async ({ browser }) => {
        const ctx = await newEnglishContext(browser);
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: true });
        await routeMyData(page, { kinds: { ships: 0, builds: 0, loadouts: 4, comments: 0, rsvps: 1 }, hidden: false });
        await gotoSection(page, '#mypage');
        const card = page.locator('#mypage-data');
        await expect(card).toContainText('Loadouts saved to account · 4');
        await expect(card.locator('.mypage-data-hidden')).toHaveCount(0);
        await ctx.close();
    });

    test('불러오기 실패: 다시 시도', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        // 마이페이지는 처음 뜰 때 여러 번 다시 그려지고 그때마다 자료를 다시 부른다.
        // 그래서 '다시 시도'를 실제로 누른 뒤의 조회만 성공시킨다(누르기는 페이지 안에서 기록).
        await page.addInitScript(() => {
            document.addEventListener('click', (event) => {
                if (event.target.closest?.('[data-mypage-data-retry]')) window.__voltDataRetried = true;
            }, true);
        });
        await page.route('**/api/me/data**', async (route) => {
            const retried = await page.evaluate(() => window.__voltDataRetried === true).catch(() => false);
            return retried ? route.fulfill({ json: { kinds: { ships: 1 }, hidden: false } }) : route.fulfill({ status: 503, json: { error: 'x' } });
        });
        await gotoSection(page, '#mypage');
        const retry = page.locator('#mypage-data [data-mypage-data-retry]');
        await expect(retry).toBeVisible();
        await retry.click();
        await expect(page.locator('#mypage-data')).toContainText('함대 보유 함선·작전 배치 · 1개');
    });
    test('추천·계정 설정도 종류로 보이고, 설정을 지우면 화면의 설정을 서버 값으로 다시 맞춘다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        const calls = await routeMyData(page, { kinds: { ships: 0, builds: 0, loadouts: 0, comments: 0, votes: 2, rsvps: 0, preferences: 1 }, hidden: false });
        let preferenceLoads = 0;
        await page.route('**/api/me/preferences', (route) => {
            preferenceLoads += 1;
            return route.fulfill({ json: { preferences: { favorites: [], planner: {} } } });
        });
        await gotoSection(page, '#mypage');
        const card = page.locator('#mypage-data');
        await expect(card).toContainText('내가 누른 빌드 추천 · 2개');
        await expect(card).toContainText('계정에 저장한 격납고·무역플래너 설정 · 1개');
        const before = preferenceLoads;
        const button = card.locator('[data-mypage-data-delete="preferences"]');
        await button.click();
        await expect(button).toHaveText('한 번 더 눌러 지우기');
        await page.waitForTimeout(GUARD_WAIT);
        await button.click();
        await expect(card.locator('.mypage-data-status')).toHaveText('계정에 저장한 격납고·무역플래너 설정 1개를 지웠습니다.');
        expect(new URL(calls.filter((call) => call.method === 'DELETE')[0].url).searchParams.get('kind')).toBe('preferences');
        await expect.poll(() => preferenceLoads).toBeGreaterThan(before);
    });

    test('모두 지우고 로그아웃: 두 번 눌러야 보내고, 끝나면 첫 화면을 새로 연다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        const calls = await routeMyData(page, { kinds: { ships: 1, builds: 0, loadouts: 2, comments: 0, votes: 0, rsvps: 0, preferences: 1 }, hidden: false });
        await gotoSection(page, '#mypage');
        const card = page.locator('#mypage-data');
        const all = card.locator('[data-mypage-data-delete="all"]');
        await expect(all).toHaveText('모두 지우고 로그아웃');
        await expect(card.locator('.mypage-data-privacy a')).toHaveAttribute('href', '#privacy');
        await all.click();
        await expect(all).toHaveText('한 번 더 눌러 모두 지우기');
        expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);
        // 5초 안에 다시 누르지 않으면 처음 글자로 돌아가고 아무것도 보내지 않는다.
        await expect(all).toHaveText('모두 지우고 로그아웃', { timeout: 8000 });
        expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);

        await all.click();
        await page.waitForTimeout(GUARD_WAIT);
        const reloaded = page.waitForEvent('load');
        await all.click();
        await reloaded;
        const deletes = calls.filter((call) => call.method === 'DELETE');
        expect(deletes).toHaveLength(1);
        expect(new URL(deletes[0].url).searchParams.get('kind')).toBe('all');
        expect(new URL(page.url()).hash).toBe('');
    });

    test('더블클릭 · 연달아 누르기는 확인으로 치지 않는다 (모두 지우기 · 종류별 지우기)', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        const calls = await routeMyData(page, { kinds: { ships: 1, builds: 2, loadouts: 0, comments: 0, votes: 0, rsvps: 0, preferences: 1 }, hidden: false });
        await gotoSection(page, '#mypage');
        const card = page.locator('#mypage-data');
        const all = card.locator('[data-mypage-data-delete="all"]');
        await expect(all).toHaveText('모두 지우고 로그아웃');
        await all.dblclick();
        await expect(all).toHaveText('한 번 더 눌러 모두 지우기');
        const builds = card.locator('[data-mypage-data-delete="builds"]');
        await builds.click();
        await builds.click();
        await builds.click();
        await expect(builds).toHaveText('한 번 더 눌러 지우기');
        await page.waitForTimeout(400);
        expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);
        expect(new URL(page.url()).hash).toBe('#mypage');
        // 글자를 읽을 틈이 지난 뒤의 누름은 그대로 확인이다.
        await page.waitForTimeout(GUARD_WAIT);
        await builds.click();
        await expect(card.locator('.mypage-data-status')).toHaveText('공유한 빌드 2개를 지웠습니다.');
        expect(calls.filter((call) => call.method === 'DELETE').map((call) => new URL(call.url).searchParams.get('kind'))).toEqual(['builds']);
    });

    test('모두 지우기가 실패하면 그 자리에 남아 실패를 알린다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await page.route('**/api/me/data**', (route) => (route.request().method() === 'DELETE'
            ? route.fulfill({ status: 500, json: { error: 'x' } })
            : route.fulfill({ json: { kinds: { ships: 1 }, hidden: false } })));
        await gotoSection(page, '#mypage');
        const all = page.locator('#mypage-data [data-mypage-data-delete="all"]');
        await all.click();
        await expect(all).toHaveText('한 번 더 눌러 모두 지우기');
        await page.waitForTimeout(GUARD_WAIT);
        await all.click();
        await expect(page.locator('#mypage-data .mypage-data-status')).toHaveText('지우지 못했습니다. 잠시 후 다시 시도해 주세요.');
        expect(new URL(page.url()).hash).toBe('#mypage');
        await expect(page.locator('#mypage-data [data-mypage-data-delete="all"]')).toBeEnabled();
    });

    test('휴대폰(375px): 내 자료 줄이 카드 밖으로 넘치지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await mockApi(page, { loggedIn: true, community: false, communityMember: false, roles: [] });
        await routeMyData(page, { kinds: { ships: 12, builds: 3, loadouts: 7, comments: 25, rsvps: 2 }, hidden: true });
        await gotoSection(page, '#mypage');
        const list = page.locator('#mypage-data .mypage-data-list');
        await expect(list).toContainText('함대 보유 함선·작전 배치');
        const overflow = await list.evaluate((node) => [...node.querySelectorAll('li')].some((li) => li.scrollWidth > li.clientWidth + 1 || li.getBoundingClientRect().right > document.documentElement.clientWidth));
        expect(overflow).toBe(false);
    });
});
