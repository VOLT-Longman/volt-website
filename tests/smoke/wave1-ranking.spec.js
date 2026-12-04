const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection } = require('./helpers');

// wave1: 함선DB의 순위 · 표로 비교 · 크기 비교 (js/ship-rank.js). 값은 저장소의 게임 자료에서만 온다(네트워크 없음).
const PC = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const STRICT_CSP = [
    "default-src 'self'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self' https://forms.gle",
    "img-src 'self' data: https:", "script-src 'self' https://static.cloudflareinsights.com", "style-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com", "font-src 'self' data:", "object-src 'none'",
].join('; ');
const canonical = require('../../data/canonical/ships-canonical.json');
const app = (page) => page.locator('#ship-rank-app');

async function open(page, hash, { lang = 'ko', mine = 'cutlass-black', csp = false } = {}) {
    const problems = [];
    if (csp) {
        await page.route('**/*', async (route) => {
            if (route.request().resourceType() !== 'document') return route.fallback();
            const response = await route.fetch();
            await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': STRICT_CSP } });
        });
    }
    await mockApi(page);
    await page.addInitScript(({ lang, mine }) => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (event) => window.__cspViolations.push(`${event.violatedDirective} <- ${event.blockedURI || 'inline'}`));
        try {
            if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', lang);
            if (mine && !window.localStorage.getItem('volt-helper-state-v1')) window.localStorage.setItem('volt-helper-state-v1', JSON.stringify({ v: 1, ship: mine, budget: null, system: null, maxAgeDays: 3, time: {} }));
        } catch (_error) { /* storage blocked */ }
    }, { lang, mine });
    page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
    page.on('pageerror', (error) => problems.push(String(error)));
    await gotoSection(page, hash);
    await expect(app(page).locator('.ship-rank-body')).toBeVisible();
    return { problems: async () => [...problems, ...(await page.evaluate(() => window.__cspViolations || []))] };
}
async function noSidewaysOverflow(page) {
    const over = await page.evaluate(() => [document.documentElement.scrollWidth - window.innerWidth, document.body.scrollWidth - window.innerWidth]);
    expect(over[0], '문서가 옆으로 넘침').toBeLessThanOrEqual(1);
    expect(over[1], 'body 가 옆으로 넘침').toBeLessThanOrEqual(1);
}
async function axe(page) {
    const results = await new AxeBuilder({ page }).include('#ship-rank-app').include('#ship-view-tabs').analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.length}`)).toEqual([]);
}
async function touchTargets(page, selector) {
    const small = await page.locator(selector).evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length).map((node) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        // 글자 링크는 padding-block 12 / margin-block -12 로 닿는 자리만 넓힌다: 그 padding 까지가 닿는 자리다.
        return { text: node.textContent.trim().slice(0, 20), height: Math.round(box.height), display: style.display };
    }).filter((item) => item.height < 44));
    expect(small).toEqual([]);
}
const hashParams = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(window.location.hash.split('?')[1] || '')));

test.describe('wave1 순위 (PC)', () => {
    test.use(PC);

    test('순위: 화물 순위 · 내 함선 · 값 없는 함선 수 · 기준과 순서 바꾸기 · 주소', async ({ page }) => {
        const state = await open(page, '#ships?tab=rank');
        // 목록 화면의 조작 줄 · 목록은 숨고 하위 탭이 현재 보기를 알린다.
        await expect(page.locator('#ships-controls')).toBeHidden();
        await expect(page.locator('#ships-grid')).toBeHidden();
        await expect(page.locator('#ship-view-tabs a[aria-current="page"]')).toHaveText('순위');
        const rows = app(page).locator('.ship-rank-row');
        await expect(rows).toHaveCount(30);
        // 저장소 자료에서 직접 센 값과 같아야 한다.
        const cargo = canonical.ships.filter((ship) => Number.isFinite(ship.cargoScu));
        const top = cargo.reduce((best, ship) => (ship.cargoScu > best.cargoScu ? ship : best));
        await expect(rows.first()).toHaveAttribute('data-ship-id', top.id);
        await expect(rows.first().locator('.ship-rank-no')).toHaveText('1위');
        await expect(rows.first().locator('.ship-rank-value')).toHaveText(`${top.cargoScu.toLocaleString('ko-KR')}\u00a0SCU`);
        const summary = await app(page).locator('.ship-rank-summary').textContent();
        const [ranked, missing] = summary.match(/\d+/g).map(Number);
        expect(ranked).toBeGreaterThan(200);
        expect(ranked).toBeLessThanOrEqual(cargo.length);
        expect(missing).toBeGreaterThan(0);
        await expect(app(page).locator('.ship-rank-missing summary')).toContainText(`${missing}척`);
        await expect(app(page).locator('.ship-rank-missing li')).toHaveCount(missing);
        // 같은 값은 같은 순위, 다음 순위는 건너뛴다.
        const numbers = await rows.locator('.ship-rank-no').allTextContents();
        const values = await rows.locator('.ship-rank-value').allTextContents();
        values.forEach((value, index) => { if (index && value === values[index - 1]) expect(numbers[index]).toBe(numbers[index - 1]); });
        expect(numbers[9]).toBe('10위');
        // 내 함선: 위의 한 줄 + (줄 보기로 가면) 목록 안의 왼쪽 막대와 꼬리표.
        const mine = app(page).locator('.ship-rank-mine');
        await expect(mine).toContainText('내 함선');
        await expect(mine).toContainText(/드레이크 커틀러스 블랙: \d+위 \/ \d+척 · 46\u00a0SCU/);
        await mine.locator('.ship-rank-minego').click();
        const mineRow = app(page).locator('.ship-rank-row.is-mine');
        await expect(mineRow).toHaveAttribute('data-ship-id', 'cutlass-black');
        await expect(mineRow.locator('.ship-rank-minetag')).toHaveText('내 함선');
        await expect(mineRow.locator('.ship-rank-open')).toBeFocused();
        expect((await hashParams(page)).n).toBe('60');
        // 기준을 가격으로: 작은 값이 먼저, 단위는 aUEC, 출처 줄에 UEX.
        await app(page).locator('#ship-rank-stat').selectOption('buy');
        await expect(app(page).locator('[data-order="asc"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(rows.first().locator('.ship-rank-value')).toContainText('aUEC');
        await expect(app(page).locator('.ship-rank-source')).toContainText('UEX');
        await expect(app(page).locator('.ship-rank-missing summary')).toContainText('판매처 보고가 없는 함선');
        expect(await hashParams(page)).toEqual({ stat: 'buy', tab: 'rank' });
        await app(page).locator('[data-order="desc"]').click();
        expect(await hashParams(page)).toEqual({ ord: 'desc', stat: 'buy', tab: 'rank' });
        // 기본 장착 자료(실드)도 순위가 나온다.
        await app(page).locator('#ship-rank-stat').selectOption('shield');
        await expect(rows.first().locator('.ship-rank-value')).toContainText('HP');
        await expect(app(page).locator('.ship-rank-source')).toContainText('기본 장비');
        await noSidewaysOverflow(page);
        await axe(page);
        expect(await state.problems()).toEqual([]);
    });

    test('순위: 필터(크기 · 역할 · 제조사 · 출시) → 칩 · 주소 · 공유 주소로 같은 화면', async ({ page }) => {
        await open(page, '#ships?tab=rank');
        const opener = app(page).locator('[data-rk="filter"]');
        await opener.focus();
        await page.keyboard.press('Enter');
        const sheet = app(page).locator('#ship-rank-filter[data-open]');
        await expect(sheet).toBeVisible();
        await sheet.locator('[data-rk="cls:large"]').click();
        await sheet.locator('[data-rk="role:cargo"]').click();
        await sheet.locator('#ship-rank-fly').check();
        await expect(sheet.locator('[data-rank-filter-apply]')).toHaveText(/\d+척 보기/);
        await sheet.locator('[data-rank-filter-apply]').click();
        await expect(sheet).toBeHidden();
        await expect(opener).toBeFocused();
        expect(await hashParams(page)).toEqual({ cls: 'large', fly: '1', role: 'cargo', tab: 'rank' });
        await expect(app(page).locator('.ship-rank-active .v-chip')).toHaveText(['대형×', '화물×', '출시된 함선만×']);
        await expect(app(page).locator('[data-rank-filter-count]')).toHaveText('3');
        const subs = await app(page).locator('.ship-rank-sub').allTextContents();
        expect(subs.length).toBeGreaterThan(3);
        for (const sub of subs) expect(sub).toContain('대형');
        // 필터에 맞지 않는 내 함선은 그렇게 적는다.
        await expect(app(page).locator('.ship-rank-mine')).toContainText('지금 필터에 맞지 않아');
        // 같은 주소로 다시 들어오면 같은 화면.
        const first = await app(page).locator('.ship-rank-row').first().getAttribute('data-ship-id');
        await page.reload();
        await expect(app(page).locator('.ship-rank-row').first()).toHaveAttribute('data-ship-id', first);
        await expect(app(page).locator('.ship-rank-active .v-chip')).toHaveCount(3);
        // 칩을 눌러 하나씩 푼다.
        await app(page).locator('.ship-rank-active .v-chip').first().click();
        expect(await hashParams(page)).toEqual({ fly: '1', role: 'cargo', tab: 'rank' });
        // 모르는 값은 조용히 무시한다.
        await gotoSection(page, '#ships?tab=rank&stat=nope&cls=zzz&sort=bad&x=1');
        await expect(app(page).locator('.v-empty')).toContainText('필터에 맞는 함선이 없습니다');
        await app(page).locator('[data-rk="empty-reset"]').click();
        await expect(app(page).locator('.ship-rank-row')).toHaveCount(30);
        expect(await hashParams(page)).toEqual({ tab: 'rank' });
    });

    test('표로 비교: 열 고르기 · 머리 눌러 정렬 · 첫 열 고정 · CSV 내려받기(CSP 아래)', async ({ page }) => {
        const state = await open(page, '#ships?tab=table', { csp: true });
        const head = app(page).locator('.ship-rank-table thead th');
        await expect(head).toHaveText([/함선/, /제조사/, /크기/, /화물/, /승무원/, /선체 HP/, /실드 총량/, /전투 속도/, /항행 최고 속도/, /최저 구매가/]);
        await expect(app(page).locator('.ship-rank-table tbody tr')).toHaveCount(30);
        await expect(app(page).locator('.ship-rank-table thead th').first()).toHaveCSS('position', 'sticky');
        // 화물 머리: 처음 누르면 큰 값부터, 다시 누르면 작은 값부터.
        const cargoHead = app(page).locator('[data-rk="sort:cargo"]');
        await cargoHead.focus();
        await page.keyboard.press('Enter');
        await expect(app(page).locator('.ship-rank-table thead th[aria-sort="descending"]')).toContainText('화물');
        await expect(app(page).locator('.ship-rank-table tbody tr').first()).toHaveAttribute('data-ship-id', 'hull-c');
        await expect(app(page).locator('[data-rk="sort:cargo"]')).toBeFocused();
        expect((await hashParams(page)).sort).toBe('-cargo');
        await page.keyboard.press('Enter');
        await expect(app(page).locator('.ship-rank-table thead th[aria-sort="ascending"]')).toContainText('화물');
        expect((await hashParams(page)).sort).toBe('cargo');
        // 열 고르기: 질량을 더하고 승무원을 뺀다.
        await app(page).locator('[data-rk="columns"]').click();
        const picker = app(page).locator('#ship-rank-columns[data-open]');
        await picker.locator('#ship-rank-col-mass').check();
        await picker.locator('#ship-rank-col-crew').uncheck();
        await picker.locator('[data-sheet-close].is-primary').click();
        await expect(head).toHaveCount(10);
        await expect(head.nth(8)).toContainText('질량');
        expect((await hashParams(page)).cols).toBe('mfr,cls,cargo,hp,shield,scm,nav,mass,buy');
        // 없는 값은 0 이 아니라 그 말로 적는다.
        await expect(app(page).locator('.ship-rank-table td.is-unknown').first()).toHaveText(/게임 자료에 없음|보고 없음/);
        // CSV: 실제 CSP 머리 아래에서 내려받기 이벤트가 나고, 한글이 깨지지 않게 BOM 으로 시작한다.
        const [download] = await Promise.all([page.waitForEvent('download'), app(page).locator('[data-rk="csv"]').click()]);
        expect(download.suggestedFilename()).toMatch(/^volt-ships-\d{8}\.csv$/);
        const bytes = require('node:fs').readFileSync(await download.path());
        expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
        const lines = bytes.toString('utf8').replace(/^\ufeff/, '').trim().split('\r\n');
        expect(lines[0]).toBe('함선,영문 이름,제조사,크기,화물 (SCU),선체 HP,실드 총량 (HP),전투 속도(SCM) (m/s),항행 최고 속도(NAV) (m/s),질량 (kg),최저 구매가 (aUEC)');
        const total = Number((await app(page).locator('.ship-rank-summary').textContent()).match(/\d+/)[0]);
        expect(lines.length - 1).toBe(total);
        expect(lines.some((line) => /^MISC 헐 C,Hull C,MISC,대형,4608,/.test(line))).toBe(true);
        await expect(app(page).locator('.ship-rank-status')).toContainText('CSV 파일로 내려받았습니다');
        await noSidewaysOverflow(page);
        await axe(page);
        expect(await state.problems()).toEqual([]);
    });

    test('크기 비교: 같은 축척의 상자 · 4척까지 · 눈금 막대 · 빼기 · 주소', async ({ page }) => {
        const state = await open(page, '#ships?tab=size&ids=cutlass-black,carrack,idris-m,aurora-mr,hull-c,nope');
        // 4척까지만, 모르는 id 는 버린다.
        expect((await hashParams(page)).ids).toBe('cutlass-black,carrack,idris-m,aurora-mr');
        await expect(app(page).locator('.ship-rank-picked .v-chip')).toHaveCount(4);
        await expect(app(page).locator('#ship-rank-add')).toBeDisabled();
        await expect(app(page).locator('.ship-rank-caption')).toHaveText('실제 모양이 아닌 길이·폭·높이 상자');
        const dims = Object.fromEntries(canonical.ships.map((ship) => [ship.id, ship.dimensions]));
        const longest = Math.max(...['cutlass-black', 'carrack', 'idris-m', 'aurora-mr'].map((id) => dims[id].length));
        const rects = await app(page).locator('.ship-rank-view').first().locator('.ship-rank-box rect').evaluateAll((nodes) => nodes.map((node) => [Number(node.getAttribute('width')), Number(node.getAttribute('height'))]));
        ['cutlass-black', 'carrack', 'idris-m', 'aurora-mr'].forEach((id, index) => {
            expect(rects[index][0]).toBeCloseTo((dims[id].length / longest) * 1000, 0);
            expect(rects[index][1]).toBeCloseTo((dims[id].beam / longest) * 1000, 0);
        });
        // 화면의 실제 픽셀도 같은 비율이다(두 보기의 폭이 같다).
        const widths = await app(page).locator('.ship-rank-box rect').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
        expect(widths[0] / widths[2]).toBeCloseTo(dims['cutlass-black'].length / dims['idris-m'].length, 1);
        expect(widths[4] / widths[0]).toBeCloseTo(1, 1);
        await expect(app(page).locator('.ship-rank-scalerow p').first()).toHaveText(/눈금 막대 = \d+ m/);
        await expect(app(page).locator('.ship-rank-item.is-mine .ship-rank-minetag').first()).toHaveText('내 함선');
        await expect(app(page).locator('.ship-rank-table tbody tr')).toHaveCount(4);
        // 하나 빼면 다시 고를 수 있고, 내 함선을 뺐으면 "내 함선 추가"가 나온다.
        await app(page).locator('[data-rk="size-rm:cutlass-black"]').click();
        expect((await hashParams(page)).ids).toBe('carrack,idris-m,aurora-mr');
        await expect(app(page).locator('#ship-rank-add')).toBeEnabled();
        await expect(app(page).locator('#ship-rank-add')).toBeFocused();
        await app(page).locator('[data-rk="size-mine"]').click();
        expect((await hashParams(page)).ids).toBe('carrack,idris-m,aurora-mr,cutlass-black');
        await noSidewaysOverflow(page);
        await axe(page);
        expect(await state.problems()).toEqual([]);
    });

    test('들어가는 길: 하위 탭 · 함선 상세의 순위 표시 · 비교 창 → 표 · 목록으로 돌아오기', async ({ page }) => {
        const state = await open(page, '#ships?tab=rank');
        // 목록으로: 목록이 다시 보이고 주소에서 tab 이 빠진다.
        await page.locator('#ship-view-tabs a', { hasText: '함선 목록' }).click();
        await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
        await expect(app(page)).toBeHidden();
        await expect(page.locator('#ship-view-tabs a[aria-current="page"]')).toHaveText('함선 목록');
        expect((await hashParams(page)).tab).toBeUndefined();
        // 목록에서 검색 · 다시 그리기를 해도 주소에 tab 이 생기지 않는다.
        await page.locator('#ship-search').fill('커틀러스 블랙');
        await expect(page.locator('#ships-grid [data-ship-id="cutlass-black"]')).toBeVisible();
        expect(await hashParams(page)).toEqual({ q: '커틀러스 블랙' });
        // 상세 창의 순위 표시 → 그 기준의 순위로 가고 창은 닫힌다.
        await page.locator('#ships-grid [data-ship-id="cutlass-black"] .ship-name-btn').click();
        const badges = page.locator('#global-modal [data-ship-rank-badges] a');
        await expect(badges.first()).toHaveText(/화물 \d+위 \/ \d+척/);
        await expect(badges.last()).toHaveText('크기 비교');
        await page.locator('#global-modal [data-ship-rank-badges] a', { hasText: '항행 최고 속도' }).click();
        await expect(page.locator('#global-modal.active')).toHaveCount(0);
        await expect(app(page).locator('#ship-rank-stat')).toHaveValue('nav');
        expect(await hashParams(page)).toEqual({ stat: 'nav', tab: 'rank' });
        await expect(page.locator('#ships-grid')).toBeHidden();
        // 비교 창 → 표로 비교: 그 함선들만.
        await page.evaluate(() => window.VOLT_SHIPS.openComparisonIds(['cutlass-black', 'carrack', 'aurora-mr']));
        await page.locator('#global-modal a[data-ship-rank-link]', { hasText: '표로 비교' }).click();
        await expect(page.locator('#global-modal.active')).toHaveCount(0);
        await expect(app(page).locator('.ship-rank-table tbody tr')).toHaveCount(3);
        await expect(app(page).locator('.ship-rank-active .v-chip').first()).toContainText('선택 함선 3척만');
        await app(page).locator('[data-rk="rm:ids"]').click();
        await expect(app(page).locator('.ship-rank-table tbody tr')).toHaveCount(30);
        // 뒤로 가기는 앞의 보기로 돌아간다.
        await page.goBack();
        await expect(app(page).locator('#ship-rank-stat')).toHaveValue('nav');
        // 순위 계산(같은 값 = 같은 순위).
        const ranks = await page.evaluate(() => window.VOLT_SHIP_RANK.rankList([{ id: 'a', value: 5 }, { id: 'b', value: 9 }, { id: 'c', value: 5 }, { id: 'd', value: null }, { id: 'e', value: 1 }], true).map((row) => `${row.id}${row.rank}`));
        expect(ranks).toEqual(['b1', 'a2', 'c2', 'e4']);
        expect(await page.evaluate(() => [3, 19, 243, 1000].map((length) => window.VOLT_SHIP_RANK.niceScale(length)))).toEqual([1, 2, 50, 200]);
        expect(await state.problems()).toEqual([]);
    });

    test('게임 자료 이상값(Fury LX 속도): 값은 그대로 보이고 속도 순위 · 순위 배지에서는 뺀다', async ({ page }) => {
        const flagged = canonical.ships.filter((ship) => ship.speedsFlag);
        expect(flagged.map((ship) => ship.id)).toEqual(['fury-lx']);
        // 게임 파일(Controller_Flight_MISC_Fury_LX IFCSParams)에 적힌 그대로다. 다른 값으로 바꾸지 않는다.
        expect(flagged[0].speeds).toEqual({ scm: 900, scmBoostForward: 1280, scmBoostBackward: 900, navMax: 1280 });
        const state = await open(page, '#ships?tab=rank&stat=scm', { mine: 'fury-lx' });
        const rows = app(page).locator('.ship-rank-row');
        const others = canonical.ships.filter((ship) => !ship.speedsFlag && Number.isFinite(ship.speeds?.scm));
        const top = others.reduce((best, ship) => (ship.speeds.scm > best.speeds.scm ? ship : best));
        await expect(rows.first().locator('.ship-rank-value')).toHaveText(`${top.speeds.scm.toLocaleString('ko-KR')} m/s`);
        await expect(app(page).locator('.ship-rank-row[data-ship-id="fury-lx"]')).toHaveCount(0);
        const outlier = app(page).locator('.ship-rank-outlier');
        await expect(outlier).toContainText('순위에서 제외한 게임 자료 이상값 1척');
        await expect(outlier).toContainText('게임 자료에 적힌 값 그대로입니다');
        await expect(outlier.locator('li[data-ship-id="fury-lx"] .ship-rank-value')).toHaveText('900 m/s');
        await expect(app(page).locator('.ship-rank-mine')).toContainText('게임 자료 이상값이라 순위에서 제외했습니다');
        // 회전처럼 속도가 아닌 기준에서는 그대로 순위에 든다.
        await app(page).locator('#ship-rank-stat').selectOption('pitch');
        await expect(app(page).locator('.ship-rank-outlier')).toHaveCount(0);
        await expect(app(page).locator('.ship-rank-mine')).toContainText('위 /');
        // 함선 상세: 속도 배지는 없고, 상세 스펙의 속도 묶음에 안내가 붙는다.
        await page.locator('#ship-view-tabs a', { hasText: '함선 목록' }).click();
        await page.locator('#ship-search').fill('Fury LX');
        await page.locator('#ships-grid [data-ship-id="fury-lx"] .ship-name-btn').click();
        const badges = page.locator('#global-modal [data-ship-rank-badges] a');
        await expect(badges.first()).toBeVisible();
        await expect(badges.filter({ hasText: '항행 최고 속도' })).toHaveCount(0);
        await expect(badges.filter({ hasText: '전투 속도' })).toHaveCount(0);
        await expect(page.locator('#global-modal [data-speeds-flag]')).toContainText('같은 계열 함선과 차이가 커서');
        expect(await state.problems()).toEqual([]);
    });

    test('영어: 세 보기의 글이 영어로 나오고 언어를 바꾸면 다시 그린다', async ({ page }) => {
        const state = await open(page, '#ships?tab=rank', { lang: 'en' });
        await expect(page.locator('#ship-view-tabs a')).toHaveText(['Ship list', 'Ranking', 'Compare', 'Sizes']);
        await expect(app(page).locator('label[for="ship-rank-stat"]')).toHaveText('Rank by');
        await expect(app(page).locator('.ship-rank-row').first().locator('.ship-rank-no')).toHaveText('#1');
        await expect(app(page).locator('.ship-rank-mine')).toContainText(/My ship.*Cutlass Black: #\d+ of \d+/);
        await expect(app(page).locator('.ship-rank-missing summary')).toContainText('without this value in the game data');
        expect(await app(page).textContent()).not.toMatch(/[가-힣]/);
        await axe(page);
        await gotoSection(page, '#ships?tab=table');
        await expect(app(page).locator('.ship-rank-table thead th').nth(3)).toContainText('Cargo');
        expect(await app(page).textContent()).not.toMatch(/[가-힣]/);
        await axe(page);
        await gotoSection(page, '#ships?tab=size&ids=carrack,cutlass-black');
        await expect(app(page).locator('.ship-rank-caption')).toHaveText('Boxes of length, beam and height, not the real outline');
        expect(await app(page).textContent()).not.toMatch(/[가-힣]/);
        await axe(page);
        // 언어 단추로 한국어로.
        await page.evaluate(() => window.VOLT_I18N.setLang('ko'));
        await expect(app(page).locator('.ship-rank-caption')).toHaveText('실제 모양이 아닌 길이·폭·높이 상자');
        expect(await state.problems()).toEqual([]);
    });
});

test.describe('wave1 순위 (휴대폰 390)', () => {
    test.use(PHONE);

    for (const lang of ['ko', 'en']) {
        test(`${lang}: 순위 · 표 · 크기 비교가 화면 안에 들어오고 손가락 자리가 44px 이상`, async ({ page }) => {
            const state = await open(page, '#ships?tab=rank', { lang });
            // 첫 입력(순위 기준)이 스크롤 없이 보인다.
            const statBox = await app(page).locator('#ship-rank-stat').boundingBox();
            expect(statBox.y + statBox.height).toBeLessThan(844);
            await expect(app(page).locator('.ship-rank-row')).toHaveCount(30);
            await touchTargets(page, '#ship-rank-app :is(select, .v-btn, .v-seg > button, summary), #ship-view-tabs a');
            // 필터는 아래 시트로 열린다.
            await app(page).locator('[data-rk="filter"]').click();
            const sheet = app(page).locator('#ship-rank-filter[data-open]');
            await expect(sheet).toHaveCSS('position', 'fixed');
            await touchTargets(page, '#ship-rank-filter :is(.v-chip, select, .v-btn, label.ship-rank-check, .v-sheet-close)');
            await sheet.locator('[data-rk="cls:small"]').click();
            await sheet.locator('[data-rank-filter-apply]').click();
            await expect(app(page).locator('.ship-rank-active .v-chip')).toHaveCount(1);
            await noSidewaysOverflow(page);
            await axe(page);

            await gotoSection(page, '#ships?tab=table');
            // 휴대폰 기본은 세 열(+ 함선 이름). 표는 틀 안에서만 옆으로 민다.
            await expect(app(page).locator('.ship-rank-table thead th')).toHaveCount(4);
            await touchTargets(page, '#ship-rank-app :is(.v-btn, .ship-rank-sort)');
            await noSidewaysOverflow(page);
            await axe(page);

            await gotoSection(page, '#ships?tab=size&ids=cutlass-black,carrack,idris-m,aurora-mr');
            await expect(app(page).locator('.ship-rank-box')).toHaveCount(8);
            const addBox = await app(page).locator('#ship-rank-add').boundingBox();
            expect(addBox.y + addBox.height).toBeLessThan(844);
            await touchTargets(page, '#ship-rank-app :is(select, .v-btn, .v-chip)');
            await noSidewaysOverflow(page);
            await axe(page);
            expect(await state.problems()).toEqual([]);
        });
    }
});
