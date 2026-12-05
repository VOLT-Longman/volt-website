// wave5:build-comments — 빌드 모음(#builds) 댓글: "댓글 N" 단추(aria-expanded), 목록(글자로만), 쓰기(500자 · 글자 수),
// 내 댓글 삭제(확인), 운영진 숨김 · 삭제, 손님 · 역할 없는 계정 안내, 서버 테이블(build_comments) 미적용이면 예전 화면 그대로, 휴대폰 폭.
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');
const meta = require('../../data/loadout/meta.json');

const BUILDS_API = /\/api\/builds(?:\/[^?]*)?(?:\?.*)?$/;
const ID_TALK = 'build-00000000-0000-0000-0000-000000000021';
const ID_QUIET = 'build-00000000-0000-0000-0000-000000000022';

const base = { description: '', gameBuild: meta.gameVersion, changed: 1, staffPick: false, pickNote: '', author: null, purpose: 'combat', updatedAt: '2026-12-03T10:00:00.000Z' };
const ITEMS = [
    { ...base, id: ID_TALK, ship: 'anvl_asgard', title: '아스가르드 호위', commentCount: 2, createdAt: '2026-12-02T10:00:00.000Z' },
    { ...base, id: ID_QUIET, ship: 'drak_cutlass_black', title: '커틀러스 화물', commentCount: 0, createdAt: '2026-12-01T10:00:00.000Z' },
];
const COMMENTS = [
    { id: '1', body: '<b>굵게</b> 아님\n둘째 줄', author: '밥', createdAt: '2026-12-02T11:00:00.000Z' },
    { id: '2', body: '제 댓글입니다', author: '테스트 사용자', createdAt: '2026-12-02T12:00:00.000Z', mine: true },
];

// 실제 응답 모양(functions/_shared/shared-builds.js · build-comments.js)을 따르는 모의 API.
// commenting:false 면 0024 미적용 운영 D1과 같은 답(목록에 commentCount 없음).
async function mockCommentApi(page, { member = true, staff = false, commenting = true, extra = [], failFirst = false } = {}) {
    const items = ITEMS.map((item) => {
        const copy = { ...item };
        if (!commenting) delete copy.commentCount;
        return copy;
    });
    const comments = { [ID_TALK]: [...COMMENTS, ...extra].map((comment) => ({ ...comment, author: member || staff ? comment.author : null, ...(staff ? { hidden: comment.hidden === true } : {}) })), [ID_QUIET]: [] };
    if (!member) for (const comment of comments[ID_TALK]) delete comment.mine;
    const visible = (id) => comments[id].filter((comment) => !comment.hidden).length;
    let next = 100;
    let failed = !failFirst;
    const calls = [];
    await page.route(BUILDS_API, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        calls.push({ method, path: url.pathname, type: request.headers()['content-type'] || '', body: request.postData() });
        const one = url.pathname.match(/^\/api\/builds\/([^/]+)\/comments\/([^/]+)$/);
        const all = url.pathname.match(/^\/api\/builds\/([^/]+)\/comments$/);
        if (one) {
            const [, id, cid] = one;
            if (method === 'DELETE') {
                comments[id] = comments[id].filter((comment) => comment.id !== cid);
                return route.fulfill({ json: { deleted: cid, count: visible(id) } });
            }
            const hidden = JSON.parse(request.postData()).hidden;
            const comment = comments[id].find((entry) => entry.id === cid);
            comment.hidden = hidden;
            return route.fulfill({ json: { comment, count: visible(id) } });
        }
        if (all) {
            const id = all[1];
            if (method === 'POST') {
                const sent = JSON.parse(request.postData());
                const body = sent.body.trim();
                // 서버처럼 이름은 showName:true 일 때만.
                const comment = { id: String(next++), body, author: sent.showName === true ? '테스트 사용자' : null, createdAt: '2026-12-04T09:00:00.000Z', mine: true };
                comments[id].push(comment);
                return route.fulfill({ status: 201, json: { comment, count: visible(id) } });
            }
            if (!commenting) return route.fulfill({ json: { comments: [], commenting: false } });
            if (!failed) { failed = true; return route.fulfill({ status: 500, json: { error: 'Server error' } }); }
            return route.fulfill({ json: { commenting: true, member, staff, count: visible(id), limit: 100, maxLength: 500, comments: comments[id] } });
        }
        if (method === 'GET' && url.pathname === '/api/builds') {
            const body = { available: true, member, page: 1, pageSize: 24, hasMore: false, items, ships: [{ ship: 'anvl_asgard', count: 1 }, { ship: 'drak_cutlass_black', count: 1 }] };
            if (commenting) body.commenting = true;
            return route.fulfill({ json: body });
        }
        return route.fulfill({ status: 405, json: { error: 'Method not allowed' } });
    });
    return calls;
}

