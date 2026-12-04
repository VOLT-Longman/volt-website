/**
 * wave2b:roster — 일정의 작전 배치 (window.VOLT_EVENT_DEPLOY)
 *
 * 일정 화면(js/schedule.js)에서 일정 설명을 펼치면 그 아래에 "작전 배치"를 그린다.
 * - 손님 · 커뮤니티 역할 없는 계정: 배치한 멤버 수와 함선 수만.
 * - 커뮤니티 멤버: 함선별 · 역할별 요약과 이름 공개를 고른 멤버 이름, 그리고 내 보유 함선에서 가져갈 함선(최대 5척)과 역할을 고르는 칸.
 * - 운영진(ADMIN_DISCORD_ROLES): 배치한 멤버 이름을 모두 본다(배치를 짜기 위해).
 * - 서버 테이블이 없거나 CMS 에 없는 일정이면 아무것도 그리지 않는다.
 * - DOM 은 createElement/textContent 로만 만든다.
 * 로드: index.html 에 없다. js/schedule.js 가 VOLT_HELPER.loadTool('event-deploy') 로 받는다(js/helper-common.js SHARED).
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const core = window.VOLT_FLEET_CORE;
    const el = H.el;
    const lang = core.lang;

    const TEXT = {
        ko: {
            title: '작전 배치',
            loading: '작전 배치를 불러오는 중…',
            counts: '배치 멤버 {members}명 · 함선 {ships}척',
            none: '아직 배치한 함선이 없습니다.',
            guestNote: '로그인한 커뮤니티 멤버는 함선별 배치를 보고 내 함선을 배치할 수 있습니다.',
            nonMember: '함선별 배치는 VOLT 디스코드 커뮤니티 멤버 역할이 있는 계정에서 볼 수 있습니다.',
            byShip: '함선별 배치',
            units: '{n}척',
            roleNone: '역할 미정',
            roleCount: '{role} {n}',
            names: '이름 공개: {names}',
            mineTitle: '내 배치',
            mineHint: '내 보유 함선에서 최대 {limit}척까지 고를 수 있습니다.',
            noRoster: '먼저 함대 보유 함선 화면에서 내 보유 함선을 등록하세요.',
            openRoster: '함대 보유 함선으로 이동',
            bring: '{name} 가져가기',
            roleLabel: '{name} 역할 (선택, 30자 이하)',
            rolePlaceholder: '예: 화물 운송, 호위, 채광',
            showName: '다른 커뮤니티 멤버에게 내 이름 표시',
            staffNote: '운영진은 작전 배치를 짜기 위해 이름 표시 선택과 관계없이 배치한 멤버의 디스코드 표시 이름을 봅니다. 내 배치를 빼면 함께 지워집니다.',
            save: '배치 저장',
            clear: '내 배치 빼기',
            saved: '작전 배치를 저장했습니다.',
            cleared: '내 배치를 뺐습니다.',
            tooManyShips: '함선은 최대 {limit}척까지 고를 수 있습니다.',
            notInRoster: '내 보유 함선에 있는 함선만 배치할 수 있습니다.',
            tooMany: '요청이 많습니다. 잠시 뒤 다시 시도해 주세요.',
            authLost: '로그인 상태를 확인할 수 없습니다. 다시 로그인한 뒤 시도해 주세요.',
            failed: '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
            staffTitle: '운영진 보기: 배치 명단',
            colName: '멤버', colShip: '함선', colRole: '역할',
        },
        en: {
            title: 'Operation deployment',
            loading: 'Loading deployment…',
            counts: '{members} members · {ships} ships deployed',
            none: 'No ships have been deployed yet.',
            guestNote: 'Logged-in community members can see the deployment by ship and deploy their own ships.',
            nonMember: 'The deployment by ship is visible to accounts with the VOLT Discord community member role.',
            byShip: 'Deployment by ship',
            units: '{n}',
            roleNone: 'No role yet',
            roleCount: '{role} {n}',
            names: 'Shown: {names}',
            mineTitle: 'My deployment',
            mineHint: 'Choose up to {limit} ships from your ships.',
            noRoster: 'Register your ships on the Fleet ships page first.',
            openRoster: 'Go to Fleet ships',
            bring: 'Bring {name}',
            roleLabel: '{name} role (optional, up to 30 characters)',
            rolePlaceholder: 'e.g. cargo, escort, mining',
            showName: 'Show my name to other community members',
            staffNote: 'Staff see the Discord display name of every deployed member, whatever you choose here, so they can plan the operation. Removing your deployment deletes it.',
            save: 'Save deployment',
            clear: 'Remove my deployment',
            saved: 'Saved your deployment.',
            cleared: 'Removed your deployment.',
            tooManyShips: 'You can choose up to {limit} ships.',
            notInRoster: 'Only ships in your ships can be deployed.',
            tooMany: 'Too many requests. Try again shortly.',
            authLost: 'Could not confirm your login. Log in again and retry.',
            failed: 'Could not save. Try again shortly.',
            staffTitle: 'Staff view: deployment list',
            colName: 'Member', colShip: 'Ship', colRole: 'Role',
        },
    };
    const t = (key, vars) => String(TEXT[lang()][key] ?? TEXT.ko[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => (vars && Object.hasOwn(vars, name) ? String(vars[name]) : ''));
    const url = (eventId) => `/api/events/${encodeURIComponent(eventId)}/ships`;
    const states = new Map(); // eventId → { data, roster, status, busy }

    function failureText(result, limit) {
        if (result.status === 401 || result.status === 403) return t('authLost');
        if (result.status === 429) return t('tooMany');
        if (result.data?.code === 'not_in_roster') return t('notInRoster');
        if (result.data?.code === 'limit') return t('tooManyShips', { limit });
        return t('failed');
    }

    function summary(data) {
        const totals = data.totals || { members: 0, ships: 0 };
        const parts = [el('p', { class: 'deploy-counts', 'data-deploy-counts': true }, totals.ships ? t('counts', { members: H.num(totals.members), ships: H.num(totals.ships) }) : t('none'))];
        if (Array.isArray(data.byShip) && data.byShip.length) {
            parts.push(el('h5', { class: 'deploy-subtitle' }, t('byShip')),
                el('ul', { class: 'deploy-ships' }, data.byShip.map((entry) => el('li', { 'data-deploy-ship': entry.ship },
                    el('strong', {}, core.shipName(entry.ship)), ' ', el('span', { class: 'deploy-units' }, t('units', { n: H.num(entry.units) })),
                    el('span', { class: 'deploy-roles' }, entry.roles.map((role) => t('roleCount', { role: role.role || t('roleNone'), n: H.num(role.count) })).join(' · ')),
                    entry.names?.length ? el('span', { class: 'deploy-names' }, t('names', { names: entry.names.join(', ') })) : null))));
        }
        return parts;
    }

    function staffBlock(data) {
        if (!data.staff || !data.assignments?.length) return null;
        return el('details', { class: 'deploy-staff' }, el('summary', {}, t('staffTitle')),
            el('table', { class: 'fleet-table' },
                el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, t('colName')), el('th', { scope: 'col' }, t('colShip')), el('th', { scope: 'col' }, t('colRole')))),
                el('tbody', {}, data.assignments.map((row) => el('tr', {}, el('td', {}, row.displayName || '—'), el('td', {}, core.shipName(row.ship)), el('td', {}, row.role || '—'))))));
    }

    function editor(eventId, holder, entry) {
        const data = entry.data;
        const limit = Number(data.limit) || 5;
        const roster = entry.roster;
        if (!roster?.available) return null;
        if (!roster.items.length) {
            return el('div', { class: 'deploy-mine' }, el('h5', { class: 'deploy-subtitle' }, t('mineTitle')),
                el('p', {}, t('noRoster')), el('a', { class: 'v-btn is-sm', href: '#fleet-ships' }, t('openRoster')));
        }
        const chosen = new Map((data.mine || []).map((item) => [item.ship, item.role || '']));
        const prefix = `deploy-${String(eventId).replace(/[^\w-]/g, '_')}`;
        const rows = roster.items.map((item, index) => {
            const name = core.shipName(item.ship);
            const box = el('input', { type: 'checkbox', id: `${prefix}-ship-${index}`, value: item.ship, checked: chosen.has(item.ship), disabled: entry.busy, 'data-deploy-pick': item.ship });
            const role = el('input', { type: 'text', class: 'v-field', id: `${prefix}-role-${index}`, maxlength: '30', autocomplete: 'off', placeholder: t('rolePlaceholder'), value: chosen.get(item.ship) || '', 'aria-label': t('roleLabel', { name }), disabled: entry.busy, 'data-deploy-role': item.ship });
            return el('li', { class: 'deploy-pick' }, el('label', { for: box.id }, box, ' ', t('bring', { name })), role);
        });
        const show = el('input', { type: 'checkbox', id: `${prefix}-show-name`, checked: data.mine?.length ? data.mineShowName === true : roster.showName === true, disabled: entry.busy });
        const save = el('button', { type: 'submit', class: 'v-btn is-primary is-sm', disabled: entry.busy }, t('save'));
        const clear = el('button', { type: 'button', class: 'v-btn is-quiet is-sm', disabled: entry.busy || !data.mine?.length, 'data-deploy-clear': true }, t('clear'));
        const form = el('form', { class: 'deploy-mine', 'data-deploy-form': eventId },
            el('h5', { class: 'deploy-subtitle' }, t('mineTitle')),
            el('p', { class: 'deploy-hint' }, t('mineHint', { limit })),
            el('ul', { class: 'deploy-picks' }, rows),
            el('label', { class: 'deploy-option', for: show.id }, show, ' ', t('showName')),
            el('p', { class: 'deploy-hint', 'data-deploy-staff-note': true }, t('staffNote')),
            el('div', { class: 'deploy-actions' }, save, clear),
            el('p', { class: 'deploy-status', role: 'status', 'aria-live': 'polite' }, entry.status || ''));
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const items = [...form.querySelectorAll('[data-deploy-pick]')].filter((box) => box.checked)
                .map((box) => ({ ship: box.value, role: form.querySelector(`[data-deploy-role="${CSS.escape(box.value)}"]`)?.value.trim() || null }));
            if (items.length > limit) { entry.status = t('tooManyShips', { limit }); draw(eventId, holder); return; }
            send(eventId, holder, 'PUT', { items, showName: show.checked }, t('saved'));
        });
        clear.addEventListener('click', () => send(eventId, holder, 'DELETE', undefined, t('cleared')));
        return form;
    }

    async function send(eventId, holder, method, body, okMessage) {
        const entry = states.get(eventId);
        if (!entry || entry.busy) return;
        entry.busy = true;
        draw(eventId, holder);
        const result = await core.request(url(eventId), { method, body });
        entry.busy = false;
        if (result.ok && result.data?.available) { entry.data = result.data; entry.status = okMessage; }
        else entry.status = failureText(result, Number(entry.data?.limit) || 5);
        draw(eventId, holder, true);
    }

    function draw(eventId, holder, keepFocus = false) {
        const entry = states.get(eventId);
        if (!holder?.isConnected || !entry) return;
        const data = entry.data;
        if (!data) { holder.hidden = false; holder.replaceChildren(el('h4', { class: 'deploy-title' }, t('title')), el('p', { role: 'status' }, t('loading'))); return; }
        // 서버 미적용 · CMS 에 없는 일정 · 요청 실패: 조용히 숨긴다.
        if (!data.available || !data.found) { holder.hidden = true; holder.replaceChildren(); return; }
        const focused = keepFocus && holder.contains(document.activeElement) ? document.activeElement.id : '';
        holder.hidden = false;
        const viewer = data.viewer;
        // wave2b:roster integration — replaceChildren(null) 은 "null" 글자를 넣으므로 빈 자리는 뺀다.
        holder.replaceChildren(...[
            el('h4', { class: 'deploy-title' }, t('title')),
            ...summary(data),
            viewer === 'guest' ? el('p', { class: 'deploy-hint' }, t('guestNote')) : null,
            viewer === 'nonmember' && !data.staff ? el('p', { class: 'deploy-hint' }, t('nonMember')) : null,
            viewer === 'member' ? editor(eventId, holder, entry) : null,
            staffBlock(data)].filter(Boolean));
        if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    }

    // 일정 설명 칸(detail) 안에 배치 자리를 만들고 채운다. 같은 일정을 다시 펼치면 받은 값을 다시 쓴다.
    async function mountDeploy(detail, eventId) {
        if (!detail || !eventId) return;
        let holder = detail.querySelector('[data-deploy-event-id]');
        if (!holder) {
            holder = el('div', { class: 'schedule-deploy', 'data-deploy-event-id': eventId, hidden: true });
            detail.append(holder);
        }
        let entry = states.get(eventId);
        if (entry?.data) { draw(eventId, holder); return; }
        entry = entry || { data: null, roster: null, status: '', busy: false };
        states.set(eventId, entry);
        draw(eventId, holder);
        const [result, roster] = await Promise.all([core.request(url(eventId)), core.view() === 'member' ? core.myShips() : Promise.resolve(null), core.ensureShips()]);
        entry.data = result.ok && result.data ? result.data : { available: false };
        entry.roster = roster;
        draw(eventId, holder);
    }

    function reset() { states.clear(); }
    // 로그인 상태가 바뀌면(손님 → 멤버 등) 받은 값을 버리고 펼쳐 둔 배치를 다시 받는다.
    let lastView = core.view();
    function onAuthChange() {
        const now = core.view();
        if (now === lastView) return;
        lastView = now;
        reset();
        document.querySelectorAll('[data-deploy-event-id]').forEach((holder) => {
            const detail = holder.parentElement;
            if (detail && !detail.hidden) mountDeploy(detail, holder.getAttribute('data-deploy-event-id'));
        });
    }
    window.addEventListener('volt:my-ships', (event) => {
        for (const entry of states.values()) entry.roster = event.detail;
    });
    window.VOLT_I18N?.onChange?.(() => {
        document.querySelectorAll('[data-deploy-event-id]').forEach((holder) => { draw(holder.getAttribute('data-deploy-event-id'), holder); });
    });

    window.VOLT_EVENT_DEPLOY = { mount: mountDeploy, reset, onAuthChange };
})();
