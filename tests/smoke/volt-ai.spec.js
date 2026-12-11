const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// VOLT AI 화면 (응답 계약 v2, docs/volt-ai.md).
// 모델·백엔드는 전부 모킹한다. 화면은 /api/ai/chat 하나만 알고, 서버가 준 블록을 그리기만 한다.
// 여기서 고정하는 것: 상태 안내(비활성·비로그인·역할 없음·연결 실패·한도·오류), 블록 그리기,
// 이어 묻기(state 토큰), 사이트 화면 바로가기와 복귀, 함선 비교표 열기, 한글 조합, 휴대폰(360~390px), 영어, CSP.
// main 의 결정도 여기서 붙잡는다: 화면 파일은 처음 열 때 한 번만 받는다, 손님 안내 카드, '함대원 전용'·'베타' 배지와 메뉴 배지,
// AbortSignal.timeout 이 없는 브라우저(iOS 15.0~15.3), 아래에 붙는 띠(설치 안내·비교함·담기 띠)와 겹치지 않는 '대화로 돌아가기'.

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
        { type: 'links', items: [{ label: '함선DB에서 보기', hash: '#ships' }] }
    ],
    prose: null, aiNote: null,
    suggestions: ['그럼 그건 어디서 사?', '프리랜서 맥스랑 비교'],
    links: [{ label: '채광 화면에서 열기', hash: '#mining?m=quantainium' }, { label: '함선DB에서 보기', hash: '#ships' }],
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
// main.js 가 getAuth() 로 함대원 여부(fleetMember)를 넘겨주면 /auth/me 는 한 번이다.
// 넘겨주지 않는 동안에는 AI 화면이 역할 이름으로 짐작하지 않고 한 번 더 묻는다(로그인한 계정만).
const expectedAuthCalls = (page) => page.evaluate(() => (typeof window.VOLT_APP.getAuth().fleetMember === 'boolean' ? 1 : 2));

