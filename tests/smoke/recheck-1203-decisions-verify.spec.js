// 2026-12-03 결정 사항 — 독립 확인(3차). 네 작업의 결과를 PC(1440x900)·휴대폰(390x844), 한국어·영어로 한 번 더 본다.
// 화면 사진은 VERIFY_SHOTS 환경 변수로 폴더를 줬을 때만 남긴다(평소 시험에서는 사진을 찍지 않는다).
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.VERIFY_SHOTS || '';
const BANNED = new RegExp(['er', 'kul'].join(''), 'i');
const VIEWS = [['pc', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]];
const LANGS = ['ko', 'en'];

async function setup(page, viewport, lang, api = {}) {
    await page.setViewportSize(viewport);
    await page.addInitScript((value) => {
        try { if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', value); } catch (_e) { /* 저장소가 막힌 쪽 */ }
    }, lang);
    await mockApi(page, api);
}
async function shot(page, name) {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const bodyText = (page) => page.evaluate(() => document.body.innerText);

const NOTICES = [
    { id: 'site-new', title: '사이트 새 기능', titleEn: 'New site feature', content: '화면 개선', contentEn: 'Screen polish', tag: '업데이트', tagEn: 'Update', published: true, date: '2026-12-02' },
    { id: 'site-old', title: '점검 기록', titleEn: 'Maintenance log', content: '점검', contentEn: 'Maintenance', tag: '시스템', tagEn: 'System', published: true, date: '2026-12-01' },
    { id: 'fleet-a', title: '합동 작전 안내', titleEn: 'Joint operation', content: '작전 안내', contentEn: 'Operation briefing', tag: '작전', tagEn: 'Operation', pinned: true, published: true, date: '2026-11-20' },
    { id: 'fleet-b', title: '신규 함대원 환영', titleEn: 'Welcome new members', content: '환영', contentEn: 'Welcome', tag: '공지', tagEn: 'Notice', published: true, date: '2026-11-10' },
];

for (const [view, viewport] of VIEWS) {
    for (const lang of LANGS) {
        const id = `${view}-${lang}`;

        test(`첫 화면 (${id}): 함선 카드 글 · 248척 · 실제 연도 · 최신 공지는 함대 공지만`, async ({ page }) => {
            await setup(page, viewport, lang);
            await page.route('**/api/notices*', (route) => route.fulfill({ json: { items: NOTICES } }));
            await gotoSection(page, '');
            const canonical = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'canonical', 'ships-canonical.json'), 'utf8'));
            const official = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'canonical', 'ships-rsi-official.json'), 'utf8'));
            const count = (data) => (Array.isArray(data) ? data : data.ships || data.records || data.items || []).length;
            const total = count(canonical) + count(official);
            await expect(page.locator('[data-landing-count="ships"]')).toHaveText(String(total));
            await expect(page.locator('[data-i18n="landing.ships.desc"]')).toHaveText(lang === 'ko'
                ? '게임 자료 기준 제원·인게임 구매처·한국어 설명까지 한곳에서 확인합니다.'
                : 'Specs from the game files, in-game purchase locations and Korean descriptions, all in one place.');
            const text = await bodyText(page);
            expect(text).not.toMatch(BANNED);
            expect(text).not.toMatch(/29[5-6]\d/);
            expect(text).toContain('2023');
            await expect(page.locator('[data-i18n="footer.copyright"]')).toContainText('© 2023–2026');
            // 최신 공지 자리: 더 새로운 사이트 업데이트가 있어도 함대 공지만 나온다.
            const teaser = page.locator('#home');
            await expect(teaser).toContainText(lang === 'ko' ? '합동 작전 안내' : 'Joint operation');
            await expect(teaser).not.toContainText(lang === 'ko' ? '사이트 새 기능' : 'New site feature');
            await expect(teaser).not.toContainText(lang === 'ko' ? '점검 기록' : 'Maintenance log');
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `home-${id}`);
        });

        test(`공지 (${id}): 탭 두 개 · 기본은 함대 공지 · 주소와 함께 바뀐다`, async ({ page }) => {
            await setup(page, viewport, lang);
            await page.route('**/api/notices*', (route) => route.fulfill({ json: { items: NOTICES } }));
            await gotoSection(page, '#notices');
            const fleet = page.locator('#notice-tab-fleet');
            const site = page.locator('#notice-tab-site');
            await expect(fleet).toHaveAttribute('aria-selected', 'true');
            await expect(fleet).toHaveText(lang === 'ko' ? '함대 공지2' : 'Fleet notices2');
            await expect(site).toHaveText(lang === 'ko' ? '사이트 업데이트2' : 'Site updates2');
            await expect(page.locator('#notices-list .notice-card')).toHaveCount(2);
            await expect(page.locator('#notices-list')).not.toContainText(lang === 'ko' ? '점검 기록' : 'Maintenance log');
            for (const tab of [fleet, site]) {
                const box = await tab.boundingBox();
                expect(box.height).toBeGreaterThanOrEqual(44);
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
            }
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `notices-fleet-${id}`);
            await site.click();
            await expect(site).toHaveAttribute('aria-selected', 'true');
            expect(new URL(page.url()).hash).toBe('#notices?tab=site');
            await expect(page.locator('#notices-list .notice-card')).toHaveCount(2);
            await expect(page.locator('#notices-list')).toContainText(lang === 'ko' ? '점검 기록' : 'Maintenance log');
            await expect(page.locator('#notices-list')).not.toContainText(lang === 'ko' ? '합동 작전 안내' : 'Joint operation');
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `notices-site-${id}`);
            // 새로 고쳐도 같은 탭, 주소만 #notices 로 바꾸면 함대 공지.
            await page.reload();
            await page.waitForFunction(() => Boolean(window.VOLT_APP));
            await expect(page.locator('#notice-tab-site')).toHaveAttribute('aria-selected', 'true');
            await expect(page.locator('#notices.active, #notices:not([hidden])').first()).toBeVisible();
            await page.evaluate(() => { window.location.hash = '#notices'; });
            await expect(page.locator('#notice-tab-fleet')).toHaveAttribute('aria-selected', 'true');
            await expect(page.locator('#notices-list')).toContainText(lang === 'ko' ? '합동 작전 안내' : 'Joint operation');
        });

        test(`가이드 도구 카드 (${id}): 세 장 · 빈 칸 없이 정렬`, async ({ page }) => {
            await setup(page, viewport, lang);
            await gotoSection(page, '#guide');
            const cards = page.locator('#guide .guide-tool-card');
            await expect(cards).toHaveCount(3);
            await cards.first().scrollIntoViewIfNeeded();
            expect(await bodyText(page)).not.toMatch(BANNED);
            const hrefs = await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')));
            expect(hrefs.join(' ')).not.toMatch(BANNED);
            const grid = await page.locator('#guide .guide-tools-grid').boundingBox();
            const boxes = await cards.evaluateAll((nodes) => nodes.map((node) => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
            // 줄마다 카드 폭의 합(+간격)이 격자 폭을 채운다: 오른쪽에 빈 칸이 남지 않는다.
            const rows = new Map();
            for (const box of boxes) rows.set(Math.round(box.y), [...(rows.get(Math.round(box.y)) || []), box]);
            for (const row of rows.values()) {
                const right = Math.max(...row.map((box) => box.x + box.w));
                expect(Math.abs(right - (grid.x + grid.width))).toBeLessThanOrEqual(2);
            }
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `guide-tools-${id}`);
        });

        test(`VOLT AI 손님 (${id}): 안내 카드 · 로그인 단추가 화면 안에 보인다`, async ({ page }) => {
            await setup(page, viewport, lang, { loggedIn: false });
            await page.route('**/api/ai/chat', (route) => (route.request().method() === 'GET'
                ? route.fulfill({ json: { enabled: true, mode: 'data', memberOnly: true, dailyLimit: 200 } })
                : route.fulfill({ status: 401, json: { error: 'login' } })));
            await gotoSection(page, '#ai');
            const card = page.locator('#volt-ai-messages .volt-ai-guest');
            await expect(card).toBeVisible();
            await expect(card).toContainText(lang === 'ko' ? '함대원 전용' : 'members');
            await expect(card.locator('.volt-ai-guest-list li')).toHaveCount(4);
            const login = card.locator('.volt-ai-login-link');
            await expect(login).toHaveAttribute('href', '/auth/discord/login');
            await login.scrollIntoViewIfNeeded();
            await expect(login).toBeInViewport();
            const box = await login.boundingBox();
            expect(box.height).toBeGreaterThanOrEqual(44);
            await expect(card.locator('.volt-ai-join-link')).toHaveAttribute('href', '#join');
            // 가짜 대화 말풍선이 없다.
            await expect(page.locator('#volt-ai-messages .volt-ai-msg')).toHaveCount(0);
            const text = await page.locator('#ai').innerText();
            if (lang === 'en') expect(text).not.toMatch(/[가-힣]/);
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `ai-guest-${id}`);
        });

        test(`일정 시작 시각 (${id}): 한국 시간 표기 · 시각 없는 일정은 그대로`, async ({ page }) => {
            await setup(page, viewport, lang);
            const event = (eventId, extra) => ({ id: eventId, title: `일정 ${eventId}`, titleEn: `Event ${eventId}`, description: '설명', descriptionEn: 'About', type: '작전', status: '예정', published: true, ...extra });
            const items = [
                event('timed', { dateLabel: '2027.05.30', dateLabelEn: '2027-05-30', eventDate: '2027-05-30', startTime: '19:00' }),
                event('plain', { dateLabel: '2027.05.28', dateLabelEn: '2027-05-28', eventDate: '2027-05-28' }),
            ];
            await page.route('**/api/events', (route) => route.fulfill({ json: { items } }));
            await gotoSection(page, '#schedule');
            const row = (eventId) => page.locator(`#schedule-list [data-schedule-event-id="${eventId}"]`);
            await expect(row('timed')).toBeVisible();
            const timed = await row('timed').locator('.schedule-date').innerText();
            const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
            if (lang === 'ko') {
                expect(timed.replace(/\s+/g, ' ').trim()).toBe('2027.05.30 (일) 19:00 KST');
            } else if (zone === 'Asia/Seoul') {
                expect(timed).toContain('19:00 KST');
            } else {
                // 방문자 시간이 먼저, 한국 시간은 둘째 줄.
                expect(timed).toMatch(/\d{2}:\d{2}/);
                await expect(row('timed').locator('.schedule-time-note')).toContainText('19:00 KST');
            }
            const plain = (await row('plain').locator('.schedule-date').innerText()).trim();
            expect(plain).not.toMatch(/KST|\d{2}:\d{2}/);
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `schedule-${id}`);
        });

        test(`장난감 권총 (${id}): 순위 제외 표시 · 1,260 없음`, async ({ page }) => {
            await setup(page, viewport, lang);
            await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {}, byName: [] } }));
            await gotoSection(page, '#gear');
            await expect(page.locator('#gear-app .gear-tabs')).toBeVisible();
            await page.locator('#gear-search').fill(lang === 'ko' ? '장난감' : 'Toy Pistol');
            const rows = page.locator('.gear-list tbody tr');
            await expect(rows).toHaveCount(2);
            await expect(rows.locator('.gear-toy-label')).toHaveText(Array(2).fill(lang === 'ko' ? '장난감 · 순위 제외' : 'Toy · not ranked'));
            await expect(page.locator('.gear-list')).not.toContainText('1,260');
            for (const label of await rows.locator('.gear-toy-label').all()) await expect(label).toBeVisible();
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `gear-toy-${id}`);
            await page.locator('[data-gear-pick="sasu_pistol_toy_01"]').click();
            const detail = page.locator('#gear-app .gear-detail');
            await expect(detail.locator('.gear-toy-note')).toBeVisible();
            await expect(detail).not.toContainText('1,260');
            if (lang === 'en') expect(await detail.locator('.gear-toy-note').innerText()).not.toMatch(/[가-힣]/);
            await shot(page, `gear-toy-detail-${id}`);
        });

        test(`함선 상세 (${id}): 오리온에 컨셉 표시가 제목 아래 보인다`, async ({ page }) => {
            await setup(page, viewport, lang);
            await gotoSection(page, '#ships');
            await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
            await expect.poll(() => page.evaluate(() => Boolean(window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET))).toBe(true);
            await page.locator('#ship-search').fill('Orion');
            await page.locator('#ships-grid [data-ship-id="orion"] .ship-name-btn').click();
            const dialog = page.locator('#global-modal.active .modal-card');
            const badge = dialog.locator('.ship-reader-header .ship-reader-status .ship-rsi-status-concept');
            await expect(badge).toHaveText(lang === 'ko' ? '컨셉 · RSI 공식 사양 · 변경 가능' : 'Concept · Official RSI spec · Subject to change');
            await expect(badge).toBeInViewport();
            const card = await dialog.boundingBox();
            const box = await badge.boundingBox();
            expect(box.x).toBeGreaterThanOrEqual(card.x);
            expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width + 1);
            expect(await dialog.innerText()).not.toMatch(BANNED);
            expect(await sideways(page)).toBeLessThanOrEqual(1);
            await shot(page, `ship-orion-${id}`);
        });
    }
}

