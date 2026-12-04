const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockApi, gotoSection, trackConsoleErrors, newEnglishContext } = require('./helpers');

// 수익 분배 (#mining?tab=split, js/payout.js): 적은 숫자만 쓰는 계산기. 게임 자료 · 시세 · 서버 요청이 없다.
// 화면 사진은 PAYOUT_SHOTS 폴더가 있을 때만 남긴다(없으면 건너뛴다).
const SHOTS = process.env.PAYOUT_SHOTS || '';
async function shot(page, name) {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}
const STRICT_CSP = [
    "default-src 'self'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self' https://forms.gle",
    "img-src 'self' data: https:", "script-src 'self' https://static.cloudflareinsights.com", "style-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com", "font-src 'self' data:", "object-src 'none'",
].join('; ');
const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const noSideScroll = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, document.body.scrollWidth - document.body.clientWidth));
const plain = (text) => text.replace(/ /g, ' ');

async function openSplit(page, hash = '#mining?tab=split') {
    await mockApi(page, { fleet: true });
    await gotoSection(page, hash);
    await expect(page.locator('#payout-total')).toBeVisible({ timeout: 20000 });
}
async function seriousAxe(page) {
    const results = await new AxeBuilder({ page }).include('#mining').analyze();
    return results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact)).map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
}