test('빌드 댓글(멤버): 펼치기(aria-expanded), 글자로만 보이는 목록, 쓰기 · 글자 수 · 등록, 내 댓글 삭제(확인)', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    const calls = await mockCommentApi(page);
    await gotoSection(page, '#builds');
    const card = page.locator(`[data-builds-id="${ID_TALK}"]`);
    const toggle = card.locator(`[data-builds-comments-toggle="${ID_TALK}"]`);
    await expect(toggle).toHaveText('댓글 2');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(`[data-builds-comments-toggle="${ID_QUIET}"]`)).toHaveText('댓글 0');
    await expect(card.locator('.builds-comments')).toHaveCount(0);
    expect(calls.some((call) => call.path.includes('/comments'))).toBe(false);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-controls', `builds-comments-${ID_TALK}`);
    const panel = page.locator(`#builds-comments-${ID_TALK}`);
    const rows = panel.locator('.builds-comment');
    await expect(rows).toHaveCount(2);
    // 불러온 뒤 다시 그려도 포커스는 "댓글 N" 단추에 남는다(키보드 · 화면 읽기 사용자가 맨 위로 밀려나지 않게).
    await expect(toggle).toBeFocused();
    // 본문은 글자 그대로(HTML로 해석하지 않음), 줄바꿈은 pre-wrap 으로 지킨다.
    const firstBody = rows.first().locator('.builds-comment-body');
    await expect(firstBody).toHaveText('<b>굵게</b> 아님\n둘째 줄');
    await expect(firstBody.locator('b')).toHaveCount(0);
    expect(await firstBody.evaluate((node) => getComputedStyle(node).whiteSpace)).toBe('pre-wrap');
    await expect(rows.first().locator('.builds-comment-author')).toHaveText('밥');
    // 삭제는 내 댓글에만, 운영진이 아니므로 숨김 단추는 없다.
    await expect(rows.first().locator('[data-builds-comment-delete]')).toHaveCount(0);
    await expect(rows.nth(1).locator('[data-builds-comment-delete="2"]')).toHaveText('삭제');
    await expect(panel.locator('[data-builds-comment-hide]')).toHaveCount(0);

    const input = panel.locator('[data-builds-comment-input]');
    const submit = panel.locator('[data-builds-comment-submit]');
    await expect(input).toHaveAttribute('maxlength', '500');
    await expect(panel.locator('label.builds-comment-label')).toHaveText('댓글 쓰기');
    await expect(submit).toBeDisabled();
    await input.fill('   ');
    await expect(submit).toBeDisabled();
    await input.fill('좋아요\n잘 쓸게요');
    await expect(panel.locator('.builds-comment-counter')).toHaveText('9 / 500자');
    await expect(submit).toHaveText('등록');
    // 이름 표시는 고른 경우에만(기본은 꺼짐 → "VOLT 멤버"), 빌드 공유와 같은 규칙.
    const showName = panel.locator('[data-builds-comment-show-name]');
    await expect(showName).not.toBeChecked();
    await expect(panel.locator('label.builds-comment-name')).toContainText('Discord 이름 표시');
    await submit.click();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2).locator('.builds-comment-body')).toHaveText('좋아요\n잘 쓸게요');
    await expect(rows.nth(2).locator('.builds-comment-author')).toHaveText('VOLT 멤버');
    await expect(toggle).toHaveText('댓글 3');
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await expect(panel.locator('.builds-comment-message')).toHaveText('댓글을 등록했습니다.');
    // 포커스가 입력 칸에 있으므로 결과는 고정 알림 칸이 읽어 준다.
    await expect(page.locator('#builds-announcer')).toHaveText('댓글을 등록했습니다.');
    await expect(page.locator('#builds-announcer')).toHaveAttribute('role', 'status');
    await showName.check();
    await input.fill('이름과 함께');
    await submit.click();
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(3).locator('.builds-comment-author')).toHaveText('테스트 사용자');
    await expect(showName).toBeChecked();
    const posted = calls.filter((call) => call.method === 'POST');
    expect(posted.map((call) => call.path)).toEqual([`/api/builds/${ID_TALK}/comments`, `/api/builds/${ID_TALK}/comments`]);
    expect(posted[0].type).toContain('application/json');
    expect(JSON.parse(posted[0].body)).toEqual({ body: '좋아요\n잘 쓸게요', showName: false });
    expect(JSON.parse(posted[1].body)).toEqual({ body: '이름과 함께', showName: true });

    // 내 댓글 삭제: 확인을 거친다(취소하면 그대로).
    await rows.nth(1).locator('[data-builds-comment-delete="2"]').click();
    await expect(panel.locator('.builds-ask')).toHaveText('이 댓글을 삭제할까요? 되돌릴 수 없습니다.');
    await expect(panel.locator('[data-builds-comment-delete-confirm="2"]')).toBeFocused();
    await panel.getByRole('button', { name: '취소' }).click();
    await expect(rows).toHaveCount(4);
    await rows.nth(1).locator('[data-builds-comment-delete="2"]').click();
    await panel.locator('[data-builds-comment-delete-confirm="2"]').click();
    await expect(rows).toHaveCount(3);
    await expect(toggle).toHaveText('댓글 3');
    await expect(panel.locator('.builds-comment-message')).toHaveText('댓글을 삭제했습니다.');
    expect(calls.filter((call) => call.method === 'DELETE').map((call) => call.path)).toEqual([`/api/builds/${ID_TALK}/comments/2`]);

    // 다시 누르면 접힌다.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('빌드 댓글: 키보드로 펼치고, 불러오기 실패 뒤 다시 시도해도 포커스가 "댓글 N" 단추에 남는다', async ({ page }) => {
    await mockApi(page);
    await mockCommentApi(page, { failFirst: true });
    await gotoSection(page, '#builds');
    const toggle = page.locator(`[data-builds-comments-toggle="${ID_TALK}"]`);
    await toggle.focus();
    await page.keyboard.press('Enter');
    const panel = page.locator(`#builds-comments-${ID_TALK}`);
    await expect(panel.locator('.builds-comment-note[role="alert"]')).toContainText('댓글을 불러오지 못했습니다.');
    await expect(toggle).toBeFocused();
    await panel.getByRole('button', { name: '다시 시도' }).focus();
    await page.keyboard.press('Enter');
    await expect(panel.locator('.builds-comment')).toHaveCount(2);
    await expect(toggle).toBeFocused();
    // 펼친 단추는 접힌 단추와 다르게 보인다.
    const quiet = page.locator(`[data-builds-comments-toggle="${ID_QUIET}"]`);
    const [openBg, closedBg] = await Promise.all([toggle, quiet].map((node) => node.evaluate((element) => getComputedStyle(element).backgroundColor)));
    expect(openBg).not.toBe(closedBg);
});

