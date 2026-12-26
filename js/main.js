/**
 * VOLT Fleet - Main Script (v3)
 * ==============================
 * 1. Renderers  - 데이터 → HTML
 * 2. Navigation - 섹션 전환 / URL / 모바일 / 활성 링크
 * 3. Features   - 스플래시 / 테마 / 검색 / 모달 / reveal
 * 4. Init
 */

(function () {
    'use strict';

    const data = window.VOLT_DATA;
    const CANONICAL_SHIP_OVERRIDE_KEYS = new Set(['name', 'nameKo', 'hidden']);
    if (!data) {
        console.error('VOLT_DATA 미로드');
        // 콘텐츠 원본이 없으면 렌더할 것이 없어 여기서 중단하지만, 최소한 스플래시가
        // 무한 로딩으로 남지 않게 걷어 "복구 불가 상태"를 화면으로 알 수 있게 한다.
        const splash = document.getElementById('loading-splash');
        if (splash) splash.hidden = false;
        return;
    }
    // 랜딩 강화 레이어(js/landing.js)는 선택적이다. 호출부가 window.VOLT_LANDING?.() 옵셔널
    // 체이닝으로 접근하므로 로드 실패(캐시 skew·네트워크·보안 규칙) 시에도 핵심 사이트가 죽지 않는다.
    if (!window.VOLT_LANDING) console.warn('VOLT_LANDING 미로드 — 랜딩 강화 레이어 없이 계속 진행');
    // ShipDB 2.0 live 레이어(스펙/구매처, 합계 ~500KB)는 함선DB 첫 진입 전까지 로드하지 않는다.
    // 함선DB 첫 진입 시 지연 로드한다. 로드 실패 시 모달은 live 섹션 없이 canonical 정보로 폴백한다.
    let shipLiveState = 'idle';
    let shipLivePromise = null;
    function ensureShipLiveData() {
        if (!canUseCommunityTools()) return Promise.resolve();
        if (shipLiveState === 'loaded') return Promise.resolve();
        if (shipLiveState === 'loading') return shipLivePromise;
        shipLiveState = 'loading';
        shipLivePromise = new Promise((resolve) => {
            if (window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET) { shipLiveState = 'loaded'; return resolve(); }
            const mainSrc = document.querySelector('script[src*="js/main.js"]')?.getAttribute('src') || '';
            const version = (mainSrc.match(/\?v=([\w.-]+)/) || [])[1];
            let remaining = 2;
            const done = () => {
                remaining -= 1;
                if (remaining > 0) return;
                shipLiveState = window.VOLT_SHIP_LIVE_STATS && window.VOLT_SHIP_MARKET ? 'loaded' : 'idle';
                // 검색 색인에 한국어 패치 설명이 포함되도록 전역 검색 캐시를 무효화한다 (C-1).
                if (shipLiveState === 'loaded') invalidateSearchCache();
                resolve();
            };
            for (const file of ['data/ship-live-stats.js', 'data/ship-market.js']) {
                const script = document.createElement('script');
                script.src = `${file}${version ? `?v=${version}` : ''}`;
                script.onload = done;
                script.onerror = () => { console.warn(`${file} 로드 실패 — 함선 모달 live 정보 폴백`); done(); };
                document.head.appendChild(script);
            }
        });
        return shipLivePromise;
    }
    const staticLeadership = Array.isArray(data.leadership) ? data.leadership.slice() : [];
    // 사이트 데이터를 막은 브라우저에서는 localStorage 접근 자체가 예외를 던진다(P1-6).
    // helper-common 의 safeStorage 를 쓰고, 그 파일이 없을 때도 init 이 멈추지 않게 같은 규칙의 대체를 둔다.
    const appStorage = window.VOLT_HELPER?.safeStorage?.local || (() => {
        const memory = new Map();
        return {
            getItem(key) { try { return window.localStorage.getItem(key); } catch (_error) { return memory.get(key) ?? null; } },
            setItem(key, value) { try { window.localStorage.setItem(key, value); } catch (_error) { memory.set(key, String(value)); } },
            removeItem(key) { memory.delete(key); try { window.localStorage.removeItem(key); } catch (_error) { /* memory copy removed */ } },
        };
    })();
    // AbortSignal.timeout 이 없는 iOS 15.0~15.3 에서도 요청 시간 제한이 init 을 멈추지 않게 한다.
    const timeoutSignal = window.VOLT_HELPER?.timeoutSignal || ((ms) => {
        if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
        const controller = new AbortController();
        window.setTimeout(() => controller.abort(), ms);
        return controller.signal;
    });

    function renderInlineIcon(name, className = 'inline-svg-icon') {
        const icons = {
            check: '<path d="m5 12 4 4 10-10"></path>'
        };
        return `<svg class="${className}" aria-hidden="true" viewBox="0 0 24 24" fill="none">${icons[name] || ''}</svg>`;
    }


    function trackEvent(name, params = {}) {
        if (!name) return;
        const payload = { event_category: 'VOLT', ...params };
        if (typeof window.gtag === 'function') {
            window.gtag('event', name, payload);
            return;
        }
        if (typeof window.plausible === 'function') {
            window.plausible(name, { props: payload });
        }
    }

    const localization = window.VOLT_LOCALIZATION || {};

    // Router/Navigation은 js/navigation.js로 분리됨(window.VOLT_NAV). main.js는
    // 기존 호출처를 그대로 두기 위해 공개 함수를 별칭으로 바인딩한다.
    // navigation.js가 로드 실패해도(캐시 skew·네트워크·보안 규칙) init() 전체가 죽지 않도록
    // no-op 폴백을 둔다 — 이 구조분해 대입 자체가 이전엔 최우선 단일 실패점이었다(D-1).
    const nav = window.VOLT_NAV || {
        showSection() {}, parseRouteFromHash() { return { section: 'home', anchorId: null }; },
        getInitialRoute() { return { section: 'home', anchorId: null, url: window.location.href }; },
        setupNavLinks() {}, setupMobileMenu() {}, setMobileMenuState() {}, closeMoreMenu() {}, closeTradeMenu() {}, init() {},
    };
    if (!window.VOLT_NAV) console.warn('VOLT_NAV 미로드 — 내비게이션 없이 계속 진행(섹션 전환 불가)');
    const { showSection, parseRouteFromHash, getInitialRoute, setupNavLinks, setupMobileMenu, setMobileMenuState, closeMoreMenu, closeTradeMenu } = nav;
    // UEX 데이터/계산 계층(js/uex.js, window.VOLT_UEX)은 무역플래너 파일과 함께 처음 열 때 받는다(initInner 의 onToolLoad).
    // 런타임 i18n(js/i18n.js, window.VOLT_I18N). 동적 콘텐츠는 언어별 필드(_en)를 선택해 렌더한다.
    const i18n = window.VOLT_I18N;
    function currentLang() { return i18n && i18n.getLang ? i18n.getLang() : 'ko'; }
    function tx(item, field) {
        if (!item) return '';
        const en = item[`${field}En`] || item[`${field}_en`];
        return currentLang() === 'en' && en ? en : item[field];
    }
    // 배열 필드용(예: competencies_en). EN이고 배열이 있으면 그걸, 아니면 KO 원본.
    function txArr(item, field) {
        const en = item && (item[`${field}En`]?.length ? item[`${field}En`] : item[`${field}_en`]);
        return currentLang() === 'en' && Array.isArray(en) && en.length ? en : (item && Array.isArray(item[field]) ? item[field] : []);
    }
    function i18nT(key, fallback) { return i18n && i18n.t ? i18n.t(key) : (fallback || key); }
    const SECTION_TITLE_KEYS = Object.freeze({
        about: 'nav.about', timeline: 'nav.history', leadership: 'nav.leadership', 'partner-fleets': 'nav.partners',
        hub: 'nav.tradeHub', streamers: 'nav.streamers', gallery: 'nav.gallery', join: 'nav.join', mypage: 'mypage.title',
        notices: 'nav.notices', ships: 'nav.ships', loadout: 'nav.loadout', 'trade-planner': 'nav.tradePlanner', schedule: 'nav.schedule',
        policy: 'nav.policy', faq: 'nav.faq', guide: 'nav.tradeGuide', mining: 'nav.mining', hauling: 'nav.hauling', gear: 'nav.gear', ai: 'VOLT AI', comms: 'nav.comms',
        links: 'nav.links', // wave1:links
        patch: 'nav.patch', // wave2a:patch-changes
        'fleet-ships': 'nav.fleetShips', // wave2b:roster
        builds: 'nav.builds', // wave2b:builds
    });
    // 탭 제목: "화면 이름 | VOLT …". 함선 상세 · 공지 창이 열려 있으면 그 이름을 맨 앞에 붙인다
    // ("커틀러스 블랙 | 함선DB | VOLT …") — 방문 기록 · 북마크 · 탭에서 어느 함선 · 공지인지 구분된다.
    let titleSection = 'home';
    let titleItem = '';
    function updateDocumentTitle(section) {
        titleSection = section;
        const baseTitle = i18nT('meta.title', 'VOLT - Voyagers of Logistics and Trade');
        const sectionKey = SECTION_TITLE_KEYS[section];
        const sectionTitle = sectionKey ? i18nT(sectionKey, sectionKey) : '';
        document.title = [titleItem, sectionTitle, baseTitle].filter(Boolean).join(' | ');
    }
    function setTitleItem(text) {
        const next = String(text || '').replace(/\s+/g, ' ').trim();
        if (next === titleItem) return;
        titleItem = next;
        updateDocumentTitle(titleSection);
        // 도우미 도구 화면의 제목은 js/helper-common.js 가 적는다: 창이 닫히면 그 제목으로 돌려놓는다.
        if (!next) window.VOLT_HELPER?.updateTitle?.(titleSection);
    }
    // 공지 UI는 js/notices.js로 분리(window.VOLT_NOTICES). 호출부 무변경용 위임 shim.
    function renderNoticeFilters() { return window.VOLT_NOTICES?.renderNoticeFilters?.(); }
    // 공지 재렌더 훅(초기/CMS 로드/언어 변경)이 전부 이 shim을 지나므로 랜딩 티저도 함께 갱신한다.
    function renderAnnouncements() { window.VOLT_LANDING?.render?.(); return window.VOLT_NOTICES?.renderAnnouncements?.(); }
    function setupNoticeControls() { return window.VOLT_NOTICES?.setupNoticeControls?.(); }
    function openNoticeFromQuery() { return window.VOLT_NOTICES?.openNoticeFromQuery?.(); }
    function copyNoticeLink(id) { return window.VOLT_NOTICES?.copyNoticeLink?.(id); }
    // 일정/RSVP UI는 js/schedule.js로 분리(window.VOLT_SCHEDULE). 호출부 무변경용 위임 shim.
    function renderSchedule() { return window.VOLT_SCHEDULE?.renderSchedule?.(); }
    function setupScheduleAccordion() { return window.VOLT_SCHEDULE?.setupScheduleAccordion?.(); }
    // 함선DB UI는 js/ships.js로 분리. 기존 호출부 무변경용 위임 shim.
    function renderShips() { return window.VOLT_SHIPS?.renderShips?.(); }
    function renderShipManufacturers() { return window.VOLT_SHIPS?.renderShipManufacturers?.(); }
    function resetShipState() { return window.VOLT_SHIPS?.resetShipState?.(); }
    // 함선DB 파일(js/ships.js)은 처음 쓸 때 받는다(js/helper-common.js TABS). 이미 받았으면 바로 부른다.
    // 다른 화면(검색·마이페이지·무역플래너)에서 함선 상세를 열 때도 이 길로 받는다. 받지 못하면 알린다.
    function useShips(use) {
        if (window.VOLT_SHIPS) { use(window.VOLT_SHIPS); return; }
        const helper = window.VOLT_HELPER;
        if (!helper?.loadTool) return;
        helper.loadTool('ships').then(use).catch((error) => {
            console.warn('함선DB 화면을 불러오지 못했습니다', error);
            showToast(currentLang() === 'en' ? 'Could not load the ship database. Please try again.' : '함선DB를 불러오지 못했습니다. 다시 시도해 주세요.');
        });
    }
    function openShipModal(ship) {
        if (!canUseCommunityTools()) { showSection('ships'); return; }
        useShips((ships) => { if (canUseCommunityTools()) ships.openShipModal?.(ship); });
    }
    // 탭 화면 파일을 받은 뒤 use 를 부른다. 이미 받았으면 바로 부른다. 받지 못하면 부르지 않는다(화면이 '다시 시도'를 보여 준다).
    function whenTool(id, use) {
        const helper = window.VOLT_HELPER;
        if (!helper?.loadTool || helper.toolReady(id)) { use(); return; }
        helper.loadTool(id).then(use, () => {});
    }
    // 전역 검색 모달은 js/search-modal.js로 분리. 호출부 무변경용 위임 shim.
    function setupSearch() { return window.VOLT_SEARCH?.setup?.(); }
    function invalidateSearchCache() { return window.VOLT_SEARCH?.invalidateCache?.(); }
    // 정적 섹션 렌더러는 js/site-content.js에 분리한다. 기존 호출부 호환용 shim.
    function renderTimeline() { return window.VOLT_SITE_CONTENT?.renderTimeline?.(); }
    function renderHubFeatures() { return window.VOLT_SITE_CONTENT?.renderHubFeatures?.(); }
    function renderJoinSteps() { return window.VOLT_SITE_CONTENT?.renderJoinSteps?.(); }
    function renderPolicy() { return window.VOLT_SITE_CONTENT?.renderPolicy?.(); }
    function renderFaq() { return window.VOLT_SITE_CONTENT?.renderFaq?.(); }
    function renderTradeGuide() { return window.VOLT_SITE_CONTENT?.renderTradeGuide?.(); }
    const PLANNER_STORAGE_KEY = 'volt-planner-state';
    const HANGAR_KEY = 'volt-hangar';
    function preferenceKey(key) {
        return authState.loggedIn ? `${key}:user:${authState.user?.sub || 'unverified'}` : `${key}:guest`;
    }
    // selectedTags = OFF 레거시 focus/tags 칩. sizeTags·roleTags·detailRole = ON 2축 태그 필터(커밋 C).
    const shipState = { manufacturer: 'all', hideUnreleased: false, query: '', sort: 'name-asc', purpose: '', cargoMin: 0, hangarOnly: false, marketOnly: false, selectedTags: [], sizeTags: [], roleTags: [], detailRole: '', activity: '' };
    const RSI_SHIP_MATRIX_URL = 'https://robertsspaceindustries.com/ship-matrix';
    const UEX_CACHE_TTL_MS = { commodities: 60 * 60 * 1000, prices: 30 * 60 * 1000 };
    // 공개 ShipDB의 유일한 함선 목록(canonical 219 + RSI 공식 30). canonical 로드 전에는 비어 있고,
    // 로드 완료 시 adoptCanonicalShips()가 채운 뒤 CMS 오버라이드를 다시 얹는다.
    let publicShips = [];
    let canonicalPublicShips = [];
    let lastShipOverrides = [];
    let shipById = new Map();
    let deferredInstallPrompt = null;
    let authState = { loggedIn: false, user: null, roles: [], communityTools: false };
    let authStatus = 'loading';
    let authRequest = null;
    let authCheckedAt = 0;
    let authRecoveryTimer = 0;
    let authRetryAt = 0;
    // 서버가 공개라고 답하기 전에는 아무것도 열지 않는다. toolPolicyStatus 는 그 답을 받았는지(loading|ready|error).
    let publicTools = { community: false, helpers: false };
    let toolPolicyStatus = 'loading';
    let toolPolicyRequest = null;
    let fleetCheckedAt = 0;
    let communityPanelSetup = false;
    // UEX 시세 패널(상품 목록 /api/uex/commodities)은 무역플래너를 처음 열 때 한 번 준비한다.
    // 다른 화면에서 플래너로 보내는 길(journey.openRoute 등)은 모두 showSection('trade-planner') 를 먼저 부른다.
    function setupCommunityPanel() {
        if (communityPanelSetup) return;
        communityPanelSetup = true;
        window.VOLT_UEX_PANEL?.setup?.();
    }
    let communityAllowed = false;
    let userPreferencesLoaded = false;
    let liveMemberCount = null;
    let preferencesSaveTimer = null;
    let preferencesSaveAttempt = 0;
    let preferencesLoadRequest = null;
    let preferencesLoadTimer = null;
    let preferencesLoadAttempt = 0;
    let preferencesLoadError = false;
    let preferencesRevision = 0;
    // 서버 설정을 불러오는 동안 사용자가 고친 것(모양은 mergePreferenceEdits). 늦게 도착한 서버 값에 이것을 얹고, 도착 후 저장한다.
    let preferencesEditedWhileLoading = {};
    // 저장 요청은 한 번에 하나만 보낸다(먼저 보낸 요청이 늦게 도착해 최신 값을 되돌리는 일을 막는다).
    let preferencesSaveInFlight = false;
    let preferencesSaveQueued = false;

    const RECOMMENDED_TRADE_GROUPS = [
        { titleKey: 'planner.tradeShip.starter', fallback: '입문/소규모 운송 추천', shipIds: ['hull-a', 'cutlass-black', 'zeus-mk2-cl'] },
        { titleKey: 'planner.tradeShip.bulk', fallback: '대량 수송 추천', shipIds: ['caterpillar', 'hull-c'] },
        { titleKey: 'planner.tradeShip.highValue', fallback: '고가 화물/호송 추천', shipIds: ['constellation-taurus', 'zeus-mk2-cl'] },
        { titleKey: 'planner.tradeShip.mining', fallback: '채광/정제 후 운송 추천', shipIds: ['starlancer-max', 'hull-a'] }
    ];
    const localizationLookupCache = new Map();
    const RECOMMENDED_COMMODITY_CANDIDATES = [
        'Gold',
        'Beryl',
        'Laranite',
        'Agricium',
        'Titanium',
        'Diamond',
        'Quartz',
        'Medical Supplies',
        'Processed Food',
        'Distilled Spirits'
    ];
    let revealObserver;
    let activeModal = null;
    let lastModalTrigger = null;

    function escapeHtml(value) {
        if (typeof value !== 'string') return '';
        return value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatMultilineText(value) {
        return escapeHtml(value).replace(/\n/g, '<br>');
    }

    function compareText(left, right) {
        return left.localeCompare(right, 'ko', { numeric: true, sensitivity: 'base' });
    }

    function formatApproximateMemberCount(memberCount) {
        if (!Number.isInteger(memberCount) || memberCount < 0) return null;
        // 10단위로 내림: 근사 표기를 유지하되 100단위 내림처럼 크게 어긋나지 않게 한다.
        const rounded = Math.floor(memberCount / 10) * 10;
        const displayCount = rounded > 0 ? rounded : memberCount;
        return `${displayCount.toLocaleString('en-US')}+`;
    }

    async function hydrateMemberCount() {
        try {
            const response = await fetch('/api/discord-stats', { headers: { Accept: 'application/json' } });
            if (!response.ok) throw new Error(`Discord stats API failed: ${response.status}`);

            const payload = await response.json();
            if (Number.isInteger(payload?.memberCount) && payload.memberCount >= 0) {
                // 라이브값을 저장해 두면 이후 CMS 새로고침으로 renderAll이 다시 돌아도 유지된다.
                liveMemberCount = payload.memberCount;
                renderMemberCount();
            }
        } catch (error) {
            console.warn('Discord member count fallback', error);
        }
    }

    function parseLargestNumber(value) {
        const matches = String(value).match(/\d+/g);
        if (!matches) return 0;
        return Math.max(...matches.map(Number));
    }

    function getCargoValue(value) {
        return Number(String(value).replace(/[^\d]/g, '')) || 0;
    }

    function getHangar() {
        try {
            const parsed = JSON.parse(appStorage.getItem(preferenceKey(HANGAR_KEY)) || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch (error) {
            console.warn('Invalid hangar state', error);
            appStorage.removeItem(preferenceKey(HANGAR_KEY));
            return [];
        }
    }

    // edits = { 함선 id: 넣음(true) · 뺌(false) }
    function storeHangar(shipIds, edits) {
        const hangar = new Set(shipIds);
        for (const [shipId, owned] of Object.entries(edits)) {
            if (owned) hangar.add(shipId);
            else hangar.delete(shipId);
        }
        appStorage.setItem(preferenceKey(HANGAR_KEY), JSON.stringify([...hangar]));
        renderMyPage();
    }

    function setInHangar(shipId, owned) {
        const edits = { [shipId]: owned };
        storeHangar(getHangar(), edits);
        markPreferenceEdited({ hangar: edits });
        schedulePreferenceSave();
    }

    function isInHangar(shipId) {
        return getHangar().includes(shipId);
    }

    function savePlannerState() {
        const state = {
            shipId: document.getElementById('logistics-ship')?.value || '',
            shipSearch: document.getElementById('logistics-ship-search')?.value || '',
            cargoConfig: plannerCargoConfig,
            cargo: document.getElementById('logistics-cargo')?.value || ''
        };
        appStorage.setItem(preferenceKey(PLANNER_STORAGE_KEY), JSON.stringify(state));
        markPreferenceEdited({ planner: true });
        schedulePreferenceSave();
        renderMyPage();
        refreshPlannerInputs();
    }

    function refreshPlannerInputs() {
        window.VOLT_UEX_PANEL?.refreshForPlannerInputs?.();
        window.VOLT_TRADE_PLANNER?.onCargoChange?.();
        window.VOLT_JOURNEY?.renderTrade?.();
    }

    function restorePlannerState() {
        // 저장값이 깨졌을 때만 지운다. 화면 그리기 오류(모듈 로드 실패 등)로 사용자의 저장 상태를 잃지 않게
        // try 는 읽기·해석만 감싼다.
        let saved;
        try {
            const parsed = JSON.parse(appStorage.getItem(preferenceKey(PLANNER_STORAGE_KEY)) || '{}');
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Planner state is not an object');
            saved = parsed;
        } catch (error) {
            console.warn('Invalid planner state', error);
            appStorage.removeItem(preferenceKey(PLANNER_STORAGE_KEY));
            saved = {};
        }
        const state = { shipId: '', shipSearch: '', cargo: '', ...saved };
        const set = (id, value) => {
            const element = document.getElementById(id);
            if (element && value !== undefined) element.value = value;
        };
        plannerCargoConfig = state.cargoConfig || '';
        set('logistics-ship', state.shipId);
        set('logistics-ship-search', state.shipSearch);
        set('logistics-cargo', state.cargo);
        try {
            syncPlannerSelectedShip(state.shipId);
            if (state.shipId && document.getElementById('trade-planner')?.classList.contains('active') && canUseCommunityTools()) loadPlannerCargoOptions();
        } catch (error) {
            console.error('Planner restore render failed (saved state kept)', error);
        }
        syncPlannerWithContext();
    }

    function observeNewReveals(container) {
        if (!revealObserver || !container) return;
        container.querySelectorAll('.reveal:not(.revealed)').forEach((element) => {
            window.VOLT_MOTION?.prepare(element);
            revealObserver.observe(element);
        });
    }

    // 운영진 UI는 js/leadership.js로 분리(window.VOLT_LEADERSHIP). 호출부 무변경용 위임 shim.
    function renderLeaders() { return window.VOLT_LEADERSHIP?.renderLeaders?.(); }

    function renderStreamers() {
        const container = document.getElementById('streamers-grid');
        if (!container || !Array.isArray(data.streamers)) return;
        container.innerHTML = data.streamers.map((streamer) => {
            const imagePosition = streamer.imagePosition ? ` data-style-object-position="${escapeHtml(streamer.imagePosition)}"` : '';
            const icon = streamer.image
                ? `<img src="${escapeHtml(streamer.image)}" alt="${escapeHtml(tx(streamer, 'name'))}" loading="lazy" decoding="async"${imagePosition}>`
                : `<div class="streamer-icon-fallback" aria-hidden="true">${escapeHtml((streamer.name || '?').charAt(0).toUpperCase())}</div>`;
            return `<div class="streamer-card reveal">
                <div class="streamer-icon">${icon}</div>
                <h3>${escapeHtml(tx(streamer, 'name'))}</h3>
                <span class="streamer-platform">${escapeHtml(tx(streamer, 'platform'))}</span>
                <p class="streamer-description">${escapeHtml(tx(streamer, 'description'))}</p>
                <div class="streamer-details">${streamer.sections.map((section) => `<div class="streamer-sub-section"><h4>${escapeHtml(tx(section, 'title'))}</h4><p>${formatMultilineText(tx(section, 'content'))}</p></div>`).join('')}</div>
                ${renderStreamerLink(streamer)}
            </div>`;
        }).join('');
    }

    function renderStreamerLink(streamer) {
        if (!streamer.channelUrl) return '';
        return `<a href="${escapeHtml(streamer.channelUrl)}" target="_blank" rel="noopener noreferrer" class="streamer-link">${escapeHtml(i18nT('streamers.watch', '방송 보기'))}</a>`;
    }

    function renderDepartments() {
        const container = document.getElementById('about-grid');
        if (!container || !Array.isArray(data.departments)) return;
        container.innerHTML = data.departments.map((department) => `
            <div class="card about-card reveal">
                <h3>${escapeHtml(tx(department, 'name'))}</h3>
                <p>${escapeHtml(tx(department, 'description'))}</p>
            </div>`).join('');
    }

    function renderCoreValues() {
        const container = document.getElementById('culture-grid');
        if (!container || !Array.isArray(data.coreValues)) return;
        container.innerHTML = data.coreValues.map((value) => `
            <div class="culture-item reveal">
                <h4>${escapeHtml(tx(value, 'title'))}</h4>
                <p>${escapeHtml(tx(value, 'description'))}</p>
            </div>`).join('');
    }

    function renderJoinChecklist() {
        const container = document.getElementById('join-checklist');
        if (!container || !Array.isArray(data.joinChecklist)) return;
        container.innerHTML = `
            <div class="join-checklist-heading">
                <h3>${escapeHtml(i18nT('faq.preTitle', '가입 전 확인'))}</h3>
                <p>${escapeHtml(i18nT('faq.preBody', '지원 전에 가장 많이 궁금해하는 내용을 먼저 정리했습니다.'))}</p>
            </div>
            <div class="join-checklist-grid">
                ${data.joinChecklist.map((item) => `
                    <article class="join-checklist-card reveal">
                        <h4>${escapeHtml(tx(item, 'title'))}</h4>
                        <p>${escapeHtml(tx(item, 'description'))}</p>
                    </article>`).join('')}
            </div>`;
    }

    function renderFooterStreamers() {
        const container = document.getElementById('footer-streamers-list');
        if (!container || !Array.isArray(data.streamers)) return;
        container.innerHTML = data.streamers.map((streamer) => `
            <li><a href="${escapeHtml(streamer.channelUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tx(streamer, 'name'))}</a></li>`).join('');
    }

    function renderGallery() {
        const container = document.getElementById('gallery-grid');
        if (!container) return;
        if (!Array.isArray(data.gallery) || data.gallery.length === 0) {
            container.innerHTML = `
                <div class="gallery-empty">
                    <p class="gallery-empty-title">${escapeHtml(i18nT('gallery.emptyTitle', '갤러리 준비 중'))}</p>
                    <p class="gallery-empty-desc">${escapeHtml(i18nT('gallery.emptyDesc', '곧 활동 사진이 업로드될 예정입니다.'))}</p>
                </div>`;
            return;
        }
        container.innerHTML = data.gallery.map((item) => `
            <button class="gallery-item reveal" type="button" data-gallery-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(tx(item, 'title'))} ${escapeHtml(item.date)} ${escapeHtml(i18nT('gallery.viewLarger', '크게 보기'))}">
                <img src="${escapeHtml(item.thumb || item.src)}" alt="${escapeHtml(tx(item, 'title'))}" width="640" height="360" loading="lazy" decoding="async">
                <span class="gallery-item-overlay">
                    <span class="gallery-item-title">${escapeHtml(tx(item, 'title'))}</span>
                    <span class="gallery-item-meta">${escapeHtml(item.date)}</span>
                </span>
            </button>`).join('');
        observeNewReveals(container);
    }

    function getSortedShips() {
        return [...publicShips].sort(compareShips);
    }

    function compareShips(left, right) {
        const [field, direction] = shipState.sort.split('-');
        const multiplier = direction === 'desc' ? -1 : 1;
        // 승무원 수를 모르는 함선(RSI 공식 미제공)은 오름·내림 어느 쪽이든 맨 뒤에 둔다 — 0명으로 쳐서 맨 앞에 오지 않게.
        if (field === 'crew') {
            const unknown = Number(crewSortValue(left) == null) - Number(crewSortValue(right) == null);
            if (unknown) return unknown;
        }
        const comparison = compareShipField(left, right, field);
        return (comparison || compareShipNames(left, right)) * multiplier;
    }

    // 이름순은 화면에 보이는 이름 기준이다. 한국어 화면은 한국어 표시명을 'ko' 규칙으로 비교하고
    // (같으면 원문 이름으로 순서를 고정), 영어 화면은 원문 이름으로 비교한다.
    function compareShipNames(left, right) {
        if (currentLang() !== 'ko') return compareText(left.name, right.name);
        return compareText(getShipDisplayName(left), getShipDisplayName(right)) || compareText(left.name, right.name);
    }

    function compareShipField(left, right, field) {
        const sizeOrder = { '초소형': 1, '지상': 2, '소형': 3, '중형': 4, '대형': 5, '캐피탈': 6 };
        const sizeRank = (ship) => {
            const size = shipSizeForSort(ship);
            const number = String(size || '').match(/^S(\d+)$/i);
            return number ? Number(number[1]) : (sizeOrder[size] || 99);
        };
        if (field === 'size') return sizeRank(left) - sizeRank(right);
        if (field === 'crew') return (crewSortValue(left) ?? 0) - (crewSortValue(right) ?? 0);
        if (field === 'cargo') return shipCargoValue(left) - shipCargoValue(right);
        if (field === 'price') return 0; // 공개 모델에 USD 가격 없음(레거시 제거)
        return compareShipNames(left, right);
    }

    function getShipFilterTags() {
        // VOLT 편집 분류(focus·tags)는 삭제됐다. 분류는 canonical taxonomy(규모·플랫폼/역할)가 담당한다.
        return [];
    }

    function getShipManufacturers() {
        const manufacturers = new Map();
        publicShips.forEach((ship) => {
            const manufacturer = shipManufacturerMeta(ship);
            if (manufacturer.key) manufacturers.set(manufacturer.key, manufacturer);
        });
        return [...manufacturers.values()].sort((left, right) => compareText(left.label, right.label));
    }


    // 통합 태그 칩: '전체' + 역할 태그(복수 선택). 선택한 태그 중 하나라도 포함되면 표시한다.

    // ON 2축 필터 매처: 규모·플랫폼(OR) ∧ 역할 태그(OR) ∧ 세부 역할(단일 canonical 원문). taxonomy·canonical 소유.
    function matches2AxisFilter(ship) {
        const canon = window.VOLT_SHIPDB_CANONICAL;
        const t = canon && canon.taxonomy();
        const c = canon && canon.getShip(ship.id);
        if (!t || !c) return true; // 지연 로드 전엔 통과(로드 완료 후 재렌더에서 적용)
        const activity = t.browseGroups?.find((group) => group.key === shipState.activity);
        if (activity && !activity.roles.includes(c.role)) return false;
        if (shipState.sizeTags.length) {
            const sizeTag = c.platform === 'ground' ? 'ground' : (t.axes.size.map[c.size] || c.size);
            if (!shipState.sizeTags.includes(sizeTag)) return false;
        }
        if (shipState.roleTags.length) {
            const rtags = t.roleTagMap[c.role] || [];
            if (!shipState.roleTags.some((k) => rtags.includes(k))) return false;
        }
        if (shipState.detailRole && c.role !== shipState.detailRole) return false;
        return true;
    }
    function getVisibleShips() {
        const query = shipState.query.trim().toLowerCase();
        let ships = getSortedShips().filter((ship) => {
            const tags = getShipTags(ship);
            const matchesManufacturer = shipState.manufacturer === 'all' || shipManufacturerKey(ship) === shipState.manufacturer;
            const matchesReleaseState = !shipState.hideUnreleased || shipImplemented(ship);
            // 필터: 2축(규모·플랫폼 OR + 역할 태그 OR, 축 간 AND) + 세부 역할(단일 원문).
            const matchesFilters = matches2AxisFilter(ship);
            return matchesManufacturer && matchesReleaseState && matchesFilters && (!query || shipSearchRank(ship, query, tags) > 0);
        });
        // ON: 게임 파일 기준 함선과 RSI 공식(미출시) 함선을 기본 목록에 함께 표시한다.
        // 중복 에디션 별칭 7척만 리다이렉트로 제외한다. 지연 로드 전에는 보류한다.
        if (window.VOLT_SHIPDB_CANONICAL) {
            const publicIds = window.VOLT_SHIPDB_CANONICAL.publicShipIds();
            if (publicIds) ships = ships.filter((ship) => publicIds.has(ship.id));
            else if (window.VOLT_SHIPDB_CANONICAL.state === 'failed') ships = [];
        }
        if (shipState.cargoMin > 0) {
            ships = ships.filter((ship) => shipCargoValue(ship) >= shipState.cargoMin);
        }
        if (shipState.hangarOnly) {
            const hangar = getHangar();
            ships = ships.filter((ship) => hangar.includes(ship.id));
        }
        // 인게임 구매/렌탈 가능 함선만. market 레이어(지연 로드)가 아직 없으면 적용을 보류하고
        // 로드 완료 후 재렌더에서 필터링한다(전체 표시 유지 → 빈 화면 깜빡임 방지).
        if (shipState.marketOnly && window.VOLT_SHIP_MARKET) {
            ships = ships.filter((ship) => shipHasInGameMarket(ship));
        }
        // 검색어가 있으면 이름/별칭 일치 함선을 설명(번역 포함)만 일치한 함선보다 앞에 둔다 (C-1).
        // 예: "Carrack" 검색 시 설명에 Carrack이 언급된 C8 Pisces가 Carrack 본체를 밀어내지 않게.
        if (query) {
            // 친 글 그대로 이름에 있는 함선(3) → 낱말이 이름에 흩어져 있는 함선(2) → 설명만 맞은 함선(1) 순서.
            const ranks = new Map(ships.map((ship) => [ship, shipSearchRank(ship, query)]));
            ships = [3, 2, 1].flatMap((rank) => ships.filter((ship) => ranks.get(ship) === rank));
        }
        return ships;
    }

    // 시세(UEX) 레이어에 구매처 또는 렌탈 행이 하나라도 있으면 인게임에서 획득 가능.
    function shipHasInGameMarket(ship) {
        const market = (window.VOLT_SHIP_MARKET || {})[ship.id];
        if (!market) return false;
        return (Array.isArray(market.purchase) && market.purchase.length > 0)
            || (Array.isArray(market.rentals) && market.rentals.length > 0);
    }

    function getShipTags(ship) {
        return Array.isArray(ship.tags) ? ship.tags : [];
    }

    function canonicalShip(ship) {
        if (!ship || !window.VOLT_SHIPDB_CANONICAL) return null;
        return window.VOLT_SHIPDB_CANONICAL.getShip(ship.id);
    }
    function isRsiOfficialShip(ship) {
        return canonicalShip(ship)?.source === 'rsi-official';
    }
    function shipManufacturerMeta(ship) {
        const c = canonicalShip(ship);
        const raw = c?.manufacturer || ship?.manufacturer || '';
        const resolver = window.VOLT_SHIPDB_MANUFACTURERS?.resolve;
        const meta = resolver ? resolver(raw) : { key: String(raw).toLowerCase(), label: raw };
        // 한국어 화면은 한글 제조사 이름(한국어 패치 표기)으로 적는다. 표에 없는 제조사는 원문 그대로.
        const korean = currentLang() === 'en' ? '' : getLocalizationValue(meta.label, 'manufacturers');
        return korean ? { key: meta.key, label: korean } : meta;
    }
    function shipManufacturerKey(ship) {
        return shipManufacturerMeta(ship).key;
    }
    function shipManufacturerLabel(ship) {
        return shipManufacturerMeta(ship).label;
    }
    function shipImplemented(ship) {
        const c = canonicalShip(ship);
        return c?.source === 'rsi-official' ? c.implemented === true : ship?.implemented !== false;
    }
    function shipSizeForSort(ship) {
        const c = canonicalShip(ship);
        if (!c || c.source !== 'rsi-official') return ship?.size;
        const map = { small: '소형', medium: '중형', large: '대형', capital: '캐피탈', vehicle: '지상' };
        return map[c.size] || ship?.size;
    }
    // crew 이관(D3): ON이면 게임 파일 live.crewSize를 정렬 기준값으로. OFF는 레거시 수기값.
    function crewSortValue(ship) {
        const c = canonicalShip(ship);
        if (c?.source === 'rsi-official') {
            return c.crewMax ?? c.crewMin ?? null;
        }
        if (c?.crewSize != null) return c.crewSize;
        if (c?.gameMissing) return null; // 게임 파일에서 빠진 함선: 승무원 수를 모른다(0명이 아니다). 정렬에서 뒤로 보낸다.
        return parseLargestNumber(ship.crew);
    }
    // cargo 이관: ON이면 게임 파일 live.cargoScu를 화물 기준값으로(정렬·필터·플래너 게이트/시드).
    // 값은 219척 전부 레거시와 일치라 동작 불변, 출처만 canonical. OFF는 레거시.
    function shipCargoValue(ship) {
        if (!ship) return getCargoValue(undefined);
        const c = canonicalShip(ship);
        if (c?.source === 'rsi-official') return Number.isFinite(c.cargoScu) ? c.cargoScu : 0;
        if (c?.cargoScu != null) return c.cargoScu;
        return getCargoValue(ship.cargo);
    }
    // 표시용 화물량. canonical 함선에는 문자열 cargo 가 없고 cargoScu 만 있다("Hull C · " 빈칸 방지).
    function shipCargoLabel(ship) {
        if (!ship) return '';
        if (ship.cargo) return String(ship.cargo);
        return `${shipCargoValue(ship).toLocaleString(currentLang() === 'en' ? 'en-US' : 'ko-KR')}\u00a0SCU`;
    }
    // role 이관(PM): ON이면 canonical role(영문 원문)만 사용. career 조합·VOLT 수기·추론 금지.
    // {en, ko} 반환(ko는 사실 불변 UI 번역, 없으면 en 폴백). canonical role 없으면 null → 배지·필터 제외.
    function shipCanonicalRole(ship) {
        if (!ship || !window.VOLT_SHIPDB_CANONICAL) return null;
        const c = canonicalShip(ship);
        if (!c || !c.role) return null;
        const en = c.role;
        return { en, ko: window.VOLT_SHIPDB_CANONICAL.roleKo(en) || en };
    }
    // 이름으로 찾는 글: 화면에 그리는 이름(한글·영문) · 제조사 · 별칭 · 역할. 이름끼리는 '|' 로 끊는다.
    // role 이관: legacy role/role_en 대신 canonical role(EN+KO)을 색인.
    function shipSearchNames(ship) {
        const cr = shipCanonicalRole(ship);
        const c = canonicalShip(ship);
        return [
            c?.name, ship.name, getShipKoreanName(ship), shipManufacturerLabel(ship), c?.manufacturer, ship?.manufacturer,
            ...getShipAliases(ship), ...(cr ? [cr.en, cr.ko] : []), ...shipSpellingVariants(ship)
        ].filter(Boolean).join(' | ').toLowerCase();
    }
    // 같은 영문 낱말을 한글로 다르게 적는 표기(커틀라스 · 커틀러스, 컨스텔레이션 · 컨스틸레이션)는 어느 쪽으로 쳐도 같은 함선들이 나오게 한다.
    // 새 사전을 만들지 않는다: 함선 별칭 자료(data/volt-localization.js 의 ships)에 이미 적혀 있는 표기만 쓴다.
    //  · 영문 이름과 낱말 수가 같은 한글 별칭을 낱말 순서대로 짝짓는다(Cutlass Black ↔ 커틀라스 블랙).
    //  · 한 영문 낱말에 한글 표기가 둘 이상이고 글자 수와 첫소리가 같을 때만 같은 낱말의 다른 표기로 본다
    //    (제조사가 앞에 붙어 짝이 어긋난 별칭은 여기서 걸러진다).
    let shipSpellingTable = null;
    function getShipSpellingTable() {
        if (shipSpellingTable) return shipSpellingTable;
        const seen = new Map();
        for (const [name, aliases] of Object.entries(localization.ships || {})) {
            const words = String(name).toLowerCase().split(/\s+/);
            for (const alias of [].concat(aliases || [])) {
                const parts = String(alias).toLowerCase().split(/\s+/);
                if (parts.length !== words.length) continue;
                parts.forEach((part, at) => {
                    if (!/^[가-힣]{2,}$/.test(part) || !/^[a-z]{3,}$/.test(words[at])) return;
                    if (!seen.has(words[at])) seen.set(words[at], new Set());
                    seen.get(words[at]).add(part);
                });
            }
        }
        shipSpellingTable = new Map();
        for (const [word, spellings] of seen) {
            const list = [...spellings];
            const alike = list.filter((one) => list.some((other) => other !== one && other.length === one.length && hangulInitials(other) === hangulInitials(one)));
            if (alike.length > 1) shipSpellingTable.set(word, alike);
        }
        return shipSpellingTable;
    }
    function shipSpellingVariants(ship) {
        const table = getShipSpellingTable();
        if (!table.size) return [];
        return String(ship?.name || '').toLowerCase().split(/\s+/).flatMap((word) => table.get(word) || []);
    }
    // 카드에 보이는 설명(지금 언어). 보이지 않는 다른 언어 설명은 찾지 않는다 — 이유를 알 수 없는 결과가 섞이지 않게.
    // live 설명은 지연 로드이므로 로드 전에는 legacy 설명만 색인된다(로드 완료 시 검색 캐시 무효화).
    function shipSearchDescription(ship) {
        const lang = currentLang() === 'en' ? 'en' : 'ko';
        const sources = [canonicalShip(ship)?.descriptions, (window.VOLT_SHIP_LIVE_STATS || {})[ship.id]?.descriptions].filter(Boolean);
        const shown = sources.map((source) => source[lang]).filter(Boolean);
        // 한국어 설명이 없는 함선은 카드에 영문 설명이 보인다.
        return [...(shown.length ? shown : sources.map((source) => source.en)), tx(ship, 'description')].filter(Boolean).join(' ');
    }
    function buildShipSearchText(ship, tags = getShipTags(ship)) {
        return [shipSearchNames(ship), shipSearchDescription(ship), shipCargoLabel(ship), ...tags].filter(Boolean).join(' ').toLowerCase();
    }
    // 한글을 낱자로 풀어 비교한다: 받침을 치는 도중('컽')에도 '커틀러스'가 걸린다. 겹모음·겹받침도 친 순서대로 푼다.
    const HANGUL_INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
    const HANGUL_MEDIALS = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'];
    const HANGUL_FINALS = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
    function hangulLetters(text) {
        return String(text).replace(/[가-힣]/g, (syllable) => {
            const code = syllable.charCodeAt(0) - 0xAC00;
            return HANGUL_INITIALS[Math.floor(code / 588)] + HANGUL_MEDIALS[Math.floor((code % 588) / 28)] + HANGUL_FINALS[code % 28];
        });
    }
    function hangulInitials(text) {
        return String(text).replace(/[가-힣]/g, (syllable) => HANGUL_INITIALS[Math.floor((syllable.charCodeAt(0) - 0xAC00) / 588)]);
    }
    // 띄어쓰기·붙임표를 빼고 비교할 때 쓴다('f7cm' = 'F7C-M', '커틀러스블랙' = '커틀러스 블랙').
    function squeezeSearchText(text) { return String(text).replace(/[\s\-_.,·'’()/]+/g, ''); }
    // 3 = 친 글 그대로 이름·제조사·역할에 있음, 2 = 낱말이 모두 이름·제조사·역할에 있음, 1 = 보이는 설명까지 봐서 찾음, 0 = 없음.
    // 띄어 쓴 낱말은 순서와 상관없이 모두 들어 있으면 된다('anvil carrack', 'black cutlass').
    function shipSearchRank(ship, query, tags = getShipTags(ship)) {
        const words = hangulLetters(String(query).trim().toLowerCase()).split(/\s+/).filter(Boolean);
        if (!words.length) return 3;
        const names = shipSearchNames(ship);
        const nameLetters = hangulLetters(names);
        if (nameLetters.includes(words.join(' '))) return 3;
        if (words.every((word) => nameLetters.includes(word))) return 2;
        const squeezed = squeezeSearchText(words.join(''));
        if (squeezed && squeezeSearchText(nameLetters).includes(squeezed)) return 2;
        // 첫소리만 친 검색('ㅋㅌㄹㅅ').
        if (/^[ㄱ-ㅎ]{2,}$/.test(squeezed) && squeezeSearchText(hangulInitials(names)).includes(squeezed)) return 2;
        const everything = hangulLetters(buildShipSearchText(ship, tags));
        return words.every((word) => everything.includes(word)) ? 1 : 0;
    }
    function getShipSearchEntries() {
        let ships = publicShips;
        if (window.VOLT_SHIPDB_CANONICAL) {
            const publicIds = window.VOLT_SHIPDB_CANONICAL.publicShipIds();
            if (publicIds) ships = ships.filter((ship) => publicIds.has(ship.id));
        }
        return ships.map((ship) => ({
            ship,
            title: getShipDisplayName(ship),
            body: buildShipSearchText(ship),
            summary: buildShipSearchSummary(ship)
        }));
    }

    // 검색 결과에 보여 줄 요약(현재 언어). 색인 문자열(소문자·KO+EN 혼합)과 분리한다.
    function buildShipSearchSummary(ship) {
        const en = currentLang() === 'en';
        const role = shipCanonicalRole(ship);
        const canonical = canonicalShip(ship);
        const description = en ? canonical?.descriptions?.en : (canonical?.descriptions?.ko || ship.description);
        return [shipManufacturerLabel(ship), role ? (en ? role.en : role.ko) : '', shipCargoValue(ship) > 0 ? shipCargoLabel(ship) : '', description]
            .filter(Boolean).join(' · ');
    }

    function getShipAliases(ship) {
        const aliases = getLocalizationValue(ship.name, 'ships');
        return Array.isArray(aliases) ? aliases : [];
    }

    // Phase 2 표시명 정책: 한글명 우선, 영문명(ship.name) 보조. 한 곳에 모은다.
    // CMS 한글명 오버라이드(ship.nameKo)가 있으면 정적 별칭보다 우선한다.
    function getShipKoreanName(ship) {
        if (ship.nameKo && /[가-힣]/.test(ship.nameKo)) return ship.nameKo;
        return getShipAliases(ship).find((alias) => /[가-힣]/.test(alias)) || '';
    }

    // 표시명: EN이면 영문명(ship.name)만, KO면 한글명 우선·영문 보조.
    function getShipDisplayName(ship) {
        if (currentLang() === 'en') return ship.name;
        return getShipKoreanName(ship) || ship.name;
    }

    // 영어 화면에는 한글 이름을 덧붙이지 않는다(검색은 한글 별칭으로도 계속 찾는다).
    function getShipSecondaryName(ship) {
        if (currentLang() === 'en') return '';
        return getShipKoreanName(ship) ? ship.name : '';
    }

    function formatShipPrice(priceUsd) {
        return Number.isFinite(priceUsd) ? `$${priceUsd.toLocaleString('en-US')}` : i18nT('ships.priceTbd', '미공개');
    }







    function renderTradeGlossary() {
        const container = document.getElementById('guide-glossary');
        const glossary = localization.glossary || {};
        if (!container) return;
        const entries = Object.entries(glossary).slice(0, 20);
        container.innerHTML = entries.length
            ? entries.map(([term, label]) => `<div class="guide-glossary-item"><strong>${escapeHtml(term)}</strong><span>${escapeHtml(label)}</span></div>`).join('')
            : `<div class="guide-glossary-empty">${escapeHtml(i18nT('guide.glossaryEmpty', '등록된 용어가 없습니다.'))}</div>`;
    }

    function renderRecommendedTradeShips() {
        const container = document.getElementById('recommended-trade-grid');
        if (!container) return;
        container.innerHTML = RECOMMENDED_TRADE_GROUPS.map((group) => {
            const ships = group.shipIds.map((id) => shipById.get(id)).filter((ship) => ship && isPlannerEligibleShip(ship));
            return `<section class="recommended-trade-group">
                <h4>${escapeHtml(i18nT(group.titleKey, group.fallback))}</h4>
                <div>${ships.map(renderRecommendedTradeShipCard).join('')}</div>
            </section>`;
        }).join('');
    }

    function renderRecommendedTradeShipCard(ship) {
        return `<article class="recommended-trade-card">
            <strong>${escapeHtml(ship.name)}</strong>
            <span>${escapeHtml(shipCargoLabel(ship))} · ${escapeHtml(shipCanonicalRole(ship) ? (currentLang() === 'en' ? shipCanonicalRole(ship).en : shipCanonicalRole(ship).ko) : '')}</span>
            <div>
                <button class="btn btn-secondary" type="button" data-open-ship-id="${escapeHtml(ship.id)}">${escapeHtml(i18nT('tradeHub.shipDetail', '함선 상세'))}</button>
                <button class="btn btn-primary" type="button" data-use-planner-ship-id="${escapeHtml(ship.id)}">${escapeHtml(i18nT('tradeHub.useInPlanner', '무역플래너에서 사용'))}</button>
            </div>
        </article>`;
    }

    function getLogisticsShips() {
        return publicShips
            .filter(isPlannerEligibleShip)
            .sort(comparePlannerShips);
    }

    function renderLogisticsShipOptions({ refreshSummary = false } = {}) {
        const select = document.getElementById('logistics-ship');
        if (!select) return;
        const previousId = select.value;
        const selectedShipId = previousId || getPlannerStateFromStorage().shipId;
        select.innerHTML = `<option value="">${escapeHtml(i18nT('planner.shipSelectDefault', '보유 함선 선택'))}</option>${getLogisticsShips().map((ship) => (
            `<option value="${escapeHtml(ship.id)}">${escapeHtml(getShipDisplayName(ship))} · ${escapeHtml(shipCargoLabel(ship))}</option>`
        )).join('')}`;
        if (selectedShipId) select.value = selectedShipId;
        const input = document.getElementById('logistics-ship-search');
        const searching = input?.getAttribute('aria-expanded') === 'true';
        const focusedOption = document.activeElement?.dataset.plannerShipId;
        if (refreshSummary || select.value !== previousId) syncPlannerSelectedShip(select.value, searching || Boolean(input?.value));
        if (searching) {
            renderPlannerShipResults(input.value);
            if (focusedOption) document.querySelector(`[data-planner-ship-id="${CSS.escape(focusedOption)}"]`)?.focus({ preventScroll: true });
        }
        syncPlannerWithContext();
    }

    let plannerCargoShips = new Map();
    let plannerCargoConfig = '';
    let loadingPlannerCargo = false;
    async function loadPlannerCargoOptions() {
        if (loadingPlannerCargo || plannerCargoShips.size) return;
        loadingPlannerCargo = true;
        try {
            // 카고 모듈 선택지는 계산 파일(js/trade-engine.js)이 만든다. 먼저 받아 둔다.
            const [catalog] = await Promise.all([window.VOLT_HELPER.loadJson('/data/trade/cargo.json'), window.VOLT_HELPER.loadTool('trade-engine')]);
            plannerCargoShips = new Map(catalog.ships.filter(s => s.configurations?.length).map(s => [s.id, s]));
            renderLogisticsShipOptions({ refreshSummary: true });
        } catch { /* The standard ship picker and manual cargo input remain available. */ }
        finally { loadingPlannerCargo = false; }
    }

    function showPlannerCargoOptions(ship) {
        const field = document.getElementById('planner-module-field');
        const select = document.getElementById('planner-cargo-module');
        if (!field || !select) return;
        const options = window.VOLT_TRADE_ENGINE?.cargoOptions?.(plannerCargoShips.get(ship?.id), currentLang()) || [];
        field.hidden = !options.length;
        if (!options.length) return;
        document.getElementById('planner-module-label').textContent = currentLang() === 'en' ? 'Cargo module' : '카고 모듈';
        select.replaceChildren(...options.map(c => new Option(c.label, c.key)));
        const shared = window.VOLT_TRADE_ENGINE?.state?.get?.() || {};
        const key = shared.ship === ship.id ? shared.cargoConfig : plannerCargoConfig;
        const config = options.find(c => c.key === key) || options[0];
        select.value = config.key;
        if (config.key !== plannerCargoConfig) {
            plannerCargoConfig = config.key;
            setPlannerControlValue('logistics-cargo', String(config.scu));
            savePlannerState();
        }
    }

    function isPlannerEligibleShip(ship) {
        if (isRsiOfficialShip(ship)) return false;
        return shipImplemented(ship)
            && (shipCargoValue(ship) > 0 || plannerCargoShips.has(ship.id));
    }

    function comparePlannerShips(left, right) {
        const eligibilityDelta = Number(right.plannerEligible === true) - Number(left.plannerEligible === true);
        if (eligibilityDelta) return eligibilityDelta;
        const tradeDelta = getPlannerTradeScore(right) - getPlannerTradeScore(left);
        if (tradeDelta) return tradeDelta;
        const cargoDelta = shipCargoValue(right) - shipCargoValue(left);
        return cargoDelta || compareText(left.name, right.name);
    }

    function getPlannerTradeScore(ship) {
        // role 이관: ON은 canonical role KO(사실 불변 번역)로 토큰 스코어링(로케일 무관, OFF의 KO role과 동치).
        const text = [(shipCanonicalRole(ship) || {}).ko || '', ship.description].join(' ');
        const weights = { 화물: 3, 물류: 3, 무역: 3, 수송: 2, 운송: 2, 보급: 2, 산업: 1, 다목적: 1 };
        const score = Object.entries(weights).reduce((total, [token, weight]) => total + (text.includes(token) ? weight : 0), 0);
        return text.includes('전투') ? score - 0.5 : score;
    }

    function setupPlannerShipPicker() {
        const input = document.getElementById('logistics-ship-search');
        const results = document.getElementById('logistics-ship-results');
        if (!input || !results) return;
        setupSearchPicker(input, results, renderPlannerShipResults, selectPlannerShip);
        results.addEventListener('click', (event) => {
            const option = event.target.closest('[data-planner-ship-id]');
            if (option) selectPlannerShip(option.getAttribute('data-planner-ship-id'), true);
        });
        document.addEventListener('click', (event) => {
            if (!event.target.closest('#logistics-ship-picker')) closePicker(input, results);
        });
    }

    function renderPlannerShipResults(query = '') {
        const input = document.getElementById('logistics-ship-search');
        const results = document.getElementById('logistics-ship-results');
        if (!input || !results) return;
        const ships = filterPlannerShips(query).slice(0, 12);
        results.innerHTML = ships.length ? ships.map(renderPlannerShipOption).join('') : `<div class="planner-picker-empty">${escapeHtml(i18nT('planner.shipPickerEmpty', '검색 결과가 없습니다. 함선명, 제조사, 역할 또는 화물량으로 다시 검색해 보세요.'))}</div>`;
        results.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    }

    function filterPlannerShips(query) {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return getLogisticsShips();
        return getLogisticsShips().filter((ship) => buildShipSearchText(ship, getShipTags(ship)).includes(normalized));
    }

    function renderPlannerShipOption(ship) {
        const tags = getShipTags(ship).slice(0, 3).join(' · ') || ship.focus;
        const selected = document.getElementById('logistics-ship')?.value === ship.id;
        return `<button class="planner-picker-option" type="button" role="option" aria-selected="${selected}" data-planner-ship-id="${escapeHtml(ship.id)}">
            <strong>${escapeHtml(getShipDisplayName(ship))}</strong>
            ${getShipSecondaryName(ship) ? `<span class="planner-option-en">${escapeHtml(getShipSecondaryName(ship))}</span>` : ''}
            <span>${escapeHtml(shipManufacturerLabel(ship))} · ${escapeHtml(ship.size)} · ${escapeHtml(shipCargoLabel(ship))}</span>
            <small>${escapeHtml(tags)}</small>
        </button>`;
    }

    // quiet: 다른 화면에서 고른 내 함선을 따라올 때 — 기록 · 읽어 주기 없이 값만 맞춘다.
    function selectPlannerShip(shipId, setCargo = false, { quiet = false } = {}) {
        const ship = shipById.get(shipId);
        if (!ship || !isPlannerEligibleShip(ship)) return;
        if (!quiet) trackEvent('planner_ship_select', { shipId: ship.id, shipName: ship.name });
        setPlannerControlValue('logistics-ship', ship.id);
        const input = document.getElementById('logistics-ship-search');
        const cargoInput = document.getElementById('logistics-cargo');
        if (input) input.value = getShipDisplayName(ship);
        const shouldUseShipCargo = setCargo || !Number(cargoInput?.value);
        if (shouldUseShipCargo) {
            const shared = window.VOLT_TRADE_ENGINE?.state?.get?.() || {};
            const key = shared.ship === ship.id ? shared.cargoConfig : '';
            const config = plannerCargoShips.get(ship.id)?.configurations?.find(c => c.key === key);
            plannerCargoConfig = config?.key || '';
            setPlannerControlValue('logistics-cargo', String(config?.scu ?? shipCargoValue(ship)));
        }
        renderPlannerShipSummary(ship);
        window.VOLT_JOURNEY?.transport?.(ship.id, getShipDisplayName(ship));
        if (!quiet) announcePickerSelection(i18nT('planner.shipSelectedAnnounce', '{name} 함선을 선택했습니다.').replace('{name}', getShipDisplayName(ship)));
        closePicker(input, document.getElementById('logistics-ship-results'));
        savePlannerState();
    }

    function renderPlannerShipSummary(ship) {
        const summary = document.getElementById('logistics-ship-summary');
        if (!summary) return;
        summary.hidden = false;
        showPlannerCargoOptions(ship);
        const secondary = getShipSecondaryName(ship);
        const module = plannerCargoShips.get(ship.id)?.configurations?.find(c => c.key === plannerCargoConfig);
        const capacityLabel = module ? module.scu + ' SCU' : shipCargoLabel(ship);
        summary.innerHTML = `<strong>${escapeHtml(getShipDisplayName(ship))}</strong>${secondary ? `<span class="planner-summary-en">${escapeHtml(secondary)}</span>` : ''}<span>${[shipManufacturerLabel(ship), capacityLabel, ship.size].filter(Boolean).map(escapeHtml).join(' · ')}</span><small>${escapeHtml(getPlannerShipRecommendation(ship))}</small><div class="volt-tool-links"><button type="button" data-volt-open="ship" data-volt-ship-id="${escapeHtml(ship.id)}">${currentLang() === 'en' ? 'Ship DB' : '함선DB'}</button><button type="button" data-volt-open="loadout" data-volt-ship-id="${escapeHtml(ship.id)}">${currentLang() === 'en' ? 'Loadout' : '로드아웃'}</button><button type="button" class="is-ai" data-volt-open="ai" data-volt-context="trade" data-volt-ship-id="${escapeHtml(ship.id)}">${currentLang() === 'en' ? 'Review with AI' : 'AI로 운송 준비 검토'}</button></div>`;
    }

    // 언어를 바꾸면 선택한 함선 요약(이름·추천 문구)과 검색칸 이름을 새 언어로 다시 쓴다.
    function refreshPlannerShipForLanguage() {
        const shipId = document.getElementById('logistics-ship')?.value;
        const ship = shipId ? shipById.get(shipId) : null;
        if (!ship || !isPlannerEligibleShip(ship)) return;
        const input = document.getElementById('logistics-ship-search');
        if (input && input.getAttribute('aria-expanded') !== 'true') input.value = getShipDisplayName(ship);
        renderPlannerShipSummary(ship);
    }

    function getPlannerShipRecommendation(ship) {
        if (shipCargoValue(ship) >= 500) return i18nT('planner.shipRec.bulk', '대량 수송 추천');
        if (parseLargestNumber(ship.crew) <= 1) return i18nT('planner.shipRec.solo', '단독 운송 / 소규모 화물 추천');
        return i18nT('planner.shipRec.escort', '소규모 화물 / 호송 운송 추천');
    }

    function setupSearchPicker(input, results, renderOptions, onSelect) {
        const show = () => renderOptions(input.value);
        function handleKey(event) {
            if (event.isComposing || event.keyCode === 229) return;
            if (event.key === 'Escape' && !results.hidden) {
                event.preventDefault();
                input.focus();
                closePicker(input, results);
                return;
            }
            const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
            if (!arrow && (event.key !== 'Enter' || results.hidden)) return;
            if (results.hidden) show();
            const options = [...results.querySelectorAll('[role="option"]')];
            if (!options.length) return;
            event.preventDefault();
            const current = options.indexOf(document.activeElement);
            if (event.key === 'Enter') {
                const value = getPickerOptionValue(options[Math.max(0, current)]);
                input.focus();
                onSelect(value, true);
                return;
            }
            const next = event.key === 'ArrowDown' ? current + 1 : (current <= 0 ? options.length - 1 : current - 1);
            options[next % options.length].focus();
        }
        input.addEventListener('focus', show);
        input.addEventListener('input', show);
        input.addEventListener('keydown', handleKey);
        results.addEventListener('keydown', handleKey);
    }

    function getPickerOptionValue(option) {
        return option.getAttribute('data-planner-ship-id') || option.getAttribute('data-commodity-id');
    }

    function closePicker(input, results) {
        if (!input || !results) return;
        results.hidden = true;
        input.setAttribute('aria-expanded', 'false');
    }

    function announcePickerSelection(message) {
        const liveRegion = document.getElementById('planner-picker-live');
        if (liveRegion) liveRegion.textContent = message;
    }



    const cmsFailures = new Set();
    let cmsRefreshScheduled = false;
    const pendingCmsCollections = new Set();
    function scheduleCmsRefresh(collection) {
        pendingCmsCollections.add(collection);
        if (cmsRefreshScheduled) return;
        cmsRefreshScheduled = true;
        window.setTimeout(() => {
            cmsRefreshScheduled = false;
            const changed = [...pendingCmsCollections];
            pendingCmsCollections.clear();
            refreshCmsRenderedContent(changed);
        }, 50);
    }
    function renderCmsStatus() {
        let banner = document.getElementById('cms-load-status');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'cms-load-status';
            banner.setAttribute('role', 'status');
            const message = document.createElement('span');
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.addEventListener('click', () => loadCmsContent(true));
            banner.append(message, retry);
            document.querySelector('main')?.prepend(banner);
        }
        banner.hidden = cmsFailures.size === 0;
        banner.firstElementChild.textContent = i18nT('cms.unavailable', '일부 콘텐츠를 갱신하지 못했습니다. 표시된 내용은 최신이 아닐 수 있습니다.');
        banner.lastElementChild.textContent = i18nT('cms.retry', '다시 시도');
    }
    let confirmedNotices = false;
    const CMS_COLLECTIONS = { notices: 'announcements', events: 'calendar', gallery: 'gallery',
        'partner-fleets': 'partnerFleets', 'ship-overrides': null, leadership: 'leadership', timeline: 'timeline' };
    const cmsRequests = new Map(); // 받는 중인 목록 → Promise
    const cmsRequested = new Set(); // 한 번이라도 요청한 목록 (다시 시도는 이것만 다시 받는다)
    // endpoints: 받을 CMS 목록. 쓰는 섹션을 처음 열 때(loadSectionData) 받는다.
    // 이미 받은 목록은 다시 받지 않는다. forceRefresh(다시 시도 단추)는 지금까지 요청한 목록을 캐시를 건너뛰고 다시 받는다.
    function loadCmsContent(forceRefresh = false, endpoints = [...cmsRequested]) {
        return Promise.all(endpoints.filter((endpoint) => Object.hasOwn(CMS_COLLECTIONS, endpoint)).map((endpoint) => {
            if (cmsRequests.has(endpoint)) return cmsRequests.get(endpoint);
            if (!forceRefresh && cmsRequested.has(endpoint)) return Promise.resolve();
            cmsRequested.add(endpoint);
            const request = loadCmsCollection(endpoint, CMS_COLLECTIONS[endpoint], forceRefresh).finally(() => { cmsRequests.delete(endpoint); });
            cmsRequests.set(endpoint, request);
            return request;
        }));
    }
    // 공지: 홈은 본문을 뺀 가벼운 목록(?fields=summary)만 받는다. 본문이 든 전체 목록은 공지 화면 · 검색 · 공지 하나를 열 때 받는다.
    let noticeBodiesWanted = false;
    function loadNoticeBodies() {
        // 전체 목록을 받다 실패했으면(본문 없는 목록이 남아 있다) 다음 요청 때 다시 받는다.
        if (noticeBodiesWanted) return loadCmsContent(cmsFailures.has('notices'), ['notices']);
        noticeBodiesWanted = true;
        // 가벼운 목록을 이미 받았거나 받는 중이면, 그것이 끝난 뒤 전체 목록으로 한 번 더 받는다.
        const again = () => { cmsRequested.delete('notices'); return loadCmsContent(false, ['notices']); };
        const pending = cmsRequests.get('notices');
        return pending ? pending.then(again) : again();
    }
    async function loadCmsCollection(endpoint, property, forceRefresh) {
        const items = await fetchCmsCollection(endpoint === 'notices' && !noticeBodiesWanted ? '/api/notices?fields=summary' : `/api/${endpoint}`, forceRefresh);
        if (items !== null) {
            if (endpoint === 'notices') confirmedNotices = true;
            if (endpoint === 'events' && forceRefresh) window.VOLT_SCHEDULE?.clearRsvpCache?.();
            if (property) data[property] = items;
            else applyShipOverrides(items);
            cmsFailures.delete(endpoint);
            invalidateSearchCache();
            scheduleCmsRefresh(endpoint);
            if (endpoint === 'notices' && document.getElementById('notices')?.classList.contains('active')) openNoticeFromQuery();
        } else cmsFailures.add(endpoint);
        renderCmsStatus();
    }

    async function fetchCmsCollection(url, forceRefresh = false) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 5000);
        try {
            // Normal reads honor the public API's 60-second cache; retry bypasses stale failures.
            const response = await fetch(url, { cache: forceRefresh ? 'reload' : 'default', signal: controller.signal, headers: { Accept: 'application/json' } });
            if (!response.ok) throw new Error(`CMS API failed: ${response.status}`);
            const payload = await response.json();
            if (payload.warning || !Array.isArray(payload.items)) throw new Error('CMS unavailable');
            return payload.items;
        } catch (error) {
            console.warn(`CMS API fallback: ${url}`, error);
            return null;
        } finally { window.clearTimeout(timeout); }
    }

    // canonical 데이터를 1회 로드해 공개 목록을 세운다. 실패해도 화면은 빈 목록으로 안전하게 유지된다.
    let canonicalShipsPromise = null;
    function ensureCanonicalShips() {
        if (!canUseCommunityTools()) return Promise.resolve(false);
        if (canonicalShipsPromise) return canonicalShipsPromise;
        const loader = window.VOLT_SHIPDB_CANONICAL;
        if (!loader) return Promise.resolve(false);
        canonicalShipsPromise = loader.load()
            .then(() => {
                if (!canUseCommunityTools()) { canonicalShipsPromise = null; return false; }
                return adoptCanonicalShips();
            })
            .catch((error) => { canonicalShipsPromise = null; console.warn('ShipDB canonical 로드 실패', error); return false; });
        return canonicalShipsPromise;
    }

    // canonical 로드 완료 시 공개 목록을 교체한다. 사실값·표시명은 canonical/presentation이 소유하고,
    // CMS 오버라이드(표시명·숨김 등)는 그 위에 다시 적용한다.
    function adoptCanonicalShips() {
        const ships = window.VOLT_SHIPDB_CANONICAL?.publicShips();
        if (!Array.isArray(ships)) return false;
        canonicalPublicShips = ships;
        applyShipOverrides(lastShipOverrides);
        return true;
    }

    function applyShipOverrides(overrides) {
        if (Array.isArray(overrides)) lastShipOverrides = overrides;
        if (!Array.isArray(lastShipOverrides) || canonicalPublicShips.length === 0) {
            publicShips = canonicalPublicShips.slice();
            rebuildShipIndex();
            return;
        }
        const overrideById = new Map(lastShipOverrides.map((item) => [item.shipId || item.id, item]));
        // CMS hidden=true 함선은 공개 목록·검색·플래너에서 완전히 제외(소프트 삭제).
        publicShips = canonicalPublicShips
            .map((ship) => mergeShipOverride(ship, overrideById.get(ship.id)))
            .filter((ship) => ship.hidden !== true);
        rebuildShipIndex();
    }

    function mergeShipOverride(ship, override) {
        if (!override) return ship;
        const merged = { ...ship };
        Object.entries(override).forEach(([key, value]) => {
            if (['id', 'shipId', 'updatedAt'].includes(key)) return;
            if (!CANONICAL_SHIP_OVERRIDE_KEYS.has(key)) return;
            if (value === null || value === undefined || value === '') return;
            merged[key] = key === 'tags' && !Array.isArray(value) ? getShipTags({ tags: value }) : value;
        });
        return merged;
    }

    function rebuildShipIndex() {
        shipById = new Map(publicShips.map((ship) => [ship.id, ship]));
        window.VOLT_SEARCH?.invalidateCache?.();
        window.VOLT_JOURNEY?.refreshContext?.();
    }

    function getMemberCount() {
        if (Number.isFinite(data.memberCount)) return data.memberCount;
        if (Number.isFinite(data.fleet?.memberCount)) return data.fleet.memberCount;
        return null;
    }

    function getMemberLabel() {
        return formatApproximateMemberCount(liveMemberCount) || `${getMemberCount() ?? '?'}+`;
    }

    function renderMemberCount() {
        window.requestAnimationFrame(() => window.VOLT_LANDING?.renderCounts?.());
    }

    function renderPartnerFleets() {
        const container = document.getElementById('partner-fleets-grid');
        if (!container) return;
        const fleets = Array.isArray(data.partnerFleets)
            ? data.partnerFleets.filter((fleet) => fleet.published !== false)
            : [];
        if (!fleets.length) {
            container.innerHTML = `<div class="partner-fleets-empty">${escapeHtml(i18nT('partner.empty', '등록된 협력함대가 없습니다.'))}</div>`;
            return;
        }
        container.innerHTML = fleets
            .slice()
            .sort((left, right) => (Number(left.sortOrder || 0) - Number(right.sortOrder || 0)) || String(left.name || '').localeCompare(String(right.name || ''), 'ko'))
            .map(renderPartnerFleetCard)
            .join('');
        observeNewReveals(container);
    }

    function renderPartnerFleetCard(fleet) {
        const name = tx(fleet, 'name') || i18nT('partner.fallbackName', '협력함대');
        const logo = renderPartnerFleetImage(fleet, name);
        const en = currentLang() === 'en';
        const meta = [tx(fleet, 'region'), tx(fleet, 'game'), tx(fleet, 'focus')].filter(Boolean)
            .map((item) => `<span class="partner-fleet-badge">${escapeHtml(item)}</span>`)
            .join('');
        const memberText = fleet.memberCount
            ? (en ? `${Number(fleet.memberCount).toLocaleString('en-US')} ${i18nT('partner.members', 'members')}` : `멤버 ${Number(fleet.memberCount).toLocaleString('ko-KR')}명`)
            : '';
        const stats = [
            memberText,
            fleet.established ? `${i18nT('partner.founded', '창설')} ${tx(fleet, 'established')}` : ''
        ].filter(Boolean).map((item) => `<span class="partner-fleet-stat">${escapeHtml(item)}</span>`).join('');
        const links = [
            fleet.discordUrl ? `<a class="partner-fleet-link" href="${escapeHtml(fleet.discordUrl)}" target="_blank" rel="noopener noreferrer">Discord</a>` : '',
            fleet.websiteUrl ? `<a class="partner-fleet-link" href="${escapeHtml(fleet.websiteUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i18nT('partner.website', '웹사이트'))}</a>` : ''
        ].filter(Boolean).join('');
        return `
            <article class="partner-fleet-card streamer-card community-profile reveal">
                <div class="partner-fleet-header">
                    <div class="streamer-icon">${logo}</div>
                    <div class="partner-fleet-heading">
                        <h3 class="partner-fleet-title">${escapeHtml(name)}</h3>
                        <div class="partner-fleet-meta">${meta}</div>
                    </div>
                </div>
                <p class="partner-fleet-description">${escapeHtml(tx(fleet, 'description') || i18nT('partners.emptyDesc', '협력 관계 정보를 준비 중입니다.'))}</p>
                ${stats ? `<div class="partner-fleet-stats">${stats}</div>` : ''}
                ${links ? `<div class="partner-fleet-actions">${links}</div>` : ''}
            </article>
        `;
    }

    function renderPartnerFleetImage(fleet, name) {
        const imageUrl = fleet.photoUrl || fleet.imageUrl || fleet.logoUrl || '';
        if (imageUrl) {
            return `<img class="partner-fleet-logo partner-fleet-image" src="${escapeHtml(imageUrl)}" alt="${escapeHtml(name)}" width="128" height="128" loading="lazy" decoding="async">`;
        }
        return `<span class="partner-fleet-logo-fallback" aria-hidden="true">${escapeHtml(getPartnerFleetInitials(name))}</span>`;
    }

    function getPartnerFleetInitials(name) {
        return String(name || '?').trim().slice(0, 2).toUpperCase();
    }

    function renderAll() {
        window.__VOLT_FULL_REFRESH_COUNT__ = (window.__VOLT_FULL_REFRESH_COUNT__ || 0) + 1;
        renderMemberCount();
        renderDepartments();
        renderCoreValues();
        renderTimeline();
        renderLeaders();
        renderPartnerFleets();
        renderHubFeatures();
        renderStreamers();
        renderJoinSteps();
        renderJoinChecklist();
        renderFooterStreamers();
        renderNoticeFilters();
        renderAnnouncements();
        renderSchedule();
        renderPolicy();
        renderFaq();
        renderTradeGuide();
        // 함선DB(247척 그리드)·갤러리는 무거워 시작 시 렌더하지 않고, 해당 섹션에
        // 첫 진입할 때 renderSectionOnShow에서 채운다. 이미 표시된 뒤에는 refresh만.
    }

    // 지연 렌더 대상 섹션. 첫 진입 시 렌더하고, 이후 CMS 로드/언어 변경 때만 갱신한다.
    function renderShipsSection() {
        renderShipManufacturers();
        renderShips();
        // live 레이어는 여기서 로드를 시작한다 (모달이 그 전에 열리면 ships.js가 로드 후 재렌더).
        // 로드 완료 후 한 번 더 렌더한다: 카드 설명(한국어 패치 설명 통합)과 인게임 구매/렌탈 필터가
        // live/market 데이터에 의존하므로 로드 전 렌더된 카드를 최신값으로 갱신한다.
        ensureShipLiveData().then(() => {
            if (renderedLazySections.has('ships')) renderShips();
        });
        // canonical이 공개 목록의 사실원이므로 로드 완료 후 제조사 목록·그리드를 함께 갱신한다.
        ensureCanonicalShips().then(() => {
            if (!renderedLazySections.has('ships')) return;
            renderShipManufacturers();
            renderShips();
        });
    }
    const LAZY_SECTIONS = new Set(['gear', 'ships', 'gallery', 'loadout', 'mining']);
    function renderLazySection(id) {
        switch (id) {
            case 'gear': window.VOLT_GEAR?.render?.(); break;
            case 'ships': renderShipsSection(); break;
            case 'gallery': renderGallery(); break;
            case 'loadout': window.VOLT_LOADOUT?.render?.(); break;
            case 'mining': window.VOLT_MINING?.render?.(); break;
        }
    }
    const renderedLazySections = new Set();

    // 첫 화면 경량화(P1-8): 섹션이 쓰는 자료는 그 섹션을 처음 열 때 받는다. 공지와 디스코드 인원 수는 홈(공지는 공지 화면도)에서만 받는다.
    // 함선 자료(canonical·CMS 함선 보정·저장한 격납고/플래너)를 쓰지 않는 섹션(안내 화면과 개인 장비·임무·제작). 나머지 섹션은 함선 이름·격납고를 보여 줄 수 있다.
    const SHIP_FREE_SECTIONS = new Set(['home', 'about', 'join', 'notices', 'schedule', 'gallery', 'leadership', 'timeline', 'partner-fleets', 'streamers', 'policy', 'faq', 'comms', 'gear', 'missions', 'fabricator']);
    let memberCountRequested = false;
    const CMS_SECTIONS = { home: ['notices'], notices: ['notices'], schedule: ['events'], mypage: ['events'], gallery: ['gallery'], 'partner-fleets': ['partner-fleets'], leadership: ['leadership'], timeline: ['timeline'] };
    // 한 번이라도 함선 자료가 필요했으면(섹션·검색·홈 카드) 공개 정책·로그인 확인으로 받을 수 있게 된 뒤 applyCommunityGates 가 다시 받는다.
    let shipDataWanted = false;
    function loadShipData() {
        shipDataWanted = true;
        if (authState.loggedIn && !userPreferencesLoaded && !preferencesLoadError) loadUserPreferences();
        loadCmsContent(false, ['ship-overrides']).catch((error) => { console.warn('CMS content refresh failed', error); });
        return ensureCanonicalShips().then((loaded) => { if (loaded && canUseCommunityTools()) scheduleCmsRefresh('canonical-ships'); return loaded; });
    }
    function loadSectionData(id) {
        if (id === 'notices') loadNoticeBodies().catch((error) => { console.warn('CMS content refresh failed', error); });
        else if (CMS_SECTIONS[id]) loadCmsContent(false, CMS_SECTIONS[id]).catch((error) => { console.warn('CMS content refresh failed', error); });
        if (id === 'home' && !memberCountRequested) { memberCountRequested = true; hydrateMemberCount(); }
        // 일정 참가 현황(/api/events/*/rsvp)은 일정 화면이 열린 뒤에 받는다(섹션 전환이 끝난 다음 프레임).
        if (id === 'schedule') window.requestAnimationFrame(() => window.VOLT_SCHEDULE?.loadScheduleRsvps?.());
        if (!SHIP_FREE_SECTIONS.has(id)) loadShipData();
    }
    // 전역 검색은 모든 자료를 찾는다. 처음 열 때 나머지를 받고, 도착하면 열린 결과를 다시 그린다(VOLT_SEARCH.invalidateCache).
    function loadSearchData() {
        // 검색은 공지 본문에서도 찾는다: 본문이 든 목록을 받는다.
        loadNoticeBodies().catch((error) => { console.warn('CMS content refresh failed', error); });
        loadCmsContent(false, Object.keys(CMS_COLLECTIONS)).catch((error) => { console.warn('CMS content refresh failed', error); });
        loadShipData();
    }
    // 홈의 "함선 N척 수록" 카드: 함선 자료를 받아 수를 맞춘다(첫 그리기 뒤로 미룬다. 홈만 보고 떠나는 방문은 받지 않는다).
    // 카드가 화면에 다가올 때뿐 아니라 홈에서 처음 내려 보기 시작할 때 받는다: 넓은 화면에서는 카드가 첫 화면에서 600px 넘게 아래라
    // 다가온 뒤에 받으면 index.html 의 고정 숫자(248)가 먼저 보였다가 공개 목록 수(운영진이 숨긴 함선 제외)로 바뀌었다.
    function watchLandingShipCount() {
        const card = document.querySelector('[data-landing-count="ships"]');
        if (!card) return;
        if (typeof IntersectionObserver !== 'function') { loadShipData(); return; }
        let requested = false;
        const request = () => {
            if (requested) return;
            requested = true;
            observer.disconnect();
            window.removeEventListener('scroll', onScroll);
            // 공개 정책·로그인 확인 전이면 ensureCanonicalShips 가 받지 않는다. 그때는 applyCommunityGates 가 다시 부른다.
            loadShipData();
        };
        // 홈이 켜져 있을 때의 스크롤만 센다(다른 화면에서는 카드가 숨어 있다).
        const onScroll = () => { if (card.offsetParent !== null && window.scrollY > 0) request(); };
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) request();
        }, { rootMargin: '300px 0px' });
        observer.observe(card);
        window.addEventListener('scroll', onScroll, { passive: true });
    }

    // 본문이 index.html 에 있는 탭(함선DB·무역플래너): 화면 파일을 받는 동안 본문을 가리고(css/styles.css [data-tool-loading])
    // 제목 아래에 안내 자리를 둔다. 조작 요소가 파일보다 먼저 보이면 눌러도 반응이 없기 때문이다.
    function staticToolNotice(section) {
        const content = section?.querySelector('[data-community-content]');
        if (!content) return null;
        let notice = content.querySelector(':scope > .tool-load-notice');
        if (!notice) {
            notice = document.createElement('div');
            notice.className = 'tool-load-notice';
            (content.querySelector(':scope > .section-header') || content.firstElementChild)?.after(notice);
        }
        content.setAttribute('data-tool-loading', '');
        return notice;
    }
    function clearStaticToolNotice(section) {
        const content = section?.querySelector('[data-community-content]');
        if (!content?.hasAttribute('data-tool-loading')) return;
        content.removeAttribute('data-tool-loading');
        content.querySelector(':scope > .tool-load-notice')?.remove();
    }

    // navigation의 showSection 훅. 처음 보이는 순간에 한 번 렌더한다.
    // confirmed: 방금 받은 서버 응답으로 권한을 갱신한 뒤 다시 그리는 경우 — 다시 refresh 확인을 하지 않는다.
    function renderSectionOnShow(id, { confirmed = false } = {}) {
        loadSectionData(id);
        if (id === 'mypage') window.VOLT_MYPAGE?.onShow?.();
        const section = document.getElementById(id);
        if (!publicTools.helpers && section?.hasAttribute('data-fleet-helper')) {
            if (authStatus !== 'ready' || !authState.helperTools) return;
            if (!confirmed && Date.now() - fleetCheckedAt >= 5000) {
                // Confirm once before a helper fans out into several protected requests.
                section.setAttribute('data-helper-checking', '');
                if (!authRequest) setupAuthStatus({ refresh: true, background: true, automatic: true });
                else authRequest.then(() => {
                    if (section.classList.contains('active')) renderSectionOnShow(id);
                });
                return;
            }
        }
        if (['ships', 'trade-planner', 'loadout'].includes(id)) {
            if (!publicTools.community && Date.now() - authCheckedAt > 60000) setupAuthStatus({ background: true, automatic: true });
            if (!canUseCommunityTools()) return;
        }
        // 탭 화면 파일(js/helper-common.js TABS)은 처음 열 때 받는다. 받는 동안 '불러오는 중…', 실패하면 '다시 시도'.
        // 받은 뒤에는 권한을 다시 확인하는 같은 길로 들어와 그린다.
        const helper = window.VOLT_HELPER;
        const tab = helper?.TABS?.[id];
        // 함선DB: 설명·구매처 자료(live)는 화면 파일과 함께 받기 시작한다. 목록을 처음 그릴 때 이미 와 있게(예전과 같은 순서).
        if (id === 'ships') ensureShipLiveData();
        if (tab && !helper.toolReady(id)) {
            helper.showTool(id, tab.mount ? document.getElementById(tab.mount) : staticToolNotice(section), () => renderSectionOnShow(id, { confirmed: true }));
            return;
        }
        if (tab && !tab.mount) clearStaticToolNotice(section);
        if (id === 'trade-planner') setupCommunityPanel();
        if (id === 'trade-planner' && getPlannerStateFromStorage().shipId) loadPlannerCargoOptions();

        // 다시 들어온 로드아웃: 다른 화면에서 내 함선을 바꿨으면 그 함선을 연다.
        if (id === 'loadout' && renderedLazySections.has(id)) window.VOLT_LOADOUT?.followContext?.();
        if (!LAZY_SECTIONS.has(id) || renderedLazySections.has(id)) return;
        renderedLazySections.add(id);
        renderLazySection(id);
    }

    // 데이터가 바뀐 뒤(CMS 로드·언어 변경) 이미 표시된 지연 섹션만 다시 렌더한다.
    function refreshRenderedLazySections() {
        renderedLazySections.forEach((id) => {
            const helper = document.getElementById(id)?.hasAttribute('data-fleet-helper');
            if (helper ? publicTools.helpers || (authStatus === 'ready' && authState.helperTools) : id === 'gallery' || canUseCommunityTools()) renderLazySection(id);
        });
    }

    function getFocusableElements(container) {
        const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        return [...container.querySelectorAll(selector)]
            .filter((element) => !element.hasAttribute('hidden') && element.offsetParent !== null);
    }

    function trapFocus(container, event) {
        const focusable = getFocusableElements(container);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!container.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function setupLeadershipControls() { return window.VOLT_LEADERSHIP?.setup?.(); }




    function useShipInPlanner(shipId) {
        if (!canUseCommunityTools()) { closeModal(); showSection('trade-planner'); return; }
        const ship = shipById.get(shipId);
        closeModal();
        showSection('trade-planner');
        // 플래너 파일(공용 선택값 포함)을 받은 뒤에 함선을 적용한다. 이미 받았으면 예전처럼 다음 프레임에 적용한다.
        whenTool('trade-planner', () => window.requestAnimationFrame(() => {
            if (ship && isPlannerEligibleShip(ship)) {
                selectPlannerShip(ship.id, document.getElementById('logistics-ship')?.value !== ship.id);
                savePlannerState();
                showToast(i18nT('planner.shipAppliedToast', '{name} \ud568\uc120\uc744 \ubb34\uc5ed\ud50c\ub798\ub108\uc5d0 \uc801\uc6a9\ud588\uc2b5\ub2c8\ub2e4.').replace('{name}', getShipDisplayName(ship)));
            } else {
                showToast(i18nT('planner.shipNotEligibleToast', '\uc774 \ud568\uc120\uc740 \ubb34\uc5ed\ud50c\ub798\ub108 \uc120\ud0dd \ub300\uc0c1\uc774 \uc544\ub2d9\ub2c8\ub2e4.'));
            }
        }));
    }

    // VOLT AI 화면 파일은 처음 쓸 때 받는다. 이미 받았으면 바로 부른다.
    function useAi(use) {
        if (window.VOLT_AI) { use(window.VOLT_AI); return; }
        window.VOLT_HELPER?.loadTool?.('ai').then(use).catch((error) => { console.warn('VOLT AI 화면을 불러오지 못했습니다', error); });
    }

    async function openTool(action, shipId, contextKind) {
        if (action === 'compare-ships' && Array.isArray(shipId)) {
            showSection('ships');
            if (await ensureCanonicalShips() && document.getElementById('ships')?.classList.contains('active')) {
                useShips((ships) => { if (document.getElementById('ships')?.classList.contains('active')) ships.openComparisonIds(shipId); });
            }
            return;
        }
        const ship = shipById.get(shipId);
        // 함선 상세('ship') · 보유 현황('fleet-ships')을 보거나, 링크로 연 구성을 보다가 로드아웃으로 돌아오는 것만으로는 내 함선을 바꾸지 않는다.
        // 플래너는 selectPlannerShip 이 정한다(채광선이면 운송 함선을 따로 둔다).
        // 링크가 주소에 있거나 적혀 있으면(js/loadout.js VISIT_KEY) 자료를 받기 전에는 그 링크의 함선인지 모를 수 있다: 연 뒤에 정한다.
        const linkNoted = () => { if (new URLSearchParams(window.location.search).has('loadout')) return true; try { return Boolean(window.sessionStorage.getItem('volt-loadout-visit')); } catch (_error) { return false; } };
        const looking = ['ai', 'planner', 'ship', 'fleet-ships'].includes(action) || (action === 'loadout' && window.VOLT_LOADOUT?.isVisiting?.(shipId));
        const later = action === 'loadout' && !looking && linkNoted();
        const myShip = () => window.VOLT_JOURNEY?.context?.get().ship, shipAtPress = myShip();
        const makeMine = () => { if (ship) window.VOLT_JOURNEY?.ship?.(ship.id, getShipDisplayName(ship)); };
        if (!looking && !later) makeMine();
        if (action === 'loadout') {
            // 쓸 수 없는 방문자에게는 '자료 없음'이 아니라 로드아웃 화면의 이용 안내를 보여 준다(무역플래너로 보내는 단추와 같게).
            if (!canUseCommunityTools()) { closeModal(); showSection('loadout'); return; }
            try {
                // 자료가 늦게 오면 그사이 사용자가 옮겨 간 화면을 덮어쓰지 않는다.
                const sectionNow = () => window.location.hash.replace(/^#/, '').split('?')[0] || 'home';
                const startedOn = sectionNow();
                // 편집기 파일을 아직 받지 않았으면 먼저 받는다(받지 못하면 아래 catch 의 안내).
                const loadout = window.VOLT_HELPER?.loadTool ? await window.VOLT_HELPER.loadTool('loadout') : window.VOLT_LOADOUT;
                const opened = await loadout?.openShip?.(shipId);
                if (loadout && opened === undefined) return; // 받는 동안 다른 함선을 골랐다: 나중에 고른 것이 이긴다
                if (later && !loadout?.isVisiting?.(shipId) && myShip() === shipAtPress) makeMine(); // 받는 동안 다른 화면에서 고른 내 함선은 그대로 둔다
                if (sectionNow() !== startedOn) return;
                if (opened === null) throw new Error('Ship file did not load');
                if (!opened) { showToast(currentLang() === 'en' ? 'No released loadout data for this ship.' : '이 함선의 출시된 로드아웃 자료가 없습니다.'); return; }
                closeModal(); showSection('loadout');
            } catch (_error) { showToast(currentLang() === 'en' ? 'Could not load this ship.' : '함선 자료를 불러오지 못했습니다.'); }
        } else if (action === 'ship' && ship) { showSection('ships'); openShipModal(ship); }
        // wave4:roster — 함대 보유 함선 화면의 "함선별 보유 멤버"로 그 함선을 골라 연다(이름 규칙은 그 화면 · 서버가 지킨다).
        else if (action === 'fleet-ships' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(String(shipId || ''))) {
            closeModal();
            const hash = `#fleet-ships?ship=${encodeURIComponent(shipId)}`;
            if (window.VOLT_HELPER?.go) window.VOLT_HELPER.go('fleet-ships', { ship: shipId }); else window.location.hash = hash;
        }
        else if (action === 'planner' && ship) useShipInPlanner(ship.id);
        else if (action === 'routes' && ship) {
            closeModal();
            // 공용 선택값은 계산 파일(js/trade-engine.js)에 있다. 아직 받지 않았으면 받은 뒤에 함선을 적고 넘어간다.
            const go = () => {
                window.VOLT_TRADE_ENGINE?.state?.set?.({ ship: ship.id });
                if (window.VOLT_HELPER?.go) window.VOLT_HELPER.go('routes'); else window.location.hash = '#routes';
            };
            if (window.VOLT_TRADE_ENGINE || !window.VOLT_HELPER?.loadTool) go();
            else window.VOLT_HELPER.loadTool('trade-engine').then(go, go);
        }
        else if (action === 'ai') {
            if (contextKind === 'trade' && window.VOLT_JOURNEY) { window.VOLT_JOURNEY.ask('trade'); return; }
            const context = contextKind === 'loadout' ? window.VOLT_LOADOUT?.aiContext?.()
                : ship ? { kind: contextKind === 'trade' ? 'trade' : 'ship', shipId: ship.id,
                    ...(contextKind === 'trade' ? { cargoScu: Math.max(0, Number(document.getElementById('logistics-cargo')?.value) || 0) } : {}) } : null;
            if (!context) return;
            const label = context.kind === 'loadout' ? document.getElementById('loadout-ship-title')?.textContent : getShipDisplayName(ship);
            useAi((ai) => ai.openContext?.(context, label));
            closeModal(); showSection('ai');
        }
    }
    document.addEventListener('click', (event) => {
        const button = event.target.closest('[data-volt-open]');
        if (!button) return;
        event.preventDefault();
        openTool(button.dataset.voltOpen, button.dataset.voltShipId, button.dataset.voltContext);
    });
    // 무역플래너의 추천 함선 카드 단추(함선 상세 · 플래너에서 사용). 함선DB 파일을 받은 뒤에는 js/ships.js 가 같은 단추를 처리한다.
    document.addEventListener('click', (event) => {
        if (window.VOLT_SHIPS) return;
        const use = event.target.closest('[data-use-planner-ship-id]');
        const open = use ? null : event.target.closest('[data-open-ship-id]');
        if (!use && !open) return;
        event.preventDefault();
        if (use) { useShipInPlanner(use.getAttribute('data-use-planner-ship-id')); return; }
        const ship = shipById.get(open.getAttribute('data-open-ship-id'));
        if (ship) openShipModal(ship);
    });
    window.VOLT_TOOLS = { open: openTool, canPlan: (id) => Boolean(shipById.has(id) && isPlannerEligibleShip(shipById.get(id))),
        // 현재 언어의 함선 표시명. 목록에 없으면 ''(호출부가 자기 대체값을 쓴다).
        shipName: (id) => (shipById.has(id) ? getShipDisplayName(shipById.get(id)) : ''),
        // 제조사 원문 → 현재 언어의 표시 이름(함선DB 필터와 같은 표). 함대 통계(js/fleet-core.js)가 쓴다.
        manufacturerLabel: (raw) => shipManufacturerMeta({ manufacturer: raw }).label,
        // "내 함선 · 예산"(js/journey.js)이 쓰는 값. 목록을 아직 받지 않았거나 목록에 없으면 null.
        canUse: () => canUseCommunityTools(),
        shipInfo: (id) => (shipById.has(id) ? { name: getShipDisplayName(shipById.get(id)), cargo: shipCargoValue(shipById.get(id)) } : null),
        ships: () => publicShips.map((ship) => ({ id: ship.id, name: getShipDisplayName(ship), cargo: shipCargoValue(ship) })),
        // 무역플래너에서 운송 함선을 고르면 내 함선을 그것으로 바꿔도 되는가: 채광선은 그대로 두고 운송 함선을 따로 쓴다.
        replaceable: (id) => Boolean(shipById.has(id) && !/mining/i.test(canonicalShip(shipById.get(id))?.role || '')) };

    // 내 함선(공용 선택)과 무역플래너의 운송 함선을 맞춘다. 내 함선이 일반 화물을 싣는 함선이면 플래너도 그 함선을 쓰고,
    // 플래너에만 함선이 있으면(예전에 저장해 둔 값) 그것을 내 함선으로 올린다.
    // changed: 내 함선이 방금 바뀌어서 부른 것이면 true — 내 함선을 지웠을 때 플래너의 함선도 함께 비운다.
    function syncPlannerWithContext(changed = false) {
        const shared = window.VOLT_JOURNEY?.context;
        const field = document.getElementById('logistics-ship');
        if (!shared || !field || !shipById.size || !canUseCommunityTools()) return;
        const mine = shared.get().ship;
        // 플래너의 함선 목록(화물을 싣는 함선만, renderLogisticsShipOptions 가 채운다)에 있는 함선만 따라간다.
        const listed = Boolean(mine) && [...field.options].some((option) => option.value === mine);
        if (changed) {
            // 다른 화면에서 내 함선을 방금 바꿨다: 플래너가 따라간다.
            if (listed && mine !== field.value) selectPlannerShip(mine, true, { quiet: true });
            else if (!mine && field.value) clearPlannerShip();
        } else if (shipById.has(field.value)) {
            // 저장해 둔 플래너 상태를 되살린 때(계정마다 따로 저장된다): 그 운송 함선이 내 함선이 된다(채광선이 내 함선이면 그대로 둔다).
            // 내 함선이 화물칸 없는 함선(전투기 등)이면 플래너가 따라가지 않은 것뿐이다: 화면을 새로 열 때마다 내 함선이 바뀌지 않게 그대로 둔다.
            if (mine !== field.value && (listed || !shipById.has(mine))) window.VOLT_JOURNEY.transport(field.value, getShipDisplayName(shipById.get(field.value)));
        } else if (listed) selectPlannerShip(mine, true, { quiet: true });
        window.VOLT_JOURNEY.renderBars?.(); // '이어서 보기' 띠는 함선 이름을 받기 전에 그려졌다
    }
    function clearPlannerShip() {
        plannerCargoConfig = '';
        showPlannerCargoOptions(null);
        setPlannerControlValue('logistics-ship', '');
        setPlannerControlValue('logistics-ship-search', '');
        const summary = document.getElementById('logistics-ship-summary');
        if (summary) { summary.hidden = true; summary.replaceChildren(); }
        savePlannerState();
    }





    function setupLogisticsCalculator() {
        const cargo = document.getElementById('logistics-cargo');
        if (!cargo) return;
        document.getElementById('logistics-ship-search')?.addEventListener('focus', loadPlannerCargoOptions);
        document.getElementById('planner-reset')?.addEventListener('click', resetPlannerInputs);
        document.getElementById('planner-cargo-module')?.addEventListener('change', event => {
            const ship = document.getElementById('logistics-ship').value;
            const choice = (window.VOLT_TRADE_ENGINE?.cargoOptions?.(plannerCargoShips.get(ship), currentLang()) || []).find(c => c.key === event.target.value);
            if (!choice) return;
            plannerCargoConfig = choice.key;
            window.VOLT_TRADE_ENGINE?.state?.set?.({ ship, cargoConfig: choice.key });
            setPlannerControlValue('logistics-cargo', String(choice.scu));
            renderPlannerShipSummary(shipById.get(ship));
            savePlannerState();
        });
        cargo.addEventListener('input', savePlannerState); // change 에서는 다시 그리지 않는다: 칸을 떠나며 누른 가게 카드가 누르는 사이에 새로 그려져 눌리지 않는다
        setupPlannerShipPicker();
        restorePlannerState();
    }

    function setPlannerControlValue(id, value) {
        const control = document.getElementById(id);
        if (control) control.value = value;
    }

    function resetPlannerInputs() {
        // 플래너의 함선이 내 함선(공용 선택)이면 그것도 함께 지운다: 한 곳에서 지운 선택이 다른 화면에 남지 않게.
        const shared = window.VOLT_JOURNEY?.context;
        const had = document.getElementById('logistics-ship')?.value;
        plannerCargoConfig = '';
        showPlannerCargoOptions(null);
        setPlannerControlValue('logistics-ship', '');
        setPlannerControlValue('logistics-ship-search', '');
        setPlannerControlValue('logistics-cargo', '0');
        if (had && shared?.get().ship === had) shared.set({ ship: null });
        const summary = document.getElementById('logistics-ship-summary');
        if (summary) {
            summary.hidden = true;
            summary.innerHTML = '';
        }
        appStorage.removeItem(preferenceKey(PLANNER_STORAGE_KEY));
        markPreferenceEdited({ planner: true });
        window.VOLT_TRADE_PLANNER?.forgetTyped?.();
        window.VOLT_JOURNEY?.startTrip?.();
        refreshPlannerInputs();
        schedulePreferenceSave();
        renderMyPage();
        showToast(i18nT('planner.resetToast', '무역플래너 입력을 초기화했습니다.'));
    }

    function syncPlannerSelectedShip(shipId, keepSearch = false) {
        const ship = shipById.get(shipId);
        if (!ship || !isPlannerEligibleShip(ship)) {
            showPlannerCargoOptions(null);
            const summary = document.getElementById('logistics-ship-summary');
            if (summary) { summary.hidden = true; summary.replaceChildren(); }
            return;
        }
        const input = document.getElementById('logistics-ship-search');
        if (input && !keepSearch) input.value = ship.name;
        renderPlannerShipSummary(ship);
    }


    function getCommodityKoreanName(name) {
        if (!name) return '';
        const localized = getLocalizationValue(name, 'commodities');
        if (localized?.ko) return localized.ko;
        if (typeof localized === 'string') return localized;
        return '';
    }

    function getLocalizationValue(rawName, category) {
        if (!rawName || !localization[category]) return '';
        return getLocalizationLookup(category).get(normalizeLocalizationKey(rawName)) || '';
    }

    function getLocalizationLookup(category) {
        if (localizationLookupCache.has(category)) return localizationLookupCache.get(category);
        const lookup = new Map();
        Object.entries(localization[category] || {}).forEach(([key, value]) => {
            lookup.set(normalizeLocalizationKey(key), value);
        });
        localizationLookupCache.set(category, lookup);
        return lookup;
    }

    function normalizeLocalizationKey(value) {
        return String(value || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
    }

    // 표시용 상품 이름. 다른 무역 화면처럼 한국어 화면은 한글 패치 이름만, 영어 화면은 원문만 쓴다.
    // 검색은 getCommodityKoreanName 으로 두 이름을 다 맞춘다.
    function formatCommodityLabel(name) {
        if (currentLang() === 'en') return name;
        return getCommodityKoreanName(name) || name;
    }

    function formatCredits(value) {
        return `${Math.round(value).toLocaleString('ko-KR')}\u00a0aUEC`;
    }

    function formatPercent(value) {
        return Number.isFinite(value) ? `${value.toFixed(1)}%` : '0.0%';
    }


    // 무역플래너 엔진은 js/trade-planner.js로 분리. 기존 호출부 무변경용 위임 shim.
    function parseSmallestNumber(value) {
        const matches = String(value).match(/\d+/g);
        return matches ? Number(matches[0]) : 1;
    }














    function setupGalleryInteractions() {
        const grid = document.getElementById('gallery-grid');
        if (!grid) return;
        grid.addEventListener('click', (event) => {
            const button = event.target.closest('[data-gallery-id]');
            if (!button) return;
            const item = data.gallery.find((galleryItem) => galleryItem.id === button.getAttribute('data-gallery-id'));
            if (item) openGalleryLightbox(item);
        });
        document.addEventListener('click', (event) => {
            const button = event.target.closest?.('[data-gallery-step]');
            if (button) stepGalleryLightbox(Number(button.getAttribute('data-gallery-step')));
        });
        // 휴대폰: 사진을 좌우로 밀면 이전·다음 사진으로 넘어간다.
        let swipeStart = null;
        document.addEventListener('touchstart', (event) => {
            const touch = event.touches.length === 1 && event.target.closest?.('.gallery-modal-image-wrap') ? event.touches[0] : null;
            swipeStart = touch ? { x: touch.clientX, y: touch.clientY } : null;
        }, { passive: true });
        document.addEventListener('touchend', (event) => {
            const touch = event.changedTouches[0];
            if (!swipeStart || !touch) return;
            const dx = touch.clientX - swipeStart.x;
            const dy = touch.clientY - swipeStart.y;
            swipeStart = null;
            if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) stepGalleryLightbox(dx < 0 ? 1 : -1);
        }, { passive: true });
    }

    function ensureModalRoot() {
        let modal = document.getElementById('global-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'global-modal';
        modal.className = 'modal-backdrop';
        modal.setAttribute('aria-hidden', 'true');
        document.body.appendChild(modal);
        modal.addEventListener('click', (event) => {
            if (event.target === modal) closeModal({ byUser: event.isTrusted });
        });
        return modal;
    }

    function openModal(content, wide = false, { refresh = false } = {}) {
        const modal = ensureModalRoot();
        const focused = document.activeElement;
        const restoreCopyFocus = refresh && modal.contains(focused) && focused.classList.contains('notice-copy-link');
        const restoreDialogFocus = refresh && modal.contains(focused);
        const scrollTop = refresh ? activeModal?.scrollTop || 0 : 0;
        if (!refresh) lastModalTrigger = focused instanceof HTMLElement ? focused : null;
        // 뒤로 가기는 화면을 떠나기 전에 이 창부터 닫는다(js/helper-common.js overlay). 열린 창의 내용을 바꿀 때는 그대로 둔다.
        if (!modalToken) modalToken = window.VOLT_HELPER?.overlay?.(() => closeModal()) || null;
        // 닫히는 중이던 창(closeModal 의 modalExitTimer)을 다시 열면 남은 정리를 취소하고 바로 새 내용으로 바꾼다.
        window.clearTimeout(modalExitTimer);
        modalExitTimer = 0;
        modal.inert = false;
        modal.innerHTML = `<div class="modal-card${wide ? ' modal-card-wide' : ''}" role="dialog" aria-modal="true">${content}</div>`;
        modal.classList.add('active');
        modal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        activeModal = modal.querySelector('.modal-card') || modal;
        // 접근성: dialog에 접근 가능한 이름 부여. 제목이 있으면 aria-labelledby로 연결,
        // 없으면 일반 aria-label로 폴백(axe aria-dialog-name 위반 제거).
        labelModalDialog(activeModal);
        // 함선 상세 · 공지 창이면 그 이름을 탭 제목에 붙인다(언어를 바꿔 다시 그릴 때도 여기서 맞춘다).
        setTitleItem(activeModal.querySelector('.ship-reader-header, [data-notice-reader-id]') ? activeModal.querySelector('.modal-title')?.textContent : '');
        if (!refresh || restoreDialogFocus) {
            activeModal.querySelector(restoreCopyFocus ? '.notice-copy-link' : '.modal-close')?.focus({ preventScroll: refresh });
        }
        if (refresh) activeModal.scrollTop = scrollTop;
    }

    function labelModalDialog(dialog) {
        const title = dialog.querySelector('.modal-title, .modal-header h2, h2, h3');
        if (title && title.textContent.trim()) {
            if (!title.id) title.id = 'global-modal-title';
            dialog.setAttribute('aria-labelledby', title.id);
            dialog.removeAttribute('aria-label');
        } else {
            dialog.setAttribute('aria-label', i18nT('common.dialog', '대화 상자'));
            dialog.removeAttribute('aria-labelledby');
        }
    }

    let modalToken = null;
    // 닫힘 모션(css/motion.css 의 .modal-backdrop 130ms)이 끝난 뒤에 내용을 비운다. 그동안 창은 inert 라 초점도 누름도 받지 않는다.
    // 움직임 줄이기 설정이거나 닫힘 모션을 모르는 브라우저에서는 예전처럼 바로 비운다.
    const MODAL_EXIT_MS = 130;
    let modalExitTimer = 0;
    const modalExitAnimates = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        && Boolean(window.CSS?.supports?.('transition-behavior', 'allow-discrete'));
    function finishModalExit(modal) {
        window.clearTimeout(modalExitTimer);
        modalExitTimer = 0;
        modal.innerHTML = '';
        modal.inert = false;
    }
    // byUser: 닫기 단추 · Esc · 바깥 누르기로 닫았다. 그때 주소(#ships?ship= · #notices?notice=)에 이 창의 항목이 적혀 있으면
    // 그 기록 칸은 그대로 두고 한 칸 물러난다 — 브라우저 '앞으로'가 같은 창을 다시 연다(js/helper-common.js overlay 의 back).
    function closeModal({ byUser = false } = {}) {
        if (!activeModal) return;
        const token = modalToken;
        modalToken = null;
        const stepBack = byUser === true && typeof token?.back === 'function'
            && Boolean(window.VOLT_SHIPS?.shipInAddress?.() || window.VOLT_NOTICES?.noticeInAddress?.());
        if (!stepBack) token?.done();
        const modal = document.getElementById('global-modal');
        // 공지 딥링크(?notice=)는 공지 창을 닫으면 주소에서 지운다 — 남으면 새로고침 때 다시 열린다.
        if (modal?.querySelector('[data-notice-reader-id]')) dropNoticeQuery();
        // 함선 상세 · 공지 창이 닫히면 주소의 ship= · notice= 도 지운다(js/ships.js · js/notices.js).
        // 한 칸 물러날 때는 지금 칸의 주소를 그대로 두고, 물러난 뒤의 주소만 맞춘다.
        window.VOLT_SHIPS?.onShipModalClosed?.(stepBack);
        window.VOLT_NOTICES?.onNoticeModalClosed?.(stepBack);
        setTitleItem('');
        modal?.classList.remove('active');
        modal?.setAttribute('aria-hidden', 'true');
        if (modal) {
            modal.inert = true;
            window.clearTimeout(modalExitTimer);
            if (modalExitAnimates()) modalExitTimer = window.setTimeout(() => finishModalExit(modal), MODAL_EXIT_MS + 40);
            else finishModalExit(modal);
        }
        activeModal = null;
        document.body.style.overflow = '';
        const noticeId = lastModalTrigger?.dataset.noticeId;
        // 홈의 공지 줄은 전체 목록이 도착하면 새로 그려지므로, 눌렀던 줄이 사라졌으면 같은 공지의 새 줄을 찾는다.
        const landingNoticeId = lastModalTrigger?.dataset.landingNoticeId;
        const landingSelector = lastModalTrigger?.classList.contains('hero-notice-link') ? '.hero-notice-link' : '.landing-notice-row';
        const trigger = lastModalTrigger?.isConnected ? lastModalTrigger
            : noticeId ? document.querySelector(`[data-notice-id="${CSS.escape(noticeId)}"]`)
            : landingNoticeId ? (document.querySelector(`${landingSelector}[data-landing-notice-id="${CSS.escape(landingNoticeId)}"]`)
                || document.querySelector(`[data-landing-notice-id="${CSS.escape(landingNoticeId)}"]`)) : null;
        trigger?.focus();
        lastModalTrigger = null;
        if (stepBack) token.back(() => { window.VOLT_SHIPS?.syncShipAddress?.(); window.VOLT_NOTICES?.syncNoticeAddress?.(); });
    }




    function dropNoticeQuery() {
        try {
            const url = new URL(window.location.href);
            if (!url.searchParams.has('notice')) return;
            url.searchParams.delete('notice');
            history.replaceState(history.state, '', url.pathname + url.search + url.hash);
        } catch (error) { console.warn('Could not clear the notice link', error); }
    }

    // 사진 상세 창. 사진을 누르거나 "원본 크게 보기"를 누르면 원본이 새 탭으로 열려 마음껏 확대할 수 있다.
    // 사진이 여러 장이면 이전·다음 단추, ←/→ 키, 좌우로 밀기로 넘긴다.
    function openGalleryLightbox(item, refresh = false) {
        const items = Array.isArray(data.gallery) ? data.gallery : [];
        const index = items.indexOf(item);
        const image = `<img class="gallery-lightbox-image gallery-modal-image" src="${escapeHtml(item.src)}" alt="${escapeHtml(tx(item, 'title'))}" loading="lazy" decoding="async">`;
        const original = /^(https?:\/\/|\/(?!\/))/i.test(String(item.src || ''))
            ? `href="${escapeHtml(item.src)}" target="_blank" rel="noopener noreferrer"` : '';
        const step = (delta, key, fallback, mark) => `<button class="gallery-modal-step" type="button" data-gallery-step="${delta}" aria-label="${escapeHtml(i18nT(key, fallback))}"><span aria-hidden="true">${mark}</span></button>`;
        openModal(`<div class="modal-header gallery-modal-header" data-gallery-open-id="${escapeHtml(item.id)}">
                <div class="gallery-modal-heading">
                    <div class="ship-mfr">${escapeHtml(item.date)}</div>
                    <h2 class="modal-title gallery-modal-title">${escapeHtml(tx(item, 'title'))}</h2>
                </div>
                <button class="modal-close" type="button" aria-label="${escapeHtml(i18nT('common.modalClose', '모달 닫기'))}">×</button>
            </div>
            <div class="gallery-modal-image-wrap">
                ${original ? `<a class="gallery-modal-image-link" ${original} tabindex="-1" aria-label="${escapeHtml(i18nT('gallery.openOriginalAria', '원본 사진을 새 탭에서 열기'))}">${image}</a>` : image}
            </div>
            ${original || items.length > 1 ? `<div class="gallery-modal-bar">
                ${items.length > 1 && index >= 0 ? `<div class="gallery-modal-steps">${step(-1, 'gallery.prev', '이전 사진', '‹')}<span class="gallery-modal-count" aria-live="polite">${index + 1} / ${items.length}</span>${step(1, 'gallery.next', '다음 사진', '›')}</div>` : ''}
                ${original ? `<a class="gallery-modal-original" ${original}>${escapeHtml(i18nT('gallery.openOriginal', '원본 크게 보기 ↗'))}</a>` : ''}
            </div>` : ''}
            <div class="gallery-lightbox-copy gallery-modal-description"><p>${escapeHtml(tx(item, 'description'))}</p></div>`, true, { refresh });
    }

    function stepGalleryLightbox(delta) {
        const openId = activeModal?.querySelector('[data-gallery-open-id]')?.getAttribute('data-gallery-open-id');
        const items = Array.isArray(data.gallery) ? data.gallery : [];
        const index = items.findIndex((item) => item.id === openId);
        if (index < 0 || items.length < 2) return false;
        const fromStepButton = document.activeElement?.hasAttribute?.('data-gallery-step');
        openGalleryLightbox(items[(index + delta + items.length) % items.length], true);
        if (fromStepButton) activeModal.querySelector(`[data-gallery-step="${delta}"]`)?.focus({ preventScroll: true });
        return true;
    }

    function setupModalControls() {
        document.addEventListener('click', (event) => {
            // 스크립트가 누른 닫기(창 안의 링크가 창을 닫고 다른 주소로 갈 때)는 기록을 물러나지 않는다.
            if (event.target.closest('.modal-close')) closeModal({ byUser: event.isTrusted });
            const noticeCopyButton = event.target.closest('[data-copy-notice-id]');
            if (noticeCopyButton) copyNoticeLink(noticeCopyButton.getAttribute('data-copy-notice-id'));
        });
    }

    function setupPolicyAnchors() {
        const policy = document.getElementById('policy-list');
        if (!policy) return;
        policy.addEventListener('click', async (event) => {
            const button = event.target.closest('[data-policy-index]');
            if (!button) return;
            const index = button.getAttribute('data-policy-index');
            await copyPolicyUrl(index, button);
        });
    }

    async function copyPolicyUrl(index, button) {
        const suffix = `/#policy-section-${index}`;
        const value = window.location.origin === 'null' ? suffix : `${window.location.origin}${suffix}`;
        try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
            else copyTextFallback(value);
            showCopyFeedback(button);
            showToast(i18nT('policy.copyOk', '정책 링크를 복사했습니다.'));
        } catch (error) {
            try {
                copyTextFallback(value);
                showCopyFeedback(button);
                showToast(i18nT('policy.copyOk', '정책 링크를 복사했습니다.'));
            } catch (fallbackError) {
                console.error('정책 링크 복사 실패', fallbackError || error);
            }
        }
    }

    function copyTextFallback(value) {
        const input = document.createElement('textarea');
        input.value = value;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(input);
        if (!copied) throw new Error('복사 명령 실패');
    }

    const copyFeedbackState = new WeakMap(); // 버튼 → { original, timer }: 연타해도 원래 아이콘으로 돌아오게 한다.
    function showCopyFeedback(button) {
        const previous = copyFeedbackState.get(button);
        if (previous) window.clearTimeout(previous.timer);
        const original = previous ? previous.original : button.innerHTML;
        button.innerHTML = renderInlineIcon('check', 'copy-feedback-icon');
        const timer = window.setTimeout(() => {
            button.innerHTML = original;
            copyFeedbackState.delete(button);
        }, 1200);
        copyFeedbackState.set(button, { original, timer });
    }

    // action({ label, run })을 주면 알림 안에 단추 하나를 넣는다(예: 되돌리기). 누를 시간을 주려고 더 오래 띄운다. 두세 문장짜리 알림은 ms 로 시간을 늘린다.
    function showToast(message, action, ms = action ? 8000 : 2200) {
        let toast = document.getElementById('toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'toast';
            toast.className = 'toast';
            toast.setAttribute('role', 'status');
            toast.setAttribute('aria-live', 'polite');
            document.body.appendChild(toast);
        }
        const hide = () => { toast.classList.remove('visible'); toast.querySelector('button')?.remove(); };
        toast.textContent = message;
        if (action) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'toast-action';
            button.textContent = action.label;
            button.addEventListener('click', () => { hide(); action.run(); });
            toast.append(' ', button);
        }
        toast.classList.add('visible');
        window.clearTimeout(showToast.timer);
        showToast.timer = window.setTimeout(hide, ms);
    }

    function setupFaqAccordion() {
        const container = document.getElementById('faq-list');
        if (!container) return;
        if (container.dataset.accordionBound) return;
        container.dataset.accordionBound = 'true';
        container.addEventListener('click', (event) => {
            const button = event.target.closest('.faq-question');
            if (button && container.contains(button)) toggleFaqItem(container, button);
        });
    }

    function toggleFaqItem(container, button) {
        const expanded = button.getAttribute('aria-expanded') === 'true';
        container.querySelectorAll('.faq-question').forEach(collapseFaqItem);
        if (!expanded) expandFaqItem(button);
    }

    function collapseFaqItem(button) {
        button.setAttribute('aria-expanded', 'false');
        const answer = button.nextElementSibling;
        // 접히는 모습은 CSS 가 낸다(css/motion.css .faq-answer). 그동안에도 답 안의 링크는 초점 · 누름을 받지 않는다.
        answer.hidden = true;
        answer.inert = true;
    }

    function expandFaqItem(button) {
        button.setAttribute('aria-expanded', 'true');
        const answer = button.nextElementSibling;
        answer.hidden = false;
        answer.inert = false;
    }


    function setupGlobalKeyboardShortcuts() {
        document.addEventListener('keydown', (event) => {
            if (event.isComposing || event.keyCode === 229) return;
            const searchOverlay = document.getElementById('search-overlay');
            const isTyping = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
            if (event.key === '/' && !activeModal && !document.querySelector('dialog[open], #mobileMenu.active') && !isTyping && searchOverlay && !searchOverlay.classList.contains('active')) {
                event.preventDefault();
                const trigger = ['header-search-toggle', 'search-toggle'].map(id => document.getElementById(id)).find(button => button?.offsetWidth);
                trigger?.click();
            }
            if (searchOverlay?.classList.contains('active') && event.key === 'Tab') {
                trapFocus(searchOverlay, event);
                return;
            }
            if (activeModal && event.key === 'Tab') {
                trapFocus(activeModal, event);
                return;
            }
            if (activeModal && (event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !event.altKey && !event.ctrlKey && !event.metaKey
                && stepGalleryLightbox(event.key === 'ArrowRight' ? 1 : -1)) {
                event.preventDefault();
                return;
            }
            if (event.key === 'Escape') {
                if (searchOverlay?.classList.contains('active')) document.getElementById('search-close')?.click();
                else if (activeModal) closeModal({ byUser: event.isTrusted });
                else {
                    closeMoreMenu();
                    closeTradeMenu();
                }
            }
        });
    }

    function setupSplash() {
        const splash = document.getElementById('loading-splash');
        if (!splash) return;
        splash.hidden = true;
        const home = document.getElementById('home');
        if (home && !home.classList.contains('hero-enter')) {
            // 첫 화면의 글은 등장 모션이 넘겨받을 때까지 CSS 가 숨겨 둔다(css/motion.css volt-hero-hold, 최대 1초).
            // 스크립트가 그보다 늦어 글이 이미 보이고 있다면 다시 숨겼다가 등장시키지 않는다(깜빡임 방지).
            const probe = home.querySelector('.hero-copy > h1');
            if (probe && home.getClientRects().length && window.getComputedStyle(probe).opacity !== '0') home.classList.add('hero-settled');
            home.classList.add('hero-enter');
        }
        window.VOLT_LANDING?.startHeroEntrance?.();
    }


    // 공개 도구 정책(/api/tool-access). 한 번의 실패·지연으로 공개 도구가 잠긴 채 남지 않게 백오프로 다시 받는다(P1-11).
    const TOOL_POLICY_RETRY_DELAYS_MS = [1000, 3000];
    async function requestToolPolicy() {
        const response = await fetch('/api/tool-access', { cache: 'no-store', signal: timeoutSignal(5000) });
        if (!response.ok) throw new Error(`TOOL ACCESS ${response.status}`);
        const policy = await response.json();
        if (!policy || typeof policy !== 'object') throw new Error('Invalid tool access policy');
        return { community: policy.community === true, helpers: policy.helpers === true };
    }

    function loadToolPolicy({ afterFirstAttempt } = {}) {
        if (toolPolicyRequest) return toolPolicyRequest;
        const wasError = toolPolicyStatus === 'error';
        toolPolicyStatus = 'loading';
        if (wasError) applyCommunityGates();
        let notified = false;
        const notifyFirst = () => { if (!notified) { notified = true; afterFirstAttempt?.(); } };
        toolPolicyRequest = (async () => {
            for (let attempt = 0; ; attempt += 1) {
                try {
                    publicTools = await requestToolPolicy();
                    toolPolicyStatus = 'ready';
                    applyCommunityGates();
                    break;
                } catch (error) {
                    notifyFirst();
                    const delay = TOOL_POLICY_RETRY_DELAYS_MS[attempt];
                    if (delay === undefined) {
                        console.warn('Tool access policy unavailable; protected tools stay closed until confirmed', error);
                        toolPolicyStatus = 'error';
                        applyCommunityGates();
                        break;
                    }
                    await new Promise((resolve) => { window.setTimeout(resolve, delay); });
                }
            }
            notifyFirst();
        })().finally(() => { toolPolicyRequest = null; });
        return toolPolicyRequest;
    }

    // '권한 다시 확인'·'다시 시도' 버튼: 정책을 모르면 정책도 다시 받는다.
    function recheckAccessNow(options) {
        if (toolPolicyStatus === 'error') loadToolPolicy();
        return setupAuthStatus(options);
    }

    function canUseCommunityTools() {
        return publicTools.community || (authStatus === 'ready' && authState.communityTools === true);
    }

    // 함대원 전용 화면의 잠김 카드: 화면 이름 · 안내 문장 · 세 단계 · 다음에 일어나는 일.
    function renderHelperGateCard(gate, section, message) {
        const make = (tag, className, text) => {
            const node = document.createElement(tag);
            if (className) node.className = className;
            node.textContent = text;
            return node;
        };
        const state = authState.loggedIn ? 'missingRole' : 'signedOut';
        message.className = 'community-gate-description';
        const steps = make('ol', 'community-gate-steps', '');
        for (const key of ['community.loginStep', 'community.joinStep', 'helperGate.roleStep']) steps.append(make('li', '', i18nT(key)));
        gate.replaceChildren(
            make('p', 'community-gate-label', i18nT('helperGate.label.' + state)),
            make('h2', '', i18nT('nav.' + section.id, section.id)),
            message,
            steps,
            make('p', 'community-gate-status', i18nT('helperGate.note.' + state)),
        );
    }

    let verifiedHelperAccount = null;
    function updateHelperAccess() {
        const allowed = publicTools.helpers || (authStatus === 'ready' && authState.helperTools === true);
        const en = currentLang() === 'en';
        for (const section of document.querySelectorAll('[data-fleet-helper]')) {
            section.removeAttribute('data-helper-checking');
            section.toggleAttribute('data-helper-allowed', allowed);
            const gate = section.querySelector('.helper-access');
            if (allowed) { gate.classList.remove('helper-gate-card'); gate.replaceChildren(); continue; }
            const message = document.createElement('p');
            // 공개 정책도 로그인 확인도 답을 못 받았으면 "함대원 전용"이라고 단정하지 않는다(P1-11).
            const policyUnknown = authStatus === 'error' && toolPolicyStatus === 'error';
            if (authStatus === 'loading' || (authStatus === 'error' && toolPolicyStatus === 'loading')) message.textContent = en ? 'Opening this screen…' : '화면을 여는 중입니다…';
            else if (policyUnknown) message.textContent = i18nT('access.unknown', '이용 권한을 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
            else if (authStatus === 'error') message.textContent = en ? 'Could not check access. Try again shortly.' : '권한을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.';
            else message.textContent = authState.loggedIn ? (en ? 'The fleet member role is required.' : '함대원 역할이 필요합니다.') : (en ? 'Fleet members only.' : '함대원 전용 기능입니다.');
            // 확정된 잠김(로그인 안 함 · 역할 없음)은 커뮤니티 잠김 화면과 같은 카드 구성으로 보여 준다.
            // 확인 중 · 확인 실패는 한 줄 안내 그대로 둔다(누가 볼 수 있는지는 여기서 바꾸지 않는다).
            const denied = authStatus === 'ready';
            gate.classList.toggle('helper-gate-card', denied);
            if (denied) renderHelperGateCard(gate, section, message);
            else gate.replaceChildren(message);
            if (authStatus === 'error' && toolPolicyStatus !== 'loading') {
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'btn btn-secondary';
                retry.textContent = policyUnknown ? i18nT('access.retry', '다시 시도') : (en ? 'Try again' : '권한 다시 확인');
                retry.addEventListener('click', () => recheckAccessNow({ refresh: true }), { once: true });
                gate.append(retry);
            }
            if (authStatus === 'ready' && !authState.loggedIn) {
                const login = document.createElement('a');
                const updateReturn = () => {
                    const route = parseRouteFromHash();
                    const path = route.section === section.id && location.hash ? '/' + location.hash : '/#' + section.id;
                    login.href = '/auth/discord/login?returnTo=' + encodeURIComponent(path);
                };
                updateReturn();
                login.addEventListener('focus', updateReturn);
                login.addEventListener('click', updateReturn);
                login.textContent = en ? 'Log in with Discord' : '디스코드로 로그인';
                login.className = 'btn btn-primary';
                const actions = document.createElement('div');
                actions.className = 'community-gate-actions';
                actions.append(login);
                gate.append(actions);
            }
        }
        // Hide protected content during an outage. Discard the previous account's
        // in-memory data only after a successful check confirms a change.
        if (authStatus === 'ready') {
            const account = allowed && !publicTools.helpers ? authState.user?.sub : null;
            if (verifiedHelperAccount && account !== verifiedHelperAccount) { window.location.reload(); return; }
            verifiedHelperAccount = account;
        }
        if (allowed) {
            const active = parseRouteFromHash().section;
            if (document.getElementById(active)?.hasAttribute('data-fleet-helper')) {
                renderSectionOnShow(active, { confirmed: true });
                window.VOLT_HELPER?.onSectionShow(active);
            }
        }
    }

    function gearAccess() {
        return { status: authStatus, publicEditor: publicTools.helpers, loggedIn: authState.loggedIn,
            allowed: authStatus === 'ready' && authState.gunModding === true, configured: authState.fleetConfigured };
    }

    function applyCommunityGates() {
        updateHelperAccess();
        window.VOLT_JOURNEY?.refreshContext?.();
        window.VOLT_GEAR?.setAccess?.(gearAccess());
        window.VOLT_LOADOUT?.onAuthChange?.();
        window.VOLT_BUILDS?.onAuthChange?.(); // wave2b:builds
        window.VOLT_JOURNEY?.onAuthChange?.();
        window.VOLT_FLEET_SHIPS?.onAuthChange?.(); // wave2b:roster
        window.VOLT_EVENT_DEPLOY?.onAuthChange?.(); // wave2b:roster
        const allowed = canUseCommunityTools();
        const changed = communityAllowed !== allowed;
        communityAllowed = allowed;
        const hadFocus = Boolean(activeModal?.querySelector('.ship-reader-header, .ship-compare-table')) || ['ships', 'trade-planner', 'loadout'].some((id) => document.querySelector(`#${id} [data-community-content]`)?.contains(document.activeElement));
        // 로그인 확인이 실패했어도 공개 정책을 다시 받는 중이면 '확인 중'으로 둔다.
        const gateStatus = authStatus === 'error' && toolPolicyStatus === 'loading' ? 'loading' : authStatus;
        window.VOLT_COMMUNITY?.render?.({ status: gateStatus, loggedIn: authState.loggedIn, allowed, configured: authState.communityConfigured });
        if (!allowed) {
            if (activeModal?.querySelector('.ship-reader-header, .ship-compare-table')) closeModal();
            // A detached/fixed picker must not survive the feature losing access.
            document.querySelectorAll('#loadout-app .loadout-picker, .uex-location-modal-backdrop').forEach((node) => { node.remove(); });
            document.body.classList.remove('uex-location-modal-open');
            if (hadFocus) document.querySelector('.section.active .community-gate .btn')?.focus({ preventScroll: true });
            return;
        }
        if (!changed) return;
        // UEX 상품 목록·함선 자료는 쓰는 섹션에서 받는다(renderSectionOnShow → loadSectionData · setupCommunityPanel).
        if (shipDataWanted) loadShipData();
        renderSectionOnShow(parseRouteFromHash().section);
        window.VOLT_LOADOUT?.onLanguageChange?.();
    }

    function setupAuthStatus({ refresh = !publicTools.helpers && document.getElementById(parseRouteFromHash().section)?.hasAttribute('data-fleet-helper'), background = false, automatic = false } = {}) {
        if (authRequest) return authRequest;
        if (Date.now() < authRetryAt) return Promise.resolve();
        window.clearTimeout(authRecoveryTimer);
        const wasVerified = authStatus === 'ready' && authState.loggedIn;
        const wasReady = authStatus === 'ready';
        notifyAuthErrorFromQuery();
        if (!background) {
            authStatus = 'loading';
            window.VOLT_AUTH_UI?.render?.({ status: 'loading' });
            applyCommunityGates();
        }
        const readAuth = refresh ? (window.VOLT_HELPER?.fetchHelperData ?? fetch) : fetch;
        authRequest = readAuth(`/auth/me${refresh ? '?refresh=1' : ''}`, {
            method: 'GET', credentials: 'same-origin', cache: 'no-store',
            headers: { Accept: 'application/json' }, signal: timeoutSignal(refresh ? 25000 : 10000)
        })
            .then((response) => {
                if (response.status === 401) return { logged_in: false };
                if (response.status === 403) throw Object.assign(new Error('AUTH 403'), { denied: true });
                if (!response.ok) {
                    const delay = Number(response.headers.get('Retry-After'));
                    if (delay > 0 && Number.isFinite(delay)) authRetryAt = Date.now() + delay * 1000;
                    throw new Error(`AUTH ${response.status}`);
                }
                return response.json();
            })
            .then((payload) => {
                if (typeof payload?.logged_in !== 'boolean' || (payload.logged_in && !payload.user?.sub)) throw new Error('Invalid session response');
                authCheckedAt = Date.now();
                if (refresh) fleetCheckedAt = authCheckedAt;
                authStatus = 'ready';
                if (payload && payload.logged_in && payload.user) {
                    const changedAccount = authState.user?.sub !== payload.user.sub;
                    authState = { loggedIn: true, user: payload.user, roles: Array.isArray(payload.user.roles) ? payload.user.roles : [],
                        communityTools: payload.features?.communityTools === true, communityConfigured: payload.features?.communityConfigured,
                        communityMember: payload.features?.communityMember === true,
                        helperTools: payload.features?.helperTools === true, gunModding: payload.features?.gunModding === true, fleetConfigured: payload.features?.fleetConfigured,
                        // VOLT AI(함대원 전용)가 /auth/me 를 다시 부르지 않게 서버가 준 값을 그대로 둔다. 값이 없으면 모른다(undefined).
                        fleetMember: typeof payload.features?.fleetMember === 'boolean' ? payload.features.fleetMember : undefined };
                    if (changedAccount) {
                        window.clearTimeout(preferencesSaveTimer);
                        window.VOLT_SCHEDULE?.clearRsvpCache?.();
                        userPreferencesLoaded = false;
                        preferencesEditedWhileLoading = {};
                        preferencesLoadAttempt = 0;
                        preferencesLoadError = false;
                        window.clearTimeout(preferencesLoadTimer);
                        restorePlannerState();
                        window.VOLT_SCHEDULE?.loadScheduleRsvps?.();
                        // 저장한 격납고·플래너는 그것을 보여 주는 섹션에서 받는다(loadShipData). 지금 그 섹션이면 바로 받는다.
                        if (shipDataWanted || !SHIP_FREE_SECTIONS.has(parseRouteFromHash().section)) loadUserPreferences();
                    }
                    renderMyPage();
                    renderAuthUi();
                    applyRoleGates();
                } else {
                    setLoggedOutState(payload?.features);
                }
            })
            .catch((failure) => {
                // 백그라운드 재확인이 일시적으로 실패하면(네트워크·5xx·Discord 지연) 마지막으로 확인된 상태를 유지한다.
                // 권한은 서버가 401(로그아웃)·403(거부)으로 답할 때만 내린다(2-3 P2).
                if (automatic && wasReady && !failure?.denied) {
                    console.warn('Background access re-check failed; keeping the last confirmed state', failure);
                    // 같은 화면이 곧바로 다시 확인을 요청하며 반복하지 않게, 다음 확인은 복구 타이머에 맡긴다.
                    if (refresh) fleetCheckedAt = Date.now();
                    authRecoveryTimer = window.setTimeout(() => {
                        if (document.visibilityState === 'visible') setupAuthStatus({ background: true, automatic: true });
                    }, Math.max(30000, authRetryAt - Date.now()));
                    applyRoleGates();
                    return;
                }
                authStatus = 'error';
                window.VOLT_SCHEDULE?.clearRsvpCache?.();
                // An unavailable verifier cannot confirm logout or grant protected access.
                authState = { loggedIn: authState.loggedIn, user: authState.user, roles: [], communityTools: false };
                if (wasVerified && refresh) {
                    authRecoveryTimer = window.setTimeout(() => {
                        if (authStatus === 'error' && document.visibilityState === 'visible') setupAuthStatus({ refresh: true, background: true });
                    }, Math.max(3000, authRetryAt - Date.now()));
                }
                window.VOLT_AUTH_UI?.render?.({ status: 'error' });
                applyRoleGates();
                renderMyPage();
            })
            .finally(() => { authRequest = null; authCheckedAt = Date.now(); });
        return authRequest;
    }

    function setLoggedOutState(features = {}) {
        const leftAccount = authState.loggedIn;
        window.clearTimeout(preferencesLoadTimer);
        preferencesLoadError = false;
        window.clearTimeout(preferencesSaveTimer);
        window.VOLT_SCHEDULE?.clearRsvpCache?.();
        // 로그아웃 응답의 기능 값은 서버의 공개 정책과 같다. 정책 API가 실패했을 때도 공개 도구가 잠기지 않게 보관한다(P1-11).
        authState = { loggedIn: false, user: null, roles: [],
            communityTools: features.communityTools === true, communityConfigured: features.communityConfigured,
            helperTools: features.helperTools === true, gunModding: features.gunModding === true, fleetConfigured: features.fleetConfigured };
        userPreferencesLoaded = false;
        if (leftAccount) restorePlannerState();
        window.VOLT_AUTH_UI?.render?.({ status: 'loggedOut' });
        applyRoleGates();
        renderMyPage();
    }

    // 현재 authState를 auth-ui 렌더 state로 변환해 헤더/모바일 auth UI를 갱신한다.
    // (문자열 렌더는 js/auth-ui.js 담당, 여기서는 표시값만 계산한다.)
    function renderAuthUi() {
        if (!authState.loggedIn) {
            window.VOLT_AUTH_UI?.render?.({ status: 'loggedOut' });
            return;
        }
        const user = authState.user || {};
        window.VOLT_AUTH_UI?.render?.({
            status: 'loggedIn',
            displayName: getAuthDisplayName(user),
            roleLabel: getAuthRoleLabel(user),
            roleMissing: isFleetRoleMissing(),
            avatarUrl: typeof user.avatar_url === 'string' ? user.avatar_url : ''
        });
    }

    function notifyAuthErrorFromQuery() {
        const params = new URLSearchParams(window.location.search);
        if (params.get('auth') !== 'error') return;
        showToast(i18nT('auth.authError', 'Discord 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.'));
        const url = new URL(window.location.href);
        url.searchParams.delete('auth');
        history.replaceState(history.state, '', url.toString());
    }

    function getAuthDisplayName(user) {
        return user.display_name || user.username || i18nT('auth.defaultName', 'VOLT 사용자');
    }

    // Discord 역할 이름(권한 확인용 키) → 화면에 보이는 이름. 키는 그대로 두고 표시만 바꾼다.
    // 운영 권한자는 화면에서 '운영진'이라고 부른다('임원진' 역할 이름은 서버·권한 확인에서 그대로 쓴다).
    const ROLE_DISPLAY_ORDER = [
        ['대표이사', '대표이사'],
        ['감찰', '감찰'],
        ['임원진', '운영진'],
        ['HR전략실', 'HR전략실'],
        ['홍보부', '홍보부'],
        ['VOLT 함대원', 'VOLT 함대원'],
        ['손님', '손님'],
    ];

    // 로그인은 되었지만 서버가 함대 역할을 하나도 주지 않은 계정(역할을 잃었거나 아직 못 받음).
    // 서버의 일정 참가(requireMember)도 같은 기준(역할 0개)으로 막는다.
    function isFleetRoleMissing() {
        return authStatus === 'ready' && authState.loggedIn && (authState.roles || []).length === 0;
    }

    function getAuthRoleLabel(user) {
        // VOLT 내부 역할명은 고유명사라 언어와 무관하게 보여 준다. 목록에 없는 역할(영어 내부 이름 등)은 그대로 내보내지 않는다.
        const roles = Array.isArray(user.roles) ? user.roles : [];
        if (!roles.length) return i18nT('auth.noFleetRole', '함대 역할 없음');
        const known = ROLE_DISPLAY_ORDER.find(([role]) => roles.includes(role));
        return known ? known[1] : i18nT('auth.member', '인증 사용자');
    }

    function applyRoleGates() {
        // 가입 안내(빨간 '가입하기')는 손님과 역할 없는 계정에게만 보인다. 확인된 커뮤니티 멤버에게는 숨긴다.
        const verified = authStatus === 'ready' && authState.loggedIn;
        document.body.classList.toggle('is-community-member', verified && authState.communityMember === true);
        document.body.classList.toggle('is-fleet-role-missing', isFleetRoleMissing());
        applyCommunityGates();
        document.querySelectorAll('[data-requires-auth]').forEach((element) => {
            const locked = authStatus !== 'ready' || !authState.loggedIn;
            element.classList.toggle('is-auth-locked', locked);
            if ('disabled' in element) element.disabled = locked;
            if (locked && element.tagName === 'A') element.setAttribute('aria-disabled', 'true');
            else element.removeAttribute('aria-disabled');
        });
        document.querySelectorAll('[data-requires-role]').forEach((element) => {
            const roles = String(element.getAttribute('data-requires-role') || '').split(',').map((role) => role.trim()).filter(Boolean);
            element.hidden = roles.length > 0 && !userHasAnyRole(roles);
        });
        // 일정 참가 버튼: 로그인했어도 함대 역할이 없으면 막고 이유와 '권한 다시 확인'을 보여 준다(위 로그인 잠금 다음에 적용).
        window.VOLT_SCHEDULE?.applyRsvpAccess?.();
    }

    function userHasAnyRole(roles) {
        return roles.some((role) => authState.roles.includes(role));
    }

    const PREFERENCE_DRAFT_KEY = 'volt-preferences-pending-v1';
    function readPreferenceDraft() {
        try { return JSON.parse(appStorage.getItem(preferenceKey(PREFERENCE_DRAFT_KEY)) || '{}'); }
        catch (_error) { return {}; }
    }

    // 아직 저장하지 못한 변경을 적는다. 격납고는 목록이 아니라 함선마다 넣음·뺌으로 적는다(storeHangar): 서버 목록이
    // 오기 전에는 이 브라우저의 목록이 비어 있을 수 있어, 그 목록째로 저장하면 전에 저장한 함선이 모두 지워진다.
    function mergePreferenceEdits(before, after) {
        return { planner: Boolean(before?.planner || after?.planner), hangar: { ...before?.hangar, ...after?.hangar } };
    }

    function markPreferenceEdited(edit) {
        if (!authState.loggedIn) return;
        preferencesRevision += 1;
        if (!userPreferencesLoaded) preferencesEditedWhileLoading = mergePreferenceEdits(preferencesEditedWhileLoading, edit);
        try { appStorage.setItem(preferenceKey(PREFERENCE_DRAFT_KEY), JSON.stringify(mergePreferenceEdits(readPreferenceDraft(), edit))); }
        catch (_error) { /* local persistence may be unavailable */ }
    }

    function loadUserPreferences() {
        const account = authState.user?.sub;
        if (!authState.loggedIn || !account) return Promise.resolve();
        if (preferencesLoadRequest?.account === account) return preferencesLoadRequest.promise;
        window.clearTimeout(preferencesLoadTimer);
        const request = { account, promise: null };
        preferencesLoadRequest = request;
        request.promise = fetchUserPreferences(account).then(() => {
            if (authState.user?.sub !== account) return;
            preferencesLoadError = false;
            preferencesLoadAttempt = 0;
            renderMyPage();
        }).catch((error) => {
            if (authState.user?.sub !== account) return;
            console.warn('Preference load failed', error);
            preferencesLoadError = true;
            userPreferencesLoaded = false;
            showToast(i18nT('mypage.preferencesLoadFailed'));
            const delay = PREFERENCE_RETRY_DELAYS_MS[preferencesLoadAttempt++];
            if (delay !== undefined) preferencesLoadTimer = window.setTimeout(() => {
                if (authState.user?.sub === account) loadUserPreferences();
            }, delay);
            renderMyPage();
        }).finally(() => { if (preferencesLoadRequest === request) preferencesLoadRequest = null; });
        return request.promise;
    }

    async function fetchUserPreferences(account) {
        const response = await fetch('/api/me/preferences', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: timeoutSignal(10000) });
        if (!response.ok) throw new Error(`PREF ${response.status}`);
        const payload = await response.json();
        if (!authState.loggedIn || authState.user?.sub !== account) return;
        if (payload.account && payload.account !== account) throw new Error('Account changed; reload');
        if (!payload.preferences || typeof payload.preferences !== 'object') throw new Error('Invalid preferences');
        // The account's server state is authoritative; never upload another account/guest's local data.
        const preferences = payload.preferences;
        // 불러오는 사이 사용자가 직접 고친 것은 살린다: 격납고는 서버 목록에 그 함선만 넣고 빼며, 플래너는 고친 값을 그대로 둔다.
        const edited = mergePreferenceEdits(readPreferenceDraft(), preferencesEditedWhileLoading);
        preferencesEditedWhileLoading = {};
        storeHangar(Array.isArray(preferences.favorites) ? preferences.favorites.map(String) : [], edited.hangar);
        if (!edited.planner) {
            const planner = preferences.planner && typeof preferences.planner === 'object' ? preferences.planner : {};
            appStorage.setItem(preferenceKey(PLANNER_STORAGE_KEY), JSON.stringify(planner));
            restorePlannerState();
        }
        userPreferencesLoaded = true;
        if (edited.planner || Object.keys(edited.hangar).length) schedulePreferenceSave();
        renderMyPage();
        if (renderedLazySections.has('ships')) renderShips();
    }

    function getPlannerStateFromStorage() {
        try {
            const state = JSON.parse(appStorage.getItem(preferenceKey(PLANNER_STORAGE_KEY)) || '{}');
            return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
        } catch (error) {
            console.warn('Invalid planner state', error);
            appStorage.removeItem(preferenceKey(PLANNER_STORAGE_KEY));
            return {};
        }
    }

    function hasPlannerState(state) {
        return Object.values(state || {}).some((value) => String(value || '').trim());
    }

    function schedulePreferenceSave() {
        if (!authState.loggedIn || !userPreferencesLoaded) return;
        window.clearTimeout(preferencesSaveTimer);
        const account = authState.user?.sub;
        preferencesSaveAttempt = 0;
        preferencesSaveTimer = window.setTimeout(() => runPreferenceSave(account), 800);
    }

    // 저장 실패를 콘솔에만 남기면 사용자는 저장된 줄 알고 떠난다. 실패를 알리고,
    // 일시적 오류(네트워크·서버·요청 제한)는 간격을 늘려 가며 자동으로 다시 시도한다.
    const PREFERENCE_RETRY_DELAYS_MS = [4000, 12000, 30000];
    function runPreferenceSave(account) {
        if (authState.user?.sub !== account) return;
        // 앞선 저장이 끝나지 않았으면 겹쳐 보내지 않고, 끝난 뒤 최신 값으로 한 번 더 저장한다.
        if (preferencesSaveInFlight) { preferencesSaveQueued = true; return; }
        preferencesSaveInFlight = true;
        saveUserPreferences().finally(() => {
            preferencesSaveInFlight = false;
        }).then(() => {
            if (preferencesSaveQueued) { preferencesSaveQueued = false; schedulePreferenceSave(); }
            if (preferencesSaveAttempt > 0) showToast(i18nT('mypage.preferencesSaved', '설정을 저장했습니다.'));
            preferencesSaveAttempt = 0;
        }).catch((error) => {
            console.warn('Preference save failed', error);
            const retryable = !error.status || error.status >= 500 || error.status === 429;
            const delay = retryable ? PREFERENCE_RETRY_DELAYS_MS[preferencesSaveAttempt] : undefined;
            if (delay === undefined) {
                preferencesSaveAttempt = 0;
                showToast(i18nT('mypage.preferencesSaveFailed', '설정을 저장하지 못했습니다. 새로고침 후 다시 시도해 주세요.'));
                return;
            }
            preferencesSaveAttempt += 1;
            showToast(i18nT('mypage.preferencesSaveRetry', '설정을 저장하지 못했습니다. 잠시 후 자동으로 다시 시도합니다.'));
            window.clearTimeout(preferencesSaveTimer);
            preferencesSaveTimer = window.setTimeout(() => runPreferenceSave(account), delay);
        });
    }

    async function saveUserPreferences() {
        if (!authState.loggedIn || !authState.user?.sub || !userPreferencesLoaded) return;
        const account = authState.user.sub;
        const revision = preferencesRevision;
        const response = await fetch('/api/me/preferences', {
            method: 'PUT',
            signal: timeoutSignal(10000),
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ account: authState.user.sub, favorites: getHangar(), planner: getPlannerStateFromStorage() })
        });
        if (!response.ok) throw Object.assign(new Error(`PREF ${response.status}`), { status: response.status });
        if (authState.user?.sub === account && preferencesRevision === revision) {
            try { appStorage.removeItem(preferenceKey(PREFERENCE_DRAFT_KEY)); } catch (_error) { /* optional persistence */ }
        }
    }

    // 마이페이지 렌더는 js/mypage.js(VOLT_MYPAGE)로 위임한다. main.js는 인증/선호도
    // 상태에서 렌더용 state만 조립해 넘긴다(HTML 문자열 조립은 모듈이 담당).
    function renderMyPage() {
        if (!window.VOLT_MYPAGE) return;
        window.VOLT_MYPAGE?.renderMyPage?.(buildMyPageState());
    }

    function buildMyPageState() {
        if (!authState.loggedIn) return { loggedIn: false };
        const user = authState.user || {};
        const hangarShips = getHangar()
            .map((shipId) => shipById.get(shipId))
            .filter(Boolean)
            .map((ship) => ({ id: ship.id, name: getShipDisplayName(ship), cargo: shipCargoLabel(ship) }));
        const planner = getPlannerStateFromStorage();
        const plannerShip = planner.shipId ? shipById.get(planner.shipId) : null;
        return {
            loggedIn: true,
            account: user.sub || '',
            preferencesLoadError,
            profile: {
                displayName: getAuthDisplayName(user),
                roleLabel: getAuthRoleLabel(user),
                isMember: isFleetMember(user),
                roleMissing: isFleetRoleMissing(),
            },
            hangarShips,
            planner: {
                hasValue: hasPlannerState(planner),
                shipName: plannerShip ? getShipDisplayName(plannerShip) : (planner.shipSearch || ''),
                cargo: planner.cargo || '0',
                crew: planner.crew || '1',
            },
        };
    }

    // 손님(guest) 외 역할이 하나라도 있으면 정식 멤버로 본다.
    function isFleetMember(user) {
        const roles = Array.isArray(user.roles) ? user.roles : [];
        return roles.some((role) => role && role !== '손님');
    }
    // 테마 시스템 제거 (F-2): VOLT는 다크 전용 — js/theme-init.js가 data-theme="dark"를 고정한다.

    function injectStructuredData() {
        injectFaqStructuredData();
        injectEventStructuredData();
    }

    function injectFaqStructuredData() {
        if (!Array.isArray(data.faq) || data.faq.length === 0) return;
        appendJsonLd('faq-schema', {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: data.faq.map((item) => ({
                '@type': 'Question',
                name: item.q,
                acceptedAnswer: { '@type': 'Answer', text: item.a }
            }))
        });
    }

    function injectEventStructuredData() {
        if (!Array.isArray(data.calendar)) return;
        const events = data.calendar
            .filter((item) => /^\d{4}\.\d{2}\.\d{2}$/.test(item.date))
            .map((item) => ({
                '@type': 'Event',
                name: item.title,
                description: item.description,
                startDate: item.date.replace(/\./g, '-'),
                eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
                eventStatus: 'https://schema.org/EventScheduled',
                organizer: { '@type': 'Organization', name: data.fleet.name, url: 'https://www.volt-fleet.com/' }
            }));
        if (events.length > 0) appendJsonLd('event-schema', { '@context': 'https://schema.org', '@graph': events });
    }

    function appendJsonLd(id, payload) {
        if (document.getElementById(id)) return;
        const script = document.createElement('script');
        script.id = id;
        script.type = 'application/ld+json';
        script.textContent = JSON.stringify(payload);
        document.head.appendChild(script);
    }

    function setupScrollTop() {
        const button = document.getElementById('scroll-to-top');
        if (!button) return;
        const filters = document.getElementById('return-to-filters');
        const findFilter = () => document.querySelector('.section.active :is(#ship-search,#gear-search,#mining-search,#missions-q,#fab-q)');
        filters?.addEventListener('click', () => {
            const input = findFilter();
            if (!input) return;
            const group = input.parentElement;
            group.tabIndex = -1;
            group.focus({ preventScroll: true });
            group.scrollIntoView({ block: 'center' });
        });
        let ticking = false;
        window.addEventListener('scroll', () => {
            if (ticking) return;
            window.requestAnimationFrame(() => {
                const input = findFilter();
                if (filters) filters.hidden = !(input?.getClientRects().length && input.getBoundingClientRect().bottom < 0);
                button.classList.toggle('visible', window.scrollY > 300);
                button.inert = window.scrollY <= 300;
                ticking = false;
            });
            ticking = true;
        }, { passive: true });
        button.addEventListener('click', () => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
    }

    function setupScrollEffect() {
        const nav = document.getElementById('nav');
        if (!nav) return;
        let ticking = false;
        window.addEventListener('scroll', () => {
            if (ticking) return;
            window.requestAnimationFrame(() => {
                nav.classList.toggle('scrolled', window.scrollY > 50);
                ticking = false;
            });
            ticking = true;
        }, { passive: true });
    }

    function setupRevealObserver() {
        revealObserver = new IntersectionObserver((entries) => {
            entries.filter((entry) => entry.isIntersecting).forEach((entry, index) => {
                if (window.VOLT_MOTION) window.VOLT_MOTION.reveal(entry.target, index);
                else entry.target.classList.add('revealed');
                revealObserver.unobserve(entry.target);
            });
        }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    }


    function registerServiceWorker() {
        if (!('serviceWorker' in navigator)) return;
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
                .then((registration) => registration.update())
                .catch((error) => {
                    console.warn('VOLT service worker registration failed:', error);
                });
        }, { once: true });
    }

    function setupPwaInstallPrompt() {
        if (appStorage.getItem('volt-pwa-install-dismissed') === 'true') return;
        window.addEventListener('beforeinstallprompt', (event) => {
            event.preventDefault();
            deferredInstallPrompt = event;
            renderPwaInstallPrompt();
        });
        window.addEventListener('appinstalled', () => {
            deferredInstallPrompt = null;
            appStorage.setItem('volt-pwa-install-dismissed', 'true');
            document.getElementById('pwa-install-prompt')?.remove();
            showToast(i18nT('pwa.installed', 'VOLT 앱 설치가 완료되었습니다.'));
        });
    }

    function renderPwaInstallPrompt() {
        if (!deferredInstallPrompt || document.getElementById('pwa-install-prompt')) return;
        const prompt = document.createElement('aside');
        prompt.id = 'pwa-install-prompt';
        prompt.className = 'pwa-install-prompt';
        prompt.setAttribute('role', 'status');
        prompt.innerHTML = `
            <div>
                <strong>${escapeHtml(i18nT('pwa.title', 'VOLT 앱 설치'))}</strong>
                <span>${escapeHtml(i18nT('pwa.body', '홈 화면에서 빠르게 함선DB와 무역플래너를 열 수 있습니다.'))}</span>
            </div>
            <button class="btn btn-primary" type="button" data-pwa-install>${escapeHtml(i18nT('pwa.install', '설치'))}</button>
            <button class="btn btn-secondary" type="button" data-pwa-dismiss aria-label="${escapeHtml(i18nT('pwa.dismissAria', '설치 안내 닫기'))}">${escapeHtml(i18nT('pwa.dismiss', '닫기'))}</button>`;
        prompt.addEventListener('click', handlePwaPromptClick);
        document.body.appendChild(prompt);
    }

    async function handlePwaPromptClick(event) {
        if (event.target.closest('[data-pwa-dismiss]')) {
            appStorage.setItem('volt-pwa-install-dismissed', 'true');
            document.getElementById('pwa-install-prompt')?.remove();
            return;
        }
        if (!event.target.closest('[data-pwa-install]') || !deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        document.getElementById('pwa-install-prompt')?.remove();
    }

    function refreshCmsRenderedContent(changedCollections) {
        // Unrelated CMS responses must not close an opened schedule detail or
        // request its RSVP summaries again.
        const changed = new Set(changedCollections);
        if (changed.has('notices')) {
            renderNoticeFilters();
            renderAnnouncements();
        }
        if (changed.has('events')) renderSchedule();
        if (changed.has('gallery') && renderedLazySections.has('gallery')) renderGallery();
        if (changed.has('partner-fleets')) renderPartnerFleets();
        if (changed.has('leadership')) renderLeaders();
        if (changed.has('timeline')) renderTimeline();
        if (changed.has('ship-overrides') || changed.has('canonical-ships')) {
            renderMemberCount();
            renderLogisticsShipOptions();
            renderRecommendedTradeShips();
            renderMyPage();
            if (renderedLazySections.has('ships')) {
                renderShipManufacturers();
                renderShips();
            }
        }
    }

    // 동적 색상·그라데이션을 인라인 style 속성 대신 data 속성으로 전달하고,
    // 렌더 후 CSSOM(el.style)으로 적용한다. CSSOM은 CSP style-src 적용 대상이
    // 아니라 style-src 'unsafe-inline' 없이도 동작한다. innerHTML로 삽입되는
    // 모든 재렌더를 MutationObserver로 감지해 적용한다.
    const DYNAMIC_STYLE_SELECTOR = '[data-style-bg],[data-style-color],[data-style-object-position]';

    function applyDynamicStyle(el) {
        if (el.dataset.styleBg) el.style.background = el.dataset.styleBg;
        if (el.dataset.styleColor) el.style.color = el.dataset.styleColor;
        if (el.dataset.styleObjectPosition) el.style.objectPosition = el.dataset.styleObjectPosition;
    }

    function applyDynamicStyles(root) {
        if (!root || root.nodeType !== 1) return;
        if (root.matches?.(DYNAMIC_STYLE_SELECTOR)) applyDynamicStyle(root);
        root.querySelectorAll?.(DYNAMIC_STYLE_SELECTOR).forEach(applyDynamicStyle);
    }

    function setupDynamicStyles() {
        applyDynamicStyles(document.body);
        new MutationObserver((mutations) => {
            for (const mutation of mutations) mutation.addedNodes.forEach(applyDynamicStyles);
        }).observe(document.body, { childList: true, subtree: true });
    }

    function initInner() {
        nav.init({ showToast, i18nT, trackEvent, observeNewReveals, openNoticeFromQuery, trapFocus, getFocusableElements, onSectionShow: renderSectionOnShow, updateDocumentTitle });
        // nav는 위에서 이미 폴백 stub 처리(D-1) — 항상 안전하게 호출 가능.
        // 무역플래너 파일(js/uex.js · js/uex-panel.js · js/trade-planner.js)은 처음 열 때 받는다(js/helper-common.js TABS).
        // 받은 직후 그리기 전에 한 번 주입한다: 공용 포매터·로컬라이즈·피커·상수·토스트·i18n.
        window.VOLT_HELPER?.onToolLoad?.('trade-planner', () => {
            window.VOLT_UEX?.init?.({ getCargoTarget: () => Math.max(0, Number(document.getElementById('logistics-cargo')?.value) || 0), formatCommodityLabel });
            window.VOLT_UEX_PANEL?.init?.({
                escapeHtml, i18nT, formatCredits, formatPercent,
                formatCommodityLabel, getCommodityKoreanName,
                setupSearchPicker, closePicker, announcePickerSelection, trapFocus,
                UEX_CACHE_TTL_MS, RECOMMENDED_COMMODITY_CANDIDATES,
            });
            window.VOLT_TRADE_PLANNER?.init?.({ escapeHtml, formatCredits, formatPercent, i18nT, showToast });
            window.VOLT_TRADE_PLANNER?.setup?.();
            // 플래너가 열려 있으면 시세 패널을 바로 준비한다(이 파일을 기다리던 다른 호출보다 먼저).
            if (document.getElementById('trade-planner')?.classList.contains('active') && canUseCommunityTools()) setupCommunityPanel();
        });
        // 공용 선택값(가격 기준일)은 계산 파일에 있다. 받은 뒤 운송 계획의 입력칸을 그 값으로 다시 그린다.
        window.VOLT_HELPER?.onToolLoad?.('trade-engine', () => { window.VOLT_JOURNEY?.refreshContext?.(); window.VOLT_JOURNEY?.refreshTrade?.(); });
        // 로드아웃 편집기 — 함선 한국어 표시명은 함선DB와 같은 규칙을 쓴다.
        // 편집기 파일은 처음 열 때 받는다(js/helper-common.js TABS). 받은 직후 그리기 전에 한 번 주입한다.
        window.VOLT_HELPER?.onToolLoad?.('loadout', (loadout) => loadout.init?.({
            escapeHtml, i18nT, currentLang, showToast, formatCredits, canUse: canUseCommunityTools,
            isLoggedIn: () => (authStatus === 'ready' ? authState.loggedIn : null),
            canPlan: (id) => { const ship = shipById.get(id); return Boolean(ship && isPlannerEligibleShip(ship)); },
            shipDisplayName: (voltId, fallback) => { const ship = voltId ? shipById.get(voltId) : null; return ship ? getShipDisplayName(ship) : fallback; },
        }));
        // 공지 UI 계층 — 데이터 접근·공용 유틸 주입(announcements는 CMS 로드로 재할당되므로 getter).
        window.VOLT_NOTICES?.init?.({
            getAnnouncements: () => data.announcements,
            escapeHtml, i18nT, currentLang, formatMultilineText,
            observeNewReveals, openModal, showToast, closeModal, showSection, dropNoticeQuery,
            isConfirmed: () => confirmedNotices,
            loadNoticeBodies,
        });
        // 일정/RSVP UI 계층 — 데이터·인증 상태·공용 유틸 주입.
        window.VOLT_SCHEDULE?.init?.({
            getCalendar: () => data.calendar,
            escapeHtml, tx, i18nT, formatMultilineText, showToast,
            isLoggedIn: () => authState.loggedIn,
            getAuthSubject: () => authState.user?.sub,
            isRoleMissing: isFleetRoleMissing,
            refreshAccess: () => recheckAccessNow({ refresh: true }),
            applyRoleGates,
            // 참가 여부를 바꾼 뒤에는 마이페이지의 참가 일정 목록을 다시 받게 한다.
            renderMyPage: () => { window.VOLT_MYPAGE?.invalidateRsvps?.(); renderMyPage(); },
        });
        // 운영진 UI 계층 — 데이터 접근(CMS 우선 + 정적 폴백)·공용 유틸 주입 (G4).
        window.VOLT_LEADERSHIP?.init?.({
            escapeHtml, tx, txArr, i18nT, observeNewReveals, openModal, trackEvent,
            getLeadership: () => data.leadership,
            getStaticLeadership: () => staticLeadership,
        });
        // 랜딩 하이라이트 계층 — 공지 티저·동적 수치·스타필드/리빌 주입.
        // 랜딩(장식 계층)은 로드 실패해도 사이트가 동작해야 한다 — 옵셔널 참조 (라이브 블랭크 사고 예방)
        window.VOLT_LANDING?.init?.({
            getAnnouncements: () => confirmedNotices ? data.announcements : [],
            openNotice: (notice) => window.VOLT_NOTICES?.openNoticeModal?.(notice),
            getShipsCount: () => (publicShips.length > 0 ? publicShips.length : null),
            getMemberLabel,
            currentLang, observeNewReveals,
        });
        window.VOLT_SITE_CONTENT?.init?.({
            getData: () => data,
            escapeHtml,
            tx,
            txArr,
            i18nT,
            renderTradeSupport: () => {
                renderLogisticsShipOptions();
                renderRecommendedTradeShips();
                renderTradeGlossary();
            },
        });
        // 함선DB UI 계층 — 데이터 접근·공용 유틸 주입(shipById는 재할당되므로 getter).
        // 함선DB 파일은 처음 쓸 때 받는다. 받은 직후 그리기 전에 한 번 주입하고 조작 요소를 연결한다.
        window.VOLT_HELPER?.onToolLoad?.('ships', (ships) => { ships.init?.({
            currentLang, escapeHtml, i18nT, tx, formatShipPrice, getCargoValue,
            parseLargestNumber, parseSmallestNumber, getShipDisplayName, getShipSecondaryName,
            getShipTags, getShipFilterTags, getShipManufacturers, getVisibleShips, shipManufacturerLabel,
            isPlannerEligibleShip, useShipInPlanner, isInHangar, setInHangar,
            observeNewReveals, openModal, showToast, trackEvent, shipState,
            getShipById: (id) => shipById.get(id),
            RSI_SHIP_MATRIX_URL,
            ensureShipLiveData,
            // Retry 버튼이 공개 목록(publicShips)까지 다시 채우는 경로를 타게 한다.
            ensureCanonicalShips,
        }); ships.setupShipControls?.(); });
        // 전역 검색 모달 — 데이터·내비게이션·함선 헬퍼 주입.
        window.VOLT_SEARCH?.init?.({
            data, localization, escapeHtml, i18nT, trackEvent, getShipAliases, getShipSearchEntries,
            getShipById: (id) => shipById.get(id),
            resetShipState, openShipModal, showSection, closeMoreMenu, closeTradeMenu, setMobileMenuState,
            whenShipsReady: (use) => { if (canUseCommunityTools()) whenTool('ships', use); },
            onOpen: loadSearchData,
            // 검색에서 고른 상품: 무역플래너 파일을 받은 뒤 그 상품을 고른다(이름이 하나로 맞을 때만).
            openCommodity: (name) => { if (canUseCommunityTools()) whenTool('trade-planner', () => window.VOLT_UEX_PANEL?.openCommodity?.({ name })); },
        });
        // 헤더 인증 UI 렌더 계층 — i18n·escapeHtml 주입(상태 계산은 main.js).
        window.VOLT_AUTH_UI?.init?.({ t: i18nT, escapeHtml, retry: () => recheckAccessNow({ refresh: true }) });
        window.VOLT_I18N?.onChange?.(updateHelperAccess);
        window.VOLT_COMMUNITY?.init?.(() => recheckAccessNow({ refresh: true }));
        // 개인 장비 화면 파일은 처음 열 때 받는다. 받은 직후 지금의 개조 권한을 넘긴다.
        window.VOLT_HELPER?.onToolLoad?.('gear', (gear) => {
            gear.initAccess?.(() => recheckAccessNow({ refresh: true, background: true }));
            gear.setAccess?.(gearAccess());
        });
        // 마이페이지 렌더 계층 — 공용 유틸·격납고 제거/함선 상세 콜백 주입.
        window.VOLT_MYPAGE?.init?.({
            retryPreferences: () => { preferencesLoadAttempt = 0; loadUserPreferences(); },
            refreshAccess: () => recheckAccessNow({ refresh: true }),
            i18nT, escapeHtml, trackEvent, currentLang,
            openShipById: (id) => { const ship = shipById.get(id); if (ship) openShipModal(ship); },
            removeFromHangar: (id) => setInHangar(id, false),
        });
        // 언어 변경 시 데이터 기반 About 카드(부서·핵심가치)를 다시 렌더한다.
        if (i18n && i18n.onChange) {
            // 한 단계가 실패해도 나머지 화면은 새 언어로 다시 그린다(두 언어가 섞인 화면 방지). 실패는 기록한다.
            const languageSteps = [renderCmsStatus, () => updateDocumentTitle(parseRouteFromHash().section), renderDepartments, renderCoreValues, renderPolicy, renderFaq, renderSchedule, renderTimeline, renderJoinSteps, renderJoinChecklist, renderHubFeatures, renderTradeGuide, renderLeaders, renderStreamers, renderFooterStreamers, renderPartnerFleets, renderAnnouncements, renderNoticeFilters,
                () => window.VOLT_NOTICES?.onLanguageChange?.(), refreshRenderedLazySections, refreshPlannerShipForLanguage, () => window.VOLT_UEX_PANEL?.onLanguageChange?.(), () => window.VOLT_TRADE_PLANNER?.onLanguageChange?.(),
                () => window.VOLT_MYPAGE?.onLanguageChange?.(), () => window.VOLT_AUTH_UI?.onLanguageChange?.(), applyCommunityGates];
            i18n.onChange(() => {
                languageSteps.forEach((step) => {
                    try { step(); } catch (error) { console.error('[main] language re-render step failed', error); }
                });
            });
        }
        setupDynamicStyles();
        setupSplash();
        setupRevealObserver();
        // 랜딩 리빌은 D-⑧부터 landing.js 전용 관찰자가 담당한다 (뷰포트 하단 20%
        // 진입 시 등장). 전역 revealObserver 의존이 없어져 순서 제약도 사라졌다.
        window.VOLT_LANDING?.setup?.();
        watchLandingShipCount();
        renderAll();
        setupNavLinks();
        setupMobileMenu();
        setupNoticeControls();
        setupLeadershipControls();
        setupScheduleAccordion();
        setupLogisticsCalculator();
        window.VOLT_JOURNEY?.init?.({ toast: showToast, isLoggedIn: () => (authStatus === 'ready' ? authState.loggedIn : null) });
        // 어느 화면에서든 내 함선을 바꾸면 무역플래너의 운송 함선도 따라온다. 예산 · 가격 기준이 바뀌면 후보 순서와 금액도 다시 계산한다.
        window.VOLT_JOURNEY?.context?.subscribe?.(() => { syncPlannerWithContext(true); window.VOLT_UEX_PANEL?.refreshForPlannerInputs?.(); });
        setupGalleryInteractions();
        setupModalControls();
        setupPolicyAnchors();
        setupFaqAccordion();
        setupSearch();
        setupGlobalKeyboardShortcuts();
        setupScrollEffect();
        setupScrollTop();
        // 첫 시도가 끝나면(성공·실패 모두) 로그인 확인을 시작한다 — 성공 경로의 순서는 예전과 같다.
        // 실패하면 뒤에서 백오프로 다시 받는다.
        loadToolPolicy({ afterFirstAttempt: () => setupAuthStatus() });
        const recheckAccess = () => {
            // 정책을 모르는 상태면 화면으로 돌아왔을 때 다시 받는다.
            if (toolPolicyStatus === 'error' && document.visibilityState === 'visible') loadToolPolicy();
            const section = parseRouteFromHash().section;
            const gear = !publicTools.helpers && (section === 'gear' || document.getElementById(section)?.hasAttribute('data-fleet-helper'));
            // 주기 확인은 refresh=1 없이 한다(매번 Discord 를 부르지 않는다). 역할을 새로 받은 경우는 '권한 다시 확인' 버튼이 refresh 한다.
            if (document.visibilityState === 'visible' && Date.now() - authCheckedAt > (gear ? 15000 : 60000)
                && (gear || (!publicTools.community && ['ships', 'trade-planner', 'loadout'].includes(section)))) setupAuthStatus({ background: true, automatic: true, refresh: false });
        };
        window.addEventListener('online', () => {
            if (toolPolicyStatus === 'error') loadToolPolicy();
            if (authStatus === 'error') setupAuthStatus({ background: true });
        });
        window.addEventListener('focus', recheckAccess);
        document.addEventListener('visibilitychange', recheckAccess);
        window.addEventListener('pageshow', (event) => { if (event.persisted) setupAuthStatus(); });
        window.setInterval(recheckAccess, 15000);
        setupPwaInstallPrompt();
        registerServiceWorker();
        injectStructuredData();
        const applyRouteFromLocation = () => {
            const route = parseRouteFromHash();
            showSection(route.section, false, route.anchorId);
        };
        window.addEventListener('popstate', () => { closeModal(); applyRouteFromLocation(); });
        window.addEventListener('hashchange', applyRouteFromLocation);
        const initial = getInitialRoute();
        history.replaceState({ section: initial.section }, '', initial.url);
        showSection(initial.section, false, initial.anchorId);
    }

    // D-1 방어 2단계(defense-in-depth): 개별 모듈 호출은 이미 옵셔널 체이닝으로 보호되지만,
    // 예상 밖의 예외(타이핑 실수·데이터 형태 불일치 등)가 나면 initInner()가 중간에 멈출 수 있다.
    // 그 경우 "영구 백지" 대신 복구 안내를 보인다. #loading-splash 는 이제 로딩 화면이 아니라
    // 복구 안내 상자다(index.html 은 hidden 으로 시작, CSS 는 보일 때 .startup-recovery 문구만 표시).
    // 예전 이름(forceHideSplash)은 실제 동작(보이기)과 반대라 고쳤다 — 동작은 의도대로 유지한다.
    function showStartupRecovery() {
        const splash = document.getElementById('loading-splash');
        if (splash) splash.hidden = false;
    }
    function init() {
        try {
            initInner();
        } catch (err) {
            console.error('init() 실패 — 복구 안내를 표시', err);
            showStartupRecovery();
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.VOLT_APP = { showSection, renderAll,
        // 다른 모듈(VOLT AI)이 /auth/me 를 다시 부르지 않도록 마지막 확인 결과를 읽기 전용 사본으로 준다.
        getAuth: () => ({ status: authStatus, loggedIn: authState.loggedIn, roles: [...(authState.roles || [])], communityMember: authState.communityMember === true,
            fleetMember: authState.loggedIn ? authState.fleetMember : false,
            communityTools: canUseCommunityTools() }), // wave2b:builds — 빌드 모음이 함선 이름 자료(data/loadout)를 받아도 되는지
        // wave2b:roster — 함대 보유 함선 · 작전 배치가 함선 이름을 쓰기 전에 함선DB 자료를 받게 한다(Promise<boolean>).
        loadShips: () => loadShipData() };
})();
