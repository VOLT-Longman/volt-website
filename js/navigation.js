/**
 * VOLT Navigation / Router (main.js에서 분리)
 *
 * 섹션 전환, hash 라우팅, active nav 표시(화면 + 묶음), 데스크톱 묶음 메뉴/모바일 메뉴를 담당한다.
 * main.js와는 전역 `window.VOLT_NAV`로 연결되며, main.js의 기능 함수는
 * `init(deps)`로 주입받는다: trackEvent, observeNewReveals, openNoticeFromQuery,
 * trapFocus, getFocusableElements.
 *
 * 로드 순서: 이 파일은 main.js보다 먼저 로드되어야 한다(main.js가 시작 시
 * window.VOLT_NAV를 구조분해로 참조).
 */
(function () {
    'use strict';

    let deps = {};

    const VALID_SECTIONS = ['about', 'timeline', 'leadership', 'partner-fleets', 'hub', 'streamers', 'gallery', 'join', 'mypage', 'notices', 'ships', 'loadout', 'trade-planner', 'schedule', 'policy', 'faq', 'guide', 'mining', 'hauling', 'gear', 'ai', 'comms', 'routes', 'market', 'tours', 'missions', 'fabricator', 'starmap', /* wave1:links */ 'links', /* wave2a:patch-changes */ 'patch', /* wave2b:roster */ 'fleet-ships', /* wave2b:builds */ 'builds'];
    // 도우미 도구 섹션은 주소 뒤에 화면 상태를 붙일 수 있다: #routes?from=...  (형식: docs/helper-tools.md)
    // 함선DB도 검색·필터·정렬·보기 방식·그린 척 수를 주소에 적는다: #ships?size=large&view=list (js/ships.js)
    const PARAM_SECTIONS = ['ships', 'gear', 'routes', 'market', 'tours', 'missions', 'fabricator', 'mining', 'hauling', 'starmap', 'notices', /* wave1:links */ 'links', /* wave2a:patch-changes */ 'patch', /* wave2b:builds */ 'builds', /* wave4:roster — #fleet-ships?ship= */ 'fleet-ships'];

    // 상단 묶음(함대 · 함선 · 무역 · 활동)과 그 안의 화면. 묶음에 속한 화면이 열리면 묶음 버튼도 함께 표시한다.
    const NAV_GROUPS = {
        fleet: ['about', 'notices', 'schedule', 'leadership', 'timeline', 'policy', 'partner-fleets', 'streamers', 'gallery', 'faq', /* wave1:links */ 'links', 'comms', /* wave2b:roster */ 'fleet-ships'],
        ships: ['ships', 'loadout', /* wave2b:builds */ 'builds', 'gear', /* wave2a:patch-changes */ 'patch'],
        trade: ['trade-planner', 'routes', 'market', 'tours', 'hub', 'guide'],
        work: ['missions', 'hauling', 'mining', 'fabricator']
    };

    // 메뉴에 제 줄이 없는 화면은 그 화면이 속한 메뉴 줄을 현재 위치로 표시한다(다중 경유 · 혼합 적재 = 무역 경로의 탭).
    const NAV_PARENT = { tours: 'routes' };
    function updateActiveNav(id) {
        const shown = NAV_PARENT[id] || id;
        document.querySelectorAll('.nav-links [data-section], #mobileMenu [data-section]').forEach((link) => {
            const active = link.dataset.section === shown;
            link.classList.toggle('nav-active', active);
            if (active) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        });
        for (const [group, sections] of Object.entries(NAV_GROUPS)) {
            const active = sections.includes(id);
            const toggle = document.getElementById(`nav-${group}-toggle`);
            toggle?.classList.toggle('nav-active', active);
            // 색만으로 알리지 않는다: 보조 기술에는 "현재 위치가 이 묶음 안" 임을 알린다.
            if (active) toggle?.setAttribute('aria-current', 'true');
            else toggle?.removeAttribute('aria-current');
        }
    }

    // 뒤로·앞으로 가기인지 알아 둔다 (Navigation API 가 있는 브라우저만. 없으면 예전처럼 동작한다).
    let lastNavigationType = null;
    try {
        window.navigation?.addEventListener?.('navigate', (event) => {
            // 화면이 주소만 고쳐 쓴 것(history.replaceState)은 이동이 아니다: 앞으로 가기로 함선 상세 주소에 돌아오면
            // 함선DB 가 주소를 고쳐 쓴 뒤에 hashchange 가 오는데, 그때도 '뒤로·앞으로'로 온 것임을 알아야 한다.
            if (event.navigationType === 'replace' && !event.hashChange) return;
            lastNavigationType = event.navigationType || null;
        });
    } catch (_error) { /* 지원하지 않는 브라우저 */ }

    function showSection(id, push = true, anchorId = null) {
        deps.trackEvent?.('section_view', { section: id });
        // 지연 렌더 섹션(예: 함선DB·갤러리)은 첫 진입 시 main.js가 콘텐츠를 채운다.
        deps.onSectionShow?.(id);
        // 도우미 도구 화면(js/helper-common.js)은 여기서 처음 그리고, 다시 열릴 때는 주소 값을 넘긴다.
        window.VOLT_HELPER?.onSectionShow?.(id);
        const home = document.getElementById('home');
        if (!home) return;
        // 주소 값만 바뀌고 같은 섹션이 그대로 열려 있는 경우(#missions?m=1 → #missions): 섹션을 숨겼다 다시 켜지 않는다.
        const stays = !push && id !== 'home' && Boolean(document.getElementById(id)?.classList.contains('active'));
        if (!stays) {
            document.querySelectorAll('.section').forEach((section) => { section.classList.remove('active'); });
            if (id === 'home') {
                home.style.display = 'flex';
            } else {
                home.style.display = 'none';
                activateSection(id);
            }
        }
        // 같은 섹션 안에서 뒤로·앞으로 간 것이면 맨 위로 올리지 않는다: 브라우저와 화면이 보던 자리로 돌려놓는다.
        // 화면 안의 특정 자리(#comms-usage, #policy-section-3)로 가는 길이면 맨 위로 올리지 않는다:
        // 부드러운 스크롤 두 개가 겹치면 맨 위에서 멈춰 버린다.
        if (!anchorId && !(stays && lastNavigationType === 'traverse')) {
            window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
        }
        window.VOLT_CINEMATIC?.onSectionChange?.(id);
        updateActiveNav(id);
        if (!stays) moveFocusToSection(id, anchorId);
        deps.updateDocumentTitle?.(id);
        window.VOLT_HELPER?.updateTitle?.(id);
        if (anchorId) scrollToAnchor(anchorId);
        if (push) updateHistory(id);
        // 도구 화면 머리의 "내 함선 · 예산" 단추는 보이는 화면의 것만 그린다 (js/journey.js).
        window.VOLT_JOURNEY?.refreshContext?.();
        if (id === 'notices') deps.openNoticeFromQuery?.();
    }

    // 화면이 바뀌면 초점을 새 화면의 제목으로 옮긴다: 키보드·화면 읽기 사용자가 이전 화면 자리나 바닥글에 남지 않는다.
    // 처음 열 때는 옮기지 않고 Tab 의 시작점만 문서 맨 위로 돌린다(주소에 #화면 이 있으면 브라우저가 그 화면 뒤,
    // 곧 바닥글에서 Tab 을 시작한다). 첫 화면은 히어로 제목이 h1 이므로 숨은 사이트 제목(h1)은 그때만 뺀다.
    let firstShow = true;
    function moveFocusToSection(id, anchorId = null) {
        const siteTitle = document.getElementById('site-title');
        if (siteTitle) siteTitle.hidden = id === 'home';
        if (firstShow) {
            firstShow = false;
            if (id !== 'home' && siteTitle) {
                // 브라우저가 주소의 #화면 을 처리한 뒤(load 뒤)에 돌려야 남는다. 그 사이 다른 곳에 초점이 갔으면 건드리지 않는다.
                const resetTabStart = () => window.setTimeout(() => {
                    if (siteTitle.hidden || (document.activeElement && document.activeElement !== document.body)) return;
                    siteTitle.focus({ preventScroll: true });
                    siteTitle.blur();
                }, 0);
                if (document.readyState === 'complete') resetTabStart();
                else window.addEventListener('load', resetTabStart, { once: true });
            }
            return;
        }
        // 화면 안의 특정 자리로 가는 길이면 그 자리의 제목으로 옮긴다(화면 맨 위 제목에 두면 다음 Tab 이 위로 되돌아간다).
        const visibleHeading = (root) => [...(root?.querySelectorAll('h1, h2') || [])].find((node) => node.offsetHeight);
        const heading = visibleHeading(anchorId && document.getElementById(anchorId)) || visibleHeading(document.getElementById(id));
        if (heading) heading.tabIndex = -1;
        const target = heading || document.getElementById('main-content');
        target?.focus({ preventScroll: true });
        // 주소(#화면)로 옮겨 온 경우 브라우저가 이동을 마치며 초점을 문서로 되돌린다: 그 뒤에 한 번 더 준다.
        window.setTimeout(() => {
            const lost = !document.activeElement || document.activeElement === document.body;
            if (lost && target?.offsetHeight) target.focus({ preventScroll: true });
        }, 0);
    }

    function activateSection(id) {
        const target = document.getElementById(id);
        if (!target) return;
        target.classList.add('active');
        deps.observeNewReveals?.(target);
    }

    function updateHistory(id) {
        // helper-common 이 로드되지 않아도 메뉴 이동은 동작해야 한다(D-1).
        const hash = id === 'home' ? '' : (window.VOLT_HELPER?.buildHash?.(id) ?? `#${id}`);
        if (window.location.hash === hash || (id === 'home' && window.location.hash === '#home')) return;
        history.pushState({ section: id }, '', hash || window.location.pathname);
    }

    function parseRouteFromHash() {
        const hash = window.location.hash.replace('#', '');
        const route = window.VOLT_HELPER?.parseHash();
        if (hash && !VALID_SECTIONS.includes(hash.split('?')[0]) && !document.getElementById(hash) && !/^policy-section-\d+$/.test(hash)) {
            const url = new URL(location.href);
            url.hash = '';
            history.replaceState(history.state, '', url);
            deps.showToast?.(deps.i18nT('audit.unknown'));
        }
        if (route && ['hauling', 'tours'].includes(route.section)) {
            if (/^(hauling|tours)(?:\?|$)/.test(hash)) history.replaceState(history.state, '', window.VOLT_HELPER.buildHash(route.section, route.params));
            return { section: route.section, anchorId: null };
        }
        if (hash === 'comms-usage') return { section: 'comms', anchorId: hash };
        if (hash === 'home-highlights') return { section: 'home', anchorId: hash };
        // 개인정보 안내는 정책 화면 아래쪽 칸이다(#privacy).
        if (hash === 'privacy') return { section: 'policy', anchorId: hash };
        const policyMatch = hash.match(/^policy-section-(\d+)$/);
        if (policyMatch) return { section: 'policy', anchorId: hash };
        const paramCut = hash.indexOf('?');
        if (paramCut > 0 && PARAM_SECTIONS.includes(hash.slice(0, paramCut))) return { section: hash.slice(0, paramCut), anchorId: null };
        return {
            section: VALID_SECTIONS.includes(hash) ? hash : 'home',
            anchorId: null
        };
    }

    // 주소가 한 번 바뀌어도 라우터는 두 번 불린다(popstate + hashchange): 예약한 이동은 마지막 것 하나만 남긴다.
    // 자리는 배치 기준(offsetTop)으로 잰다: 등장 효과(.reveal 의 transform)로 내려가 있는 동안 재면
    // 그만큼 더 내려가 제목이 고정 메뉴 밑에 가린다.
    let anchorFrame = 0;
    let anchorHold = null;
    function anchorTop(target) {
        let top = -(Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
        for (let node = target; node; node = node.offsetParent) top += node.offsetTop;
        return Math.max(0, top);
    }
    function releaseAnchor() {
        anchorHold?.disconnect();
        anchorHold = null;
    }
    // 그 자리에 간 뒤에 위쪽 내용이 늦게 채워지면(첫 화면의 최신 공지 등) 자리가 그만큼 밀린다:
    // 방문자가 직접 움직이거나 다른 주소로 가기 전까지는 밀린 만큼 다시 맞춘다.
    function holdAnchor(anchorId, target, top) {
        releaseAnchor();
        if (!('ResizeObserver' in window)) return;
        let held = top;
        anchorHold = new ResizeObserver(() => {
            if (window.location.hash.slice(1) !== anchorId || !target.isConnected) { releaseAnchor(); return; }
            const next = anchorTop(target);
            if (next === held) return;
            held = next;
            window.scrollTo({ top: next, behavior: 'instant' });
        });
        anchorHold.observe(document.getElementById('main-content'));
        for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(type, releaseAnchor, { once: true, passive: true });
    }
    function scrollToAnchor(anchorId) {
        window.cancelAnimationFrame(anchorFrame);
        anchorFrame = window.requestAnimationFrame(() => {
            const target = document.getElementById(anchorId);
            if (!target) return;
            const top = anchorTop(target);
            window.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
            holdAnchor(anchorId, target, top);
        });
        // 주소로 바로 연 경우 브라우저가 로딩을 마치며 그 자리로 한 번 더 옮긴다(등장 효과로 내려간 자리 기준이라
        // 제목이 메뉴 밑에 가린다): 로딩이 끝난 뒤 한 번 더 맞춘다.
        if (document.readyState !== 'complete') {
            window.addEventListener('load', () => window.setTimeout(() => {
                if (window.location.hash.slice(1) === anchorId) scrollToAnchor(anchorId);
            }, 0), { once: true });
        }
    }

    function getInitialRoute() {
        const navigation = performance.getEntriesByType('navigation')[0];
        if (navigation?.type === 'reload') {
            const route = parseRouteFromHash();
            const homeUrl = window.location.pathname + window.location.search;
            return { ...route, url: route.section === 'home' ? homeUrl : window.location.href };
        }
        const route = parseRouteFromHash();
        return { ...route, url: window.location.href };
    }

    function setupNavLinks() {
        document.querySelector('.skip-nav')?.addEventListener('click', (event) => {
            event.preventDefault();
            const main = document.getElementById('main-content');
            main?.focus({ preventScroll: true });
            main?.scrollIntoView({ block: 'start', behavior: 'instant' });
        });
        document.querySelectorAll('[data-section]').forEach((link) => {
            link.addEventListener('click', (event) => {
                if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                showSection(link.getAttribute('data-section'));
                closeNavMenus();
            });
        });
        // 화면 안의 한 탭으로 바로 가는 메뉴 링크(data-nav-tool, 예: #mining?tab=split 수익 분배)는 주소를 그대로 따라가고
        // (hashchange → 라우터), 열린 묶음 메뉴만 닫는다.
        document.querySelectorAll('.nav-panel a[data-nav-tool]').forEach((link) => {
            link.addEventListener('click', () => closeNavMenus());
        });
        setupNavGroups();
    }

    // 데스크톱 묶음 메뉴: 버튼(aria-expanded) + 링크 목록인 "펼침" 패턴이다(role=menu 를 쓰지 않는다 — 사이트 내비게이션은
    // 링크 목록이 맞고, 스크린 리더가 링크로 읽는다). 한 번에 하나만 열린다.
    //   버튼: Enter/Space/클릭 = 열고 닫기, ↓ = 열고 첫 링크로, ↑ = 열고 마지막 링크로, ←/→ = 옆 묶음 버튼으로
    //   패널: ↑/↓ = 링크 이동, Home/End = 처음/끝, Esc = 닫고 버튼으로, Tab 으로 벗어나면 닫힘
    function navGroups() {
        return [...document.querySelectorAll('.nav-links .nav-group')].map((root) => ({
            root,
            toggle: root.querySelector('.nav-group-toggle'),
            panel: root.querySelector('.nav-panel')
        })).filter((group) => group.toggle && group.panel);
    }

    const isNavGroupOpen = (group) => group.toggle.getAttribute('aria-expanded') === 'true';

    function setNavGroupState(group, isOpen) {
        group.toggle.setAttribute('aria-expanded', String(isOpen));
        group.panel.classList.toggle('active', isOpen);
        // 닫히는 모습이 남아 있는 동안(css/motion.css 120ms)에도 패널 안의 링크는 초점을 받지 않는다.
        group.panel.inert = !isOpen;
        document.body.classList.toggle('nav-menu-open', navGroups().some(isNavGroupOpen));
    }

    function closeNavMenus(except) {
        navGroups().forEach((group) => {
            if (group !== except && isNavGroupOpen(group)) setNavGroupState(group, false);
        });
    }

    function setupNavGroups() {
        const groups = navGroups();
        if (!groups.length) return;
        const open = (group) => {
            closeNavMenus(group);
            setNavGroupState(group, true);
        };
        groups.forEach((group, index) => {
            const links = () => [...group.panel.querySelectorAll('a[href]')];
            group.toggle.addEventListener('click', () => {
                if (isNavGroupOpen(group)) setNavGroupState(group, false);
                else open(group);
            });
            group.toggle.addEventListener('keydown', (event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    open(group);
                    links().at(event.key === 'ArrowDown' ? 0 : -1)?.focus();
                } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    const next = groups[(index + (event.key === 'ArrowRight' ? 1 : groups.length - 1)) % groups.length];
                    const wasOpen = isNavGroupOpen(group);
                    event.preventDefault();
                    next.toggle.focus();
                    if (wasOpen) open(next);
                }
            });
            group.panel.addEventListener('keydown', (event) => {
                const items = links();
                const at = items.indexOf(document.activeElement);
                let target = null;
                if (event.key === 'ArrowDown') target = items[(at + 1) % items.length];
                else if (event.key === 'ArrowUp') target = items[(at - 1 + items.length) % items.length];
                else if (event.key === 'Home') target = items[0];
                else if (event.key === 'End') target = items.at(-1);
                if (!target) return;
                event.preventDefault();
                target.focus();
            });
            group.root.addEventListener('keydown', (event) => {
                if (event.key !== 'Escape' || !isNavGroupOpen(group)) return;
                event.stopPropagation();
                setNavGroupState(group, false);
                group.toggle.focus();
            });
            // 키보드 초점이 묶음 밖으로 나가면 닫는다. 마우스로 다른 곳을 누른 경우는 아래 document click 이 처리한다.
            group.root.addEventListener('focusout', (event) => {
                if (isNavGroupOpen(group) && event.relatedTarget && !group.root.contains(event.relatedTarget)) setNavGroupState(group, false);
            });
        });
        document.addEventListener('click', (event) => {
            if (!event.target.closest?.('.nav-links .nav-group')) closeNavMenus();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeNavMenus();
        });
    }

    function setupMobileMenu() {
        const menu = document.getElementById('mobileMenu');
        const openButton = document.getElementById('hamburger');
        const closeButtons = menu ? [...menu.querySelectorAll('#mobileMenuClose, [data-mobile-menu-close]')] : [];
        if (!menu || !openButton || closeButtons.length === 0) return;
        const open = () => setMobileMenuState(menu, openButton, true);
        const close = () => setMobileMenuState(menu, openButton, false);
        openButton.addEventListener('click', open);
        closeButtons.forEach((button) => { button.addEventListener('click', close); });
        menu.addEventListener('click', (event) => {
            if (event.target === menu) close();
        });
        menu.addEventListener('click', (event) => {
            // 언어(KO · EN)를 고르면 메뉴를 닫는다: 바뀐 화면이 바로 보인다. 언어 자체는 js/i18n.js 가 먼저 바꾼다.
            if (event.target.closest('[data-set-lang]')) { close(); return; }
            const link = event.target.closest('a');
            if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            close();
            const section = document.getElementById(link.dataset.section);
            const heading = section && [...section.querySelectorAll('h1, h2')].find(node => node.offsetHeight);
            if (heading) {
                heading.tabIndex = -1;
                heading.focus({ preventScroll: true });
            }
        });
        document.addEventListener('keydown', (event) => {
            if (!menu.classList.contains('active')) return;
            if (event.key === 'Escape') close();
            if (event.key === 'Tab') deps.trapFocus?.(menu, event);
        });
    }

    let mobileMenuToken = null;
    function setMobileMenuState(menu, button, isOpen) {
        if (isOpen) closeNavMenus();
        // 뒤로 가기는 화면을 떠나기 전에 메뉴부터 닫는다(js/helper-common.js overlay).
        if (isOpen && !mobileMenuToken) mobileMenuToken = window.VOLT_HELPER?.overlay?.(() => setMobileMenuState(menu, button, false)) || null;
        if (!isOpen) { mobileMenuToken?.done(); mobileMenuToken = null; }
        menu.inert = !isOpen;
        if (isOpen) { menu.removeAttribute('aria-hidden'); menu.setAttribute('aria-modal', 'true'); }
        else { menu.setAttribute('aria-hidden', 'true'); menu.removeAttribute('aria-modal'); }
        menu.classList.toggle('active', isOpen);
        button.setAttribute('aria-expanded', String(isOpen));
        document.body.style.overflow = isOpen ? 'hidden' : '';
        if (isOpen) {
            menu.dataset.returnFocusId = document.activeElement?.id || '';
            menu.scrollTop = 0;
            menu.querySelector('.mobile-menu-scroll')?.scrollTo({ top: 0 });
            // 처음 초점은 닫기 단추(머리줄에서 언어 전환 다음에 놓인다).
            const first = menu.querySelector('#mobileMenuClose') || deps.getFocusableElements?.(menu)[0];
            first?.focus();
            // 닫힌 메뉴는 visibility: hidden 이다(css/styles.css .mobile-menu). 안쪽 단추가 그 값을 자기 transition 으로
            // 한 박자 늦게 따라오면(움직임 줄이기의 0.01ms 전환 포함) 첫 focus 가 버려지므로, 이어지는 프레임에 다시 옮긴다(최대 4번).
            if (first && document.activeElement !== first) {
                let tries = 4;
                const retry = () => {
                    if (!menu.classList.contains('active') || menu.contains(document.activeElement)) return;
                    first.focus();
                    tries -= 1;
                    if (document.activeElement !== first && tries > 0) window.requestAnimationFrame(retry);
                };
                window.requestAnimationFrame(retry);
            }
        } else {
            const returnTarget = menu.dataset.returnFocusId ? document.getElementById(menu.dataset.returnFocusId) : button;
            returnTarget?.focus();
        }
    }

    function init(injected) {
        deps = injected || {};
    }

    window.VOLT_NAV = {
        init,
        showSection,
        parseRouteFromHash,
        getInitialRoute,
        updateActiveNav,
        setupNavLinks,
        setupMobileMenu,
        setMobileMenuState,
        closeNavMenus,
        // 예전 이름: main.js · search-modal.js 가 쓴다. 지금은 열린 묶음 메뉴를 모두 닫는다.
        closeMoreMenu: () => closeNavMenus(),
        closeTradeMenu: () => closeNavMenus()
    };
})();
