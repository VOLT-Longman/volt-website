/**
 * Cross-tool choices (window.VOLT_JOURNEY) — 선택 상태와 세션 저장. 첫 화면부터 실린다.
 *
 * 함선DB · 로드아웃 · 채광 · 무역플래너 · 무역 경로가 고른 값을 여기에 바로(동기) 적는다. 그 값을 그리는 화면
 * ("이어서 보기" 줄, 이번 운송 계획, 제작 계획, AI 검토, "내 함선 · 예산" 창)은 js/journey-ui.js 에 있고, 그 화면을 쓰는 탭이
 * VOLT_HELPER.loadTool 의 needs: ['journey'] 로 js/journey-calc.js 와 함께 받는다 (docs/helper-tools.md 1.1).
 * 화면 파일을 받기 전에 적은 값도 여기 남고 세션에 저장되며, 화면 파일은 받은 직후 그 값으로 그린다.
 *
 * "내 함선 · 예산"(context)은 모든 도구가 함께 쓰는 하나의 선택이다. 저장은 무역 계산 파일(js/trade-engine.js)의
 * 공용 선택값과 같은 키(localStorage 'volt-helper-state-v1')의 ship · budget 이고, 여기의 shipId · budget 은 그 값을 따라간다.
 * No external site's data or calculations are used.
 */
