const fs = require('node:fs');
const vm = require('node:vm');
const fixture = { window: {} };
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname, '../../data/volt-data.js'), 'utf8'), fixture);
const cmsData = fixture.window.VOLT_DATA;
const cmsProperties = { notices: 'announcements', events: 'calendar', gallery: 'gallery', 'partner-fleets': 'partnerFleets', leadership: 'leadership', timeline: 'timeline' };
// 스모크 테스트 공통 헬퍼.
// 정적 서버에는 functions/ API가 없으므로 모든 백엔드 호출을 모킹한다.
// CMS 엔드포인트는 정적 fixture의 실제 items 계약으로 응답한다.

const TEST_USER = {
    sub: 'test-user',
    username: 'tester',
    display_name: '테스트 사용자',
    avatar_url: '',
    roles: ['member', '커뮤니티 멤버'],
};

// Feature tests default to a community member. Guest/access tests opt out explicitly.
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
const textureIndex = require('../../data/starmap/textures.json');
const texturePaths = new Set(Object.values(textureIndex.textures).flatMap(entry => Object.values(entry.files).map(file => '/' + file.file)));
async function mockMapTextures(page) {
    await page.route('**/assets/models/starmap/tex/**', route => {
        const pathname = new URL(route.request().url()).pathname;
        if (!texturePaths.has(pathname) || fs.existsSync(require('node:path').join(__dirname, '../..', pathname))) return route.fallback();
        return route.fulfill({ contentType: 'image/png', body: TINY_PNG });
    });
}

// fleetMember: 함대원 역할 그 자체(서버의 features.fleetMember). 도구 공개 스위치(helperTools 등)와 따로 간다.
// VOLT AI 화면은 이 값으로만 함대원을 가린다. 기본값은 역할이 있는 로그인 계정이면 함대원이다(기존 스펙의 전제).
async function mockApi(page, { loggedIn = true, community = loggedIn, communityMember = community, configured = true, fleet = false, roles = TEST_USER.roles, fleetMember = fleet || (loggedIn && roles.length > 0) } = {}) {
    await page.route('**/api/tool-access', route => route.fulfill({ json: { community: false, helpers: false } }));
    await page.route(/\/auth\/me(?:\?.*)?$/, (route) => route.fulfill({
        json: loggedIn ? { logged_in: true, user: { ...TEST_USER, roles }, features: { communityTools: community, communityConfigured: configured, communityMember, helperTools: fleet, gunModding: fleet, starmap: fleet, fleetMember: loggedIn && fleetMember === true, fleetConfigured: true } } : { logged_in: false, features: { communityTools: community, communityConfigured: configured, helperTools: false, gunModding: false, starmap: false, fleetConfigured: true } },
    }));
    // wave1:patch-status — RSI 서버 상태 칩(/api/status). 상태별 검사는 tests/smoke/wave1-patch-status.spec.js 가 덮어쓴다.
    await page.route('**/api/status', (route) => route.fulfill({ json: { state: 'operational', incident: null, checkedAt: '2026-12-03T12:40:00.000Z', stale: false, source: 'https://status.robertsspaceindustries.com/' } }));
    // 정상 응답과 실패/빈 목록을 구분해 회귀를 검증한다.
    await page.route(/\/api\/(notices|events|gallery|partner-fleets|ship-overrides|leadership|timeline)$/, (route) => route.fulfill({ json: { items: cmsData[cmsProperties[new URL(route.request().url()).pathname.split('/').pop()]] || [] } }));
    // 홈은 본문을 뺀 공지 목록을 받는다(functions/api/notices.js ?fields=summary 와 같은 모양: content · contentEn 대신 excerpt · excerptEn).
    await page.route(/\/api\/notices\?fields=summary$/, (route) => route.fulfill({ json: { items: (cmsData.announcements || []).map(noticeSummary) } }));
    await page.route('**/api/uex/**', (route) => route.fulfill({ json: { status: 'ok', data: [] } }));
    await page.route('**/api/discord-stats', (route) => route.fulfill({ json: { memberCount: 1234 } }));
    await page.route('**/api/me/**', (route) => route.fulfill({ json: { items: [], preferences: { favorites: [], planner: {} } } }));
    await page.route(/\/api\/events\/[^/]+\/rsvp$/, (route) => route.fulfill({ json: { going: false, count: 0 } }));
    // wave2b:roster — 작전 배치 · 함대 보유 함선: 기본은 서버 미적용(available:false). 화면은 조용히 숨긴다. tests/smoke/wave2b-roster.spec.js 가 덮어쓴다.
    await page.route(/\/api\/events\/[^/]+\/ships$/, (route) => route.fulfill({ json: { available: false, code: 'fleet_roster_unavailable', viewer: 'guest', totals: { members: 0, ships: 0 } } }));
    await page.route(/\/api\/fleet\/roster$/, (route) => route.fulfill({ json: { available: false, code: 'fleet_roster_unavailable', viewer: 'guest', items: [] } }));
    // wave2b:builds — 빌드 모음(/api/builds). 기본은 서버 테이블 미적용(조용히 숨김). tests/smoke/wave2b-builds.spec.js 가 덮어쓴다.
    await page.route(/\/api\/builds(?:\/[^?]*)?(?:\?.*)?$/, (route) => route.fulfill({ json: { available: false, code: 'shared_builds_unavailable', items: [] } }));
    // VOLT AI 상태 조회(M1) — 기본 비활성. AI 테스트는 나중 등록 라우트로 덮어쓴다.
    await page.route('**/api/ai/chat', (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: false, memberOnly: true, dailyLimit: 0 } });
        return route.fulfill({ status: 503, json: { error: 'VOLT AI가 비활성화되어 있습니다.' } });
    });
}

