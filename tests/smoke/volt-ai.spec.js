const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// M1 VOLT AI: 게이트(비활성/비로그인/멤버)와 근거 표시(출처·기준 시각) 계약을 고정한다.
// 모델·백엔드는 전부 모킹 — 프런트는 /api/ai/chat 단일 관문만 안다.

function mockAiConfig(page, { enabled = true, mode = 'data' } = {}) {
    return page.route('**/api/ai/chat', (route) => {
        if (route.request().method() === 'GET') {
            return route.fulfill({ json: { enabled, mode, memberOnly: true, dailyLimit: 200 } });
        }
        return route.fallback();
    });
}

const CHAT_RESPONSE = {
    ok: true,
    intent: 'recommend',
    answer: '화물 조건에 맞는 함선은 asgard(220 SCU)입니다.',
    aiNote: '대형 수송 위주로 추천됐고, 소수 인원 운용이라면 승무원 수를 함께 확인하세요.',
    sources: [{ label: 'VOLT ShipDB — 게임 파일 사양 · UEX 가격', detail: '동기화 2026-07-08T12:00:00.000Z', url: '#ships' }],
    freshness: { label: 'ShipDB 동기화', at: '2026-07-08T12:00:00.000Z' },
    usage: { dayCount: 1, dayLimit: 200 }
};

test('Data beta carries bounded context, resets it and preserves pending drafts and Korean composition', async ({ page }) => {
    await mockApi(page, { loggedIn: true });
    await mockAiConfig(page);
    const requests = [];
    let release;
    await page.route('**/api/ai/chat', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        requests.push(route.request().postDataJSON());
        if (requests.length === 1) await new Promise((resolve) => { release = resolve; });
        return route.fulfill({ json: { ...CHAT_RESPONSE, aiNote: null } });
    });
    await gotoSection(page, '#ai');
    const input = page.locator('#volt-ai-input');
    await input.fill('화물 함선 추천');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    expect(requests).toHaveLength(0);
    await input.press('Enter');
    await expect.poll(() => requests.length).toBe(1);
    await input.fill('그럼 2인');
    await input.press('Enter');
    await expect(input).toHaveValue('그럼 2인');
    await expect(page.locator('#volt-ai-new-chat')).toBeDisabled();
    release();
    await expect(page.locator('#volt-ai-send')).toBeEnabled();
    await input.press('Enter');
    await expect.poll(() => requests.length).toBe(2);
    expect(requests[1].history).toEqual(['화물 함선 추천']);
    await page.locator('#volt-ai-new-chat').click();
    await input.fill('최근 공지');
    await input.press('Enter');
    await expect.poll(() => requests.length).toBe(3);
    expect(requests[2].history).toEqual([]);
});

