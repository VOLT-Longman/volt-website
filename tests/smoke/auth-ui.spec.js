const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext } = require('./helpers');

// 헤더/모바일 auth UI(js/auth-ui.js) i18n + 상태 렌더 회귀 가드.
test.describe('헤더 인증 UI (KO/EN)', () => {
    test('KO 비로그인: 데스크톱/모바일 로그인 버튼 한국어', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '');
        await expect(page.locator('#volt-auth-desktop')).toContainText('Discord 로그인');
        await expect(page.locator('#volt-auth-mobile')).toContainText('Discord 로그인');
    });

    test('EN 비로그인: 로그인 버튼 영어', async ({ browser }) => {
        const ctx = await newEnglishContext(browser);
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '');
        await expect(page.locator('#volt-auth-desktop')).toContainText('Sign in with Discord');
        // 이름은 보이는 글자에서 나온다(aria-label 로 덮어쓰지 않는다). 데스크톱 자리는 접힌 메뉴 안이라 글자로 확인한다.
        await expect(page.locator('#volt-auth-desktop .volt-auth-login')).toHaveText('Sign in with Discord');
        await expect(page.locator('#volt-auth-desktop .volt-auth-login')).not.toHaveAttribute('aria-label', /.*/);
        await ctx.close();
    });

    test('KO 로그인(mock): 계정 이름 + 로그아웃 표시', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        await gotoSection(page, '');
        const desktop = page.locator('#volt-auth-desktop');
        await expect(desktop).toContainText('테스트 사용자');
        await expect(desktop.locator('.volt-auth-logout')).toHaveText('로그아웃');
        await expect(desktop.locator('.volt-auth-logout')).toHaveAttribute('href', '/auth/logout');
        await expect(page.locator('#volt-auth-mobile')).toContainText('테스트 사용자');
    });

    test('EN 로그인(mock): 로그아웃/계정 문구 영어', async ({ browser }) => {
        const ctx = await newEnglishContext(browser);
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: true });
        await gotoSection(page, '');
        const desktop = page.locator('#volt-auth-desktop');
        await expect(desktop.locator('.volt-auth-logout')).toHaveText('Sign out');
        await expect(desktop.locator('.volt-auth-user')).toHaveAttribute('aria-label', /Signed in as/);
        await ctx.close();
    });

    test('언어 토글: 로그인 상태 auth UI 즉시 재렌더', async ({ browser }) => {
        const ctx = await browser.newContext({ locale: 'ko-KR' });
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: true });
        await gotoSection(page, '');
        const desktop = page.locator('#volt-auth-desktop');
        await expect(desktop.locator('.volt-auth-logout')).toHaveText('로그아웃');
        await page.locator('.nav-lang [data-set-lang="en"]').click();
        await expect(desktop.locator('.volt-auth-logout')).toHaveText('Sign out');
        await ctx.close();
    });

    test('/auth/me 실패: 재시도 문구 i18n(KO/EN)', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await page.route('**/auth/me', (route) => route.fulfill({ status: 500, json: {} }));
        await gotoSection(page, '');
        await expect(page.locator('#volt-auth-desktop')).toContainText('인증 재시도');
        await expect(page.locator('#volt-auth-desktop .volt-auth-warning')).toHaveCount(1);
    });

    test('EN /auth/me 실패: 재시도 문구 영어', async ({ browser }) => {
        const ctx = await newEnglishContext(browser);
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: false });
        await page.route('**/auth/me', (route) => route.fulfill({ status: 500, json: {} }));
        await gotoSection(page, '');
        await expect(page.locator('#volt-auth-desktop')).toContainText('Retry sign-in');
        await ctx.close();
    });
});

