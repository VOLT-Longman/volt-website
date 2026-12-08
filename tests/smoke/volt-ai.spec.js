const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// VOLT AI 화면 (응답 계약 v2, docs/volt-ai.md).
// 모델·백엔드는 전부 모킹한다. 화면은 /api/ai/chat 하나만 알고, 서버가 준 블록을 그리기만 한다.
// 여기서 고정하는 것: 상태 안내(비활성·비로그인·역할 없음·연결 실패·한도·오류), 블록 그리기,
// 이어 묻기(state 토큰), 사이트 화면 바로가기와 복귀, 한글 조합, 390px, 영어, CSP.

const CONFIG = { enabled: true, mode: 'data', memberOnly: true, dailyLimit: 200, v: 2 };

const ANSWER = {
    ok: true, v: 2, intent: 'ship', mode: 'data',
    answer: '드레이크 커틀러스 블랙 · 화물 46 SCU',
    blocks: [
        { type: 'facts', title: '드레이크 커틀러스 블랙', items: [
            { label: '화물', value: '46 SCU' },
            { label: '승무원', value: '3' },
            { label: '보수', value: '게임 자료에 없음', missing: true, note: '게임 안에서 계산됩니다' }
        ] },
        { type: 'table', title: '게임 안 구매처', columns: [{ label: '상점' }, { label: '위치' }, { label: '가격', align: 'right' }, { label: '보고 시각' }, { label: '재고', align: 'right' }, { label: '비고' }],
            rows: [
                ['New Deal - Teasa Spaceport', 'Lorville', '2,116,500 aUEC', '2026-11-18', '12', '기본 도색'],
                ['Astro Armada', 'Area18', '2,116,500 aUEC', '2026-11-17', '게임 자료에 없음', '기본 도색']
            ], total: 14, shown: 2 },
        { type: 'comparison', title: '함선 비교', subjects: ['커틀러스 블랙', '프리랜서 맥스'], rows: [
            { label: '화물', values: ['46 SCU', '120 SCU'], best: 1 },
            { label: '승무원', values: ['3', '4'] }
        ] },
        { type: 'steps', title: '등급 올리는 순서', items: [{ title: '지원자 → 수습', detail: '임무 2번' }, { title: '수습 → 길드원' }] },
        { type: 'list', title: '관련 임무', items: [{ title: '전술 타격대 필요', detail: '스탠턴 · 인터섹 디펜스 솔루션', hash: '#missions?q=tsg' }, { title: '링크 없는 항목' }] },
        { type: 'note', kind: 'missing', text: '보수 금액: 게임 자료에 없음 (게임 안에서 계산됩니다)' },
        { type: 'note', kind: 'warning', text: '3일보다 오래된 시세입니다.' },
        { type: 'note', kind: 'info', text: "이렇게 알아들었어요: '커블랙' → 드레이크 커틀러스 블랙" },
        { type: 'links', items: [{ label: '함선 DB에서 보기', hash: '#ships' }] }
    ],
    prose: null, aiNote: null,
    suggestions: ['그럼 그건 어디서 사?', '프리랜서 맥스랑 비교'],
    links: [{ label: '채광 화면에서 열기', hash: '#mining?m=quantainium' }, { label: '함선 DB에서 보기', hash: '#ships' }],
    sources: [{ label: 'VOLT 함선DB · 게임 파일 사양', detail: '게임 버전 4.10.200.58746', url: '#ships', at: '2026-11-19T04:34:00.000Z' }],
    freshness: { label: 'UEX 시세', at: '2026-11-10T00:00:00.000Z', status: 'stale' },
    state: 'tok-1',
    usage: { dayCount: 1, dayLimit: 200, userDayLimit: 40, modelCalls: 0 }
};
const PROSE = '커틀러스 블랙은 작은 화물과 전투를 함께 하는 배입니다. 짐을 더 싣고 싶다면 프리랜서 맥스가 낫습니다.';
const SIMPLE = { ok: true, v: 2, intent: 'notices', mode: 'data', answer: '최근 공지: 정비 공지', blocks: [{ type: 'list', title: '최근 공지', items: [{ title: '정비 공지', detail: '2026-11-10' }] }], prose: null, aiNote: null, suggestions: [], links: [], sources: [], freshness: null, state: 'tok-2' };

