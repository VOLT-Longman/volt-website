const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext, trackConsoleErrors } = require('./helpers');

// 2026-12-03 운영자 결정 반영:
//  C07 손님이 연 VOLT AI 화면은 "무엇을 해 주는지 · 함대원 전용 · 로그인/가입"을 먼저 보여 준다(대화 흉내 없음).
//  C02 일정에 시작 시각(한국 시간 HH:MM, 선택)을 함께 보여 준다. 시각이 없으면 예전과 똑같다.
const PC = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

function mockAi(page) {
    return page.route('**/api/ai/chat', (route) => (route.request().method() === 'GET'
        ? route.fulfill({ json: { enabled: true, mode: 'data', memberOnly: true, dailyLimit: 200 } })
        : route.fulfill({ status: 401, json: { error: 'login' } })));
}

const event = (id, extra) => ({ id, title: `일정 ${id}`, titleEn: `Event ${id}`, description: '설명', type: '작전', status: '예정', published: true, ...extra });
// 서버 순서(날짜 내림차순)를 흉내 낸다. 2027-05-30 은 일요일, 2026-05-31 도 일요일이다.
const EVENTS = [
    event('custom-timed', { dateLabel: '5월 30일 저녁 8시', dateLabelEn: 'May 30, 8 PM KST', eventDate: '2027-05-30', startTime: '20:00' }),
    event('late', { dateLabel: '2027.05.30', dateLabelEn: '2027-05-30', eventDate: '2027-05-30', startTime: '19:00' }),
    event('dawn', { dateLabel: '2027.05.30', dateLabelEn: '2027-05-30', eventDate: '2027-05-30', startTime: '02:00' }),
    event('allday', { dateLabel: '2027.05.30', dateLabelEn: '2027-05-30', eventDate: '2027-05-30', startTime: '' }),
    event('custom', { dateLabel: '5월 마지막 주말', dateLabelEn: 'Last weekend of May', eventDate: '2027-05-29', startTime: '21:30' }),
    event('legacy', { dateLabel: '2027.05.28', dateLabelEn: '2027-05-28', eventDate: '2027-05-28' }),
    event('undated', { dateLabel: '일정 미정', dateLabelEn: 'TBD', eventDate: '', startTime: '19:00' }),
    event('past', { dateLabel: '2026.05.31', dateLabelEn: '2026-05-31', eventDate: '2026-05-31', startTime: '19:00', status: '완료' }),
];