// 이벤트 스트림을 시험에서 한 조각씩 흘려보낸다(page.route 는 본문을 한 번에만 줄 수 있다).
// window.__aiStream.send(name, data) · close() · fail() 로 조종하고, 화면이 요청을 끊으면 aborted 가 된다.
async function streamChat(page) {
    await page.addInitScript(() => {
        const original = window.fetch;
        window.__aiStream = { requests: [], aborted: 0 };
        window.fetch = (input, init = {}) => {
            const url = typeof input === 'string' ? input : input.url;
            if (init.method !== 'POST' || !String(url).endsWith('/api/ai/chat')) return original(input, init);
            const control = window.__aiStream;
            control.requests.push(JSON.parse(init.body));
            const encoder = new TextEncoder();
            return new Promise((resolve, reject) => {
                const stream = new ReadableStream({ start(controller) {
                    control.send = (name, data) => controller.enqueue(encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`));
                    control.close = () => controller.close();
                    control.fail = () => controller.error(new TypeError('network error'));
                    init.signal?.addEventListener('abort', () => {
                        control.aborted += 1;
                        const error = new DOMException('Aborted', 'AbortError');
                        try { controller.error(error); } catch (_error) { /* already closed */ }
                        reject(error);
                    });
                } });
                resolve(new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } }));
            });
        };
    });
}
const stream = (page, method, ...args) => page.evaluate(([name, list]) => window.__aiStream[name](...list), [method, args]);
const idle = (page) => expect(log(page)).toHaveAttribute('aria-busy', 'false');

test.describe('상태 안내', () => {
    test('비활성: 화면 · 메뉴 배지 모두 "준비 중"이고 입력을 잠근다', async ({ page }) => {
        await openAi(page, { config: { ...CONFIG, enabled: false } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'off');
        await expect(log(page)).toContainText('VOLT AI는 준비 중입니다');
        await expect(page.locator('.volt-ai-status-badge')).toHaveText('준비 중');
        await expect(page.locator('#volt-ai-badge')).toHaveText('준비 중');
        await expect(page.locator('a[href="#ai"] .nav-soon-tag').first()).toHaveText('준비 중');
        await expect(page.locator('#ai .section-header p')).toHaveText('VOLT 전용 AI 어시스턴트를 준비하고 있습니다. 곧 만나보실 수 있습니다.');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        await expect(page.locator('#volt-ai-send')).toBeDisabled();
        await expect(page.locator('.volt-ai-example')).toHaveCount(0);
        // 쓸 수 없는 화면에는 대화 머리('새 대화')와 입력 도움말을 두지 않는다.
        await expect(page.locator('.volt-ai-chat-header')).toBeHidden();
        await expect(page.locator('.volt-ai-input-meta')).toBeHidden();
    });

    test('비로그인: 함대원 전용 안내 카드와 로그인 단추 (2026-12-03 결정)', async ({ page }) => {
        await openAi(page, { auth: { loggedIn: false } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'loggedOut');
        await expect(page.locator('.volt-ai-status-badge')).toHaveText('함대원 전용');
        await expect(page.locator('#volt-ai-badge')).toHaveText('함대원 전용');
        // 손님에게는 메뉴 배지도 '함대원 전용'이다(2026-12-11).
        await expect(page.locator('a[href="#ai"] .nav-soon-tag').first()).toHaveText('함대원 전용');
        const card = log(page).locator('.volt-ai-guest');
        await expect(card.locator('.volt-ai-guest-title')).toHaveText('VOLT AI가 하는 일');
        await expect(card.locator('.volt-ai-guest-notice')).toHaveText('함대원 전용 기능입니다. Discord로 로그인하면 바로 쓸 수 있습니다.');
        await expect(card.locator('.volt-ai-login-link')).toHaveAttribute('href', '/auth/discord/login');
        await expect(card.locator('.volt-ai-login-link')).toHaveClass(/btn-primary/);
        await expect(card.locator('.volt-ai-join-link')).toHaveAttribute('href', '#join');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        await expect(page.locator('#volt-ai-input')).toHaveAttribute('placeholder', '로그인 후 이용하세요');
        await expect(page.locator('.volt-ai-message, .volt-ai-example')).toHaveCount(0);
    });

    test('로그인했지만 역할 없음: 함대원 역할이 없다고 알리고 가입 안내를 먼저 보여 준다', async ({ page }) => {
        await openAi(page, { auth: { loggedIn: true, roles: [] } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'nonMember');
        await expect(log(page)).toContainText('함대원 역할이 아직 없습니다');
        await expect(page.locator('.volt-ai-login-link')).toHaveCount(0);
        await expect(page.locator('.volt-ai-join-link')).toHaveAttribute('href', '#join');
        await expect(page.locator('.volt-ai-join-link')).toHaveClass(/btn-primary/);
        await expect(page.locator('#volt-ai-send')).toHaveAttribute('title', '함대원만 사용할 수 있습니다');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    // 확인된 결함 1: 함대원인지는 서버의 features.fleetMember 로만 정한다. 다른 Discord 역할이 있어도 함대원이 아니다.
    test('다른 Discord 역할만 있는 계정은 함대원이 아니다: 대화 대신 가입 안내를 보여 준다', async ({ page }) => {
        const requests = await openAi(page, { auth: { loggedIn: true, roles: ['커뮤니티 멤버', '손님'], fleetMember: false } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'nonMember');
        await expect(log(page)).toContainText('함대원 역할이 아직 없습니다');
        await expect(page.locator('.volt-ai-join-link')).toHaveAttribute('href', '#join');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        await expect(page.locator('.volt-ai-example')).toHaveCount(0);
        expect(requests).toHaveLength(0);
    });

    test('함대원 역할이 있으면 표시용 역할 이름이 비어 있어도 쓸 수 있다', async ({ page }) => {
        await openAi(page, { auth: { loggedIn: true, roles: [], fleetMember: true } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'ready');
        await expect(page.locator('#volt-ai-input')).toBeEnabled();
    });

    test('서버가 함대원 여부를 주지 않으면 함대원으로 짐작하지 않는다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await page.route(/\/auth\/me(?:\?.*)?$/, (route) => route.fulfill({ json: { logged_in: true, user: { sub: 'old-server', username: 'old', display_name: '옛 응답', avatar_url: '', roles: ['member'] }, features: { communityTools: true, helperTools: true } } }));
        await mockConfig(page);
        await gotoSection(page, '#ai');
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'nonMember');
    });

    test('함대원: 화면 · 메뉴 배지 모두 "베타"이고 잠금 풍선말이 없다', async ({ page }) => {
        await openAi(page);
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'ready');
        await expect(page.locator('.volt-ai-status-badge')).toHaveText('베타');
        await expect(page.locator('#volt-ai-badge')).toHaveText('베타');
        await expect(page.locator('a[href="#ai"] .nav-soon-tag').first()).toHaveText('베타');
        await expect(page.locator('#ai .section-header p')).toHaveText('함선·장비·임무·채광·제작·무역을 게임 자료에서 찾아 답합니다.');
        await expect(page.locator('#volt-ai-send')).not.toHaveAttribute('title', /.+/);
        await expect(page.locator('#ai .volt-ai-guest')).toHaveCount(0);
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
        await expect(answer.locator('.volt-ai-link-button')).toHaveText(['함선DB에서 보기', '채광 화면에서 열기']);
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
        const requests = await openAi(page, { answers: [SIMPLE, { status: 429, json: { error: '오늘 사용할 수 있는 질문 수를 모두 썼습니다. 내일 다시 이용해 주세요.', code: 'user-daily' } }] });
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

    test('사이트 전체 한도(code: daily): 본인 질문 수를 다 썼다고 말하지 않는다', async ({ page }) => {
        await openAi(page, { answers: [{ status: 429, json: { error: 'AI 사용 한도에 도달했습니다. 나중에 다시 이용해 주세요.', code: 'daily' } }] });
        await say(page, '금 시세'); await idle(page);
        const error = page.locator('.volt-ai-message.is-error');
        await expect(error).toContainText('사용 한도에 도달했습니다');
        await expect(error).not.toContainText('오늘 쓸 수 있는 질문 수를 모두 썼습니다');
        await expect(error.locator('.volt-ai-retry')).toHaveCount(0);
    });

    test('분당 제한과 서버 오류: 다시 시도하면 같은 질문을 한 번만 다시 보낸다', async ({ page }) => {
        const requests = await openAi(page, { answers: [{ status: 429, json: { error: '요청이 너무 잦습니다. 잠시 후 다시 시도하세요.', code: 'rate' } }, { status: 500, json: { error: '요청 처리 중 문제가 발생했습니다.' } }, SIMPLE] });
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
        await expect(page.locator('.volt-ai-message.is-error').nth(1)).toContainText('함대원 역할이 필요합니다');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    // 확인된 결함 23: 로그인·역할을 잠시 확인하지 못한 503 은 '꺼져 있다'가 아니다. 다시 시도할 수 있어야 한다.
    test('확인 실패(503): "꺼져 있다"가 아니라 잠시 뒤 다시 시도하라고 알리고, 다시 시도하면 답한다', async ({ page }) => {
        const requests = await openAi(page, { answers: [{ status: 503, json: { error: '인증 상태를 확인할 수 없습니다. 잠시 후 다시 시도하세요.' } }, SIMPLE] });
        await say(page, '최근 공지'); await idle(page);
        const error = page.locator('.volt-ai-message.is-error');
        await expect(error).toContainText('로그인 상태를 지금 확인하지 못했습니다');
        await expect(error).not.toContainText('꺼져 있습니다');
        await expect(error.locator('.volt-ai-notices-link')).toHaveCount(0);
        await expect(page.locator('#volt-ai-input')).toBeEnabled();
        await error.locator('.volt-ai-retry').click(); await idle(page);
        await expect(page.locator('.volt-ai-message.is-error')).toHaveCount(0);
        await expect(log(page)).toContainText('정비 공지');
        expect(requests.map((request) => request.message)).toEqual(['최근 공지', '최근 공지']);
    });

    test('본문이 없는 503(앞단 오류)도 다시 시도할 수 있고, code: off 는 꺼짐 안내와 공지 링크다', async ({ page }) => {
        await openAi(page);
        await page.route('**/api/ai/chat', (route) => {
            if (route.request().method() !== 'POST') return route.fallback();
            return route.request().postDataJSON().message === '하나'
                ? route.fulfill({ status: 503, contentType: 'text/html', body: '<h1>503</h1>' })
                : route.fulfill({ status: 503, json: { error: 'Service off', code: 'off' } });
        });
        await say(page, '하나'); await idle(page);
        const first = page.locator('.volt-ai-message.is-error').first();
        await expect(first).toContainText('로그인 상태를 지금 확인하지 못했습니다');
        await expect(first.locator('.volt-ai-retry')).toHaveCount(1);
        await say(page, '둘'); await idle(page);
        const second = page.locator('.volt-ai-message.is-error').nth(1);
        await expect(second).toContainText('VOLT AI가 지금 꺼져 있습니다');
        await expect(second.locator('.volt-ai-retry')).toHaveCount(0);
        await expect(second.locator('.volt-ai-notices-link')).toHaveAttribute('href', '#notices');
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
            { label: '커틀러스 블랙 보기', hash: '#ships?ship=cutlass-black' },
            { label: '아크라이트 보기', hash: '#gear?item=klwe_pistol_energy_01&view=weapon' }
        ] }] });
        await say(page, '자세히 보기'); await idle(page);
        await page.getByRole('link', { name: '커틀러스 블랙 보기' }).click();
        await expect(page).toHaveURL(/#ships\?ship=cutlass-black$/);
        await expect(page.locator('.ship-reader-header')).toContainText(/커틀러스|Cutlass/i);
        // 뒤로 가기 한 번은 함선 상세 창을 닫고(main 의 겹침 창 규칙), 한 번 더 가면 대화로 돌아온다.
        await page.goBack();
        await expect(page.locator('.ship-reader-header')).toHaveCount(0);
        await expect(page.locator('#ships')).toHaveClass(/active/);
        await page.goBack();
        await expect(page.locator('#ai')).toHaveClass(/active/);
        await expect(page.locator('.volt-ai-message')).toHaveCount(2);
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

for (const [width, height] of [[360, 740], [375, 812], [390, 844]]) {
    test.describe(`${width}px 휴대폰`, () => {
        test.use({ viewport: { width, height } });

        test('대화 머리와 "새 대화"가 보이고, 넓은 표와 비교표도 항목 이름과 값을 화면 안에서 함께 보여 준다', async ({ page }) => {
            const errors = trackConsoleErrors(page);
            await openAi(page);
            const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(await overflow()).toBeLessThanOrEqual(0);
            // 대화 머리(VOLT AI · 배지 · 상태 글 · 새 대화)가 첫 화면에 보인다. 큰 화면 제목은 화면 낭독기용으로만 남는다.
            const header = page.locator('.volt-ai-chat-header');
            await expect(header).toBeVisible();
            await expect(header.locator('.volt-ai-chat-title')).toBeVisible();
            await expect(header.locator('#volt-ai-badge')).toBeVisible();
            await expect(page.locator('#volt-ai-mode-text')).toBeVisible();
            await expect(page.locator('#volt-ai-new-chat')).toBeInViewport({ ratio: 1 });
            expect((await page.locator('#ai .section-header').boundingBox()).height).toBeLessThanOrEqual(1);
            const headerBox = await header.boundingBox();
            expect(headerBox.x).toBeGreaterThanOrEqual(0);
            expect(headerBox.x + headerBox.width).toBeLessThanOrEqual(width);
            // 처음 열었을 때 입력창이 화면 안에 있다.
            const form = await page.locator('#volt-ai-form').boundingBox();
            expect(form.y + form.height).toBeLessThanOrEqual(height);

            await page.locator('.volt-ai-example').first().click(); await idle(page);
            expect(await overflow()).toBeLessThanOrEqual(0);
            const box = page.locator('.volt-ai-table-block .volt-ai-table-scroll');
            const size = await box.evaluate((node) => ({ scroll: node.scrollWidth, client: node.clientWidth, right: node.getBoundingClientRect().right }));
            expect(size.scroll).toBeLessThanOrEqual(size.client);
            expect(size.right).toBeLessThanOrEqual(width);
            const priceCell = box.getByRole('cell', { name: /2,116,500/ }).first();
            await expect(priceCell).toHaveAttribute('data-label', '가격');
            expect((await priceCell.boundingBox()).width).toBeLessThanOrEqual(size.client);
            expect(await page.evaluate(() => window.scrollX)).toBe(0);
            // 비교표(대상 2개)는 밀지 않고도 다 보인다.
            const comparison = await page.locator('.volt-ai-comparison .volt-ai-table-scroll').evaluate((node) => node.scrollWidth - node.clientWidth);
            expect(comparison).toBeLessThanOrEqual(0);

            // 손가락으로 누르는 것들은 44px 이상이고, 대화 머리는 답이 쌓여도 그대로 보인다.
            for (const selector of ['#volt-ai-send', '#volt-ai-new-chat', '#volt-ai-input', '.volt-ai-chip', '.volt-ai-link-button']) {
                for (const target of await page.locator(selector).all()) {
                    const rect = await target.boundingBox();
                    expect(rect.height, selector).toBeGreaterThanOrEqual(44);
                    expect(rect.x + rect.width, selector).toBeLessThanOrEqual(width);
                }
            }
            await expect(page.locator('#volt-ai-new-chat')).toBeInViewport({ ratio: 1 });
            await page.locator('#volt-ai-new-chat').click();
            for (const target of await page.locator('.volt-ai-example').all()) expect((await target.boundingBox()).height).toBeGreaterThanOrEqual(44);
            const after = await page.locator('#volt-ai-form').boundingBox();
            expect(after.y + after.height).toBeLessThanOrEqual(height);
            expect(errors).toEqual([]);
        });

        test('설치 안내가 떠 있어도 입력 칸과 보내기 단추가 그 아래에 깔리지 않는다', async ({ page }) => {
            await openAi(page);
            await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })));
            const prompt = page.locator('#pwa-install-prompt');
            await expect(prompt).toBeVisible();
            await expect.poll(async () => {
                const hint = await prompt.boundingBox();
                const form = await page.locator('#volt-ai-form').boundingBox();
                return form.y + form.height <= hint.y;
            }).toBe(true);
        });
    });
}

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

test.describe('함선 비교표 열기 (main 의 compareIds / compareChoices)', () => {
    const COMPARE = { ...ANSWER, intent: 'compare', suggestions: [], compareIds: ['ares-ion', 'ares-inferno', 'f8c-lightning'] };

    for (const width of [390, 3440]) {
        test(`새 블록 답 아래의 "함선 비교표 열기"가 고른 함선의 기본 장착 비교를 연다 (${width}px)`, async ({ page }) => {
            await page.setViewportSize({ width, height: width === 390 ? 844 : 1440 });
            await openAi(page, { answers: [COMPARE] });
            await say(page, '라이트닝 vs 인페르노 vs 이온'); await idle(page);
            const answer = page.locator('.volt-ai-message:not(.is-user)').first();
            // 블록(비교 블록 포함)과 비교표 단추가 한 답 안에 함께 있다.
            await expect(answer.locator('.volt-ai-comparison')).toBeVisible();
            const open = answer.getByRole('button', { name: '함선 비교표 열기' });
            await expect(open).toHaveClass(/btn-secondary/);
            expect((await open.boundingBox()).height).toBeGreaterThanOrEqual(44);
            await open.click();
            const stock = page.locator('[data-stock-comparison]');
            await expect(stock.getByText('조종사 지속 DPS')).toBeVisible();
            await expect(stock.locator('thead').first()).toContainText('라이트닝');
            await expect(stock.locator('thead').first()).toContainText('인페르노');
            await expect(stock.locator('thead').first()).toContainText('이온');
            const frame = await stock.boundingBox();
            expect(frame.x).toBeGreaterThanOrEqual(0);
            expect(frame.x + frame.width).toBeLessThanOrEqual(width);
        });
    }

    test('후보를 하나 더 골라야 하는 답은 고르는 칸을 보여 주고, 고르면 비교표를 연다', async ({ page }) => {
        await openAi(page, { answers: [{ ...SIMPLE, answer: '어느 F7C 호넷과 비교할까요?', blocks: [], compareIds: ['f8c-lightning'], compareChoices: ['f7c-hornet-mk-ii', 'f7c-m-super-hornet-mk-ii'] }] });
        await page.evaluate(() => { window.__compareOpened = []; const open = window.VOLT_TOOLS.open; window.VOLT_TOOLS.open = (action, ids) => { if (action === 'compare-ships') window.__compareOpened.push(ids); else open(action, ids); }; });
        await say(page, '라이트닝이랑 호넷 비교'); await idle(page);
        const answer = page.locator('.volt-ai-message:not(.is-user)').first();
        // 확인된 결함 27: 고르는 것만으로는 화면이 넘어가지 않는다. 여는 것은 단추다.
        const open = answer.getByRole('button', { name: '함선 비교표 열기' });
        await expect(open).toBeDisabled();
        const choice = answer.getByRole('combobox', { name: '비교할 기종 선택' });
        await expect(choice.locator('option')).toHaveText(['비교할 기종 선택', 'F7C HORNET MK II', 'F7C M SUPER HORNET MK II']);
        // 자판: 화살표 키로 후보를 훑어도 아무 데도 가지 않는다.
        await choice.focus();
        await page.keyboard.press('ArrowDown');
        await expect(choice).toHaveValue('f7c-hornet-mk-ii');
        await page.keyboard.press('ArrowDown');
        await expect(choice).toHaveValue('f7c-m-super-hornet-mk-ii');
        expect(await page.evaluate(() => window.__compareOpened)).toEqual([]);
        await expect(page).toHaveURL(/#ai$/);
        await choice.selectOption('f7c-hornet-mk-ii');
        expect(await page.evaluate(() => window.__compareOpened)).toEqual([]);
        await expect(open).toBeEnabled();
        await open.click();
        expect(await page.evaluate(() => window.__compareOpened)).toEqual([['f8c-lightning', 'f7c-hornet-mk-ii']]);
        // 같은 후보를 다시 열 수 있다(돌아온 뒤에도).
        await open.click();
        expect(await page.evaluate(() => window.__compareOpened)).toHaveLength(2);
        // 고르지 않은 상태로 되돌리면 단추가 다시 잠긴다.
        await choice.selectOption('');
        await expect(open).toBeDisabled();
        // 휴대폰 폭에서도 두 칸이 화면 안에 있고 손가락으로 누를 수 있는 크기다.
        await page.setViewportSize({ width: 360, height: 780 });
        for (const control of [choice, open]) {
            const box = await control.boundingBox();
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(box.x + box.width).toBeLessThanOrEqual(360);
        }
    });

    test('함선 id 가 아닌 값은 버리고, 함선이 하나뿐이면 단추를 만들지 않는다', async ({ page }) => {
        await openAi(page, { answers: [{ ...SIMPLE, compareIds: ['ares-ion', 'javascript:alert(1)', { id: 'x' }] }] });
        await say(page, '비교'); await idle(page);
        await expect(page.locator('.volt-ai-compare')).toHaveCount(0);
    });
});

test.describe('"대화로 돌아가기"가 아래에 붙는 띠와 겹치지 않는다', () => {
    const ARCLIGHT = 'klwe_pistol_energy_01';
    const ARCLIGHT_BASE = '0ff9144c-970d-4861-ae27-b27ee3c969a9';
    const GO = { ...SIMPLE, links: [{ label: '개인 장비 열기', hash: `#gear?item=${ARCLIGHT}&view=weapon` }, { label: '함선DB 열기', hash: '#ships' }] };
    // 두 상자가 만나면 true (1px 여유).
    const overlaps = (page, selector) => page.evaluate((target) => {
        const pill = document.getElementById('volt-ai-return').getBoundingClientRect();
        const other = document.querySelector(target)?.getBoundingClientRect();
        if (!other || !other.width || !pill.width) return null;
        return !(pill.right <= other.left + 1 || pill.left >= other.right - 1 || pill.bottom <= other.top + 1 || pill.top >= other.bottom - 1);
    }, selector);
    const inside = async (page, width, height) => {
        const box = await page.locator('#volt-ai-return').boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        expect(box.height).toBeGreaterThanOrEqual(44);
    };
    const showInstallHint = async (page) => {
        await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })));
        await expect(page.locator('#pwa-install-prompt')).toBeVisible();
    };

    for (const [width, height] of [[360, 740], [375, 812], [390, 844], [1280, 800]]) {
        test(`${width}px: 개인 장비 담기 띠 · 설치 안내`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {}, byName: [] } }));
            await openAi(page, { answers: [GO] });
            await say(page, '아크라이트'); await idle(page);
            await page.getByRole('link', { name: '개인 장비 열기' }).click();
            await expect(page.locator('#gear')).toHaveClass(/active/);
            const pill = page.locator('#volt-ai-return');
            await expect(pill).toBeVisible();
            await inside(page, width, height);
            await page.locator(`[data-gear-add="${ARCLIGHT_BASE}"]`).click();
            await expect(page.locator('.gear-cartbar')).toBeInViewport();
            await expect.poll(() => overlaps(page, '.gear-cartbar')).toBe(false);
            expect(await overlaps(page, '#scroll-to-top.visible')).not.toBe(true);
            await showInstallHint(page);
            await expect.poll(() => overlaps(page, '#pwa-install-prompt')).toBe(false);
            expect(await overlaps(page, '.gear-cartbar')).toBe(false);
            await inside(page, width, height);
            // 알약은 여전히 눌러서 대화로 돌아갈 수 있다.
            await pill.locator('a').click();
            await expect(page).toHaveURL(/#ai$/);
            await expect(pill).toBeHidden();
            await expect(page.locator('.volt-ai-message')).toHaveCount(2);
        });

        test(`${width}px: 함선DB 비교함 · 설치 안내`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await openAi(page, { answers: [GO] });
            await say(page, '함선'); await idle(page);
            await page.getByRole('link', { name: '함선DB 열기' }).click();
            await expect(page.locator('#ships')).toHaveClass(/active/);
            const pill = page.locator('#volt-ai-return');
            await expect(pill).toBeVisible();
            await page.locator('#ships-grid [data-ship-id] [data-compare-ship-id]').first().click();
            await expect(page.locator('#ship-compare-bar')).toBeInViewport();
            await expect.poll(() => overlaps(page, '#ship-compare-bar')).toBe(false);
            await inside(page, width, height);
            await showInstallHint(page);
            await expect.poll(() => overlaps(page, '#pwa-install-prompt')).toBe(false);
            expect(await overlaps(page, '#ship-compare-bar')).toBe(false);
            await inside(page, width, height);
        });
    }
});

