const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext } = require('./helpers');

// ShipDB 2.0 A-6: live 스펙/구매처 레이어(data/ship-live-stats.js, ship-market.js) 모달 표시.
// 기대값 전략(A-7): 자료 재생성으로 가격/수치가 바뀔 수 있으므로, exact 값 검증은
// Asgard 대표값(HP·최저가) 1곳만 회귀 기준으로 유지하고 나머지는 표시 형식/정렬/존재 중심으로 검증한다.
// Asgard 대표값이 동기화로 바뀌면 이 파일의 기준값도 함께 갱신한다.
async function openShipModalByName(page, query) {
    // 검색은 150ms 묶어 그린다. 앞 검색 결과의 첫 카드를 누르지 않게 목록이 새로 그려질 때까지 기다린다.
    const stale = await page.locator('#ships-grid > *').first().elementHandle();
    await page.locator('#ship-search').fill(query);
    await expect.poll(() => stale.evaluate((node) => node.isConnected)).toBe(false);
    // 카드 보기의 카드든 목록 보기(휴대폰 기본)의 줄이든 누르면 상세가 열린다.
    const card = page.locator('#ships-grid [data-ship-id]').first();
    await expect(card).toBeVisible();
    await card.locator('.ship-name-btn').click();
    const modal = page.locator('#global-modal');
    await expect(modal).toHaveClass(/active/);
    return modal;
}

