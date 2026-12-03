const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 2026-12-03 라이브 재점검(콘텐츠 영역)에서 고친 것들의 회귀 테스트.
const PHONE = { width: 390, height: 844 };
const GALLERY = [
    { id: 'g1', title: '단체 사진', description: '첫 사진 설명', date: '2026.10.01', src: '/assets/images/landing/starlancer-crew-1600.webp', thumb: '/assets/images/landing/starlancer-crew-800.webp' },
    { id: 'g2', title: '두 번째 사진', description: '둘째 사진 설명', date: '2026.10.02', src: '/assets/images/landing/starlancer-crew-800.webp', thumb: '/assets/images/landing/starlancer-crew-800.webp' },
];
// 둘 다 함대 공지 탭(기본 탭)에 나오는 태그다. 태그가 시스템·업데이트인 글은 '사이트 업데이트' 탭으로 간다(recheck-1203-decisions-notices).
const NOTICES = [
    { id: 'n-tools', title: '도구 추가 안내', tag: '안내', date: '2026-11-20', pinned: false, published: true,
        content: '■ 주요 변경 사항\n1. 메뉴 구성\n상단 메뉴를 정리했습니다.\n\n2. 무역 경로\n내 함선과 가진 돈을 넣으면 찾아 줍니다. [시세](#market) 화면에도 이어집니다. [없는 곳](#nope) <b>굵게</b>\n\n1. 디스코드 접속하기\n2. 역할 받기' },
    { id: 'n-fleet', title: '로드아웃 개편', tag: '공지', date: '2026-06-17', pinned: false, published: true, content: '본문입니다.' },
];

async function mockGallery(page) {
    await page.route('**/api/gallery', route => route.fulfill({ json: { items: GALLERY } }));
}
async function mockNotices(page, items = NOTICES) {
    await page.route('**/api/notices', route => route.fulfill({ json: { items } }));
}
const topOf = (page, selector) => page.locator(selector).evaluate(node => Math.round(node.getBoundingClientRect().top));

