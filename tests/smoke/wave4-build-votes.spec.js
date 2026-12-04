// wave4:build-votes — 빌드 모음(#builds) 멤버 추천: 추천 단추(aria-pressed · 키보드), 추천 많은 순, 이 함선의 인기 빌드,
// 손님은 수만, 서버 테이블(build_votes) 미적용이면 예전 화면 그대로.
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');
const meta = require('../../data/loadout/meta.json');

const BUILDS_API = /\/api\/builds(?:\/[^?]*)?(?:\?.*)?$/;
const ID_OTHER = 'build-00000000-0000-0000-0000-000000000011';
const ID_MINE = 'build-00000000-0000-0000-0000-000000000012';
const ID_QUIET = 'build-00000000-0000-0000-0000-000000000013';

const base = { description: '', gameBuild: meta.gameVersion, changed: 1, staffPick: false, pickNote: '', author: null, updatedAt: '2026-12-03T10:00:00.000Z' };
const ITEMS = [
    { ...base, id: ID_OTHER, ship: 'anvl_asgard', title: '아스가르드 호위', purpose: 'combat', votes: 2, voted: false, createdAt: '2026-12-01T10:00:00.000Z' },
    { ...base, id: ID_MINE, ship: 'anvl_asgard', title: '내 아스가르드', purpose: 'cargo', votes: 1, voted: false, mine: true, hidden: false, showName: false, createdAt: '2026-12-03T10:00:00.000Z' },
    { ...base, id: ID_QUIET, ship: 'drak_cutlass_black', title: '커틀러스 화물', purpose: 'cargo', votes: 0, voted: false, createdAt: '2026-12-02T10:00:00.000Z' },
];
const SHIPS = [{ ship: 'anvl_asgard', count: 2 }, { ship: 'drak_cutlass_black', count: 1 }];

// 실제 응답 모양(functions/_shared/shared-builds.js)을 따르는 모의 API. voting:false 면 0023 미적용 운영 D1과 같은 답.
async function mockVotingApi(page, { member = true, voting = true, voteStatus = 200 } = {}) {
    const items = ITEMS.map((item) => {
        const copy = { ...item };
        if (!member) { delete copy.voted; delete copy.mine; delete copy.hidden; delete copy.showName; }
        if (!voting) { delete copy.votes; delete copy.voted; }
        return copy;
    });
    const calls = [];
    await page.route(BUILDS_API, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        calls.push({ method, path: url.pathname, query: url.search, type: request.headers()['content-type'] || '' });
        const vote = url.pathname.match(/^\/api\/builds\/([^/]+)\/vote$/);
        if (vote) {
            if (voteStatus !== 200) return route.fulfill({ status: voteStatus, json: { error: 'fail' } });
            const item = items.find((entry) => entry.id === vote[1]);
            const add = method === 'POST';
            if (add !== item.voted) { item.voted = add; item.votes += add ? 1 : -1; }
            return route.fulfill({ json: { id: item.id, voted: item.voted, votes: item.votes } });
        }
        if (method === 'GET' && url.pathname === '/api/builds') {
            const ship = url.searchParams.get('ship');
            let list = items.filter((item) => !ship || item.ship === ship);
            const sort = voting && url.searchParams.get('sort') === 'votes' ? 'votes' : 'new';
            list = [...list].sort((a, b) => (sort === 'votes' ? b.votes - a.votes : 0) || b.createdAt.localeCompare(a.createdAt));
            const body = { available: true, member, page: 1, pageSize: 24, hasMore: false, items: list, ships: SHIPS };
            if (voting) {
                Object.assign(body, { voting: true, sort });
                if (ship) body.popular = list.filter((item) => item.votes > 0).sort((a, b) => b.votes - a.votes).slice(0, 3);
            }
            return route.fulfill({ json: body });
        }
        return route.fulfill({ status: 405, json: { error: 'Method not allowed' } });
    });
    return calls;
}

test('빌드 추천(멤버): 남의 빌드에만 추천 단추, 눌린 상태(aria-pressed)와 수가 바뀌고 키보드로도 쓸 수 있다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    const calls = await mockVotingApi(page);
    await gotoSection(page, '#builds');
    const other = page.locator(`[data-builds-id="${ID_OTHER}"]`);
    const button = other.locator(`[data-builds-vote="${ID_OTHER}"]`);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(button).toHaveText('추천2');
    await expect(button.locator('.builds-vote-count')).toHaveText('2');
    // 화면 읽기 도구에는 어느 빌드인지와 수를 함께 알린다("추천2"로 붙여 읽지 않게).
    await expect(button).toHaveAttribute('aria-label', '아스가르드 호위 추천 (현재 2)');
    // 내 빌드에는 단추가 없고 수만 적는다. 추천이 없는 남의 빌드에는 단추(0)가 있다.
    const mine = page.locator(`[data-builds-id="${ID_MINE}"]`);
    await expect(mine.locator('.builds-vote')).toHaveCount(0);
    await expect(mine.locator('.builds-vote-total')).toHaveText('추천 1');
    await expect(page.locator(`[data-builds-vote="${ID_QUIET}"] .builds-vote-count`)).toHaveText('0');

    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(button.locator('.builds-vote-count')).toHaveText('3');
    await expect(button).toHaveAttribute('aria-label', '아스가르드 호위 추천 (현재 3)');
    await expect(button).toBeFocused();
    const posted = calls.filter((call) => call.path === `/api/builds/${ID_OTHER}/vote`);
    expect(posted.map((call) => call.method)).toEqual(['POST']);
    expect(posted[0].type).toContain('application/json');

    // 키보드(스페이스)로 추천 취소.
    await page.keyboard.press('Space');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(button.locator('.builds-vote-count')).toHaveText('2');
    await expect(button).toBeFocused();
    expect(calls.filter((call) => call.path.endsWith('/vote')).map((call) => call.method)).toEqual(['POST', 'DELETE']);
    expect(errors).toEqual([]);
});

