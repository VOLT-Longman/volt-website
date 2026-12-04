const path = require('node:path');
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection } = require('./helpers');

// "적재 검토" — 시세 › 화물선 선택(#market?tab=ships) 맨 위의 상자 넣어 보기 (js/cargo-fit.js).
// 게임 자료(data/trade/cargo.json · world.json, data/contracts/hauling.json)는 진짜 파일을 쓴다. /api/uex/* 는 빈 가짜 자료다.
// 계산 자체는 tests/functions/cargo-fit.test.mjs 가 본다. 여기서는 화면 · 주소 · 초점 · 좁은 화면을 본다.

const STRICT_CSP = [
    "default-src 'self'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self' https://forms.gle",
    "img-src 'self' data: https:", "script-src 'self' https://static.cloudflareinsights.com", "style-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com", "font-src 'self' data:", "object-src 'none'",
].join('; ');
const STATE_KEY = 'volt-helper-state-v1';
const SHOTS = process.env.CARGO_FIT_SHOTS || '';
const VIEWS = [{ name: 'pc', width: 1440, height: 900 }, { name: 'phone', width: 390, height: 844 }];

const ok = (data) => ({ json: { status: 'ok', data, meta: { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString() } } });

async function prepare(page, { ship = null } = {}) {
    const problems = [];
    await page.route('**/*', async (route) => {
        if (route.request().resourceType() !== 'document') return route.fallback();
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': STRICT_CSP } });
    });
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/market**', (route) => route.fulfill(ok([])));
    await page.route('**/api/uex/terminals', (route) => route.fulfill(ok([])));
    await page.route('**/api/uex/commodities', (route) => route.fulfill(ok([])));
    await page.route('**/api/uex/vehicle-prices', (route) => route.fulfill(ok({ terminals: {}, vehicles: [] })));
    await page.route('**/api/status**', (route) => route.fulfill({ json: { status: 'unknown' } }));
    await page.addInitScript(([key, value]) => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (event) => window.__cspViolations.push(`${event.violatedDirective} <- ${event.blockedURI || 'inline'}`));
        try {
            if (value && !sessionStorage.getItem('cargo-fit-seeded')) {
                localStorage.setItem(key, JSON.stringify(value));
                sessionStorage.setItem('cargo-fit-seeded', '1');
            }
        } catch (_error) { /* 저장소를 못 쓰면 기본값으로 */ }
    }, [STATE_KEY, ship ? { v: 1, ship, budget: null, system: null, maxAgeDays: 3, time: {} } : null]);
    page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
    page.on('pageerror', (error) => problems.push(String(error)));
    return { async collect() { return [...problems, ...(await page.evaluate(() => window.__cspViolations || []))]; } };
}

