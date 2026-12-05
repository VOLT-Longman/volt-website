/**
 * wave2b:roster — 함대 보유 함선 공용 도구 (window.VOLT_FLEET_CORE)
 *
 * 함대 보유 함선 화면(js/fleet-ships.js), 일정의 작전 배치(js/event-deploy.js), "내 함선 · 예산" 창(js/journey-ui.js)이 함께 쓴다.
 * - 로그인·커뮤니티 멤버 여부는 window.VOLT_APP.getAuth() 를 그대로 읽는다(서버 requireCommunityMember 와 같은 기준).
 * - 내 보유 함선(/api/me/ships)은 커뮤니티 멤버일 때만 묻는다. 손님·역할 없는 계정은 요청하지 않는다(콘솔에 401/403 이 남지 않게).
 * - 서버 테이블이 아직 없으면(available:false) 화면은 조용히 숨긴다.
 * - 함선 이름 · 제조사 · 역할은 함선DB 자료(VOLT_TOOLS · VOLT_SHIPDB_CANONICAL)를 그대로 쓴다. 새 숫자를 만들지 않는다.
 * 로드: index.html 에 없다. VOLT_HELPER.loadTool('fleet-core') 로 받는다(js/helper-common.js SHARED).
 */
(function () {
    'use strict';

    const MY_API = '/api/me/ships';
    const TIMEOUT_MS = 20000;
    const lang = () => (window.VOLT_I18N?.getLang?.() === 'en' ? 'en' : 'ko');
    let mine = null; // { account, promise, data }

    // 'unknown'(확인 전) · 'guest' · 'nonmember' · 'member'
    function view() {
        const auth = window.VOLT_APP?.getAuth?.();
        if (!auth || auth.status !== 'ready') return 'unknown';
        if (!auth.loggedIn) return 'guest';
        return auth.communityMember === true ? 'member' : 'nonmember';
    }
    const account = () => (view() === 'member' ? 'member' : '');

    function timeout() {
        return window.VOLT_HELPER?.timeoutSignal?.(TIMEOUT_MS) || (typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TIMEOUT_MS) : undefined);
    }

    // 응답을 { ok, status, data } 로 돌려준다. 네트워크 오류는 status 0.
    async function request(url, { method = 'GET', body } = {}) {
        try {
            const response = await fetch(url, {
                method, credentials: 'same-origin', cache: 'no-store', signal: timeout(),
                headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            let data = null;
            try { data = await response.json(); } catch (_error) { data = null; }
            return { ok: response.ok, status: response.status, data };
        } catch (_error) {
            return { ok: false, status: 0, data: null };
        }
    }

    function normalize(data) {
        if (!data || data.available !== true || !Array.isArray(data.items)) return { available: false, items: [], showName: false, limit: 100 };
        return { available: true, items: data.items, showName: data.showName === true, limit: Number(data.limit) || 100 };
    }

    // 내 보유 함선. 커뮤니티 멤버가 아니면 null. 한 번 받은 값은 다시 쓰고, force 면 다시 받는다.
    function myShips({ force = false } = {}) {
        if (view() !== 'member') { mine = null; return Promise.resolve(null); }
        if (!force && mine?.account === account() && mine.promise) return mine.promise;
        const entry = { account: account(), data: null, promise: null };
        entry.promise = request(MY_API).then((result) => {
            if (!result.ok) { if (mine === entry) mine = null; return { available: false, failed: true, items: [], showName: false, limit: 100 }; }
            entry.data = normalize(result.data);
            return entry.data;
        });
        mine = entry;
        return entry.promise;
    }
    const cachedShips = () => (mine?.data ? mine.data : null);

    // 쓰기 응답(목록)을 받아 두고 다른 화면에 알린다.
    function setMine(data) {
        const value = normalize(data);
        mine = { account: account(), data: value, promise: Promise.resolve(value) };
        window.dispatchEvent(new CustomEvent('volt:my-ships', { detail: value }));
        return value;
    }
    function reset() {
        mine = null;
        window.dispatchEvent(new CustomEvent('volt:my-ships', { detail: null }));
    }

    // 함선DB 자료를 받게 한다(이미 받았으면 바로). 받을 수 없으면(자료 비공개) false.
    function ensureShips() {
        const load = window.VOLT_APP?.loadShips;
        return typeof load === 'function' ? Promise.resolve(load()).catch(() => false) : Promise.resolve(false);
    }

    function shipName(id) {
        return window.VOLT_TOOLS?.shipName?.(id) || window.VOLT_SHIPDB_CANONICAL?.getShip?.(id)?.name || id;
    }
    function shipMeta(id) {
        const ship = window.VOLT_SHIPDB_CANONICAL?.getShip?.(id) || null;
        const maker = ship?.manufacturer ? (window.VOLT_SHIPDB_MANUFACTURERS?.resolve?.(ship.manufacturer) || { key: ship.manufacturer, label: ship.manufacturer }) : null;
        const role = ship?.role || '';
        const roleLabel = role ? (lang() === 'ko' ? window.VOLT_SHIPDB_CANONICAL?.roleKo?.(role) || role : role) : '';
        const size = shipSize(ship);
        return { id, known: Boolean(ship), name: shipName(id), makerKey: maker?.key || '', maker: (ship?.manufacturer && window.VOLT_TOOLS?.manufacturerLabel?.(ship.manufacturer)) || maker?.label || '', role, roleLabel, sizeKey: size.key, sizeLabel: size.label, sizeRank: size.rank };
    }
    // 규모(소형·중형·대형·캐피탈·지상)는 함선DB 필터와 같은 분류표(ship-filter-taxonomy.json)를 쓴다.
    function shipSize(ship) {
        const taxonomy = window.VOLT_SHIPDB_CANONICAL?.taxonomy?.();
        const axis = taxonomy?.axes?.size;
        if (!ship || !axis) return { key: '', label: '', rank: 99 };
        const key = ship.platform === 'ground' ? 'ground' : (axis.map?.[ship.size] || ship.size || '');
        if (!key) return { key: '', label: '', rank: 99 };
        const tag = key === 'ground' ? axis.platform : (axis.tags || []).find((entry) => entry.key === key);
        const order = (axis.order || []).indexOf(key);
        return { key, label: tag ? (lang() === 'en' ? tag.en : tag.ko) || key : key, rank: order >= 0 ? order : 98 };
    }
    // 고를 수 있는 함선(함선DB 공개 목록). 자료가 없으면 빈 목록.
    function shipChoices() {
        const list = window.VOLT_TOOLS?.ships?.() || [];
        return list.map((ship) => ({ id: ship.id, name: ship.name })).sort((a, b) => a.name.localeCompare(b.name, lang()));
    }

    window.VOLT_FLEET_CORE = { view, request, myShips, cachedShips, setMine, reset, ensureShips, shipName, shipMeta, shipChoices, lang, MY_API };
})();