// 로그아웃은 POST 로 보낸다. 링크의 href(GET)는 스크립트가 없을 때와 POST 가 실패했을 때의 예비 경로다.
test.describe('헤더 로그아웃 (POST)', () => {
    async function watchLogout(page, { postStatus = 200 } = {}) {
        const seen = [];
        let signedOut = false;
        await page.route(/\/auth\/me(?:\?.*)?$/, (route) => (signedOut
            ? route.fulfill({ json: { logged_in: false, features: { communityTools: true, communityConfigured: true, helperTools: false, gunModding: false, starmap: false, fleetConfigured: true } } })
            : route.fallback()));
        await page.route('**/auth/logout', (route) => {
            const request = route.request();
            seen.push({ method: request.method(), navigation: request.isNavigationRequest(), body: request.postData() });
            if (request.method() === 'POST') {
                if (postStatus === 200) signedOut = true;
                return route.fulfill({ status: postStatus, json: postStatus === 200 ? { ok: true } : { error: 'Method not allowed' } });
            }
            signedOut = true;
            return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>signed out</title><p id="legacy-logout">signed out</p>' });
        });
        return seen;
    }

    test('데스크톱: 로그아웃을 누르면 POST 한 번만 보내고 홈을 새로 연다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        const seen = await watchLogout(page);
        await gotoSection(page, '#faq');
        await expect(page.locator('#volt-auth-desktop .volt-auth-logout')).toHaveText('로그아웃');
        await page.evaluate(() => { window.__beforeLogout = true; });
        await page.locator('#volt-auth-desktop .volt-auth-logout').click();
        // 페이지를 새로 받아(표시가 사라짐) 주소의 해시 없이 홈으로 온다.
        await page.waitForFunction(() => !window.__beforeLogout && Boolean(window.VOLT_APP));
        expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe('/');
        await expect(page.locator('#volt-auth-desktop')).toContainText('Discord 로그인');
        await expect(page.locator('#volt-auth-desktop .volt-auth-logout')).toHaveCount(0);
        expect(seen).toEqual([{ method: 'POST', navigation: false, body: null }]);
    });

    test('모바일 메뉴: 로그아웃도 POST 로 보낸다', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await mockApi(page, { loggedIn: true });
        const seen = await watchLogout(page);
        await gotoSection(page, '');
        await page.locator('.hamburger').click();
        const logout = page.locator('#volt-auth-mobile .volt-auth-logout');
        await expect(logout).toBeVisible();
        await page.evaluate(() => { window.__beforeLogout = true; });
        await logout.click();
        await page.waitForFunction(() => !window.__beforeLogout && Boolean(window.VOLT_APP));
        await expect(page.locator('#volt-auth-mobile')).toContainText('Discord 로그인');
        expect(seen).toEqual([{ method: 'POST', navigation: false, body: null }]);
    });

    test('POST 를 받지 못하는 서버(배포 중)에서는 예전 GET 주소로 넘어가 로그아웃한다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        const seen = await watchLogout(page, { postStatus: 405 });
        await gotoSection(page, '');
        await page.locator('#volt-auth-desktop .volt-auth-logout').click();
        await expect(page.locator('#legacy-logout')).toHaveText('signed out');
        expect(new URL(page.url()).pathname).toBe('/auth/logout');
        expect(seen.map(({ method, navigation }) => `${method}:${navigation}`)).toEqual(['POST:false', 'GET:true']);
    });

    test('두 번 눌러도 요청은 한 번, 새 탭 열기(Ctrl+클릭)는 링크 기본 동작에 맡긴다', async ({ page }) => {
        await mockApi(page, { loggedIn: true });
        const seen = [];
        await page.route('**/auth/logout', async (route) => {
            seen.push(route.request().method());
            // 응답을 늦춰 두 번째 클릭이 첫 요청이 끝나기 전에 일어나게 한다.
            await new Promise((resolve) => setTimeout(resolve, 400));
            return route.fulfill({ json: { ok: true } });
        });
        await gotoSection(page, '');
        const prevented = await page.evaluate(() => {
            const link = document.querySelector('#volt-auth-desktop .volt-auth-logout');
            const fire = (init) => { const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }); link.addEventListener('click', (e) => { if (init.ctrlKey) e.preventDefault(); }, { once: true }); link.dispatchEvent(event); return event; };
            // Ctrl+클릭: 사이트 코드가 막지 않는다(여기서는 시험이 새 탭이 열리지 않게 막을 뿐).
            const ctrlFetches = [];
            const originalFetch = window.fetch;
            window.fetch = (...args) => { ctrlFetches.push(String(args[0])); return originalFetch(...args); };
            fire({ ctrlKey: true });
            const afterCtrl = ctrlFetches.filter((url) => url.includes('/auth/logout')).length;
            fire({}); fire({});
            return { afterCtrl, afterTwo: ctrlFetches.filter((url) => url.includes('/auth/logout')).length };
        });
        expect(prevented).toEqual({ afterCtrl: 0, afterTwo: 1 });
        await expect.poll(() => seen).toEqual(['POST']);
    });
});