(function () {
    'use strict';
    const KEY = 'volt-journey-v1';
    const CONTEXT_KEY = 'volt-helper-state-v1';
    // buyPicked · sellPicked: 그 장소를 이용자가 직접 눌렀거나 다른 화면에서 넘겨받았는가. 자동으로 고른 곳은 새로고침 뒤에도 다시 고른다.
    // quantityFor: 운송할 양을 무역 경로가 보냈으면 그 상품 번호. 이용자가 직접 적은 양이면 null.
    const initial = { shipId: '', shipLabel: '', loadout: null, budget: null, quantity: null, quantityFor: null, mode: 'buy', commodityId: null, buyTerminal: null, sellTerminal: null, buyPicked: true, sellPicked: true, mineralId: '', locationId: '', crafts: [] };
    // 상태 객체는 하나를 제자리에서 고친다: js/journey-ui.js 가 같은 객체를 읽는다.
    const state = { ...initial };
    let ui = null, initialized = false;
    const tr = (ko, en) => window.VOLT_I18N?.getLang?.() === 'en' ? en : ko;
    // js/journey-calc.js 의 amount 와 같은 규칙(0 이상의 유한한 수, 아니면 null). 계산 파일은 화면 파일과 함께 받는다.
    const amount = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
    const priceDays = () => window.VOLT_TRADE_ENGINE?.state.get().maxAgeDays || 3;
    function persist() { if (!initialized) return; try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (_error) { /* Choices can still be used without storage. */ } }

    // ── 내 함선 · 예산 ───────────────────────────────────────────────────────
    // 계산 파일을 받았으면 그 state 로 읽고 쓴다(무역 경로 · 시세 · 여러 곳 돌기가 바로 따라온다). 아직이면 같은 키를 직접 읽고 쓴다.
    const listeners = new Set();
    let memory = null, hooked = false;
    function stored() {
        try {
            const raw = JSON.parse(window.localStorage.getItem(CONTEXT_KEY) || 'null');
            return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        } catch (_error) { return {}; }
    }
    function shared() {
        const engine = window.VOLT_TRADE_ENGINE?.state;
        if (engine && !hooked) {
            hooked = true;
            if (memory) { engine.set(memory); memory = null; }
            engine.subscribe(() => followContext());
        }
        return engine || null;
    }
    function context() {
        const raw = shared()?.get() || { ...stored(), ...memory };
        return { ship: typeof raw.ship === 'string' && raw.ship ? raw.ship : null, budget: Number.isFinite(raw.budget) && raw.budget >= 0 ? raw.budget : null };
    }
    function setContext(patch) {
        const now = context(), next = {};
        // 함선을 바꾸면 그 함선에 고른 카고 모듈(cargoConfig)은 버린다 (js/routes.js 와 같은 규칙). 전에 고른 함선으로 되돌릴 때만 모듈도 함께 넘겨받는다.
        if ('ship' in patch && (patch.ship || null) !== now.ship) { next.ship = patch.ship || null; next.cargoConfig = patch.cargoConfig || ''; }
        if ('budget' in patch && amount(patch.budget) !== now.budget) next.budget = amount(patch.budget);
        if (!Object.keys(next).length) return;
        const engine = shared();
        if (engine) { engine.set(next); return; } // subscribe → followContext
        try { window.localStorage.setItem(CONTEXT_KEY, JSON.stringify({ ...stored(), ...next })); }
        catch (_error) { memory = { ...memory, ...next }; } // 저장소를 막은 브라우저: 이 탭에서만 기억한다
        followContext();
    }
    // 공용 선택이 바뀌면(어느 화면에서든) 이 파일의 선택과 화면의 "내 함선 · 예산" 단추, 듣고 있는 화면을 맞춘다.
    function followContext() {
        const now = context();
        if (state.shipId !== (now.ship || '')) Object.assign(state, { shipId: now.ship || '', shipLabel: '', loadout: null });
        state.budget = now.budget;
        persist(); ui?.renderBars(); ui?.syncBudget?.(); drawContext();
        listeners.forEach((listener) => { try { listener(now); } catch (error) { console.error('[journey] context listener failed', error); } });
    }
    window.addEventListener('storage', (event) => { if (event.key === CONTEXT_KEY && !window.VOLT_TRADE_ENGINE) followContext(); });

    // 도구 화면 머리의 "내 함선 · 예산" 단추. 지금 보이는 화면의 자리([data-context-bar])에만 그린다.
    // 누르면 고르는 창(js/journey-ui.js)을 받는다. 함선 이름 · 화물칸은 js/main.js 의 VOLT_TOOLS 가 준다.
    function part(host, key, label) {
        const cell = document.createElement('span'); cell.className = `v-context-part is-${key}`;
        const name = document.createElement('span'); name.className = 'v-context-label'; name.textContent = label;
        const value = document.createElement('span'); value.className = 'v-context-value';
        // 값은 이름(길면 줄임표)과 뒤에 붙는 수치(화물칸 — 줄이지 않는다) 두 조각이다.
        const main = document.createElement('span'); main.className = 'v-context-name';
        const extra = document.createElement('span'); extra.className = 'v-context-extra';
        value.append(main, extra); cell.append(name, value); host.append(cell);
    }
    function drawContext() {
        const host = document.querySelector('.section.active [data-context-bar]');
        if (!host) return;
        const tools = window.VOLT_TOOLS;
        host.hidden = !tools?.canUse?.();
        if (host.hidden) return;
        // 함선DB 는 "이어서 보기" 띠의 화면 파일을 함께 받지 않는다: 이어 갈 선택(함선 · 광물 · 제작 계획)이 있을 때만 받아 띠를 그린다.
        if (!ui && host.closest('#ships') && (state.shipId || state.mineralId || state.crafts.length)) window.VOLT_HELPER?.loadTool?.('journey')?.catch(() => { /* 띠가 없어도 함선DB 는 그대로 쓴다 */ });
        let button = host.querySelector('.v-context-btn');
        if (!button) {
            button = document.createElement('button');
            button.type = 'button'; button.className = 'v-context-btn';
            button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false'); // aria-controls 는 창이 실제로 생긴 뒤(처음 열 때)에 붙인다 — 없는 id 를 가리키지 않는다 (js/journey-ui.js openContext)
            button.addEventListener('click', () => api.openContext(button));
            host.replaceChildren(button);
        }
        if (!button.firstChild) { part(button, 'ship', ''); part(button, 'budget', ''); }
        const [ship, budget] = [...button.children].map((cell) => ({ name: cell.firstChild, value: cell.lastChild.firstChild, extra: cell.lastChild.lastChild }));
        const now = context(), info = now.ship ? tools.shipInfo?.(now.ship) : null, helper = window.VOLT_HELPER;
        ship.name.textContent = tr('내 함선', 'My ship');
        const cargo = info && Number.isFinite(info.cargo) && helper ? helper.scu(info.cargo) : '';
        ship.value.textContent = now.ship ? info?.name || state.shipLabel || now.ship : tr('선택', 'Select');
        ship.extra.textContent = now.ship && cargo ? ` · ${cargo}` : '';
        budget.name.textContent = tr('예산', 'Budget');
        budget.value.textContent = now.budget === null || !helper ? tr('제한 없음', 'No limit') : helper.price(now.budget, { compact: now.budget >= 100000 });
        button.classList.toggle('is-empty', !now.ship && now.budget === null);
    }

    function update(patch) {
        Object.assign(state, patch);
        if ('budget' in patch && context().budget !== state.budget) { setContext({ budget: state.budget }); return; }
        persist(); ui?.renderBars();
    }
    function ship(shipId, label, loadout) {
        if (!shipId) return;
        const changed = state.shipId !== shipId;
        Object.assign(state, { shipId, shipLabel: label || shipId, ...(changed ? { loadout: null } : {}), ...(loadout ? { loadout } : {}) });
        if (context().ship !== shipId) { setContext({ ship: shipId }); return; }
        persist(); ui?.renderBars(); drawContext();
    }
    function transport(shipId, label) {
        // 무역플래너에서 고른 운송 함선은 내 함선이 된다. 다만 내 함선이 채광선이면(원광 공간은 일반 화물칸이 아니다)
        // 그대로 두고 운송 함선만 따로 쓴다. 목록에 없는 함선도 그대로 둔다.
        if (!state.shipId || window.VOLT_TOOLS?.replaceable?.(state.shipId)) ship(shipId, label);
        else ui?.renderBars();
    }
    function currentContext(origin) {
        return { kind: 'journey', origin, maxAgeDays: priceDays(), shipId: state.shipId || null, loadout: state.loadout, transportShipId: document.getElementById('logistics-ship')?.value || null,
            cargoScu: amount(document.getElementById('logistics-cargo')?.value), budget: state.budget, quantity: state.quantity, mode: state.mode,
            commodityId: state.commodityId, buyTerminal: state.buyTerminal, sellTerminal: state.sellTerminal,
            mineralId: state.mineralId || null, locationId: state.locationId || null, crafts: state.crafts.map(({ id, count }) => ({ id, count })) };
    }
    function miningSelection(mineralId, locationId) {
        update({ mineralId: mineralId || '', locationId: locationId || '' });
    }
    const core = { state, update, priceDays, currentContext, context, setContext, deps: {}, tradeModel: null };
    function tradeSelection(model) {
        if (!model && !document.getElementById('uex-commodity-select')?.value && !core.tradeModel) { ui?.renderTrade(); return; }
        core.tradeModel = model;
        update({ commodityId: Number(model?.commodityId || document.getElementById('uex-commodity-select')?.value) || null, buyTerminal: Number(model?.bestBuy?.id_terminal) || null, sellTerminal: Number(model?.bestSell?.id_terminal) || null, buyPicked: Boolean(model?.buyPicked), sellPicked: Boolean(model?.sellPicked) });
        ui?.renderTrade();
    }
    function restoreTrade() {
        if (state.commodityId) window.VOLT_UEX_PANEL?.openCommodity?.({ id: state.commodityId, buyTerminal: state.buyPicked ? state.buyTerminal : null, sellTerminal: state.sellPicked ? state.sellTerminal : null, focus: false });
    }
    function init(options = {}) {
        core.deps = options;
        try {
            const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
            if (saved && typeof saved === 'object') Object.assign(state, initial, saved, { crafts: Array.isArray(saved.crafts) ? saved.crafts.filter(row => typeof row.id === 'string' && Number.isInteger(row.count) && row.count > 0 && row.count <= 100).slice(0, 30) : [] });
        } catch (_error) { /* Discard malformed local choices. */ }
        // 내 함선 · 예산은 공용 저장값이 기준이다. 공용 값이 비어 있고 이 탭에서 고른 값이 있으면 그 값을 공용 값으로 올린다.
        const now = context(), lift = {};
        if (now.ship && state.shipId !== now.ship) Object.assign(state, { shipId: now.ship, shipLabel: '', loadout: null });
        else if (!now.ship && state.shipId) lift.ship = state.shipId;
        if (now.budget !== null) state.budget = now.budget;
        else if (state.budget !== null) lift.budget = state.budget;
        initialized = true;
        if (Object.keys(lift).length) setContext(lift);
        window.VOLT_I18N?.onChange?.(() => drawContext());
        ui?.start(); drawContext();
    }
    // 화면만 그리는 메서드: 화면 파일을 아직 받지 않았으면 받은 뒤에 부른다. 받은 뒤에는 화면 파일의 메서드로 바뀐다.
    const later = method => (...args) => {
        const loading = window.VOLT_HELPER?.loadTool?.('journey');
        if (!loading) return undefined;
        return loading.then(journey => journey[method](...args), () => { core.deps.toast?.(tr('화면을 불러오지 못했습니다. 다시 시도해 주세요.', 'This screen could not be loaded. Please retry.')); });
    };
    const api = { init, ship, transport, currentContext, miningSelection, tradeSelection, restoreTrade, getSelection: () => ({ ...state }),
        context: { get: context, cargoModule: () => (shared()?.get() || { ...stored(), ...memory }).cargoConfig || '', set: setContext, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
        refreshContext: () => { shared(); drawContext(); } };
    for (const method of ['ask', 'open', 'addCraft', 'showCrafts', 'openRoute', 'marketResource', 'openContext']) api[method] = later(method);
    // js/journey-ui.js 가 실행될 때 한 번 부른다: 화면 메서드를 같은 전역에 더하고, init 이 끝났으면 바로 그린다.
    api.attach = (build) => {
        if (ui) return;
        const built = build(core);
        Object.assign(api, built.api);
        ui = built;
        if (initialized) ui.start();
    };
    window.VOLT_JOURNEY = api;
})();
