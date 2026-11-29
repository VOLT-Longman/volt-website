/**
 * Cross-tool choices (window.VOLT_JOURNEY) — 선택 상태와 세션 저장. 첫 화면부터 실린다.
 *
 * 함선DB · 로드아웃 · 채광 · 무역플래너 · 무역 경로가 고른 값을 여기에 바로(동기) 적는다. 그 값을 그리는 화면
 * ("이어서 보기" 줄, 이번 운송 계획, 제작 계획, AI 검토)은 js/journey-ui.js 에 있고, 그 화면을 쓰는 탭이
 * VOLT_HELPER.loadTool 의 needs: ['journey'] 로 js/journey-calc.js 와 함께 받는다 (docs/helper-tools.md 1.1).
 * 화면 파일을 받기 전에 적은 값도 여기 남고 세션에 저장되며, 화면 파일은 받은 직후 그 값으로 그린다.
 * No external site's data or calculations are used.
 */
(function () {
    'use strict';
    const KEY = 'volt-journey-v1';
    const initial = { shipId: '', shipLabel: '', loadout: null, budget: null, quantity: null, mode: 'buy', commodityId: null, buyTerminal: null, sellTerminal: null, mineralId: '', locationId: '', crafts: [] };
    // 상태 객체는 하나를 제자리에서 고친다: js/journey-ui.js 가 같은 객체를 읽는다.
    const state = { ...initial };
    let ui = null, initialized = false;
    const tr = (ko, en) => window.VOLT_I18N?.getLang?.() === 'en' ? en : ko;
    // js/journey-calc.js 의 amount 와 같은 규칙(0 이상의 유한한 수, 아니면 null). 계산 파일은 화면 파일과 함께 받는다.
    const amount = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
    const priceDays = () => window.VOLT_TRADE_ENGINE?.state.get().maxAgeDays || 3;
    function persist() { if (!initialized) return; try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (_error) { /* Choices can still be used without storage. */ } }
    function update(patch) { Object.assign(state, patch); persist(); ui?.renderBars(); }
    function ship(shipId, label, loadout) {
        if (!shipId) return;
        const changed = state.shipId !== shipId;
        update({ shipId, shipLabel: label || shipId, ...(changed ? { loadout: null } : {}), ...(loadout ? { loadout } : {}) });
    }
    function transport(shipId, label) {
        if (!state.shipId) ship(shipId, label);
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
    const core = { state, update, priceDays, currentContext, deps: {}, tradeModel: null };
    function tradeSelection(model) {
        if (!model && !document.getElementById('uex-commodity-select')?.value && !core.tradeModel) { ui?.renderTrade(); return; }
        core.tradeModel = model;
        update({ commodityId: Number(model?.commodityId || document.getElementById('uex-commodity-select')?.value) || null, buyTerminal: Number(model?.bestBuy?.id_terminal) || null, sellTerminal: Number(model?.bestSell?.id_terminal) || null });
        ui?.renderTrade();
    }
    function restoreTrade() {
        if (state.commodityId) window.VOLT_UEX_PANEL?.openCommodity?.({ id: state.commodityId, buyTerminal: state.buyTerminal, sellTerminal: state.sellTerminal, focus: false });
    }
    function init(options = {}) {
        core.deps = options;
        try {
            const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
            if (saved && typeof saved === 'object') Object.assign(state, initial, saved, { crafts: Array.isArray(saved.crafts) ? saved.crafts.filter(row => typeof row.id === 'string' && Number.isInteger(row.count) && row.count > 0 && row.count <= 100).slice(0, 30) : [] });
        } catch (_error) { /* Discard malformed local choices. */ }
        initialized = true; ui?.start();
    }
    // 화면만 그리는 메서드: 화면 파일을 아직 받지 않았으면 받은 뒤에 부른다. 받은 뒤에는 화면 파일의 메서드로 바뀐다.
    const later = method => (...args) => {
        const loading = window.VOLT_HELPER?.loadTool?.('journey');
        if (!loading) return undefined;
        return loading.then(journey => journey[method](...args), () => { core.deps.toast?.(tr('화면을 불러오지 못했습니다. 다시 시도해 주세요.', 'This screen could not be loaded. Please retry.')); });
    };
    const api = { init, ship, transport, currentContext, miningSelection, tradeSelection, restoreTrade, getSelection: () => ({ ...state }) };
    for (const method of ['ask', 'open', 'addCraft', 'showCrafts', 'openRoute', 'marketResource']) api[method] = later(method);
    // js/journey-ui.js 가 실행될 때 한 번 부른다: 화면 메서드를 같은 전역에 더하고, init 이 끝났으면 바로 그린다.
    api.attach = (build) => {
        if (ui) return;
        const part = build(core);
        Object.assign(api, part.api);
        ui = part;
        if (initialized) ui.start();
    };
    window.VOLT_JOURNEY = api;
})();