function mockConfig(page, config = CONFIG) {
    return page.route('**/api/ai/chat', (route) => route.request().method() === 'GET' ? route.fulfill({ json: config }) : route.fallback());
}
// answers: 응답 본문, { status, json }, 'abort', 또는 요청을 받아 응답을 돌려주는 함수. 마지막 것이 계속 쓰인다.
async function mockChat(page, answers, requests = []) {
    await page.route('**/api/ai/chat', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        const body = route.request().postDataJSON();
        requests.push(body);
        let answer = answers[Math.min(requests.length - 1, answers.length - 1)];
        if (typeof answer === 'function') answer = await answer(body);
        if (answer === 'abort') return route.abort();
        if (answer && answer.sse) return route.fulfill({ contentType: 'text/event-stream; charset=utf-8', body: answer.sse });
        if (answer && answer.status) return route.fulfill({ status: answer.status, json: answer.json });
        return route.fulfill({ json: answer });
    });
    return requests;
}
async function openAi(page, { config = CONFIG, auth = { loggedIn: true }, answers = [ANSWER], requests = [] } = {}) {
    await mockApi(page, auth);
    await mockConfig(page, config);
    await mockChat(page, answers, requests);
    await gotoSection(page, '#ai');
    await expect(page.locator('#ai')).not.toHaveAttribute('data-ai-phase', 'loading');
    return requests;
}
async function say(page, text) {
    await page.locator('#volt-ai-input').fill(text);
    await page.locator('#volt-ai-input').press('Enter');
}
const log = (page) => page.locator('#volt-ai-messages');
const idle = (page) => expect(log(page)).toHaveAttribute('aria-busy', 'false');