test.describe('main 의 틀 위에서', () => {
    test('화면 파일은 AI 화면을 처음 열 때 한 번만 받고, 로그인 상태를 두 번 묻지 않는다', async ({ page }) => {
        const scripts = []; let authCalls = 0;
        page.on('request', (request) => {
            const url = new URL(request.url());
            if (request.resourceType() === 'script' && url.pathname === '/js/volt-ai.js') scripts.push(url.pathname);
            if (url.pathname === '/auth/me') authCalls += 1;
        });
        await mockApi(page, { loggedIn: true });
        await mockConfig(page);
        await mockChat(page, [SIMPLE]);
        await gotoSection(page, '');
        expect(scripts).toEqual([]);
        expect(await page.locator('script[src*="volt-ai"]').count()).toBe(0);
        await page.locator('.nav-link[href="#ai"]').click();
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'ready');
        await page.evaluate(() => { window.location.hash = '#about'; });
        await expect(page.locator('#about')).toHaveClass(/active/);
        await page.goBack();
        await expect(page.locator('#ai')).toHaveClass(/active/);
        expect(scripts).toEqual(['/js/volt-ai.js']);
        await expect(page.locator('#volt-ai-return')).toHaveCount(1);
        expect(authCalls).toBe(await expectedAuthCalls(page));
    });

    test('주소로 바로 들어와도 로그인 상태는 한 번만 묻는다', async ({ page }) => {
        let authCalls = 0;
        page.on('request', (request) => { if (new URL(request.url()).pathname === '/auth/me') authCalls += 1; });
        await openAi(page);
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'ready');
        expect(authCalls).toBe(await expectedAuthCalls(page));
    });

    test('로그인하지 않은 방문자는 main.js 가 물은 값만 쓴다 (한 번)', async ({ page }) => {
        let authCalls = 0;
        page.on('request', (request) => { if (new URL(request.url()).pathname === '/auth/me') authCalls += 1; });
        await openAi(page, { auth: { loggedIn: false } });
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'loggedOut');
        expect(authCalls).toBe(1);
    });

    test('AbortSignal.timeout 이 없는 브라우저(iOS 15.0~15.3)에서도 상태 확인과 대화가 된다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.addInitScript(() => { delete AbortSignal.timeout; });
        await openAi(page, { answers: [SIMPLE] });
        expect(await page.evaluate(() => typeof AbortSignal.timeout)).toBe('undefined');
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'ready');
        await say(page, '최근 공지'); await idle(page);
        await expect(log(page)).toContainText('정비 공지');
        expect(errors).toEqual([]);
    });

    test('넓은 화면: 화면 제목 아래에 대화 머리가 상태 글과 "새 대화"만 두고, 답의 단추는 공용 단추 모양이다', async ({ page }) => {
        await openAi(page);
        await expect(page.locator('#ai .section-header h2')).toBeVisible();
        await expect(page.locator('.volt-ai-chat-header')).toBeVisible();
        expect((await page.locator('.volt-ai-chat-title').boundingBox()).height).toBeLessThanOrEqual(1); // 화면 낭독기용으로만 남는다(제목 순서 h2 → h3 → h4)
        await expect(page.locator('#volt-ai-new-chat')).toHaveClass(/btn-secondary/);
        const form = await page.locator('#volt-ai-form').boundingBox();
        expect(form.y + form.height).toBeLessThanOrEqual(800);
        await say(page, '커블랙 알려줘'); await idle(page);
        for (const selector of ['.volt-ai-link-button', '.volt-ai-chip']) await expect(page.locator(selector).first()).toHaveClass(/btn btn-secondary/);
        // 공용 단추와 같은 면 · 테두리 · 모서리를 쓴다(자체 색을 두지 않는다).
        const look = (selector) => page.locator(selector).first().evaluate((node) => { const style = getComputedStyle(node); return [style.backgroundColor, style.borderTopColor, style.borderTopLeftRadius, style.color].join('|'); });
        const shared = await look('#volt-ai-new-chat');
        expect(await look('.volt-ai-link-button')).toBe(shared);
        expect(await look('.volt-ai-chip')).toBe(shared);
    });

    test('다른 화면에서 가져온 선택: "선택 해제"는 공용 단추이고 숫자와 단위 사이에서 줄이 바뀌지 않는다', async ({ page }) => {
        await openAi(page);
        await page.evaluate(() => window.VOLT_AI.openContext({ kind: 'journey', origin: 'trade', shipId: 'avenger-titan', cargoScu: 7, budget: 1500000, quantity: 1200, loadout: null, crafts: [] }, 'Avenger Titan'));
        const context = page.locator('#volt-ai-context');
        await expect(context.locator('.volt-ai-context-heading button')).toHaveClass(/btn-secondary/);
        expect(await context.locator('.volt-ai-context-heading span').evaluate((node) => node.textContent)).toBe('연결된 계획 · 운송 입력 7\u00a0SCU');
        expect(await context.locator('p').nth(1).evaluate((node) => node.textContent)).toBe('1,500,000\u00a0aUEC · 1,200\u00a0SCU');
        await expect(page.locator('#volt-ai-input')).toHaveValue('현재 계획의 선택 조건과 다음 단계를 검토해 줘');
    });
});