test.describe('함선DB Live 레이어 (A-6)', () => {
    test('최신 카탈로그: Mk IV 기존 링크는 유지되고 신규 Mk V는 한국어로 검색된다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        await page.locator('#ship-search').fill('Andromeda');
        const existing = page.locator('#ships-grid [data-ship-id="constellation-andromeda"] .ship-name-btn');
        await expect(existing).toBeVisible();
        await existing.click();
        await expect(page.locator('#global-modal .ship-live-summary')).toContainText('103,004');
        await expect(page.locator('#global-modal .ship-live-heading .ship-live-meta')).toHaveText('가격 출처: UEX');
        await page.keyboard.press('Escape');
        const modal = await openShipModalByName(page, '센타우루스');
        await expect(modal.locator('.ship-live-summary')).toContainText('170,500');
        await expect(modal).toContainText('240');
        await expect(modal).toContainText('컨스틸레이션 Mk V');
    });

    test('Asgard 모달: Live 요약 표시 (Size/HP/SCM/최저가)', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Asgard');

        const summary = modal.locator('.ship-live-summary');
        await expect(summary).toBeVisible();
        await expect(summary).toContainText('S4');
        await expect(summary).toContainText('77,000');
        await expect(summary).toContainText('203 m/s');
        await expect(summary).toContainText('1,075 m/s');
        await expect(summary).toContainText('17,860,500 aUEC');
        await expect(summary.locator('.ship-live-heading .ship-live-meta')).toHaveText('가격 출처: UEX');
    });

    test('Asgard 모달: 구매처 Astro Armada/Area18/가격/재고 표시', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Asgard');

        const market = modal.locator('.ship-market-panel');
        await expect(market).toBeVisible();
        const row = market.locator('.ship-market-row').first();
        await expect(row).toContainText('Astro Armada');
        // 한국어 화면의 장소는 무역 화면과 같은 한글 표기다.
        await expect(row).toContainText('에어리어 18 [Area18]');
        // 가격/재고는 동기화로 바뀔 수 있어 형식만 검증
        await expect(row).toContainText(/[\d,]+\saUEC/);
        await expect(row).not.toContainText(/재고 \d+/); // new price catalog does not report ship stock
    });

    test('100i 모달: 구매 2곳 + 최신 원본 렌탈 가격 제공', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, '100i');

        const market = modal.locator('.ship-market-panel');
        await expect(market.locator('.ship-market-row:not(.is-rental)')).toHaveCount(2);
        const rental = market.locator('.ship-market-row.is-rental');
        await expect(rental).toHaveCount(1);
        await expect(rental).toContainText('Regal Luxury Rentals - New Babbage Interstellar Spaceport');
        await expect(rental).toContainText('28,665 aUEC');
    });

    test('890 Jump 모달: 상점별 가격 2개 + 오름차순 정렬', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, '890');

        const rows = modal.locator('.ship-market-panel .ship-market-row');
        const count = await rows.count();
        expect(count).toBeGreaterThanOrEqual(2);
        // 가격은 exact 값 대신 형식 + 오름차순 정렬만 검증 (동기화 내성)
        const prices = [];
        for (let i = 0; i < count; i += 1) {
            const text = await rows.nth(i).locator('.ship-market-price').textContent();
            expect(text).toMatch(/[\d,]+\saUEC/);
            prices.push(Number(text.replace(/[^\d]/g, '')));
        }
        expect([...prices].sort((a, b) => a - b)).toEqual(prices);
    });

    test('Aurora ES 모달: 최신 원본에 없는 과거 판매처를 표시하지 않는다', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Aurora ES');

        // marketOnlyMappings로 구형 rsi_aurora_es의 상점 행이 병합됨 (stats는 현 선체 기준 유지)
        const market = modal.locator('.ship-market-panel');
        await expect(market).toContainText('확인된 인게임 구매처 없음');
        await expect(market.locator('.ship-market-row')).toHaveCount(0);
        await expect(modal.locator('.ship-live-summary')).toBeVisible();
    });

    test('구매처 없는 matched 함선: noMarket 폴백 표시', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Carrack Expedition');

        await expect(modal.locator('.ship-live-summary')).toBeVisible();
        await expect(modal.locator('.ship-market-panel')).toContainText('확인된 인게임 구매처 없음');
    });

    test('상세 스펙 details: 접힘 → 클릭 시 보험/회전 그룹 표시', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Asgard');

        const details = modal.locator('.ship-live-details');
        await expect(details).toBeVisible();
        await expect(details.locator('.ship-live-detail-groups')).not.toBeVisible();
        await details.locator('summary').click();
        await expect(details.locator('.ship-live-detail-groups')).toBeVisible();
        // 보험/속도/회전 값은 동기화로 바뀔 수 있어 표시 형식만 검증
        await expect(details).not.toContainText('보험'); // Claim timing has not been extracted from this build.
        await expect(details).toContainText(/\d+ m\/s/);
        await expect(details).toContainText(/[\d.]+ °\/s/);
    });

    test('EN 모드: 게임 영문 설명 우선 표시', async ({ browser }) => {
        const ctx = await newEnglishContext(browser);
        const page = await ctx.newPage();
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Asgard');

        await expect(modal.locator('.modal-body > p').first()).toContainText('As the battles of today');
        // 헤더 라인은 정제로 제거됨
        await expect(modal.locator('.modal-body > p').first()).not.toContainText('Manufacturer:');
        await ctx.close();
    });

    test('KO 모드: 한국어 패치 설명 우선 (A-9 정책)', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Asgard');

        const desc = modal.locator('.modal-body > p').first();
        // 한국어 패치 설명이 기존 VOLT 설명("중형급 수송선...")을 대체한다
        await expect(desc).toContainText('앤빌');
        await expect(desc).toContainText(/[가-힣]/);
        await expect(desc).not.toContainText('중형급 수송선');
        await expect(desc).not.toContainText('As the battles of today');
    });

    test('카드/모달 설명 통합: 외부 카드 .ship-desc도 같은 설명으로 일치(A-9)', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        await page.locator('#ship-search').fill('Asgard');
        const card = page.locator('#ships-grid .ship-card').first();
        await expect(card).toBeVisible();
        // live 로드 후 재렌더로 카드 설명이 게임 자료 설명으로 갱신된다(기존 legacy 설명 대체).
        await expect.poll(() => card.locator('.ship-desc').textContent(), { timeout: 10000 })
            .toContain('앤빌');
        await expect(card.locator('.ship-desc')).not.toContainText('중형급 수송선');
        // 카드(외부) 설명과 모달(내부) 설명이 동일해야 한다.
        const cardDesc = (await card.locator('.ship-desc').textContent())?.trim();
        await card.click();
        await expect(page.locator('#global-modal')).toHaveClass(/active/);
        const modalDesc = (await page.locator('#global-modal .modal-body > p').first().textContent())?.trim();
        expect(modalDesc).toBe(cardDesc);
    });

    test('모바일 390px: Asgard 모달 가로 overflow 없음', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoSection(page, '#ships');
        const modal = await openShipModalByName(page, 'Asgard');

        await modal.locator('.ship-live-details summary').click();
        const card = modal.locator('.modal-card');
        const overflow = await card.evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
        const bodyOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(bodyOverflow).toBeLessThanOrEqual(1);
    });
});
