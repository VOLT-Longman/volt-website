const { test, expect } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const { mockApi, gotoSection } = require('./helpers');

// 접근성 래칫(ratchet) 테스트.
// 핵심 화면에서 axe-core로 critical/serious 위반을 검사한다.
// 기존에 알려진 위반은 화면별 allowlist에 기록해 통과시키되,
// allowlist에 없는 "새" critical/serious 위반이 생기면 실패한다.
//
// allowlist는 갚아야 할 접근성 부채 목록이다. 해결되면 allowlist에서 제거해 래칫을 조인다.
// 2026-07-06 부채 상환 완료 — 현재 allowlist는 전부 비어 있다:
//   - color-contrast: 소형 흰 글자 + 브랜드 오렌지(3.88:1) 컴포넌트들을 --volt-orange-dark(5.39:1)로 교체
//   - nested-interactive: 함선 카드에서 role="button"/tabindex 제거, 함선명(.ship-name-btn)이 키보드 진입점
//   - aria-dialog-name: 전역 모달 aria-labelledby (P3-2에서 해소)
// 새 위반이 생기면 즉시 실패한다. allowlist에 다시 추가하지 말고 원인을 고친다.
const BLOCKING_IMPACTS = new Set(['critical', 'serious']);

async function assertNoNewViolations(page, allowlist) {
    // Audit settled colors, including Web Animations (CSS overrides do not stop
    // those). Motion behavior is covered separately in motion.spec.js. Keep all
    // axe rules and thresholds; decorative infinite loops must not block audits.
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter(animation =>
        animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity
    ).length), { timeout: 5000 }).toBe(0);
    await expect.poll(() => page.evaluate(() => window.gsap?.globalTimeline.getChildren(true, true, false)
        .filter(tween => tween.isActive() && tween.repeat() !== -1).length || 0), { timeout: 5000 }).toBe(0);
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations.filter((v) => BLOCKING_IMPACTS.has(v.impact));
    const unexpected = blocking.filter((v) => !allowlist.includes(v.id));
    const summary = unexpected.map((v) => `(${v.impact}) ${v.id}: ${v.help}\n${v.nodes.map(node => `${node.target.join(' ')}: ${node.failureSummary}`).join('\n')}`);
    expect(summary, `새 접근성 위반:\n${summary.join('\n')}`).toEqual([]);
}

