const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// VOLT AI: 화면과 서버를 실제로 이어서 본다.
// 다른 VOLT AI 화면 시험(volt-ai.spec.js)은 서버 응답을 손으로 적은 값으로 대신한다. 여기서는 /api/ai/chat 요청을
// 진짜 서버 코드(functions/api/ai/chat.js)에 그대로 넘기고, 이 저장소의 자료(data/ai, data/canonical, data/loadout)로
// 만든 답을 화면이 그리게 한다. 모델은 쓰지 않는다(자료 답변). 시세만 시험용 값이다(tests/ai-eval/uex-fixture.mjs).
// 붙잡는 것: 서버가 보낸 블록·바로가기·compareIds·compareChoices·한도 응답을 화면이 실제로 받아 그리고, 눌렀을 때 맞는 화면이 열린다.

const REPO = path.resolve(__dirname, '..', '..');
const load = (file) => import(pathToFileURL(path.join(REPO, file)).href);

const FLEET_ROLE = '멤버';
let server = null;
async function realServer() {
    if (server) return server;
    const chat = await load('functions/api/ai/chat.js');
    const me = await load('functions/auth/me.js');
    const helpers = await load('tests/functions/helpers.mjs');
    const { buildUexFixture, memoryCaches } = await load('tests/ai-eval/uex-fixture.mjs');
    const upstream = buildUexFixture(REPO);
    const outside = globalThis.fetch;
    if (!globalThis.caches) globalThis.caches = memoryCaches();
    // 서버 코드가 부르는 UEX 주소만 시험용 값으로 답한다. 그 밖의 요청은 건드리지 않는다.
    globalThis.fetch = (input, init) => upstream.respond(input) || outside(input, init);
    const makeEnv = (overrides = {}) => ({
        ...helpers.TEST_ENV, VOLT_AI_ENABLED: 'true', VOLT_AI_DAILY_REQUEST_LIMIT: '100000',
        // VOLT AI 는 함대원 전용이다: 시험 계정의 '멤버' 역할을 함대원 역할로 지정한다(tests/functions/ai-fixtures.mjs 와 같다).
        DISCORD_FLEET_ROLE_ID: FLEET_ROLE,
        RATE_LIMIT_KV: helpers.createMockKV(), DB: helpers.createMockDb(() => []),
        ASSETS: { async fetch(url) {
            try { return new Response(fs.readFileSync(path.join(REPO, decodeURIComponent(new URL(url).pathname)))); }
            catch (_error) { return new Response('not found', { status: 404 }); }
        } },
        ...overrides
    });
    server = { chat, me, helpers, makeEnv };
    return server;
}

let member = 0;
// 화면이 보낸 요청 본문을 그대로 서버 코드에 넘기고, 서버가 준 상태·형식·본문을 그대로 돌려준다.
// roles: 이 계정이 가진 Discord 역할. 로그인 상태(/auth/me)도 진짜 서버 코드(functions/auth/me.js)가 같은 계정으로 답한다.
// phase: 화면이 열렸을 때 기대하는 상태(함대원이면 ready). realAuth: false 면 로그인 상태만 시험용 값(함대원)으로 답한다.
async function openRealAi(page, envOverrides = {}, { roles = [FLEET_ROLE], phase = 'ready', realAuth = true } = {}) {
    const { chat, me, helpers, makeEnv } = await realServer();
    const env = makeEnv(envOverrides);
    member += 1;
    const cookie = await helpers.memberCookie({ sub: `smoke-real-${member}-${Date.now()}`, username: 'smoke', display_name: '시험', roles }, env);
    const seen = [];
    await mockApi(page, { loggedIn: true });
    if (realAuth) await page.route(/\/auth\/me(?:\?.*)?$/, async (route) => {
        const response = await me.onRequestGet({ request: new Request('https://volt.ceo/auth/me', { headers: { cookie } }), env });
        await route.fulfill({ status: response.status, contentType: response.headers.get('content-type'), body: await response.text() });
    });
    await page.route('**/api/ai/chat', async (route) => {
        const request = route.request();
        const response = request.method() === 'GET'
            ? await chat.onRequestGet({ env })
            : await chat.onRequestPost({ request: helpers.jsonRequest('https://volt.ceo/api/ai/chat', { cookie, body: request.postDataJSON() }), env, waitUntil: () => {} });
        const body = await response.text();
        if (request.method() === 'POST') seen.push({ sent: request.postDataJSON(), status: response.status, type: response.headers.get('content-type'), body });
        await route.fulfill({ status: response.status, contentType: response.headers.get('content-type'), body });
    });
    await gotoSection(page, '#ai');
    await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', phase);
    return seen;
}
async function say(page, text) {
    await page.locator('#volt-ai-input').fill(text);
    await page.locator('#volt-ai-input').press('Enter');
    await expect(page.locator('#volt-ai-messages')).toHaveAttribute('aria-busy', 'false');
}
const lastAnswer = (page) => page.locator('.volt-ai-message:not(.is-user)').last();

