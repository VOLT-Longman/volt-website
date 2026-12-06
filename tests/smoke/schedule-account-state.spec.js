const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext } = require('./helpers');

// 계정 상태별 화면(일정 참가 · 헤더 역할 · 가입 안내 · 마이페이지 안내)과 일정 참가 단추 규칙.
const DATED_EVENT = { id: 'evt-dated-op', title: '테스트 작전', description: '날짜가 정해진 작전', type: '작전', status: '예정', dateLabel: '2099.01.15', eventDate: '2099-01-15' };
const TBD_PROJECT = { id: 'evt-tbd', title: '날짜 미정 프로젝트', description: '설명', type: '프로젝트', status: '대기', dateLabel: '일정 미정' };
const POLICY = { id: 'evt-policy', title: '세금 제도', description: '설명', type: '정책', status: '계획', dateLabel: '1.0 출시 후' };
const DATED_POLICY = { id: 'evt-dated-policy', title: '날짜 있는 정책', description: '설명', type: '정책', status: '예정', dateLabel: '2099.02.01', eventDate: '2099-02-01' };

async function routeEvents(page, items) {
    await page.route(/\/api\/events$/, (route) => route.fulfill({ json: { items } }));
}

test.describe('일정 참가 단추', () => {
    test('날짜가 정해진 실제 일정에만 참가 단추가 나온다(정책·프로젝트·날짜 미정 제외)', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await routeEvents(page, [DATED_EVENT, TBD_PROJECT, POLICY, DATED_POLICY]);
        await gotoSection(page, '#schedule');
        await expect(page.locator('[data-schedule-event-id]')).toHaveCount(4);
        await expect(page.locator('[data-rsvp-event-id]')).toHaveCount(1);
        await expect(page.locator('[data-schedule-event-id="evt-dated-op"] [data-rsvp-event-id]')).toHaveCount(1);
    });

    test('휴대폰(390px)에서 참가·대기·불참 세 단추가 한 줄에 놓이고 44px 이상이다', async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: true });
        await routeEvents(page, [DATED_EVENT]);
        await gotoSection(page, '#schedule');
        const buttons = page.locator('.schedule-rsvp-btn');
        await expect(buttons).toHaveCount(3);
        const boxes = await buttons.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
        expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBe(1);
        for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(44);
        await ctx.close();
    });

    test('역할 없는 계정: 단추는 잠기고 이유와 권한 다시 확인이 보이며, 집계 API를 묻지 않는다', async ({ page }) => {
        let rsvpCalls = 0;
        await mockApi(page, { loggedIn: true, community: false, communityMember: false, roles: [] });
        await routeEvents(page, [DATED_EVENT]);
        await page.route(/\/api\/events\/[^/]+\/rsvp$/, (route) => { rsvpCalls += 1; return route.fulfill({ status: 403, json: { error: 'Forbidden' } }); });
        await gotoSection(page, '#schedule');
        const control = page.locator('[data-rsvp-event-id]').first();
        await expect(control.locator('[data-rsvp-status="참가"]')).toBeDisabled();
        const note = control.locator('[data-rsvp-role-note]');
        await expect(note).toBeVisible();
        await expect(note).toContainText('함대 역할이 확인되지 않아 참가 표시를 남길 수 없습니다');
        await expect(note.locator('[data-rsvp-refresh]')).toHaveText('권한 다시 확인');
        await expect(control.locator('[data-rsvp-summary]')).toBeHidden();
        expect(rsvpCalls).toBe(0);
    });

    test('서버가 403으로 거절하면 일반 실패 대신 역할 안내를 보여 준다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await routeEvents(page, [DATED_EVENT]);
        await page.route(/\/api\/events\/[^/]+\/rsvp$/, (route) => {
            if (route.request().method() === 'POST') return route.fulfill({ status: 403, json: { error: 'Forbidden' } });
            return route.fulfill({ json: { counts: { 참가: 0, 대기: 0, 불참: 0 }, mine: null } });
        });
        await gotoSection(page, '#schedule');
        const control = page.locator('[data-rsvp-event-id]').first();
        await expect(control.locator('[data-rsvp-summary]')).toContainText('참가 0명');
        await control.locator('[data-rsvp-status="참가"]').click();
        await expect(page.locator('#toast')).toContainText('함대 역할이 확인되지 않아');
        await expect(page.locator('#toast')).not.toContainText('참가 상태 저장에 실패했습니다');
        await expect(control.locator('[data-rsvp-role-note]')).toBeVisible();
        await expect(control.locator('[data-rsvp-status="참가"]')).toBeDisabled();
    });
});

