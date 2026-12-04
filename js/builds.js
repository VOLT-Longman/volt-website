/**
 * VOLT 빌드 모음 (#builds) — window.VOLT_BUILDS  (wave2b:builds)
 *
 * 멤버가 함선 로드아웃에서 공개한 구성을 함선 · 목적 · 운영진 추천으로 걸러 보고, 로드아웃에서 바로 연다.
 * 로드: index.html 에 없다. #builds 를 처음 열 때 VOLT_HELPER.loadTool('builds') 이 받는다(js/helper-common.js TABS).
 * 서버: /api/builds (functions/_shared/shared-builds.js). 테이블이 아직 없으면 available:false → 짧은 안내만 보인다.
 * 이름 자료: data/loadout/index.json · ko.json · meta.json(함선 이름 · 지금 게임 빌드)은 커뮤니티 도구를 쓸 수 있는 방문자만 받는다.
 *           받지 못하면 함선 id 를 그대로 적는다(이름을 지어 내지 않는다). data/build-info.json 은 빌드 → 공개 패치 이름.
 *
 * 주소: #builds?ship=<함선 id>&purpose=<목적>&pick=1&mine=1&sort=votes   (모르는 값은 조용히 무시)
 *
 * 규칙
 * - 작성자 이름은 서버가 로그인한 커뮤니티 멤버에게만, 작성자가 고른 경우에만 보낸다. 없으면 "VOLT 멤버".
 * - 공개한 때의 게임 빌드가 지금 로드아웃 자료보다 이전이면 "이전 빌드 기준"으로만 적는다(맞는지 · 안 맞는지는 말하지 않는다).
 * - "로드아웃에서 열기"는 로드아웃의 공유 링크와 같은 주소(?loadout=&set=&off=&op=#loadout)를 만들어 연다.
 * - 멤버 추천(wave4:build-votes): 서버가 voting:true 로 답할 때만 추천 단추 · 정렬 · "이 함선의 인기 빌드"를 보인다
 *   (build_votes 가 아직 없으면 예전 화면 그대로). 단추는 커뮤니티 멤버에게, 남의 빌드에만 있다. 누가 추천했는지는 받지 않는다.
 * - DOM 은 createElement/textContent 로만 만든다(HTML 문자열을 넣지 않는다).
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const el = H.el;
    const lang = () => (window.VOLT_I18N?.getLang?.() === 'en' ? 'en' : 'ko');
    const API = '/api/builds';
    const PURPOSES = ['combat', 'cargo', 'mining', 'exploration', 'rescue', 'racing', 'other'];
    const SHIP_ID = /^[a-z0-9_]{1,80}$/;
    const SORTS = ['votes'];
    const TIMEOUT_MS = 20000;

    const TEXT = {
        ko: {
            loading: '빌드 모음을 불러오는 중…',
            loadFailed: '빌드 모음을 불러오지 못했습니다.',
            retry: '다시 시도',
            unavailable: '빌드 모음은 아직 준비 중입니다.',
            filters: '필터',
            ship: '함선',
            allShips: '전체 함선',
            purpose: '목적',
            allPurposes: '전체 목적',
            pickOnly: '운영진 추천만',
            mineOnly: '내가 공개한 빌드',
            staffPick: '운영진 추천',
            hidden: '숨김 처리됨 · 나에게만 보임',
            member: 'VOLT 멤버',
            changed: '{count}곳 변경',
            build: '게임 빌드 {label}',
            patchName: '{patch} (빌드 {build})',
            buildOnly: '{version}',
            olderBuild: '이전 빌드 기준',
            olderHint: '지금 로드아웃 자료({current})보다 이전 게임 빌드에서 공개한 구성입니다. 바뀐 부품은 로드아웃에서 열 때 다시 확인해 주세요.',
            noBuild: '게임 빌드 기록 없음',
            open: '로드아웃에서 열기',
            opening: '여는 중…',
            openFailed: '구성을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
            gone: '이 빌드는 더 이상 공개되어 있지 않습니다.',
            remove: '삭제',
            removeAsk: '빌드 모음에서 삭제할까요? 되돌릴 수 없습니다.',
            removeConfirm: '삭제 확인',
            cancel: '취소',
            removed: '빌드 모음에서 삭제했습니다.',
            removeFailed: '삭제하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
            empty: '조건에 맞는 공개 빌드가 없습니다.',
            emptyAll: '아직 공개된 빌드가 없습니다.',
            howMember: '함선 로드아웃의 「저장·불러오기」에서 지금 구성이나 계정에 저장한 로드아웃을 빌드 모음에 공개할 수 있습니다.',
            howGuest: 'VOLT 디스코드 커뮤니티 멤버는 로그인한 뒤 함선 로드아웃에서 구성을 공개할 수 있습니다. 작성자 이름은 로그인한 멤버에게만 보입니다.',
            more: '더 보기',
            count: '{n}개',
            dated: '{date} 공개',
            sort: '정렬',
            sortNew: '최신순',
            sortVotes: '추천 많은 순',
            vote: '추천',
            votes: '추천 {n}',
            voteFor: '{title} 추천 (현재 {n})',
            voteFailed: '추천을 반영하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
            voteUnavailable: '빌드 추천은 아직 준비 중입니다.',
            popular: '이 함선의 인기 빌드',
            popularHint: '멤버 추천이 많은 순서입니다.',
        },
        en: {
            loading: 'Loading the build gallery…',
            loadFailed: 'Could not load the build gallery.',
            retry: 'Retry',
            unavailable: 'The build gallery is not available yet.',
            filters: 'Filters',
            ship: 'Ship',
            allShips: 'All ships',
            purpose: 'Purpose',
            allPurposes: 'All purposes',
            pickOnly: 'Staff picks only',
            mineOnly: 'My shared builds',
            staffPick: 'Staff pick',
            hidden: 'Hidden · visible to you only',
            member: 'VOLT member',
            changed: '{count} changed',
            build: 'Game build {label}',
            patchName: '{patch} (build {build})',
            buildOnly: '{version}',
            olderBuild: 'Older game build',
            olderHint: 'Shared on an earlier game build than the current loadout data ({current}). Check changed parts when you open it in the loadout editor.',
            noBuild: 'No game build recorded',
            open: 'Open in loadout',
            opening: 'Opening…',
            openFailed: 'Could not load this setup. Try again shortly.',
            gone: 'This build is no longer shared.',
            remove: 'Delete',
            removeAsk: 'Delete from the build gallery? This cannot be undone.',
            removeConfirm: 'Confirm delete',
            cancel: 'Cancel',
            removed: 'Deleted from the build gallery.',
            removeFailed: 'Could not delete. Try again shortly.',
            empty: 'No shared builds match these filters.',
            emptyAll: 'No builds have been shared yet.',
            howMember: 'In the ship loadout editor, use Save & load to share the current setup or a loadout saved to your account.',
            howGuest: 'VOLT Discord community members can log in and share setups from the ship loadout editor. Author names are shown to logged-in members only.',
            more: 'Show more',
            count: '{n}',
            dated: 'shared {date}',
            sort: 'Sort',
            sortNew: 'Newest',
            sortVotes: 'Most upvoted',
            vote: 'Upvote',
            votes: 'Upvotes: {n}',
            voteFor: 'Upvote {title} (currently {n})',
            voteFailed: 'Could not save your upvote. Try again shortly.',
            voteUnavailable: 'Build upvotes are not available yet.',
            popular: 'Popular builds for this ship',
            popularHint: 'Ordered by member upvotes.',
        },
    };
    const t = H.translator(TEXT);
    const PURPOSE_NAMES = {
        combat: { ko: '전투', en: 'Combat' }, cargo: { ko: '화물', en: 'Cargo' }, mining: { ko: '채광', en: 'Mining' },
        exploration: { ko: '탐사', en: 'Exploration' }, rescue: { ko: '구조', en: 'Rescue' }, racing: { ko: '레이싱', en: 'Racing' }, other: { ko: '기타', en: 'Other' },
    };
    const purposeName = (key) => PURPOSE_NAMES[key]?.[lang()] || key;

    const state = {
        filters: { ship: '', purpose: '', pick: false, mine: false, sort: '' },
        items: [], ships: [], page: 1, hasMore: false, member: false, available: true,
        voting: false, popular: [], voteBusy: new Set(),
        status: 'idle', error: false, request: 0, names: null, info: null, current: '',
        opening: '', confirmDelete: '', busy: false, message: '', authKey: '',
    };
    const mount = () => document.getElementById('builds-app');
    const host = () => document.getElementById('builds');
    const active = () => host()?.classList.contains('active');

    // ── 이름 · 빌드 자료 ──────────────────────────────────────────────────
    function canReadLoadoutData() {
        const auth = window.VOLT_APP?.getAuth?.();
        return auth?.communityTools === true;
    }
    let namesRequested = false;
    function loadNames() {
        if (!namesRequested) {
            // build-info 는 누구나 받을 수 있는 공개 자료다(빌드 → 공개 패치 이름).
            H.loadJson('/data/build-info.json').then((info) => { state.info = info; draw(); }, () => {});
        }
        if (namesRequested || !canReadLoadoutData()) return;
        namesRequested = true;
        Promise.all([H.loadJson('/data/loadout/index.json'), H.loadJson('/data/loadout/ko.json').catch(() => null), H.loadJson('/data/loadout/meta.json').catch(() => null)])
            .then(([index, ko, meta]) => {
                const names = {};
                for (const ship of Array.isArray(index?.ships) ? index.ships : []) names[ship.cls] = { en: ship.name, ko: ko?.ships?.[ship.cls] || '' };
                state.names = names;
                state.aliases = index?.aliases || {};
                state.current = typeof meta?.gameVersion === 'string' ? meta.gameVersion : '';
                draw();
            }, () => { namesRequested = false; });
    }
    function shipName(id) {
        const cls = state.aliases?.[id] || id;
        const entry = state.names?.[cls];
        if (!entry) return id;
        return (lang() === 'ko' && entry.ko) || entry.en || id;
    }
    function buildLabel(version) {
        const row = state.info?.builds?.[version];
        const patch = row?.confirmed === true && typeof row.patch === 'string' && row.patch ? row.patch : '';
        return patch ? t('patchName', { patch, build: String(row.build || version.split('.').pop()) }) : t('buildOnly', { version });
    }
    // a 가 b 보다 이전 빌드면 true. 숫자 네 칸을 앞에서부터 견준다.
    function olderBuild(a, b) {
        if (!a || !b || a === b) return false;
        const left = a.split('.').map(Number);
        const right = b.split('.').map(Number);
        for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
            const diff = (left[index] || 0) - (right[index] || 0);
            if (diff) return diff < 0;
        }
        return false;
    }

    // ── 주소 ───────────────────────────────────────────────────────────────
    function readRoute() {
        const params = H.readHash('builds');
        const ship = String(params.ship || '').toLowerCase();
        return { ship: SHIP_ID.test(ship) ? ship : '', purpose: PURPOSES.includes(params.purpose) ? params.purpose : '', pick: params.pick === '1', mine: params.mine === '1', sort: SORTS.includes(params.sort) ? params.sort : '' };
    }
    function writeRoute() {
        const { ship, purpose, pick, mine, sort } = state.filters;
        const hash = H.buildHash('builds', { ship, purpose, pick: pick ? '1' : '', mine: mine ? '1' : '', sort });
        if (window.location.hash !== hash) window.history.replaceState(window.history.state, '', hash);
    }

    // ── 서버 ───────────────────────────────────────────────────────────────
    async function call(path, { method = 'GET', body } = {}) {
        const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TIMEOUT_MS) : undefined;
        const loggedIn = window.VOLT_APP?.getAuth?.()?.loggedIn === true;
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        const response = await fetch(path, { method, credentials: 'same-origin', cache: loggedIn || method !== 'GET' ? 'no-store' : 'default', headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
        let data = null;
        try { data = await response.json(); } catch (_error) { /* 본문 없는 응답 */ }
        return { ok: response.ok, status: response.status, data };
    }
    function listPath(page) {
        const { ship, purpose, pick, mine, sort } = state.filters;
        const query = new URLSearchParams();
        if (ship) query.set('ship', ship);
        if (purpose) query.set('purpose', purpose);
        if (pick) query.set('pick', '1');
        if (mine && state.member) query.set('mine', '1');
        if (sort) query.set('sort', sort);
        if (page > 1) query.set('page', String(page));
        const tail = query.toString();
        return tail ? `${API}?${tail}` : API;
    }
    async function load(page = 1) {
        const request = ++state.request;
        state.status = 'loading'; state.error = false;
        if (page === 1) draw();
        loadNames();
        try {
            const result = await call(listPath(page));
            if (request !== state.request) return;
            if (!result.ok) throw new Error(`Builds ${result.status}`);
            const data = result.data || {};
            if (data.available !== true) { state.available = false; state.items = []; state.popular = []; state.status = 'ready'; draw(); return; }
            state.available = true;
            state.member = data.member === true;
            // 추천은 서버가 voting:true 로 답할 때만 보인다(build_votes 미적용이면 예전 화면 그대로).
            state.voting = data.voting === true;
            // 정렬값을 지우면 주소에서도 지운다(공유 링크에 sort=votes 가 남지 않게).
            if (!state.voting && state.filters.sort) { state.filters.sort = ''; writeRoute(); }
            if (page === 1) state.popular = state.voting && Array.isArray(data.popular) ? data.popular : [];
            state.items = page === 1 ? (data.items || []) : [...state.items, ...(data.items || [])];
            if (Array.isArray(data.ships)) state.ships = data.ships;
            state.page = page; state.hasMore = data.hasMore === true;
            if (state.filters.mine && !state.member) state.filters.mine = false;
            state.status = 'ready';
        } catch (error) {
            if (request !== state.request) return;
            console.warn('Build gallery load failed', error);
            state.status = 'ready'; state.error = true;
        }
        draw();
    }

    // 로드아웃 공유 링크와 같은 모양(js/loadout.js shareUrl · js/loadout-calc.js encodeOverrides).
    function loadoutUrl(item) {
        const payload = item.payload || {};
        const url = new URL(window.location.href);
        url.search = ''; url.hash = 'loadout';
        url.searchParams.set('loadout', item.ship);
        const overrides = payload.overrides || {};
        const encoded = Object.entries(overrides).sort(([a], [b]) => a.localeCompare(b)).map(([path, id]) => `${encodeURIComponent(path)}=${encodeURIComponent(id)}`).join('&');
        if (encoded) url.searchParams.set('set', encoded);
        const off = Object.keys(payload.off || {}).filter((key) => payload.off[key] === true).sort();
        if (off.length) url.searchParams.set('off', off.join(','));
        const operation = payload.operation || {};
        if (Object.keys(operation.power || {}).length || Object.keys(operation.activeModules || {}).length) url.searchParams.set('op', JSON.stringify({ power: operation.power || {}, activeModules: operation.activeModules || {} }));
        return url.toString();
    }
    async function openInLoadout(id) {
        if (state.opening) return;
        state.opening = id; state.message = ''; draw();
        try {
            const result = await call(`${API}/${encodeURIComponent(id)}`);
            if (result.ok && result.data?.item?.payload) { window.location.assign(loadoutUrl(result.data.item)); return; }
            state.message = result.status === 404 ? t('gone') : t('openFailed');
            if (result.status === 404) { state.items = state.items.filter((item) => item.id !== id); state.popular = state.popular.filter((item) => item.id !== id); }
        } catch (error) {
            console.warn('Build open failed', error);
            state.message = t('openFailed');
        }
        state.opening = ''; draw();
        mount()?.querySelector('.builds-message')?.focus({ preventScroll: true });
    }
    async function remove(id) {
        if (state.busy) return;
        state.busy = true; draw();
        try {
            const result = await call(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (result.ok || result.status === 404) { state.items = state.items.filter((item) => item.id !== id); state.popular = state.popular.filter((item) => item.id !== id); state.message = t('removed'); state.confirmDelete = ''; }
            else state.message = t('removeFailed');
        } catch (error) {
            console.warn('Build delete failed', error);
            state.message = t('removeFailed');
        }
        state.busy = false; draw();
        mount()?.querySelector('.builds-message')?.focus({ preventScroll: true });
    }

    // 추천 · 추천 취소. 누른 즉시 화면에 반영하고, 서버 답(수 · 내 추천 여부)으로 맞춘다. 실패하면 되돌린다.
    function setVote(id, voted, votes) {
        for (const item of [...state.items, ...state.popular]) {
            if (item.id === id) { item.voted = voted; item.votes = Math.max(0, votes); }
        }
    }
    function focusVote(id, where) {
        const attribute = where === 'popular' ? 'data-builds-popular-vote' : 'data-builds-vote';
        mount()?.querySelector(`[${attribute}="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    }
    async function toggleVote(id, where) {
        if (state.voteBusy.has(id)) return;
        const item = [...state.items, ...state.popular].find((entry) => entry.id === id);
        if (!item || item.mine) return;
        const before = { voted: item.voted === true, votes: Number(item.votes) || 0 };
        const next = !before.voted;
        state.voteBusy.add(id); state.message = '';
        setVote(id, next, before.votes + (next ? 1 : -1));
        draw(); focusVote(id, where);
        try {
            const result = await call(`${API}/${encodeURIComponent(id)}/vote`, { method: next ? 'POST' : 'DELETE', body: {} });
            if (result.ok && typeof result.data?.votes === 'number') setVote(id, result.data.voted === true, result.data.votes);
            else {
                setVote(id, before.voted, before.votes);
                if (result.status === 404) {
                    state.items = state.items.filter((entry) => entry.id !== id);
                    state.popular = state.popular.filter((entry) => entry.id !== id);
                    state.message = t('gone');
                } else if (result.status === 503 && result.data?.code === 'build_votes_unavailable') {
                    state.voting = false; state.popular = []; state.message = t('voteUnavailable');
                } else state.message = t('voteFailed');
            }
        } catch (error) {
            console.warn('Build vote failed', error);
            setVote(id, before.voted, before.votes);
            state.message = t('voteFailed');
        }
        state.voteBusy.delete(id);
        draw();
        if (state.message) mount()?.querySelector('.builds-message')?.focus({ preventScroll: true });
        else focusVote(id, where);
    }

    // ── 그리기 ─────────────────────────────────────────────────────────────
    function setFilter(key, value) {
        state.filters[key] = value;
        state.message = ''; state.confirmDelete = '';
        writeRoute();
        load(1);
    }
    function filterBar() {
        const shipOptions = [...state.ships].map((row) => ({ ...row, label: shipName(row.ship) }))
            .sort((a, b) => a.label.localeCompare(b.label, lang() === 'ko' ? 'ko' : 'en'));
        if (state.filters.ship && !shipOptions.some((row) => row.ship === state.filters.ship)) shipOptions.unshift({ ship: state.filters.ship, count: 0, label: shipName(state.filters.ship) });
        const shipSelect = el('select', { id: 'builds-ship', class: 'v-field' },
            el('option', { value: '' }, t('allShips')),
            shipOptions.map((row) => el('option', { value: row.ship, selected: row.ship === state.filters.ship }, row.count ? `${row.label} (${t('count', { n: row.count })})` : row.label)));
        shipSelect.addEventListener('change', () => setFilter('ship', shipSelect.value));
        const purposeSelect = el('select', { id: 'builds-purpose', class: 'v-field' },
            el('option', { value: '' }, t('allPurposes')),
            PURPOSES.map((key) => el('option', { value: key, selected: key === state.filters.purpose }, purposeName(key))));
        purposeSelect.addEventListener('change', () => setFilter('purpose', purposeSelect.value));
        let sortField = null;
        if (state.voting) {
            const sortSelect = el('select', { id: 'builds-sort', class: 'v-field' },
                el('option', { value: '' }, t('sortNew')),
                el('option', { value: 'votes', selected: state.filters.sort === 'votes' }, t('sortVotes')));
            sortSelect.addEventListener('change', () => setFilter('sort', sortSelect.value));
            sortField = el('label', { class: 'builds-field', for: 'builds-sort' }, el('span', {}, t('sort')), sortSelect);
        }
        const chip = (key, label) => {
            const button = el('button', { type: 'button', class: 'v-chip', 'aria-pressed': state.filters[key] ? 'true' : 'false', 'data-builds-toggle': key }, label);
            button.addEventListener('click', () => setFilter(key, !state.filters[key]));
            return button;
        };
        return el('div', { class: 'builds-filters', role: 'search', 'aria-label': t('filters') },
            el('label', { class: 'builds-field', for: 'builds-ship' }, el('span', {}, t('ship')), shipSelect),
            el('label', { class: 'builds-field', for: 'builds-purpose' }, el('span', {}, t('purpose')), purposeSelect),
            sortField,
            el('div', { class: 'builds-field builds-toggles', role: 'group', 'aria-label': t('filters') }, chip('pick', t('pickOnly')), state.member ? chip('mine', t('mineOnly')) : null));
    }
    // 추천 단추(커뮤니티 멤버 · 남의 빌드) 또는 추천 수 표시. where: 'list' | 'popular' (초점을 되돌릴 자리).
    function voteControl(item, where = 'list') {
        if (!state.voting || typeof item.votes !== 'number') return null;
        const count = Math.max(0, Number(item.votes) || 0);
        if (state.member && !item.mine) {
            const pressed = item.voted === true;
            const button = el('button', {
                type: 'button', class: 'v-chip builds-vote', 'aria-pressed': pressed ? 'true' : 'false',
                'aria-busy': state.voteBusy.has(item.id) ? 'true' : null,
                // 화면 읽기 도구가 "추천3"으로 붙여 읽지 않도록, 어느 빌드인지와 수를 함께 알린다.
                'aria-label': t('voteFor', { title: item.title || '', n: count }),
                [where === 'popular' ? 'data-builds-popular-vote' : 'data-builds-vote']: item.id,
            }, el('span', { class: 'builds-vote-label' }, t('vote')), el('span', { class: 'builds-vote-count' }, String(count)));
            button.addEventListener('click', () => toggleVote(item.id, where));
            return button;
        }
        // 손님 · 내 빌드: 수만 적는다(추천이 있을 때만, 내 빌드는 0개도).
        if (!count && !item.mine) return null;
        return el('span', { class: 'builds-vote-total', 'data-builds-votes': item.id }, t('votes', { n: count }));
    }
    function popularSection() {
        if (!state.voting || !state.filters.ship || state.filters.mine || !state.popular.length) return null;
        return el('section', { class: 'builds-popular', 'aria-labelledby': 'builds-popular-title', 'data-builds-popular': state.filters.ship },
            el('h3', { id: 'builds-popular-title', class: 'builds-popular-title' }, t('popular')),
            el('p', { class: 'builds-popular-hint' }, t('popularHint')),
            el('ol', { class: 'builds-popular-list' }, state.popular.map((item) => {
                const open = el('button', { type: 'button', class: 'builds-link', 'data-builds-popular-open': item.id, disabled: Boolean(state.opening) }, state.opening === item.id ? t('opening') : t('open'));
                open.addEventListener('click', () => openInLoadout(item.id));
                return el('li', { class: 'builds-popular-item', 'data-builds-popular-id': item.id },
                    el('span', { class: 'builds-popular-name' }, item.title),
                    el('span', { class: 'builds-popular-meta' }, purposeName(item.purpose), ' · ', item.author || t('member')),
                    el('span', { class: 'builds-popular-actions' }, voteControl(item, 'popular'), open));
            })));
    }
    function card(item) {
        const older = olderBuild(item.gameBuild, state.current);
        const date = Date.parse(item.createdAt || '');
        const tags = el('p', { class: 'builds-tags' },
            item.staffPick ? el('span', { class: 'builds-badge builds-badge-pick' }, t('staffPick')) : null,
            el('span', { class: 'builds-badge' }, purposeName(item.purpose)),
            item.hidden ? el('span', { class: 'builds-badge builds-badge-hidden' }, t('hidden')) : null);
        const meta = el('p', { class: 'builds-meta' },
            el('span', {}, item.author || t('member')),
            Number.isFinite(date) ? el('span', {}, t('dated', { date: new Date(date).toISOString().slice(0, 10) })) : null,
            el('span', {}, t('changed', { count: item.changed || 0 })));
        const buildLine = el('p', { class: 'builds-build', 'data-builds-older': older ? 'true' : null },
            item.gameBuild ? t('build', { label: buildLabel(item.gameBuild) }) : t('noBuild'),
            older ? el('span', { class: 'builds-badge builds-badge-older', title: t('olderHint', { current: buildLabel(state.current) }) }, t('olderBuild')) : null);
        const open = el('button', { type: 'button', class: 'v-btn builds-open', 'data-builds-open': item.id, disabled: Boolean(state.opening) }, state.opening === item.id ? t('opening') : t('open'));
        open.addEventListener('click', () => openInLoadout(item.id));
        const actions = el('div', { class: 'builds-actions' }, voteControl(item), open);
        if (item.mine) {
            if (state.confirmDelete === item.id) {
                const yes = el('button', { type: 'button', class: 'v-btn builds-danger', 'data-builds-delete-confirm': item.id, disabled: state.busy }, t('removeConfirm'));
                yes.addEventListener('click', () => remove(item.id));
                const no = el('button', { type: 'button', class: 'builds-link' }, t('cancel'));
                no.addEventListener('click', () => { state.confirmDelete = ''; draw(); });
                actions.append(el('span', { class: 'builds-ask' }, t('removeAsk')), yes, no);
            } else {
                const ask = el('button', { type: 'button', class: 'builds-link', 'data-builds-delete': item.id }, t('remove'));
                ask.addEventListener('click', () => { state.confirmDelete = item.id; draw(); mount()?.querySelector('[data-builds-delete-confirm]')?.focus(); });
                actions.append(ask);
            }
        }
        return el('li', { class: `builds-card${item.staffPick ? ' is-pick' : ''}`, 'data-builds-id': item.id },
            tags,
            el('h3', { class: 'builds-title' }, item.title),
            el('p', { class: 'builds-ship' }, shipName(item.ship)),
            item.description ? el('p', { class: 'builds-desc' }, item.description) : null,
            item.staffPick && item.pickNote ? el('p', { class: 'builds-pick-note' }, el('strong', {}, t('staffPick')), ' · ', item.pickNote) : null,
            buildLine, meta, actions);
    }
    function draw() {
        const root = mount();
        if (!root) return;
        if (!state.available) { root.replaceChildren(el('p', { class: 'v-empty builds-empty', 'data-builds-state': 'unavailable' }, t('unavailable'))); return; }
        if (state.status === 'loading' && !state.items.length) { root.replaceChildren(el('p', { role: 'status' }, t('loading'))); return; }
        if (state.error && !state.items.length) {
            const retry = el('button', { type: 'button', class: 'v-btn' }, t('retry'));
            retry.addEventListener('click', () => load(1));
            root.replaceChildren(el('p', { role: 'alert' }, t('loadFailed')), retry);
            return;
        }
        const filtered = state.filters.ship || state.filters.purpose || state.filters.pick || state.filters.mine;
        const list = state.items.length
            ? el('ul', { class: 'builds-list' }, state.items.map(card))
            : el('p', { class: 'v-empty builds-empty', role: 'status' }, filtered ? t('empty') : t('emptyAll'));
        let more = null;
        if (state.hasMore) {
            more = el('button', { type: 'button', class: 'v-btn builds-more', disabled: state.status === 'loading' }, t('more'));
            more.addEventListener('click', () => load(state.page + 1));
        }
        // wave2b:builds integration — replaceChildren(null) 은 "null" 글자를 넣으므로 빈 자리는 뺀다.
        root.replaceChildren(...[
            filterBar(),
            el('p', { class: 'builds-message', role: 'status', tabindex: '-1', hidden: !state.message }, state.message),
            popularSection(),
            list, more,
            el('p', { class: 'builds-how' }, state.member ? t('howMember') : t('howGuest'))].filter(Boolean));
    }

    function show() {
        state.filters = readRoute();
        load(1);
    }
    // 화면이 열릴 때마다 목록을 새로 받는다(로드아웃에서 막 공개한 빌드가 보이게). 메뉴 이동은 hashchange 없이 일어나므로 class 를 지켜본다.
    const section = host();
    if (section) {
        new MutationObserver(() => {
            const now = active();
            if (now && !section.dataset.buildsShown) { section.dataset.buildsShown = '1'; show(); }
            else if (!now) delete section.dataset.buildsShown;
        }).observe(section, { attributes: true, attributeFilter: ['class'] });
        if (active()) { section.dataset.buildsShown = '1'; show(); }
    }
    window.addEventListener('hashchange', () => {
        if (!active()) return;
        const next = readRoute();
        if (JSON.stringify(next) === JSON.stringify(state.filters)) return;
        state.filters = next;
        load(1);
    });
    window.VOLT_I18N?.onChange?.(() => { draw(); });

    window.VOLT_BUILDS = {
        render: draw,
        reload: () => load(1),
        // 로그인 · 로그아웃: 이름 표시와 "내 빌드"가 바뀌므로 다시 받는다.
        onAuthChange() {
            const auth = window.VOLT_APP?.getAuth?.();
            const key = `${auth?.status}:${auth?.loggedIn}:${auth?.communityMember}:${auth?.communityTools}`;
            if (key === state.authKey) return;
            state.authKey = key;
            if (active()) load(1);
        },
    };
})();
