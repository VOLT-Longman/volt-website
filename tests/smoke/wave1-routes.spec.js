const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, trackConsoleErrors } = require('./helpers');

// 무역 경로(#routes) 1단계 묶음: 빠른 시작(함선 · 예산 → 경로 찾기), 연료 가격(UEX 보고), 관할 · 착륙장 좁히기.
// 터미널 번호는 data/trade/world.json 의 joins.terminals 에 있는 실제 번호다 (게임 자료의 관할 · 착륙장과 이어진다).
//   1 ARC-L1 (UEE, 착륙장 중 · 격납고 대) · 4 ARC-L4 · 12 Area18 (아크콥, 격납고 특대) · 85 Shubin SMCa-8 (착륙장 자료 없음)
//   436 Checkmate · 443 Orbituary (파이로, 러프 & 레디 관할 = UEE 법 밖)
const HOUR = 3600;
const DAY = 24 * HOUR;
const ALL_BOXES = [1, 2, 4, 8, 16, 24, 32];
// 화면 사진은 WAVE1_ROUTES_SHOTS 폴더를 줄 때만 남긴다 (다른 wave1 검사와 같게; CI 에서는 찍지 않는다).
const SHOTS = process.env.WAVE1_ROUTES_SHOTS || '';

function fixtures() {
    const now = Math.floor(Date.now() / 1000);
    const ago = (hours) => now - Math.round(hours * HOUR);
    const fuel = [
        { id: 353, name: 'ARC-L1', live: true, systemId: 68, system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', h: 799, hAt: now - 12 * DAY, q: 1799, qAt: now - 40 * DAY },
        { id: 356, name: 'ARC-L4', live: true, systemId: 68, system: 'Stanton', planet: 'ArcCorp', stationId: 4, station: 'ARC-L4 Faint Glen Station', h: 640 },
        { id: 700, name: 'Checkmate', live: true, systemId: 64, system: 'Pyro', stationId: 100, station: 'Checkmate', h: 300, hAt: now - 2 * DAY, q: 900, qAt: now - 2 * DAY },
        { id: 701, name: 'Closed Stop', live: false, system: 'Pyro', h: 1, q: 1 },
    ];
    // 목록의 "더 보기"를 보려고 곳을 더 채운다 (게임 자료와 이어지지 않는 이름은 UEX 이름 그대로 나온다).
    for (let index = 0; index < 14; index += 1) fuel.push({ id: 800 + index, name: `Rest Stop ${index + 1}`, live: true, system: 'Stanton', outpostId: 900 + index, outpost: `Rest Stop ${index + 1}`, h: 1000 + index, hAt: now - 60 * DAY, q: 3000 - index, qAt: now - 60 * DAY });
    return {
        fuel,
        terminals: [
            { id: 1, type: 'commodity', name: 'Admin - ARC-L1', nick: 'ARC-L1', code: 'ARCL1', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 1, station: 'ARC-L1 Wide Forest Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
            { id: 4, type: 'commodity', name: 'Admin - ARC-L4', nick: 'ARC-L4', code: 'ARCL4', live: true, system: 'Stanton', planet: 'ArcCorp', stationId: 4, station: 'ARC-L4 Faint Glen Station', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
            { id: 12, type: 'commodity', name: 'TDD - Area 18', nick: 'TDD Area 18', code: 'TDA18', live: true, system: 'Stanton', planet: 'ArcCorp', cityId: 1, city: 'Area 18', flags: ['autoLoad', 'freightElevator'], maxBox: 32 },
            { id: 85, type: 'commodity', name: 'Shubin Mining Facility SMCa-8', nick: 'Shubin SMCa-8', code: 'SMCA8', live: true, system: 'Stanton', planet: 'MicroTech', moon: 'Calliope', outpostId: 54, outpost: 'Shubin Mining Facility SMCa-8', flags: ['freightElevator'], maxBox: 24 },
            { id: 436, type: 'commodity', name: 'Checkmate', nick: 'Checkmate', code: 'CHKM', live: true, system: 'Pyro', stationId: 100, station: 'Checkmate', flags: ['freightElevator'], maxBox: 32 },
            { id: 443, type: 'commodity', name: 'Orbituary', nick: 'Orbituary', code: 'ORBT', live: true, system: 'Pyro', stationId: 101, station: 'Orbituary', flags: ['freightElevator'], maxBox: 32 },
        ],
        market: [
            { t: 1, c: 47, buy: 7000, stock: 500, sb: 5, box: ALL_BOXES, at: ago(2) },
            { t: 12, c: 47, sell: 8500, box: ALL_BOXES, at: ago(5) },
            { t: 1, c: 5, buy: 300, stock: 900, sb: 6, box: ALL_BOXES, at: ago(2) },
            { t: 4, c: 5, sell: 420, box: ALL_BOXES, at: ago(1) },
            { t: 85, c: 1, buy: 8000, stock: 46, sb: 2, box: [1, 2, 4, 8, 16], at: ago(30) },
            { t: 12, c: 1, sell: 10000, box: ALL_BOXES, at: ago(5) },
            { t: 436, c: 5, buy: 200, stock: 400, sb: 5, box: ALL_BOXES, at: ago(3) },
            { t: 443, c: 5, sell: 700, box: ALL_BOXES, at: ago(3) },
        ],
        commodities: [
            { id: 47, name: 'Laranite', code: 'LARA', kind: 'Metal', is_illegal: 0 },
            { id: 5, name: 'Aluminum', code: 'ALUM', kind: 'Metal', is_illegal: 0 },
            { id: 1, name: 'Agricium', code: 'AGRI', kind: 'Metal', is_illegal: 0 },
        ],
    };
}

async function prepare(page, { lang = 'ko', state = null, fuel = null } = {}) {
    const data = fixtures();
    const meta = { source: 'uex', cached: true, ttlSeconds: 1800, fetchedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() };
    const calls = { fuel: 0 };
    await mockApi(page, { fleet: true });
    await page.route('**/api/uex/market**', (route) => route.fulfill({ json: { status: 'ok', data: data.market, meta } }));
    await page.route('**/api/uex/terminals**', (route) => route.fulfill({ json: { status: 'ok', data: data.terminals, meta } }));
    await page.route('**/api/uex/commodities', (route) => route.fulfill({ json: { status: 'ok', data: data.commodities, meta } }));
    await page.route('**/api/uex/fuel**', (route) => {
        calls.fuel += 1;
        return fuel ? fuel(route, calls.fuel) : route.fulfill({ json: { status: 'ok', data: data.fuel, meta: { ...meta, ttlSeconds: 21600 } } });
    });
    await page.addInitScript(([language, saved]) => {
        if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', language);
        if (saved && !window.localStorage.getItem('volt-helper-state-v1')) window.localStorage.setItem('volt-helper-state-v1', JSON.stringify(saved));
    }, [lang, state]);
    return calls;
}

const stateOf = (ship) => ({ v: 1, ship, budget: null, system: null, maxAgeDays: 3, time: {}, boxes: null });
const C2 = stateOf('c2-hercules');
const app = (page) => page.locator('#routes-app');
const rows = (page) => page.locator('#routes-table tbody tr');
const row = (page, key) => page.locator(`#routes-table tr[data-route="${key}"]`);
const sharedState = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('volt-helper-state-v1') || 'null'));
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, document.body.scrollWidth - document.body.clientWidth));
async function axe(page) {
    const results = await new AxeBuilder({ page }).include('#routes-app').analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`)).toEqual([]);
}
async function openFilters(page) {
    const panel = page.locator('.routes-filters');
    if (!(await panel.evaluate((node) => node.open))) await panel.locator(':scope > summary').click();
}

test('빠른 시작 (PC · 한국어): 함선 없이 화물칸 크기만 넣어도 경로가 나오고, 함선으로 저장되지 않는다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const calls = await prepare(page);
    await gotoSection(page, '#routes');
    await expect(app(page).getByRole('heading', { name: '빠른 시작' })).toBeVisible();
    await expect(page.getByLabel('내 함선 (화물 SCU)')).toBeVisible();
    await expect(page.locator('#routes-budget')).toBeVisible();
    await expect(app(page).locator('[data-routes-problem="no-ship"]')).toContainText('내 함선을 골라 주세요');

    // 아무것도 고르지 않고 누르면: 까닭을 말하고 함선 칸으로 간다.
    await page.locator('#routes-go').click();
    await expect(page.locator('#routes-quick-need')).toContainText('함선을 고르거나 화물칸 크기를 넣어 주세요');
    await expect(page.locator('#routes-ship')).toBeFocused();

    // 못 읽는 값은 알린다.
    await page.locator('#routes-quick-scu').fill('많이');
    await page.locator('#routes-quick-scu').press('Enter');
    await expect(page.locator('#routes-quick-scu-hint')).toContainText('1 이상의 숫자');
    await expect(page.locator('#routes-table')).toHaveCount(0);

    // 화물칸 100 SCU: 라라나이트 100 SCU × 1,500 = 150,000. 비행 시간은 계산하지 못한다고 말한다.
    await page.locator('#routes-quick-scu').fill('100');
    await page.locator('#routes-go').click(); // 칸에서 나오며 값이 바뀌는 순간에 눌러도 단추가 먹는다
    await expect(row(page, '1-12')).toContainText('라라나이트');
    await expect(row(page, '1-12')).toContainText('100 SCU');
    await expect(row(page, '1-12')).toContainText('150,000');
    await expect(page.locator('#routes-quick-line')).toContainText('화물칸 100 SCU 기준');
    await expect(page.locator('#routes-quick-line')).toContainText('비행 시간');
    await expect(page.locator('#routes-count')).toBeFocused();
    expect((await sharedState(page))?.ship ?? null).toBeNull();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/quick-scu-1440-ko.png` });
    await axe(page);

    // 예산을 적고 곧바로 "경로 찾기": 2m → 285 SCU가 아니라 화물칸 100 SCU 그대로(70만), 초점은 결과로.
    await page.locator('#routes-budget').fill('35만');
    await page.locator('#routes-go').click();
    await expect(row(page, '1-12')).toContainText('50 SCU');
    await expect(page.locator('#routes-count')).toBeFocused();
    expect((await sharedState(page)).budget).toBe(350000);

    // 함선을 고르면 화물칸 칸은 사라지고 함선의 화물칸으로 계산한다. 연료 가격은 아직 받지 않았다.
    await page.locator('#routes-budget').fill('');
    await page.locator('#routes-budget').press('Enter');
    await page.locator('#routes-ship').selectOption('c2-hercules');
    await expect(page.locator('#routes-quick-scu')).toHaveCount(0);
    await expect(row(page, '1-12')).toContainText('500 SCU');
    await expect(app(page).locator('.routes-hold')).toContainText('696 SCU');
    expect(calls.fuel).toBe(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/quick-ship-1440-ko.png` });
    expect(errors).toEqual([]);
});

test('빠른 시작: 키보드만으로 함선 → 예산 → 경로 찾기', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, { state: C2 });
    await gotoSection(page, '#routes');
    await expect(rows(page).first()).toBeVisible();
    await page.locator('#routes-ship').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#routes-ship-info')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#routes-budget')).toBeFocused();
    await page.keyboard.type('2m');
    for (let step = 0; step < 8 && !(await page.locator('#routes-go').evaluate((node) => node === document.activeElement)); step += 1) await page.keyboard.press('Tab');
    await expect(page.locator('#routes-go')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#routes-count')).toBeFocused();
    await expect(row(page, '1-12')).toContainText('427,500');
});

test('경로 자세히: 사는 곳 · 파는 곳의 연료 가격(보고 나이), 관할, 착륙장, 이익 나누기 링크', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const calls = await prepare(page, { state: C2 });
    await gotoSection(page, '#routes');
    await expect(row(page, '1-12')).toBeVisible();
    expect(calls.fuel).toBe(0);
    await page.locator('#routes-open-1-12').click();
    const places = page.locator('#routes-detail .routes-place');
    await expect(places).toHaveCount(2);
    // ARC-L1: 두 연료 모두 보고됨, 나이도 보인다. 관할은 UEE, 착륙장 중 · 격납고 대 → C2(대형)에 맞음(추정).
    await expect(places.nth(0)).toContainText('수소 연료 799 aUEC');
    await expect(places.nth(0)).toContainText('12일 전');
    await expect(places.nth(0)).toContainText('퀀텀 연료 1,799 aUEC');
    await expect(places.nth(0)).toContainText('UEE (UEE 법 적용)');
    await expect(places.nth(0)).toContainText('착륙장 중 · 격납고 대 — 내 함선에 맞음');
    await expect(places.nth(0).locator('.routes-est')).toHaveText('추정');
    // Area18: 연료 보고가 없다 (0으로 적지 않는다).
    await expect(places.nth(1)).toContainText('이 곳의 연료 가격 보고가 UEX에 없습니다');
    await expect(places.nth(1)).toContainText('아크콥 (UEE 법 적용)');
    await expect(places.nth(1)).toContainText('격납고 특대');
    await expect(page.locator('#routes-detail')).not.toContainText('수요');
    expect(calls.fuel).toBe(1);
    // 이익 나누기: 왕복 이익을 넘긴다.
    await expect(page.locator('#routes-to-payout')).toHaveAttribute('href', '#mining?tab=split&total=750000');
    await page.locator('#routes-places-title').scrollIntoViewIfNeeded();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/detail-places-1440-ko.png` });
    await axe(page);

    // "연료 가격 전체 보기" → 자세히를 닫고 맨 아래 목록을 펼친다.
    await page.locator('#routes-fuel-all').click();
    await expect(page).toHaveURL(/#routes\?fuel=1/);
    await expect(page.locator('#routes-fuellist')).toHaveAttribute('open', '');
    await expect(page.locator('#routes-fuel-table tbody tr')).toHaveCount(12);
    // 목록으로 돌아가는 초점이 아니라 펼친 연료 가격 목록으로 가고, 머리글이 위 고정 메뉴에 가리지 않는다.
    await expect(page.locator('#routes-fuel-summary')).toBeFocused();
    const summaryTop = await page.locator('#routes-fuel-summary').evaluate((node) => node.getBoundingClientRect().top);
    expect(summaryTop).toBeGreaterThanOrEqual(56);
    expect(summaryTop).toBeLessThan(900);
    expect(calls.fuel).toBe(1);
    expect(errors).toEqual([]);
});

