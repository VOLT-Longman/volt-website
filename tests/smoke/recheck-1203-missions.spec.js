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
    await expect(copy).toHaveText('텍스트로 복사', { timeout: 5000 });
    expect(problems).toEqual([]);
});

test('H05 · H06 제작: "획득 경로 미확인" 탭 이름과, 탭 안의 두 보기 단추에 선택 표시가 있다', async ({ page }) => {
    await open(page, PC, '?lang=ko#fabricator');
    await expect(fab(page).locator('.fab-tabs')).toBeVisible({ timeout: 20000 });
    await expect(fab(page).getByRole('button', { name: '획득 경로 미확인', exact: true })).toBeVisible();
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

// ── 2차 마무리 (2026-12-03) ─────────────────────────────────────────────────
const koTitle = (c) => (data.texts[c.t]?.[1] || data.texts[c.t]?.[0] || '');
const chipLabels = (page, key) => page.locator(`[data-ms-chip="${key}"]`).evaluateAll((chips) => chips.map((chip) => chip.textContent.trim()));

test('H07 임무 거르기: 이벤트 칩은 게임 글의 이벤트 이름, 뜻 모를 임무 종류에는 설명이 붙는다', async ({ page }) => {
    const problems = await open(page, PC, '?lang=ko#missions');
    await missionsReady(page);
    await page.locator('[data-ms-filters] > summary').click();
    await page.locator('[data-ms-fold="ev"] > summary').click();
    const events = await chipLabels(page, 'ev');
    // 이벤트 임무 제목이 모두 같은 머리말로 시작하면 그 머리말이 이벤트 이름이다 (예: '연합 구호: …').
    const heads = {};
    for (const c of data.contracts) {
        for (const id of c.ev || []) {
            if (!heads[id]) heads[id] = new Set();
            heads[id].add(/^([^:{]+):/.exec(koTitle(c))?.[1].trim() || '');
        }
    }
    const named = Object.values(heads).filter((set) => set.size === 1 && [...set][0]).map((set) => [...set][0]);
    expect(named.length).toBeGreaterThan(2);
    for (const name of named) expect(events).toContain(name);
    expect(events.length).toBe(Object.keys(heads).length);
    expect(new Set(events).size).toBe(events.length);
    // 내부 이름을 띄어 쓴 영어(Clean Air, Ro X …)는 남지 않는다.
    for (const id of Object.keys(heads)) expect(events).not.toContain(data.scenarios[id].name.replace(/_(Mission)?Scenario$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '));
    for (const label of events) expect(label).toMatch(/[가-힣]/);

    const types = await chipLabels(page, 'type');
    const local = data.contracts.filter((c) => c.type === 'Local');
    const localCon = [...new Set(local.map((c) => data.texts[c.con][1]))];
    expect(localCon).toHaveLength(1);
    expect(types).toContain(`${data.types.Local.ko} (${localCon[0]})`);
    expect(types.some((label) => label.startsWith(`${data.types.Priority.ko} (`))).toBe(true);
    expect(types.some((label) => label.startsWith(`${data.types.Courier.ko} (`))).toBe(true);
    expect(types).toContain(data.types.Delivery.ko);

    // 카드의 의뢰처 이름은 칩과 같은 표기다 (한 의뢰처에 한글 표기가 둘이어도 하나로).
    await page.locator('[data-ms-fold="con"] > summary').click();
    const contractors = await chipLabels(page, 'con');
    const event = Object.keys(heads).find((id) => data.contracts.some((c) => c.ev?.includes(id) && c.by));
    await gotoSection(page, `?lang=ko#missions?ev=${event}`);
    await expect(page.locator('.missions-tile').first()).toBeVisible();
    for (const sub of await page.locator('.missions-tile .missions-sub').allTextContents()) expect(contractors).toContain(sub.split(' · ')[0]);
    expect(problems).toEqual([]);
});

test('H07 영어: 임무 종류 이름은 모두 대문자로 시작한다', async ({ page }) => {
    await open(page, PC, '?lang=en#missions');
    await missionsReady(page);
    await page.locator('[data-ms-filters] > summary').click();
    const types = await chipLabels(page, 'type');
    expect(types.length).toBeGreaterThan(10);
    for (const label of types) expect(label).toMatch(/^[A-Z]/);
});

test('H12 PC 제작: 상세는 페이지와 함께 스크롤되고, 목록 칸만 머리줄 아래에 붙어 따로 스크롤된다', async ({ page }) => {
    const problems = await open(page, PC, '?lang=ko#fabricator?bp=BP_CRAFT_Mining_Laser_THCN_Helix_S1');
    await expect(page.locator('#fab-detail-title')).toBeVisible({ timeout: 20000 });
    const detail = fab(page).locator('.fab-detailpane');
    const list = fab(page).locator('.fab-listpane');
    // 상세 칸에는 안쪽 스크롤이 없다.
    expect(await detail.evaluate((node) => [getComputedStyle(node).overflowY, node.scrollHeight - node.clientHeight])).toEqual(['visible', 0]);
    expect(await list.evaluate((node) => getComputedStyle(node).position)).toBe('sticky');
    // 임무 목록을 펴서 상세가 화면보다 길어져도 페이지 하나만 내리면 끝까지 보인다.
    await fab(page).locator('[data-act="missions"]').first().click();
    await expect(fab(page).locator('a.fab-link[data-mission-preview]').first()).toBeVisible();
    expect(await detail.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(900);
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect.poll(() => list.evaluate((node) => Math.round(node.getBoundingClientRect().top))).toBe(96);
    expect(await list.evaluate((node) => Math.round(node.getBoundingClientRect().bottom))).toBeLessThanOrEqual(900);
    expect(await detail.evaluate((node) => Math.round(node.getBoundingClientRect().top))).toBeLessThan(0);
    expect(problems).toEqual([]);
});

test('H15 운송 계약: 탭 줄 오른쪽에 주소 복사 단추가 있고, 고른 조건이 주소에 담겨 그대로 다시 열린다', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const problems = await open(page, PC, '?lang=ko#missions?tab=hauling');
    await expect(page.locator('#hauling-app .hauling-table')).toBeVisible({ timeout: 20000 });
    const share = page.locator('#hauling-share');
    await expect(share).toHaveText('이 화면 주소 복사');
    // 임무 화면의 단추와 같은 자리: 탭 줄과 같은 줄, 오른쪽 끝.
    const boxes = await page.evaluate(() => ['#hauling .tool-view-links', '#hauling-share'].map((selector) => { const box = document.querySelector(selector).getBoundingClientRect(); return { top: box.top, bottom: box.bottom, right: box.right, left: box.left }; }));
    expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].top);
    expect(boxes[1].bottom).toBeLessThanOrEqual(boxes[0].bottom);
    expect(boxes[1].left).toBeGreaterThan(boxes[0].right);

    await page.locator('#hauling-kind').selectOption('solar');
    await page.locator('#hauling-missing').check();
    await page.locator('.hauling-rank').nth(1).click();
    await expect(page).toHaveURL(/#missions\?all=1&kind=solar&rank=1&tab=hauling$/);
    const count = await page.locator('.hauling-count').innerText();
    await share.click();
    await expect(page.locator('#hauling-share-status')).toHaveText('주소를 복사했습니다.');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(page.url().replace('?lang=ko', ''));

    // 복사한 주소를 새로 열면 같은 조건 · 같은 결과다.
    await page.goto('about:blank');
    await gotoSection(page, `?lang=ko${new URL(copied).hash}`);
    await expect(page.locator('#hauling-kind')).toHaveValue('solar');
    await expect(page.locator('#hauling-rank')).toHaveValue('1');
    await expect(page.locator('#hauling-missing')).toBeChecked();
    await expect(page.locator('.hauling-count')).toHaveText(count);

    // 자료에 없는 값은 조용히 버린다.
    await page.goto('about:blank');
    await gotoSection(page, '?lang=ko#missions?tab=hauling&by=__proto__&kind=nope&rank=99');
    await expect(page.locator('#hauling-app .hauling-table')).toBeVisible();
    await expect(page.locator('#hauling-by')).toHaveValue('');
    await expect(page.locator('#hauling-kind')).toHaveValue('');
    await expect(page.locator('#hauling-rank')).toHaveValue('');
    expect(problems).toEqual([]);
});

test('H15 휴대폰: 운송 계약의 주소 복사 단추는 탭 줄 바로 아래 한 줄을 차지한다', async ({ page }) => {
    await open(page, PHONE, '?lang=ko#missions?tab=hauling');
    await expect(page.locator('#hauling-app .hauling-table')).toBeAttached({ timeout: 20000 });
    const boxes = await page.evaluate(() => ['#hauling .tool-view-links', '#hauling-share'].map((selector) => { const box = document.querySelector(selector).getBoundingClientRect(); return { top: box.top, bottom: box.bottom, width: box.width }; }));
    expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom);
    expect(boxes[1].width).toBeGreaterThan(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
});

test('N42 제작: 청사진 묶음 이름이 서로 겹치지 않고, 주는 쪽이 없으면 그렇다고 적혀 있다', async ({ page }) => {
    const problems = await open(page, PC, '?lang=ko#fabricator?tab=pools');
    const rows = fab(page).locator('.fab-listpane .fab-row');
    await expect(rows.first()).toBeVisible({ timeout: 20000 });
    // 주는 쪽 자료(pool-givers.json)를 받은 뒤의 이름을 본다.
    await expect(fab(page).locator('.fab-list [data-act="pool"]', { hasText: ' 보상 · ' }).first()).toBeVisible();
    const list = await rows.evaluateAll((nodes) => nodes.map((node) => [node.querySelector('.fab-rowname').textContent, node.querySelector('.fab-meta').textContent]));
    expect(list.length).toBeGreaterThan(100);
    expect(new Set(list.map(([name]) => name)).size).toBe(list.length);
    for (const [name, meta] of list) expect(name.includes(' 보상 · ') || meta.includes('주는 임무 자료에 없음'), name).toBe(true);
    expect(problems).toEqual([]);
});

test('H04 · H05 제작: 기본 품질에서는 "보정값 0%" 줄이 없고, 얻는 법 모르는 청사진 줄에는 담기 단추가 없다', async ({ page }) => {
    const problems = await open(page, PC, '?lang=ko#fabricator?bp=BP_CRAFT_Mining_Laser_THCN_Helix_S1');
    const detail = fab(page).locator('.fab-detail');
    await expect(page.locator('#fab-detail-title')).toBeVisible({ timeout: 20000 });
    const delta = detail.locator('.fab-delta').first();
    await expect(delta).toBeHidden();
    await expect(detail).not.toContainText('보정값 0%');
    await detail.locator('#fab-quality').fill('1000');
    await expect(delta).toHaveText(/^품질 500 대비 보정값 [+-][\d.]+%$/);

    await fab(page).locator('.fab-tabs [data-id="unavailable"]').click();
    await expect(fab(page).locator('.fab-list .fab-row').first()).toBeVisible();
    await expect(fab(page).locator('.fab-list [data-act="add"]')).toHaveCount(0);
    // 상세에서는 재료 목록에 담을 수 있다 (재료는 자료에 적혀 있다).
    await fab(page).locator('.fab-list [data-act="bp"]').first().click();
    await expect(fab(page).locator('.fab-detail [data-act="add"]')).toBeVisible();
    expect(problems).toEqual([]);
});

test('3차 임무 목록: 보수 금액을 모르면 카드와 표 모두 "게임 자료에 없음"이라고 적고, "—" 안내 줄은 없다', async ({ page }) => {
    const problems = await open(page, PC, '#missions');
    await missionsReady(page);
    const unknownPay = page.locator('.missions-tile .missions-facts dd.is-unknown').first();
    await expect(unknownPay).toHaveText('게임 자료에 없음');
    await expect(page.locator('.missions-tile .missions-facts dd').filter({ hasText: /^—$/ })).toHaveCount(0);
    await expect(page.locator('#missions-app .missions-source')).not.toContainText('—로 표시');
    await page.locator('[data-ms-view="table"]').click();
    await expect(page.locator('.missions-table td.is-unknown').first()).toHaveText('게임 자료에 없음');
    expect(problems).toEqual([]);
});

test('3차 휴대폰: 정렬 기본값 이름이 잘리지 않고, 탭 네 개가 모두 화면 안에 보인다', async ({ page }) => {
    await open(page, PHONE, '#missions');
    await missionsReady(page);
    const sort = page.locator('#missions-sort');
    await expect(sort.locator('option[value=""]')).toHaveText('기본 (세력·등급 순)');
    await expect(sort.locator('option[value=""]')).toHaveAttribute('title', /이벤트 임무는 뒤/);
    const label = await sort.evaluate((select) => {
        const probe = document.createElement('span');
        const style = getComputedStyle(select);
        probe.style.font = style.font;
        probe.style.position = 'absolute';
        probe.style.whiteSpace = 'nowrap';
        probe.textContent = select.options[select.selectedIndex].text;
        document.body.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return { width, room: select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
    });
    expect(label.width).toBeLessThanOrEqual(label.room);
    const tabs = page.locator('#missions-app .missions-tabs');
    expect(await tabs.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    const boxes = await tabs.locator('.missions-tab').evaluateAll((list) => list.map((tab) => { const box = tab.getBoundingClientRect(); return { left: box.left, right: box.right }; }));
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(PHONE.width);
    }
});

test('3차 제작: ＋ 단추에 풍선말이 있고, 목록 위에 ＋ 단추가 하는 일을 한 줄로 적는다', async ({ page }) => {
    await open(page, PC, '?lang=ko#fabricator');
    const add = fab(page).locator('.fab-list [data-act="add"]').first();
    await expect(add).toBeVisible({ timeout: 20000 });
    await expect(add).toHaveAttribute('title', /^모을 재료 목록에 담기: .+/);
    await expect(fab(page).locator('.fab-addhint')).toHaveText('＋ 단추를 누르면 모을 재료 목록에 담깁니다.');
    // 담을 수 있는 줄이 하나도 없는 목록에서는 안내 줄도 없다.
    await fab(page).locator('.fab-tabs [data-id="unavailable"]').click();
    await expect(fab(page).locator('.fab-list .fab-row').first()).toBeVisible();
    await expect(fab(page).locator('.fab-addhint')).toHaveCount(0);
});