for (const width of [390, 3440]) {
    test(`AI ship comparison opens the selected stock ships at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 1440 });
        await mockApi(page, { loggedIn: true });
        await mockAiConfig(page);
        await page.route('**/api/ai/chat', route => route.request().method() === 'POST'
            ? route.fulfill({ json: { ...CHAT_RESPONSE, compareIds: ['ares-ion', 'ares-inferno', 'f8c-lightning'] } })
            : route.fallback());
        await gotoSection(page, '#ai');
        await page.locator('#volt-ai-input').fill('라이트닝 vs 인페르노 vs 이온');
        await page.locator('#volt-ai-send').click();
        await page.getByRole('button', { name: '함선 비교표 열기' }).click();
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

test('English beta UI and request locale remain active after changing language', async ({ page }) => {
    await mockApi(page, { loggedIn: true });
    await mockAiConfig(page);
    let payload;
    await page.route('**/api/ai/chat', (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        payload = route.request().postDataJSON();
        return route.fulfill({ json: { ...CHAT_RESPONSE, answer: 'Recent notices: Maintenance', aiNote: null } });
    });
    await gotoSection(page, '#ai');
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(page.locator('#volt-ai-input')).toHaveAttribute('placeholder', /recommend cargo/);
    await expect(page.locator('.volt-ai-status-badge')).toHaveText('BETA');
    await page.locator('#volt-ai-input').fill('recent notices');
    await page.locator('#volt-ai-send').click();
    await expect(page.locator('#volt-ai-messages')).toContainText('Maintenance');
    expect(payload.lang).toBe('en');
});

test.describe('VOLT AI (M1)', () => {
    test('비활성: 준비 중 UI 유지 + 입력 비활성', async ({ page }) => {
        await mockApi(page);
        await mockAiConfig(page, { enabled: false });
        await gotoSection(page, '#ai');

        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        await expect(page.locator('#volt-ai-send')).toBeDisabled();
        await expect(page.locator('.volt-ai-status-badge')).toContainText('준비 중');
    });

    test('활성+비로그인: 멤버 전용 안내 + 로그인 링크, 입력은 잠금', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await mockAiConfig(page);
        await gotoSection(page, '#ai');

        await expect(page.locator('.volt-ai-status-badge')).toHaveText('함대원 전용');
        await expect(page.locator('#volt-ai-messages')).toContainText('함대원 전용');
        await expect(page.locator('.volt-ai-login-link')).toHaveAttribute('href', '/auth/discord/login');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    test('멤버 대화: 답변 + 출처 카드 + 기준 시각 렌더', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await mockAiConfig(page);
        await page.route('**/api/ai/chat', (route) => {
            if (route.request().method() === 'POST') return route.fulfill({ json: CHAT_RESPONSE });
            return route.fallback();
        });
        await gotoSection(page, '#ai');

        await expect(page.locator('.volt-ai-status-badge')).toHaveText('베타');
        const input = page.locator('#volt-ai-input');
        await expect(input).toBeEnabled();
        await input.fill('화물 100 SCU 이상 함선 추천');
        await page.locator('#volt-ai-send').click();

        const log = page.locator('#volt-ai-messages');
        await expect(log).toContainText('화물 100 SCU 이상 함선 추천');
        await expect(log).toContainText('asgard(220 SCU)');
        // M1.1: 모델 보조 설명은 확정 답변과 분리된 참고 블록으로 표시
        await expect(log.locator('.volt-ai-note .volt-ai-note-label')).toContainText('AI 해설');
        await expect(log.locator('.volt-ai-note-text')).toContainText('승무원 수를 함께 확인');
        await expect(log.locator('.volt-ai-source-card')).toContainText('게임 파일');
        await expect(log.locator('.volt-ai-freshness')).toContainText('ShipDB 동기화');
    });

    test('한도 초과(429): 재시도 안내 표시', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await mockAiConfig(page);
        await page.route('**/api/ai/chat', (route) => {
            if (route.request().method() === 'POST') {
                return route.fulfill({ status: 429, json: { error: '오늘의 AI 사용 한도에 도달했습니다.' } });
            }
            return route.fallback();
        });
        await gotoSection(page, '#ai');

        await page.locator('#volt-ai-input').fill('공지 알려줘');
        await page.locator('#volt-ai-send').click();
        await expect(page.locator('#volt-ai-messages')).toContainText('한도에 도달했습니다');
    });

    test('새 대화: 로그가 안내 버블 하나로 초기화', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await mockAiConfig(page);
        await page.route('**/api/ai/chat', (route) => {
            if (route.request().method() === 'POST') return route.fulfill({ json: CHAT_RESPONSE });
            return route.fallback();
        });
        await gotoSection(page, '#ai');

        await page.locator('#volt-ai-input').fill('추천');
        await page.locator('#volt-ai-send').click();
        await expect(page.locator('#volt-ai-messages .volt-ai-message')).toHaveCount(3);

        await page.locator('#volt-ai-new-chat').click();
        await expect(page.locator('#volt-ai-messages .volt-ai-message')).toHaveCount(1);
        await expect(page.locator('#volt-ai-messages')).toContainText('VOLT AI입니다');
    });
});


test('Assisted beta discloses Cloudflare processing and preserves data-only fallback', async ({ page }) => {
    await mockApi(page, { loggedIn: true });
    await mockAiConfig(page, { mode: 'assisted' });
    await page.route('**/api/ai/chat', (route) => route.request().method() === 'POST'
        ? route.fulfill({ json: { ...CHAT_RESPONSE, aiNote: null, mode: 'data' } }) : route.fallback());
    await gotoSection(page, '#ai');
    await expect(page.locator('.volt-ai-chat-subtitle')).toContainText('AI 해설 베타');
    await expect(page.locator('#volt-ai-messages')).toContainText('Cloudflare AI로 전달');
    await page.locator('#volt-ai-input').fill('화물 함선 추천');
    await page.locator('#volt-ai-input').press('Enter');
    await expect(page.locator('.volt-ai-note')).toContainText('조회 데이터로 안내');
    await expect(page.locator('.volt-ai-source-card')).toBeVisible();
});

test.describe('VOLT AI 3차 점검', () => {
    test('휴대폰 함대원: 빠른 질문 단추가 입력 칸 바로 위에 있고, 첫 화면 안에 보인다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page, { loggedIn: true });
        await mockAiConfig(page);
        await gotoSection(page, '#ai');
        const input = page.locator('#volt-ai-input');
        await expect(input).toBeEnabled();
        await expect(input).toHaveAttribute('placeholder', '예: 화물 함선 추천');
        const quick = page.locator('#volt-ai-form .volt-ai-quick');
        await expect(quick.locator('.volt-ai-example')).toHaveCount(4);
        await expect(page.locator('.volt-ai-sidebar .volt-ai-example')).toHaveCount(0);
        const order = await page.evaluate(() => {
            const row = document.querySelector('#volt-ai-form .volt-ai-quick').getBoundingClientRect();
            const field = document.querySelector('#volt-ai-input').getBoundingClientRect();
            return { rowBottom: row.bottom, fieldTop: field.top, rowRight: row.right };
        });
        expect(order.rowBottom).toBeLessThanOrEqual(order.fieldTop);
        expect(order.rowRight).toBeLessThanOrEqual(390);
        // 단추를 누르면 질문이 입력 칸에 들어간다.
        await quick.getByRole('button', { name: '금 시세' }).click();
        await expect(input).toHaveValue('금 시세');
        // 첫 안내는 짧다(세 문장 남짓).
        const intro = await page.locator('#volt-ai-messages .volt-ai-message-bubble').first().textContent();
        expect(intro.length).toBeLessThan(160);
        // 언어를 바꿔 다시 그려도 단추가 두 벌이 되지 않는다.
        await page.evaluate(() => window.VOLT_I18N.setLang('en'));
        await expect(page.locator('#ai .volt-ai-example')).toHaveCount(4);
        await expect(quick.locator('.volt-ai-example').first()).toHaveText('Recommend cargo ships');
        // 넓은 화면으로 바꾸면 도구 묶음으로 돌아간다.
        await page.setViewportSize({ width: 1280, height: 900 });
        await expect(page.locator('.volt-ai-sidebar .volt-ai-example')).toHaveCount(4);
        await expect(page.locator('#volt-ai-form .volt-ai-quick')).toHaveCount(0);
    });

    test('배지: 꺼져 있으면 화면 · 메뉴 모두 "준비 중", 켜져 있으면 모두 "베타"', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await mockAiConfig(page, { enabled: false });
        await gotoSection(page, '#ai');
        await expect(page.locator('.volt-ai-status-badge')).toHaveText('준비 중');
        await expect(page.locator('.volt-ai-chat-badge')).toHaveText('준비 중');
        await expect(page.locator('a[href="#ai"] .nav-soon-tag').first()).toHaveText('준비 중');
    });

    test('배지: 켜져 있는 함대원 화면은 화면 · 메뉴 모두 "베타"', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await mockAiConfig(page);
        await gotoSection(page, '#ai');
        await expect(page.locator('.volt-ai-status-badge')).toHaveText('베타');
        await expect(page.locator('.volt-ai-chat-badge')).toHaveText('베타');
        await expect(page.locator('a[href="#ai"] .nav-soon-tag').first()).toHaveText('베타');
    });
});