test('연혁: 실제 연도로 보이고, 예전에 게임 속 연도로 적힌 CMS 줄도 실제 연도로 바뀐다', async ({ page }) => {
    await setup(page, VIEWS[0][1], 'ko');
    await gotoSection(page, '#about');
    const text = await page.locator('#about').innerText();
    expect(text).toContain('2023.06.18');
    expect(text).not.toMatch(/29[5-6]\d/);
    await shot(page, 'about-pc-ko');
});

test('공유 파일: 네 작업의 글 열쇠가 한국어·영어 사전에 모두 있고, 지운 열쇠는 없다', () => {
    const i18n = fs.readFileSync(path.join(ROOT, 'js', 'i18n.js'), 'utf8');
    for (const key of ['notices.groupsLabel', 'notices.groupFleet', 'notices.groupSite', 'schedule.localTime', 'schedule.kstTitle', 'landing.ships.desc', 'ships.rsiConcept', 'ships.rsiFlightReady']) {
        expect(i18n.split(`'${key}'`).length - 1, key).toBe(2);
    }
    for (const key of [`guide.${['er', 'kul'].join('')}Tool`, 'ships.live.source']) expect(i18n.includes(`'${key}'`), key).toBe(false);
    const css = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
    for (const rule of ['.notice-group-btn', '.volt-ai-guest', '.schedule-time-note', '.ship-reader-status']) expect(css.includes(rule), rule).toBe(true);
    // 내려받을 수 있는 파일(안전장치인 canonical-contract.mjs 제외)에 금지어가 없다.
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
    const served = [path.join(ROOT, 'index.html'), path.join(ROOT, 'sw.js'), path.join(ROOT, 'manifest.json'),
        ...['js', 'css', 'guide', 'data'].flatMap((dir) => walk(path.join(ROOT, dir)))]
        .filter((file) => /\.(?:html|js|mjs|css|json)$/.test(file) && !file.endsWith(path.join('shipdb-rewrite', 'canonical-contract.mjs')));
    const hits = served.filter((file) => BANNED.test(fs.readFileSync(file, 'utf8')));
    expect(hits).toEqual([]);
});