test.describe('헤더 역할 표시와 가입 안내', () => {
    test('운영 역할(임원진)은 화면에 운영진으로, 알 수 없는 영어 역할은 그대로 내보내지 않는다', async ({ page }) => {
        await mockApi(page, { loggedIn: true, roles: ['임원진', 'VOLT 함대원'] });
        await gotoSection(page, '#mypage');
        await expect(page.locator('#volt-auth-desktop small')).toHaveText('운영진');
        await expect(page.locator('#mypage-content .mypage-profile')).toContainText('운영진');
        await expect(page.locator('#mypage-content .mypage-profile')).not.toContainText('임원진');
    });

    test('목록에 없는 역할만 있으면 일반 이름(인증 사용자)으로 보인다', async ({ page }) => {
        await mockApi(page, { loggedIn: true, roles: ['member'] });
        await gotoSection(page, '');
        await expect(page.locator('#volt-auth-desktop small')).toHaveText('인증 사용자');
    });

    test('확인된 멤버에게는 빨간 가입하기(헤더·모바일 메뉴·첫 화면)가 숨고, 가입 화면에 확인 문구가 나온다', async ({ page }) => {
        await mockApi(page, { loggedIn: true, communityMember: true, roles: ['VOLT 함대원'] });
        await gotoSection(page, '');
        await expect(page.locator('body')).toHaveClass(/is-community-member/);
        for (const selector of ['.nav-join-cta', '.mobile-menu-join', '#home .hero-join-cta']) {
            expect(await page.locator(selector).evaluate((node) => getComputedStyle(node).display), selector).toBe('none');
        }
        await gotoSection(page, '#join');
        await expect(page.locator('#join .join-member-note')).toBeVisible();
        await expect(page.locator('#join .join-member-note')).toContainText('VOLT 함대원으로 확인되었습니다');
    });

    test('손님에게는 가입하기가 그대로 보인다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '');
        expect(await page.locator('.nav-join-cta').evaluate((node) => getComputedStyle(node).display)).not.toBe('none');
        expect(await page.locator('#home .hero-join-cta').evaluate((node) => getComputedStyle(node).display)).not.toBe('none');
        await gotoSection(page, '#join');
        await expect(page.locator('#join .join-member-note')).toBeHidden();
    });

    test('역할 없는 계정: 헤더에 함대 역할 없음, 가입하기는 남고, 마이페이지에 이유와 다음 할 일이 나온다', async ({ page }) => {
        await mockApi(page, { loggedIn: true, community: false, communityMember: false, roles: [] });
        await gotoSection(page, '#mypage');
        await expect(page.locator('#volt-auth-desktop small')).toHaveText('함대 역할 없음');
        await expect(page.locator('#volt-auth-desktop small')).toHaveClass(/volt-auth-role-missing/);
        expect(await page.locator('.nav-join-cta').evaluate((node) => getComputedStyle(node).display)).not.toBe('none');
        const notice = page.locator('#mypage-content .mypage-role-notice');
        await expect(notice).toContainText('VOLT 함대 Discord 역할이 확인되지 않았습니다');
        await expect(notice.locator('a')).toHaveAttribute('href', 'https://discord.gg/voltstarcitizen');
        await expect(notice.locator('[data-mypage-refresh-access]')).toHaveText('권한 다시 확인');
        // 열 수 없는 함선DB로 보내지 않는다.
        await expect(page.locator('#mypage-content')).not.toContainText('함선DB에서 관심 함선을 격납고에 추가해 보세요');
        // 권한 다시 확인은 서버에 역할을 새로 묻는다.
        const refreshed = page.waitForRequest((request) => /\/auth\/me\?refresh=1/.test(request.url()));
        await notice.locator('[data-mypage-refresh-access]').click();
        await refreshed;
    });

    test('EN: 역할 없는 계정 안내와 일정 참가 안내도 영어로 나온다', async ({ browser }) => {
        const ctx = await newEnglishContext(browser);
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: true, community: false, communityMember: false, roles: [] });
        await routeEvents(page, [DATED_EVENT]);
        await gotoSection(page, '#mypage');
        await expect(page.locator('#volt-auth-desktop small')).toHaveText('No fleet role');
        await expect(page.locator('#mypage-content .mypage-role-notice')).toContainText('No VOLT fleet Discord role');
        await gotoSection(page, '#schedule');
        await expect(page.locator('[data-rsvp-role-note]').first()).toContainText('Your fleet role could not be confirmed');
        await ctx.close();
    });
});

test.describe('글자 다듬기', () => {
    test('AI 화면 사이드 제목·머리 꼬리표는 한국어, 무역플래너 2단계 제목은 이용자 보고라고 밝힌다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ai');
        await expect(page.locator('#ai .volt-ai-side-title')).toHaveText('AI 도구');
        await expect(page.locator('#ai .section-header .doc-tag')).toHaveText('VOLT 함대 AI');
        await expect(page.locator('#uex-live-title')).toContainText('UEX 거래 후보 (이용자 보고)');
        await expect(page.locator('#uex-live-title')).not.toContainText('실시간');
    });

    test('공지 자료는 운영진이라고 부른다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#notices');
        await expect(page.locator('#notices')).toContainText('운영진 소개');
        await expect(page.locator('#notices')).not.toContainText('임원진 소개');
    });
});