test('연료 가격 목록 (#routes?fuel=1): 싼 곳부터, 행성계 칩, 줄 세우기, 더 보기, 보고 없는 값', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, { state: C2 });
    await gotoSection(page, '#routes?fuel=1');
    const list = page.locator('#routes-fuellist');
    const body = page.locator('#routes-fuel-table tbody tr');
    await expect(list).toHaveAttribute('open', '');
    await expect(body).toHaveCount(12);
    await expect(list).toBeInViewport();
    // 수소 연료 싼 곳부터: Checkmate 300 → ARC-L4 640 → ARC-L1 799. 라이브에 없는 곳은 빠진다.
    await expect(body.nth(0)).toContainText('체크메이트');
    await expect(body.nth(0)).toContainText('300 aUEC');
    await expect(body.nth(1)).toContainText('ARC-L4');
    await expect(body.nth(1)).toContainText('보고 시각 모름');
    await expect(body.nth(1).locator('td').nth(1)).toHaveText('보고 없음');
    await expect(body.nth(2)).toContainText('799 aUEC');
    await expect(list).not.toContainText('Closed Stop');
    await expect(list).toContainText('연료 가격이 보고된 17곳 가운데 12곳');
    await expect(list).toContainText('어떤 양에 대한 값인지는 UEX 자료에서 확인하지 못했고');
    await expect(list.locator('thead button')).toHaveCount(0); // 줄 세우기는 위의 칸 하나뿐이다
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/fuel-list-1440-ko.png` });
    await axe(page);

    await page.locator('#routes-fuel-more').click();
    await expect(body).toHaveCount(17);
    await expect(page.locator('#routes-fuel-more')).toHaveCount(0);
    await expect(page.locator('#routes-fuel-row-12')).toBeFocused();

    // 행성계 칩: 눌린 상태를 글자 굵기와 aria-pressed 로 알린다.
    await page.locator('#routes-fuel-sys-Pyro').click();
    await expect(body).toHaveCount(1);
    await expect(page.locator('#routes-fuel-sys-Pyro')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#routes-fuel-sys-Pyro')).toBeFocused();
    await page.locator('#routes-fuel-sys-all').click();

    // 퀀텀 연료 싼 곳부터: Checkmate 900 → ARC-L1 1,799 … 보고 없는 ARC-L4 는 맨 뒤.
    await page.locator('#routes-fuel-sort').selectOption('q');
    await expect(body.nth(0)).toContainText('900 aUEC');
    await expect(body.nth(1)).toContainText('1,799 aUEC');
    await page.locator('#routes-fuel-more').click();
    await expect(body.nth(16)).toContainText('ARC-L4');

    // 접으면 주소에서 빠지고, 순위표는 그대로 있다.
    await page.locator('#routes-fuel-summary').click();
    await expect(page).not.toHaveURL(/fuel=1/);
    await expect(row(page, '1-12')).toBeVisible();
    expect(errors).toEqual([]);
});

test('연료 가격을 받지 못하면 까닭과 다시 시도 단추를 보여 주고, 경로 계산은 그대로 된다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const data = fixtures();
    await prepare(page, { state: C2, fuel: (route, count) => (count <= 2 ? route.fulfill({ status: 503, json: { error: 'UEX API request failed' } }) : route.fulfill({ json: { status: 'ok', data: data.fuel, meta: {} } })) });
    await gotoSection(page, '#routes?fuel=1');
    await expect(page.locator('[data-routes-fuel-error]')).toContainText('연료 가격을 받지 못했습니다');
    await expect(row(page, '1-12')).toBeVisible();
    await page.locator('#routes-fuel-retry').click();
    await expect(page.locator('#routes-fuel-table tbody tr')).toHaveCount(12);
});

test('좁히기: 관할(UEE 법 적용 / 밖)과 착륙장(추정) — 모르는 곳은 숨기지 않고 센다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, { state: C2 });
    await gotoSection(page, '#routes');
    await expect(row(page, '1-12')).toBeVisible();
    await expect(row(page, '436-443')).toBeVisible();
    await openFilters(page);

    // UEE 법 밖만: 파이로의 두 정거장 사이 경로만 남는다.
    await page.locator('#routes-law').selectOption('out');
    await expect(page).toHaveURL(/law=out/);
    await expect(row(page, '436-443')).toBeVisible();
    await expect(row(page, '1-12')).toHaveCount(0);
    await expect(page.locator('#routes-filter-title')).toContainText('UEE 법 밖만');
    await page.locator('#routes-law').selectOption('uee');
    await expect(row(page, '1-12')).toBeVisible();
    await expect(row(page, '436-443')).toHaveCount(0);
    await page.locator('#routes-count summary').click();
    await expect(page.locator('#routes-count')).toContainText('관할 조건에 맞지 않는 경로');
    await page.locator('#routes-law').selectOption('');

    // 착륙장: C2(대형)는 격납고 대 이상이면 맞는다고 추정 → 아무것도 빠지지 않고, 착륙장 자료가 없는 Shubin 경로는 그대로 두고 센다.
    await page.locator('#routes-pad').check();
    await expect(page).toHaveURL(/pad=1/);
    await expect(row(page, '1-12')).toBeVisible();
    await expect(row(page, '85-12')).toBeVisible();
    await expect(page.locator('#routes-count')).toContainText('착륙장 크기를 모르는 곳이 낀 경로 1개는 그대로 두었습니다');
    await expect(page.locator('#routes-pad-note')).toContainText('가정했습니다');
    await expect(page.locator('#routes-pad-note')).toContainText('비무장 구역');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/filters-1440-ko.png` });
    await axe(page);

    // 캐피탈(폴라리스)은 특대가 필요하다고 추정: 격납고 대뿐인 ARC-L1 · ARC-L4 · 파이로 정거장을 지나는 경로 5개가 빠지고, 까닭을 센다.
    await page.locator('#routes-ship').selectOption('polaris');
    await expect(row(page, '85-12')).toBeVisible();
    await expect(row(page, '1-12')).toHaveCount(0);
    await expect(page.locator('#routes-count')).toContainText('착륙장이 내 함선보다 작다고 추정한 경로 5개는 뺐습니다');

    // 좁히기 지우기는 두 조건도 지운다.
    await page.locator('#routes-clear').click();
    await expect(page).not.toHaveURL(/pad=1|law=/);
    await expect(row(page, '1-12')).toBeVisible();
    expect(errors).toEqual([]);
});

