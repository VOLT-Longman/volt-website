/**
 * wave2b:roster — 함대 보유 함선 (#fleet-ships) — window.VOLT_FLEET_SHIPS
 *
 * 함대 멤버가 등록한 보유 함선을 함선별로 모아 보여 주고, 커뮤니티 멤버에게는 "내 보유 함선" 편집 칸을 더한다.
 * - 자료: /api/fleet/roster(집계), /api/me/ships(내 목록). 규칙은 functions/_shared/fleet-roster.js.
 * - 손님·커뮤니티 역할 없는 계정에는 함선별 수만 보인다. 이름은 커뮤니티 멤버에게만, 본인이 공개를 고른 멤버만 보인다.
 * - 서버 테이블이 아직 없으면 짧은 안내만 두고 나머지는 숨긴다.
 * - 함선 이름 · 제조사 · 역할은 함선DB 자료를 그대로 쓴다(js/fleet-core.js).
 * - DOM 은 createElement/textContent 로만 만든다(HTML 문자열을 넣지 않는다).
 * 로드: index.html 에 없다. #fleet-ships 를 처음 열 때 VOLT_HELPER.loadTool('fleet-ships') 이 받는다(js/helper-common.js TABS).
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const core = window.VOLT_FLEET_CORE;
    const el = H.el;
    const ROSTER_API = '/api/fleet/roster';
    const MY_API = core.MY_API;
    const lang = core.lang;

    const TEXT = {
        ko: {
            loading: '함대 보유 함선을 불러오는 중…',
            loadFailed: '함대 보유 함선을 불러오지 못했습니다.',
            retry: '다시 시도',
            unavailable: '함대 보유 함선 기능은 준비 중입니다.',
            notice: '멤버가 직접 등록한 보유 함선을 함선별로 모았습니다. 멤버 이름은 로그인한 커뮤니티 멤버에게만, 본인이 공개를 고른 경우에만 보입니다.',
            totals: '등록 멤버 {members}명 · 함선 {units}척 · {types}종',
            filters: '필터',
            search: '함선 이름으로 찾기',
            searchPlaceholder: '예: 헤라클레스, Prospector',
            maker: '제조사',
            role: '역할',
            all: '전체',
            sort: '정렬',
            sortUnits: '보유 수 많은 순',
            sortOwners: '보유 멤버 많은 순',
            sortName: '이름순',
            colShip: '함선',
            colMaker: '제조사',
            colRole: '역할',
            colUnits: '보유 수',
            colOwners: '보유 멤버',
            colNames: '이름 공개 멤버',
            units: '{n}척',
            owners: '{n}명',
            empty: '아직 등록된 보유 함선이 없습니다.',
            noMatch: '선택한 필터에 맞는 함선이 없습니다.',
            resultCount: '함선 {n}종',
            guestNote: '로그인한 커뮤니티 멤버는 내 보유 함선을 등록하고, 이름 공개를 고른 멤버를 볼 수 있습니다.',
            login: '디스코드로 로그인',
            nonMember: '내 보유 함선 등록은 VOLT 디스코드에 가입해 커뮤니티 멤버 역할을 받은 계정에서 사용할 수 있습니다.',
            mineTitle: '내 보유 함선',
            mineCount: '{count} / {limit}종',
            mineHint: '등록한 함선은 함대 집계와 "내 함선" 선택, 일정의 작전 배치에서 함께 씁니다.',
            mineEmpty: '등록한 함선이 없습니다.',
            shipSearch: '함선 찾기',
            shipSelect: '함선 선택',
            shipSelectNone: '함선을 선택하세요',
            shipsLoading: '함선 목록을 불러오는 중…',
            unitsLabel: '보유 수',
            noteLabel: '메모 (선택, 60자 이하)',
            add: '추가',
            remove: '빼기',
            removeLabel: '{name} 빼기',
            unitsFor: '{name} 보유 수',
            showName: '다른 커뮤니티 멤버에게 내 이름 표시',
            showNameHint: '켜면 함대 집계에서 커뮤니티 멤버에게 내 디스코드 표시 이름이 보입니다. 끄면 함대 집계용으로 저장된 이름도 지웁니다. 작전 배치의 이름 표시는 일정마다 따로 고릅니다.',
            clearAll: '내 보유 함선과 작전 배치 모두 삭제',
            clearAsk: '내 보유 함선과 모든 일정의 작전 배치를 삭제합니다. 되돌릴 수 없습니다.',
            clearConfirm: '삭제 확인',
            cancel: '취소',
            saved: '내 보유 함선을 저장했습니다.',
            removed: '내 보유 함선에서 뺐습니다.',
            cleared: '내 보유 함선과 작전 배치를 모두 삭제했습니다.',
            limit: '보유 함선은 {limit}종까지 등록할 수 있습니다.',
            tooMany: '요청이 많습니다. 잠시 뒤 다시 시도해 주세요.',
            authLost: '로그인 상태를 확인할 수 없습니다. 다시 로그인한 뒤 시도해 주세요.',
            failed: '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
            pickShip: '추가할 함선을 선택하세요.',
            unknownShip: '함선DB에 없는 함선',
        },
        en: {
            loading: 'Loading fleet ships…',
            loadFailed: 'Could not load fleet ships.',
            retry: 'Retry',
            unavailable: 'Fleet ships is not available yet.',
            notice: 'Ships that members registered themselves, grouped by ship. Member names are shown only to logged-in community members, and only for members who chose to show them.',
            totals: '{members} members · {units} ships · {types} types',
            filters: 'Filters',
            search: 'Find by ship name',
            searchPlaceholder: 'e.g. Hercules, Prospector',
            maker: 'Manufacturer',
            role: 'Role',
            all: 'All',
            sort: 'Sort',
            sortUnits: 'Most ships',
            sortOwners: 'Most owners',
            sortName: 'Name',
            colShip: 'Ship',
            colMaker: 'Manufacturer',
            colRole: 'Role',
            colUnits: 'Ships',
            colOwners: 'Owners',
            colNames: 'Members shown',
            units: '{n}',
            owners: '{n}',
            empty: 'No ships have been registered yet.',
            noMatch: 'No ships match the selected filters.',
            resultCount: '{n} ship types',
            guestNote: 'Logged-in community members can register their ships and see members who chose to show their names.',
            login: 'Log in with Discord',
            nonMember: 'Registering your ships is available to accounts that joined the VOLT Discord and have the community member role.',
            mineTitle: 'My ships',
            mineCount: '{count} of {limit} types',
            mineHint: 'Registered ships are used in the fleet totals, the "My ship" picker and operation deployment on the schedule.',
            mineEmpty: 'You have not registered any ships.',
            shipSearch: 'Find a ship',
            shipSelect: 'Ship',
            shipSelectNone: 'Select a ship',
            shipsLoading: 'Loading the ship list…',
            unitsLabel: 'Count',
            noteLabel: 'Note (optional, up to 60 characters)',
            add: 'Add',
            remove: 'Remove',
            removeLabel: 'Remove {name}',
            unitsFor: '{name} count',
            showName: 'Show my name to other community members',
            showNameHint: 'When on, community members see your Discord display name in the fleet totals. Turning it off also deletes the name stored for the fleet totals. Name display in operation deployment is chosen separately for each event.',
            clearAll: 'Delete my ships and deployments',
            clearAsk: 'This deletes your ships and your deployment on every event. It cannot be undone.',
            clearConfirm: 'Confirm delete',
            cancel: 'Cancel',
            saved: 'Saved your ships.',
            removed: 'Removed from your ships.',
            cleared: 'Deleted your ships and deployments.',
            limit: 'You can register up to {limit} ship types.',
            tooMany: 'Too many requests. Try again shortly.',
            authLost: 'Could not confirm your login. Log in again and retry.',
            failed: 'Could not save. Try again shortly.',
            pickShip: 'Select a ship to add.',
            unknownShip: 'Not in the Ship DB',
        },
    };
    const t = (key, vars) => String(TEXT[lang()][key] ?? TEXT.ko[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => (vars && Object.hasOwn(vars, name) ? String(vars[name]) : ''));

    const state = {
        roster: null, rosterError: false, loading: false,
        mine: null, busy: false, confirmClear: false, status: '',
        q: '', maker: '', role: '', sort: 'units', pickQuery: '',
    };

    const mount = () => document.getElementById('fleet-ships-app');
    const active = () => Boolean(document.getElementById('fleet-ships')?.classList.contains('active'));

    async function load() {
        state.loading = true;
        state.rosterError = false;
        draw();
        const [result] = await Promise.all([core.request(ROSTER_API), core.ensureShips()]);
        state.loading = false;
        if (!result.ok || !result.data) { state.rosterError = true; draw(); return; }
        state.roster = result.data;
        if (core.view() === 'member' && state.roster.available) state.mine = await core.myShips();
        else state.mine = null;
        draw();
    }

    function feedback(message) {
        state.status = message;
        const node = mount()?.querySelector('[data-fleet-status]');
        if (node) node.textContent = message;
    }
    function failureText(result) {
        if (result.status === 401 || result.status === 403) return t('authLost');
        if (result.status === 429) return t('tooMany');
        if (result.status === 409 || result.data?.code === 'limit') return t('limit', { limit: state.mine?.limit || 100 });
        if (result.data?.code === 'fleet_roster_unavailable') return t('unavailable');
        return t('failed');
    }

    async function write(method, url, body, okMessage) {
        if (state.busy) return;
        state.busy = true;
        draw();
        const result = await core.request(url, { method, body });
        state.busy = false;
        if (result.ok && result.data) {
            state.mine = core.setMine(result.data);
            state.status = okMessage;
            state.confirmClear = false;
            // 집계도 다시 받는다(내 등록이 바뀌었다).
            const fresh = await core.request(ROSTER_API);
            if (fresh.ok && fresh.data) state.roster = fresh.data;
        } else {
            state.status = failureText(result);
        }
        draw();
    }

    // ── 집계 표 ───────────────────────────────────────────────────────────
    function rows() {
        const items = state.roster?.items || [];
        return items.map((item) => ({ ...item, meta: core.shipMeta(item.ship) }));
    }
    function filtered(all) {
        const query = state.q.trim().toLowerCase();
        const list = all.filter((row) => (!query || row.meta.name.toLowerCase().includes(query) || row.ship.includes(query))
            && (!state.maker || row.meta.makerKey === state.maker)
            && (!state.role || row.meta.role === state.role));
        const collator = new Intl.Collator(lang(), { numeric: true });
        const byName = (a, b) => collator.compare(a.meta.name, b.meta.name);
        if (state.sort === 'name') return list.sort(byName);
        if (state.sort === 'owners') return list.sort((a, b) => b.owners - a.owners || b.units - a.units || byName(a, b));
        return list.sort((a, b) => b.units - a.units || b.owners - a.owners || byName(a, b));
    }

    function selectField(id, label, value, options, onChange) {
        const select = el('select', { id, class: 'v-field' }, options.map(([optionValue, optionLabel]) => el('option', { value: optionValue }, optionLabel)));
        select.value = value;
        select.addEventListener('change', () => onChange(select.value));
        return el('label', { class: 'fleet-field', for: id }, el('span', {}, label), select);
    }

    function filterBar(all) {
        const search = el('input', { id: 'fleet-ships-search', class: 'v-field', type: 'search', autocomplete: 'off', placeholder: t('searchPlaceholder'), value: state.q });
        search.addEventListener('input', () => { state.q = search.value; drawTable(); });
        const makers = [...new Map(all.filter((row) => row.meta.makerKey).map((row) => [row.meta.makerKey, row.meta.maker])).entries()]
            .sort((a, b) => a[1].localeCompare(b[1], lang()));
        const roles = [...new Map(all.filter((row) => row.meta.role).map((row) => [row.meta.role, row.meta.roleLabel])).entries()]
            .sort((a, b) => a[1].localeCompare(b[1], lang()));
        return el('div', { class: 'fleet-filters', role: 'group', 'aria-label': t('filters') },
            el('label', { class: 'fleet-field', for: 'fleet-ships-search' }, el('span', {}, t('search')), search),
            selectField('fleet-ships-maker', t('maker'), state.maker, [['', t('all')], ...makers], (value) => { state.maker = value; drawTable(); }),
            selectField('fleet-ships-role', t('role'), state.role, [['', t('all')], ...roles], (value) => { state.role = value; drawTable(); }),
            selectField('fleet-ships-sort', t('sort'), state.sort, [['units', t('sortUnits')], ['owners', t('sortOwners')], ['name', t('sortName')]], (value) => { state.sort = value; drawTable(); }));
    }

    function table(list) {
        const showNames = state.roster?.viewer === 'member';
        const head = el('tr', {},
            el('th', { scope: 'col' }, t('colShip')), el('th', { scope: 'col' }, t('colMaker')), el('th', { scope: 'col' }, t('colRole')),
            el('th', { scope: 'col', class: 'is-num' }, t('colUnits')), el('th', { scope: 'col', class: 'is-num' }, t('colOwners')),
            showNames ? el('th', { scope: 'col' }, t('colNames')) : null);
        const body = list.map((row) => el('tr', { 'data-fleet-ship': row.ship },
            el('th', { scope: 'row' }, row.meta.known ? row.meta.name : el('span', { title: t('unknownShip') }, row.meta.name)),
            el('td', {}, row.meta.maker || '—'),
            el('td', {}, row.meta.roleLabel || '—'),
            el('td', { class: 'is-num' }, t('units', { n: H.num(row.units) })),
            el('td', { class: 'is-num' }, t('owners', { n: H.num(row.owners) })),
            showNames ? el('td', { class: 'fleet-names' }, (row.names || []).join(', ') || '—') : null));
        return el('div', { class: 'fleet-table-wrap' }, el('table', { class: 'fleet-table' }, el('thead', {}, head), el('tbody', {}, body)));
    }

    function tableBlock() {
        const all = rows();
        if (!all.length) return [el('p', { class: 'v-empty fleet-empty', role: 'status' }, t('empty'))];
        const list = filtered(all);
        return [
            el('p', { class: 'fleet-result-count', role: 'status' }, t('resultCount', { n: H.num(list.length) })),
            list.length ? table(list) : el('p', { class: 'v-empty fleet-empty' }, t('noMatch')),
        ];
    }
    function drawTable() {
        const holder = mount()?.querySelector('.fleet-results');
        if (holder) holder.replaceChildren(...tableBlock());
    }

    // ── 내 보유 함선 ──────────────────────────────────────────────────────
    function pickOptions() {
        const owned = new Set((state.mine?.items || []).map((item) => item.ship));
        const query = state.pickQuery.trim().toLowerCase();
        return core.shipChoices().filter((ship) => !owned.has(ship.id) && (!query || ship.name.toLowerCase().includes(query) || ship.id.includes(query)));
    }

    function addForm() {
        const choices = core.shipChoices();
        const search = el('input', { id: 'fleet-mine-search', class: 'v-field', type: 'search', autocomplete: 'off', value: state.pickQuery });
        const select = el('select', { id: 'fleet-mine-ship', class: 'v-field' });
        const fill = () => {
            const options = pickOptions();
            select.replaceChildren(el('option', { value: '' }, choices.length ? t('shipSelectNone') : t('shipsLoading')),
                ...options.slice(0, 300).map((ship) => el('option', { value: ship.id }, ship.name)));
            if (options.length === 1) select.value = options[0].id;
        };
        fill();
        search.addEventListener('input', () => { state.pickQuery = search.value; fill(); });
        const units = el('input', { id: 'fleet-mine-units', class: 'v-field', type: 'number', min: '1', max: '99', step: '1', value: '1', inputmode: 'numeric' });
        const note = el('input', { id: 'fleet-mine-note', class: 'v-field', type: 'text', maxlength: '60', autocomplete: 'off' });
        const add = el('button', { type: 'submit', class: 'v-btn is-primary', disabled: state.busy || !choices.length }, t('add'));
        const form = el('form', { class: 'fleet-add', 'data-fleet-add': true },
            el('label', { class: 'fleet-field', for: 'fleet-mine-search' }, el('span', {}, t('shipSearch')), search),
            el('label', { class: 'fleet-field', for: 'fleet-mine-ship' }, el('span', {}, t('shipSelect')), select),
            el('label', { class: 'fleet-field is-narrow', for: 'fleet-mine-units' }, el('span', {}, t('unitsLabel')), units),
            el('label', { class: 'fleet-field', for: 'fleet-mine-note' }, el('span', {}, t('noteLabel')), note),
            add);
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!select.value) { feedback(t('pickShip')); select.focus(); return; }
            const count = Math.min(99, Math.max(1, Math.round(Number(units.value) || 1)));
            state.pickQuery = '';
            write('POST', MY_API, { ship: select.value, units: count, note: note.value.trim() || null }, t('saved'));
        });
        return form;
    }

    function mineList() {
        const items = state.mine?.items || [];
        if (!items.length) return el('p', { class: 'v-empty fleet-empty' }, t('mineEmpty'));
        return el('ul', { class: 'fleet-mine-list' }, items.map((item) => {
            const name = core.shipName(item.ship);
            const units = el('input', { class: 'v-field fleet-mine-units', type: 'number', min: '1', max: '99', step: '1', value: String(item.units), inputmode: 'numeric', 'aria-label': t('unitsFor', { name }), disabled: state.busy });
            units.addEventListener('change', () => {
                const count = Math.min(99, Math.max(1, Math.round(Number(units.value) || 1)));
                write('POST', MY_API, { ship: item.ship, units: count, note: item.note || null }, t('saved'));
            });
            const remove = el('button', { type: 'button', class: 'v-btn is-quiet is-sm', 'aria-label': t('removeLabel', { name }), disabled: state.busy }, t('remove'));
            remove.addEventListener('click', () => write('DELETE', `${MY_API}?ship=${encodeURIComponent(item.ship)}`, undefined, t('removed')));
            return el('li', { class: 'fleet-mine-item', 'data-fleet-mine': item.ship },
                el('span', { class: 'fleet-mine-name' }, el('strong', {}, name), item.note ? el('small', {}, item.note) : null),
                units, remove);
        }));
    }

    function mineBlock() {
        const viewer = core.view();
        if (viewer === 'guest') {
            const login = el('a', { class: 'v-btn', href: '/auth/discord/login?returnTo=' + encodeURIComponent('/#fleet-ships') }, t('login'));
            return el('div', { class: 'fleet-mine-note', 'data-fleet-mine-view': 'guest' }, el('p', {}, t('guestNote')), login);
        }
        if (viewer === 'nonmember') return el('div', { class: 'fleet-mine-note', 'data-fleet-mine-view': 'nonmember' }, el('p', {}, t('nonMember')));
        if (viewer !== 'member' || !state.mine?.available) return null;
        const showName = el('input', { id: 'fleet-mine-show-name', type: 'checkbox', checked: state.mine.showName, disabled: state.busy || !state.mine.items.length, 'aria-describedby': 'fleet-mine-show-name-hint' });
        showName.addEventListener('change', () => write('PUT', MY_API, { showName: showName.checked }, t('saved')));
        const clear = state.confirmClear
            ? el('div', { class: 'fleet-clear-confirm', role: 'group' },
                el('p', {}, t('clearAsk')),
                el('button', { type: 'button', class: 'v-btn is-danger is-sm', 'data-fleet-clear-confirm': true, disabled: state.busy }, t('clearConfirm')),
                el('button', { type: 'button', class: 'v-btn is-quiet is-sm', 'data-fleet-clear-cancel': true }, t('cancel')))
            : el('button', { type: 'button', class: 'v-btn is-quiet is-sm', 'data-fleet-clear': true, disabled: state.busy || !state.mine.items.length }, t('clearAll'));
        const block = el('section', { class: 'fleet-mine', 'aria-labelledby': 'fleet-mine-title', 'data-fleet-mine-view': 'member' },
            el('div', { class: 'fleet-mine-head' },
                el('h3', { id: 'fleet-mine-title' }, t('mineTitle')),
                el('span', { class: 'fleet-mine-count' }, t('mineCount', { count: state.mine.items.length, limit: state.mine.limit }))),
            el('p', { class: 'fleet-mine-hint' }, t('mineHint')),
            addForm(),
            mineList(),
            el('div', { class: 'fleet-mine-option' },
                el('label', { for: 'fleet-mine-show-name' }, showName, ' ', t('showName')),
                el('p', { id: 'fleet-mine-show-name-hint', class: 'fleet-mine-hint' }, t('showNameHint'))),
            clear,
            el('p', { class: 'fleet-status', role: 'status', 'aria-live': 'polite', 'data-fleet-status': true }, state.status));
        block.addEventListener('click', (event) => {
            if (event.target.closest('[data-fleet-clear]')) { state.confirmClear = true; draw(); mount()?.querySelector('[data-fleet-clear-cancel]')?.focus(); }
            else if (event.target.closest('[data-fleet-clear-cancel]')) { state.confirmClear = false; draw(); mount()?.querySelector('[data-fleet-clear]')?.focus(); }
            else if (event.target.closest('[data-fleet-clear-confirm]')) write('DELETE', MY_API, undefined, t('cleared'));
        });
        return block;
    }

    function draw() {
        const root = mount();
        if (!root) return;
        const focusedId = root.contains(document.activeElement) ? document.activeElement.id : '';
        if (state.rosterError) {
            const retry = el('button', { type: 'button', class: 'v-btn' }, t('retry'));
            retry.addEventListener('click', () => { load(); });
            root.replaceChildren(el('p', { role: 'alert' }, t('loadFailed')), retry);
            return;
        }
        if (!state.roster) { root.replaceChildren(el('p', { role: 'status' }, t('loading'))); return; }
        if (!state.roster.available) {
            root.replaceChildren(el('p', { class: 'fleet-unavailable', 'data-fleet-unavailable': true }, t('unavailable')));
            return;
        }
        const totals = state.roster.totals || { members: 0, units: 0, types: 0 };
        const all = rows();
        // wave2b:roster integration — replaceChildren(null) 은 "null" 글자를 넣으므로 빈 자리는 뺀다.
        root.replaceChildren(...[
            el('div', { class: 'fleet-notice' }, el('p', {}, t('notice'))),
            el('p', { class: 'fleet-totals', 'data-fleet-totals': true }, t('totals', { members: H.num(totals.members), units: H.num(totals.units), types: H.num(totals.types) })),
            mineBlock(),
            all.length ? filterBar(all) : null,
            el('div', { class: 'fleet-results', 'aria-live': 'polite' }, tableBlock())].filter(Boolean));
        if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
    }

    function onShow() { if (!state.loading) load(); }
    // 로그인 확인은 여러 번 알려 온다('확인 중' → '확인됨'). 보는 사람의 종류가 바뀐 때만 다시 받는다.
    let lastView = core.view();
    function onAuthChange() {
        const now = core.view();
        if (now === lastView) return;
        lastView = now;
        core.reset();
        state.mine = null;
        state.confirmClear = false;
        if (active()) load();
    }

    window.addEventListener('hashchange', () => { if (active()) onShow(); });
    window.VOLT_I18N?.onChange?.(() => { if (mount()?.firstChild) draw(); });
    load();

    window.VOLT_FLEET_SHIPS = { render: draw, reload: load, onAuthChange };
})();
