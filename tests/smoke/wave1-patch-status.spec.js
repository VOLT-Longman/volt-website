// wave1:patch-status — 게임 자료 기준 줄(공개 패치 이름)과 RSI 서버 상태 칩.
const path = require('node:path');
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, trackConsoleErrors, seedLanguage } = require('./helpers');

const SHOTS = process.env.WAVE1_SHOTS || '';
const STATUS_PAGE = 'https://status.robertsspaceindustries.com/';
const VIEWS = [
    { name: 'pc', viewport: { width: 1440, height: 900 } },
    { name: 'phone', viewport: { width: 390, height: 844 } },
];
const LANGS = ['ko', 'en'];
const WORDS = {
    ko: { name: 'RSI 서버', operational: '정상', maintenance: '점검·공지 있음', partial: '일부 장애', major: '장애', unknown: '상태 확인 못 함', time: '12.03 21:40 KST 확인', opens: '공식 상태 페이지 열기 (새 탭)' },
    en: { name: 'RSI servers', operational: 'Operational', maintenance: 'Maintenance or notice', partial: 'Partial outage', major: 'Major outage', unknown: 'Could not check', time: 'checked 12.03 21:40 KST', opens: 'opens the official status page in a new tab' },
};
// 12:40 UTC = 21:40 KST
const status = (overrides = {}) => ({ state: 'operational', incident: null, checkedAt: '2026-12-03T12:40:00.000Z', stale: false, source: STATUS_PAGE, ...overrides });
// 지금 자료(5.0.205.33738)는 RSI 공식 상태 페이지의 배포 공지로 공개 패치 이름 5.0.0 이 확인되어(build-info.json confirmed),
// 이름과 빌드 끝 번호를 적는다. 이름이 확인되지 않은 빌드는 짐작한 이름 대신 전체 빌드 번호와 "패치 이름 미정"을 적는다(STAMP_BUILD_ONLY).
const GAME_VERSION = '5.0.205.33738';
const STAMP = {
    ko: /^게임 자료 기준: 5\.0\.0 \(빌드 33738\) · 2026\.12\.2[3-5] 추출$/,
    en: /^Game data: 5\.0\.0 \(build 33738\) · extracted 2026-12-2[3-5]$/,
};
const STAMP_BUILD_ONLY = {
    ko: /^게임 자료 기준: 빌드 5\.0\.205\.33738 \(패치 이름 미정\) · 2026\.12\.2[3-5] 추출$/,
    en: /^Game data: build 5\.0\.205\.33738 \(patch name not announced\) · extracted 2026-12-2[3-5]$/,
};
const STAMP_NAMED = {
    ko: /^게임 자료 기준: 9\.9\.9 \(빌드 33738\) · 2026\.12\.2[3-5] 추출$/,
    en: /^Game data: 9\.9\.9 \(build 33738\) · extracted 2026-12-2[3-5]$/,
};

async function shot(page, name, locator) {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    const file = path.join(SHOTS, `${name}.png`);
    if (locator) await locator.screenshot({ path: file });
    else await page.screenshot({ path: file });
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth);
async function open(page, context, lang, hash, options = { fleet: true }) {
    if (lang === 'en') await seedLanguage(context, 'en');
    await mockApi(page, options);
    await gotoSection(page, hash);
}