test('빌드 추천: 추천 많은 순 정렬과 함선을 고르면 "이 함선의 인기 빌드"', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    const calls = await mockVotingApi(page);
    await gotoSection(page, '#builds');
    const titles = page.locator('#builds-app .builds-list .builds-title');
    await expect(titles).toHaveText(['내 아스가르드', '커틀러스 화물', '아스가르드 호위']);
    await expect(page.locator('#builds-sort option')).toHaveText(['최신순', '추천 많은 순']);
    await page.locator('#builds-sort').selectOption('votes');
    await expect(page).toHaveURL(/#builds\?sort=votes$/);
    await expect(titles).toHaveText(['아스가르드 호위', '내 아스가르드', '커틀러스 화물']);
    expect(calls.some((call) => call.query.includes('sort=votes'))).toBe(true);
    // 함선 필터 없이는 인기 빌드 칸이 없다.
    await expect(page.locator('.builds-popular')).toHaveCount(0);

    await page.locator('#builds-ship').selectOption('anvl_asgard');
    const popular = page.locator('.builds-popular');
    await expect(popular.locator('h3')).toHaveText('이 함선의 인기 빌드');
    await expect(popular.locator('.builds-popular-name')).toHaveText(['아스가르드 호위', '내 아스가르드']);
    // 인기 칸의 추천 단추도 같은 상태를 쓴다(누르면 목록 카드의 수도 함께 바뀐다).
    const popularVote = popular.locator(`[data-builds-popular-vote="${ID_OTHER}"]`);
    await popularVote.click();
    await expect(popularVote).toHaveAttribute('aria-pressed', 'true');
    await expect(popularVote).toBeFocused();
    await expect(page.locator(`[data-builds-vote="${ID_OTHER}"] .builds-vote-count`)).toHaveText('3');
    await expect(popular.locator(`[data-builds-popular-id="${ID_MINE}"] .builds-vote`)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('빌드 추천 실패: 누른 상태를 되돌리고 안내한다', async ({ page }) => {
    await mockApi(page);
    await mockVotingApi(page, { voteStatus: 500 });
    await gotoSection(page, '#builds');
    const button = page.locator(`[data-builds-vote="${ID_OTHER}"]`);
    await button.click();
    await expect(page.locator('#builds-app .builds-message')).toHaveText('추천을 반영하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(button.locator('.builds-vote-count')).toHaveText('2');
});

test('빌드 추천(손님): 단추 없이 추천이 있는 빌드의 수만 보인다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: false, community: true });
    await mockVotingApi(page, { member: false });
    await gotoSection(page, '#builds');
    await expect(page.locator('#builds-app .builds-card')).toHaveCount(3);
    await expect(page.locator('.builds-vote')).toHaveCount(0);
    await expect(page.locator(`[data-builds-votes="${ID_OTHER}"]`)).toHaveText('추천 2');
    await expect(page.locator(`[data-builds-votes="${ID_QUIET}"]`)).toHaveCount(0);
    await expect(page.locator('#builds-sort')).toBeVisible();
    expect(errors).toEqual([]);
});

test('빌드 추천 테이블 미적용(voting 없음): 추천 단추 · 정렬 · 인기 빌드가 없고 목록은 그대로', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    const calls = await mockVotingApi(page, { voting: false });
    await gotoSection(page, '#builds?ship=anvl_asgard&sort=votes');
    await expect(page.locator('#builds-app .builds-card')).toHaveCount(2);
    await expect(page.locator('.builds-vote, .builds-vote-total, .builds-popular, #builds-sort')).toHaveCount(0);
    await expect(page.locator(`[data-builds-delete="${ID_MINE}"]`)).toBeVisible();
    // 쓸 수 없는 정렬값은 주소에서도 지운다(함선 필터는 남긴다).
    await expect(page).toHaveURL(/#builds\?ship=anvl_asgard$/);
    expect(calls.some((call) => call.path.endsWith('/vote'))).toBe(false);
    expect(errors).toEqual([]);
});
