const { test, expect } = require('@playwright/test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { mockApi, gotoSection } = require('./helpers');

// 2026-12-03 라이브 재점검(임무 · 제작 · 운송 영역)에서 고친 것들의 회귀 테스트.
// 기대값은 data/contracts/missions.json 에서 직접 고른다 (자료가 바뀌어도 테스트가 자료를 따라간다).
const PHONE = { width: 390, height: 844 };
const PC = { width: 1440, height: 900 };
const data = JSON.parse(readFileSync(join(__dirname, '../../data/contracts/missions.json'), 'utf8'));

async function open(page, viewport, hash) {
    const problems = [];
    page.on('pageerror', (error) => problems.push(String(error)));
    await page.setViewportSize(viewport);
    await mockApi(page, { fleet: true });
    await gotoSection(page, hash);
    return problems;
}
const missionsReady = (page) => expect(page.locator('#missions-app .missions-source')).toBeVisible({ timeout: 20000 });
const fab = (page) => page.locator('#fabricator-app');

test('H01 · N45 휴대폰: 임무 목록이 첫 화면에 보이고, 거르기 창의 닫기 단추가 결과 수를 알려 준다', async ({ page }) => {
    const problems = await open(page, PHONE, '#missions');
    await missionsReady(page);
    // 검색 칸 아래 정렬 · 보기 단추가 한 줄이라 첫 임무 카드가 첫 화면 안에 걸린다.
    const firstTile = await page.locator('.missions-tile').first().evaluate((node) => Math.round(node.getBoundingClientRect().top));
    expect(firstTile).toBeLessThan(700);

    await page.locator('[data-ms-filters] > summary').click();
    const done = page.locator('[data-ms-filters] [data-sheet-done]');
    await expect(done).toHaveText(/^결과 [\d,]+개 보기$/);
    const before = await done.textContent();
    // 선택지가 많은 의뢰처 · 조직 · 이벤트는 접혀 있다가, 누르면 펴진다.
    for (const key of ['org', 'con', 'ev']) await expect(page.locator(`[data-ms-fold="${key}"]`)).not.toHaveAttribute('open', '');
    await page.locator('[data-ms-chip="flag"][data-id="bp"]').click();
    await expect(done).not.toHaveText(before);
    await expect(done).toHaveText(/^결과 [\d,]+개 보기$/);
    await expect(page.locator('[data-ms-fcount]')).toBeVisible();

    await page.locator('[data-ms-fold="con"] > summary').click();
    const labels = await page.locator('[data-ms-chip="con"]').evaluateAll((chips) => chips.map((chip) => chip.firstChild.textContent.trim()));
    expect(labels.length).toBeGreaterThan(5);
    // H07: 같은 의뢰처가 두 칩으로 나뉘지 않는다.
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toContain('게임에서 정해지는 의뢰처');
    expect(problems).toEqual([]);
});

test('H02 휴대폰: 표 보기는 임무 이름 칸이 왼쪽에 붙어 있고, 의뢰처 · 종류는 이름 아래에 적힌다', async ({ page }) => {
    await open(page, PHONE, '#missions');
    await missionsReady(page);
    await page.locator('[data-ms-view="table"]').click();
    const wrap = page.locator('.missions-tablewrap').first();
    const head = wrap.locator('tbody tr').first().locator('th');
    await expect(head.locator('.missions-rowsub')).toBeVisible();
    await expect(wrap.locator('thead th').nth(1)).toBeHidden();
    await wrap.evaluate((node) => { node.scrollLeft = 300; });
    const box = await head.evaluate((node) => {
        const own = node.getBoundingClientRect();
        const outer = node.closest('.missions-tablewrap').getBoundingClientRect();
        return { left: Math.round(own.left - outer.left), position: getComputedStyle(node).position };
    });
    expect(box.position).toBe('sticky');
    expect(box.left).toBeLessThanOrEqual(2);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
});

test('H03 임무 상세: 게임 파일 값(꼬리표 · 원본 값)은 접어 두고, 눌러야 보인다', async ({ page }) => {
    const combat = data.contracts.find((x) => data.combats[x.combat]?.ships && x.ev?.length);
    const problems = await open(page, PC, `#missions?m=${combat.id}`);
    await missionsReady(page);
    const detail = page.locator('.missions-detail');
    await expect(detail).toContainText('교전');
    const tags = detail.locator('[data-ms-rawtags]');
    await expect(tags).toHaveCount(1);
    await expect(tags).not.toHaveAttribute('open', '');
    await tags.locator('summary').click();
    await expect(tags).toHaveAttribute('open', '');
    // 상세는 칸이 빈자리 없이 이어지는 한 묶음이다.
    await expect(detail.locator('.missions-blocks')).toHaveCount(1);
    expect(problems).toEqual([]);
});

test('H04 · H08 · N46 제작: 임무 줄은 사람이 읽는 말로 적고, 담기 · 복사 이름이 한 가지다', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const problems = await open(page, PC, '?lang=ko#fabricator?bp=BP_CRAFT_Mining_Laser_THCN_Helix_S1');
    await expect(page.locator('#fab-detail-title')).toBeVisible({ timeout: 20000 });
    await fab(page).locator('[data-act="missions"]').first().click();
    const link = fab(page).locator('a.fab-link[data-mission-preview]').first();
    const row = fab(page).locator('li:has(a.fab-link[data-mission-preview])').first();
    await expect(row).toContainText('행성계');
    await expect(row).toContainText(/나올 확률 [\d.]+%/);
    await expect(row).not.toContainText('묶음을 받을 확률 값');

    // N46: 요약 창의 '자세히 보기'는 같은 탭에서 넘어간다.
    await link.click();
    const details = page.locator('dialog[open]').getByRole('link', { name: '자세히 보기', exact: true });
    await expect(details).not.toHaveAttribute('target', '_blank');
    await page.keyboard.press('Escape');

    const add = fab(page).locator('.fab-detail [data-act="add"]').first();
    await expect(add).toHaveAccessibleName(/모을 재료 목록에 담기/);
    await add.click();
    await fab(page).locator('.fab-tab[data-id="cart"]').click();
    await expect(fab(page).locator('.fab-tab[data-id="cart"]')).toContainText('모을 재료 목록');
    const copy = fab(page).locator('[data-act="cart-copy"]');
    await copy.click();
    // 누른 단추가 잠깐 '복사했습니다'로 바뀐다 (안내 줄이 화면 밖이어도 알 수 있게).
    await expect(copy).toHaveText('복사했습니다');
    expect((await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/)[0]).toBe('VOLT 모을 재료 목록');
    await expect(copy).toHaveText('글자로 복사', { timeout: 5000 });
    expect(problems).toEqual([]);
});