for (const view of VIEWS) {
    for (const lang of LANGS) {
        test.describe(`${view.name} ${lang}`, () => {
            test.use({ viewport: view.viewport });

            test('상태 칩: 첫 화면 공지 줄과 바닥글에 낱말·한국 시각·공식 주소로 나온다', async ({ page, context }) => {
                const errors = trackConsoleErrors(page);
                const calls = [];
                page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/status') calls.push(request.url()); });
                await open(page, context, lang, '');
                const w = WORDS[lang];
                const footer = page.locator('.footer-status a.v-status-chip');
                await expect(footer).toHaveAttribute('data-state', 'operational');
                await expect(footer.locator('.v-status-name')).toHaveText(w.name);
                await expect(footer.locator('.v-status-state')).toHaveText(w.operational);
                await expect(footer.locator('.v-status-time')).toHaveText(w.time);
                await expect(footer).toHaveAttribute('href', STATUS_PAGE);
                await expect(footer).toHaveAttribute('target', '_blank');
                await expect(footer).toHaveAttribute('rel', 'noopener noreferrer');
                await expect(footer).toHaveAccessibleName(`${w.name} ${w.operational} ${w.time} — ${w.opens}`);
                await expect(footer).not.toHaveAttribute('aria-label', /./);
                // 좁은 화면: 점 + 상태만 (시각은 읽어 주는 이름에 있다).
                if (view.name === 'phone') expect((await footer.locator('.v-status-time').boundingBox()).width).toBeLessThanOrEqual(1);
                else await expect(footer.locator('.v-status-time')).toBeVisible();

                const hero = page.locator('.hero-news-heading a.v-status-chip');
                await expect(page.locator('#hero-news')).toBeVisible();
                await expect(hero).toBeVisible();
                await expect(hero.locator('.v-status-state')).toHaveText(w.operational);
                const box = await hero.boundingBox();
                expect(box.height).toBeGreaterThanOrEqual(view.name === 'phone' ? 44 : 32);
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(view.viewport.width);
                // 공지 줄의 다른 글자와 겹치지 않는다.
                const overlap = await page.evaluate(() => {
                    const rects = [...document.querySelector('.hero-news-heading').children].map((node) => node.getBoundingClientRect());
                    return rects.some((a, i) => rects.some((b, j) => j > i && a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1 && a.width > 0 && b.width > 0));
                });
                expect(overlap).toBe(false);
                expect(await noSideScroll(page)).toBe(true);
                await hero.scrollIntoViewIfNeeded();
                await shot(page, `chip-home-${view.name}-${lang}`, page.locator('#hero-news'));

                // 키보드: 칩은 링크라 초점을 받고, 초점 표시가 보인다.
                await footer.focus();
                await expect(footer).toBeFocused();
                await footer.scrollIntoViewIfNeeded();
                expect((await footer.boundingBox()).height).toBeGreaterThanOrEqual(view.name === 'phone' ? 44 : 32);
                expect(await noSideScroll(page)).toBe(true);
                await shot(page, `chip-footer-${view.name}-${lang}`, page.locator('.footer-bottom'));

                // 첫 화면 글자가 서서히 나타나는 중에 axe 가 색 대비를 재면 중간 색(약 4.3:1)을 잡는다. 움직임이 끝난 뒤에 잰다.
                await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || animation.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 10000 });
                const results = await new AxeBuilder({ page }).include('.footer-bottom').include('.hero-news-heading').analyze();
                expect(results.violations.filter((v) => ['critical', 'serious'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
                // 한 번만 묻고, 첫 화면에서는 패치 이름 표를 받지 않는다.
                expect(calls).toHaveLength(1);
                expect(errors).toEqual([]);
            });

            test('자료 기준 줄: 운송 화면에 공개 패치 이름·빌드·추출 날짜가 나온다', async ({ page, context }) => {
                const errors = trackConsoleErrors(page);
                await open(page, context, lang, '#hauling');
                const stamp = page.locator('#hauling-app .v-data-stamp');
                await expect(stamp).toHaveText(STAMP[lang]);
                await expect(stamp).toHaveAttribute('data-game-version', GAME_VERSION);
                await expect(page.locator('#hauling-app')).not.toContainText('4.10.200.58746');
                await stamp.scrollIntoViewIfNeeded();
                expect(await noSideScroll(page)).toBe(true);
                await shot(page, `stamp-hauling-${view.name}-${lang}`);
                const results = await new AxeBuilder({ page }).include('#hauling-app .hauling-sources').analyze();
                expect(results.violations.filter((v) => ['critical', 'serious'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
                expect(errors).toEqual([]);
            });
        });
    }
}

// 도구 화면마다 같은 줄이 한 번 나온다.
const SCREENS = [
    ['#routes', '#routes-app'], ['#market', '#market-app'], ['#tours', '#tours-app'], ['#missions', '#missions-app'],
    ['#fabricator', '#fabricator-app'], ['#mining', '#mining-app'], ['#hauling', '#hauling-app'], ['#gear', '#gear-app'],
    ['#loadout', '#loadout-app'], ['#starmap', '#starmap-app'],
];
for (const [hash, mount] of SCREENS) {
    for (const view of VIEWS) {
        test(`자료 기준 줄: ${hash} (${view.name})`, async ({ page, context }) => {
            await page.setViewportSize(view.viewport);
            await open(page, context, 'ko', hash);
            const stamp = page.locator(`${mount} .v-data-stamp`);
            await expect(stamp).toHaveCount(1, { timeout: 20000 });
            await expect(stamp).toHaveText(STAMP.ko);
            await stamp.scrollIntoViewIfNeeded();
            await expect(stamp).toBeVisible();
            const box = await stamp.boundingBox();
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(view.viewport.width + 1);
            expect(await noSideScroll(page)).toBe(true);
            await shot(page, `stamp-${hash.slice(1)}-${view.name}`);
        });
    }
}

test('자료 기준 줄: 첫 화면에서는 표를 받지 않고, 도구 화면에서 한 번만 받는다', async ({ page, context }) => {
    const calls = [];
    page.on('request', (request) => { if (new URL(request.url()).pathname === '/data/build-info.json') calls.push(request.url()); });
    await open(page, context, 'ko', '');
    await expect(page.locator('.footer-status .v-status-state')).toHaveText('정상');
    expect(calls).toHaveLength(0);
    await page.evaluate(() => { window.location.hash = '#hauling'; });
    await expect(page.locator('#hauling-app .v-data-stamp')).toHaveText(STAMP.ko);
    await page.evaluate(() => { window.location.hash = '#missions'; });
    await expect(page.locator('#missions-app .v-data-stamp')).toHaveText(STAMP.ko);
    expect(calls).toHaveLength(1);
});

test('자료 기준 줄: 언어를 바꾸면 줄과 칩이 함께 바뀐다', async ({ page, context }) => {
    await open(page, context, 'ko', '#hauling');
    await expect(page.locator('#hauling-app .v-data-stamp')).toHaveText(STAMP.ko);
    await expect(page.locator('.footer-status .v-status-state')).toHaveText('정상');
    await page.evaluate(() => window.VOLT_I18N.setLang('en'));
    await expect(page.locator('#hauling-app .v-data-stamp')).toHaveText(STAMP.en);
    await expect(page.locator('.footer-status .v-status-state')).toHaveText('Operational');
    await expect(page.locator('.footer-status .v-status-time')).toHaveText(WORDS.en.time);
});

for (const [label, body] of [
    ['확인되지 않은 이름(confirmed: false)', { schema: 1, builds: { [GAME_VERSION]: { patch: '9.9.9', build: '33738', confirmed: false } } }],
    ['이름 칸이 빈 자동 줄(needsName)', { schema: 1, builds: { [GAME_VERSION]: { patch: null, build: '33738', changelist: '13468618', confirmed: false, needsName: true } } }],
    ['표에 없는 빌드', { schema: 1, builds: {} }],
    ['표를 받지 못함', null],
]) {
    test(`자료 기준 줄: ${label} → 이름을 짐작하지 않고 빌드 번호만`, async ({ page, context }) => {
        await mockApi(page, { fleet: true });
        await page.route('**/data/build-info.json*', (route) => (body ? route.fulfill({ json: body }) : route.fulfill({ status: 500, body: 'no' })));
        await gotoSection(page, '#hauling');
        const stamp = page.locator('#hauling-app .v-data-stamp');
        await expect(stamp).toHaveText(STAMP_BUILD_ONLY.ko);
        await expect(page.locator('#hauling-app')).not.toContainText('9.9.9');
        void context;
    });
}

// wave2a:patch-changes — 확인된 이름이 있으면 그 이름과 끝 번호를 쓴다(시험용 가짜 이름 9.9.9).
for (const lang of LANGS) {
    test(`자료 기준 줄: 확인된 이름이 있으면 이름 (빌드 끝 번호) (${lang})`, async ({ page, context }) => {
        if (lang === 'en') await seedLanguage(context, 'en');
        await mockApi(page, { fleet: true });
        await page.route('**/data/build-info.json*', (route) => route.fulfill({ json: { schema: 1, builds: { [GAME_VERSION]: { patch: '9.9.9', build: '33738', confirmed: true } } } }));
        await gotoSection(page, '#hauling');
        await expect(page.locator('#hauling-app .v-data-stamp')).toHaveText(STAMP_NAMED[lang]);
    });
}

test.describe('상태 칩: 상태별 낱말과 주소', () => {
    const incident = { title: 'Live Service Maintenance', time: '2026-12-03T12:00:00.000Z', link: `${STATUS_PAGE}issues/2026-12-03_live-service-maintenance/` };
    for (const lang of LANGS) {
        for (const state of ['maintenance', 'partial', 'major']) {
            test(`${state} (${lang})`, async ({ page, context }) => {
                if (lang === 'en') await seedLanguage(context, 'en');
                await mockApi(page);
                await page.route('**/api/status', (route) => route.fulfill({ json: status({ state, incident }) }));
                await gotoSection(page, '');
                const chip = page.locator('.footer-status a.v-status-chip');
                await expect(chip).toHaveAttribute('data-state', state);
                await expect(chip.locator('.v-status-state')).toHaveText(WORDS[lang][state]);
                // 풀리지 않은 공지가 있으면 링크만 그 공지로 잇고, RSI 가 쓴 제목은 옮기지 않는다.
                await expect(chip).toHaveAttribute('href', incident.link);
                await expect(chip).not.toContainText('Live Service Maintenance');
                await expect(chip).toHaveAccessibleName(new RegExp(`^${WORDS[lang].name} ${WORDS[lang][state]} `));
                await chip.scrollIntoViewIfNeeded();
                await shot(page, `chip-${state}-${lang}`, page.locator('.footer-bottom'));
                const results = await new AxeBuilder({ page }).include('.footer-bottom').analyze();
                expect(results.violations.filter((v) => ['critical', 'serious'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
            });
        }

        for (const [label, handler] of [
            ['서버가 모른다고 답함', (route) => route.fulfill({ json: status({ state: 'unknown' }) })],
            ['모르는 상태 낱말', (route) => route.fulfill({ json: status({ state: 'sparkling' }) })],
            ['JSON 이 아님', (route) => route.fulfill({ contentType: 'text/html', body: '<html>blocked</html>' })],
            ['연결 끊김', (route) => route.abort()],
        ]) {
            test(`확인 못 함: ${label} (${lang})`, async ({ page, context }) => {
                if (lang === 'en') await seedLanguage(context, 'en');
                await mockApi(page);
                await page.route('**/api/status', handler);
                await gotoSection(page, '');
                const chip = page.locator('.footer-status a.v-status-chip');
                await expect(chip).toHaveAttribute('data-state', 'unknown');
                await expect(chip.locator('.v-status-state')).toHaveText(WORDS[lang].unknown);
                await expect(chip.locator('.v-status-time')).toBeHidden();
                await expect(chip).toHaveAttribute('href', STATUS_PAGE);
                await expect(chip).toHaveAccessibleName(`${WORDS[lang].name} ${WORDS[lang].unknown} — ${WORDS[lang].opens}`);
                if (label === '연결 끊김') { await chip.scrollIntoViewIfNeeded(); await shot(page, `chip-unknown-${lang}`, page.locator('.footer-bottom')); }
            });
        }
    }

    test('공식 주소가 아닌 링크는 쓰지 않는다', async ({ page }) => {
        await mockApi(page);
        await page.route('**/api/status', (route) => route.fulfill({ json: status({ state: 'major', incident: { ...incident, link: 'https://example.com/phish' } }) }));
        await gotoSection(page, '');
        const chip = page.locator('.footer-status a.v-status-chip');
        await expect(chip).toHaveAttribute('data-state', 'major');
        await expect(chip).toHaveAttribute('href', STATUS_PAGE);
    });

    test('도구 화면의 바닥글에도 같은 칩이 있다', async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, '#missions');
        await expect(page.locator('.footer-status a.v-status-chip .v-status-state')).toHaveText('정상');
        await expect(page.locator('a.v-status-chip')).toHaveCount(2);
    });
});