async function openSchedule(page, items = EVENTS) {
    await page.route('**/api/events', (route) => route.fulfill({ json: { items } }));
    await gotoSection(page, '#schedule');
    // 화면은 내장 자료로 먼저 그린 뒤 API 응답으로 다시 그린다. 응답이 반영될 때까지 기다린다.
    await expect(page.locator(`#schedule-list [data-schedule-event-id="${items[0].id}"]`)).toBeVisible();
}
const item = (page, id) => page.locator(`#schedule-list [data-schedule-event-id="${id}"]`);
const dateOf = (page, id) => item(page, id).locator('.schedule-date');
const noteOf = (page, id) => item(page, id).locator('.schedule-time-note');
const order = (page) => page.locator('#schedule-list [data-schedule-event-id]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-schedule-event-id')));
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('C07 손님용 VOLT AI 안내', () => {
    test('손님: 하는 일 · 함대원 전용 · 로그인 단추 · 가입 링크가 보이고, 가짜 대화는 없다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.setViewportSize(PC);
        await mockApi(page, { loggedIn: false });
        await mockAi(page);
        await gotoSection(page, '#ai');
        const card = page.locator('#volt-ai-messages .volt-ai-guest');
        await expect(card).toBeVisible();
        await expect(card.locator('.volt-ai-guest-title')).toHaveText('VOLT AI가 하는 일');
        await expect(card.locator('.volt-ai-guest-lead')).toContainText('이 사이트에 있는 자료에서 답을 찾아');
        await expect(card.locator('.volt-ai-guest-list li')).toHaveText(['함선 추천과 비교', '무역 시세와 운송 계획', '채광·제작 계획과 장착 구성 검토', '함대 일정과 공지']);
        await expect(card.locator('.volt-ai-guest-notice')).toHaveText('함대원 전용 기능입니다. Discord로 로그인하면 바로 쓸 수 있습니다.');
        const login = card.locator('.volt-ai-login-link');
        await expect(login).toHaveText('Discord 로그인 →');
        await expect(login).toHaveAttribute('href', '/auth/discord/login');
        await expect(login).toHaveClass(/btn-primary/);
        const join = card.locator('.volt-ai-join-link');
        await expect(join).toHaveText('함대 가입 안내 보기');
        await expect(join).toHaveAttribute('href', '#join');
        // 대화 말풍선(가짜·시연 대화)은 하나도 없다.
        await expect(page.locator('#volt-ai-messages .volt-ai-message')).toHaveCount(0);
        // 화면 제목 아래 설명과 배지도 같은 말을 한다. 안쪽 머리의 설명은 겹치므로 비운다.
        await expect(page.locator('#ai .section-header p')).toHaveText('사이트 자료에서 답을 찾아 주는 도우미 · 함대원 전용');
        await expect(page.locator('#ai .volt-ai-status-badge')).toHaveText('함대원 전용');
        await expect(page.locator('#ai .volt-ai-chat-subtitle')).toHaveText('');
        // 잠긴 단추의 풍선말은 "준비 중"이 아니라 실제 이유다.
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        for (const selector of ['#volt-ai-send', '#volt-ai-new-chat']) {
            await expect(page.locator(selector).first()).toHaveAttribute('title', '로그인 후 사용할 수 있습니다');
        }
        // 손님에게는 예시 질문 단추(누르면 바로 질문하는 단추)를 보여 주지 않는다.
        await expect(page.locator('#ai .volt-ai-example')).toHaveCount(0);
        // 손님에게는 메뉴의 배지도 '함대원 전용'이다(2026-12-11: '준비 중'·'베타'는 덜 만든 기능처럼 읽혔다).
        await expect(page.locator('a[href="#ai"] .nav-soon-tag').first()).toHaveText('함대원 전용');
        await join.click();
        await expect.poll(() => page.evaluate(() => location.hash)).toBe('#join');
        await expect(page.locator('#join')).toHaveClass(/active/);
        expect(errors).toEqual([]);
    });

    test('손님 영어 화면', async ({ browser }) => {
        const context = await newEnglishContext(browser);
        const page = await context.newPage();
        await mockApi(page, { loggedIn: false });
        await mockAi(page);
        await gotoSection(page, '#ai');
        const card = page.locator('#volt-ai-messages .volt-ai-guest');
        await expect(card.locator('.volt-ai-guest-title')).toHaveText('What VOLT AI does');
        await expect(card.locator('.volt-ai-guest-list li')).toHaveCount(4);
        await expect(card.locator('.volt-ai-guest-notice')).toHaveText('Fleet members only. Sign in with Discord to start using it.');
        await expect(card.locator('.volt-ai-login-link')).toHaveText('Sign in with Discord →');
        await expect(card.locator('.volt-ai-join-link')).toHaveText('How to join the fleet');
        await expect(page.locator('#ai .volt-ai-status-badge')).toHaveText('MEMBERS ONLY');
        await expect(page.locator('#volt-ai-send')).toHaveAttribute('title', 'Sign in to use this');
        await expect(card).not.toContainText(/[가-힣]/);
        await context.close();
    });

    test('로그인했지만 함대원 역할이 없는 계정: 로그인 단추 대신 가입 안내가 먼저다', async ({ page }) => {
        await mockApi(page, { loggedIn: true, roles: [] });
        await mockAi(page);
        await gotoSection(page, '#ai');
        const card = page.locator('#volt-ai-messages .volt-ai-guest');
        await expect(card.locator('.volt-ai-guest-notice')).toContainText('함대원 역할이 아직 없습니다');
        await expect(card.locator('.volt-ai-login-link')).toHaveCount(0);
        await expect(card.locator('.volt-ai-join-link')).toHaveClass(/btn-primary/);
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    test('함대원에게는 손님 안내가 나오지 않는다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await mockAi(page);
        await gotoSection(page, '#ai');
        await expect(page.locator('#volt-ai-input')).toBeEnabled();
        await expect(page.locator('#volt-ai-messages .volt-ai-guest')).toHaveCount(0);
        // 함대원의 첫 화면은 안내 말풍선이 아니라 주제별 예시 질문이다.
        await expect(page.locator('#volt-ai-messages .volt-ai-message')).toHaveCount(0);
        await expect(page.locator('#volt-ai-messages .volt-ai-empty')).toBeVisible();
        await expect(page.locator('#volt-ai-messages .volt-ai-example')).toHaveCount(24);
        await expect(page.locator('#ai .volt-ai-status-badge')).toHaveText('베타');
        await expect(page.locator('#volt-ai-send')).not.toHaveAttribute('title', /.+/);
    });

    test('휴대폰: 안내가 입력 칸보다 위에 있고, 단추는 44px 이상이며 옆으로 넘치지 않는다', async ({ page }) => {
        await page.setViewportSize(PHONE);
        await mockApi(page, { loggedIn: false });
        await mockAi(page);
        await gotoSection(page, '#ai');
        const card = page.locator('#volt-ai-messages .volt-ai-guest');
        await expect(card).toBeVisible();
        for (const selector of ['.volt-ai-login-link', '.volt-ai-join-link']) {
            const box = await card.locator(selector).boundingBox();
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
        }
        const top = (locator) => locator.evaluate((node) => node.getBoundingClientRect().top);
        expect(await top(card)).toBeLessThan(await top(page.locator('#volt-ai-form')));
        // 화면 제목(VOLT AI · 함대원 전용)은 그대로 보이고, 대화 머리는 겹치므로 없다.
        await expect(page.locator('#ai .section-header h2')).toBeVisible();
        await expect(page.locator('#ai .volt-ai-chat-header')).toBeHidden();
        expect(await noSideScroll(page)).toBe(true);
    });
});