for (const [name, viewport] of [['PC', { width: 1440, height: 900 }], ['휴대폰', PHONE]]) {
    test(`B01 ${name}: VOLT Comms의 "사용 방법"은 첫 클릭에 그 자리로 내려간다`, async ({ page }) => {
        await mockApi(page);
        await page.setViewportSize(viewport);
        await gotoSection(page, '#comms');
        await expect(page.locator('#comms')).toHaveClass(/active/);
        await page.locator('#comms a[href="#comms-usage"]').first().click();
        await expect(page).toHaveURL(/#comms-usage$/);
        await expect.poll(() => topOf(page, '#comms-usage'), { timeout: 6000 }).toBeLessThan(200);
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    });

    test(`B01 ${name}: 정책 화면 안에서 조항 주소로 바꾸면 그 조항으로 내려간다`, async ({ page }) => {
        await mockApi(page);
        await page.setViewportSize(viewport);
        await gotoSection(page, '#policy');
        await expect(page.locator('#policy-section-4')).toBeAttached();
        await page.evaluate(() => { window.location.hash = '#policy-section-4'; });
        await expect.poll(() => topOf(page, '#policy-section-4'), { timeout: 6000 }).toBeLessThan(200);
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    });
}

test('B02 휴대폰: 갤러리 상세 창에서 원본을 새 탭으로 열 수 있고 닫기 단추는 44px 이상이다', async ({ page }) => {
    await mockApi(page);
    await mockGallery(page);
    await page.setViewportSize(PHONE);
    await gotoSection(page, '#gallery');
    await page.locator('#gallery-grid .gallery-item').first().click();
    const modal = page.locator('#global-modal');
    const original = modal.locator('.gallery-modal-original');
    await expect(original).toBeVisible();
    await expect(original).toHaveAttribute('href', GALLERY[0].src);
    await expect(original).toHaveAttribute('target', '_blank');
    await expect(original).toHaveAttribute('rel', /noopener/);
    await expect(modal.locator('.gallery-modal-image-link')).toHaveAttribute('href', GALLERY[0].src);
    await expect.poll(async () => (await original.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await expect.poll(async () => { const box = await modal.locator('.modal-close').boundingBox(); return Math.min(box.width, box.height); }).toBeGreaterThanOrEqual(44);
    // 사진은 창 폭 전체를 쓴다.
    await expect.poll(async () => (await modal.locator('.gallery-modal-image').boundingBox()).width).toBeGreaterThanOrEqual(380);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('B02: 안전하지 않은 사진 주소는 원본 링크를 만들지 않는다', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/gallery', route => route.fulfill({ json: { items: [{ ...GALLERY[0], src: 'javascript:alert(1)' }] } }));
    await gotoSection(page, '#gallery');
    await page.locator('#gallery-grid .gallery-item').first().click();
    await expect(page.locator('#global-modal .gallery-modal-image')).toBeAttached();
    await expect(page.locator('#global-modal a[href^="javascript"]')).toHaveCount(0);
    await expect(page.locator('#global-modal .gallery-modal-original')).toHaveCount(0);
});

test('B04: 갤러리 상세 창은 단추와 ←/→ 키로 사진을 넘기고 닫으면 처음 카드로 초점이 돌아간다', async ({ page }) => {
    await mockApi(page);
    await mockGallery(page);
    await gotoSection(page, '#gallery');
    await page.locator('#gallery-grid .gallery-item').first().click();
    const modal = page.locator('#global-modal');
    await expect(modal.locator('.gallery-modal-title')).toHaveText('단체 사진');
    await expect(modal.locator('.gallery-modal-count')).toHaveText('1 / 2');
    await page.keyboard.press('ArrowRight');
    await expect(modal.locator('.gallery-modal-title')).toHaveText('두 번째 사진');
    await expect(modal.locator('.gallery-modal-count')).toHaveText('2 / 2');
    await page.keyboard.press('ArrowRight');
    await expect(modal.locator('.gallery-modal-title')).toHaveText('단체 사진');
    await modal.getByRole('button', { name: '이전 사진' }).click();
    await expect(modal.locator('.gallery-modal-title')).toHaveText('두 번째 사진');
    await expect(modal.getByRole('button', { name: '이전 사진' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(modal).not.toHaveClass(/active/);
    await expect(page.locator('#gallery-grid .gallery-item').first()).toBeFocused();
});

test('B05: PC 갤러리 목록 칸은 목록용 사진(640px)보다 넓어지지 않는다', async ({ page }) => {
    await mockApi(page);
    await mockGallery(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSection(page, '#gallery');
    const first = page.locator('#gallery-grid .gallery-item').first();
    await expect(first).toBeVisible();
    expect((await first.boundingBox()).width).toBeLessThanOrEqual(640);
});

test('C08: 없는 공지 번호로 들어오면 알려 주고 주소에서 ?notice를 지운다', async ({ page }) => {
    await mockApi(page);
    await mockNotices(page);
    await page.goto('/?notice=does-not-exist#notices');
    await expect(page.locator('.toast.visible')).toHaveText('삭제되었거나 없는 공지입니다.');
    await expect(page.locator('.modal-title')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.location.search)).toBe('');
    await expect(page).toHaveURL(/#notices$/);
});

test('C08: 공지 목록을 받지 못했으면 없는 공지라고 단정하지 않는다', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/notices', route => route.fulfill({ status: 503, json: { error: 'temporary' } }));
    await page.goto('/?notice=cms-only#notices');
    await expect(page.locator('#notices')).toHaveClass(/active/);
    await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.location.search)).toBe('?notice=cms-only');
    await expect(page.locator('.toast.visible')).toHaveCount(0);
});

test('C11: 공지 본문의 화면 이름과 [글자](#화면) 표기는 그 화면으로 가는 링크가 된다', async ({ page }) => {
    await mockApi(page);
    await mockNotices(page);
    await gotoSection(page, '#notices');
    await page.locator('[data-notice-id="n-tools"]').click();
    const article = page.locator('.notice-reader-article');
    // 번호 줄이 이어지는 묶음은 목록이므로 첫 줄을 제목으로 만들지 않는다.
    await expect(article.locator('.notice-step')).toHaveText(['1. 메뉴 구성', '2. 무역 경로']);
    await expect(article.locator('a[data-notice-section]')).toHaveCount(2);
    await expect(article.locator('a[data-notice-section="market"]')).toHaveText('시세');
    // 없는 화면은 링크로 만들지 않고, 본문의 HTML은 글자로만 보인다.
    await expect(article).toContainText('[없는 곳](#nope)');
    await expect(article).toContainText('<b>굵게</b>');
    await expect(article.locator('b')).toHaveCount(0);
    await article.locator('a[data-notice-section="routes"]').click();
    await expect(page.locator('#routes')).toHaveClass(/active/);
    await expect(page).toHaveURL(/#routes/);
    await expect(page.locator('#global-modal')).not.toHaveClass(/active/);
});

test('C10·C14: 고정 공지가 없으면 단추를 숨기고, 날짜로 찾을 수 있으며, 검색어는 새로고침 뒤에도 남는다', async ({ page }) => {
    await mockApi(page);
    await mockNotices(page);
    await gotoSection(page, '#notices');
    await expect(page.locator('#notices-list .notice-card')).toHaveCount(2);
    await expect(page.locator('#notice-pinned-toggle')).toBeHidden();
    await page.locator('#notice-search').fill('2026.11');
    await expect(page.locator('#notices-list .notice-card')).toHaveCount(1);
    await expect(page.locator('#notices-list')).toContainText('도구 추가 안내');
    await page.locator('#notice-search').fill('로드아웃');
    await expect(page.locator('#notices-list')).toContainText('로드아웃 개편');
    await page.reload();
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    await expect(page.locator('#notice-search')).toHaveValue('로드아웃');
    await expect(page.locator('#notices-list .notice-card')).toHaveCount(1);
    await page.locator('#notice-reset').click();
    await expect(page.locator('#notices-list .notice-card')).toHaveCount(2);
    await page.reload();
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
    await expect(page.locator('#notice-search')).toHaveValue('');
});

test('C10: 고정 공지가 있으면 "고정 공지만" 단추가 보인다', async ({ page }) => {
    await mockApi(page);
    await mockNotices(page, [{ ...NOTICES[0], pinned: true }, NOTICES[1]]);
    await gotoSection(page, '#notices');
    await expect(page.locator('#notice-pinned-toggle')).toBeVisible();
    await page.locator('#notice-pinned-toggle').click();
    await expect(page.locator('#notices-list .notice-card')).toHaveCount(1);
});

test('B03·B06·B07: 협력함대 로고는 잘리지 않고, 정책은 가운데 한 칸이며 링크 복사 단추는 누르기 쉽다', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/partner-fleets', route => route.fulfill({ json: { items: [{ id: 'p1', name: 'Partner', description: '설명', logoUrl: '/assets/images/VOLT_logo.webp' }] } }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSection(page, '#partner-fleets');
    const logo = page.locator('.partner-fleet-card .partner-fleet-logo').first();
    await expect(logo).toHaveCSS('object-fit', 'contain');
    expect(await page.locator('.partner-fleet-card .streamer-icon').first().evaluate(node => getComputedStyle(node).borderRadius)).not.toBe('50%');
    await gotoSection(page, '#policy');
    const section = page.locator('#policy-list .policy-section').first();
    await expect(section).toBeVisible();
    expect((await section.boundingBox()).width).toBeLessThanOrEqual(900);
    const copy = page.locator('.policy-anchor-copy').first();
    await expect(copy).toHaveAttribute('title', '링크 복사');
    const box = await copy.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(32);
});

test('B11·B12·C05·C16: 함대 정보 칸 이름, 가입 이름, 용어집, 가이드 단계 표시', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#about');
    await expect(page.locator('#about .info-label')).toHaveText(['창설일', '게임', '활동 시간대', '핵심 가치']);
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(page.locator('#about .info-label')).toHaveText(['FOUNDED', 'PLATFORM', 'TIMEZONE', 'CORE VALUES']);
    await page.locator('.nav-lang [data-set-lang="ko"]').click();
    await gotoSection(page, '#join');
    await expect(page.locator('#join .section-header h2')).toHaveText('가입하기');
    await expect(page.locator('#join .join-buttons-top a').first()).toHaveText('가입 신청서 작성 ↗');
    await expect(page.locator('#join-steps')).toContainText('가입 신청서 작성');
    await gotoSection(page, '#faq');
    await page.locator('.faq-question').first().click();
    await page.locator('.faq-launch').first().click();
    await expect(page.locator('#join')).toHaveClass(/active/);
    await gotoSection(page, '#guide');
    await expect(page.locator('#guide-list .guide-step')).toHaveText(['1단계', '2단계', '3단계', '4단계', '5단계', '6단계']);
    await page.locator('.guide-glossary summary').click();
    const item = page.locator('.guide-glossary-item').first();
    await expect(item).toBeVisible();
    const gap = await item.evaluate(node => node.children[1].getBoundingClientRect().left - node.children[0].getBoundingClientRect().right);
    expect(gap).toBeGreaterThanOrEqual(12);
});

test('B13 휴대폰: 임원 상세 창의 소개 글은 창 폭 전체를 쓴다', async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize(PHONE);
    await gotoSection(page, '#leadership');
    await page.locator('#leadership button.streamer-card').first().click();
    const desc = page.locator('#global-modal .leader-modal-desc');
    await expect(desc).toBeVisible();
    await expect.poll(async () => (await desc.boundingBox()).width).toBeGreaterThanOrEqual(320);
});

test('C12 휴대폰: 손님용 VOLT AI 입력칸 안내 글은 한 줄에 들어간다', async ({ page }) => {
    await mockApi(page, { loggedIn: false });
    await page.route('**/api/ai/chat', route => (route.request().method() === 'GET'
        ? route.fulfill({ json: { enabled: true, memberOnly: true, dailyLimit: 20 } })
        : route.fulfill({ status: 401, json: { error: 'login' } })));
    await page.setViewportSize(PHONE);
    await gotoSection(page, '#ai');
    const input = page.locator('#volt-ai-input');
    await expect(input).toHaveAttribute('placeholder', '로그인 후 이용하세요');
    const fits = await input.evaluate((node) => {
        const style = getComputedStyle(node);
        const context = document.createElement('canvas').getContext('2d');
        context.font = `${style.fontSize} ${style.fontFamily}`;
        const room = node.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
        return context.measureText(node.placeholder).width <= room && node.scrollHeight <= node.clientHeight;
    });
    expect(fits).toBe(true);
});

// ── 2차 ─────────────────────────────────────────────────────────────────────
test('C16: 가이드 1단계 단추는 내 조건을 펼친 무역 경로로, 2단계 단추는 접힌 첫 화면으로 간다', async ({ page }) => {
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#guide');
    const launch = page.locator('#guide-list .guide-launch');
    await expect(launch.nth(0)).toHaveAttribute('href', '#routes?setup=1');
    await expect(launch.nth(1)).toHaveAttribute('href', '#routes');
    await launch.nth(1).click();
    await expect(page.locator('#routes .routes-context')).toBeVisible();
    await expect(page.locator('#routes .routes-context')).not.toHaveAttribute('open', /.*/);
    await page.goBack();
    await expect(page.locator('#guide')).toHaveClass(/active/);
    await launch.nth(0).click();
    await expect(page.locator('#routes .routes-context')).toHaveAttribute('open', /.*/);
    await expect(page.locator('#routes-system')).toBeVisible();
});

test('C09: 용어집 낱말은 무역 경로·무역플래너 화면의 낱말과 같다', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#guide');
    await page.locator('.guide-glossary summary').click();
    const label = term => page.locator('.guide-glossary-item', { has: page.locator('strong', { hasText: new RegExp(`^${term}$`) }) }).locator('span');
    await expect(label('Route')).toHaveText('무역 경로');
    await expect(label('Buy')).toHaveText('사는 곳 · 매수');
    await expect(label('Sell')).toHaveText('파는 곳 · 매도');
    await expect(label('Profit')).toHaveText('이익 · 수익');
    await expect(label('Commodity')).toHaveText('상품 · 무역품');
    await expect(page.locator('#guide')).not.toContainText('무역 루트');
});

test('B09: 영어 화면의 스트리머 이름은 로마자와 한글을 함께 적고, 가입 1단계 이름은 단추와 같다', async ({ page }) => {
    await mockApi(page);
    await gotoSection(page, '#streamers');
    await expect(page.locator('#streamers-grid h3')).toHaveText(['루디', '페르마', '쿠욱밥']);
    await page.locator('.nav-lang [data-set-lang="en"]').click();
    await expect(page.locator('#streamers-grid h3')).toHaveText(['Rudy (루디)', 'Perma (페르마)', 'Kookbap (쿠욱밥)']);
    await expect(page.locator('#footer-streamers-list a')).toHaveText(['Rudy (루디)', 'Perma (페르마)', 'Kookbap (쿠욱밥)']);
    await gotoSection(page, '#join');
    await expect(page.locator('#join .join-buttons-top a').first()).toHaveText('Fill out the application form ↗');
    await expect(page.locator('#join-steps')).toContainText('Fill out the application form');
});

for (const [name, viewport] of [['PC', { width: 1440, height: 900 }], ['휴대폰', PHONE]]) {
    test(`B14 ${name}: 가입 화면과 첫 화면의 단체 사진은 16:9로 가운데만 보여 모서리 장식을 잘라 낸다`, async ({ page }) => {
        await mockApi(page);
        await page.setViewportSize(viewport);
        // 파일(1600x686)의 흰 세모·로고 딱지는 왼쪽 165px, 오른쪽 155px 안에 있다. 보이는 가로 범위가 그 안쪽이어야 한다.
        const shown = selector => page.locator(selector).evaluate((img) => {
            const box = img.getBoundingClientRect();
            const style = getComputedStyle(img);
            const visible = (box.width / box.height) * 686;
            return { fit: style.objectFit, left: (1600 - visible) / 2, right: (1600 + visible) / 2 };
        });
        for (const [hash, selector] of [['#join', '#join .fleet-section-photo img'], ['', '#home .landing-card:last-child .landing-card-photo']]) {
            await gotoSection(page, hash);
            await page.locator(selector).scrollIntoViewIfNeeded();
            const photo = await shown(selector);
            expect(photo.fit).toBe('cover');
            expect(photo.left).toBeGreaterThan(165);
            expect(photo.right).toBeLessThan(1445);
        }
    });
}