test('H05 · H06 제작: "얻는 법 모름" 탭 이름과, 탭 안의 두 보기 단추에 선택 표시가 있다', async ({ page }) => {
    await open(page, PC, '?lang=ko#fabricator');
    await expect(fab(page).locator('.fab-tabs')).toBeVisible({ timeout: 20000 });
    await expect(fab(page).getByRole('button', { name: '얻는 법 모름', exact: true })).toBeVisible();
    await expect(fab(page).getByRole('button', { name: '제작 불가' })).toHaveCount(0);
    const sub = fab(page).locator('.fab-subtabs');
    await expect(sub.locator('[data-id="list"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(sub.locator('[data-id="pools"]')).toHaveAttribute('aria-pressed', 'false');
    await sub.locator('[data-id="pools"]').click();
    await expect(sub.locator('[data-id="pools"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(sub.locator('[data-id="list"]')).toHaveAttribute('aria-pressed', 'false');
    // N42: 묶음 이름 앞에 주는 쪽이 붙는다.
    await expect(fab(page).locator('.fab-list [data-act="pool"]', { hasText: '레코 바타글리아 보상 · ' }).first()).toBeVisible();
});

test('N14 휴대폰: 위켈로 교환은 10건씩 나오고 "더 보기"로 이어진다', async ({ page }) => {
    const problems = await open(page, PHONE, '?lang=ko#fabricator?tab=trades');
    await expect(fab(page).locator('.fab-trade').first()).toBeVisible({ timeout: 20000 });
    await expect(fab(page).locator('.fab-trade')).toHaveCount(10);
    await expect(fab(page).locator('.fab-count')).toHaveText('69개 중 10개 표시');
    await fab(page).locator('[data-act="more-trades"]').click();
    await expect(fab(page).locator('.fab-trade')).toHaveCount(20);
    // 가져갈 것 · 받는 것은 좁은 화면에서 한 줄에 하나씩 쌓인다.
    const columns = await fab(page).locator('.fab-tradegrid').first().evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(problems).toEqual([]);
});

test('N13 휴대폰: 운송 표의 시간 칸 이름은 "예상 시간"이다', async ({ page }) => {
    await open(page, PHONE, '?lang=ko#hauling');
    const cell = page.locator('#hauling .hauling-table tbody tr').first().locator('td').nth(3);
    await expect(cell).toBeAttached({ timeout: 20000 });
    expect(await cell.evaluate((node) => getComputedStyle(node, '::before').content)).toBe('"예상 시간"');
    await expect(page.locator('#hauling')).not.toContainText('제한 시간');
});
