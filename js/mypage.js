/**
 * VOLT 마이페이지 렌더 계층.
 *
 * main.js의 인증/선호도 fetch 흐름에서 조립한 state를 받아 마이페이지 카드
 * (프로필·격납고·무역플래너·참가 일정)를 렌더한다. 인증 세션 검증·상태 저장은
 * main.js에 남기고, 이 모듈은 렌더/상태 문구/격납고/RSVP 표시 책임만 갖는다.
 * 공용 유틸(i18n·escapeHtml·토스트·트래킹)과 격납고 제거/함선 상세 콜백은
 * main.js에서 init(deps)로 주입한다. 전역을 직접 뒤지지 않는다.
 *
 * 로드 순서: main.js보다 먼저 로드되어야 한다(window.VOLT_MYPAGE 노출).
 */
(function () {
    'use strict';

    let i18nT, escapeHtml, trackEvent, openShipById, removeFromHangar, currentLang, retryPreferences, refreshAccess;
    // 함대 Discord 초대 주소(커뮤니티 멤버 전용 안내 js/community-access.js 와 같은 주소).
    const FLEET_DISCORD_URL = 'https://discord.gg/voltstarcitizen';
    // 격납고는 기본 12척만 보여 주고, 더 있으면 '전체 보기'로 펼친다.
    const HANGAR_PREVIEW_COUNT = 12;
    let hangarExpanded = false;
    let lastState = null;
    let boundContainer = null;

    // RSVP 원본 상태(백엔드 저장값, 한국어) → i18n 키 매핑. 미지의 값은 원문 유지.
    const RSVP_STATUS_KEYS = {
        참가: 'mypage.rsvpStatusGoing',
        대기: 'mypage.rsvpStatusMaybe',
        불참: 'mypage.rsvpStatusNo',
    };

    function init(options) {
        const deps = options || {};
        i18nT = deps.i18nT;
        escapeHtml = deps.escapeHtml;
        trackEvent = deps.trackEvent;
        openShipById = deps.openShipById;
        removeFromHangar = deps.removeFromHangar;
        currentLang = deps.currentLang;
        retryPreferences = deps.retryPreferences;
        refreshAccess = deps.refreshAccess;
    }

    function t(key, fallback) {
        return i18nT ? i18nT(key, fallback) : fallback || key;
    }

    function statusLabel(status) {
        const key = RSVP_STATUS_KEYS[String(status || '').trim()];
        return key ? t(key) : String(status || '');
    }

    // 공개 일정과 같은 규칙: 영어 화면이고 영문 값이 있으면 영문, 아니면 한국어 원문.
    function localized(item, field) {
        const en = item[`${field}En`] || item[`${field}_en`];
        const lang = typeof currentLang === 'function' ? currentLang() : 'ko';
        return lang === 'en' && en ? en : item[field];
    }

    // main.js에서 조립한 state(loggedIn/profile/hangarShips/planner)를 받아 렌더한다.
    function renderMyPage(state) {
        const container = document.getElementById('mypage-content');
        if (!container) return;
        lastState = state || { loggedIn: false };
        bindContainer(container);

        if (!lastState.loggedIn) {
            container.innerHTML = renderLoginRequired();
            return;
        }
        container.innerHTML = `${lastState.preferencesLoadError ? `<div class="mypage-card" role="status"><p>${escapeHtml(t('mypage.preferencesLoadFailed'))}</p><button type="button" class="btn btn-secondary" data-mypage-preferences-retry>${escapeHtml(t('mypage.preferencesRetry'))}</button></div>` : ''}<div class="mypage-grid">
            ${renderProfileCard(lastState.profile || {})}
            <article class="mypage-card"><h3>${escapeHtml(t('mypage.hangarTitle'))}</h3>${renderHangar(lastState.hangarShips || [], lastState.profile?.roleMissing === true)}</article>
            <article class="mypage-card"><h3>${escapeHtml(t('mypage.plannerTitle'))}</h3>${renderPlanner(lastState.planner)}</article>
            <article class="mypage-card"><h3>${escapeHtml(t('mypage.rsvpTitle'))}</h3><ul class="mypage-list" id="mypage-rsvp-list"><li>${escapeHtml(t('mypage.loading'))}</li></ul></article>
        </div>`;
        // 화물량 입력처럼 마이페이지가 안 보일 때의 재렌더는 서버에 다시 묻지 않는다(2-3 P2).
        // 받아 둔 목록이 있으면 그것을 쓰고, 화면이 보일 때만(또는 목록이 없을 때 보이는 경우) 새로 받는다.
        const cached = cachedRsvps();
        if (cached) renderRsvpItems(cached.items);
        if (isShown() && !cached) loadMyRsvps();
    }

    const RSVP_FRESH_MS = 60000;
    let rsvpCache = null; // { account, items, at }
    let rsvpRequest = null; // { account, promise }

    function isShown() {
        return Boolean(document.getElementById('mypage')?.classList.contains('active'));
    }

    function cachedRsvps() {
        return rsvpCache && lastState?.loggedIn && rsvpCache.account === (lastState.account || '') ? rsvpCache : null;
    }

    // 일정 화면과 같은 규칙(js/schedule.js)으로 날짜·시작 시각을 적는다. 시작 시각이 없으면 예전과 같은 글이다.
    function rsvpDateText(item) {
        const when = window.VOLT_SCHEDULE?.describeEventDate?.(item);
        if (!when) return localized(item, 'dateLabel');
        return when.note ? `${when.text} (${when.note})` : when.text;
    }

    function renderRsvpItems(items) {
        const list = document.getElementById('mypage-rsvp-list');
        if (!list) return;
        list.innerHTML = items.length
            ? items.map((item) => `<li><strong>${escapeHtml(localized(item, 'title'))}</strong><span>${escapeHtml(statusLabel(item.status))} · ${escapeHtml(rsvpDateText(item) || t('mypage.rsvpNoDate'))}</span></li>`).join('')
            : `<li class="mypage-empty"><strong>${escapeHtml(t('mypage.rsvpEmptyTitle'))}</strong><p>${escapeHtml(t('mypage.rsvpEmptyBody'))}</p></li>`;
    }

    // 마이페이지가 화면에 나올 때 main.js가 부른다. 오래된 목록만 새로 받는다.
    function onShow() {
        if (!lastState?.loggedIn) return;
        const cached = cachedRsvps();
        if (!cached || Date.now() - cached.at > RSVP_FRESH_MS) loadMyRsvps();
    }

    // 일정에서 참가 여부를 바꾸면 다음 표시 때 새로 받는다.
    function invalidateRsvps() {
        rsvpCache = null;
    }

    function renderLoginRequired() {
        return `<div class="mypage-card">
            <h3>${escapeHtml(t('mypage.loginRequiredTitle'))}</h3>
            <p>${escapeHtml(t('mypage.loginRequiredBody'))}</p>
            <a class="btn btn-primary" href="/auth/discord/login">${escapeHtml(t('mypage.loginButton'))}</a>
        </div>`;
    }

    function renderProfileCard(profile) {
        const statusValue = profile.isMember ? t('mypage.statusMember') : t('mypage.statusGuest');
        return `<article class="mypage-card"><h3>${escapeHtml(t('mypage.profileTitle'))}</h3>
            <dl class="mypage-profile">
                <dt>${escapeHtml(t('mypage.discordLabel'))}</dt><dd>${escapeHtml(profile.displayName || '')}</dd>
                <dt>${escapeHtml(t('mypage.roleLabel'))}</dt><dd>${escapeHtml(profile.roleLabel || '')}</dd>
                <dt>${escapeHtml(t('mypage.memberStatusLabel'))}</dt><dd>${escapeHtml(statusValue)}</dd>
            </dl>${profile.roleMissing ? renderRoleMissingNotice() : ''}
        </article>`;
    }

    // 로그인은 됐지만 함대 역할이 없는 계정: 무엇이 문제인지와 다음 할 일(역할 받기 → 권한 다시 확인)을 알려 준다.
    function renderRoleMissingNotice() {
        return `<div class="mypage-role-notice" role="status">
                <p>${escapeHtml(t('mypage.roleMissing'))}</p>
                <div class="mypage-role-actions">
                    <a class="btn btn-primary" href="${FLEET_DISCORD_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('community.join'))}</a>
                    <button type="button" class="btn btn-secondary" data-mypage-refresh-access>${escapeHtml(t('community.refresh'))}</button>
                </div>
            </div>`;
    }

    function renderHangar(ships, roleMissing) {
        if (!ships.length) {
            // 역할이 없으면 함선DB(커뮤니티 멤버 전용)를 열 수 없으므로 그쪽으로 보내지 않는다.
            return `<div class="mypage-empty">
                <strong>${escapeHtml(t('mypage.hangarEmptyTitle'))}</strong>
                <p>${escapeHtml(t(roleMissing ? 'mypage.hangarEmptyRoleMissing' : 'mypage.hangarEmptyBody'))}</p>
            </div>`;
        }
        const removeLabel = t('mypage.hangarRemove');
        const visible = hangarExpanded ? ships : ships.slice(0, HANGAR_PREVIEW_COUNT);
        const toggle = ships.length > HANGAR_PREVIEW_COUNT
            ? `<button type="button" class="mypage-retry mypage-hangar-toggle" data-mypage-hangar-toggle aria-expanded="${hangarExpanded ? 'true' : 'false'}">${escapeHtml(hangarExpanded ? t('mypage.hangarShowLess') : t('mypage.hangarShowAll').replace('{count}', String(ships.length)))}</button>`
            : '';
        return `<ul class="mypage-list">${visible.map((ship) => `<li>
            <button type="button" class="mypage-ship-name" data-mypage-ship-id="${escapeHtml(ship.id)}">${escapeHtml(ship.name)}</button>
            <span>${escapeHtml(ship.cargo || '0\u00a0SCU')}</span>
            <button type="button" class="mypage-ship-remove" data-mypage-hangar-remove="${escapeHtml(ship.id)}" aria-label="${escapeHtml(`${ship.name} · ${removeLabel}`)}" title="${escapeHtml(removeLabel)}">×</button>
        </li>`).join('')}</ul>${toggle}`;
    }

    function renderPlanner(planner) {
        if (!planner || !planner.hasValue) return `<p class="mypage-empty-note">${escapeHtml(t('mypage.plannerEmpty'))}</p>`;
        return `<dl class="mypage-planner">
            <dt>${escapeHtml(t('mypage.plannerShip'))}</dt><dd>${escapeHtml(planner.shipName || t('mypage.plannerShipNone'))}</dd>
            <dt>${escapeHtml(t('mypage.plannerCargo'))}</dt><dd>${escapeHtml(planner.cargo || '0')}\u00a0SCU</dd>
            <dt>${escapeHtml(t('mypage.plannerCrew'))}</dt><dd>${escapeHtml(planner.crew || '1')}</dd>
        </dl>`;
    }

    async function loadMyRsvps() {
        if (!document.getElementById('mypage-rsvp-list') || !lastState || !lastState.loggedIn) return;
        const account = lastState.account || '';
        // 같은 계정의 요청이 진행 중이면 겹쳐 보내지 않는다.
        if (rsvpRequest?.account === account) return rsvpRequest.promise;
        const request = { account, promise: null };
        rsvpRequest = request;
        request.promise = (async () => {
            try {
                const response = await fetch('/api/me/rsvps', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
                if (!response.ok) throw new Error(`MYRSVP ${response.status}`);
                const payload = await response.json();
                const items = Array.isArray(payload.items) ? payload.items : [];
                if (!lastState?.loggedIn || (lastState.account || '') !== account) return;
                rsvpCache = { account, items, at: Date.now() };
                renderRsvpItems(items);
            } catch (error) {
                console.warn('My RSVP load failed', error);
                if (!lastState?.loggedIn || (lastState.account || '') !== account) return;
                const list = document.getElementById('mypage-rsvp-list');
                if (list) list.innerHTML = `<li class="mypage-error"><span>${escapeHtml(t('mypage.error'))}</span><button type="button" class="mypage-retry" data-mypage-rsvp-retry>${escapeHtml(t('mypage.retry'))}</button></li>`;
            } finally {
                if (rsvpRequest === request) rsvpRequest = null;
            }
        })();
        return request.promise;
    }

    function bindContainer(container) {
        if (boundContainer === container) return;
        boundContainer = container;
        container.addEventListener('click', handleClick);
    }

    function handleClick(event) {
        if (event.target.closest('[data-mypage-preferences-retry]')) { retryPreferences?.(); return; }
        const refreshBtn = event.target.closest('[data-mypage-refresh-access]');
        if (refreshBtn) {
            refreshBtn.disabled = true;
            // 결과는 main.js 가 마이페이지를 다시 그려 보여 준다. 그대로면 단추만 다시 연다.
            Promise.resolve(refreshAccess?.()).finally(() => { if (refreshBtn.isConnected) refreshBtn.disabled = false; });
            return;
        }
        const removeBtn = event.target.closest('[data-mypage-hangar-remove]');
        if (removeBtn) {
            event.preventDefault();
            const shipId = removeBtn.getAttribute('data-mypage-hangar-remove');
            if (shipId && typeof removeFromHangar === 'function') {
                removeFromHangar(shipId);
                if (typeof trackEvent === 'function') trackEvent('mypage_hangar_remove', { shipId });
            }
            return;
        }
        const toggleBtn = event.target.closest('[data-mypage-hangar-toggle]');
        if (toggleBtn) {
            event.preventDefault();
            hangarExpanded = !hangarExpanded;
            if (lastState) renderMyPage(lastState);
            return;
        }
        const shipBtn = event.target.closest('[data-mypage-ship-id]');
        if (shipBtn) {
            event.preventDefault();
            const shipId = shipBtn.getAttribute('data-mypage-ship-id');
            if (shipId && typeof openShipById === 'function') openShipById(shipId);
            return;
        }
        const retryBtn = event.target.closest('[data-mypage-rsvp-retry]');
        if (retryBtn) {
            event.preventDefault();
            const list = document.getElementById('mypage-rsvp-list');
            if (list) list.innerHTML = `<li>${escapeHtml(t('mypage.loading'))}</li>`;
            loadMyRsvps();
        }
    }

    // 언어 변경 시 마지막 state 기준으로 재렌더(동적 영역 즉시 EN/KO 전환).
    function onLanguageChange() {
        if (lastState) renderMyPage(lastState);
    }

    window.VOLT_MYPAGE = {
        init,
        renderMyPage,
        onLanguageChange,
        onShow,
        invalidateRsvps,
    };
})();