test.describe('접근성(axe) 래칫', () => {
    for (const section of ['about', 'join', 'schedule', 'gallery', 'leadership', 'hub', 'guide', 'trade-planner', 'loadout']) {
        test(`${section}: 콘텐츠 화면의 글자 대비와 접근성`, async ({ page }) => {
            await mockApi(page);
            if (section === 'gallery') {
                await page.route('**/api/gallery', route => route.fulfill({ json: { items: [{ id: 'surface-gallery', title: 'VOLT 활동 사진', date: '2026-10-05', src: '/assets/images/landing/hero-01-m.webp' }] } }));
            }
            await gotoSection(page, `#${section}`);
            await page.addStyleTag({ content: '* { animation: none !important; transition: none !important; } .reveal { opacity: 1 !important; transform: none !important; }' });
            await assertNoNewViolations(page, []);
        });
    }

    // Each state keeps a full-page audit and the normal timeout. The original
    // five scans consumed almost all of the interaction budget in one test.
    for (const view of ['slots', 'weapons', 'finder', 'cart', 'picker']) test(`로드아웃 편집 화면 ${view}: 글자 대비와 접근성`, async ({ page }) => {
        await mockApi(page);
        await page.route('**/api/uex/loadout-prices**', (route) => route.fulfill({ json: { status: 'ok', data: {} } }));
        await gotoSection(page, '#loadout');
        await page.locator('#loadout-ship-search').fill('asgard');
        await page.locator('[data-loadout-ship="anvl_asgard"]').click();
        await expect(page.locator('.loadout-panel')).toBeVisible();
        await page.addStyleTag({ content: '* { animation: none !important; transition: none !important; } .reveal { opacity: 1 !important; transform: none !important; }' });
        if (view === 'picker') {
            await page.locator('.loadout-slot [data-loadout-open]').first().click();
            await expect(page.locator('.loadout-picker')).toBeVisible();
        } else if (view !== 'slots') {
            await page.locator(`[data-loadout-tab="${view}"]`).click();
        }
        await assertNoNewViolations(page, []);
    });

    test('홈: 새 critical/serious 위반 없음', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '');
        await assertNoNewViolations(page, []);
    });

    test('모바일 메뉴: 새 critical/serious 위반 없음', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page);
        await gotoSection(page, '');
        await page.locator('#hamburger').click();
        await expect(page.locator('#mobileMenu')).toBeVisible();
        await assertNoNewViolations(page, []);
    });

    test('함선 모달: 새 critical/serious 위반 없음', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#ships');
        await page.locator('#ships-grid .ship-card').first().click();
        await expect(page.locator('#global-modal')).toHaveClass(/active/);
        // aria-dialog-name 부채 해소: 전역 모달에 aria-labelledby(제목) 부여(P3-2).
        await assertNoNewViolations(page, []);
        await expect(page.locator('#global-modal .modal-card')).toHaveAttribute('aria-labelledby', /.+/);
    });

    test('공지 모달: 새 critical/serious 위반 없음 + dialog 이름', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '#notices');
        await page.locator('#notices-list .notice-card').first().click();
        await expect(page.locator('#global-modal')).toHaveClass(/active/);
        await expect(page.locator('#global-modal .modal-card')).toHaveAttribute('aria-labelledby', /.+/);
        // Modal fade-in temporarily blends foreground/background colors, which can
        // create false color-contrast failures — wait for the final opacity state (M0).
        await expect.poll(async () => page.evaluate(
            () => getComputedStyle(document.querySelector('#global-modal .modal-card')).opacity
        ), { timeout: 3000 }).toBe('1');
        await assertNoNewViolations(page, []);
    });

    test('전역 검색 오버레이: 새 critical/serious 위반 없음', async ({ page }) => {
        await mockApi(page);
        await gotoSection(page, '');
        await page.locator('#search-toggle').click();
        await expect(page.locator('#search-overlay')).toHaveClass(/active/);
        // fadeIn(0.2s) 중에 axe가 스캔하면 opacity가 곱해진 색으로 대비를 오판한다 — 최종 opacity 대기 (M0)
        await expect.poll(async () => page.evaluate(
            () => getComputedStyle(document.querySelector('#search-overlay')).opacity
        ), { timeout: 3000 }).toBe('1');
        await assertNoNewViolations(page, []);
    });

    // 무역플래너는 후보를 조회한 뒤의 화면도 본다(빈 화면만 보면 후보 카드의 수량 알약 · 장소 종류 표시가 빠진다).
    // 장소 종류 네 가지(정거장 · 도시 · 지상 · 미분류)와 고른 카드 · 고르지 않은 카드가 모두 나오게 한다.
    for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
        test(`trade-planner 후보 조회 뒤(${viewport.width}px): 후보 카드의 글자 대비와 접근성`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await mockApi(page);
            const now = Math.floor(Date.now() / 1000);
            // 휴대폰 폭은 후보를 세 곳까지만 먼저 보여 준다: 대비가 가장 낮았던 미분류를 앞쪽에 둔다.
            const places = [{ space_station_name: 'ARC-L1' }, {}, { city_name: 'Area 18' }, { outpost_name: 'Shubin SMCa-8' }];
            await page.route(/\/api\/uex\/commodities$/, (route) => route.fulfill({ json: { status: 'ok', data: [{ id: 1, name: 'Gold', code: 'GOLD', category_name: 'Metal', is_visible: 1, is_available_live: 1 }] } }));
            await page.route(/\/api\/uex\/commodities\/\d+\/prices/, (route) => route.fulfill({ json: { status: 'ok', data: [
                ...places.map((place, index) => ({ id_terminal: 20 + index, terminal_name: `Buy ${index}`, star_system_name: 'Stanton', price_buy: 100 + index, scu_buy: 300, date_modified: now - (index + 1) * 3600, ...place })),
                ...places.map((place, index) => ({ id_terminal: 40 + index, terminal_name: `Sell ${index}`, star_system_name: 'Stanton', price_sell: 180 - index, scu_sell: 400, date_modified: now - (index + 1) * 3600, ...place })),
            ] } }));
            await gotoSection(page, '#trade-planner');
            await page.locator('#logistics-cargo').fill('64');
            await page.locator('#uex-commodity-search').fill('Gold');
            await page.locator('[data-commodity-id="1"]').click();
            await page.locator('#uex-refresh').click();
            const cards = page.locator('#uex-results .uex-candidate-card');
            await expect(cards.first()).toBeVisible();
            await expect(page.locator('#uex-results .uex-candidate-card.is-selected').first()).toBeVisible();
            for (const type of ['station', 'unclassified', 'city']) await expect(page.locator(`#uex-results .uex-loc-badge-${type}`).first()).toBeVisible();
            if (viewport.width > 700) await expect(page.locator('#uex-results .uex-loc-badge-ground').first()).toBeVisible();
            await expect(page.locator('#uex-results .uex-candidate-quantity').first()).toBeVisible();
            await page.addStyleTag({ content: '* { animation: none !important; transition: none !important; } .reveal { opacity: 1 !important; transform: none !important; }' });
            await assertNoNewViolations(page, []);
        });
    }

    test('정적 무역 가이드: 새 critical/serious 위반 없음', async ({ page }) => {
        await page.goto('/guide/');
        await assertNoNewViolations(page, []);
    });

    // C-5: 문서 구조(moderate) 래칫 — 상환 완료 상태를 고정한다.
    // h1은 sr-only 사이트 제목으로 상시 존재, 푸터는 h2 그룹, 렌더러 h4 단계 건너뜀 제거.
    for (const hash of ['', '#ships', '#schedule', '#join', '#trade-planner']) {
        test(`문서 구조: heading-order/h1 위반 없음 (${hash || 'home'})`, async ({ page }) => {
            await mockApi(page);
            await gotoSection(page, hash);
            const results = await new AxeBuilder({ page })
                .withRules(['heading-order', 'page-has-heading-one', 'empty-heading'])
                .analyze();
            const summary = results.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
            expect(summary, `문서 구조 위반:\n${summary.join('\n')}`).toEqual([]);
        });
    }
});