test('PC 한국어: 총액 · 사람 · 함대 몫을 적으면 한 사람 몫과 남는 금액이 나오고, 디스코드용 글과 주소를 복사한다', async ({ page, context }) => {
    const errors = trackConsoleErrors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize(WIDE);
    const api = [];
    page.on('request', (request) => { if (/\/api\/|\/data\//.test(request.url()) && /payout/.test(request.url())) api.push(request.url()); });
    await openSplit(page);
    await expect(page.locator('.mining-tab')).toHaveText(['광물별', '장소별', '신호값 검색', '정제소 찾기', '수익 분배']);
    await expect(page.locator('#mining-view-split')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#payout-title')).toHaveText('수익 분배');
    // 첫 필수 입력(총액)이 스크롤 없이 보인다.
    const totalBox = await page.locator('#payout-total').boundingBox();
    expect(totalBox.y + totalBox.height).toBeLessThan(WIDE.height);
    await expect(page.locator('#payout-out')).toContainText('총액을 적으면');
    await expect(page.locator('#payout-copy')).toBeDisabled();
    await expect(page.locator('#mining .is-primary:visible')).toHaveCount(1);
    await shot(page, 'pc-ko-empty');

    await page.locator('#payout-total').fill('100만');
    await expect(page.locator('#payout-total-note')).toHaveText(/= 1,000,000\saUEC/);
    // 기본은 두 사람이 똑같이.
    await expect(page.locator('.payout-list .payout-amount')).toHaveText([/^500,000\saUEC$/, /^500,000\saUEC$/]);
    await expect(page.locator('#payout-rest')).toHaveText('남는 금액 없음');

    await page.locator('#payout-add').click();
    await expect(page.locator('#payout-name-2')).toBeFocused();
    await page.locator('#payout-name-0').fill('길동');
    await page.locator('#payout-name-1').fill('춘향');
    await page.locator('#payout-role-0').selectOption('m');
    await page.locator('#payout-weight-0').fill('1.5');
    await page.locator('#payout-role-2').selectOption('e');
    await page.locator('#payout-cut').fill('10');
    // 100만 − 함대 10만 = 90만. 비율 1.5 : 1 : 1 → 385,714 · 257,142 · 257,142, 남는 금액 2.
    await expect(page.locator('.payout-fleet')).toHaveText(/함대 몫 10%\s*100,000\saUEC/);
    await expect(page.locator('#payout-summary')).toHaveText(/분배 금액 900,000\saUEC · 3명/);
    await expect(page.locator('.payout-list .payout-amount')).toHaveText([/^385,714\saUEC$/, /^257,142\saUEC$/, /^257,142\saUEC$/]);
    await expect(page.locator('.payout-list .payout-who-name')).toHaveText(['길동', '춘향', '3번']);
    await expect(page.locator('.payout-list .payout-role-tag')).toHaveText(['채광', '호위']);
    await expect(page.locator('#payout-rest')).toContainText('남는 금액');
    await expect(page.locator('#payout-rest strong')).toHaveText(/^2\saUEC$/);
    // 평소 주소에는 숫자만 있고 이름이 없다.
    expect(decodeURIComponent(page.url())).toMatch(/#mining\?cut=10&r=m-e&tab=split&total=1000000&w=1\.5,1,1$/);
    expect(decodeURIComponent(page.url())).not.toContain('길동');
    await expect(page.locator('#payout-share-note')).toContainText('이름이 주소에 들어갑니다');
    await shot(page, 'pc-ko-result');

    await page.locator('#payout-copy').click();
    await expect(page.locator('#payout-status')).toHaveText('글을 복사했습니다. 디스코드에 붙여 넣으세요.');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.split(/\r?\n/)).toEqual([ // Windows 클립보드는 줄 끝을 CRLF 로 돌려준다
        '**수익 분배**', '총액 1,000,000 aUEC', '함대 몫 10% → 100,000 aUEC', '분배 금액 900,000 aUEC · 3명',
        '1. 길동 (채광 · 비율 1.5) — 385,714 aUEC', '2. 춘향 (비율 1) — 257,142 aUEC', '3. 3번 (호위 · 비율 1) — 257,142 aUEC', '남는 금액 2 aUEC',
    ]);
    await page.locator('#payout-share').click();
    await expect(page.locator('#payout-status')).toHaveText('주소를 복사했습니다. 이름 2개가 주소에 들어 있습니다.');
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(shared).hash.startsWith('#mining?')).toBe(true);
    expect(Object.fromEntries(new URLSearchParams(new URL(shared).hash.split('?')[1]))).toEqual({ cut: '10', n: '길동,춘향,', r: 'm-e', tab: 'split', total: '1000000', w: '1.5,1,1' });
    // 공유 뒤에도 주소창에는 이름이 없다.
    expect(decodeURIComponent(page.url())).not.toContain('길동');

    // 금액 단위: 1,000 단위로 내리면 남는 금액이 커진다.
    await page.locator('#payout-unit').selectOption('1000');
    await expect(page.locator('.payout-list .payout-amount')).toHaveText([/^385,000\saUEC$/, /^257,000\saUEC$/, /^257,000\saUEC$/]);
    await expect(page.locator('#payout-rest strong')).toHaveText(/^1,000\saUEC$/);
    expect(await seriousAxe(page)).toEqual([]);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    expect(api).toEqual([]);
    expect(errors).toEqual([]);
});

test('새로 고침하면 이 브라우저에 저장한 이름과 값이 남고, 받은 공유 주소는 이름까지 그대로 연다', async ({ page }) => {
    await page.setViewportSize(WIDE);
    await openSplit(page);
    await page.locator('#payout-total').fill('2.5m');
    await page.locator('#payout-name-0').fill('Kim');
    await page.locator('#payout-weight-1').fill('3');
    await expect(page).toHaveURL(/total=2500000/);
    await page.reload();
    await expect(page.locator('#payout-total')).toHaveValue('2.5m');
    await expect(page.locator('#payout-name-0')).toHaveValue('Kim');
    await expect(page.locator('.payout-list .payout-amount')).toHaveText([/^625,000\saUEC$/, /^1,875,000\saUEC$/]);
    await expect(page.locator('.payout-received')).toHaveCount(0);
    // 다른 탭에 갔다 와도 그대로다(채광 화면이 다시 그려도 입력이 지워지지 않는다).
    await page.locator('#mining-view-mineral').click();
    await expect(page.locator('#mining-app .mining-table').first()).toBeVisible();
    await expect(page).not.toHaveURL(/tab=split/);
    await page.locator('#mining-view-split').click();
    await expect(page.locator('#payout-name-0')).toHaveValue('Kim');
    await expect(page).toHaveURL(/tab=split.*total=2500000/);
    // 뒤로 가면 광물 목록, 다시 앞으로 오면 계산기.
    await page.goBack();
    await expect(page.locator('#mining-view-mineral')).toHaveAttribute('aria-selected', 'true');
    await page.goForward();
    await expect(page.locator('#payout-total')).toHaveValue('2.5m');

    // 받은 주소: 판매액 − 비용 방식, 이름 포함. 저장한 내 계산과 다르므로 안내를 보여 준다.
    await gotoSection(page, `#mining?tab=split&total=3000000&cost=200000.50000.0&cut=5&w=2,1,1&r=msh&n=${encodeURIComponent('가,나,다')}&u=100`);
    await page.reload();
    await expect(page.locator('#payout-total')).toHaveValue('3000000');
    await expect(page.locator('#payout-mode-sale')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#payout-refine')).toHaveValue('200000');
    await expect(page.locator('#payout-fuel')).toHaveValue('50000');
    await expect(page.locator('#payout-other')).toHaveValue('');
    await expect(page.locator('.payout-received')).toBeVisible();
    await expect(page.locator('.payout-list .payout-who-name')).toHaveText(['가', '나', '다']);
    await expect(page.locator('#payout-net')).toHaveText(/비용을 뺀 금액: 2,750,000\saUEC/);
    // 275만의 5% = 137,500 → 2,612,500 을 2:1:1, 100 단위 내림.
    await expect(page.locator('.payout-list .payout-amount')).toHaveText([/^1,306,200\saUEC$/, /^653,100\saUEC$/, /^653,100\saUEC$/]);
    await expect(page.locator('#payout-rest strong')).toHaveText(/^100\saUEC$/);
    // 받은 값만 보고 있을 때는 주소를 고쳐 쓰지 않는다. 고치면 저장되고 주소에서 이름이 빠진다.
    expect(decodeURIComponent(page.url())).toContain('n=가,나,다');
    await page.locator('#payout-cut').fill('');
    await expect(page.locator('.payout-received')).toHaveCount(0);
    expect(decodeURIComponent(page.url())).not.toContain('n=');
    await page.reload();
    await expect(page.locator('.payout-list .payout-who-name')).toHaveText(['가', '나', '다']);

    // total 만 있는 링크(무역 경로의 "이익 나누기"): 내 인원 구성은 그대로 두고 금액만 채운다.
    await gotoSection(page, '#mining?tab=split&total=777000');
    await page.reload();
    await expect(page.locator('#payout-total')).toHaveValue('777000');
    await expect(page.locator('#payout-mode-total')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.payout-list .payout-who-name')).toHaveText(['가', '나', '다']);
    await expect(page.locator('.payout-received')).toHaveCount(0);
    // 이상한 주소 값은 조용히 무시한다.
    await gotoSection(page, '#mining?tab=split&total=abc&cost=1.2&cut=900&w=x,,-3&r=zz&u=7&zzz=1');
    await page.reload();
    await expect(page.locator('#payout-total')).toHaveValue('');
    await expect(page.locator('.payout-person')).toHaveCount(3);
    await expect(page.locator('#payout-cut')).toHaveValue('');
});

test('휴대폰 390px 한국어: 옆으로 넘치지 않고, 판매액에서 비용을 빼고, 잘못 적은 칸을 문장으로 알린다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize(PHONE);
    await openSplit(page);
    const totalBox = await page.locator('#payout-total').boundingBox();
    expect(totalBox.y + totalBox.height).toBeLessThan(PHONE.height);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    await shot(page, 'phone-ko-empty');
    await page.locator('#payout-mode-sale').click();
    await expect(page.locator('#payout-mode-sale')).toBeFocused();
    await page.locator('#payout-total').fill('1억 2천만');
    await page.locator('#payout-refine').fill('350만');
    await page.locator('#payout-fuel').fill('12,000');
    await expect(page.locator('#payout-net')).toHaveText(/116,488,000\saUEC/);
    for (let index = 0; index < 3; index += 1) await page.locator('#payout-add').click();
    await page.locator('#payout-name-0').fill('아주긴이름을가진함대원입니다정말로길어요');
    await page.locator('#payout-role-1').selectOption('s');
    await expect(page.locator('.payout-list li')).toHaveCount(5);
    await expect(page.locator('#payout-summary')).toHaveText(/분배 금액 116,488,000\saUEC · 5명/);
    await expect(page.locator('.payout-list .payout-amount').first()).toHaveText(/^23,297,600\saUEC$/);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    // 한 사람이 한 묶음: 이름이 한 줄, 역할과 비율은 그 아래.
    const [name, role, weight] = await page.evaluate(() => ['name', 'role', 'weight'].map((key) => { const box = document.getElementById(`payout-${key}-0`).getBoundingClientRect(); return { y: box.y, height: box.height }; }));
    expect(role.y).toBeGreaterThan(name.y + name.height - 1);
    expect(Math.abs(role.y - weight.y)).toBeLessThan(2);
    // 누를 수 있는 것은 44px 이상.
    const small = await page.locator('.payout-app :is(button, input, select, summary):visible').evaluateAll((nodes) => nodes.map((node) => ({ id: node.id || node.textContent.trim().slice(0, 12), h: Math.round(node.getBoundingClientRect().height), w: Math.round(node.getBoundingClientRect().width) })).filter((box) => box.h < 44 || box.w < 44));
    expect(small).toEqual([]);
    await shot(page, 'phone-ko-result');
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize(PHONE);
    expect(await seriousAxe(page)).toEqual([]);

    // 역할별 기본 비율을 바꾸면 그 역할인 사람이 따라 바뀐다.
    await page.locator('.payout-roles > summary').click();
    await page.locator('#payout-rw-s').fill('0.5');
    await expect(page.locator('#payout-weight-1')).toHaveValue('0.5');
    await page.locator('#payout-role-2').selectOption('s');
    await expect(page.locator('#payout-weight-2')).toHaveValue('0.5');
    await page.locator('#payout-equal').click();
    await expect(page.locator('#payout-weight-1')).toHaveValue('1');

    // 오류: 읽을 수 없는 금액, 판매액보다 큰 비용, 비율 0.
    await page.locator('#payout-other').fill('많이');
    await expect(page.locator('#payout-other-note')).toHaveText('읽을 수 없는 금액입니다. 예: 2500000, 250만, 2.5m');
    await expect(page.locator('#payout-other')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#payout-out')).toContainText('위에 표시한 칸을 고치면');
    await expect(page.locator('#payout-copy')).toBeDisabled();
    await page.locator('#payout-other').fill('2억');
    await expect(page.locator('#payout-total-note')).toHaveText('비용이 판매액보다 많습니다. 분배할 금액이 없습니다.');
    await shot(page, 'phone-ko-error');
    await page.locator('#payout-other').fill('');
    for (let index = 0; index < 5; index += 1) await page.locator(`#payout-weight-${index}`).fill('0');
    await expect(page.locator('#payout-crew-note')).toHaveText('비율이 모두 0입니다. 한 사람 이상은 0보다 커야 합니다.');
    await page.locator('#payout-weight-4').fill('2');
    await expect(page.locator('.payout-list .payout-amount').last()).toHaveText(/^116,488,000\saUEC$/);
    // 사람 빼기: 초점이 남은 줄의 빼기 단추로 간다. 한 명만 남으면 뺄 수 없다.
    await page.locator('#payout-remove-4').click();
    await expect(page.locator('#payout-remove-3')).toBeFocused();
    for (let index = 3; index > 0; index -= 1) await page.locator(`#payout-remove-${index}`).click();
    await expect(page.locator('#payout-remove-0')).toBeDisabled();
    // 처음부터 다시.
    await page.locator('#payout-reset').click();
    await expect(page.locator('#payout-total')).toHaveValue('');
    await expect(page.locator('.payout-person')).toHaveCount(2);
    await expect(page).toHaveURL(/#mining\?tab=split&w=1%2C1$/);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
});

for (const [label, viewport] of [['PC', WIDE], ['phone', PHONE]]) {
    test(`English ${label}: every string reads in English and the Discord text is English`, async ({ browser }) => {
        const context = await newEnglishContext(browser, { viewport });
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        const page = await context.newPage();
        const errors = trackConsoleErrors(page);
        await openSplit(page);
        await expect(page.locator('#mining-view-split')).toHaveText('Payout split');
        await expect(page.locator('#payout-title')).toHaveText('Payout split');
        await page.locator('#payout-mode-sale').click();
        await page.locator('#payout-total').fill('750k');
        await page.locator('#payout-refine').fill('50,000');
        await page.locator('#payout-name-1').fill('Ada');
        await page.locator('#payout-role-1').selectOption('h');
        await page.locator('#payout-cut').fill('2.5');
        await expect(page.locator('#payout-summary')).toHaveText(/682,500\saUEC to split · 2 people/);
        await expect(page.locator('.payout-list .payout-who-name')).toHaveText(['Player 1', 'Ada']);
        await expect(page.locator('.payout-list .payout-role-tag')).toHaveText(['Hauling']);
        await expect(page.locator('#payout-rest')).toHaveText('Nothing left over');
        // 한글이 한 글자도 남지 않는다(이용자가 적은 이름 제외).
        expect(await page.locator('.payout-app').innerText()).not.toMatch(/[가-힣]/);
        expect(await page.locator('.payout-app').evaluate((node) => [...node.querySelectorAll('[aria-label], [placeholder]')].map((item) => `${item.getAttribute('aria-label') || ''}${item.getAttribute('placeholder') || ''}`).join(' '))).not.toMatch(/[가-힣]/);
        await page.locator('#payout-copy').click();
        await expect(page.locator('#payout-status')).toHaveText('Text copied. Paste it into Discord.');
        expect((await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/)).toEqual([
            '**Payout split**', 'Sale 750,000 aUEC − costs 50,000 aUEC = 700,000 aUEC', '(refinery 50,000 · fuel 0 · other 0)',
            'Fleet cut 2.5% → 17,500 aUEC', '682,500 aUEC to split · 2 people', '1. Player 1 — 341,250 aUEC', '2. Ada (Hauling) — 341,250 aUEC',
        ]);
        await expect(page.locator('#payout-share-note')).toContainText('Names will be in the link');
        expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
        expect(await seriousAxe(page)).toEqual([]);
        await shot(page, `${label.toLowerCase()}-en-result`);
        // 화면에서 언어를 바꿔도 적은 값이 남는다.
        await page.evaluate(() => window.VOLT_I18N.setLang('ko'));
        await expect(page.locator('#payout-title')).toHaveText('수익 분배');
        await expect(page.locator('#mining-view-split')).toHaveText('수익 분배');
        await expect(page.locator('#payout-name-1')).toHaveValue('Ada');
        await expect(page.locator('.payout-list .payout-role-tag')).toHaveText(['운반']);
        expect(errors).toEqual([]);
        await context.close();
    });
}

test('키보드만으로 탭에 들어가 금액을 적고 글을 복사한다. 클립보드가 막히면 직접 복사할 칸을 보여 준다', async ({ page }) => {
    await page.setViewportSize(WIDE);
    await page.addInitScript(() => {
        // 비동기 클립보드도, 복사 명령도 안 되는 브라우저.
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('blocked')) } });
        document.execCommand = () => false;
    });
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#mining');
    await expect(page.locator('#mining-app .mining-table').first()).toBeVisible({ timeout: 20000 });
    await page.locator('#mining-view-mineral').focus();
    await page.keyboard.press('End');
    await expect(page.locator('#mining-view-split')).toBeFocused();
    await expect(page.locator('#mining-view-split')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#payout-total')).toBeVisible();
    expect(await page.locator('.mining-tab[tabindex="0"]').count()).toBe(1);
    await page.keyboard.press('Tab'); // 총액 바로 적기
    await expect(page.locator('#payout-mode-total')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.locator('#payout-total')).toBeFocused();
    await page.keyboard.type('90000');
    await page.locator('#payout-copy').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#payout-status')).toHaveText('복사하지 못했습니다. 아래 칸의 글을 직접 복사해 주세요.');
    await expect(page.locator('#payout-manual')).toBeFocused();
    expect(plain(await page.locator('#payout-manual').inputValue())).toContain('1. 1번 — 45,000 aUEC');
    await page.locator('#payout-share').click();
    await expect(page.locator('#payout-status')).toHaveText('주소를 복사하지 못했습니다. 아래 칸의 주소를 직접 복사해 주세요.');
    expect(await page.locator('#payout-manual').inputValue()).toMatch(/#mining\?tab=split&total=90000&w=1%2C1$/);
    // 화살표로 다른 탭에 갔다가 돌아와도 값이 남는다.
    await page.locator('#mining-view-split').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#mining-view-ref')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#payout-total')).toHaveValue('90000');
});

test('엄격한 CSP 아래에서도 위반 없이 열리고, 계산은 정수로 맞아떨어진다', async ({ page }) => {
    await page.setViewportSize(WIDE);
    await page.route(/127\.0\.0\.1:8787\/(?:[?#].*)?$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': STRICT_CSP } });
    });
    await page.addInitScript(() => {
        window.__csp = [];
        document.addEventListener('securitypolicyviolation', (event) => window.__csp.push(`${event.violatedDirective} <- ${event.blockedURI}`));
    });
    await openSplit(page, '#mining?tab=split&total=1000&w=1,1,1');
    await expect(page.locator('.payout-list .payout-amount')).toHaveText([/^333\saUEC$/, /^333\saUEC$/, /^333\saUEC$/]);
    await expect(page.locator('#payout-rest strong')).toHaveText(/^1\saUEC$/);
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
    expect(await page.locator('.payout-app [style]').count()).toBe(0);
    const cases = await page.evaluate(() => {
        const split = window.VOLT_PAYOUT.split;
        const big = split({ total: 999999999999, costs: [1], cut: 33.3, weights: [0.01, 1000, 333.33], unit: 1 });
        return {
            even: split({ total: 900000, weights: [1, 1, 1] }),
            rounded: split({ total: 1000000, cut: 10, weights: [1.5, 1, 1], unit: 1000 }),
            zeroWeight: split({ total: 500, weights: [0, 2] }),
            allZero: split({ total: 500, weights: [0, 0] }),
            over: split({ total: 100, costs: [60, 50], weights: [1] }),
            bigSum: big.fleet + big.rest + big.shares.reduce((sum, value) => sum + value, 0),
            bigNet: big.net,
            bigInts: [big.fleet, big.rest, ...big.shares].every((value) => Number.isSafeInteger(value) && value >= 0),
        };
    });
    expect(cases.even).toMatchObject({ ok: true, net: 900000, fleet: 0, pool: 900000, shares: [300000, 300000, 300000], rest: 0 });
    expect(cases.rounded).toMatchObject({ ok: true, fleet: 100000, pool: 900000, shares: [385000, 257000, 257000], rest: 1000 });
    expect(cases.zeroWeight).toMatchObject({ ok: true, shares: [0, 500], rest: 0 });
    expect(cases.allZero).toMatchObject({ ok: false, reason: 'weightZero' });
    expect(cases.over).toMatchObject({ ok: false, reason: 'costOver' });
    expect(cases.bigSum).toBe(cases.bigNet);
    expect(cases.bigInts).toBe(true);
});

// 검증에서 더한 확인.
test('휴대폰 채광 첫 화면에서 "수익 분배" 탭이 밀지 않아도 보이고, 이름의 @ 는 디스코드 호출이 되지 않는다', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#mining');
    const tab = page.locator('#mining-view-split');
    await expect(tab).toBeVisible({ timeout: 20000 });
    for (const width of [390, 360]) {
        await page.setViewportSize({ width, height: 844 });
        const box = await tab.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    }
    await tab.click();
    await expect(page.locator('#payout-total')).toBeVisible();
    await page.locator('#payout-total').fill('1000');
    await page.locator('#payout-name-0').fill('@everyone');
    await expect(page.locator('.payout-list .payout-who-name').first()).toHaveText('@everyone');
    const text = await page.locator('#payout-preview-text').textContent();
    expect(text).toContain('1. @​everyone — 500');
    expect(text).not.toContain('@everyone');
    await page.locator('#payout-cut').fill('0.55');
    await expect(page.locator('#payout-cut-note')).toHaveText('0에서 100 사이의 숫자를 적어 주세요(소수 첫째 자리까지).');
});

test('바로가기: 무역허브 카드 · 상단 메뉴(활동) · 모바일 메뉴 · 사이트 검색이 모두 수익 분배 탭을 바로 연다', async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.setViewportSize(WIDE);
    await mockApi(page, { fleet: true });
    // 무역허브의 "활동" 묶음 카드
    await gotoSection(page, '#hub');
    const card = page.locator('#hub .hub-launch a.hub-tool[href="#mining?tab=split"]');
    await expect(card).toHaveCount(1);
    await expect(card.locator('strong')).toHaveText('수익 분배');
    await expect(card.locator('span')).toHaveText('작전 수익을 참여 인원별로 정산');
    await expect(page.locator('#hub-group-work + .hub-tools a.hub-tool[href="#mining?tab=split"]')).toHaveCount(1);
    await card.click();
    await expect(page).toHaveURL(/#mining\?tab=split(&|$)/);
    await expect(page.locator('#payout-total')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#mining-view-split')).toHaveAttribute('aria-selected', 'true');

    // 상단 메뉴 › 활동 › 수익 분배 (다른 화면에서 열어도 첫 탭이 아니라 수익 분배 탭)
    await gotoSection(page, '#missions');
    await page.locator('#nav-work-toggle').click();
    const navLink = page.locator('#nav-work-menu a[href="#mining?tab=split"]');
    await expect(navLink).toHaveText('수익 분배');
    await navLink.click();
    await expect(page.locator('#nav-work-menu')).toBeHidden();
    await expect(page).toHaveURL(/#mining\?tab=split(&|$)/);
    await expect(page.locator('#payout-total')).toBeVisible({ timeout: 20000 });

    // 사이트 검색: "수익 분배" 바로가기를 고르면 채광 첫 탭이 아니라 수익 분배 탭이 열린다.
    await gotoSection(page, '#home');
    for (const query of ['수익 분배', 'payout']) {
        await page.locator('#search-toggle').click();
        await page.locator('#global-search-input').fill(query);
        const result = page.locator('#search-results .search-result[data-search-hash="#mining?tab=split"]');
        await expect(result).toHaveCount(1);
        await expect(result.locator('.search-result-title')).toHaveText('수익 분배');
        await result.click();
        await expect(page.locator('#search-overlay')).not.toHaveClass(/active/);
        await expect(page).toHaveURL(/#mining\?tab=split(&|$)/);
        await expect(page.locator('#payout-total')).toBeVisible({ timeout: 20000 });
        await gotoSection(page, '#home');
    }
    expect(errors).toEqual([]);
});

test('바로가기 (휴대폰 · 영어): 모바일 메뉴의 Payout Split 이 수익 분배 탭을 열고, 허브 카드가 넘치지 않는다', async ({ browser }) => {
    const context = await newEnglishContext(browser, { viewport: PHONE });
    const page = await context.newPage();
    await mockApi(page, { fleet: true });
    await gotoSection(page, '#hub');
    const card = page.locator('#hub .hub-launch a.hub-tool[href="#mining?tab=split"]');
    await expect(card.locator('strong')).toHaveText('Payout Split');
    await expect(card.locator('span')).toHaveText('Split operation earnings among the crew');
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
    await page.locator('#hamburger').click();
    const link = page.locator('#mobileMenu a[href="#mining?tab=split"]');
    await expect(link).toHaveText('Payout Split');
    await link.scrollIntoViewIfNeeded();
    expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(48);
    await link.click();
    await expect(page.locator('#mobileMenu')).not.toHaveClass(/active/);
    await expect(page).toHaveURL(/#mining\?tab=split(&|$)/);
    await expect(page.locator('#payout-total')).toBeVisible({ timeout: 20000 });
    await context.close();
});