test.describe('상태 안내', () => {
    test('비활성: 꺼져 있다고 알리고 입력을 잠근다', async ({ page }) => {
        await openAi(page, { config: { ...CONFIG, enabled: false } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'off');
        await expect(log(page)).toContainText('VOLT AI가 지금 꺼져 있습니다');
        await expect(page.locator('#volt-ai-badge')).toHaveText('사용 중지');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        await expect(page.locator('#volt-ai-send')).toBeDisabled();
        await expect(page.locator('.volt-ai-example')).toHaveCount(0);
    });

    test('비로그인: 멤버 전용 안내와 로그인 링크', async ({ page }) => {
        await openAi(page, { auth: { loggedIn: false } });
        await expect(page.locator('#volt-ai-badge')).toHaveText('MEMBERS');
        await expect(log(page)).toContainText('Discord 멤버 전용');
        await expect(page.locator('.volt-ai-login-link')).toHaveAttribute('href', '/auth/discord/login');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    test('로그인했지만 역할 없음: 역할이 필요하다고 알리고 가입 안내로 보낸다', async ({ page }) => {
        await openAi(page, { auth: { loggedIn: true, roles: [] } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'nonMember');
        await expect(log(page)).toContainText('멤버 역할을 확인하지 못했습니다');
        await expect(page.locator('.volt-ai-login-link')).toHaveAttribute('href', '#join');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    test('상태를 못 불러오면 다시 시도 버튼으로 복구한다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        let fail = true;
        await page.route('**/api/ai/chat', (route) => route.request().method() !== 'GET' ? route.fallback() : fail ? route.abort() : route.fulfill({ json: CONFIG }));
        await gotoSection(page, '#ai');
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'offline');
        await expect(log(page)).toContainText('상태를 불러오지 못했습니다');
        fail = false;
        await page.locator('.volt-ai-retry').click();
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'ready');
        await expect(page.locator('#volt-ai-input')).toBeEnabled();
    });

    test('해설 모드와 자료 모드를 머리말과 답변 꼬리표로 구분한다', async ({ page }) => {
        await openAi(page, { config: { ...CONFIG, mode: 'assisted' }, answers: [ANSWER, { ...ANSWER, prose: PROSE, aiNote: PROSE, mode: 'assisted' }] });
        await expect(page.locator('#volt-ai-mode-text')).toContainText('AI가 짧은 설명을 덧붙입니다');
        await expect(log(page)).toContainText('Cloudflare AI로 전달');
        // 모델을 못 쓴 답: 자료만으로 그리고 '자료 답변'이라고 붙인다.
        await say(page, '커블랙 알려줘'); await idle(page);
        const first = page.locator('.volt-ai-message:not(.is-user)').first();
        await expect(first.locator('.volt-ai-mode-tag')).toHaveText('자료 답변');
        await expect(first.locator('.volt-ai-note')).toHaveCount(0);
        await expect(first.locator('.volt-ai-facts')).toBeVisible();
        // 해설이 있는 답: 블록 위에 '참고용' 표시와 함께 놓인다.
        await say(page, '다시'); await idle(page);
        const second = page.locator('.volt-ai-message:not(.is-user)').nth(1);
        await expect(second.locator('.volt-ai-mode-tag')).toHaveText('AI 해설 포함');
        await expect(second.locator('.volt-ai-note-label')).toHaveText('AI 해설 · 참고용');
        await expect(second.locator('.volt-ai-note-text')).toHaveText(PROSE);
        expect(await second.locator('.volt-ai-message-bubble > *').first().evaluate((node) => node.className)).toBe('volt-ai-note');
    });
});

test.describe('빈 화면과 예시', () => {
    test('주제 8개에 예시 3개씩 있고, 누르면 그 질문이 바로 전송된다', async ({ page }) => {
        const requests = await openAi(page);
        await expect(page.locator('.volt-ai-topic')).toHaveCount(8);
        await expect(page.locator('.volt-ai-topic-title')).toHaveText(['무역', '임무', '채광', '제작', '함선', '장비', '장소', '함대']);
        await expect(page.locator('.volt-ai-example')).toHaveCount(24);
        await page.locator('.volt-ai-topic', { hasText: '채광' }).locator('.volt-ai-example').first().click();
        await expect.poll(() => requests.length).toBe(1);
        expect(requests[0]).toMatchObject({ message: '퀀터늄 어디서 캐?', lang: 'ko', history: [], stream: true });
        expect(requests[0].state).toBeUndefined();
        await idle(page);
        await expect(page.locator('.volt-ai-empty')).toHaveCount(0);
        await expect(page.locator('.volt-ai-message.is-user .volt-ai-message-bubble')).toHaveText('퀀터늄 어디서 캐?');
    });
});

test.describe('답 그리기', () => {
    test('모든 블록·출처·자료 날짜를 서버 값 그대로 그린다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await openAi(page);
        await say(page, '커블랙 알려줘'); await idle(page);
        const answer = page.locator('.volt-ai-message:not(.is-user)').first();

        await expect(answer.locator('.volt-ai-facts .volt-ai-block-title')).toHaveText('드레이크 커틀러스 블랙');
        await expect(answer.locator('.volt-ai-fact')).toHaveCount(3);
        const missing = answer.locator('.volt-ai-fact.is-missing');
        await expect(missing.locator('dt')).toHaveText('보수');
        await expect(missing.locator('dd')).toContainText('게임 자료에 없음');
        await expect(missing.locator('dd small')).toHaveText('게임 안에서 계산됩니다');

        const table = answer.locator('.volt-ai-table-block');
        await expect(table.locator('thead th')).toHaveText(['상점', '위치', '가격', '보고 시각', '재고', '비고']);
        await expect(table.locator('tbody tr')).toHaveCount(2);
        await expect(table.locator('tbody tr').nth(1).locator('td').nth(4)).toHaveText('게임 자료에 없음');
        await expect(table.locator('.volt-ai-block-foot')).toHaveText('전체 14개 중 2개만 보여 줍니다.');

        const comparison = answer.locator('.volt-ai-comparison');
        await expect(comparison.locator('thead th')).toHaveText(['항목', '커틀러스 블랙', '프리랜서 맥스']);
        await expect(comparison.locator('td.is-best')).toHaveCount(1);
        await expect(comparison.locator('td.is-best')).toContainText('120 SCU');
        await expect(comparison.locator('td.is-best .volt-ai-best')).toHaveText('더 좋음');

        await expect(answer.locator('.volt-ai-steps-list li')).toHaveCount(2);
        await expect(answer.locator('.volt-ai-steps-list li').first()).toContainText('임무 2번');
        await expect(answer.locator('.volt-ai-list-items li')).toHaveCount(2);
        await expect(answer.locator('.volt-ai-list-link')).toHaveAttribute('href', '#missions?q=tsg');
        await expect(answer.locator('.volt-ai-block-note.is-missing')).toContainText('보수 금액: 게임 자료에 없음');
        await expect(answer.locator('.volt-ai-block-note.is-missing .volt-ai-block-note-label')).toHaveText('자료 없음');
        await expect(answer.locator('.volt-ai-block-note.is-warning')).toContainText('3일보다 오래된 시세');
        await expect(answer.locator('.volt-ai-block-note.is-info')).toContainText('이렇게 알아들었어요');

        // 바로가기는 같은 화면을 두 번 보여 주지 않는다 (links 블록과 응답의 links가 겹칠 때).
        await expect(answer.locator('.volt-ai-link-button')).toHaveText(['함선 DB에서 보기', '채광 화면에서 열기']);
        await expect(answer.locator('.volt-ai-link-button').nth(1)).toHaveAttribute('href', '#mining?m=quantainium');

        await expect(answer.locator('.volt-ai-source-card')).toHaveAttribute('href', '#ships');
        await expect(answer.locator('.volt-ai-source-card')).toContainText('VOLT 함선DB · 게임 파일 사양');
        await expect(answer.locator('.volt-ai-source-card')).toContainText('게임 버전 4.10.200.58746');
        await expect(answer.locator('.volt-ai-source-card')).toContainText('기준 2026. 11. 19.');
        await expect(answer.locator('.volt-ai-freshness')).toHaveClass(/is-stale/);
        await expect(answer.locator('.volt-ai-freshness')).toContainText('UEX 시세 · 기준 2026. 11. 10.');
        await expect(answer.locator('.volt-ai-freshness')).toContainText('오래된 자료');

        await expect(page.locator('#volt-ai-live')).toContainText('VOLT AI 답변: 드레이크 커틀러스 블랙');
        const audit = await new AxeBuilder({ page }).include('#ai').analyze();
        expect(audit.violations.map((violation) => `${violation.id}: ${violation.nodes.length}`)).toEqual([]);
        expect(errors).toEqual([]);
    });

    test('모르는 블록·잘못된 링크는 건너뛰고, 블록이 없으면 글 답변을 보여 준다', async ({ page }) => {
        await openAi(page, { answers: [
            { ...SIMPLE, blocks: [{ type: 'mystery', text: 'x' }, { type: 'links', items: [{ label: '나쁜 링크', hash: 'javascript:alert(1)' }, { label: '밖으로', hash: 'https://example.com' }] }, { type: 'list', items: [{ title: '<img src=x onerror=alert(1)>', hash: '//evil.example' }] }], answer: '글 답변' },
            { ...SIMPLE, blocks: [], answer: '블록 없는 글 답변' }
        ] });
        await say(page, '하나'); await idle(page);
        const first = page.locator('.volt-ai-message:not(.is-user)').first();
        await expect(first.locator('a')).toHaveCount(0);
        await expect(first.locator('img')).toHaveCount(0);
        await expect(first.locator('.volt-ai-list-items li strong')).toHaveText('<img src=x onerror=alert(1)>');
        await say(page, '둘'); await idle(page);
        await expect(page.locator('.volt-ai-message:not(.is-user)').nth(1).locator('.volt-ai-plain')).toHaveText('블록 없는 글 답변');
    });

    test('스트림 응답: 진행 문구 → 블록 먼저 → 해설이 붙은 최종 답', async ({ page }) => {
        const final = { ...ANSWER, prose: PROSE, aiNote: PROSE, mode: 'assisted' };
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        const sse = `event: status\ndata: ${JSON.stringify({ step: 'lookup' })}\n\nevent: blocks\ndata: ${JSON.stringify({ ...ANSWER, prose: null })}\n\nevent: done\ndata: ${JSON.stringify(final)}\n\n`;
        const requests = await openAi(page, { config: { ...CONFIG, mode: 'assisted' }, answers: [async () => { await gate; return { sse }; }] });
        await say(page, '커블랙 알려줘');
        await expect(page.locator('.volt-ai-message.is-pending .volt-ai-status')).toContainText('질문을 읽는 중');
        await expect(log(page)).toHaveAttribute('aria-busy', 'true');
        await expect(page.locator('#volt-ai-send')).toBeDisabled();
        await expect(page.locator('#volt-ai-new-chat')).toBeDisabled();
        release();
        await idle(page);
        expect(requests[0].stream).toBe(true);
        const answer = page.locator('.volt-ai-message:not(.is-user)').first();
        await expect(answer.locator('.volt-ai-note-text')).toHaveText(PROSE);
        await expect(answer.locator('.volt-ai-status')).toHaveCount(0);
        await expect(answer.locator('.volt-ai-facts')).toHaveCount(1);
        await expect(page.locator('.volt-ai-message')).toHaveCount(2);
    });

    test('스트림이 블록까지만 오고 끊기면 연결 오류와 다시 시도를 보여 준다', async ({ page }) => {
        const sse = `event: status\ndata: {"step":"lookup"}\n\nevent: error\ndata: ${JSON.stringify({ error: '요청 처리 중 문제가 발생했습니다.' })}\n\n`;
        await openAi(page, { answers: [{ sse }, { sse: 'event: status\ndata: {"step":"lookup"}\n\n' }, SIMPLE] });
        await say(page, '공지'); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toContainText('답을 만드는 중에 문제가 생겼습니다');
        await page.locator('.volt-ai-retry').click(); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toContainText('연결이 느리거나 끊겼습니다');
        await page.locator('.volt-ai-retry').click(); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toHaveCount(0);
        await expect(log(page)).toContainText('정비 공지');
    });
});

test.describe('대화', () => {
    test('이어 묻기: state 토큰과 앞선 질문을 함께 보내고, 새 대화에서 버린다', async ({ page }) => {
        const requests = await openAi(page, { answers: [ANSWER, SIMPLE, SIMPLE] });
        await say(page, '커블랙 알려줘'); await idle(page);
        const chips = page.locator('.volt-ai-suggestions .volt-ai-chip');
        await expect(chips).toHaveText(['그럼 그건 어디서 사?', '프리랜서 맥스랑 비교']);
        await chips.first().click();
        await expect.poll(() => requests.length).toBe(2);
        expect(requests[1]).toMatchObject({ message: '그럼 그건 어디서 사?', state: 'tok-1', history: ['커블랙 알려줘'] });
        await idle(page);
        // 지난 답의 이어 묻기 버튼은 치우고, 대화는 순서대로 쌓인다.
        await expect(page.locator('.volt-ai-suggestions')).toHaveCount(0);
        await expect(page.locator('.volt-ai-message')).toHaveCount(4);
        await expect(page.locator('.volt-ai-message.is-user .volt-ai-message-bubble')).toHaveText(['커블랙 알려줘', '그럼 그건 어디서 사?']);

        await page.locator('#volt-ai-new-chat').click();
        await expect(page.locator('.volt-ai-message')).toHaveCount(0);
        await expect(page.locator('.volt-ai-empty')).toBeVisible();
        await expect(page.locator('#volt-ai-input')).toBeFocused();
        await say(page, '최근 공지');
        await expect.poll(() => requests.length).toBe(3);
        expect(requests[2].history).toEqual([]);
        expect(requests[2].state).toBeUndefined();
    });

    test('앞선 질문은 최근 3개만 보낸다', async ({ page }) => {
        const requests = await openAi(page, { answers: [SIMPLE] });
        for (const text of ['하나', '둘', '셋', '넷', '다섯']) { await say(page, text); await idle(page); }
        expect(requests[4].history).toEqual(['둘', '셋', '넷']);
        expect(requests[4].state).toBe('tok-2');
    });

    test('한글 조합 중 Enter는 보내지 않고, 기다리는 동안 적은 글은 그대로 둔다', async ({ page }) => {
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        const requests = await openAi(page, { answers: [async () => { await gate; return SIMPLE; }, SIMPLE] });
        const input = page.locator('#volt-ai-input');
        await input.fill('화물 함선 추천');
        await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
        await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
        expect(requests).toHaveLength(0);
        await expect(input).toHaveValue('화물 함선 추천');
        await input.press('Shift+Enter');
        expect(requests).toHaveLength(0);
        await input.fill('화물 함선 추천');
        await input.press('Enter');
        await expect.poll(() => requests.length).toBe(1);
        await expect(input).toHaveValue('');
        await input.fill('그럼 2인');
        await input.press('Enter');
        await expect(input).toHaveValue('그럼 2인');
        expect(requests).toHaveLength(1);
        release();
        await idle(page);
        await input.press('Enter');
        await expect.poll(() => requests.length).toBe(2);
        expect(requests[1].history).toEqual(['화물 함선 추천']);
    });

    test('글자 수를 세고 500자에서 막는다', async ({ page }) => {
        await openAi(page);
        const input = page.locator('#volt-ai-input');
        const counter = page.locator('#volt-ai-counter');
        await expect(counter).toHaveText('0 / 500');
        await expect(input).toHaveAttribute('maxlength', '500');
        await input.fill('가'.repeat(460));
        await expect(counter).toHaveText('460 / 500');
        await expect(counter).toHaveClass(/is-near/);
        await input.fill('가'.repeat(520));
        await expect(counter).toHaveText('500 / 500');
        await expect(counter).toHaveClass(/is-full/);
    });
});

test.describe('오류', () => {
    test('하루 한도: 내일 다시 오라고 알리고 다시 시도 버튼은 없다', async ({ page }) => {
        const requests = await openAi(page, { answers: [SIMPLE, { status: 429, json: { error: '오늘 사용할 수 있는 질문 수를 모두 썼습니다. 내일 다시 이용해 주세요.' } }] });
        await say(page, '최근 공지'); await idle(page);
        await say(page, '금 시세'); await idle(page);
        const error = page.locator('.volt-ai-message.is-error');
        await expect(error).toContainText('오늘 쓸 수 있는 질문 수를 모두 썼습니다');
        await expect(error.locator('.volt-ai-retry')).toHaveCount(0);
        // 앞서 받은 답은 그대로 남고, 실패한 질문은 이어 묻기 기록에 넣지 않는다.
        await expect(log(page)).toContainText('정비 공지');
        await say(page, '다시'); await idle(page);
        expect(requests[2].history).toEqual(['최근 공지']);
        expect(requests[2].state).toBe('tok-2');
    });

    test('분당 제한과 서버 오류: 다시 시도하면 같은 질문을 한 번만 다시 보낸다', async ({ page }) => {
        const requests = await openAi(page, { answers: [{ status: 429, json: { error: '요청이 너무 잦습니다. 잠시 후 다시 시도하세요.' } }, { status: 500, json: { error: '요청 처리 중 문제가 발생했습니다.' } }, SIMPLE] });
        await say(page, '최근 공지'); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toContainText('질문이 너무 잦습니다');
        await page.locator('.volt-ai-retry').click(); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toContainText('답을 만드는 중에 문제가 생겼습니다');
        await page.locator('.volt-ai-retry').click(); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toHaveCount(0);
        await expect(page.locator('.volt-ai-message.is-user')).toHaveCount(1);
        await expect(page.locator('.volt-ai-message')).toHaveCount(2);
        await expect(log(page)).toContainText('정비 공지');
        expect(requests.map((request) => request.message)).toEqual(['최근 공지', '최근 공지', '최근 공지']);
    });

    test('연결 끊김: 안내와 다시 시도', async ({ page }) => {
        await openAi(page, { answers: ['abort', SIMPLE] });
        await say(page, '최근 공지'); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toContainText('연결이 느리거나 끊겼습니다');
        await expect(page.locator('#volt-ai-input')).toBeEnabled();
        await page.locator('.volt-ai-retry').click(); await idle(page);
        await expect(log(page)).toContainText('정비 공지');
    });

    test('로그인이 풀림(401)·역할 없음(403)·꺼짐(503)', async ({ page }) => {
        await openAi(page, { answers: [{ status: 503, json: { error: 'VOLT AI가 비활성화되어 있습니다.' } }, { status: 403, json: { error: 'Forbidden' } }] });
        await say(page, '하나'); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error').first()).toContainText('VOLT AI가 지금 꺼져 있습니다');
        await say(page, '둘'); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error').nth(1)).toContainText('멤버 역할이 필요합니다');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    test('401이면 로그인 링크를 보여 주고 입력을 잠근다', async ({ page }) => {
        await openAi(page, { answers: [{ status: 401, json: { error: 'Unauthorized' } }] });
        await say(page, '하나'); await idle(page);
        const error = page.locator('.volt-ai-message.is-error');
        await expect(error).toContainText('로그인이 풀렸습니다');
        await expect(error.locator('.volt-ai-login-link')).toHaveAttribute('href', '/auth/discord/login');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        await expect(page.locator('.volt-ai-message.is-user')).toHaveCount(1);
    });
});

test.describe('사이트 화면 바로가기', () => {
    test('답변에서 고른 함선과 장비의 상세 화면으로 바로 간다', async ({ page }) => {
        await openAi(page, { answers: [{ ...SIMPLE, links: [
            { label: '커틀러스 블랙 보기', hash: '#ships?id=cutlass-black' },
            { label: '아크라이트 보기', hash: '#gear?item=klwe_pistol_energy_01&view=weapon' }
        ] }] });
        await say(page, '자세히 보기'); await idle(page);
        await page.getByRole('link', { name: '커틀러스 블랙 보기' }).click();
        await expect(page.locator('.ship-reader-header')).toContainText(/커틀러스|Cutlass/i);
        await page.goBack();
        await page.getByRole('link', { name: '아크라이트 보기' }).click();
        await expect(page.locator('#gear-detail-title')).toHaveText(/아크라이트|Arclight/i);
    });

    test('바로가기로 다른 화면을 열고, 뒤로 가면 대화가 그대로 있다', async ({ page }) => {
        const requests = await openAi(page, { answers: [ANSWER, ANSWER, SIMPLE] });
        await say(page, '커블랙 알려줘'); await idle(page);
        await say(page, '한 번 더'); await idle(page);
        const link = page.locator('.volt-ai-link-button', { hasText: '채광 화면에서 열기' }).first();
        await link.scrollIntoViewIfNeeded();
        const before = await log(page).evaluate((node) => node.scrollTop);
        expect(before).toBeGreaterThan(0);

        await link.click();
        await expect(page).toHaveURL(/#mining\?m=quantainium$/);
        await expect(page.locator('#mining')).toHaveClass(/active/);
        await expect(page.locator('#ai')).not.toHaveClass(/active/);
        await expect(page.locator('#volt-ai-return')).toBeVisible();

        await page.goBack();
        await expect(page).toHaveURL(/#ai$/);
        await expect(page.locator('#ai')).toHaveClass(/active/);
        await expect(page.locator('#volt-ai-return')).toBeHidden();
        await expect(page.locator('.volt-ai-message')).toHaveCount(4);
        await expect.poll(() => log(page).evaluate((node) => node.scrollTop)).toBe(before);
        // 돌아온 뒤에도 이어 묻기 상태가 살아 있다.
        await say(page, '그럼 그건 어디서 사?');
        await expect.poll(() => requests.length).toBe(3);
        expect(requests[2]).toMatchObject({ state: 'tok-1', history: ['커블랙 알려줘', '한 번 더'] });
    });

    test('"대화로 돌아가기" 버튼으로도 돌아오고, 닫을 수 있다', async ({ page }) => {
        await openAi(page);
        await say(page, '커블랙 알려줘'); await idle(page);
        await page.locator('.volt-ai-source-card').click();
        await expect(page).toHaveURL(/#ships$/);
        const pill = page.locator('#volt-ai-return');
        await expect(pill.locator('a')).toHaveText('← VOLT AI 대화로 돌아가기');
        await pill.locator('a').click();
        await expect(page).toHaveURL(/#ai$/);
        await expect(pill).toBeHidden();
        await expect(page.locator('.volt-ai-message')).toHaveCount(2);

        await page.locator('.volt-ai-list-link').click();
        await expect(page).toHaveURL(/#missions\?q=tsg$/);
        await expect(pill).toBeVisible();
        await pill.locator('button').click();
        await expect(pill).toBeHidden();
        await page.goBack();
        await expect(page.locator('.volt-ai-message')).toHaveCount(2);
    });
});

test.describe('390px 휴대폰', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('넓은 표와 비교표도 항목 이름과 값을 화면 안에서 함께 보여 준다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await openAi(page);
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(await overflow()).toBeLessThanOrEqual(0);
        // 처음 열었을 때 입력창이 화면 안에 있다.
        const form = await page.locator('#volt-ai-form').boundingBox();
        expect(form.y + form.height).toBeLessThanOrEqual(844);

        await page.locator('.volt-ai-example').first().click(); await idle(page);
        expect(await overflow()).toBeLessThanOrEqual(0);
        const box = page.locator('.volt-ai-table-block .volt-ai-table-scroll');
        const size = await box.evaluate((node) => ({ scroll: node.scrollWidth, client: node.clientWidth, right: node.getBoundingClientRect().right }));
        expect(size.scroll).toBeLessThanOrEqual(size.client);
        expect(size.right).toBeLessThanOrEqual(390);
        const priceCell = box.getByRole('cell', { name: /2,116,500/ }).first();
        await expect(priceCell).toHaveAttribute('data-label', '가격');
        expect((await priceCell.boundingBox()).width).toBeLessThanOrEqual(size.client);
        expect(await page.evaluate(() => window.scrollX)).toBe(0);
        // 비교표(대상 2개)는 밀지 않고도 다 보인다.
        const comparison = await page.locator('.volt-ai-comparison .volt-ai-table-scroll').evaluate((node) => node.scrollWidth - node.clientWidth);
        expect(comparison).toBeLessThanOrEqual(0);

        // 손가락으로 누르는 것들은 44px 이상.
        for (const selector of ['#volt-ai-send', '#volt-ai-new-chat', '#volt-ai-input', '.volt-ai-chip', '.volt-ai-link-button']) {
            for (const target of await page.locator(selector).all()) {
                const rect = await target.boundingBox();
                expect(rect.height, selector).toBeGreaterThanOrEqual(44);
            }
        }
        await page.locator('#volt-ai-new-chat').click();
        for (const target of await page.locator('.volt-ai-example').all()) expect((await target.boundingBox()).height).toBeGreaterThanOrEqual(44);
        const after = await page.locator('#volt-ai-form').boundingBox();
        expect(after.y + after.height).toBeLessThanOrEqual(844);
        expect(errors).toEqual([]);
    });
});

test.describe('영어', () => {
    test('화면 글과 요청 언어가 영어로 바뀌고, 오류도 영어로 안내한다', async ({ page }) => {
        const requests = await openAi(page, { answers: [{ ...SIMPLE, answer: 'Recent notices: Maintenance', blocks: [{ type: 'list', title: 'Recent notices', items: [{ title: 'Maintenance' }] }], suggestions: ['Upcoming events'], freshness: { label: 'Fleet notices', at: '2026-11-10T00:00:00.000Z' } }, { status: 429, json: { error: '오늘 사용할 수 있는 질문 수를 모두 썼습니다. 내일 다시 이용해 주세요.' } }] });
        await page.evaluate(() => window.VOLT_I18N.setLang('en'));
        await expect(page.locator('#volt-ai-input')).toHaveAttribute('placeholder', 'Try: Where can I find Hadanite?');
        await expect(page.locator('#volt-ai-send')).toHaveText('Send');
        await expect(page.locator('#volt-ai-new-chat')).toHaveText('New chat');
        await expect(page.locator('.volt-ai-topic-title')).toHaveText(['Trade', 'Missions', 'Mining', 'Crafting', 'Ships', 'Gear', 'Places', 'Fleet']);
        await expect(page.locator('#volt-ai-mode-text')).toContainText('game data only');
        await page.locator('.volt-ai-topic', { hasText: 'Fleet' }).locator('.volt-ai-example').nth(1).click();
        await expect.poll(() => requests.length).toBe(1);
        expect(requests[0]).toMatchObject({ message: 'Recent notices', lang: 'en' });
        await idle(page);
        const answer = page.locator('.volt-ai-message:not(.is-user)').first();
        await expect(answer).toContainText('Maintenance');
        await expect(answer.locator('.volt-ai-mode-tag')).toHaveText('Data answer');
        await expect(answer.locator('.volt-ai-freshness')).toContainText('As of');
        await expect(answer.locator('.volt-ai-suggestions-title')).toHaveText('Ask next');
        await answer.locator('.volt-ai-chip').click(); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toContainText('You have used all of today’s questions');
        // 언어를 바꿔도 나눈 대화는 남는다.
        await page.evaluate(() => window.VOLT_I18N.setLang('ko'));
        await expect(page.locator('.volt-ai-message')).toHaveCount(4);
        await expect(page.locator('#volt-ai-send')).toHaveText('보내기');
    });
});

test.describe('CSP', () => {
    const STRICT_CSP = ["default-src 'self'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self' https://forms.gle", "img-src 'self' data: https:",
        "script-src 'self' https://static.cloudflareinsights.com", "style-src 'self'", "connect-src 'self' https://cloudflareinsights.com", "font-src 'self' data:", "object-src 'none'"].join('; ');

    test('강화 CSP에서 대화·스트림·바로가기·복귀가 위반 없이 동작한다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.route('**/*', async (route) => {
            if (route.request().resourceType() !== 'document') return route.fallback();
            const response = await route.fetch();
            await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': STRICT_CSP } });
        });
        await page.addInitScript(() => {
            window.__cspViolations = [];
            document.addEventListener('securitypolicyviolation', (event) => { window.__cspViolations.push(`${event.violatedDirective} ← ${event.blockedURI || 'inline'}`); });
        });
        const sse = `event: status\ndata: {"step":"lookup"}\n\nevent: done\ndata: ${JSON.stringify({ ...ANSWER, prose: PROSE, mode: 'assisted' })}\n\n`;
        await openAi(page, { answers: [{ sse }, ANSWER] });
        await say(page, '커블랙 알려줘'); await idle(page);
        await expect(page.locator('.volt-ai-note-text')).toHaveText(PROSE);
        await page.locator('.volt-ai-chip').first().click(); await idle(page);
        await page.locator('.volt-ai-source-card').first().click();
        await expect(page).toHaveURL(/#ships$/);
        await page.goBack();
        await expect(page.locator('.volt-ai-message')).toHaveCount(4);
        await page.locator('#volt-ai-new-chat').click();
        await expect(page.locator('.volt-ai-empty')).toBeVisible();
        expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
        expect(errors).toEqual([]);
    });
});