test('착륙장 좁히기: 함선 크기를 모르면(화물칸 크기만 넣음) 적용하지 않았다고 말한다', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page);
    await gotoSection(page, '#routes?pad=1');
    await page.locator('#routes-quick-scu').fill('64');
    await page.locator('#routes-quick-scu').press('Enter');
    await expect(row(page, '1-12')).toBeVisible();
    await expect(page.locator('#routes-count')).toContainText('함선 크기 등급을 알 수 없어 착륙장 조건은 적용하지 않았습니다');
});

for (const lang of ['ko', 'en']) {
    test(`휴대폰 390×844 (${lang}): 함선 · 예산 · 경로 찾기가 첫 화면에 있고, 옆으로 넘치지 않는다`, async ({ page }) => {
        const errors = trackConsoleErrors(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await prepare(page, { lang, state: C2 });
        await gotoSection(page, '#routes');
        await expect(rows(page).first()).toBeVisible();
        await expect(app(page).getByRole('heading', { name: lang === 'ko' ? '빠른 시작' : 'Quick start' })).toBeVisible();
        for (const id of ['routes-ship', 'routes-budget', 'routes-go']) {
            const box = await page.locator(`#${id}`).boundingBox();
            expect(box.height, id).toBeGreaterThanOrEqual(44);
            expect(box.y + box.height, id).toBeLessThanOrEqual(844);
        }
        await expect(page.locator('#routes-go')).toHaveText(lang === 'ko' ? '경로 찾기' : 'Find routes');
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/quick-390-${lang}.png` });
        await page.locator('#routes-go').click();
        await expect(page.locator('#routes-count')).toBeInViewport();

        // 자세히: 두 곳의 정보가 한 줄씩 쌓인다.
        await page.locator('#routes-open-1-12').click();
        const places = page.locator('#routes-detail .routes-place');
        await expect(places.nth(0)).toContainText(lang === 'ko' ? '수소 연료 799 aUEC' : 'Hydrogen fuel 799 aUEC');
        await expect(places.nth(1)).toContainText(lang === 'ko' ? '보고가 UEX에 없습니다' : 'no fuel price report');
        await expect(places.nth(0)).toContainText(lang === 'ko' ? '내 함선에 맞음' : 'fits my ship');
        await expect(page.locator('#routes-to-payout')).toHaveText(lang === 'ko' ? '수익 나누기' : 'Split the payout');
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        await page.locator('#routes-places-title').scrollIntoViewIfNeeded();
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/detail-places-390-${lang}.png` });
        await axe(page);

        // 연료 가격 목록: 낮은 카드, 칩 줄은 제 안에서만 옆으로 움직인다.
        await page.locator('#routes-fuel-all').click();
        await expect(page.locator('#routes-fuel-table tbody tr')).toHaveCount(12);
        await expect(page.locator('#routes-fuellist')).toContainText(lang === 'ko' ? '수소 연료 싼 곳부터' : 'Cheapest hydrogen fuel first');
        for (const id of ['routes-fuel-sys-all', 'routes-fuel-sort', 'routes-fuel-more']) expect((await page.locator(`#${id}`).boundingBox()).height, id).toBeGreaterThanOrEqual(44);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        await page.locator('#routes-fuellist').scrollIntoViewIfNeeded();
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/fuel-list-390-${lang}.png` });
        await axe(page);

        // 좁히기의 새 칸도 44px, 넘치지 않는다.
        await openFilters(page);
        expect((await page.locator('#routes-law').boundingBox()).height).toBeGreaterThanOrEqual(44);
        await expect(page.locator('label:has(#routes-pad)')).toContainText(lang === 'ko' ? '추정' : 'estimate');
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        expect(errors).toEqual([]);
    });
}

test('PC · 영어: 빠른 시작, 좁히기, 연료 가격의 글이 모두 영어로 나온다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, { lang: 'en' });
    await gotoSection(page, '#routes?fuel=1');
    await expect(app(page).getByRole('heading', { name: 'Quick start' })).toBeVisible();
    await expect(page.getByLabel('My ship (cargo SCU)')).toBeVisible();
    await expect(page.getByLabel('Or enter a hold size only (SCU)')).toBeVisible();
    await page.locator('#routes-quick-scu').fill('100');
    await page.locator('#routes-go').click();
    await expect(page.locator('#routes-quick-line')).toContainText('Calculated for a hold of 100 SCU');
    await expect(row(page, '1-12')).toContainText('Laranite');
    const list = page.locator('#routes-fuellist');
    await expect(list).toContainText('Fuel prices');
    await expect(list).toContainText('12 of 17 places with a reported fuel price');
    await expect(list.locator('thead')).toContainText('Hydrogen fuel');
    await expect(page.locator('#routes-fuel-table tbody tr').nth(1)).toContainText('no report');
    await expect(list).toContainText('did not tell us what amount a price is for');
    await openFilters(page);
    await expect(page.getByLabel('Jurisdiction')).toBeVisible();
    await page.locator('#routes-law').selectOption('out');
    await expect(page.locator('#routes-filter-title')).toContainText('Outside UEE law only');
    await expect(row(page, '436-443')).toBeVisible();
    await expect(page.locator('#routes-pad-note')).toContainText('Armistice zones are not in the game data');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/quick-fuel-1440-en.png`, fullPage: true });
    await axe(page);
    expect(errors).toEqual([]);
});