async function expectNoSidewaysScroll(page) {
    const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, document.body.scrollWidth - document.body.clientWidth));
    expect(overflow, '가로 스크롤이 없어야 함').toBeLessThanOrEqual(1);
}
async function expectAxeClean(page) {
    const results = await new AxeBuilder({ page }).include('#market').analyze();
    expect(results.violations.filter((v) => ['critical', 'serious'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}
async function shot(page, name) {
    if (!SHOTS) return;
    await page.locator('.cargo-fit-panel').screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const panel = (page) => page.locator('#market-app .cargo-fit-panel');
const row = (page, id) => panel(page).locator(`.cargo-fit-list > [data-ship="${id}"]`);

for (const view of VIEWS) {
    test.describe(`적재 검토 (${view.name} ${view.width}px)`, () => {
        test.use({ viewport: { width: view.width, height: view.height } });

        test('상자를 넣으면 함선마다 결과와 까닭이 나오고, 내 함선이 맨 위에 있다 (ko)', async ({ page }) => {
            const tracker = await prepare(page, { ship: 'c2-hercules' });
            await gotoSection(page, '?lang=ko#market?tab=ships');
            await expect(panel(page).locator('h3')).toHaveText('적재 검토');
            // 첫 입력이 스크롤 없이 보인다.
            const first = panel(page).locator('#cargo-fit-box-1');
            await expect(first).toBeVisible();
            const box = await first.boundingBox();
            expect(box.y + box.height).toBeLessThan(view.height);
            await expect(panel(page).locator('.cargo-fit-stepper')).toHaveCount(7);
            await expect(panel(page).locator('.cargo-fit-empty')).toContainText('아직 넣은 상자가 없습니다');
            await shot(page, `${view.name}-ko-empty`);

            // 누르는 곳은 44px 이상.
            for (const selector of ['[data-k="fit-plus-32"]', '[data-k="fit-minus-32"]', '#cargo-fit-box-32', '[data-k="fit-clear"]']) {
                const size = await panel(page).locator(selector).boundingBox();
                expect(Math.round(size.height), selector).toBeGreaterThanOrEqual(44);
                expect(Math.round(size.width), selector).toBeGreaterThanOrEqual(44);
            }

            await panel(page).locator('[data-k="fit-plus-32"]').click();
            await expect(panel(page).locator('[data-k="fit-plus-32"]')).toBeFocused();
            await panel(page).locator('#cargo-fit-box-8').fill('2');
            await panel(page).locator('#cargo-fit-box-1').fill('4');
            await expect(panel(page).locator('[data-fit-total]')).toContainText('52 SCU');
            await expect(panel(page).locator('[data-fit-total]')).toContainText('상자 7개');
            await expect(page).toHaveURL(/#market\?mix=1x4%2C8x2%2C32x1&tab=ships$|#market\?mix=1x4,8x2,32x1&tab=ships$/);

            // 내 함선(C2 허큘리스)은 맨 위, 꼬리표와 함께.
            const mine = panel(page).locator('.cargo-fit-list > li').first();
            await expect(mine).toHaveAttribute('data-ship', 'c2-hercules');
            await expect(mine).toHaveClass(/is-mine/);
            await expect(mine.locator('.cargo-fit-mine-tag')).toHaveText('내 함선');
            await expect(mine.locator('.cargo-fit-verdict')).toHaveText('적재 가능');
            await expect(mine.locator('.cargo-fit-reason')).toContainText('남는 자리 644 SCU');
            // 들어가는 함선이 먼저 나온다.
            const verdicts = await panel(page).locator('.cargo-fit-list > li:not(.is-mine)').evaluateAll((items) => items.map((item) => item.dataset.verdict));
            const order = { yes: 0, maybe: 1, unsure: 2, no: 3, unknown: 4 };
            expect(verdicts.length).toBeGreaterThan(5);
            expect([...verdicts].sort((a, b) => order[a] - order[b])).toEqual(verdicts);
            await expect(panel(page).locator('[data-fit-summary]')).toContainText('적재 가능');
            await expect(panel(page).locator('[data-fit-summary]')).toContainText('알 수 없음 4척');

            // 더 보기로 끝까지 펼치면 안 들어가는 함선과 그 까닭, 자료가 없는 함선이 보인다.
            while (await panel(page).locator('[data-k="fit-more"]').count()) await panel(page).locator('[data-k="fit-more"]').click();
            await expect(row(page, '100i').locator('.cargo-fit-verdict')).toHaveText('적재 불가');
            await expect(row(page, '100i').locator('.cargo-fit-reason')).toContainText('가장 큰 상자(32 SCU) 적재 불가');
            await expect(row(page, 'freelancer').locator('.cargo-fit-verdict')).toHaveText('확인 필요');
            await expect(row(page, 'polaris').locator('.cargo-fit-verdict')).toHaveText('조건부 가능 (확인 필요)');
            await expect(row(page, 'ursa').locator('.cargo-fit-verdict')).toHaveText('알 수 없음');
            await expect(row(page, 'ursa').locator('.cargo-fit-reason')).toContainText('화물칸 치수가 게임 자료에 없음');

            // 들어가는 함선만.
            await panel(page).locator('[data-k="fit-only"]').click();
            await expect(panel(page).locator('[data-k="fit-only"]')).toHaveAttribute('aria-pressed', 'true');
            await expect(panel(page).locator('[data-k="fit-only"]')).toBeFocused();
            await expect(page).toHaveURL(/fit=1/);
            await expect(row(page, '100i')).toHaveCount(0);
            const kept = await panel(page).locator('.cargo-fit-list > li:not(.is-mine)').evaluateAll((items) => items.map((item) => item.dataset.verdict));
            expect(kept.every((verdict) => verdict === 'yes' || verdict === 'maybe')).toBe(true);

            // 판단 방법과 회전 규칙 미확인 안내.
            await panel(page).locator('.cargo-fit-how summary').click();
            await expect(panel(page).locator('.cargo-fit-how')).toContainText('상자 회전 규칙은 확인되지 않았습니다');
            await shot(page, `${view.name}-ko-results`);
            await expectNoSidewaysScroll(page);
            await expectAxeClean(page);

            // 비우기: 주소에서도 사라지고 초점은 첫 칸으로.
            await panel(page).locator('[data-k="fit-clear"]').click();
            await expect(first).toBeFocused();
            await expect(page).not.toHaveURL(/mix=/);
            await expect(panel(page).locator('.cargo-fit-empty')).toBeVisible();
            expect(await tracker.collect()).toEqual([]);
        });

        test('주소로 열면 그대로 채워지고, 2~3척을 나란히 비교한다 (en)', async ({ page }) => {
            const tracker = await prepare(page);
            await gotoSection(page, '?lang=en#market?tab=ships&mix=16x2,2x4&cmp=400i,c2-hercules');
            await expect(panel(page).locator('h3')).toHaveText('Cargo fit check');
            await expect(panel(page).locator('#cargo-fit-box-16')).toHaveValue('2');
            await expect(panel(page).locator('#cargo-fit-box-2')).toHaveValue('4');
            await expect(panel(page).locator('[data-fit-total]')).toContainText('40 SCU');
            await expect(panel(page).locator('[data-fit-mine-none]')).toContainText('Choose "My ship"');

            const cards = panel(page).locator('.cargo-fit-card');
            await expect(cards).toHaveCount(2);
            const tight = panel(page).locator('[data-compare-ship="400i"]');
            await expect(tight.locator('.cargo-fit-verdict')).toHaveText('Needs checking');
            await expect(tight).toContainText('no way to stack everything was found');
            await expect(tight.locator('svg.cargo-fit-grid-svg')).toHaveCount(1);
            await expect(tight).toContainText('3×7×2 cells');
            const roomy = panel(page).locator('[data-compare-ship="c2-hercules"]');
            await expect(roomy.locator('.cargo-fit-verdict')).toHaveText('Fits');
            await expect(roomy.locator('svg.cargo-fit-grid-svg')).toHaveCount(2);
            await expect(roomy).toContainText('Used');
            await expect(panel(page).locator('.cargo-fit-comparebox')).toContainText('not the position or real shape');
            await expect(panel(page).locator('.cargo-fit-comparebox')).not.toContainText('null');
            // 비교 상자의 버튼과 짧은 함선 이름 링크도 44px 이상 (검증에서 찾은 36px · 42px 를 막는다).
            const small = await panel(page).locator('.cargo-fit-compare-head .v-btn, .cargo-fit-remove, .cargo-fit-name').evaluateAll((els) => els
                .filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return `${e.getAttribute('data-k')} ${Math.round(r.width)}x${Math.round(r.height)}`; })
                .filter((s) => { const [w, h] = s.split(' ')[1].split('x').map(Number); return w < 44 || h < 44; }));
            expect(small).toEqual([]);

            // 세 번째를 넣고, 네 번째는 넣지 못한다.
            const addable = panel(page).locator('.cargo-fit-list .cargo-fit-compare[aria-pressed="false"]:not([disabled])');
            await addable.first().click();
            await expect(cards).toHaveCount(3);
            await expect(page).toHaveURL(/cmp=400i(%2C|,)c2-hercules(%2C|,)/);
            await addable.first().click();
            await expect(cards).toHaveCount(3);
            await expect(panel(page).locator('.cargo-fit-status')).toContainText('up to 3 ships');
            await shot(page, `${view.name}-en-compare`);
            await expectNoSidewaysScroll(page);
            await expectAxeClean(page);

            // 카드의 × 로 뺀다.
            await tight.locator('.cargo-fit-remove').click();
            await expect(cards).toHaveCount(2);
            await expect(page).not.toHaveURL(/cmp=400i/);

            // 함선 이름 → 아래 화물칸 보기로 간다. 상자 구성은 주소에 남는다.
            const firstShip = await panel(page).locator('.cargo-fit-list > li').first().getAttribute('data-ship');
            await row(page, firstShip).locator('.cargo-fit-name').click();
            await expect(page).toHaveURL(new RegExp(`ship=${firstShip}(&|$)`));
            await expect(page).toHaveURL(/mix=2x4(%2C|,)16x2/);
            await expect(page.locator('#market-app [data-market-hold] [data-k="hold-title"]')).toBeFocused();
            await expect(panel(page).locator('#cargo-fit-box-16')).toHaveValue('2');
            expect(await tracker.collect()).toEqual([]);
        });

        test('키보드만으로 상자를 넣고 결과까지 간다', async ({ page }) => {
            const tracker = await prepare(page, { ship: 'hull-a' });
            await gotoSection(page, '?lang=ko#market?tab=ships');
            const field = panel(page).locator('#cargo-fit-box-4');
            await field.focus();
            await page.keyboard.type('6');
            await expect(panel(page).locator('[data-fit-total]')).toContainText('24 SCU');
            await page.keyboard.press('Tab');
            await expect(panel(page).locator('[data-k="fit-plus-4"]')).toBeFocused();
            await page.keyboard.press('Enter');
            await expect(field).toHaveValue('7');
            // 시세 화면이 주소를 적은 뒤 다시 그려도 초점과 값이 그대로다.
            await page.waitForTimeout(700);
            await expect(panel(page).locator('[data-k="fit-plus-4"]')).toBeFocused();
            await expect(field).toHaveValue('7');
            await expect(page).toHaveURL(/mix=4x7/);
            await expect(panel(page).locator('.cargo-fit-list > li').first()).toHaveAttribute('data-ship', 'hull-a');
            // 빼기를 0 까지 누르면 초점은 숫자 칸으로 간다 (꺼진 단추에 남지 않는다).
            const minus = panel(page).locator('[data-k="fit-minus-4"]');
            await minus.focus();
            for (let count = 0; count < 7; count += 1) await page.keyboard.press('Enter');
            await expect(field).toHaveValue('0');
            await expect(field).toBeFocused();
            await expect(minus).toBeDisabled();
            expect(await tracker.collect()).toEqual([]);
        });
    });
}

test('운송 계약에서 넘어오면 상자 구성(추정) 또는 총량만 채워진다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const tracker = await prepare(page);
    await gotoSection(page, '?lang=ko#hauling');
    await expect(page.locator('.hauling-table tbody tr').first()).toBeVisible();
    // 미확인 계약까지 펼쳐 두 종류의 링크를 모두 찾는다.
    await page.locator('#hauling-missing').check();
    while (await page.locator('[data-hauling-more]').count()) await page.locator('[data-hauling-more]').click();
    const links = await page.locator('.hauling-link').evaluateAll((items) => items.map((item) => item.getAttribute('href')));
    const withMix = links.find((href) => /[?&]mix=/.test(href));
    const totalOnly = links.find((href) => /[?&]min=1/.test(href));
    expect(withMix, '상한이 적힌 계약은 mix 를 넘긴다').toBeTruthy();
    expect(totalOnly, '"최소 N SCU" 계약은 총량만 넘긴다').toBeTruthy();
    expect(withMix).toMatch(/est=1/);
    expect(totalOnly).not.toMatch(/mix=/);
    expect(links.every((href) => /[?&]box=\d+/.test(href))).toBe(true);

    await gotoSection(page, `?lang=ko${withMix}`);
    await expect(panel(page).locator('[data-fit-est]')).toContainText('추정');
    await expect(panel(page).locator('[data-fit-est]')).toContainText('계약에는 상자 개수가 없어');
    await expect(panel(page).locator('.cargo-fit-list > li').first()).toBeVisible();
    await expect(page.locator('#market-app [data-k="contract-ship"]')).toBeVisible();
    // 손으로 고치면 더는 추정이 아니다.
    await panel(page).locator('[data-k="fit-plus-1"]').click();
    await expect(panel(page).locator('[data-fit-est]')).toHaveCount(0);
    await expect(page).not.toHaveURL(/est=1/);

    await gotoSection(page, `?lang=ko${totalOnly}`);
    await expect(panel(page).locator('[data-fit-total-only]')).toContainText('만 적혀 있어 총량만 채웠습니다');
    await expect(panel(page).locator('#cargo-fit-box-1')).toHaveValue('0');
    const verdicts = await panel(page).locator('.cargo-fit-list > li').evaluateAll((items) => items.map((item) => item.dataset.verdict));
    expect(verdicts.length).toBeGreaterThan(0);
    // 상자 구성을 모르면 "적재 가능"이라고 하지 않는다.
    expect(verdicts.includes('yes')).toBe(false);
    expect(verdicts[0]).toBe('maybe');
    if (SHOTS) await panel(page).screenshot({ path: path.join(SHOTS, 'pc-ko-contract-total-only.png') });
    expect(await tracker.collect()).toEqual([]);
});

test('화물선 선택 탭을 열기 전에는 파일을 받지 않는다', async ({ page }) => {
    const asked = [];
    page.on('request', (request) => { if (/cargo-fit\.(js|css)/.test(request.url())) asked.push(request.url()); });
    await prepare(page);
    await gotoSection(page, '?lang=ko#market');
    await expect(page.locator('#market-app .market-tabs')).toBeVisible();
    expect(asked).toEqual([]);
    await page.locator('#market-app [data-k="tab-ships"]').click();
    await expect(panel(page)).toBeVisible();
    expect(asked.length).toBe(2);
});
