// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext } = require('./helpers');

// 12/03 결정: 공개 화면과 공개 파일에서 옛 외부 자료 이름과 그 흔적을 모두 걷어낸다.
// 금지어는 이 파일에도 그대로 적지 않는다(저장소 전체 검색에 걸리지 않도록 조합해서 쓴다).
const ROOT = path.join(__dirname, '..', '..');
const BANNED = new RegExp(['er', 'kul'].join(''), 'i');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const KO_DESC = '게임 자료 기준 제원·인게임 구매처·한국어 설명까지 한곳에서 확인합니다.';
const EN_DESC = 'Specs from the game files, in-game purchase locations and Korean descriptions, all in one place.';

test.describe('12/03 결정: 옛 외부 자료 문구·흔적 제거', () => {
    test('홈 함선DB 카드: 게임 자료 기준 설명(한국어) + 기본 숫자가 실제 수록 수와 같다', async ({ page }) => {
        await mockApi(page);
        const shipData = page.waitForResponse((response) => response.url().includes('/data/canonical/ships-canonical.json'), { timeout: 20000 });
        await gotoSection(page, '');
        const card = page.locator('.landing-card[href="#ships"]');
        await expect(card.locator('p')).toHaveText(KO_DESC);
        await expect(card).not.toContainText(BANNED);

        // 정적 기본값(자료가 오기 전에 보이는 숫자) = 자료가 온 뒤의 실제 숫자
        const fallback = /data-landing-count="ships"[^>]*>(\d+)</.exec(read('index.html'));
        expect(fallback).not.toBeNull();
        await card.scrollIntoViewIfNeeded();
        await shipData;
        const count = page.locator('[data-landing-count="ships"]');
        await expect(count).toHaveText(String(fallback[1]), { timeout: 15000 });
        // 게임 파일 221척 + RSI 공식 미출시 함선
        const canonical = JSON.parse(read('data/canonical/ships-canonical.json'));
        const official = JSON.parse(read('data/canonical/ships-rsi-official.json'));
        expect(Number(fallback[1])).toBe(canonical.ships.length + official.records.length);
    });

    test('홈 함선DB 카드: 영어 설명', async ({ browser }) => {
        const context = await newEnglishContext(browser);
        const page = await context.newPage();
        await mockApi(page);
        await gotoSection(page, '');
        const card = page.locator('.landing-card[href="#ships"]');
        await expect(card.locator('p')).toHaveText(EN_DESC);
        await expect(card).not.toContainText(BANNED);
        await context.close();
    });

    test('가이드 추천 도구: 카드 3장, 옛 외부 도구 카드 없음, 줄이 가지런하다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#guide');
        const cards = page.locator('#guide .guide-tool-card');
        await expect(cards).toHaveCount(3);
        await expect(page.locator('#guide .guide-tool-name')).toHaveText(['SC Trade Tools', 'UEX', 'Spectrum']); // wave1:links — #links 목록과 같은 이름
        await expect(page.locator('#guide')).not.toContainText(BANNED);
        const hrefs = await page.locator('#guide a[href]').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
        expect(hrefs.filter((href) => BANNED.test(href || ''))).toEqual([]);

        // 넓은 화면: 세 장이 한 줄, 같은 높이·같은 폭
        await page.setViewportSize({ width: 1280, height: 900 });
        await cards.first().scrollIntoViewIfNeeded();
        const wide = await cards.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }));
        expect(new Set(wide.map((b) => b.top)).size).toBe(1);
        expect(new Set(wide.map((b) => b.w)).size).toBe(1);
        expect(new Set(wide.map((b) => b.h)).size).toBe(1);

        // 휴대폰: 한 줄에 한 장, 가로로 넘치지 않는다
        await page.setViewportSize({ width: 390, height: 844 });
        await cards.first().scrollIntoViewIfNeeded();
        const narrow = await cards.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right) }; }));
        expect(new Set(narrow.map((b) => b.top)).size).toBe(3);
        for (const box of narrow) { expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(390); }
    });

    test('가이드 추천 도구: 영어에서도 3장이고 설명이 영어다', async ({ browser }) => {
        const context = await newEnglishContext(browser);
        const page = await context.newPage();
        await mockApi(page);
        await gotoSection(page, '#guide');
        await expect(page.locator('#guide .guide-tool-card')).toHaveCount(3);
        await expect(page.locator('#guide .guide-tool-desc')).toHaveText(["Compare with VOLT's trade routes", 'Price reports · player marketplace', 'Official forum · patch talk']); // wave1:links
        await context.close();
    });

    test('공개 파일에 금지어가 없다 + 쓰지 않는 번역 키·옛 기본값이 사라졌다', () => {
        const files = ['index.html', 'guide/index.html', 'js/i18n.js', 'js/main.js', 'js/ships.js', 'js/search-modal.js',
            'js/shipdb-manufacturers.js', 'js/shipdb-canonical.js', 'js/landing.js', 'css/styles.css', 'sw.js'];
        for (const file of files) expect(BANNED.test(read(file)), file).toBe(false);
        const i18n = read('js/i18n.js');
        for (const key of ['guide.' + 'er' + 'kulTool', 'ships.live.source']) expect(i18n.includes(key), key).toBe(false);
        expect(i18n.split("'landing.ships.desc'").length - 1).toBe(2);
        expect(read('js/shipdb-canonical.js')).toContain("ship.source || 'game-files'");
        // 이 폴더의 다른 화면 검사(관리자 화면 방지 검사 제외)의 제목·설명에도 없다
        const specs = fs.readdirSync(__dirname).filter((name) => name.endsWith('.spec.js') && !name.startsWith('admin'));
        for (const name of specs) expect(BANNED.test(read('tests/smoke/' + name)), name).toBe(false);
    });

    test('실제 함선 자료의 출처 표시는 모두 game-files 다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const canonical = JSON.parse(read('data/canonical/ships-canonical.json'));
        expect(canonical.source).toBe('game-files');
        expect(canonical.ships.every((ship) => ship.source === 'game-files')).toBe(true);
    });

    test('옛 기준선 자료는 공개 경로에 없고, 사이트가 막는 tests/ 아래에만 있다', async ({ request }) => {
        expect(fs.existsSync(path.join(ROOT, 'data', 'shipdb-rewrite-baseline.json'))).toBe(false);
        expect(fs.existsSync(path.join(ROOT, 'tests', 'fixtures', 'shipdb-rewrite-baseline.json'))).toBe(true);
        const response = await request.get('/data/shipdb-rewrite-baseline.json');
        expect(response.status()).toBe(404);
        const { BASELINE_PATH } = await import(pathToFileURL(path.join(ROOT, 'data', 'shipdb-rewrite', 'canonical-contract.mjs')).href);
        expect(BASELINE_PATH).toBe('tests/fixtures/shipdb-rewrite-baseline.json');
        // 실제 사이트의 차단 규칙(functions/_middleware.js)이 새 위치를 막는다
        const { isRepositoryOnlyPath } = await import(pathToFileURL(path.join(ROOT, 'functions', '_middleware.js')).href);
        expect(isRepositoryOnlyPath('/' + BASELINE_PATH)).toBe(true);
        expect(isRepositoryOnlyPath('/data/canonical/ships-canonical.json')).toBe(false);
        // 공개 화면 코드가 그 파일을 부르지 않는다
        for (const file of ['index.html', 'js/main.js', 'js/ships.js', 'js/shipdb-canonical.js', 'sw.js']) {
            expect(read(file).includes('shipdb-rewrite-baseline'), file).toBe(false);
        }
    });
});