// Static dev-server fixture for the separately authenticated CMS source route.
async function mockAdminShipSource(page) {
    await page.route('**/api/admin/ship-source/**', (route) => {
        const file = new URL(route.request().url()).pathname.split('/ship-source/')[1];
        return route.fulfill({ path: require('node:path').join(__dirname, '../../data', file),
            contentType: file.endsWith('.json') ? 'application/json' : 'application/javascript' });
    });
}

function trackConsoleErrors(page) {
    const errors = [];
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(String(error)));
    return errors;
}

async function gotoSection(page, hash) {
    await page.goto(`/${hash || ''}`);
    // #loading-splash starts hidden, so it is not a readiness signal. main.js assigns window.VOLT_APP
    // right after init() returns (synchronously, after the first showSection()), and also when init
    // failed or a module such as navigation.js was blocked — so it holds in degraded mode too.
    await page.waitForFunction(() => Boolean(window.VOLT_APP));
}

// The site defaults to Korean regardless of browser locale (js/i18n.js: ?lang -> saved volt-lang -> ko).
// English specs make that choice explicit by seeding the saved language before the first load.
// It only seeds when nothing is saved yet, so an in-test language switch survives a reload.
async function seedLanguage(context, lang) {
    await context.addInitScript((value) => {
        try {
            if (!window.localStorage.getItem('volt-lang')) window.localStorage.setItem('volt-lang', value);
        } catch (_e) { /* about:blank or storage-blocked pages */ }
    }, lang);
}

async function newEnglishContext(browser, options = {}) {
    const context = await browser.newContext({ locale: 'en-US', ...options });
    await seedLanguage(context, 'en');
    return context;
}

// 함선DB(#ships)는 24척씩 나눠 그리고(더 보기), 휴대폰 폭의 기본 보기는 한 줄 목록이다.
// 전체 목록·카드 모양을 전제로 하는 검사는 주소 값(n = 그린 척 수, view = 보기 방식)으로 그 상태를 열어서 본다.
const SHIPS_ALL = '#ships?n=1000&view=cards';
const SHIPS_CARDS = '#ships?view=cards';
// 함선DB 필터는 '필터' 단추가 여는 창(넓은 화면 팝오버 · 휴대폰 시트) 안에 있다.
async function openShipFilters(page) {
    const toggle = page.locator('#ship-advanced-toggle');
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await page.locator('#ship-filter-panel[data-open]').waitFor();
}
async function closeShipFilters(page) {
    if (await page.locator('#ship-filter-panel[data-open]').count()) await page.locator('#ship-filter-apply').click();
    await page.locator('#ship-filter-panel[data-open]').waitFor({ state: 'detached' });
}

// functions/api/notices.js 의 summary() 와 같은 결과를 낸다(본문을 빼고 목록 카드용 미리보기를 넣는다).
function noticeSummary({ content, contentEn, ...rest }) {
    const excerpt = (value) => {
        const text = String(value || '').split(/\r?\n/).map((line) => line.trim())
            .filter((line) => line && !/^[■□◆◇●○▶▷※#]/u.test(line) && !/^[\s⸻─━—–=_*·.-]+$/u.test(line))
            .join(' ').replace(/\s+/g, ' ');
        return text.length > 220 ? `${text.slice(0, 220).trimEnd()}…` : text;
    };
    return { ...rest, excerpt: excerpt(content), ...(contentEn ? { excerptEn: excerpt(contentEn) } : {}) };
}

module.exports = { SHIPS_ALL, SHIPS_CARDS, openShipFilters, closeShipFilters, mockMapTextures, mockApi, trackConsoleErrors, gotoSection, TEST_USER, mockAdminShipSource, seedLanguage, newEnglishContext, noticeSummary };