test('빌드 댓글(손님): 읽을 수 있고, 쓰기 대신 로그인 안내', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page, { loggedIn: false, community: true });
    await mockCommentApi(page, { member: false });
    await gotoSection(page, '#builds');
    await page.locator(`[data-builds-comments-toggle="${ID_TALK}"]`).click();
    const panel = page.locator(`#builds-comments-${ID_TALK}`);
    await expect(panel.locator('.builds-comment')).toHaveCount(2);
    await expect(panel.locator('.builds-comment-author')).toHaveText(['VOLT 멤버', 'VOLT 멤버']);
    await expect(panel.locator('[data-builds-comment-note="guest"]')).toHaveText('로그인하면 댓글을 남길 수 있습니다.');
    await expect(panel.locator('textarea, [data-builds-comment-delete], [data-builds-comment-hide]')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('빌드 댓글(역할 없는 계정): 커뮤니티 역할 안내', async ({ page }) => {
    await mockApi(page, { loggedIn: true, community: false });
    await mockCommentApi(page, { member: false });
    await gotoSection(page, '#builds');
    await page.locator(`[data-builds-comments-toggle="${ID_TALK}"]`).click();
    const panel = page.locator(`#builds-comments-${ID_TALK}`);
    await expect(panel.locator('[data-builds-comment-note="nonmember"]')).toHaveText('댓글은 VOLT 디스코드에 가입해 커뮤니티 멤버 역할을 받은 계정에서 남길 수 있습니다.');
    await expect(panel.locator('textarea')).toHaveCount(0);
});

test('빌드 댓글(운영진): 숨긴 댓글은 표시와 함께 보이고, 숨김 · 숨김 해제 · 삭제를 할 수 있다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    const calls = await mockCommentApi(page, { staff: true, extra: [{ id: '3', body: '숨긴 댓글', author: '캐롤', createdAt: '2026-12-02T13:00:00.000Z', hidden: true }] });
    await gotoSection(page, '#builds');
    await page.locator(`[data-builds-comments-toggle="${ID_TALK}"]`).click();
    const panel = page.locator(`#builds-comments-${ID_TALK}`);
    const hiddenRow = panel.locator('[data-builds-comment-id="3"]');
    await expect(hiddenRow.locator('.builds-badge-hidden')).toHaveText('숨김 처리됨 · 운영진에게만 보임');
    await expect(hiddenRow.locator('[data-builds-comment-hide="3"]')).toHaveText('숨김 해제');
    // 운영진은 남의 댓글에도 숨김 · 삭제 단추가 있다.
    const first = panel.locator('[data-builds-comment-id="1"]');
    await expect(first.locator('[data-builds-comment-hide="1"]')).toHaveText('숨김');
    await expect(first.locator('[data-builds-comment-delete="1"]')).toHaveText('삭제');

    await first.locator('[data-builds-comment-hide="1"]').click();
    await expect(first.locator('.builds-badge-hidden')).toBeVisible();
    await expect(first.locator('[data-builds-comment-hide="1"]')).toHaveText('숨김 해제');
    await expect(first.locator('[data-builds-comment-hide="1"]')).toBeFocused();
    await expect(page.locator(`[data-builds-comments-toggle="${ID_TALK}"]`)).toHaveText('댓글 1');
    const put = calls.find((call) => call.method === 'PUT');
    expect(put.path).toBe(`/api/builds/${ID_TALK}/comments/1`);
    expect(JSON.parse(put.body)).toEqual({ hidden: true });

    await hiddenRow.locator('[data-builds-comment-delete="3"]').click();
    await panel.locator('[data-builds-comment-delete-confirm="3"]').click();
    await expect(hiddenRow).toHaveCount(0);
    expect(calls.filter((call) => call.method === 'DELETE').map((call) => call.path)).toEqual([`/api/builds/${ID_TALK}/comments/3`]);
    expect(errors).toEqual([]);
});