test.describe('C02 일정 시작 시각', () => {
    test('한국어: "날짜 (요일) 시각 KST" — 시각이 없으면 예전 글 그대로', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.setViewportSize(PC);
        await mockApi(page);
        await openSchedule(page);
        await expect(dateOf(page, 'late')).toHaveText('2027.05.30 (일) 19:00 KST');
        await expect(dateOf(page, 'dawn')).toHaveText('2027.05.30 (일) 02:00 KST');
        await expect(dateOf(page, 'past')).toHaveText('2026.05.31 (일) 19:00 KST');
        // 시각이 없는 일정(빈 값 · 필드 없음)은 지금까지와 똑같다.
        await expect(dateOf(page, 'allday')).toHaveText('2027.05.30');
        await expect(dateOf(page, 'legacy')).toHaveText('2027.05.28');
        // 날짜가 없는 일정은 시각 값이 와도 붙이지 않는다.
        await expect(dateOf(page, 'undated')).toHaveText('일정 미정');
        // 직접 적은 표시 날짜가 먼저다. 글에 시각이 있으면 다시 붙이지 않고, 없으면 뒤에 붙인다.
        await expect(dateOf(page, 'custom-timed')).toHaveText('5월 30일 저녁 8시');
        await expect(dateOf(page, 'custom')).toHaveText('5월 마지막 주말 21:30 KST');
        await expect(dateOf(page, 'custom')).toHaveAttribute('title', '2027.05.29 (토) 21:30 KST');
        // 한국어 화면에는 보조 글이 없다.
        await expect(page.locator('#schedule-list .schedule-time-note')).toHaveCount(0);
        // 날짜 글의 글자 크기·굵기는 그대로다(css-regression 과 같은 값).
        expect(await dateOf(page, 'late').evaluate((node) => { const style = getComputedStyle(node); return [style.fontSize, style.fontWeight]; })).toEqual(['13px', '600']);
        expect(errors).toEqual([]);
    });

    test('같은 날 일정은 이른 시각부터(시각 없는 일정이 먼저), 다른 날은 서버 순서 그대로', async ({ page }) => {
        await mockApi(page);
        await openSchedule(page);
        // 5/30: allday → dawn(02:00) → late(19:00) → custom-timed(20:00). 지난 일정은 맨 뒤.
        await expect.poll(() => order(page)).toEqual(['allday', 'dawn', 'late', 'custom-timed', 'custom', 'legacy', 'undated', 'past']);
    });

    test('시작 시각이 하나도 없으면 순서와 글이 예전과 같다', async ({ page }) => {
        await mockApi(page);
        const plain = EVENTS.map(({ startTime, ...rest }) => rest);
        await openSchedule(page, plain);
        await expect.poll(() => order(page)).toEqual(['custom-timed', 'late', 'dawn', 'allday', 'custom', 'legacy', 'undated', 'past']);
        expect(await page.locator('#schedule-list .schedule-date').allTextContents()).toEqual(['5월 30일 저녁 8시', '2027.05.30', '2027.05.30', '2027.05.30', '5월 마지막 주말', '2027.05.28', '일정 미정', '2026.05.31']);
        expect(await page.locator('#schedule-list .schedule-date[title]').count()).toBe(0);
    });

    test('영어(뉴욕): 방문자 지역 시각과 시간대를 먼저, KST 는 보조 글과 풍선말로', async ({ browser }) => {
        const context = await newEnglishContext(browser, { timezoneId: 'America/New_York' });
        const page = await context.newPage();
        await mockApi(page);
        await openSchedule(page);
        // 19:00 KST = 같은 날 06:00 EDT.
        await expect(dateOf(page, 'late')).toHaveText('2027.05.30 (Sun) 06:00 EDT');
        await expect(noteOf(page, 'late')).toHaveText('19:00 KST');
        await expect(dateOf(page, 'late')).toHaveAttribute('title', 'Korea time: 2027.05.30 (Sun) 19:00 KST');
        // 02:00 KST 는 뉴욕에서 전날 13:00 — 날짜가 달라지면 보조 글에 한국 날짜까지 적는다.
        await expect(dateOf(page, 'dawn')).toHaveText('2027.05.29 (Sat) 13:00 EDT');
        await expect(noteOf(page, 'dawn')).toHaveText('2027.05.30 (Sun) 02:00 KST');
        // 시각이 없는 일정은 예전 영어 글 그대로, 보조 글 없음.
        await expect(dateOf(page, 'allday')).toHaveText('2027-05-30');
        await expect(noteOf(page, 'allday')).toHaveCount(0);
        await expect(dateOf(page, 'legacy')).toHaveText('2027-05-28');
        await expect(dateOf(page, 'undated')).toHaveText('TBD');
        // 직접 적은 글이 먼저, 지역 시각은 보조 글.
        await expect(dateOf(page, 'custom-timed')).toHaveText('May 30, 8 PM KST');
        await expect(noteOf(page, 'custom-timed')).toHaveText('Your time: 2027.05.30 (Sun) 07:00 EDT');
        await expect(dateOf(page, 'custom')).toHaveText('Last weekend of May 21:30 KST');
        await expect(noteOf(page, 'custom')).toHaveText('Your time: 2027.05.29 (Sat) 08:30 EDT');
        await context.close();
    });

    test('영어(한국 시간대 방문자): 같은 시각을 두 번 적지 않는다', async ({ browser }) => {
        const context = await newEnglishContext(browser, { timezoneId: 'Asia/Seoul' });
        const page = await context.newPage();
        await mockApi(page);
        await openSchedule(page);
        await expect(dateOf(page, 'late')).toHaveText('2027.05.30 (Sun) 19:00 KST');
        await expect(page.locator('#schedule-list .schedule-time-note')).toHaveCount(0);
        await context.close();
    });

    test('한국어 화면은 방문자 시간대와 상관없이 KST 로 적는다', async ({ browser }) => {
        const context = await browser.newContext({ locale: 'ko-KR', timezoneId: 'America/Los_Angeles' });
        const page = await context.newPage();
        await mockApi(page);
        await openSchedule(page);
        await expect(dateOf(page, 'late')).toHaveText('2027.05.30 (일) 19:00 KST');
        await expect(dateOf(page, 'dawn')).toHaveText('2027.05.30 (일) 02:00 KST');
        await context.close();
    });

    test('언어를 바꾸면 날짜 글도 바로 바뀐다', async ({ browser }) => {
        const context = await browser.newContext({ locale: 'ko-KR', timezoneId: 'Europe/Berlin' });
        const page = await context.newPage();
        await mockApi(page);
        await openSchedule(page);
        await expect(dateOf(page, 'late')).toHaveText('2027.05.30 (일) 19:00 KST');
        await page.evaluate(() => window.VOLT_I18N.setLang('en'));
        await expect(dateOf(page, 'late')).toHaveText('2027.05.30 (Sun) 12:00 GMT+2');
        await expect(noteOf(page, 'late')).toHaveText('19:00 KST');
        await context.close();
    });

    test('휴대폰: 시각이 붙어도 옆으로 넘치지 않는다', async ({ browser }) => {
        const context = await newEnglishContext(browser, { timezoneId: 'America/New_York', viewport: PHONE });
        const page = await context.newPage();
        await mockApi(page);
        await openSchedule(page);
        await expect(noteOf(page, 'custom')).toBeVisible();
        expect(await noSideScroll(page)).toBe(true);
        const box = await item(page, 'custom').locator('.schedule-date-col').boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
        await context.close();
    });

    test('마이페이지 "내 참가 일정"도 같은 규칙으로 적는다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await page.route('**/api/me/rsvps', (route) => route.fulfill({ json: { items: [
            { eventId: 'late', title: '정기 작전', titleEn: 'Regular op', dateLabel: '2027.05.30', dateLabelEn: '2027-05-30', eventDate: '2027-05-30', startTime: '19:00', status: '참가' },
            { eventId: 'legacy', title: '시각 없는 일정', dateLabel: '2027.05.28', eventDate: '2027-05-28', startTime: '', status: '대기' },
            { eventId: 'old-api', title: '예전 응답', dateLabel: '2027.05.27', status: '참가' },
        ] } }));
        await gotoSection(page, '#mypage');
        const rows = page.locator('#mypage-rsvp-list li');
        await expect(rows).toHaveCount(3);
        await expect(rows.nth(0).locator('span')).toHaveText(/· 2027\.05\.30 \(일\) 19:00 KST$/);
        await expect(rows.nth(1).locator('span')).toHaveText(/· 2027\.05\.28$/);
        await expect(rows.nth(2).locator('span')).toHaveText(/· 2027\.05\.27$/);
    });
});
