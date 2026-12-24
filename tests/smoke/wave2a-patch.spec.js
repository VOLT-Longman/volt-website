// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, trackConsoleErrors, newEnglishContext } = require('./helpers');

// wave2a:patch-changes — 패치 변경 사항 화면(#patch): 실제 자료(5.0.205.33738 = 공개 패치 5.0.0),
// 시험 자료로 본 필터·검색·링크·빈 값 표시, 들어가는 길(메뉴·휴대폰 메뉴·허브·푸터·사이트 검색), 언어 바꾸기.
const SHOTS = process.env.WAVE2A_PATCH_SHOTS || '';
const SIZES = [
    { name: 'pc', viewport: { width: 1440, height: 900 } },
    { name: 'phone', viewport: { width: 390, height: 844 } },
];
const REAL = '5.0.205.33738';
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1);
const serious = (results) => results.violations.filter((v) => ['critical', 'serious'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.length}`);

async function shot(page, name) {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

// ── 시험 자료(가짜 빌드 번호 · 가짜 이름) ───────────────────────────────────
const zero = { added: 0, removed: 0, changed: 0 };
const FIXTURE_TOTALS = {
    ships: { added: 0, removed: 0, changed: 1 }, components: { added: 1, removed: 0, changed: 0 }, weapons: zero, armor: { added: 0, removed: 1, changed: 0 },
    blueprints: { added: 0, removed: 0, changed: 1 }, minerals: zero, miningLocations: zero, missions: { ...zero, contractsBefore: 10, contractsAfter: 10 }, commodities: zero,
};
const FIXTURE = {
    schema: 1,
    from: { gameVersion: '9.0.0.100', changelist: '1', builtAt: '2026-01-01T00:00:00.000Z' },
    to: { gameVersion: '9.0.1.200', changelist: '2', builtAt: '2026-02-01T00:00:00.000Z' },
    generatedAt: '2026-02-01T01:00:00.000Z',
    totals: FIXTURE_TOTALS,
    categories: {
        ships: { added: [], removed: [], changed: [{ id: 'test-ship', name: { en: 'Test Ship', ko: '시험 함선' }, link: { ship: 'test-ship', loadout: 'TEST_SHIP' }, changes: [['scm', 220, 230], ['hydrogen', null, 5]] }] },
        components: { added: [{ id: 'TEST_COOLER', name: { en: 'Test Cooler', ko: '시험 냉각기' }, link: { loadout: 'TEST_SHIP' } }], removed: [], changed: [] },
        armor: { added: [], removed: [{ id: 'test_helmet', name: { en: 'Test Helmet', ko: '시험 헬멧' }, link: { gear: 'test_helmet', view: 'armor' } }], changed: [] },
        blueprints: { added: [], removed: [], changed: [{ id: 'BP_TEST', name: { en: 'Test Blueprint', ko: '시험 청사진' }, link: { bp: 'BP_TEST' }, changes: [['time', 60, null]] }] },
    },
};
const FIXTURE_OLD = { ...FIXTURE, from: null, to: FIXTURE.from, totals: Object.fromEntries(Object.keys(FIXTURE_TOTALS).map((key) => [key, zero])), categories: {} };
const FIXTURE_INDEX = {
    schema: 1,
    builds: [
        { to: '9.0.1.200', from: '9.0.0.100', file: '9.0.1.200.json', totals: FIXTURE_TOTALS },
        { to: '9.0.0.100', from: null, file: '9.0.0.100.json', totals: FIXTURE_OLD.totals },
    ],
};

async function mockFixture(page) {
    await page.route('**/data/patch-changes/index.json*', (route) => route.fulfill({ json: FIXTURE_INDEX }));
    await page.route('**/data/patch-changes/9.0.1.200.json*', (route) => route.fulfill({ json: FIXTURE }));
    await page.route('**/data/patch-changes/9.0.0.100.json*', (route) => route.fulfill({ json: FIXTURE_OLD }));
}

// ── 실제 자료 ─────────────────────────────────────────────────────────────
for (const size of SIZES) {
    for (const lang of ['ko', 'en']) {
        test(`#patch 실제 자료 ${size.name} ${lang}: 빌드 이름·분류별 개수·접근성·옆 넘침 없음`, async ({ browser }) => {
            const context = lang === 'en' ? await newEnglishContext(browser, { viewport: size.viewport }) : await browser.newContext({ viewport: size.viewport, locale: 'ko-KR' });
            const page = await context.newPage();
            const errors = trackConsoleErrors(page);
            await mockApi(page, { fleet: true });
            await gotoSection(page, '#patch');
            await expect(page.locator('#patch')).toHaveClass(/active/);
            await expect(page.locator('#patch .section-header h2')).toHaveText(lang === 'en' ? 'Patch changes' : '패치 변경 사항');
            await expect(page).toHaveTitle(lang === 'en' ? /^Patch changes \| / : /^패치 변경 사항 \| /);
            const app = page.locator('#patch-app');
            // 확인된 공개 패치 이름이 있는 빌드: 이름과 빌드 끝 번호.
            await expect(app.locator('.patch-title-line')).toContainText(lang === 'en' ? 'This build: 5.0.0 (build 33738)' : '이번: 5.0.0 (빌드 33738)');
            // 이전 빌드는 공개 패치 이름이 확인되지 않아 짐작한 이름 없이 전체 빌드 번호로 적는다.
            await expect(app.locator('.patch-title-line')).toContainText(lang === 'en' ? 'Compared with: Patch name TBD (build 4.10.201.48085)' : '비교 대상: 패치 이름 미정 (빌드 4.10.201.48085)');
            await expect(app.locator('.patch-title-line')).not.toContainText('과(와)');
            // 빌드 고르기 칸은 짧은 이름이라 휴대폰에서도 잘리지 않는다(전체 이름은 title).
            await expect(app.locator('#patch-build option').first()).toHaveText(lang === 'en' ? 'build 48085 (name TBD) → 5.0.0' : '빌드 48085 (이름 미정) → 5.0.0');
            await expect(app.locator('#patch-build option').nth(1)).toHaveText(lang === 'en' ? '4.10.3 → build 48085 (name TBD)' : '4.10.3 → 빌드 48085 (이름 미정)');
            if (size.viewport.width < 500) expect(await app.locator('#patch-build').evaluate((select) => { const probe = document.createElement('span'); probe.textContent = select.selectedOptions[0].textContent; probe.style.font = getComputedStyle(select).font; probe.style.whiteSpace = 'nowrap'; probe.style.position = 'absolute'; document.body.append(probe); const fits = probe.getBoundingClientRect().width <= select.clientWidth - 24; probe.remove(); return fits; })).toBe(true);
            await expect(app.locator('.v-data-stamp')).toHaveAttribute('data-game-version', REAL);
            // 분류별 개수는 저장소의 변경 자료(data/patch-changes)와 같다.
            const real = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'patch-changes', `${REAL}.json`), 'utf8'));
            await expect(app.locator('.patch-summary-card')).toHaveCount(9);
            for (const [key, row] of Object.entries(real.totals)) {
                const counts = [row.added, row.removed, row.changed];
                await expect(app.locator(`[data-patch-summary="${key}"]`)).toContainText(lang === 'en' ? new RegExp(`${counts[0]}\\D+${counts[1]}\\D+${counts[2]}`) : `추가 ${counts[0]} · 삭제 ${counts[1]} · 변경 ${counts[2]}`);
            }
            await expect(app.locator('.patch-empty')).toHaveCount(0);
            expect(await app.locator('.patch-entry').count()).toBeGreaterThan(0);
            await expect(app.locator('#patch-build option')).toHaveCount(2);
            expect(await noSideScroll(page)).toBe(true);
            await shot(page, `patch-real-${size.name}-${lang}`);
            expect(serious(await new AxeBuilder({ page }).include('#patch').analyze())).toEqual([]);
            expect(errors).toEqual([]);
            await context.close();
        });
    }
}