// 독립 검토에서 확인된 화면 결함(review-confirmed 21~28)을 붙잡는다.
test.describe('확인된 화면 결함', () => {
    const BLOCKS = { ...ANSWER, prose: null, aiNote: null, mode: 'assisted' };
    const DONE = { ...BLOCKS, prose: PROSE, aiNote: PROSE };
    const answerOf = (page, position = 0) => page.locator('.volt-ai-message:not(.is-user)').nth(position);

    // 21: 자료 답(blocks)을 이미 보여 준 뒤에 연결이 끊겨도 그 답을 지우지 않는다.
    for (const [name, end] of [['스트림이 done 없이 닫힘', 'close'], ['연결이 끊김', 'fail']]) {
        test(`21 · 자료 답을 보여 준 뒤 ${name}: 답은 남고 설명만 빠졌다고 알린다`, async ({ page }) => {
            await streamChat(page);
            await openAi(page, { config: { ...CONFIG, mode: 'assisted' } });
            await say(page, '커블랙 알려줘');
            await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(1);
            await stream(page, 'send', 'status', { step: 'lookup' });
            await stream(page, 'send', 'blocks', BLOCKS);
            const answer = answerOf(page);
            await expect(answer.locator('.volt-ai-status')).toContainText('AI가 설명을 쓰는 중');
            await expect(answer.locator('.volt-ai-facts')).toBeVisible();
            await stream(page, end);
            await idle(page);
            await expect(answer).not.toHaveClass(/is-error/);
            await expect(answer.locator('.volt-ai-facts')).toBeVisible();
            await expect(answer.locator('.volt-ai-table-block')).toBeVisible();
            await expect(answer.locator('.volt-ai-sources')).toContainText('게임 버전 4.10.200.58746');
            await expect(answer.locator('.volt-ai-status')).toHaveCount(0);
            await expect(answer.locator('.volt-ai-prose-missed')).toHaveText('연결이 끊겨 AI 설명은 받지 못했습니다. 아래 자료는 그대로입니다.');
            await expect(answer.locator('.volt-ai-note')).toHaveCount(0);
            await expect(answer.locator('.volt-ai-mode-tag')).toHaveText('자료 답변');
            // 다시 보내게 하지 않는다(하루 질문 수를 한 번 더 쓴다). 이어 묻기는 그대로 된다.
            await expect(page.locator('.volt-ai-retry')).toHaveCount(0);
            await expect(answer.locator('.volt-ai-chip')).toHaveCount(2);
            await say(page, '그건 얼마야?');
            await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(2);
            const second = await page.evaluate(() => window.__aiStream.requests[1]);
            expect(second.state).toBe('tok-1');
            expect(second.history).toEqual(['커블랙 알려줘']);
        });
    }

    test('21 · 자료 답을 보여 준 뒤 서버가 오류를 알려도 답은 남는다. 자료 답이 없었으면 오류와 다시 시도다', async ({ page }) => {
        await streamChat(page);
        await openAi(page, { config: { ...CONFIG, mode: 'assisted' } });
        await say(page, '커블랙 알려줘');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(1);
        await stream(page, 'send', 'blocks', BLOCKS);
        await stream(page, 'send', 'error', { error: '요청 처리 중 문제가 발생했습니다.' });
        await stream(page, 'close');
        await idle(page);
        await expect(answerOf(page)).not.toHaveClass(/is-error/);
        await expect(answerOf(page).locator('.volt-ai-facts')).toBeVisible();
        await expect(answerOf(page).locator('.volt-ai-prose-missed')).toBeVisible();
        // 자료 답이 오기 전에 끊기면 예전처럼 연결 오류다.
        await say(page, '다음 질문');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(2);
        await stream(page, 'send', 'status', { step: 'lookup' });
        await stream(page, 'fail');
        await idle(page);
        await expect(answerOf(page, 1)).toHaveClass(/is-error/);
        await expect(answerOf(page, 1)).toContainText('연결이 느리거나 끊겼습니다');
        await expect(answerOf(page, 1).locator('.volt-ai-retry')).toHaveCount(1);
        // 실패한 질문은 이어 묻기 기록에 들어가지 않는다.
        expect(await page.evaluate(() => window.__aiStream.requests[1].history)).toEqual(['커블랙 알려줘']);
    });

    // 22: 답을 기다리는 중에 다른 화면에서 선택을 넘겨받으면, 앞선 대화가 새 선택에 붙지 않는다.
    test('22 · 답을 기다리는 중에 선택을 넘겨받으면 요청을 끊고 대화를 처음부터 시작한다', async ({ page }) => {
        await streamChat(page);
        await openAi(page);
        await say(page, '글라디우스 가격');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(1);
        await stream(page, 'send', 'done', SIMPLE);
        await stream(page, 'close');
        await idle(page);
        await say(page, '그건 어디서 사?');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(2);
        expect(await page.evaluate(() => window.__aiStream.requests[1].state)).toBe('tok-2');
        await expect(log(page)).toHaveAttribute('aria-busy', 'true');
        await page.evaluate(() => window.VOLT_AI.openContext({ kind: 'ship', shipId: 'cutlass-black' }, '커틀러스 블랙'));
        await idle(page);
        expect(await page.evaluate(() => window.__aiStream.aborted)).toBe(1);
        // 앞선 대화는 화면에서도 사라지고, 새 선택의 첫 질문이 입력 칸에 놓인다.
        await expect(page.locator('.volt-ai-message')).toHaveCount(0);
        await expect(page.locator('.volt-ai-empty')).toBeVisible();
        await expect(page.locator('#volt-ai-context')).toContainText('커틀러스 블랙');
        await expect(page.locator('#volt-ai-input')).toHaveValue('현재 구성의 장단점과 전력 상태를 검토해 줘');
        await expect(page.locator('#volt-ai-send')).toBeEnabled();
        await say(page, '그건 얼마야?');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(3);
        const third = await page.evaluate(() => window.__aiStream.requests[2]);
        expect(third.history).toEqual([]);
        expect(third).not.toHaveProperty('state');
        expect(third.context).toEqual({ kind: 'ship', shipId: 'cutlass-black' });
        await expect(page.locator('.volt-ai-message.is-user')).toHaveCount(1);
    });

    test('22 · 기다리는 동안 적어 둔 글은 넘겨받은 선택의 예시 질문으로 덮어쓰지 않는다', async ({ page }) => {
        await streamChat(page);
        await openAi(page);
        await say(page, '글라디우스 가격');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(1);
        await page.locator('#volt-ai-input').fill('미리 적어 둔 질문');
        await page.evaluate(() => window.VOLT_AI.openContext({ kind: 'ship', shipId: 'cutlass-black' }, '커틀러스 블랙'));
        await idle(page);
        await expect(page.locator('.volt-ai-empty')).toBeVisible();
        await expect(page.locator('#volt-ai-input')).toHaveValue('미리 적어 둔 질문');
        await page.locator('#volt-ai-input').press('Enter');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(2);
        const second = await page.evaluate(() => window.__aiStream.requests[1]);
        expect(second.history).toEqual([]);
        expect(second).not.toHaveProperty('state');
    });

    // 24: 설명이 붙을 때 이미 그린 답을 다시 그리지 않는다. 읽던 자리와 초점이 그대로다.
    test('24 · 설명이 도착해도 읽던 자리와 자판 초점이 그대로 남는다', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 620 });
        await streamChat(page);
        await openAi(page, { config: { ...CONFIG, mode: 'assisted' } });
        await say(page, '커블랙 알려줘');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(1);
        await stream(page, 'send', 'blocks', BLOCKS);
        const answer = answerOf(page);
        await expect(answer.locator('.volt-ai-table-scroll').first()).toBeVisible();
        // 자료 답이 처음 보일 때는 질문이 맨 위에 오게 맞춘다.
        const start = await page.evaluate(() => { const box = document.getElementById('volt-ai-messages'); return { top: box.scrollTop, question: box.querySelector('.volt-ai-message.is-user').offsetTop }; });
        expect(start.top).toBe(Math.max(0, start.question - 12));
        // 읽는 사람이 아래로 내려가 표에 초점을 둔다.
        const before = await page.evaluate(() => {
            const box = document.getElementById('volt-ai-messages');
            const table = box.querySelector('.volt-ai-table-scroll');
            table.dataset.kept = 'yes';
            table.focus({ preventScroll: true });
            box.scrollTop = box.scrollHeight;
            return { top: box.scrollTop, room: box.scrollHeight - box.clientHeight };
        });
        expect(before.room).toBeGreaterThan(100);
        expect(before.top).toBeGreaterThan(start.top + 50);
        await stream(page, 'send', 'done', DONE);
        await stream(page, 'close');
        await idle(page);
        await expect(answer.locator('.volt-ai-note-text')).toHaveText(PROSE);
        await expect(answer.locator('.volt-ai-status')).toHaveCount(0);
        await expect(answer.locator('.volt-ai-mode-tag')).toHaveText('AI 해설 포함');
        await expect(answer.locator('.volt-ai-chip')).toHaveCount(2);
        await expect(answer.locator('.volt-ai-facts')).toHaveCount(1);
        expect(await answer.locator('.volt-ai-message-bubble > *').first().evaluate((node) => node.className)).toBe('volt-ai-note');
        const after = await page.evaluate(() => {
            const box = document.getElementById('volt-ai-messages');
            return { top: box.scrollTop, focused: document.activeElement?.dataset?.kept || null, kept: box.querySelectorAll('[data-kept]').length };
        });
        expect(after.kept).toBe(1);
        expect(after.focused).toBe('yes');
        expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    });

    test('24 · 최종 답의 자료가 먼저 보여 준 것과 다르면 최종 답으로 다시 그린다', async ({ page }) => {
        await streamChat(page);
        await openAi(page, { config: { ...CONFIG, mode: 'assisted' } });
        await say(page, '커블랙 알려줘');
        await expect.poll(() => page.evaluate(() => window.__aiStream.requests.length)).toBe(1);
        await stream(page, 'send', 'blocks', BLOCKS);
        await expect(answerOf(page).locator('.volt-ai-facts')).toBeVisible();
        await stream(page, 'send', 'done', { ...SIMPLE, prose: PROSE });
        await stream(page, 'close');
        await idle(page);
        await expect(answerOf(page).locator('.volt-ai-facts')).toHaveCount(0);
        await expect(answerOf(page)).toContainText('정비 공지');
        await expect(answerOf(page).locator('.volt-ai-note-text')).toHaveText(PROSE);
        await expect(answerOf(page).locator('.volt-ai-note')).toHaveCount(1);
    });

    // 25: 지난 오류의 '다시 시도'는 새 질문이 이어지면 사라진다.
    test('25 · 새 질문이 이어지면 앞선 오류의 "다시 시도"를 치운다 (오류 글은 남는다)', async ({ page }) => {
        const requests = await openAi(page, { answers: ['abort', ANSWER, SIMPLE] });
        await say(page, '첫 질문'); await idle(page);
        await expect(page.locator('.volt-ai-retry')).toHaveCount(1);
        await say(page, '둘째 질문'); await idle(page);
        await expect(page.locator('.volt-ai-retry')).toHaveCount(0);
        await expect(page.locator('.volt-ai-error-actions')).toHaveCount(0);
        await expect(page.locator('.volt-ai-message.is-error')).toContainText('연결이 느리거나 끊겼습니다');
        await say(page, '셋째 질문'); await idle(page);
        expect(requests.map((request) => request.message)).toEqual(['첫 질문', '둘째 질문', '셋째 질문']);
        expect(requests[2].history).toEqual(['둘째 질문']);
        expect(requests[2].state).toBe('tok-1');
        await expect(page.locator('.volt-ai-suggestions')).toHaveCount(0);
        // 마지막 질문의 오류는 그대로 다시 시도할 수 있다.
        await page.unroute('**/api/ai/chat');
        await mockConfig(page);
        const later = await mockChat(page, ['abort', SIMPLE]);
        await say(page, '넷째 질문'); await idle(page);
        await page.locator('.volt-ai-retry').click(); await idle(page);
        expect(later.map((request) => request.message)).toEqual(['넷째 질문', '넷째 질문']);
        await expect(page.locator('.volt-ai-retry')).toHaveCount(0);
    });

    // 26: form.requestSubmit 이 없는 브라우저(Safari · iOS 16 이전)에서도 Enter 로 보낸다.
    test('26 · form.requestSubmit 이 없는 브라우저에서도 Enter 와 보내기 단추가 모두 보낸다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.addInitScript(() => { delete HTMLFormElement.prototype.requestSubmit; });
        const requests = await openAi(page, { answers: [SIMPLE] });
        expect(await page.evaluate(() => typeof document.getElementById('volt-ai-form').requestSubmit)).toBe('undefined');
        await say(page, '최근 공지'); await idle(page);
        await expect(log(page)).toContainText('정비 공지');
        await expect(page.locator('#volt-ai-input')).toHaveValue('');
        await page.locator('#volt-ai-input').fill('한 번 더');
        await page.locator('#volt-ai-send').click(); await idle(page);
        expect(requests.map((request) => request.message)).toEqual(['최근 공지', '한 번 더']);
        expect(errors).toEqual([]);
    });

    // 28: field-sizing 을 모르는 브라우저(Firefox · 예전 iOS Safari)에서도 입력 칸이 내용만큼 자란다.
    test('28 · field-sizing 이 없는 브라우저에서도 입력 칸이 줄 수에 맞춰 자라고, 보내면 한 줄로 돌아온다', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        // 그런 브라우저를 흉내 낸다: 스타일에서 그 속성을 빼고, 지원 여부도 '아니오'로 답하게 한다.
        await page.route(/\/css\/styles\.css(?:\?.*)?$/, async (route) => {
            const response = await route.fetch();
            const body = (await response.text()).replace(/field-sizing:\s*content;/g, '');
            await route.fulfill({ response, body });
        });
        await page.addInitScript(() => {
            const supports = CSS.supports.bind(CSS);
            CSS.supports = (...args) => (String(args[0]).includes('field-sizing') ? false : supports(...args));
        });
        const requests = await openAi(page, { answers: [SIMPLE] });
        const input = page.locator('#volt-ai-input');
        const height = () => input.evaluate((node) => node.getBoundingClientRect().height);
        const oneLine = await height();
        expect(oneLine).toBeLessThanOrEqual(48);
        await input.pressSequentially('첫 줄');
        expect(await height()).toBe(oneLine);
        await input.press('Shift+Enter');
        await input.pressSequentially('둘째 줄');
        await input.press('Shift+Enter');
        await input.pressSequentially('셋째 줄');
        const threeLines = await height();
        expect(threeLines).toBeGreaterThan(oneLine + 30);
        // 내용이 다 보인다(안에서 따로 스크롤하지 않는다).
        expect(await input.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
        // 길어지면 css 의 가장 큰 높이(132px)에서 멈추고 그 안에서 스크롤한다.
        await input.fill(Array.from({ length: 12 }, (_value, index) => `${index + 1}번째 줄`).join('\n'));
        expect(await height()).toBe(132);
        expect(await input.evaluate((node) => node.scrollHeight)).toBeGreaterThan(132);
        // 지우면 줄고, 보내면 한 줄로 돌아온다.
        await input.fill('한 줄\n두 줄');
        expect(await height()).toBeLessThan(threeLines);
        expect(await height()).toBeGreaterThan(oneLine);
        await input.press('Enter'); await idle(page);
        expect(requests).toHaveLength(1);
        expect(await height()).toBe(oneLine);
        // 다른 화면에서 넘겨받은 선택의 예시 질문을 눌러 채워도 맞춰진다.
        await page.evaluate(() => window.VOLT_AI.openContext({ kind: 'ship', shipId: 'cutlass-black' }, '커틀러스 블랙'));
        await page.setViewportSize({ width: 360, height: 780 });
        await page.locator('.volt-ai-context-prompts button').first().click();
        expect(await input.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
        expect(errors).toEqual([]);
    });

    test('28 · field-sizing 을 아는 브라우저에서는 높이를 직접 건드리지 않는다', async ({ page }) => {
        await openAi(page);
        const input = page.locator('#volt-ai-input');
        await input.fill('한 줄\n두 줄\n세 줄');
        expect(await input.evaluate((node) => node.style.height)).toBe('');
        expect(await input.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(60);
    });
});
