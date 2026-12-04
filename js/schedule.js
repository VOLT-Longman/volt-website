/**
 * VOLT 일정/RSVP UI 계층 — main.js에서 분리.
 *
 * 일정 목록/상세 아코디언/RSVP 버튼·집계 렌더와 저장을 담당한다.
 * 데이터 접근(getCalendar)·인증 상태·공용 유틸은 main.js에서 init(deps)로 주입한다.
 * 로드 순서: notices.js 다음, main.js 이전.
 */
(function () {
    'use strict';

    // main.js가 주입하는 의존성 (이름 동일 → 이동 코드 무수정)
    let getCalendar, escapeHtml, tx, i18nT, formatMultilineText, showToast,
        isLoggedIn, getAuthSubject, applyRoleGates, renderMyPage;

    function init(deps) {
        ({
            getCalendar, escapeHtml, tx, i18nT, formatMultilineText, showToast,
            isLoggedIn, getAuthSubject, applyRoleGates, renderMyPage,
        } = deps || {});
    }

    // RSVP 원본 상태값(참가/대기/불참)은 API 계약이라 유지하고, 표시만 언어별로 바꾼다.
    const RSVP_STATUSES = ['참가', '대기', '불참'];
    const RSVP_STATUS_KEYS = { 참가: 'mypage.rsvpStatusGoing', 대기: 'mypage.rsvpStatusMaybe', 불참: 'mypage.rsvpStatusNo' };
    const STATUS_COLORS = { '예정': '#ff8a75', '진행중': '#68d391', '완료': '#a1a1a6', '취소': '#fc8181', '연기': '#ecc94b', '대기': '#a0aec0', '계획': '#63b3ed' };
    const RSVP_CACHE_TTL_MS = 20_000;
    const rsvpCache = new Map();
    let renderRevision = 0;

    // The public calendar uses Korean dates and also contains undated plans.
    function isPast(event) {
        const match = /^(20\d{2})[./-](\d{1,2})[./-](\d{1,2})$/.exec(String(event.dateLabel || '').trim());
        if (!match) return false;
        const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        return [match[1], match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-') < today;
    }

    // ── 시작 시각(선택) ────────────────────────────────────────────────
    // 서버는 startTime 을 한국 시간 'HH:MM' 으로 준다(없으면 빈 값·필드 없음). 날짜(eventDate)가 있어야만 쓴다.
    const START_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
    const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
    // 표시 날짜 글에 이미 시각이 적혀 있는지("19:00", "저녁 7시", "7 PM") — 있으면 다시 붙이지 않는다.
    const TIME_IN_TEXT = /\d{1,2}\s*:\s*\d{2}|\d{1,2}\s*시|\d{1,2}\s*(?:am|pm)\b/i;

    function activeLang() {
        return window.VOLT_I18N?.getLang?.() === 'en' ? 'en' : 'ko';
    }

    function message(key, fallbackKo, fallbackEn) {
        const value = window.VOLT_I18N?.t?.(key);
        return value && value !== key ? value : (activeLang() === 'en' ? fallbackEn : fallbackKo);
    }

    function eventStartTime(event) {
        const time = String(event?.startTime || '').trim();
        return ISO_DATE.test(String(event?.eventDate || '')) && START_TIME.test(time) ? time : '';
    }

    function dateParts(instant, lang, timeZone) {
        const options = { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
        if (timeZone) options.timeZone = timeZone;
        const parts = {};
        new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ko-KR', options).formatToParts(instant).forEach((part) => { parts[part.type] = part.value; });
        return { day: `${parts.year}.${parts.month}.${parts.day}`, weekday: parts.weekday, time: `${parts.hour}:${parts.minute}` };
    }

    function zoneName(instant) {
        try {
            return new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value || '';
        } catch (_error) { return ''; }
    }

    /**
     * 일정 날짜 글을 만든다. 일정 화면과 마이페이지가 같이 쓴다.
     *  - 시작 시각이 없으면 지금까지와 똑같이 표시 날짜 글(dateLabel)만 돌려준다.
     *  - 한국어: "2026.05.31 (일) 19:00 KST".
     *  - 영어: 방문자 지역 시각 "2026.05.31 (Sun) 06:00 EDT" + 보조 글 "19:00 KST".
     *  - 운영자가 표시 날짜를 따로 적었으면 그 글이 먼저다. 글에 시각이 없을 때만 "19:00 KST" 를 붙인다.
     * @returns {{ text: string, note: string, title: string }}
     */
    function describeEventDate(event) {
        const lang = activeLang();
        const english = lang === 'en' && (event?.dateLabelEn || event?.dateLabel_en);
        const label = String((english || event?.dateLabel) ?? '').trim();
        const time = eventStartTime(event);
        if (!time) return { text: label, note: '', title: '' };
        let instant;
        try {
            instant = new Date(`${event.eventDate}T${time}:00+09:00`);
            if (Number.isNaN(instant.getTime())) throw new Error('bad date');
            const kst = dateParts(instant, lang, 'Asia/Seoul');
            const kstFull = `${kst.day} (${kst.weekday}) ${kst.time} KST`;
            const plain = !label || label.replace(/[./]/g, '-') === event.eventDate;
            const custom = TIME_IN_TEXT.test(label) ? label : `${label} ${time} KST`;
            const local = lang === 'en' ? dateParts(instant, lang) : kst;
            const sameClock = local.day === kst.day && local.time === kst.time;
            if (lang !== 'en' || sameClock) {
                return { text: plain ? kstFull : custom, note: '', title: plain ? '' : kstFull };
            }
            const zone = zoneName(instant);
            const localFull = `${local.day} (${local.weekday}) ${local.time}${zone ? ` ${zone}` : ''}`;
            const title = message('schedule.kstTitle', '한국 시간 {time}', 'Korea time: {time}').replace('{time}', kstFull);
            if (plain) return { text: localFull, note: local.day === kst.day ? `${kst.time} KST` : kstFull, title };
            return { text: custom, note: message('schedule.localTime', '내 시간 {time}', 'Your time: {time}').replace('{time}', localFull), title };
        } catch (_error) {
            return { text: label, note: '', title: '' };
        }
    }

    // 같은 날 일정은 시작 시각이 이른 것부터(시각 없는 일정이 먼저). 날짜가 다르면 서버가 준 순서를 지킨다.
    function compareSameDay(a, b) {
        const dayA = String(a?.eventDate || '');
        if (!ISO_DATE.test(dayA) || dayA !== String(b?.eventDate || '')) return 0;
        return eventStartTime(a).localeCompare(eventStartTime(b));
    }

    function renderSchedule() {
        const container = document.getElementById('schedule-list');
        const calendar = getCalendar();
        if (!container || !Array.isArray(calendar)) return;
        const focusedToggle = container.contains(document.activeElement) && document.activeElement?.matches('.schedule-item-toggle')
            ? document.activeElement.closest('[data-schedule-event-id]')?.getAttribute('data-schedule-event-id')
            : null;
        const expandedIds = new Set(Array.from(container.querySelectorAll('.schedule-item-toggle[aria-expanded="true"]'))
            .map((button) => button.closest('[data-schedule-event-id]')?.getAttribute('data-schedule-event-id')));
        container.innerHTML = !calendar.length ? `<div class="content-empty" role="status">
            <span class="content-empty-mark" aria-hidden="true">—</span>
            <h3>${escapeHtml(i18nT('schedule.emptyTitle', '등록된 일정이 없습니다.'))}</h3>
            <p>${escapeHtml(i18nT('schedule.emptyDesc', '새로운 작전과 이벤트가 등록되면 이곳에서 확인할 수 있습니다.'))}</p>
        </div>` : [...calendar].sort((a, b) => (Number(isPast(a)) - Number(isPast(b))) || compareSameDay(a, b)).map((event) => {
            const eventId = getEventId(event);
            const when = describeEventDate(event);
            const detailId = `schedule-detail-${escapeHtml(eventId)}`;
            const expanded = expandedIds.has(eventId);
            return `<div class="schedule-item reveal" data-schedule-event-id="${escapeHtml(eventId)}">
                <div class="schedule-date-col">
                    <span class="schedule-date"${when.title ? ` title="${escapeHtml(when.title)}"` : ''}>${escapeHtml(when.text)}</span>${when.note ? `
                    <span class="schedule-time-note">${escapeHtml(when.note)}</span>` : ''}
                    <span class="schedule-status" data-style-color="${STATUS_COLORS[event.status] || '#a0aec0'}">${escapeHtml(isPast(event) ? i18nT('audit.past', '지난 일정') : tx(event, 'status'))}</span>
                </div>
                <div class="schedule-body">
                    <div class="schedule-type-badge">${escapeHtml(tx(event, 'type'))}</div>
                    <button class="schedule-item-toggle" type="button" aria-expanded="${expanded}" aria-controls="${detailId}">
                        ${escapeHtml(tx(event, 'title'))}
                    </button>
                    <div class="schedule-item-detail" id="${detailId}"${expanded ? '' : ' hidden'}>
                        <p>${formatMultilineText(tx(event, 'description'))}</p>
                    </div>
                    ${isPast(event) ? '' : renderRsvpControls(eventId)}
                </div>
            </div>`;
        }).join('');
        container.classList.toggle('has-times', calendar.some((event) => Boolean(eventStartTime(event))));
        if (calendar.length && calendar.every(isPast)) {
            const note = document.createElement('p');
            note.textContent = i18nT('audit.noUpcoming', '현재 예정된 일정이 없습니다.');
            container.prepend(note);
        }
        if (focusedToggle) {
            container.querySelector(`[data-schedule-event-id="${CSS.escape(focusedToggle)}"] .schedule-item-toggle`)?.focus({ preventScroll: true });
        }
        container.querySelectorAll('.schedule-item-detail:not([hidden])').forEach(mountDeploy); // wave2b:roster
        const revision = ++renderRevision;
        window.requestAnimationFrame(() => { if (revision === renderRevision) loadScheduleRsvps(); });
    }

    function getEventId(event) {
        return String(event.id || event.title || '').trim().replace(/\s+/g, '-');
    }

    function rsvpStatusLabel(status) {
        const key = RSVP_STATUS_KEYS[status];
        return key ? i18nT(key, status) : status;
    }

    function renderRsvpControls(eventId) {
        return `<div class="schedule-rsvp" data-rsvp-event-id="${escapeHtml(eventId)}">
            <div class="schedule-rsvp-actions" aria-label="${escapeHtml(i18nT('schedule.rsvpAria', '일정 참가 상태 선택'))}">
                ${RSVP_STATUSES.map((status) => `<button class="schedule-rsvp-btn" type="button" data-requires-auth data-rsvp-status="${escapeHtml(status)}">${escapeHtml(rsvpStatusLabel(status))}</button>`).join('')}
            </div>
            <div class="schedule-rsvp-summary" data-rsvp-summary>${escapeHtml(i18nT('schedule.rsvpLoginHint', '로그인하면 참가 상태를 남길 수 있습니다.'))}</div>
        </div>`;
    }

    async function loadScheduleRsvps() {
        const controls = Array.from(document.querySelectorAll('[data-rsvp-event-id]'));
        if (!isLoggedIn()) {
            applyRoleGates();
            return;
        }
        // 참가 현황은 일정 화면이 열려 있을 때만 받는다(첫 화면 경량화). 화면을 열면 main.js 가 다시 부른다.
        if (!document.getElementById('schedule')?.classList.contains('active')) return;
        await Promise.all(controls.map(async (control) => {
            const eventId = control.getAttribute('data-rsvp-event-id');
            if (!eventId) return;
            try {
                const key = rsvpCacheKey(eventId);
                const request = getRsvpPayload(eventId);
                const payload = await request;
                if (key && (rsvpCacheKey(eventId) !== key || rsvpCache.get(key)?.promise !== request)) return;
                if (payload && control.isConnected) renderRsvpSummary(control, payload);
            } catch (error) {
                console.warn('RSVP load failed', error);
            }
        }));
        applyRoleGates();
    }

    function rsvpCacheKey(eventId) {
        const subject = getAuthSubject?.();
        return subject ? `${subject}:${eventId}` : null;
    }

    function fetchRsvpPayload(eventId) {
        return fetch(`/api/events/${encodeURIComponent(eventId)}/rsvp`, { headers: { Accept: 'application/json' } })
            .then((response) => {
                if (response.status === 401) return null;
                if (!response.ok) throw new Error(`RSVP ${response.status}`);
                return response.json();
            });
    }

    function getRsvpPayload(eventId) {
        const key = rsvpCacheKey(eventId);
        if (!key) return fetchRsvpPayload(eventId);
        const cached = rsvpCache.get(key);
        if (cached && cached.expiresAt > Date.now()) return cached.promise;
        const promise = fetchRsvpPayload(eventId);
        const entry = { promise, expiresAt: Date.now() + RSVP_CACHE_TTL_MS };
        rsvpCache.set(key, entry);
        promise.catch(() => { if (rsvpCache.get(key) === entry) rsvpCache.delete(key); });
        return promise;
    }

    function clearRsvpCache() { rsvpCache.clear(); }

    function renderRsvpSummary(control, payload) {
        const summary = control.querySelector('[data-rsvp-summary]');
        const counts = payload?.counts || {};
        const parts = RSVP_STATUSES.map((status) => i18nT('schedule.rsvpCount', '{status} {count}명')
            .replace('{status}', rsvpStatusLabel(status))
            .replace('{count}', String(Number(counts[status] || 0))));
        if (summary) summary.textContent = parts.join(' · ');
        // 내 선택(서버가 알려준 값)을 버튼에 표시한다. 처음 불러올 때와 다시 그릴 때 모두 적용된다.
        if (payload && 'mine' in payload) markOwnRsvp(control, payload.mine);
    }

    function markOwnRsvp(control, status) {
        control.querySelectorAll('[data-rsvp-status]').forEach((button) => {
            const selected = button.getAttribute('data-rsvp-status') === status;
            button.classList.toggle('is-selected', selected);
            button.setAttribute('aria-pressed', String(selected));
        });
    }

    const pendingSaves = new Map();
    function saveEventRsvp(eventId, status) {
        const subject = getAuthSubject?.();
        const key = JSON.stringify([subject, eventId]);
        const previous = pendingSaves.get(key) || Promise.resolve();
        const job = previous.catch(() => {}).then(() => {
            if (getAuthSubject?.() === subject) return persistEventRsvp(eventId, status, subject);
        }).finally(() => {
            if (pendingSaves.get(key) === job) pendingSaves.delete(key);
        });
        pendingSaves.set(key, job);
        return job;
    }

    async function persistEventRsvp(eventId, status, subject) {
        if (!isLoggedIn()) {
            showToast(i18nT('schedule.rsvpLoginToast', 'Discord 로그인 후 참가 상태를 남길 수 있습니다.'));
            return;
        }
        const response = await fetch(`/api/events/${encodeURIComponent(eventId)}/rsvp`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ status })
        });
        if (!response.ok) throw new Error(`RSVP ${response.status}`);
        const payload = await response.json();
        if (getAuthSubject?.() !== subject) return;
        const key = rsvpCacheKey(eventId);
        if (key) rsvpCache.set(key, { promise: Promise.resolve(payload), expiresAt: Date.now() + RSVP_CACHE_TTL_MS });
        const control = document.querySelector(`[data-rsvp-event-id="${CSS.escape(eventId)}"]`);
        if (control) {
            renderRsvpSummary(control, payload);
            markOwnRsvp(control, payload?.mine ?? status);
        }
        renderMyPage();
    }

    function setupScheduleAccordion() {
        const container = document.getElementById('schedule-list');
        if (!container) return;
        container.addEventListener('click', (event) => {
            const rsvpButton = event.target.closest('[data-rsvp-status]');
            if (rsvpButton) {
                const control = rsvpButton.closest('[data-rsvp-event-id]');
                const eventId = control?.getAttribute('data-rsvp-event-id');
                const status = rsvpButton.getAttribute('data-rsvp-status');
                if (eventId && status) saveEventRsvp(eventId, status).catch((error) => {
                    console.warn('RSVP save failed', error);
                    showToast(i18nT('schedule.rsvpSaveFail', '참가 상태 저장에 실패했습니다.'));
                });
                return;
            }
            const button = event.target.closest('.schedule-item-toggle');
            if (!button) return;
            const detail = document.getElementById(button.getAttribute('aria-controls'));
            if (!detail) return;
            const isExpanded = button.getAttribute('aria-expanded') === 'true';
            button.setAttribute('aria-expanded', String(!isExpanded));
            detail.hidden = isExpanded;
            mountDeploy(detail); // wave2b:roster
        });
    }

    // wave2b:roster — 펼친 일정 설명 아래에 작전 배치(js/event-deploy.js)를 그린다. 지난 일정(참가 버튼이 없는 일정)에는 그리지 않는다.
    function mountDeploy(detail) {
        const item = detail?.closest('[data-schedule-event-id]');
        if (!item || detail.hidden || !item.querySelector('[data-rsvp-event-id]')) return;
        const eventId = item.getAttribute('data-schedule-event-id');
        window.VOLT_HELPER?.loadTool?.('event-deploy').then((deploy) => deploy.mount(detail, eventId)).catch(() => { /* 배치 없이도 일정은 그대로 쓴다 */ });
    }

    window.VOLT_SCHEDULE = {
        init,
        renderSchedule,
        setupScheduleAccordion,
        loadScheduleRsvps,
        clearRsvpCache,
        describeEventDate,
    };
})();