test.describe('VOLT AI: 진짜 서버 답을 화면이 그린다', () => {
    test('함선 비교: 기본 장착 전투 수치가 든 비교 블록, "함선 비교표 열기", 함선DB 표 바로가기', async ({ page }) => {
        const errors = trackConsoleErrors(page);
        const seen = await openRealAi(page);
        await say(page, 'C2랑 M2 비교해줘');
        expect(seen[0].sent.stream).toBe(true);
        expect(seen[0].type).toContain('text/event-stream');
        const answer = lastAnswer(page);
        await expect(answer).not.toHaveClass(/is-error/);
        const table = answer.locator('.volt-ai-comparison');
        await expect(table).toContainText('C2 허큘리스');
        await expect(table).toContainText('M2 허큘리스');
        await expect(table).toContainText('조종사 순간 DPS');
        await expect(table).toContainText('실드');
        await expect(answer.locator('.volt-ai-mode-tag')).toHaveText('자료 답변');
        await expect(answer.locator('.volt-ai-sources')).toContainText('함선DB');
        // 서버가 준 바로가기: 함선 한 척씩(#ships?ship=)과 표로 비교(#ships?ids=…&tab=table).
        await expect(answer.locator('a[href="#ships?ship=c2-hercules"]')).toBeVisible();
        await expect(answer.locator('a[href="#ships?ids=c2-hercules%2Cm2-hercules&tab=table"]')).toBeVisible();
        // compareIds → 함선DB 의 비교 창이 그 두 척으로 열린다.
        await answer.getByRole('button', { name: '함선 비교표 열기' }).click();
        const stock = page.locator('[data-stock-comparison]');
        await expect(stock.getByText('조종사 지속 DPS')).toBeVisible();
        await expect(stock.locator('thead').first()).toContainText('C2');
        await expect(stock.locator('thead').first()).toContainText('M2');
        expect(errors).toEqual([]);
    });

    test('표로 비교 바로가기는 함선DB 표 탭을 그 함선만으로 연다', async ({ page }) => {
        await openRealAi(page);
        await say(page, '커틀러스 블랙이랑 프리랜서 맥스 비교');
        await lastAnswer(page).locator('a[href="#ships?ids=cutlass-black%2Cfreelancer-max&tab=table"]').click();
        await expect(page).toHaveURL(/#ships\?.*tab=table/);
        const rows = page.locator('#ships table tbody tr');
        await expect(rows).toHaveCount(2);
        await expect(page.locator('#ships table tbody')).toContainText(/커틀러스 블랙|Cutlass Black/);
        await expect(page.locator('#ships table tbody')).toContainText(/프리랜서 MAX|Freelancer MAX/i);
    });

    test('F7C만 적으면 기종을 고르게 하고, 고르면 비교 창이 열린다', async ({ page }) => {
        const seen = await openRealAi(page);
        await say(page, 'F7C랑 글래디우스 비교해줘');
        const answer = lastAnswer(page);
        await expect(answer).toContainText('어느 F7C 호넷과 비교할까요?');
        // 고르기 전에는 여는 단추가 잠겨 있고, 고르는 것만으로는 화면이 넘어가지 않는다.
        const open = answer.getByRole('button', { name: '함선 비교표 열기' });
        await expect(open).toBeDisabled();
        const choice = answer.getByRole('combobox', { name: '비교할 기종 선택' });
        const options = await choice.locator('option').evaluateAll((list) => list.map((option) => option.value).filter(Boolean));
        expect(options.length).toBeGreaterThanOrEqual(2);
        expect(options.every((id) => id.startsWith('f7c'))).toBe(true);
        await choice.selectOption(options[0]);
        await expect(page).toHaveURL(/#ai$/);
        await open.click();
        const stock = page.locator('[data-stock-comparison]');
        await expect(stock.getByText('조종사 지속 DPS')).toBeVisible();
        await expect(stock.locator('thead').first()).toContainText(/글라디우스|Gladius/);
        await expect(stock.locator('thead').first()).toContainText(/F7C/);
        // 글로 이어 물어도 같은 비교가 된다: 서버가 준 이어 묻기 단추와 state 값.
        expect(JSON.parse(seen[0].body.split('\n').filter((line) => line.startsWith('data: ')).pop().slice(6)).compareChoices).toEqual(options);
    });

    test('함선 한 척 답의 바로가기(#ships?ship=)가 그 함선의 상세 창을 연다', async ({ page }) => {
        await openRealAi(page);
        await say(page, 'C2에 32 SCU 상자 몇 개 들어가?');
        const answer = lastAnswer(page);
        await expect(answer.locator('.volt-ai-facts').first()).toContainText('696 SCU');
        await answer.locator('a[href="#ships?ship=c2-hercules"]').click();
        await expect(page).toHaveURL(/#ships\?ship=c2-hercules$/);
        await expect(page.locator('.ship-reader-header')).toContainText(/C2/);
    });

    test('게임 자료에 없는 값은 0이 아니라 "게임 자료에 없음"으로 보인다', async ({ page }) => {
        await openRealAi(page);
        await say(page, '퀀터늄 정제 어디가 제일 좋아?');
        const answer = lastAnswer(page);
        await expect(answer.locator('.volt-ai-block-note.is-missing')).toContainText('게임 자료에 없음');
        await expect(answer.locator('.volt-ai-block-note.is-missing .volt-ai-block-note-label')).toHaveText('자료 없음');
    });

    test('이용 안내는 한도를 쓰지 않고(dayCount 없음), 한도를 다 쓴 뒤에도 답한다. 조회 질문은 한도 안내로 바뀐다', async ({ page }) => {
        const seen = await openRealAi(page, { VOLT_AI_USER_DAILY_LIMIT: '1' });
        await say(page, '금 시세 알려줘');
        await expect(lastAnswer(page).locator('.volt-ai-table-block').first()).toContainText('aUEC');
        await say(page, '에어리어 18에서 뭐 팔아?');
        expect(seen[1].status).toBe(429);
        expect(seen[1].type).toContain('application/json');
        expect(JSON.parse(seen[1].body).code).toBe('user-daily');
        const error = page.locator('.volt-ai-message.is-error');
        await expect(error).toContainText('오늘 쓸 수 있는 질문 수를 모두 썼습니다');
        await expect(error.locator('.volt-ai-retry')).toHaveCount(0);
        await say(page, '함대 가입은 어떻게 해?');
        expect(seen[2].status).toBe(200);
        const done = JSON.parse(seen[2].body.split('\n').filter((line) => line.startsWith('data: ')).pop().slice(6));
        expect(done.usage.dayCount).toBeNull();
        const answer = lastAnswer(page);
        await expect(answer).not.toHaveClass(/is-error/);
        await expect(answer.locator('.volt-ai-steps')).toContainText('가입 신청서');
        await expect(answer.locator('.volt-ai-links a[href="#join"]')).toBeVisible();
    });

    // 확인된 결함 1: 함대원 역할이 없는 계정은 다른 Discord 역할이 있어도 VOLT AI 를 쓸 수 없다. 화면도 서버도 같은 기준이다.
    test('함대원 역할이 없는 계정: 서버가 함대원이 아니라고 답하고, 화면은 대화 대신 가입 안내를 보여 준다', async ({ page }) => {
        const seen = await openRealAi(page, {}, { roles: ['member'], phase: 'nonMember' });
        await expect(page.locator('#volt-ai-messages')).toContainText('함대원 역할이 아직 없습니다');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
        await expect(page.locator('.volt-ai-example')).toHaveCount(0);
        expect(seen).toHaveLength(0);
        // 화면을 거치지 않고 직접 보내도 서버가 막는다(403).
        const status = await page.evaluate(async () => (await fetch('/api/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: '금 시세 알려줘', lang: 'ko', history: [] }) })).status);
        expect(status).toBe(403);
        expect(seen[0].status).toBe(403);
    });

    test('함대원 역할을 잃은 뒤에 보낸 질문: 서버의 403 을 받아 가입 안내 상태로 바뀐다', async ({ page }) => {
        // 화면은 앞서 확인한 값(함대원)으로 열려 있고, 서버는 지금 함대원 역할이 없다고 답하는 경우.
        const seen = await openRealAi(page, { DISCORD_FLEET_ROLE_ID: 'another-role' }, { realAuth: false });
        await say(page, '금 시세 알려줘');
        expect(seen[0].status).toBe(403);
        const error = page.locator('.volt-ai-message.is-error');
        await expect(error).toContainText('함대원 역할이 필요합니다');
        await expect(error.locator('.volt-ai-join-link')).toHaveAttribute('href', '#join');
        await expect(page.locator('#ai')).toHaveAttribute('data-ai-phase', 'nonMember');
        await expect(page.locator('#volt-ai-input')).toBeDisabled();
    });

    test('영어 화면: 서버가 영어 답과 영어 단추 글을 준다', async ({ page }) => {
        await page.addInitScript(() => { try { window.localStorage.setItem('volt-lang', 'en'); } catch (_error) { /* optional */ } });
        const seen = await openRealAi(page);
        await say(page, 'Cutlass Black vs Freelancer MAX');
        expect(seen[0].sent.lang).toBe('en');
        const answer = lastAnswer(page);
        await expect(answer.locator('.volt-ai-comparison')).toContainText('Pilot burst DPS');
        await expect(answer.getByRole('button', { name: 'Open ship comparison' })).toBeVisible();
        await expect(answer.locator('.volt-ai-links')).toContainText('Ship DB');
        await expect(answer).not.toContainText('ShipDB');
    });
});