// ── 시험 자료: 필터 · 검색 · 링크 · 빈 값 ─────────────────────────────────
for (const size of SIZES) {
    test(`#patch 시험 자료 ${size.name}: 분류·종류·검색 필터, 주소 값, 링크, 없는 값`, async ({ page }) => {
        await page.setViewportSize(size.viewport);
        const errors = trackConsoleErrors(page);
        await mockApi(page, { fleet: true });
        await mockFixture(page);
        await gotoSection(page, '#patch');
        const app = page.locator('#patch-app');
        await expect(app.locator('.patch-entry')).toHaveCount(4);
        await expect(app.locator('.patch-title-line strong')).toHaveText('이번: 패치 이름 미정 (빌드 9.0.1.200)');

        // 한국어 이름 + 영문 이름, 바뀐 값 표, 없는 값은 0 이 아니라 "게임 자료에 없음".
        const ship = app.locator('.patch-entry[data-patch-id="test-ship"]');
        await expect(ship.locator('.patch-entry-name')).toHaveText('시험 함선');
        await expect(ship.locator('.patch-entry-en')).toHaveText('Test Ship');
        await expect(ship.locator('tbody tr')).toHaveCount(2);
        await expect(ship.locator('tbody tr').nth(0)).toHaveText(/SCM 속도\s*220\s*230/);
        await expect(ship.locator('tbody tr').nth(1).locator('td').first()).toHaveText('게임 자료에 없음');
        await expect(app.locator('.patch-entry[data-patch-id="BP_TEST"] tbody td').last()).toHaveText('게임 자료에 없음');
        await expect(app.locator('.patch-none')).toHaveCount(2);

        // 다른 도구로 가는 링크.
        await expect(ship.locator('a.patch-link')).toHaveCount(2);
        await expect(ship.locator('a.patch-link').first()).toHaveAttribute('href', '#ships?ship=test-ship');
        await expect(ship.locator('a.patch-link').nth(1)).toHaveAttribute('href', '?loadout=TEST_SHIP#loadout');
        // 삭제된 항목은 지금 자료에 없어 장비 · 로드아웃 화면으로 가는 링크가 죽은 링크가 된다: 달지 않는다.
        await expect(app.locator('.patch-entry[data-patch-id="test_helmet"] a.patch-link')).toHaveCount(0);
        await expect(app.locator('.patch-entry[data-patch-id="BP_TEST"] a.patch-link')).toHaveAttribute('href', '#fabricator?bp=BP_TEST');
        if (size.name === 'phone') expect((await ship.locator('a.patch-link').first().boundingBox()).height).toBeGreaterThanOrEqual(44);

        // 종류 필터.
        await app.locator('[data-patch-kind-filter="removed"]').click();
        await expect(app.locator('[data-patch-kind-filter="removed"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(app.locator('.patch-entry')).toHaveCount(1);
        await expect(app.locator('.patch-entry')).toHaveAttribute('data-patch-kind', 'removed');
        await expect(page).toHaveURL(/#patch\?k=removed$/);
        await app.locator('[data-patch-kind-filter="all"]').click();
        await expect(app.locator('.patch-entry')).toHaveCount(4);

        // 분류 필터(요약 카드와 고르기 상자가 같은 값을 쓴다).
        await app.locator('[data-patch-summary="blueprints"]').click();
        await expect(app.locator('[data-patch-summary="blueprints"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(app.locator('#patch-category')).toHaveValue('blueprints');
        await expect(app.locator('.patch-category')).toHaveCount(1);
        await expect(page).toHaveURL(/#patch\?c=blueprints$/);
        await app.locator('#patch-category').selectOption('');
        await expect(app.locator('.patch-entry')).toHaveCount(4);

        // 이름 검색(한국어·영문 모두), 맞는 것이 없으면 안내.
        await app.locator('#patch-search').fill('냉각기');
        await expect(app.locator('.patch-entry')).toHaveCount(1);
        await expect(app.locator('.patch-entry')).toHaveAttribute('data-patch-id', 'TEST_COOLER');
        await app.locator('#patch-search').fill('test helmet');
        await expect(app.locator('.patch-entry')).toHaveCount(1);
        await expect(app.locator('.patch-entry')).toHaveAttribute('data-patch-id', 'test_helmet');
        await app.locator('#patch-search').fill('없는이름');
        await expect(app.locator('.patch-entry')).toHaveCount(0);
        await expect(app.locator('.patch-empty')).toHaveText('선택한 필터에 맞는 변경 사항이 없습니다.');
        await app.locator('#patch-search').fill('');
        await expect(app.locator('.patch-entry')).toHaveCount(4);

        // 이전 빌드 고르기.
        await app.locator('#patch-build').selectOption('9.0.0.100');
        await expect(app.locator('.patch-title-line')).toContainText('이전 빌드 없음');
        await expect(app.locator('.patch-empty')).toContainText('이전 빌드와 같습니다');
        await expect(page).toHaveURL(/#patch\?b=9\.0\.0\.100$/);

        expect(await noSideScroll(page)).toBe(true);
        await shot(page, `patch-fixture-${size.name}`);
        expect(serious(await new AxeBuilder({ page }).include('#patch').analyze())).toEqual([]);
        expect(errors).toEqual([]);
    });
}

test('#patch 주소 값으로 바로 연다 (분류 · 종류 · 검색)', async ({ page }) => {
    await mockApi(page, { fleet: true });
    await mockFixture(page);
    await gotoSection(page, '#patch?c=ships&k=changed&q=test');
    const app = page.locator('#patch-app');
    await expect(app.locator('.patch-entry')).toHaveCount(1);
    await expect(app.locator('.patch-entry')).toHaveAttribute('data-patch-id', 'test-ship');
    await expect(app.locator('#patch-category')).toHaveValue('ships');
    await expect(app.locator('#patch-search')).toHaveValue('test');
    await expect(app.locator('[data-patch-kind-filter="changed"]')).toHaveAttribute('aria-pressed', 'true');
    // 모르는 값은 버린다.
    await page.evaluate(() => { window.location.hash = '#patch?c=nope&k=nope'; });
    await expect(app.locator('.patch-entry')).toHaveCount(4);
});

test('#patch 자료를 받지 못하면 다시 시도 단추를 보여 준다', async ({ page }) => {
    await mockApi(page, { fleet: true });
    let fail = true;
    await page.route('**/data/patch-changes/index.json*', (route) => (fail ? route.fulfill({ status: 500, body: 'no' }) : route.fulfill({ json: FIXTURE_INDEX })));
    await page.route('**/data/patch-changes/9.0.1.200.json*', (route) => route.fulfill({ json: FIXTURE }));
    await gotoSection(page, '#patch');
    const app = page.locator('#patch-app');
    await expect(app.getByRole('alert')).toBeVisible();
    fail = false;
    await app.getByRole('button', { name: '다시 시도' }).click();
    await expect(app.locator('.patch-entry')).toHaveCount(4);
});

// ── 들어가는 길 ───────────────────────────────────────────────────────────
test('들어가는 길: 함선 메뉴 · 푸터 · 허브 카드', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, { fleet: true });
    await gotoSection(page, '');
    await page.locator('#nav-ships-toggle').click();
    const link = page.locator('#nav-ships-menu a[data-section="patch"]');
    await expect(link).toBeVisible();
    await expect(link).toHaveText('패치 변경 사항');
    await link.click();
    await expect(page.locator('#patch')).toHaveClass(/active/);
    await expect(page.locator('#nav-ships-toggle')).toHaveClass(/nav-active/);
    await expect(link).toHaveAttribute('aria-current', 'page');

    await expect(page.locator('.footer-section a[href="#patch"]')).toHaveCount(1);
    await page.evaluate(() => { window.location.hash = '#hub'; });
    const card = page.locator('#hub .hub-tool[href="#patch"]');
    await expect(card).toHaveCount(1);
    await card.click();
    await expect(page.locator('#patch')).toHaveClass(/active/);
});

test('들어가는 길: 휴대폰 메뉴', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, { fleet: true });
    await gotoSection(page, '');
    await page.locator('#hamburger').click();
    const link = page.locator('#mobileMenu a[data-section="patch"]');
    await expect(link).toHaveCount(1);
    await link.click();
    await expect(page.locator('#patch')).toHaveClass(/active/);
    expect(await noSideScroll(page)).toBe(true);
});

for (const [lang, query] of [['ko', '패치'], ['en', 'patch']]) {
    test(`사이트 검색 (${lang}): "${query}" 로 이 화면이 나온다`, async ({ browser }) => {
        const context = lang === 'en' ? await newEnglishContext(browser) : await browser.newContext({ locale: 'ko-KR' });
        const page = await context.newPage();
        await mockApi(page, { fleet: true });
        await gotoSection(page, '');
        await page.locator('#header-search-toggle, #search-toggle').locator('visible=true').first().click();
        await page.locator('#global-search-input').fill(query);
        const result = page.locator('#search-results [data-search-section="patch"]').first();
        await expect(result).toBeVisible();
        await expect(result).toContainText(lang === 'en' ? 'Patch changes' : '패치 변경 사항');
        await result.click();
        await expect(page.locator('#patch')).toHaveClass(/active/);
        await context.close();
    });
}

test('언어를 바꾸면 화면 글자도 바뀐다', async ({ page }) => {
    await mockApi(page, { fleet: true });
    await mockFixture(page);
    await gotoSection(page, '#patch');
    const app = page.locator('#patch-app');
    await expect(app.locator('.patch-entry[data-patch-id="test-ship"] .patch-entry-name')).toHaveText('시험 함선');
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(page.locator('#patch .section-header h2')).toHaveText('Patch changes');
    await expect(app.locator('.patch-entry[data-patch-id="test-ship"] .patch-entry-name')).toHaveText('Test Ship');
    await expect(app.locator('.patch-entry[data-patch-id="test-ship"] tbody tr').nth(1).locator('td').first()).toHaveText('Not in game data');
    await expect(app.locator('.patch-title-line strong')).toHaveText('This build: Patch name TBD (build 9.0.1.200)');
});

test('화면 코드는 innerHTML 을 쓰지 않는다', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'patch.js'), 'utf8');
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
});
