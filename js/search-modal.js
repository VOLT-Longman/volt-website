/**
 * VOLT 전역 검색 모달 — main.js에서 분리.
 *
 * 전 섹션 콘텐츠/로컬라이즈를 색인해 오버레이에서 검색하고 결과로 이동한다.
 * 데이터·내비게이션·함선 헬퍼는 main.js에서 init(deps)로 주입한다.
 * 로드 순서: ships.js 다음, main.js 이전.
 */
(function () {
    'use strict';

    let searchIndexCache = null;
    let lastSearchTrigger = null;

    // main.js 주입 의존성(이름 동일 → 이동 코드 무수정).
    let data, localization, escapeHtml, i18nT, trackEvent, getShipById, getShipSearchEntries,
        resetShipState, openShipModal, whenShipsReady, showSection, closeMoreMenu, closeTradeMenu, setMobileMenuState, onOpen, openCommodity;

    function init(deps) {
        ({
            data, localization, escapeHtml, i18nT, trackEvent, getShipById, getShipSearchEntries,
            resetShipState, openShipModal, whenShipsReady, showSection, closeMoreMenu, closeTradeMenu, setMobileMenuState, onOpen, openCommodity,
        } = deps || {});
    }

    function t(key, fallback) {
        return i18nT ? i18nT(key, fallback) : (fallback || key);
    }

    function invalidateSearchCache() {
        searchIndexCache = null;
        const input = document.querySelector('#search-overlay.active #global-search-input');
        if (input) renderSearchResults(input.value);
    }
    function setupSearch() {
        const overlay = document.getElementById('search-overlay');
        const desktopButton = document.getElementById('search-toggle');
        const mobileButton = document.getElementById('mobile-search-toggle');
        const closeButton = document.getElementById('search-close');
        const input = document.getElementById('global-search-input');
        if (!overlay || !desktopButton || !mobileButton || !closeButton || !input) return;
        desktopButton.addEventListener('click', () => openSearch(overlay, input, desktopButton));
        const headerButton = document.getElementById('header-search-toggle');
        headerButton?.addEventListener('click', () => openSearch(overlay, input, headerButton));
        mobileButton.addEventListener('click', () => openSearch(overlay, input, mobileButton));
        closeButton.addEventListener('click', () => closeSearch(overlay, input));
        overlay.addEventListener('click', (event) => { if (event.target === overlay) closeSearch(overlay, input); });
        input.addEventListener('input', () => renderSearchResults(input.value));
        input.addEventListener('keydown', event => {
            if (event.isComposing || event.keyCode === 229) return;
            const first = overlay.querySelector('.search-result');
            if (!first) return;
            if (event.key === 'Enter') {
                event.preventDefault();
                first.click();
            } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                first.focus();
            }
        });
        // 결과 목록 안에서 ↑/↓ 로 이동한다(첫 결과에서 멈추지 않게). 첫 결과에서 ↑ 는 검색칸으로 돌아간다.
        document.getElementById('search-results')?.addEventListener('keydown', (event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const items = [...overlay.querySelectorAll('.search-result')];
            const current = items.indexOf(document.activeElement);
            if (current < 0) return;
            event.preventDefault();
            const next = current + (event.key === 'ArrowDown' ? 1 : -1);
            if (next < 0) input.focus();
            else items[Math.min(next, items.length - 1)].focus();
        });
        // 언어를 바꾸면 색인(제목·요약)을 새 언어로 다시 만든다.
        window.VOLT_I18N?.onChange?.(() => invalidateSearchCache());
        document.getElementById('search-more')?.addEventListener('click', () => {
            const shown = overlay.querySelectorAll('.search-result').length;
            renderSearchResults(input.value, shown + 12);
            overlay.querySelectorAll('.search-result')[shown]?.focus();
        });
        openSearchFromQuery(overlay, input);
    }

    function openSearchFromQuery(overlay, input) {
        const query = new URLSearchParams(window.location.search).get('search')?.trim();
        if (!query) return;
        openSearch(overlay, input);
        input.value = query;
        renderSearchResults(query);
    }

    function openSearch(overlay, input, trigger = document.activeElement) {
        if (!overlay || !input) return;
        lastSearchTrigger = trigger instanceof HTMLElement ? trigger : null;
        // 처음 열 때 검색할 자료(CMS 전체·함선)를 받는다. 도착하면 invalidateSearchCache 가 열린 결과를 다시 그린다.
        onOpen?.();
        closeMoreMenu();
        closeTradeMenu();
        const mobileMenu = document.getElementById('mobileMenu');
        const hamburger = document.getElementById('hamburger');
        if (mobileMenu && hamburger && mobileMenu.classList.contains('active')) {
            // 검색을 열면 모바일 메뉴는 숨겨진다. 닫을 때는 화면에 남는 버튼으로 돌아간다.
            lastSearchTrigger = hamburger;
            setMobileMenuState(mobileMenu, hamburger, false);
        }
        overlay.inert = false;
        overlay.classList.add('active');
        overlay.setAttribute('aria-hidden', 'false');
        // 뒤로 가기는 화면을 떠나기 전에 검색 창부터 닫는다.
        if (!searchToken) searchToken = window.VOLT_HELPER?.overlay?.(() => closeSearch(overlay, input)) || null;
        document.body.style.overflow = 'hidden';
        input.value = '';
        renderSearchResults('');
        input.focus();
    }

    let searchToken = null;
    // css/motion.css 의 .search-overlay 닫힘 130ms. 움직임 줄이기 설정이거나 닫힘 모션을 모르는 브라우저에서는 바로 끝난다.
    const SEARCH_EXIT_MS = 130;
    const searchExitAnimates = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        && Boolean(window.CSS?.supports?.('transition-behavior', 'allow-discrete'));
    function closeSearch(overlay, input) {
        if (!overlay || !input) return;
        searchToken?.done();
        searchToken = null;
        overlay.classList.remove('active');
        overlay.setAttribute('aria-hidden', 'true');
        // 닫히는 모습이 남아 있는 동안(css/motion.css 130ms)에도 검색 창은 초점 · 누름을 받지 않는다.
        overlay.inert = true;
        document.body.style.overflow = '';
        // 닫히는 모습이 남아 있는 동안에는 검색어를 그대로 둔다(결과 목록 위에 빈 입력 칸이 보이지 않게). 사라진 뒤에 비운다.
        if (searchExitAnimates()) window.setTimeout(() => { if (!overlay.classList.contains('active')) input.value = ''; }, SEARCH_EXIT_MS + 40);
        else input.value = '';
        if (lastSearchTrigger?.isConnected) lastSearchTrigger.focus({ preventScroll: true });
        lastSearchTrigger = null;
        const url = new URL(window.location.href);
        if (url.searchParams.has('search')) {
            url.searchParams.delete('search');
            history.replaceState(history.state, '', url);
        }
    }

    function localized(item, field) {
        const en = window.VOLT_I18N?.getLang?.() === 'en';
        return en ? (item[field + 'En'] || item[field + '_en'] || item[field] || '') : (item[field] || '');
    }

    // 화면 제목은 메뉴 이름 하나로 통일했다. 예전의 긴 이름으로 검색해도 같은 화면이 나오게 하는 검색용 낱말(화면에 보이지 않는다).
    const SECTION_ALIASES = Object.freeze({
        missions: '임무찾기|missionfinder', mining: '채광안내|miningguide',
        // wave1:payout — 채광 화면의 "수익 분배" 탭은 메뉴의 바로가기(data-nav-tool="payout")로 따로 나온다: 고르면 그 탭이 바로 열린다.
        // (예전 이름 "수익 나누기"도 찾는다)
        payout: '수익분배|수익나누기|이익나누기|정산|분배|payout|payoutsplit|splitthepayout',
        faq: '자주묻는질문|frequentlyaskedquestions', notices: '공지사항', policy: '운영정책|operatingpolicy',
        schedule: '작전일정|operationsschedule', join: '함대가입|jointhefleet',
        // wave1:links — 화면 이름이 아닌 낱말(사이트 이름 · CCU · 후원)로 찾아도 "공식·외부 도구"가 나온다.
        links: '외부도구|외부사이트|추천도구|공식링크|서버상태|패치노트|로드맵|버그신고|격납고|후원|업그레이드|ccu|rsistatus|devtracker|roadmap|issuecouncil|patchnotes|spectrum|hangarlink|hangar.link|ccugame|adimaps|내부지도|lootverse|stylecitizen|uex|wiki|위키|spviewer|sc-cargo.space|sccargo|scmdb|scminer|sctradetools|externaltools|pledge|조직페이지|orgpage',
        // wave1:gate — 1차 기능(순위·크기 비교, 적재 검토, 연료 가격, 획득 경로)을 그 기능 이름으로 찾아도 화면이 나온다. 예전 이름(들어가나?, 구하는 방법 등)도 숨은 검색어로 남긴다.
        ships: '함선데이터베이스|shipdatabase|순위|랭킹|함선순위|표로비교|크기비교|ranking|shipranking|comparetable|sizecomparison',
        market: '적재검토|화물선선택|들어가나|화물칸|화물선고르기|상자|cargofitcheck|willitfit|cargofit|cargohold',
        routes: '연료|연료가격|수소|퀀텀연료|관할|단일왕복|다중경유|혼합적재|한번왕복|여러곳돌기|섞어싣기|fuel|fuelprices|jurisdiction|multistop|mixedload',
        // wave2a:loot — 전리품 획득처는 개인 장비 · 로드아웃 부품 상세의 "획득 경로" 안에 있다(예전 말 "어디서 나오나"도 찾는다).
        loadout: '획득경로|사용처|구하는방법|어디에쓰이나|구하는곳|howtoobtain|howtoget|usedby|전리품|전리품획득처|어디서나오나|loot|lootsources',
        gear: '획득경로|사용처|구하는방법|어디에쓰이나|howtoobtain|howtoget|usedby|전리품|전리품획득처|어디서나오나|파밍|loot|lootsources|wheretofind',
        // wave2a:patch-changes — 패치 · 업데이트 · 변경 내역 같은 낱말로 찾아도 "패치 변경 사항"이 나온다.
        patch: '패치|패치변경|패치변경사항|변경사항|변경내역|업데이트|빌드|버전|너프|버프|patch|patchchanges|changes|changelog|update|build|nerf|buff',
        builds: '빌드모음|공개빌드|추천빌드|운영진추천|임원진추천|로드아웃공유|buildgallery|sharedbuilds|staffpicks', // wave2b:builds
    });
    function menuShortcuts() {
        const featured = ['routes', 'market', 'missions', 'mining', 'fabricator', 'starmap'];
        // 모바일 메뉴는 모든 화면을 이름 그대로 한 번씩 담고 있다.
        // 화면 안의 한 탭으로 가는 메뉴 링크(data-nav-tool, 예: 수익 분배 #mining?tab=split)는 그 주소를 그대로 연다.
        const links = document.querySelectorAll('#mobileMenu .mobile-menu-scroll a[href^="#"]:is([data-section], [data-nav-tool])');
        const shortcuts = Array.from(links, link => {
            const tool = link.dataset.navTool || '';
            const hash = tool ? link.getAttribute('href') : '';
            const section = link.dataset.section || hash.slice(1).split('?')[0];
            const title = link.textContent.trim();
            const featuredIndex = tool ? -1 : featured.indexOf(section);
            const body = featuredIndex >= 0 ? t(section + '.subtitle') : (tool ? t('nav.desc.' + tool, '') : '');
            const item = makeSearchItem('search.shortcut', section, title, body);
            return { ...item, hash, menuName: (title + '|' + (SECTION_ALIASES[tool || section] || '')).toLowerCase().replace(/\s+/g, ''), featuredIndex };
        });
        return shortcuts;
    }

    function buildSearchIndex() {
        if (searchIndexCache) return searchIndexCache;
        const result = [
            ...menuShortcuts(),
            ...data.announcements.map((item) => makeSearchItem('search.type.notices', 'notices', localized(item, 'title'), localized(item, 'content'), item.id)),
            // ON에서는 메인 함선DB와 같은 공개 집합(게임 파일 기준 함선 + RSI 공식 미출시 함선)만 색인한다.
            ...shipSearchEntries().map(({ ship, title, body, summary }) => makeSearchItem('search.type.ships', 'ships', title, body, ship.id, summary)),
            ...data.faq.map((item, index) => makeSearchItem('search.type.faq', 'faq', localized(item, 'q'), localized(item, 'a'), String(index))),
            ...data.timeline.map((item) => makeSearchItem('search.type.timeline', 'timeline', localized(item, 'title'), localized(item, 'description'))),
            ...data.leadership.map((item) => makeSearchItem('search.type.leadership', 'leadership', localized(item, 'name'), `${localized(item, 'role')} ${localized(item, 'description')}`)),
            ...(Array.isArray(data.partnerFleets) ? data.partnerFleets.map((item) => makeSearchItem('search.type.partnerFleets', 'partner-fleets', localized(item, 'name'), `${localized(item, 'region') || ''} ${localized(item, 'game') || ''} ${localized(item, 'focus') || ''} ${localized(item, 'description') || ''}`)) : []),
            ...data.departments.map((item) => makeSearchItem('search.type.about', 'about', localized(item, 'name'), localized(item, 'description'))),
            ...data.coreValues.map((item) => makeSearchItem('search.type.values', 'about', localized(item, 'title'), localized(item, 'description'))),
            ...data.calendar.map((item) => makeSearchItem('search.type.schedule', 'schedule', localized(item, 'title'), localized(item, 'description'), String(item.id || item.title || '').trim().replace(/\s+/g, '-'))),
            ...data.tradeGuide.map((item) => makeSearchItem('search.type.guide', 'guide', localized(item, 'title'), [localized(item, 'content'), ...localized(item, 'steps')].join(' '))),
            ...data.joinSteps.map((item) => makeSearchItem('search.type.join', 'join', localized(item, 'title'), localized(item, 'description'))),
            ...data.gallery.map((item) => makeSearchItem('search.type.gallery', 'gallery', localized(item, 'title'), localized(item, 'description'))),
            ...data.policy.sections.map((item, index) => makeSearchItem('search.type.policy', 'policy', localized(item, 'title'), item.items.map((policyItem) => localized(policyItem, 'text')).join(' '), String(index + 1))),
            ...getLocalizationSearchItems()
        ];
        searchIndexCache = result;
        return searchIndexCache;
    }
    // 함선 검색 대상은 공개 ShipDB(canonical 219 + RSI 공식 30)뿐이다. main.js가 목록을 소유한다.
    function shipSearchEntries() {
        return typeof getShipSearchEntries === 'function' ? getShipSearchEntries() : [];
    }

    // 색인 키("agricium_ore", "agriculturalGoods")를 읽을 수 있는 이름("Agricium Ore")으로 바꾼다.
    function readableKey(key) {
        return String(key || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()
            .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    }

    function getLocalizationSearchItems() {
        const en = window.VOLT_I18N?.getLang?.() === 'en';
        const commodities = Object.entries(localization.commodities || {}).map(([name, value]) => {
            const korean = typeof value === 'string' ? value : value.ko || '';
            const description = typeof value === 'string' ? '' : value.desc || '';
            const readable = readableKey(name);
            const title = en ? readable : korean || readable;
            const summary = en ? '' : [korean ? readable : '', description].filter(Boolean).join(' · ');
            // itemId = 상품의 영문 이름: 고르면 무역플래너가 그 상품을 골라 연다(selectSearchResult).
            return makeSearchItem('search.type.commodity', 'trade-planner', title, [name, readable, korean, description].filter(Boolean).join(' '), readable, summary);
        });
        // 장소 이름은 고유명사라 원문을 제목으로 둔다. 영어 화면에는 한글 병기를 요약에 보이지 않는다.
        const locations = Object.entries(localization.locations || {}).map(([name, value]) => makeSearchItem('search.type.location', 'trade-planner', name, String(value), '', en ? '' : String(value)));
        const terminals = Object.entries(localization.terminals || {}).map(([name, value]) => makeSearchItem('search.type.terminal', 'trade-planner', name, String(value), '', en ? '' : String(value)));
        const glossary = Object.entries(localization.glossary || {}).map(([term, label]) => makeSearchItem('search.type.glossary', 'guide', term, String(label)));
        return [...commodities, ...locations, ...terminals, ...glossary];
    }

    // body 는 검색 색인(소문자·KO+EN 혼합일 수 있음), summary 는 결과에 보여 줄 문구. 없으면 body 를 보여 준다.
    function makeSearchItem(typeKey, section, title, body, itemId = '', summary = body) {
        return { typeKey, section, title, body, itemId, summary, haystack: `${title} ${body}`.toLowerCase() };
    }

    // 본문 전체는 색인에 남기고, 결과에는 검색어 주변의 짧은 문맥만 보여 준다.
    function searchExcerpt(body, query) {
        const text = String(body || '').replace(/\s+/g, ' ').trim();
        const limit = 160;
        if (text.length <= limit) return text;
        const match = query ? text.toLowerCase().indexOf(query.replace(/\s+/g, ' ')) : -1;
        const start = Math.min(Math.max(0, match - 32), text.length - limit);
        const end = start + limit;
        return `${start ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
    }

    function renderSearchResults(query, limit = 12) {
        const container = document.getElementById('search-results');
        if (!container) return;
        const normalized = query.trim().toLowerCase();
        const index = buildSearchIndex();
        const compact = normalized.replace(/\s+/g, '');
        const shortcuts = index.filter(item => item.menuName && (normalized
            ? item.menuName.includes(compact) || item.haystack.includes(normalized)
            : item.featuredIndex >= 0));
        if (!normalized) shortcuts.sort((a, b) => a.featuredIndex - b.featuredIndex);
        // 빈 검색칸에는 자주 쓰는 화면만 보인다(색인 앞쪽 공지를 추천처럼 늘어놓지 않는다).
        // 검색어가 있으면 제목이 맞는 것부터 놓는다: 같은 이름 → 이름이 그 말로 시작 → 이름에 들어 있음
        // → 보이는 설명의 앞머리(함선이면 제조사 · 역할) → 설명 뒤쪽 → 화면에 보이지 않는 색인 글.
        const rank = (item) => {
            const title = String(item.title).toLowerCase();
            if (title === normalized) return 0;
            if (title.startsWith(normalized)) return 1;
            if (title.includes(normalized)) return 2;
            const at = String(item.summary).toLowerCase().indexOf(normalized);
            if (at < 0) return 5;
            return at < 60 ? 3 : 4;
        };
        const matches = !normalized ? [] : index.filter(item => !item.menuName && item.haystack.includes(normalized))
            .map(item => ({ item, rank: rank(item) })).sort((a, b) => a.rank - b.rank).map(entry => entry.item);
        const all = [...shortcuts, ...matches];
        const results = all.slice(0, limit);
        document.getElementById('search-count').textContent = !normalized ? '' : t('audit.count').replace('{total}', all.length).replace('{shown}', results.length);
        document.getElementById('search-more').hidden = !normalized || results.length === all.length;
        if (results.length === 0) {
            // 이 검색은 메뉴 · 공지 · 함선 · FAQ 를 찾는다. 장소와 임무는 그 화면의 검색으로 이어 준다(임무는 검색어도 넘긴다).
            const shown = query.trim().slice(0, 40);
            const elsewhere = normalized ? [
                [window.VOLT_HELPER?.buildHash?.('missions', { q: query.trim().slice(0, 80) }) || '#missions', t('search.inMissions', '임무에서 ‘{q}’ 검색').replace('{q}', shown)],
                ['#starmap', t('search.inStarmap', '성계지도에서 장소 찾기')],
            ] : [];
            container.innerHTML = `<div class="search-empty">${escapeHtml(t('search.empty', '검색 결과가 없습니다.'))}</div>${elsewhere.length ? `<p class="search-elsewhere">${escapeHtml(t('search.elsewhere', '장소와 임무는 이 검색에 들어 있지 않습니다. 아래 화면에서 찾아보세요.'))}</p>` : ''}${elsewhere.map(([hash, label]) => `
            <button class="search-result" type="button" data-search-go="${escapeHtml(hash)}">
                <span class="search-result-type">${escapeHtml(t('search.shortcut', '바로가기'))}</span>
                <span class="search-result-title">${escapeHtml(label)}</span>
            </button>`).join('')}`;
            container.querySelectorAll('[data-search-go]').forEach((button) => {
                button.addEventListener('click', () => {
                    closeSearch(document.getElementById('search-overlay'), document.getElementById('global-search-input'));
                    window.location.hash = button.getAttribute('data-search-go');
                });
            });
            return;
        }
        container.innerHTML = results.map((item) => `
            <button class="search-result" type="button" data-search-section="${escapeHtml(item.section)}" data-search-item-id="${escapeHtml(item.itemId)}"${item.hash ? ` data-search-hash="${escapeHtml(item.hash)}"` : ''}>
                <span class="search-result-type">${escapeHtml(t(item.typeKey, item.typeKey))}</span>
                <span class="search-result-title">${escapeHtml(item.title)}</span>
                <span class="search-result-summary">${escapeHtml(searchExcerpt(item.summary, normalized))}</span>
            </button>`).join('');
        container.querySelectorAll('[data-search-section]').forEach((button) => {
            button.addEventListener('click', () => selectSearchResult(button.getAttribute('data-search-section'), button.getAttribute('data-search-item-id'), button.getAttribute('data-search-hash')));
        });
    }

    function selectSearchResult(section, itemId = '', hash = '') {
        const overlay = document.getElementById('search-overlay');
        const input = document.getElementById('global-search-input');
        if (overlay && input) closeSearch(overlay, input);
        trackEvent('search_result_select', { section, itemId });
        // 화면 안의 한 탭(예: 채광 › 수익 분배)으로 가는 바로가기: 그 주소를 연다(hashchange → 라우터 → 그 탭).
        if (hash) {
            window.location.hash = hash;
            return;
        }
        if (section === 'ships' && itemId) resetShipState();
        showSection(section);
        if (section === 'ships' && itemId) focusShipResult(itemId);
        if (itemId && ['faq', 'policy', 'schedule'].includes(section)) {
            let target;
            if (section === 'faq') target = document.getElementById('faq-q-' + itemId);
            if (section === 'policy') target = document.querySelector('#policy-section-' + CSS.escape(itemId) + ' .policy-anchor-copy');
            if (section === 'schedule') target = document.querySelector('[data-schedule-event-id="' + CSS.escape(itemId) + '"] .schedule-item-toggle');
            if (target?.getAttribute('aria-expanded') === 'false') target.click();
            target?.focus({ preventScroll: true });
            target?.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
        if (section === 'trade-planner' && itemId) openCommodity?.(itemId);
        if (section === 'notices' && itemId) {
            const notice = window.VOLT_NOTICES?.findAnnouncement(itemId);
            if (notice) window.VOLT_NOTICES.openNoticeModal(notice);
        }
    }

    function focusShipResult(shipId) {
        const ship = getShipById(shipId);
        if (!ship) return;
        // 함선DB 파일을 처음 받는 중이면 목록이 그려진 뒤에 카드로 옮긴다(이미 받았으면 바로).
        (whenShipsReady || ((use) => use()))(() => {
            const card = document.querySelector(`[data-ship-id="${CSS.escape(shipId)}"]`);
            card?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
        });
        openShipModal(ship);
    }

    window.VOLT_SEARCH = { init, setup: setupSearch, invalidateCache: invalidateSearchCache };
})();
