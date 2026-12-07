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