test('빌드 댓글 테이블 미적용(commenting 없음): 댓글 단추가 없고 목록은 그대로', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApi(page);
    const calls = await mockCommentApi(page, { commenting: false });
    await gotoSection(page, '#builds');
    await expect(page.locator('#builds-app .builds-card')).toHaveCount(2);
    await expect(page.locator('.builds-comments-toggle, .builds-comments')).toHaveCount(0);
    expect(calls.some((call) => call.path.includes('/comments'))).toBe(false);
    expect(errors).toEqual([]);
});

test('빌드 댓글(휴대폰 390px): 긴 댓글 · 입력 칸을 펼쳐도 가로 스크롤이 없다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await mockCommentApi(page, { extra: [{ id: '4', body: `https://example.com/${'a'.repeat(160)}`, author: '아주 긴 이름을 가진 멤버'.repeat(3), createdAt: '2026-12-02T14:00:00.000Z' }] });
    await gotoSection(page, '#builds');
    await page.locator(`[data-builds-comments-toggle="${ID_TALK}"]`).click();
    const panel = page.locator(`#builds-comments-${ID_TALK}`);
    await expect(panel.locator('.builds-comment')).toHaveCount(3);
    await panel.locator('[data-builds-comment-input]').fill('가'.repeat(120));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const box = await panel.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    const toggle = await page.locator(`[data-builds-comments-toggle="${ID_TALK}"]`).boundingBox();
    expect(toggle.height).toBeGreaterThanOrEqual(44);
});
