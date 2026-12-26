/**
 * VOLT 마이페이지 렌더 계층.
 *
 * main.js의 인증/선호도 fetch 흐름에서 조립한 state를 받아 마이페이지 카드
 * (프로필·격납고·무역플래너·참가 일정·내 자료)를 렌더한다. 인증 세션 검증·상태 저장은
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
    const FLEET_DISCORD_URL = 'https://discord.gg/volt-starcitizen';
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
            <article class="mypage-card mypage-data-card"><h3>${escapeHtml(t('mypage.dataTitle'))}</h3><div id="mypage-data"><p>${escapeHtml(t('mypage.loading'))}</p></div></article>
        </div>`;
        // 화물량 입력처럼 마이페이지가 안 보일 때의 재렌더는 서버에 다시 묻지 않는다(2-3 P2).
        // 받아 둔 목록이 있으면 그것을 쓰고, 화면이 보일 때만(또는 목록이 없을 때 보이는 경우) 새로 받는다.
        const cached = cachedRsvps();
        if (cached) renderRsvpItems(cached.items);
        if (isShown() && !cached) loadMyRsvps();
        const data = cachedData();
        if (data) renderData(data.summary);
        if (isShown() && !data) loadMyData();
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
        const data = cachedData();
        if (!data || Date.now() - data.at > RSVP_FRESH_MS) loadMyData();
    }

    // ── 내 자료(/api/me/data) ── 로그인한 계정이면 역할이 없어도 자기 자료를 보고 지울 수 있다.
    const DATA_KINDS = [
        ['ships', 'mypage.dataKindShips'],
        ['builds', 'mypage.dataKindBuilds'],
        ['loadouts', 'mypage.dataKindLoadouts'],
        ['comments', 'mypage.dataKindComments'],
        ['votes', 'mypage.dataKindVotes'],
        ['rsvps', 'mypage.dataKindRsvps'],
        ['preferences', 'mypage.dataKindPreferences'],
    ];
    // 'all': 위 종류를 모두 지우고 이 계정의 로그인 기록까지 지운다(서버가 모든 기기에서 로그아웃시킨다).
    const DATA_ALL = 'all';
    const CONFIRM_MS = 5000;
    const CONFIRM_GUARD_MS = 700;
    let dataCache = null; // { account, summary, at }
    let dataRequest = null; // { account, promise }
    let dataStatus = null; // { account, type: 'deleted'|'failed', kind, count } — 그릴 때 그 언어로 옮긴다.
    let dataPendingKind = null; // 지우는 중인 종류(다시 그려도 단추를 잠가 둔다)
    let dataGen = 0; // 지우기마다 올린다. 그 전에 보낸 조회 결과는 버린다.

    function cachedData() {
        return dataCache && lastState?.loggedIn && dataCache.account === (lastState.account || '') ? dataCache : null;
    }

    function dataStatusText() {
        if (!dataStatus || dataStatus.account !== (lastState?.account || '')) return '';
        if (dataStatus.type === 'failed') return t('mypage.dataDeleteFailed');
        if (dataStatus.kind === DATA_ALL) return t('mypage.dataDeletedAll');
        return t('mypage.dataDeleted').replace('{kind}', kindLabel(dataStatus.kind)).replace('{count}', String(dataStatus.count));
    }

    function kindLabel(kind) {
        const entry = DATA_KINDS.find(([name]) => name === kind);
        return entry ? t(entry[1]) : kind;
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function setDataBox(...nodes) {
        const box = document.getElementById('mypage-data');
        if (box) box.replaceChildren(...nodes);
    }

    function renderData(summary) {
        const kinds = summary?.kinds || {};
        const list = el('ul', 'mypage-list mypage-data-list');
        for (const [kind, key] of DATA_KINDS) {
            const count = Math.max(0, Number(kinds[kind]) || 0);
            const item = el('li');
            item.append(el('span', '', `${t(key)} · ${t('mypage.dataCount').replace('{count}', String(count))}`));
            const button = el('button', 'mypage-retry mypage-data-delete', t('mypage.dataDelete'));
            button.type = 'button';
            button.setAttribute('data-mypage-data-delete', kind);
            button.disabled = count === 0 || dataPendingKind === kind;
            item.append(button);
            list.append(item);
        }
        const nodes = [];
        if (summary?.hidden) {
            const hidden = el('p', 'mypage-data-hidden', t('mypage.dataHidden'));
            hidden.setAttribute('role', 'status');
            nodes.push(hidden);
        }
        // 알림 칸은 비운 채로 붙인 뒤 글을 넣는다(처음부터 글이 든 칸은 화면 읽기 프로그램이 읽지 않는다).
        const status = el('p', 'mypage-data-status');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        // 한 번에 모두 지우기: 종류별 자료와 로그인 기록까지 지우므로 자료 수가 0이어도 누를 수 있다.
        const allBox = el('div', 'mypage-data-all');
        const allButton = el('button', 'mypage-retry mypage-data-delete', t('mypage.dataDeleteAll'));
        allButton.type = 'button';
        allButton.setAttribute('data-mypage-data-delete', DATA_ALL);
        allButton.disabled = Boolean(dataPendingKind);
        const privacy = el('p', 'mypage-data-privacy');
        const privacyLink = el('a', '', t('privacy.linkLabel'));
        privacyLink.href = '#privacy';
        privacy.append(t('mypage.dataAllNote'), ' ', privacyLink);
        allBox.append(allButton, privacy);
        nodes.push(el('p', 'mypage-empty-note', t('mypage.dataIntro')), list, allBox, status);
        setDataBox(...nodes);
        const text = dataStatusText();
        if (text) requestAnimationFrame(() => { if (status.isConnected) status.textContent = text; });
    }

    function renderDataError() {
        const box = el('p', 'mypage-error');
        const retry = el('button', 'mypage-retry', t('mypage.retry'));
        retry.type = 'button';
        retry.setAttribute('data-mypage-data-retry', '');
        box.append(el('span', '', t('mypage.error')), retry);
        setDataBox(box);
    }

    async function loadMyData() {
        if (!document.getElementById('mypage-data') || !lastState || !lastState.loggedIn) return;
        const account = lastState.account || '';
        if (dataRequest?.account === account) return dataRequest.promise;
        const request = { account, promise: null };
        dataRequest = request;
        const gen = dataGen;
        request.promise = (async () => {
            try {
                const response = await fetch('/api/me/data', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
                if (!response.ok) throw new Error(`MYDATA ${response.status}`);
                const summary = await response.json();
                if (!lastState?.loggedIn || (lastState.account || '') !== account || gen !== dataGen) return;
                dataCache = { account, summary, at: Date.now() };
                renderData(summary);
            } catch (error) {
                console.warn('My data load failed', error);
                if (gen !== dataGen) return;
                if (!lastState?.loggedIn || (lastState.account || '') !== account) return;
                renderDataError();
            } finally {
                if (dataRequest === request) dataRequest = null;
            }
        })();
        return request.promise;
    }

    // 지우기는 두 번 눌러야 한다: 첫 번째는 단추 글자를 바꾸고(5초), 그 안에 다시 누르면 지운다.
    async function deleteMyData(button) {
        const kind = button.getAttribute('data-mypage-data-delete');
        const everything = kind === DATA_ALL;
        if (!everything && !DATA_KINDS.some(([name]) => name === kind)) return;
        if (button.dataset.armed !== 'true') {
            button.dataset.armed = 'true';
            // 더블클릭 · 연달아 두 번 누르기는 확인으로 치지 않는다: 바뀐 글자를 읽을 틈(CONFIRM_GUARD_MS)이 지난 뒤의 누름만 받는다.
            button.dataset.armedAt = String(Date.now());
            button.textContent = t(everything ? 'mypage.dataConfirmAll' : 'mypage.dataConfirm');
            setTimeout(() => {
                if (button.isConnected && button.dataset.armed === 'true') {
                    delete button.dataset.armed;
                    button.textContent = t(everything ? 'mypage.dataDeleteAll' : 'mypage.dataDelete');
                }
            }, CONFIRM_MS);
            return;
        }
        if (Date.now() - Number(button.dataset.armedAt || 0) < CONFIRM_GUARD_MS) return;
        delete button.dataset.armed;
        if (dataPendingKind) return;
        dataPendingKind = kind;
        dataGen += 1;
        dataRequest = null;
        button.disabled = true;
        const account = lastState?.account || '';
        try {
            const response = await fetch(`/api/me/data?kind=${encodeURIComponent(kind)}`, { method: 'DELETE', credentials: 'same-origin', headers: { Accept: 'application/json' } });
            if (!response.ok) throw new Error(`MYDATA DELETE ${response.status}`);
            const summary = await response.json();
            if (!lastState?.loggedIn || (lastState.account || '') !== account) return;
            dataStatus = { account, type: 'deleted', kind, count: Math.max(0, Number(summary.removed) || 0) };
            dataCache = { account, summary, at: Date.now() };
            dataPendingKind = null;
            renderData(summary);
            if (typeof trackEvent === 'function') trackEvent('mypage_data_delete', { kind });
            if (kind === 'rsvps') { invalidateRsvps(); loadMyRsvps(); }
            // 계정에 저장한 설정을 지웠으면 화면의 격납고·플래너도 서버 값(빈 값)으로 다시 맞춘다.
            if (kind === 'preferences') retryPreferences?.();
            // 모두 지우면 서버가 로그인 기록과 쿠키를 이미 지웠다. 첫 화면을 새로 열어 화면도 손님 상태로 돌린다.
            if (everything) window.location.assign('/');
        } catch (error) {
            console.warn('My data delete failed', error);
            dataStatus = { account, type: 'failed' };
            dataPendingKind = null;
            const cached = cachedData();
            if (cached) renderData(cached.summary);
            else loadMyData();
        } finally {
            dataPendingKind = null;
        }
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
            <p class="login-privacy-note">${escapeHtml(t('privacy.loginNote'))} <a href="#privacy">${escapeHtml(t('privacy.linkLabel'))}</a></p>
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
        const dataDelete = event.target.closest('[data-mypage-data-delete]');
        if (dataDelete) { event.preventDefault(); deleteMyData(dataDelete); return; }
        if (event.target.closest('[data-mypage-data-retry]')) {
            event.preventDefault();
            setDataBox(el('p', '', t('mypage.loading')));
            loadMyData();
            return;
        }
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
