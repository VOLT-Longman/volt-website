const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection, newEnglishContext } = require('./helpers');

// 개인정보 안내(#privacy): 정책 화면 아래 칸, 바닥글 링크, Discord 로그인 단추 옆 한 줄.
test.describe('개인정보 안내', () => {
    test('#privacy 로 바로 열면 정책 화면의 개인정보 안내가 보인다(최종 업데이트 날짜, 요청 창구)', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '#privacy');
        await expect(page.locator('#policy')).toHaveClass(/active/);
        const notice = page.locator('#privacy');
        await expect(notice).toBeInViewport();
        await expect(notice.locator('h3')).toHaveText('개인정보 안내');
        await expect(notice.locator('.privacy-updated')).toHaveText('최종 업데이트: 2026-12-30');
        await expect(notice.locator('h4')).toHaveText(['로그인하지 않고 볼 때', 'Discord로 로그인하면', '멤버가 직접 남기는 자료', '어디에 두고, 누가 보나', '지우거나 사본을 받으려면']);
        await expect(notice).toContainText('삭제를 요청하기 전까지 보관합니다');
        await expect(notice).toContainText('운영진에게 요청해 주세요');
        await expect(notice).not.toContainText('임원진');
        await expect(notice).toContainText('인사처리는 Discord의 HR전략실 역할을 현재 보유한 계정만 할 수 있습니다.');
        await expect(notice).toContainText('인사 전용 DB에는 마이페이지의 자료 삭제가 적용되지 않습니다.');
        await expect(notice).toContainText('Google Forms 응답, RSI 가입 신청 및 Discord 역할은 자동 수집·변경하지 않습니다.');
        // 요청 창구는 사이트가 이미 안내하는 함대 Discord 주소다.
        await expect(notice.locator('a[href^="http"]')).toHaveAttribute('href', 'https://discord.gg/volt-starcitizen');
        // 주소는 그대로 남고(모르는 주소 알림으로 지워지지 않는다) 운영정책 목록도 함께 있다.
        expect(new URL(page.url()).hash).toBe('#privacy');
        await expect(page.locator('#policy-list .policy-section').first()).toBeAttached();
    });

    // 2026-12-23 라이브 확인: 방문 통계 · 봇 확인 스크립트는 사이트 코드가 아니라 Cloudflare 가 넣는다. 안내문은 본 대로만 적는다.
    test('Cloudflare 가 넣는 스크립트와 쿠키를 본 대로 적는다(쿠키 없이 집계한다는 단정은 없다)', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '#privacy');
        const notice = page.locator('#privacy');
        await expect(notice).toContainText('Cloudflare가 방문 수를 세는 스크립트와 자동 접속(봇)인지 확인하는 스크립트를 페이지에 직접 넣습니다.');
        await expect(notice).toContainText('2026-12-23에 로그인하지 않고 열어 봤을 때 쿠키는 하나도 생기지 않았습니다.');
        await expect(notice).toContainText('광고는 넣지 않았습니다. 이 사이트가 직접 남기는 쿠키는 로그인에 쓰는 쿠키뿐입니다.');
        await expect(notice).toContainText('위에 적은 Cloudflare 스크립트 말고 다른 추적 도구는 넣지 않았습니다.');
        await expect(notice).not.toContainText('쿠키 없이 집계');
        await expect(notice).not.toContainText('광고나 다른 추적 도구는 넣지 않았습니다');
        // 어색하던 두 문장도 쉬운 말로 바꿨다.
        await expect(notice).toContainText('함대 역할이 하나도 없으면');
        await expect(notice).not.toContainText('모두 없는 것으로 확인되면');
        await expect(notice).not.toContainText('로그인한 적이 있다는 표시 쿠키');
        // 저장소의 페이지에는 방문 통계 태그가 없다(라이브에서 Cloudflare 가 붙인다).
        expect(await page.locator('script[src*="cloudflareinsights"], script[data-cf-beacon]').count()).toBe(0);
    });

    test('바닥글 링크로 다른 화면에서 개인정보 안내로 간다', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '#faq');
        await page.locator('.footer a[href="#privacy"]').click();
        await expect(page.locator('#policy')).toHaveClass(/active/);
        await expect(page.locator('#privacy')).toBeInViewport();
    });

    test('영어 화면: 모든 글이 영어로 바뀐다', async ({ browser }) => {
        const ctx = await newEnglishContext(browser);
        const page = await ctx.newPage();
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '#privacy');
        const notice = page.locator('#privacy');
        await expect(notice.locator('h3')).toHaveText('Privacy notice');
        await expect(notice.locator('.privacy-updated')).toHaveText('Last updated: 2026-12-30');
        await expect(notice).not.toContainText(/[가-힣]/);
        await expect(notice).toContainText('Cloudflare, which serves this site, adds its own scripts to each page');
        await expect(notice).toContainText('The only cookies this site sets itself are the ones used for signing in.');
        await expect(notice).not.toContainText('without cookies');
        await expect(notice).toContainText('Only accounts that currently hold the Discord HR Strategy Office role can process personnel records.');
        await expect(notice).toContainText('My Page deletion does not cover the separate HR database.');
        await expect(page.locator('.footer a[href="#privacy"]')).toHaveText('Privacy notice');
        await ctx.close();
    });

    test('마이페이지 로그인 안내: 로그인 단추 아래에 저장 항목 한 줄과 개인정보 안내 링크', async ({ page }) => {
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '#mypage');
        const note = page.locator('#mypage .login-privacy-note');
        await expect(note).toContainText('로그인하면 Discord 계정 번호, 이름, 프로필 사진 주소, 함대 역할을 저장합니다.');
        await note.locator('a').click();
        await expect(page.locator('#policy')).toHaveClass(/active/);
        await expect(page.locator('#privacy')).toBeInViewport();
    });

    test('커뮤니티 멤버 전용 안내: 로그인하지 않았을 때만 한 줄이 붙는다', async ({ page }) => {
        await mockApi(page, { loggedIn: false, community: false });
        await gotoSection(page, '#ships');
        const gate = page.locator('#ships .community-gate');
        await expect(gate.locator('a[href^="/auth/discord/login"]')).toBeVisible();
        await expect(gate.locator('.login-privacy-note a')).toHaveAttribute('href', '#privacy');
    });

    test('커뮤니티 멤버 전용 안내: 로그인했지만 역할이 없으면 로그인 한 줄은 없다', async ({ page }) => {
        await mockApi(page, { loggedIn: true, community: false, communityMember: false, roles: [] });
        await gotoSection(page, '#ships');
        const gate = page.locator('#ships .community-gate');
        await expect(gate).toBeVisible();
        await expect(gate.locator('.login-privacy-note')).toHaveCount(0);
    });

    for (const [name, size] of [['데스크톱 1366', { width: 1366, height: 768 }], ['휴대폰 390', { width: 390, height: 844 }]]) {
        test(`${name}: 안내 글이 화면 밖으로 넘치지 않고 본문 글자가 14px 이상이다`, async ({ page }) => {
            await page.setViewportSize(size);
            await mockApi(page, { loggedIn: false });
            await gotoSection(page, '#privacy');
            const result = await page.locator('#privacy').evaluate((node) => ({
                overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
                    || [...node.querySelectorAll('li, p, h3, h4')].some((item) => item.getBoundingClientRect().right > document.documentElement.clientWidth + 1),
                smallest: Math.min(...[...node.querySelectorAll('li')].map((item) => Number.parseFloat(getComputedStyle(item).fontSize))),
            }));
            expect(result.overflow).toBe(false);
            expect(result.smallest).toBeGreaterThanOrEqual(14);
        });
    }

    test('넓은 화면(1920): 안내 칸이 위의 정책 조항과 같은 왼쪽 끝에서 시작하고, 글 줄은 길어지지 않는다', async ({ page }) => {
        await page.setViewportSize({ width: 1920, height: 1080 });
        await mockApi(page, { loggedIn: false });
        await gotoSection(page, '#privacy');
        await expect(page.locator('#policy-list .policy-section').first()).toBeVisible();
        const edges = await page.evaluate(() => {
            const left = (selector) => Math.round(document.querySelector(selector).getBoundingClientRect().left);
            const right = (selector) => Math.round(document.querySelector(selector).getBoundingClientRect().right);
            const fontSize = Number.parseFloat(getComputedStyle(document.querySelector('#privacy li')).fontSize);
            return { list: left('#policy-list'), listRight: right('#policy-list'), notice: left('#privacy'), noticeRight: right('#privacy'),
                widestLine: Math.max(...[...document.querySelectorAll('#privacy li')].map((item) => item.getBoundingClientRect().width)) / fontSize };
        });
        expect(edges.notice).toBe(edges.list);
        // 폭은 읽는 칸(--page-read: 920px) 그대로다: 화면 폭만큼 늘어나 글 줄이 길어지지 않는다.
        expect(edges.noticeRight - edges.notice).toBe(920);
        expect(edges.listRight).toBeGreaterThan(edges.noticeRight);
        // 한글 한 글자 폭은 글자 크기와 거의 같다: 한 줄이 80자를 넘지 않는다.
        expect(edges.widestLine).toBeLessThanOrEqual(80);
    });
});
