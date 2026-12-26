/**
 * wave2b:roster — 함대 보유 함선 (#fleet-ships) — window.VOLT_FLEET_SHIPS
 *
 * 함대 멤버가 등록한 보유 함선을 함선별로 모아 보여 주고, 커뮤니티 멤버에게는 "내 보유 함선" 편집 칸을 더한다.
 * - 자료: /api/fleet/roster(집계), /api/me/ships(내 목록). 규칙은 functions/_shared/fleet-roster.js.
 * - 손님·커뮤니티 역할 없는 계정에는 함선별 수만 보인다. 이름은 커뮤니티 멤버에게만, 본인이 공개를 고른 멤버만 보인다.
 * - 서버 테이블이 아직 없으면 짧은 안내만 두고 나머지는 숨긴다.
 * - 함선 이름 · 제조사 · 역할은 함선DB 자료를 그대로 쓴다(js/fleet-core.js).
 * - 함대 통계(역할 · 규모 · 제조사별)는 서버의 함선별 수에 함선DB 분류를 붙여 여기서 묶는다.
 * - 함선별 보유 멤버(#fleet-ships?ship=<id>)는 /api/fleet/roster?ship= 로 받는다(이름 규칙은 위와 같다).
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
            notice: '멤버 이름은 로그인한 커뮤니티 멤버에게만, 본인이 공개를 고른 경우에만 보입니다.',
            totals: '등록 멤버 {members}명 · 함선 {units}척 · {types}종',
            lockedLabel: '커뮤니티 멤버 전용',
            lockedTitle: '함선 이름과 함대 통계는 커뮤니티 멤버에게만 열립니다',
            lockedSignedOut: '디스코드로 로그인하면 커뮤니티 멤버 역할을 확인하고 이 화면으로 돌아옵니다.',
            lockedMissingRole: '이 계정에서 커뮤니티 멤버 역할이 확인되지 않았습니다. 디스코드에서 역할을 받은 뒤 권한 다시 확인을 눌러 주세요.',
            lockedChecking: '로그인과 멤버 권한을 확인하고 있습니다.',
            lockedFailed: '함선 자료를 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.',
            join: '함대 Discord 참여',
            recheck: '권한 다시 확인',
            filters: '필터',
            search: '목록에서 함선 찾기',
            searchPlaceholder: '예: 허큘리스, 프로스펙터',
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
            shipsEmpty: '고를 수 있는 함선이 없습니다',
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
            statsTitle: '함대 통계',
            statMembers: '등록 멤버',
            statUnits: '전체 함선',
            statTypes: '함선 종류',
            statMembersValue: '{n}명',
            statUnitsValue: '{n}척',
            statTypesValue: '{n}종',
            byRole: '역할별',
            bySize: '규모별',
            byMaker: '제조사별',
            groupValue: '{units}척 · {types}종',
            groupShare: '전체 함선의 {pct}%',
            groupOther: '그 밖 {n}개 분류',
            groupUnknown: '분류 없음',
            lookupTitle: '함선별 보유 멤버',
            lookupHint: '함선을 고르면 그 함선을 등록한 멤버 수를 보여 줍니다.',
            lookupSearch: '함선별 보유 멤버 찾기',
            lookupPlaceholder: '함선 이름 입력',
            lookupSelect: '함선 선택',
            lookupLoading: '보유 멤버를 불러오는 중…',
            lookupFailed: '보유 멤버를 불러오지 못했습니다.',
            lookupNone: '이 함선을 등록한 멤버가 없습니다.',
            lookupCount: '보유 멤버 {owners}명 · 함선 {units}척',
            lookupNamed: '이름 공개 멤버',
            lookupMore: '외 {n}명',
            lookupHidden: '이름 비공개 멤버 {n}명',
            lookupGuest: '멤버 이름은 로그인한 커뮤니티 멤버에게만, 본인이 공개를 고른 경우에만 보입니다.',
        },
        en: {
            loading: 'Loading fleet ships…',
            loadFailed: 'Could not load fleet ships.',
            retry: 'Retry',
            unavailable: 'Fleet ships is not available yet.',
            notice: 'Member names are shown only to logged-in community members, and only for members who chose to show them.',
            totals: '{members} members · {units} ships · {types} types',
            lockedLabel: 'Community members only',
            lockedTitle: 'Ship names and fleet statistics are open to community members only',
            lockedSignedOut: 'Log in with Discord to check your community member role and come back to this screen.',
            lockedMissingRole: 'The community member role was not found on this account. Get the role on Discord, then press Check access again.',
            lockedChecking: 'Checking your login and member access.',
            lockedFailed: 'Could not load the ship data. Check your connection and try again.',
            join: 'Join the fleet Discord',
            recheck: 'Check access again',
            filters: 'Filters',
            search: 'Find a ship in the list',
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
            shipsEmpty: 'No ships to choose from',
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
            statsTitle: 'Fleet statistics',
            statMembers: 'Members registered',
            statUnits: 'Total ships',
            statTypes: 'Ship types',
            statMembersValue: '{n}',
            statUnitsValue: '{n}',
            statTypesValue: '{n}',
            byRole: 'By role',
            bySize: 'By size',
            byMaker: 'By manufacturer',
            groupValue: 'Ships: {units} · Types: {types}',
            groupShare: '{pct}% of all ships',
            groupOther: 'Other groups ({n})',
            groupUnknown: 'Unclassified',
            lookupTitle: 'Who owns this ship',
            lookupHint: 'Pick a ship to see how many members registered it.',
            lookupSearch: 'Find owners by ship',
            lookupPlaceholder: 'Type a ship name',
            lookupSelect: 'Ship',
            lookupLoading: 'Loading owners…',
            lookupFailed: 'Could not load the owners.',
            lookupNone: 'No member has registered this ship.',
            lookupCount: 'Owners: {owners} · Ships: {units}',
            lookupNamed: 'Members shown',
            lookupMore: 'and {n} more',
            lookupHidden: 'Members with hidden names: {n}',
            lookupGuest: 'Member names are shown only to logged-in community members, and only for members who chose to show them.',
        },
    };
    const t = (key, vars) => String(TEXT[lang()][key] ?? TEXT.ko[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => (vars && Object.hasOwn(vars, name) ? String(vars[name]) : ''));

    const state = {
        roster: null, rosterError: false, loading: false,
        // 함선DB 자료(이름 · 제조사 · 역할)를 받았는지. 커뮤니티 멤버 전용이라 손님 · 역할 없는 계정은 false 다.
        shipsReady: false,
        mine: null, busy: false, confirmClear: false, status: '',
        q: '', maker: '', role: '', sort: 'units', pickQuery: '',
        // 함선별 보유 멤버 조회: 고른 함선 · 받은 응답 · 진행 중 표시 · 검색어. 주소(#fleet-ships?ship=)와 함께 간다.
        lookupShip: '', lookup: null, lookupLoading: false, lookupFailed: false, lookupQuery: '',
    };
    const SHIP_ID = /^[a-z0-9][a-z0-9_-]{0,79}$/;
    const GROUP_ROWS = 8;
    const MAX_LOOKUP_OPTIONS = 300;

    const mount = () => document.getElementById('fleet-ships-app');
    const active = () => Boolean(document.getElementById('fleet-ships')?.classList.contains('active'));

    async function load() {
        state.loading = true;
        state.rosterError = false;
        draw();
        const [result, shipsOk] = await Promise.all([core.request(ROSTER_API), core.ensureShips()]);
        state.loading = false;
        state.shipsReady = shipsOk === true;
        if (!result.ok || !result.data) { state.rosterError = true; draw(); return; }
        state.roster = result.data;
        if (core.view() === 'member' && state.roster.available) state.mine = await core.myShips();
        else state.mine = null;
        draw();
        syncLookupRoute();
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
            if (state.lookupShip) fetchLookup(state.lookupShip);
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
            // data-label: 휴대폰에서는 줄마다 카드로 쌓고 칸 이름을 앞에 붙인다(css/fleet-ships.css).
            el('td', { class: 'fleet-col-maker', 'data-label': t('colMaker') }, row.meta.maker || '—'),
            el('td', { class: 'fleet-col-role', 'data-label': t('colRole') }, row.meta.roleLabel || '—'),
            el('td', { class: 'is-num fleet-col-units', 'data-label': t('colUnits') }, t('units', { n: H.num(row.units) })),
            el('td', { class: 'is-num fleet-col-owners', 'data-label': t('colOwners') }, t('owners', { n: H.num(row.owners) })),
            showNames ? el('td', { class: 'fleet-names', 'data-label': t('colNames') }, (row.names || []).join(', ') || '—') : null));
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

    // ── 함대 통계 ─────────────────────────────────────────────────────────
    // 서버는 함선별 수(GROUP BY ship_id)만 준다. 역할 · 규모 · 제조사는 함선DB 자료로 여기서 묶는다(함선 종류 수만큼, 수백 개 이하).
    function groupBy(all, keyOf, labelOf, rankOf) {
        const groups = new Map();
        for (const row of all) {
            const key = keyOf(row) || '';
            const entry = groups.get(key) || { key, label: key ? labelOf(row) : t('groupUnknown'), units: 0, types: 0, rank: key ? rankOf(row) : 999 };
            entry.units += row.units;
            entry.types += 1;
            groups.set(key, entry);
        }
        return [...groups.values()];
    }
    function statList(id, title, groups, total, ordered) {
        const sorted = ordered
            ? groups.sort((a, b) => a.rank - b.rank || b.units - a.units)
            : groups.sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.units - a.units || b.types - a.types || a.label.localeCompare(b.label, lang()));
        const shown = sorted.slice(0, GROUP_ROWS);
        const rest = sorted.slice(GROUP_ROWS);
        if (rest.length) shown.push({ key: '__other', label: t('groupOther', { n: H.num(rest.length) }), units: rest.reduce((sum, entry) => sum + entry.units, 0), types: rest.reduce((sum, entry) => sum + entry.types, 0) });
        const items = shown.map((entry) => {
            const pct = total ? Math.round((entry.units / total) * 100) : 0;
            const bar = el('span', { class: 'fleet-stat-bar', 'aria-hidden': 'true' }, el('span', {}));
            bar.firstChild.style.setProperty('--fleet-share', `${Math.max(0, Math.min(100, pct))}%`);
            return el('li', { class: 'fleet-stat-row', 'data-fleet-stat-group': entry.key || 'none', title: t('groupShare', { pct }) },
                el('span', { class: 'fleet-stat-label' }, entry.label),
                el('span', { class: 'fleet-stat-value' }, t('groupValue', { units: H.num(entry.units), types: H.num(entry.types) })),
                // 막대는 화면 읽기 도구에 보이지 않으므로 비율을 숨은 글로 함께 둔다(title 은 마우스 사용자만 본다).
                el('span', { class: 'sr-only', 'data-fleet-stat-share': true }, ` · ${t('groupShare', { pct })}`),
                bar);
        });
        return el('div', { class: 'fleet-stat-card', 'data-fleet-stat': id },
            el('h4', { id: `fleet-stat-${id}` }, title),
            el('ul', { class: 'fleet-stat-list', 'aria-labelledby': `fleet-stat-${id}` }, items));
    }
    function statsBlock(all, totals) {
        const tile = (label, value) => el('div', { class: 'fleet-stat-tile' }, el('span', {}, label), el('strong', {}, value));
        const total = all.reduce((sum, row) => sum + row.units, 0);
        return el('section', { class: 'fleet-stats', 'aria-labelledby': 'fleet-stats-title', 'data-fleet-stats': true },
            el('h3', { id: 'fleet-stats-title' }, t('statsTitle')),
            el('div', { class: 'fleet-stat-tiles' },
                tile(t('statMembers'), t('statMembersValue', { n: H.num(totals.members) })),
                tile(t('statUnits'), t('statUnitsValue', { n: H.num(totals.units) })),
                tile(t('statTypes'), t('statTypesValue', { n: H.num(totals.types) }))),
            all.length ? el('div', { class: 'fleet-stat-cards' },
                statList('role', t('byRole'), groupBy(all, (row) => row.meta.role, (row) => row.meta.roleLabel, () => 0), total, false),
                statList('size', t('bySize'), groupBy(all, (row) => row.meta.sizeKey, (row) => row.meta.sizeLabel, (row) => row.meta.sizeRank), total, true),
                statList('maker', t('byMaker'), groupBy(all, (row) => row.meta.makerKey, (row) => row.meta.maker, () => 0), total, false)) : null);
    }

    // ── 함선별 보유 멤버 ──────────────────────────────────────────────────
    // 이름은 서버가 커뮤니티 멤버에게만, 본인이 공개를 고른 멤버만 준다(손님 · 역할 없는 계정은 수만 받는다).
    let lookupToken = 0;
    async function fetchLookup(ship) {
        const token = ++lookupToken;
        state.lookupLoading = true;
        state.lookupFailed = false;
        drawLookupResult();
        const result = await core.request(`${ROSTER_API}?ship=${encodeURIComponent(ship)}`);
        if (token !== lookupToken) return;
        state.lookupLoading = false;
        if (result.ok && result.data?.available && result.data.ship === ship) state.lookup = result.data;
        else { state.lookup = null; state.lookupFailed = true; }
        drawLookupResult();
    }
    function selectLookup(ship, { route = true } = {}) {
        state.lookupShip = ship;
        state.lookup = null;
        if (route && H.writeHash) H.writeHash('fleet-ships', { ship });
        if (ship) fetchLookup(ship);
        else { lookupToken += 1; state.lookupLoading = false; state.lookupFailed = false; drawLookupResult(); }
    }
    // 주소의 ?ship= 을 읽는다(함선DB · 로드아웃에서 "함대 보유 현황"으로 들어온 경우).
    function syncLookupRoute() {
        const raw = String(H.readHash?.('fleet-ships')?.ship || '').toLowerCase();
        const ship = SHIP_ID.test(raw) ? raw : '';
        if (!ship || ship === state.lookupShip) return;
        state.lookupQuery = '';
        const select = document.getElementById('fleet-lookup-ship');
        const search = document.getElementById('fleet-lookup-search');
        if (search) search.value = '';
        selectLookup(ship, { route: false });
        if (select) fillLookupOptions(select);
        if (active()) document.querySelector('[data-fleet-lookup]')?.scrollIntoView?.({ block: 'start' });
    }
    // 선택 칸의 첫 줄. 받기를 마쳤는데 목록이 비었으면 "불러오는 중"으로 남기지 않는다.
    function choicesLabel(choices) {
        if (choices.length) return t('shipSelectNone');
        return state.loading ? t('shipsLoading') : t('shipsEmpty');
    }
    function fillLookupOptions(select) {
        const query = state.lookupQuery.trim().toLowerCase();
        const choices = core.shipChoices();
        const options = choices.filter((ship) => !query || ship.name.toLowerCase().includes(query) || ship.id.includes(query)).slice(0, MAX_LOOKUP_OPTIONS);
        // 주소로 고른 함선이 목록(검색 결과)에 없어도 선택값으로 남긴다.
        if (state.lookupShip && !options.some((ship) => ship.id === state.lookupShip)) options.unshift({ id: state.lookupShip, name: core.shipName(state.lookupShip) });
        select.replaceChildren(el('option', { value: '' }, choicesLabel(choices)),
            ...options.map((ship) => el('option', { value: ship.id }, ship.name)));
        select.value = state.lookupShip;
    }
    function lookupResult() {
        if (!state.lookupShip) return [];
        if (state.lookupLoading) return [el('p', { class: 'fleet-lookup-status' }, t('lookupLoading'))];
        if (state.lookupFailed || !state.lookup) return [el('p', { class: 'fleet-lookup-status' }, t('lookupFailed'))];
        const data = state.lookup;
        const parts = [el('p', { class: 'fleet-lookup-count', 'data-fleet-lookup-count': true },
            el('strong', {}, core.shipName(data.ship)), ' — ',
            data.owners ? t('lookupCount', { owners: H.num(data.owners), units: H.num(data.units) }) : t('lookupNone'))];
        if (!data.owners) return parts;
        if (data.viewer === 'member' && Array.isArray(data.names)) {
            const more = Math.max(0, (Number(data.namedCount) || 0) - data.names.length);
            if (data.names.length) {
                parts.push(el('div', { class: 'fleet-lookup-names' },
                    el('span', { class: 'fleet-lookup-label' }, t('lookupNamed')),
                    el('ul', { 'data-fleet-lookup-names': true }, data.names.map((name) => el('li', {}, name)), more ? el('li', { class: 'is-more' }, t('lookupMore', { n: H.num(more) })) : null)));
            }
            if (Number(data.hiddenCount) > 0) parts.push(el('p', { class: 'fleet-lookup-hidden', 'data-fleet-lookup-hidden': true }, t('lookupHidden', { n: H.num(data.hiddenCount) })));
        } else {
            parts.push(el('p', { class: 'fleet-lookup-hidden' }, t('lookupGuest')));
        }
        return parts;
    }
    // 결과의 첫 줄(불러오는 중 · 실패 · 보유 수)만 알림 영역에 둔다. 이름 목록(최대 50명)까지 다시 읽지 않게.
    function lookupHolders(parts = lookupResult()) {
        return [el('div', { class: 'fleet-lookup-live', role: 'status', 'data-fleet-lookup-live': true }, parts.slice(0, 1)),
            el('div', { class: 'fleet-lookup-details', 'data-fleet-lookup-details': true }, parts.slice(1))];
    }
    function drawLookupResult() {
        const root = mount();
        const live = root?.querySelector('[data-fleet-lookup-live]');
        const details = root?.querySelector('[data-fleet-lookup-details]');
        if (!live || !details) return;
        const parts = lookupResult();
        live.replaceChildren(...parts.slice(0, 1));
        details.replaceChildren(...parts.slice(1));
    }
    function lookupBlock() {
        const search = el('input', { id: 'fleet-lookup-search', class: 'v-field', type: 'search', autocomplete: 'off', placeholder: t('lookupPlaceholder'), value: state.lookupQuery });
        const select = el('select', { id: 'fleet-lookup-ship', class: 'v-field' });
        fillLookupOptions(select);
        search.addEventListener('input', () => {
            state.lookupQuery = search.value;
            fillLookupOptions(select);
        });
        select.addEventListener('change', () => selectLookup(select.value));
        return el('section', { class: 'fleet-lookup', 'aria-labelledby': 'fleet-lookup-title', 'data-fleet-lookup': true },
            el('h3', { id: 'fleet-lookup-title' }, t('lookupTitle')),
            el('p', { class: 'fleet-mine-hint' }, t('lookupHint')),
            el('div', { class: 'fleet-filters' },
                el('label', { class: 'fleet-field', for: 'fleet-lookup-search' }, el('span', {}, t('lookupSearch')), search),
                el('label', { class: 'fleet-field', for: 'fleet-lookup-ship' }, el('span', {}, t('lookupSelect')), select)),
            el('div', { class: 'fleet-lookup-result', 'data-fleet-lookup-result': true }, lookupHolders()));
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
            select.replaceChildren(el('option', { value: '' }, choicesLabel(choices)),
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

    // 함선 자료 상태: 'ready' · 'checking'(로그인 확인 중) · 'signedOut' · 'missingRole' · 'failed'.
    // 함선DB 자료는 서버가 커뮤니티 멤버(또는 공개 정책)에게만 준다(main.js loadShipData → ensureCanonicalShips).
    function shipAccess() {
        if (state.shipsReady) return 'ready';
        const auth = window.VOLT_APP?.getAuth?.();
        if (!auth || auth.status === 'loading' || auth.status === 'unknown') return 'checking';
        if (auth.status !== 'ready') return 'failed';
        if (auth.communityTools !== true) return auth.loggedIn ? 'missingRole' : 'signedOut';
        return 'failed';
    }

    // '권한 다시 확인': 함선DB(#ships) 잠금 안내의 같은 단추가 부르는 확인(main.js recheckAccessNow, refresh=1)을 그대로 쓴다.
    // 그 단추가 없으면(정책이 바뀐 경우 등) 화면을 새로 연다.
    function recheckAccess() {
        const button = document.querySelector('#ships .community-gate .community-gate-actions button');
        if (button && !button.disabled) { button.click(); return; }
        window.location.reload();
    }

    function lockedBlock(access) {
        const statusKey = { checking: 'lockedChecking', signedOut: 'lockedSignedOut', missingRole: 'lockedMissingRole', failed: 'lockedFailed' }[access] || 'lockedFailed';
        const actions = el('div', { class: 'fleet-locked-actions' });
        if (access === 'signedOut') {
            actions.append(el('a', { class: 'v-btn is-primary', href: '/auth/discord/login?returnTo=' + encodeURIComponent('/#fleet-ships') }, t('login')));
        }
        if (access === 'signedOut' || access === 'missingRole') {
            actions.append(el('a', { class: access === 'missingRole' ? 'v-btn is-primary' : 'v-btn', href: 'https://discord.gg/volt-starcitizen', target: '_blank', rel: 'noopener noreferrer' }, t('join')));
        }
        if (access === 'missingRole' || access === 'failed') {
            const recheck = el('button', { type: 'button', class: 'v-btn', 'data-fleet-recheck': true }, access === 'failed' ? t('retry') : t('recheck'));
            recheck.addEventListener('click', () => { if (access === 'failed' && window.VOLT_APP?.getAuth?.()?.status === 'ready') load(); else recheckAccess(); });
            actions.append(recheck);
        }
        return el('section', { class: 'fleet-locked', 'aria-labelledby': 'fleet-locked-title', 'data-fleet-locked': access },
            el('p', { class: 'fleet-locked-label' }, t('lockedLabel')),
            el('h3', { id: 'fleet-locked-title' }, t('lockedTitle')),
            el('p', { class: 'fleet-locked-status', role: 'status' }, t(statusKey)),
            actions.childElementCount ? actions : null);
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
        const totalsLine = el('p', { class: 'fleet-totals', 'data-fleet-totals': true }, t('totals', { members: H.num(totals.members), units: H.num(totals.units), types: H.num(totals.types) }));
        // 함선DB 자료가 없으면 함선 ID · "분류 없음"만 남는 표와 통계를 그리지 않고, 잠금 안내와 전체 수만 둔다.
        const access = shipAccess();
        if (access !== 'ready') {
            root.replaceChildren(el('div', { class: 'fleet-notice' }, el('p', {}, t('notice'))), totalsLine, lockedBlock(access));
            if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
            return;
        }
        const all = rows();
        // wave2b:roster integration — replaceChildren(null) 은 "null" 글자를 넣으므로 빈 자리는 뺀다.
        root.replaceChildren(...[
            el('div', { class: 'fleet-notice' }, el('p', {}, t('notice'))),
            totalsLine,
            statsBlock(all, totals),
            lookupBlock(),
            mineBlock(),
            all.length ? filterBar(all) : null,
            el('div', { class: 'fleet-results', 'aria-live': 'polite' }, tableBlock())].filter(Boolean));
        if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
    }

    function onShow() { if (!state.loading) load(); }
    // 로그인 확인은 여러 번 알려 온다('확인 중' → '확인됨'). 보는 사람의 종류가 바뀐 때만 다시 받는다.
    // 함선 자료를 받을 수 있는지(communityTools)도 함께 본다. 확인 실패(error) → 확인됨으로 바뀐 때도 다시 받는다.
    const viewKey = () => {
        const auth = window.VOLT_APP?.getAuth?.();
        return `${core.view()}|${auth?.status || ''}|${auth?.communityTools === true}`;
    };
    let lastView = viewKey();
    function onAuthChange() {
        const now = viewKey();
        if (now === lastView) return;
        lastView = now;
        core.reset();
        state.mine = null;
        state.confirmClear = false;
        if (active()) load();
    }

    // 다시 들어올 때마다 집계를 새로 받고, 끝나면 주소의 ?ship= 을 읽는다(load → syncLookupRoute).
    window.addEventListener('hashchange', () => { if (active()) onShow(); });
    window.VOLT_I18N?.onChange?.(() => { if (mount()?.firstChild) draw(); });
    load();

    window.VOLT_FLEET_SHIPS = { render: draw, reload: load, onAuthChange };
})();
