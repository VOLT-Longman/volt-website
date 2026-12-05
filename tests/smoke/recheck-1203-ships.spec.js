const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, openShipFilters } = require('./helpers');

// 2026-12-03 라이브 재점검(함선DB)에서 고친 것의 회귀 검사. 값은 저장소의 게임 자료에서만 온다(라이브 가격 · 네트워크 없음).
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const ids = (page) => page.locator('#ships-grid [data-ship-id]').evaluateAll((list) => list.map((item) => item.dataset.shipId));
const shownCount = (page) => page.locator('#ship-results-summary strong').textContent();

async function openShips(page, hash = '#ships') {
    await mockApi(page);
    await gotoSection(page, hash);
    await expect(page.locator('#ships-grid [data-ship-id]').first()).toBeVisible();
    // 구매처 · 제원(지연 로드)이 온 뒤의 다시 그리기가 끝난 상태에서 본다.
    await expect.poll(() => page.evaluate(() => Boolean(window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET))).toBe(true);
}
async function searchShips(page, query) {
    await page.locator('#ship-search').fill(query);
}
async function openDetail(page, id, query) {
    await searchShips(page, query);
    await page.locator(`#ships-grid [data-ship-id="${id}"] .ship-name-btn`).click();
    const dialog = page.locator('#global-modal.active .modal-card');
    await expect(dialog.locator('.ship-reader-header')).toBeVisible();
    await expect.poll(() => dialog.evaluate((card) => card.getAnimations({ subtree: true })
        .filter((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity).length)).toBe(0);
    return dialog;
}
async function openCompare(page, shipIds) {
    await page.evaluate((list) => window.VOLT_SHIPS.openComparisonIds(list), shipIds);
    const dialog = page.locator('#global-modal.active .modal-card');
    await expect(dialog.locator('.stock-comparison table').first()).toBeVisible();
    return dialog;
}

test.describe('재점검 1203 · 함선DB 검색', () => {
    test('D02: 카드에 적힌 이름을 그대로 치면 그 함선이 나온다', async ({ page }) => {
        await openShips(page);
        // 11/20 · 12/03 점검에서 자기 제목으로 못 찾던 함선들. 제목은 화면에 그려진 글을 그대로 쓴다.
        const titles = [
            ['hyun', '가탁 현'], ['tyilui', '가탁 틸루이'], ['basher', '그레이 배셔'], ['mdc', '그레이캣 MDC'], ['600i-explorer', '오리진 600i'],
            ['starlite', 'MISC 스타라이트'], ['zeus-mk2-cl', 'RSI 제우스 Mk II CL'], ['c2-hercules', '크루세이더 C2 허큘리스 스타리프터'],
            ['constellation-aquila', 'RSI 컨스틸레이션 Mk IV 아퀼라'], ['tiburon', '이지스 티뷰론'],
        ];
        for (const [id, title] of titles) {
            await searchShips(page, title);
            await expect(page.locator(`#ships-grid [data-ship-id="${id}"] .ship-name-btn`), title).toHaveText(title);
        }
    });

    test('D06 · D19 · D22: 띄어 쓴 낱말 · 붙여 쓴 이름 · 치는 도중의 한글 · 보이는 글만 찾기', async ({ page }) => {
        await openShips(page);
        const cases = [
            ['Origin 400', '400i'], ['MISC Prospector', 'prospector'], ['anvil carrack', 'carrack'], ['black cutlass', 'cutlass-black'],
            ['f7cm', 'f7c-m-super-hornet-mk-i'], ['커틀러스블랙', 'cutlass-black'],
            // 받침을 치는 도중 · 낱자만 남은 상태 · 첫소리만
            ['컽', 'cutlass-black'], ['커틀ㄹ', 'cutlass-black'], ['ㅋㅌㄹㅅ', 'cutlass-black'],
        ];
        for (const [query, id] of cases) {
            await searchShips(page, query);
            await expect.poll(() => ids(page), { message: query }).toContain(id);
        }
        // 이름이 그대로 맞는 함선이 맨 앞에 온다.
        await searchShips(page, 'Carrack Expedition');
        await expect.poll(async () => (await ids(page))[0]).toBe('carrack-expedition');
        // 한국어 화면에서는 보이지 않는 영문 설명을 뒤지지 않는다: 'hull' 은 이름에 Hull 이 있는 함선이 앞에 오고, 영문 설명만 맞던 함선은 빠진다.
        await searchShips(page, 'hull');
        await expect.poll(async () => (await ids(page)).slice(0, 5).sort()).toEqual(['hull-a', 'hull-b', 'hull-c', 'hull-d', 'hull-e']);
        expect(await ids(page)).not.toContain('600i-explorer');
        await expect(page.locator('#ship-search')).toHaveAttribute('placeholder', '함선명·제조사·역할·설명 검색');
    });
});

test.describe('재점검 1203 · 함선 비교', () => {
    test('D03 · N23 · N25 · N27: 요약 · 가장 높음 표시 · 함선별 칸', async ({ page }) => {
        await openShips(page);
        const dialog = await openCompare(page, ['cutlass-black', 'javelin', 'f7c-hornet-mk-ii']);
        const summary = dialog.locator('.ship-compare-summary article');
        // 소규모/입문 운용은 승무원이 가장 적은 함선이다(구축함이 뽑히지 않는다). 이름은 화면 표기(한글)로.
        await expect(summary.nth(3)).toContainText('F7C 호넷 Mk II');
        await expect(summary.nth(3)).not.toContainText('Javelin');
        await expect(summary.nth(1)).toContainText('앤빌');
        await expect(dialog.locator('.ship-compare-summary ul')).toHaveCount(0);
        await expect(dialog.locator('.eyebrow')).toHaveCount(0);
        // 자료 없는 함선(Javelin)이 끼어도 나머지 두 척 사이의 '가장 높음' 표시는 남는다.
        await expect.poll(() => dialog.locator('.stock-comparison .compare-winner').count()).toBeGreaterThan(0);
        // 승무원 줄은 이긴 칸을 표시하지 않는다(많다고 좋은 값이 아니다). 화물 줄만 표시한다.
        const basic = dialog.locator('.modal-body > .ship-compare-table-wrap tbody tr');
        await expect(basic.filter({ hasText: '승무원' }).locator('.compare-winner')).toHaveCount(0);
        await expect(basic.filter({ hasText: '화물' }).locator('.compare-winner')).toHaveText(/5,400\sSCU/);
        // 함선별 칸은 화물 없는 함선도 비어 있지 않다.
        const sections = dialog.locator('.ship-compare-tags section');
        await expect(sections).toHaveCount(3);
        for (let index = 0; index < 3; index += 1) await expect(sections.nth(index).locator('button').first()).toHaveText('상세 보기');
    });

    test('D10: 크기는 카드 · 상세 · 비교 어디서나 같은 말로 적힌다', async ({ page }) => {
        await openShips(page);
        await searchShips(page, '커틀러스 블랙');
        await expect(page.locator('[data-ship-id="cutlass-black"] .ship-tag-size')).toHaveText('중형');
        const dialog = await openDetail(page, 'cutlass-black', '커틀러스 블랙');
        await expect(dialog.locator('.ship-live-grid .ship-modal-stat').first()).toHaveText(/크기\s*중형 \(S3\)/);
        await page.keyboard.press('Escape');
        const compare = await openCompare(page, ['cutlass-black', 'javelin']);
        await expect(compare.locator('.modal-body > .ship-compare-table-wrap tbody tr').filter({ hasText: '크기' }).locator('td')).toHaveText(['중형 (S3)', '캐피탈']);
    });

    test('D17 · N26: 휴대폰 비교표는 세 척이 화면 안에 들어오고 이긴 칸 줄이 다른 줄과 같은 높이다', async ({ browser }) => {
        const context = await browser.newContext(PHONE);
        const page = await context.newPage();
        await openShips(page);
        const dialog = await openCompare(page, ['cutlass-black', 'cutlass-blue', 'cutlass-red']);
        for (const wrap of await dialog.locator('.ship-compare-table-wrap').all()) {
            expect(await wrap.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
        }
        // 값이 다른 줄 전체를 빨갛게 칠하지 않는다: 이긴 칸이 아닌 칸은 기본 글자색.
        const plain = dialog.locator('.modal-body > .ship-compare-table-wrap tr.is-different td:not(.compare-winner)').first();
        const header = dialog.locator('.modal-body > .ship-compare-table-wrap thead th').nth(1);
        expect(await plain.evaluate((node) => getComputedStyle(node).color)).toBe(await header.evaluate((node) => getComputedStyle(node).color));
        // '가장 높음'은 숫자 옆 한 줄: 표시가 있는 줄과 없는 줄의 높이 차가 한 줄(글자 높이) 안쪽이다.
        const heights = await dialog.locator('.stock-comparison .ship-compare-table-wrap').first().locator('tbody tr')
            .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(22);
        await context.close();
    });
});

test.describe('재점검 1203 · 함선 상세 창', () => {
    test('D24 · D20: 한국어 화면의 제목 · 꼬리표 · 제조사 · 숫자 표기', async ({ page }) => {
        await openShips(page);
        await searchShips(page, '헐 C');
        await expect(page.locator('[data-ship-id="hull-c"] .ship-mfr')).toHaveText('MISC');
        await searchShips(page, '커틀러스 블랙');
        await expect(page.locator('[data-ship-id="cutlass-black"] .ship-mfr')).toHaveText('드레이크 인터플래네터리');
        await expect(page.locator('#ship-manufacturer option', { hasText: '드레이크 인터플래네터리' })).toHaveCount(1);
        const dialog = await openDetail(page, 'hull-c', '헐 C');
        await expect(dialog.locator('.ship-live-heading h3')).toHaveText('주요 제원');
        await expect(dialog.locator('.ship-live-heading .ship-live-meta')).toHaveText('가격 출처: UEX');
        const stats = dialog.locator('.ship-live-grid');
        await expect(stats).toContainText('전투 속도(SCM)');
        await expect(stats).toContainText('항행 최고 속도(NAV)');
        // 카드(4,608 SCU)와 같은 천 단위 쉼표.
        await expect(stats).toContainText(/4,608\sSCU/);
        await dialog.locator('.ship-live-details summary').click();
        await expect(dialog.locator('.ship-live-detail-groups')).toContainText('상하 회전(Pitch)');
        await expect(dialog.locator('.ship-live-detail-groups')).toContainText('기울기(Roll)');
    });

    test('D20: 값을 모르는 화물은 "게임 자료에 없음", 승무원을 모르는 함선은 정렬에서 맨 뒤', async ({ page }) => {
        await openShips(page);
        await searchShips(page, 'F7C Hornet Mk I');
        await expect(page.locator('[data-ship-id="f7c-hornet-mk-i"] .ship-stat-value').first()).toHaveText('게임 자료에 없음');
        await searchShips(page, '');
        await page.locator('#ship-sort').selectOption('crew-asc');
        // 맨 앞 묶음은 모두 승무원 수가 숫자다(RSI 공식 미제공이 앞에 오지 않는다).
        const crews = await page.locator('#ships-grid .ship-card .ship-stat:nth-child(2) .ship-stat-value').allTextContents();
        expect(crews.length).toBe(24);
        for (const crew of crews) expect(crew).toMatch(/^\d/);
    });

    test('D07: 로드아웃 자료가 없는 함선에는 단추가 없고, 알림은 열린 창 위에 뜬다', async ({ page }) => {
        await openShips(page);
        let dialog = await openDetail(page, 'javelin', 'Javelin');
        await expect(dialog.locator('[data-volt-open="loadout"]')).toHaveCount(0);
        await expect(dialog.locator('.ship-reader-actions [data-hangar-ship-id="javelin"]')).toBeVisible();
        await page.keyboard.press('Escape');
        // Hyun은 2026-12-06 공식 출시가 확인되어 로드아웃 단추가 생긴다.
        dialog = await openDetail(page, 'hyun', 'Hyun');
        await expect(dialog.locator('.ship-reader-actions [data-volt-open="loadout"]')).toBeVisible();
        await page.keyboard.press('Escape');
        dialog = await openDetail(page, 'cutlass-black', 'Cutlass Black');
        await expect(dialog.locator('.ship-reader-actions [data-volt-open="loadout"]')).toBeVisible();
        const layers = await page.evaluate(() => ({
            toast: Number(getComputedStyle(document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toast' }))).zIndex),
            modal: Number(getComputedStyle(document.getElementById('global-modal')).zIndex),
        }));
        expect(layers.toast).toBeGreaterThan(layers.modal);
    });

    test('D08: 휴대폰 상세 창의 아래 단추 줄은 두 줄 이하이고 내용이 화면의 절반 넘게 보인다', async ({ browser }) => {
        const context = await browser.newContext(PHONE);
        const page = await context.newPage();
        await openShips(page);
        const dialog = await openDetail(page, 'cutlass-black', '커틀러스 블랙');
        const sizes = await dialog.evaluate((card) => ({
            actions: card.querySelector('.ship-reader-actions').getBoundingClientRect().height,
            body: card.querySelector('.modal-body').clientHeight,
            overflow: card.scrollWidth - card.clientWidth,
        }));
        expect(sizes.actions).toBeLessThanOrEqual(130);
        expect(sizes.body).toBeGreaterThanOrEqual(520);
        expect(sizes.overflow).toBeLessThanOrEqual(1);
        // 고정 줄에는 주 단추와 격납고만, 나머지 도구와 공식 페이지 링크는 내용 끝에 있다.
        await expect(dialog.locator('.ship-reader-actions > *')).toHaveCount(3);
        await expect(dialog.locator('.ship-reader-more [data-volt-open="ai"]')).toHaveCount(1);
        await expect(dialog.locator('.ship-reader-more a.ship-reader-official')).toHaveAttribute('href', /robertsspaceindustries\.com/);
        await context.close();
    });

    test('D09: PC 상세 창은 열자마자 제원이 보이고, 많은 대여처는 한 줄로 접혀 있다', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await openShips(page);
        const dialog = await openDetail(page, 'cutlass-black', '커틀러스 블랙');
        const boxes = await dialog.evaluate((card) => {
            const rect = (selector) => card.querySelector(selector).getBoundingClientRect();
            return { body: rect('.modal-body').bottom, stats: rect('.ship-live-grid').bottom, photo: rect('.ship-photo-detail').height };
        });
        expect(boxes.stats).toBeLessThanOrEqual(boxes.body);
        expect(boxes.photo).toBeLessThanOrEqual(300);
        const fold = dialog.locator('.ship-market-fold');
        await expect(fold).toHaveCount(1);
        await expect(fold.locator('summary')).toHaveText(/대여\s*\d+곳 · [\d,]+\saUEC부터/);
        await expect(fold.locator('.ship-market-row').first()).toBeHidden();
        await fold.locator('summary').click();
        const rows = await fold.locator('.ship-market-row').allTextContents();
        expect(rows.length).toBeGreaterThan(6);
        // 가게 이름 끝의 장소가 옆 칸과 겹쳐 두 번 적히지 않는다('Vantage Rentals - Lorville · Lorville').
        for (const row of rows) expect(row).not.toMatch(/- (.+?)\s*·\s*\1\s*·/);
        // 한국어 화면의 장소는 무역 화면과 같은 한글 표기다(가게 이름은 한국어 패치에 한글 이름이 없어 원문 그대로).
        for (const row of rows) expect(row).toMatch(/[가-힣]+ .*\[[A-Za-z0-9 ()-]+\]/);
        expect(rows.some((row) => /Vantage Rentals\s*·\s*로어빌 \[Lorville\]/.test(row))).toBe(true);
        // 속도 항목도 한글로 적는다.
        await dialog.locator('.ship-live-details summary').click();
        await expect(dialog.locator('.ship-live-detail-group').first()).toContainText('전투 부스트 속도(전진)');
    });

    test('D13(이름): RSI 공식 사양만 있는 함선도 한국어 화면에서는 한글 이름으로 나온다', async ({ page }) => {
        await openShips(page);
        const titles = [
            ['javelin', '재블린', '이지스 재블린'], ['hull-e', 'Hull E', 'MISC 헐 E'], ['zeus-mk2-mr', 'Zeus Mk II MR', 'RSI 제우스 Mk II MR'],
            ['genesis', 'Genesis', '크루세이더 제네시스 스타라이너'], ['ranger-cv', 'Ranger CV', '텀브릴 레인저 CV'],
        ];
        for (const [id, query, title] of titles) {
            await searchShips(page, query);
            await expect(page.locator(`#ships-grid [data-ship-id="${id}"] .ship-name-btn`), title).toHaveText(title);
        }
        const dialog = await openDetail(page, 'javelin', 'Javelin');
        await expect(dialog.locator('.modal-title')).toHaveText('이지스 재블린');
        await expect(dialog.locator('.modal-subtitle-en')).toHaveText('Javelin');
    });

    test('D14 · N24: 상세 창을 열면 주소에 함선이 담기고, 닫으면 지워지며, 그 주소로 들어오면 창이 열린다', async ({ page }) => {
        await openShips(page);
        const param = () => page.evaluate(() => new URLSearchParams(window.location.hash.split('?')[1] || '').get('ship'));
        await openDetail(page, 'cutlass-black', '커틀러스 블랙');
        expect(await param()).toBe('cutlass-black');
        await page.goBack();
        await expect(page.locator('#global-modal')).not.toHaveClass(/active/);
        await expect.poll(param).toBeNull();
        expect(await page.evaluate(() => window.location.hash)).toMatch(/^#ships/);
        await openDetail(page, 'cutlass-black', '커틀러스 블랙');
        await page.locator('#global-modal .modal-close').click();
        await expect.poll(param).toBeNull();
        // 공유 주소로 바로 들어온다.
        await gotoSection(page, '#notices');
        await gotoSection(page, '#ships?ship=hull-c');
        await expect(page.locator('#global-modal.active .modal-title')).toHaveText('MISC 헐 C');
        await page.keyboard.press('Escape');
        await expect.poll(param).toBeNull();
    });
});

test.describe('재점검 1203 · 함선 필터 · 목록', () => {
    test('D13 · N29 · D23: 활동 칩 다시 눌러 끄기 · 역할 해제 알림 · 줄 이름 · 빈 결과 안내', async ({ page }) => {
        await openShips(page);
        const total = await shownCount(page);
        await openShipFilters(page);
        // 두 줄에 같은 이름으로 있는 칩(전투 · 지원 · 레이싱)은 같은 함선을 고른다. 묶음이 다르면 이름도 다르다('다목적·모듈').
        const chipNames = (attr) => page.locator(`[${attr}]`).allTextContents();
        const roleNames = await chipNames('data-role-tag');
        expect((await chipNames('data-activity')).filter((name) => roleNames.includes(name))).toEqual(['전투', '지원', '레이싱']);
        for (const key of ['combat', 'support', 'racing']) {
            await page.locator(`[data-role-tag="${key}"]`).click();
            const byRole = await shownCount(page);
            await page.locator(`[data-role-tag="${key}"]`).click();
            await page.locator(`[data-activity="${key}"]`).click();
            expect(await shownCount(page), key).toBe(byRole);
            await page.locator(`[data-activity="${key}"]`).click();
        }
        await page.locator('[data-role-tag="cargo"]').click();
        await expect.poll(() => shownCount(page)).not.toBe(total);
        await page.locator('[data-activity="combat"]').click();
        await expect(page.locator('.toast.visible')).toHaveText('먼저 고른 역할 선택은 해제되었습니다.');
        await expect(page.locator('.ship-activity-details .ship-filter-axis-label')).toHaveText('전투 세부 역할');
        await expect(page.locator('label[for="ship-role-search"]')).toHaveText('역할 찾기');
        // 켜진 활동을 다시 누르면 꺼진다.
        await page.locator('[data-activity="combat"]').click();
        await expect(page.locator('[data-activity="combat"]')).toHaveAttribute('aria-pressed', 'false');
        await expect.poll(() => shownCount(page)).toBe(total);
        // 세부 역할 검색에 맞는 것이 없으면 이유를 적는다.
        await page.locator('#ship-role-search').fill('zzzz');
        await expect(page.locator('#ship-role-listbox .ship-role-none')).toHaveText('맞는 역할이 없습니다.');
        await page.locator('#ship-role-search').fill('');
        await expect(page.locator('#ship-role-listbox .ship-role-none')).toBeHidden();
        await page.keyboard.press('Escape');
        // 격납고가 비었는데 '내 격납고만'을 켜면 담는 방법을 알려 준다.
        await page.locator('#ship-hangar-only').check();
        await expect(page.locator('#ships-grid .ships-empty p')).toContainText('☆');
        await expect(page.locator('#ships-grid [data-ship-reset]')).toBeVisible();
    });

    test('D21: 세부 역할 말은 한국어 패치 표기를 따른다', async ({ page }) => {
        await openShips(page);
        const labels = await page.evaluate(() => {
            const roles = window.VOLT_SHIPDB_CANONICAL;
            return ['Heavy Mining', 'Mining / Refining', 'Heavy Repair', 'Racing', 'Light Mining'].map((role) => roles.roleKo(role));
        });
        expect(labels).toEqual(['대규모 채광', '채광 / 정제', '대규모 수리', '레이싱', '소규모 채광']);
    });

    test('N28: 휴대폰 목록 보기에도 격납고 별이 있고 화면이 옆으로 넘치지 않는다', async ({ browser }) => {
        const context = await browser.newContext(PHONE);
        const page = await context.newPage();
        await openShips(page);
        await expect(page.locator('#ships-grid')).toHaveAttribute('data-view', 'list');
        const star = page.locator('#ships-grid tbody tr').first().locator('.hangar-toggle-btn');
        await expect(star).toBeVisible();
        const box = await star.boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
        await star.click();
        await expect(star).toHaveClass(/owned/);
        await context.close();
    });
});
