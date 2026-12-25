/**
 * VOLT 무역플래너 — 다품목 수익표.
 *
 * UEX에서 선택한 상품·사는 곳/파는 곳 후보와 품목별 수량(SCU)을 수익표에 추가해
 * 드는 돈·받는 돈·이익을 한눈에 관리한다. localStorage에 저장(새로고침 유지).
 * 공용 유틸(포매터·토스트·i18n)은 main.js에서 init(deps)로 주입, UEX 선택 정보는
 * VOLT_UEX_PANEL(전역)에서 읽는다.
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'volt-trade-ledger';
    // 저장 스키마 버전. 레거시(배열) 저장값은 v0으로 보고 자동 변환한다.
    const STORAGE_VERSION = 1;
    const ID_RANDOM_RANGE = 10000;
    // 비정상적으로 큰 수량 방어 상한(정수 SCU 기준).
    const MAX_LEDGER_QTY = 1000000;

    let escapeHtml, formatCredits, formatPercent, i18nT, showToast;
    let items = [];
    // 수량 칸은 이용자가 직접 적기 전까지 실제로 살 수 있는 양을 따라간다(fillQuantity).
    let qtyTyped = false;
    // 방금 표에 담은 선택. 그 선택이 그대로인 동안은 칸을 비워 둔다(두 번 눌러 같은 재고를 또 담지 않게).
    let addedChoice = '';

    function init(deps) {
        ({ escapeHtml, formatCredits, formatPercent, i18nT, showToast } = deps || {});
        const loaded = load();
        items = loaded.items;
        // 마이그레이션했거나 잘못된 item을 걸러냈으면 versioned 형태로 다시 저장한다.
        if (loaded.changed) save();
    }

    // 저장값을 읽어 { items, changed }를 반환한다.
    //   - 깨진 JSON: 조용히 초기화(콘솔 warning) 후 빈 목록.
    //   - 레거시 배열(v0): items로 승격.
    //   - versioned object(v1): items 사용.
    //   - 알 수 없는 형태: 초기화.
    // 사이트 데이터가 막힌 브라우저에서도 예외 없이 읽고 쓴다(helper-common safeStorage, 없으면 가드된 직접 접근).
    function storage() {
        return window.VOLT_HELPER?.safeStorage?.local || {
            getItem: (key) => { try { return window.localStorage.getItem(key); } catch (_e) { return null; } },
            setItem: (key, value) => { window.localStorage.setItem(key, value); },
            removeItem: (key) => { window.localStorage.removeItem(key); },
        };
    }

    function load() {
        const raw = storage().getItem(STORAGE_KEY);
        if (!raw) return { items: [], changed: false };
        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (error) {
            console.warn('Trade profit table storage corrupted, resetting', error);
            try { storage().removeItem(STORAGE_KEY); } catch (_e) { /* localStorage 비활성 무시 */ }
            return { items: [], changed: false };
        }
        const alreadyVersioned = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            && parsed.version === STORAGE_VERSION && Array.isArray(parsed.items);
        const rawItems = extractStoredItems(parsed);
        const cleaned = rawItems.filter(isValidItem).map(normalizeItem);
        // 저장 형태가 최신이 아니거나 잘못된 item을 떨어냈으면 재저장이 필요하다.
        const changed = !alreadyVersioned || cleaned.length !== rawItems.length;
        return { items: cleaned, changed };
    }

    function extractStoredItems(parsed) {
        if (Array.isArray(parsed)) return parsed; // v0 레거시
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) return parsed.items; // v1+
        console.warn('Trade profit table storage has unknown shape, resetting');
        return [];
    }

    function isValidItem(it) {
        return it && typeof it === 'object'
            && Number.isFinite(Number(it.qty)) && Math.floor(Number(it.qty)) >= 1
            && Number.isFinite(Number(it.buyPrice)) && Number(it.buyPrice) >= 0
            && Number.isFinite(Number(it.sellPrice)) && Number(it.sellPrice) >= 0;
    }

    // 저장 전/후 item 값을 안전한 형태로 정규화(정수 SCU·상한·숫자 강제).
    // stock(담을 때 보고된 재고)은 있어도 되고 없어도 된다: 예전 판이 저장한 줄이나 재고 보고가 없던 줄에는 없다.
    function normalizeItem(it) {
        const item = {
            ...it,
            qty: Math.min(MAX_LEDGER_QTY, Math.max(1, Math.floor(Number(it.qty)))),
            buyPrice: Number(it.buyPrice),
            sellPrice: Number(it.sellPrice),
        };
        if (!(Number.isFinite(item.stock) && item.stock >= 0)) delete item.stock;
        return item;
    }

    function save() {
        try {
            storage().setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, items }));
        } catch (error) {
            console.warn('Trade profit table save failed', error);
        }
    }

    function makeId() {
        return `L${Date.now().toString(36)}${Math.floor(Math.random() * ID_RANDOM_RANGE).toString(36)}`;
    }

    function t(key, fallback, vars = {}) {
        const template = i18nT ? i18nT(key, fallback) : fallback;
        return String(template || '').replace(/\{(\w+)\}/g, (_, name) => (
            Object.hasOwn(vars, name) ? String(vars[name]) : ''
        ));
    }

    function uiLocale() {
        return window.VOLT_I18N?.getLang?.() === 'en' ? 'en-US' : 'ko-KR';
    }

    function formatCount(value) {
        return Number(value || 0).toLocaleString(uiLocale());
    }

    function getQuantityValue() {
        const qtyInput = document.getElementById('ledger-qty');
        return Math.max(0, Math.floor(Number(qtyInput?.value) || 0));
    }

    function getCargoCapacity() {
        const cargoInput = document.getElementById('logistics-cargo');
        return Math.floor(Math.max(0, Number(cargoInput?.value) || 0));
    }

    function getUsedCargo() {
        return totals().qty;
    }

    function getRemainingCargo() {
        const capacity = getCargoCapacity();
        if (capacity <= 0) return 0;
        return Math.max(0, capacity - getUsedCargo());
    }

    // 수량 칸의 자동 값: 남은 화물칸과 '이번 운송 계획'의 계산 수량(화물칸 · 재고 · 예산) 가운데 작은 쪽이다.
    // 직접 적은 값과 지금 적고 있는 칸은 건드리지 않는다.
    function fillQuantity(model) {
        const field = document.getElementById('ledger-qty');
        if (!field || qtyTyped || field === document.activeElement) return;
        const free = getRemainingCargo(), choice = choiceOf(model);
        if (addedChoice !== choice) addedChoice = '';
        field.value = addedChoice || free <= 0 ? '' : String(model ? Math.min(free, Math.floor(model.usableScu)) : free);
    }

    function choiceOf(model) {
        return model ? [model.commodityId, model.bestBuy?.uexKey, model.bestSell?.uexKey, model.cargoTarget, model.usableScu].join('/') : '';
    }

    function getCargoUsage() {
        const capacity = getCargoCapacity();
        const used = getUsedCargo();
        const remaining = capacity > 0 ? Math.max(0, capacity - used) : 0;
        const overBy = capacity > 0 ? Math.max(0, used - capacity) : 0;
        return { capacity, used, remaining, overBy, isOver: overBy > 0 };
    }

    function getPanelModel() {
        const panel = window.VOLT_UEX_PANEL;
        return panel?.getCurrentModel ? panel.getCurrentModel() : null;
    }

    function setText(id, value) {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    }

    function renderSelectionSummary() {
        const panel = document.getElementById('profit-selection-panel');
        if (!panel) return;
        const model = getPanelModel();
        const ready = Boolean(model?.bestBuy && model?.bestSell);
        fillQuantity(model);
        const qty = getQuantityValue();
        panel.classList.toggle('is-ready', ready);
        renderCargoLimitState(panel, ready, qty, model);
        renderSelectionLocation(model, ready);
        renderSelectionProfit(model, ready, qty);
    }

    function renderCargoLimitState(panel, ready, qty, model) {
        const usage = getCargoUsage();
        const over = ready && qty > 0 && usage.capacity > 0 && qty > usage.remaining;
        const overloaded = over || usage.isOver;
        const blocked = ready && usage.capacity <= 0;
        panel.classList.toggle('is-over-capacity', overloaded);
        panel.classList.toggle('is-capacity-blocked', blocked);
        setText('profit-selection-status', getSelectionStatus(ready, usage.capacity, overloaded, zeroReason(model, qty)));
        updateQuantityLimit();
        updateCargoHint(usage.capacity, usage.used, usage.remaining, overloaded);
        updateAddButtonState(ready, blocked);
    }

    function getSelectionStatus(ready, capacity, over, zero) {
        if (!ready) return t('ledger.selectionWaiting', '후보 선택 대기');
        if (capacity <= 0) return t('ledger.selectionCargoMissing', '화물칸 크기 입력 필요');
        if (over) return t('ledger.selectionCargoOver', '화물칸 초과');
        return zero || t('ledger.selectionReady', '추가 가능');
    }

    // 자동 수량이 0 인 까닭('stock' 품절 · 'budget' 예산 부족). 0 aUEC 만 보이면 이익이 없는 거래로 읽힌다.
    function zeroCause(model, qty) {
        return !model || qtyTyped || qty > 0 || model.usableScu > 0 || !['stock', 'budget'].includes(model.limitedBy) ? '' : model.limitedBy;
    }
    function zeroReason(model, qty) {
        const { capacity, remaining } = getCargoUsage();
        return { stock: t('planner.uex.soldOut', '품절로 보고됨'), budget: t('ledger.selectionBudgetShort', '예산 부족') }[zeroCause(model, qty)]
            || (model && !qtyTyped && !qty && capacity > 0 && !remaining ? t('ledger.selectionCargoFull', '화물칸 가득 참') : '');
    }

    // 수익표에 담은 양을 뺀 남은 칸만큼만 셌으면 그렇다고 적는다. 적지 않으면 이번 운송 계획과 같은 거래의 이익이 두 가지로 보인다.
    function countedScu(model, amount) {
        const { used, remaining } = getCargoUsage(), text = formatCount(amount);
        return !qtyTyped && used > 0 && amount > 0 && amount === remaining && amount < Math.floor(model.usableScu) ? t('ledger.remainingQty', '남은 화물칸 {qty}', { qty: text }) : text;
    }

    // 고른 곳의 시세가 가격 기준보다 오래되면 이번 운송 계획은 금액을 보류한다. 막대와 선택 요약은 그 시세의 금액을 적되 오래됐다고 함께 적는다.
    function oldReason(model) {
        return (!model?.selling && model?.bestBuy?.uexOld) || model?.bestSell?.uexOld ? window.VOLT_UEX_PANEL?.oldReportLabel?.() || '' : '';
    }

    // 보고된 재고보다 많이 적으면 그렇다고 적는다. 재고를 모르거나(null) 이미 가진 상품을 팔 때는 견주지 않는다.
    function stockWarning(stock, qty) {
        if (stock === null || stock === undefined || qty <= stock) return '';
        return stock > 0 ? t('ledger.stockWarning', '재고 {limit}\u00a0SCU보다 많음', { limit: formatCount(stock) }) : t('planner.uex.soldOut', '품절로 보고됨');
    }

    function updateQuantityLimit() {
        const qtyInput = document.getElementById('ledger-qty');
        if (!qtyInput) return;
        qtyInput.removeAttribute('max');
    }

    function updateAddButtonState(ready, blocked) {
        const button = document.getElementById('ledger-add');
        if (!button) return;
        button.disabled = Boolean(ready && blocked);
        button.setAttribute('aria-disabled', button.disabled ? 'true' : 'false');
    }

    function updateCargoHint(capacity, used, remaining, over) {
        const hint = document.getElementById('ledger-add-hint');
        if (!hint) return;
        if (capacity <= 0) {
            hint.textContent = t('ledger.cargoHintNoShip', '함선을 선택하거나 운송 화물량을 입력하면 화물칸 크기에 맞춰 추가 수량을 제한합니다.');
            return;
        }
        const key = over ? 'ledger.cargoHintOver' : 'ledger.cargoHint';
        const fallback = over
            ? '화물칸보다 많이 담았습니다. 현재 수익표 사용량은 {used} / {capacity}\u00a0SCU이며, 그래도 추가할 수 있습니다.'
            : '남은 화물칸 {remaining} / {capacity}\u00a0SCU · 수익표 사용 {used}\u00a0SCU';
        hint.textContent = t(key, fallback, {
            capacity: formatCount(capacity),
            used: formatCount(used),
            remaining: formatCount(remaining),
        });
    }

    function renderSelectionLocation(model, ready) {
        const fmtLoc = window.VOLT_UEX_PANEL?.formatLocation || ((row) => row?.terminal_name || '');
        const missing = t('ledger.selectionMissing', '후보를 선택하세요');
        setText('profit-selected-commodity', ready ? model.commodityLabel || model.commodityName || '-' : '-');
        setText('profit-selected-commodity-detail', ready ? model.commodityName || '' : '');
        setText('profit-selected-buy', ready ? fmtLoc(model.bestBuy) : missing);
        setText('profit-selected-buy-detail', ready ? `${formatCredits(Number(model.bestBuy.price_buy) || 0)} / SCU` : '');
        setText('profit-selected-sell', ready ? fmtLoc(model.bestSell) : missing);
        setText('profit-selected-sell-detail', ready ? `${formatCredits(Number(model.bestSell.price_sell) || 0)} / SCU` : '');
    }

    const OTHER_BUY_PLACE = '#uex-results .uex-candidate-select[data-uex-side="buy"][aria-pressed="false"]';
    const ACTIVE_FILTER = '.uex-loc-btn[aria-pressed="true"]:not([data-uex-loc="all"], [data-uex-system=""])';
    function renderSelectionProfit(model, ready, qty) {
        const profitEl = document.getElementById('profit-selected-profit');
        const detailEl = document.getElementById('profit-selected-profit-detail');
        // 이미 가진 상품을 팔 때는 산 값을 모른다. 이번 운송 계획처럼 이익이 아니라 판매 금액을 적는다.
        const selling = Boolean(model?.selling), label = selling ? t('ledger.selectionSale', '판매 금액') : t('ledger.selectionProfit', '예상 이익');
        const perScu = ready ? (Number(model.bestSell.price_sell) || 0) - (selling ? 0 : Number(model.bestBuy.price_buy) || 0) : 0;
        // 칸이 비어 있으면(화물칸을 모르거나 방금 담은 뒤) 총액 대신 SCU당 값을 적는다.
        const counted = ready && document.getElementById('ledger-qty')?.value !== '';
        const overStock = ready && !selling ? stockWarning(model.stockScu, qty) : '';
        // 칸의 자동 값은 표에 담는 대로 1 SCU 단위다. 가진 상품을 소수로 적었으면(12.34 SCU) 금액은 이번 운송 계획과 같은 양으로 적는다.
        const amount = ready && selling && !qtyTyped && qty === Math.floor(model.usableScu) ? model.usableScu : qty;
        if (profitEl) {
            profitEl.textContent = !ready ? '-' : counted ? formatCredits(perScu * amount) : `${formatCredits(perScu)} / SCU`;
            profitEl.className = profitClass(counted ? perScu * amount : perScu).trim();
            profitEl.parentElement.querySelector('span').textContent = label;
        }
        const quick = document.getElementById('planner-quick-profit');
        if (quick) {
            // 이미 가진 상품을 팔 때는 막대를 두지 않는다. 다시 그리는 순서에 맞춰 여기서 감춰야 누르던 칸이 제자리에 남는다(js/uex-panel.js holdPlace).
            const priced = ready && hasValidPrices(model);
            quick.hidden = !priced || selling;
            if (priced) {
                const ko = uiLocale() === 'ko-KR';
                const panel = document.getElementById('profit-selection-panel');
                const blocked = panel.classList.contains('is-capacity-blocked');
                const overloaded = panel.classList.contains('is-over-capacity');
                quick.querySelector('small').textContent = [
                    blocked || overloaded || zeroReason(model, qty) ? document.getElementById('profit-selection-status').textContent : '',
                    oldReason(model),
                    overStock, overStock ? t('ledger.stockTheory', '이론 수익') : selling ? label : (ko ? '예상 이익' : 'Est. profit'),
                    counted ? `${countedScu(model, amount)}\u00a0SCU` : ''
                ].filter(Boolean).join(' · ');
                const value = quick.querySelector('strong');
                value.textContent = profitEl.textContent;
                value.className = profitEl.className;
                const action = quick.querySelector('button');
                // 막힌 까닭을 고칠 수 있는 곳으로 보낸다. 품절이면 다른 구매처로, 필터에 가려졌으면 필터로, 파는 곳이 하나뿐이면 다른 상품으로.
                const cause = blocked ? 'cargo' : zeroCause(model, qty) || (overloaded || !qty ? 'quantity' : 'add');
                [action.dataset.action, action.textContent] = {
                    cargo: ['#logistics-cargo', ko ? '화물칸 입력' : 'Set capacity'],
                    stock: { shown: [OTHER_BUY_PLACE, ko ? '다른 구매처 보기' : 'Other places'], hidden: [ACTIVE_FILTER, ko ? '필터 바꾸기' : 'Change filters'], none: ['#uex-commodity-search', ko ? '다른 상품 보기' : 'Other goods'] }[model?.otherBuy],
                    budget: ['#journey-budget', ko ? '예산 고치기' : 'Change budget'],
                    quantity: ['#ledger-qty', ko ? '수량 설정' : 'Set quantity'],
                    add: ['add', ko ? '표에 추가' : 'Add to ledger'],
                }[cause];
            }
        }
        if (detailEl) {
            detailEl.textContent = counted
                ? [t('ledger.selectionQtyHint', '{qty}\u00a0SCU 기준', { qty: countedScu(model, amount) }),
                    selling ? t('ledger.selectionPerScu', 'SCU당 {amount}', { amount: formatCredits(perScu) }) : t('planner.uex.profitRate', '{amount} / SCU · 이익률 {rate}', { amount: formatCredits(perScu), rate: formatPercent(model.profitRate) }),
                    zeroReason(model, qty), oldReason(model), overStock, overStock && t('ledger.stockTheory', '이론 수익')].filter(Boolean).join(' · ')
                : t('ledger.selectionNoQty', '수량을 입력하면 총 이익이 계산됩니다.');
        }
    }

    // UEX 패널의 현재 선택(상품·사는 곳·파는 곳)과 수량 입력으로 수익표 항목을 추가한다.
    function addFromUex() {
        const panel = window.VOLT_UEX_PANEL;
        const model = panel && panel.getCurrentModel ? panel.getCurrentModel() : null;
        if (!model || !model.bestBuy || !model.bestSell) {
            showToast(i18nT('ledger.errNoModel', '먼저 UEX에서 상품과 구매처·판매처 후보를 선택하세요.'));
            return;
        }
        if (!hasValidPrices(model)) {
            showToast(i18nT('ledger.errPrice', '유효한 사는 값·파는 값이 없어 추가할 수 없습니다.'));
            return;
        }
        const qtyInput = document.getElementById('ledger-qty');
        const qtyCheck = parseLedgerQty(qtyInput && qtyInput.value);
        if (!qtyCheck.ok) {
            const cause = zeroCause(model, 0);
            showToast(cause === 'stock' ? t('ledger.errSoldOut', '이 구매처는 품절로 보고되어 담을 양이 0\u00a0SCU입니다. 그래도 담으려면 수량을 직접 적어 주세요.')
                : cause === 'budget' ? t('ledger.errBudgetShort', '예산이 1\u00a0SCU 값보다 적어 담을 양이 0\u00a0SCU입니다. 예산을 고치거나 수량을 직접 적어 주세요.')
                    : qtyErrorMessage(qtyCheck.reason));
            return;
        }
        const qty = qtyCheck.qty;
        const cargoCheck = validateCargoCapacity();
        if (!cargoCheck.ok) {
            showToast(cargoCheck.message);
            renderSelectionSummary();
            return;
        }
        const overloaded = isCargoOverloaded(qty);
        const fmtLoc = panel.formatLocation || ((row) => (row && row.terminal_name) || '');
        items.push({
            id: makeId(),
            commodity: model.commodityLabel || model.commodityName || '',
            buyLoc: fmtLoc(model.bestBuy),
            buyPrice: Number(model.bestBuy.price_buy) || 0,
            sellLoc: fmtLoc(model.bestSell),
            sellPrice: Number(model.bestSell.price_sell) || 0,
            qty,
            // 담을 때 보고된 재고. 수량이 이보다 많은 줄은 표에 그렇다고 적는다.
            ...(model.selling || model.stockScu === null ? {} : { stock: model.stockScu }),
        });
        save();
        render();
        if (qtyInput) qtyInput.value = '';
        qtyTyped = false;
        addedChoice = choiceOf(model);
        renderSelectionSummary();
        const message = overloaded
            ? i18nT('ledger.addedOverload', '화물칸보다 많은 채로 수익표에 추가했습니다.')
            : i18nT('ledger.added', '수익표에 추가했습니다.');
        showToast(message);
    }

    function validateCargoCapacity() {
        const capacity = getCargoCapacity();
        if (capacity <= 0) {
            return { ok: false, message: i18nT('ledger.errCargoMissing', '먼저 함선을 선택하거나 운송 화물량(SCU)을 입력하세요.') };
        }
        return { ok: true };
    }

    function isCargoOverloaded(additionalQty = 0) {
        const capacity = getCargoCapacity();
        if (capacity <= 0) return false;
        return getUsedCargo() + additionalQty > capacity;
    }

    // 수량 입력 방어: 빈 값/0/음수/NaN/Infinity 차단, 소수는 floor(정수 SCU), 상한 초과 차단.
    function parseLedgerQty(rawValue) {
        const num = Number(rawValue);
        if (!Number.isFinite(num)) return { ok: false, reason: 'invalid' };
        const qty = Math.floor(num);
        if (qty < 1) return { ok: false, reason: 'tooSmall' };
        if (qty > MAX_LEDGER_QTY) return { ok: false, reason: 'tooLarge' };
        return { ok: true, qty };
    }

    function qtyErrorMessage(reason) {
        if (reason === 'tooLarge') {
            return t('ledger.errQtyTooLarge', '수량이 너무 큽니다. {max}\u00a0SCU 이하로 입력하세요.', { max: formatCount(MAX_LEDGER_QTY) });
        }
        return i18nT('ledger.errQty', '수량(SCU)을 1 이상 입력하세요.');
    }

    // 가격 방어: 사는 값·파는 값이 유한한 0 이상 값이어야 추가 허용(NaN/Infinity/음수 차단).
    function hasValidPrices(model) {
        const buy = Number(model?.bestBuy?.price_buy);
        const sell = Number(model?.bestSell?.price_sell);
        return Number.isFinite(buy) && buy >= 0 && Number.isFinite(sell) && sell >= 0;
    }

    function removeItem(id) {
        items = items.filter((it) => it.id !== id);
        addedChoice = '';
        save();
        render();
        renderSelectionSummary();
    }

    function clearAll() {
        if (!items.length) return;
        items = [];
        addedChoice = '';
        save();
        render();
        renderSelectionSummary();
    }

    function totals() {
        return items.reduce((acc, it) => {
            acc.qty += it.qty;
            acc.buy += it.buyPrice * it.qty;
            acc.sell += it.sellPrice * it.qty;
            return acc;
        }, { qty: 0, buy: 0, sell: 0 });
    }

    function profitClass(v) {
        return v > 0 ? ' ledger-profit-pos' : v < 0 ? ' ledger-profit-neg' : '';
    }

    function render() {
        const list = document.getElementById('ledger-list');
        const actions = document.getElementById('ledger-actions');
        if (!list) return;
        const t = totals();
        const totalProfit = t.sell - t.buy;
        if (!items.length) {
            list.innerHTML = `${renderTotalCards(t, totalProfit)}<div class="ledger-empty">${escapeHtml(i18nT('ledger.empty', '아직 추가한 상품이 없습니다. 위에서 구매처·판매처 후보를 선택한 뒤 수익표에 추가하세요.'))}</div>`;
            if (actions) actions.hidden = true;
            return;
        }
        const sorted = window.VOLT_TABLE_SORT.rows('planner-ledger', items, [
            row => row.commodity, row => row.buyLoc, row => row.sellLoc, row => row.qty, row => row.buyPrice * row.qty,
            row => row.sellPrice * row.qty, row => (row.sellPrice - row.buyPrice) * row.qty,
        ], render);
        list.innerHTML = `${renderCargoWarning(t.qty)}${renderTotalCards(t, totalProfit)}${renderDesktopTable(sorted, t, totalProfit)}${renderMobileCards(sorted)}`;
        if (actions) actions.hidden = false;
    }

    function renderTotalCards(total, totalProfit) {
        const usage = getCargoUsage();
        const cargoValue = usage.capacity > 0
            ? `${formatCount(usage.used)} / ${formatCount(usage.capacity)}\u00a0SCU`
            : `${formatCount(total.qty)}\u00a0SCU`;
        const cargoDetail = usage.capacity > 0
            ? renderCargoSummaryDetail(usage)
            : t('ledger.cargoSummaryNoLimit', '함선 또는 화물량 미지정');
        return `<div class="ledger-total-cards">
            ${renderTotalCard('ledger.summaryBuy', '총 투자금', formatCredits(total.buy))}
            ${renderTotalCard('ledger.summarySell', '예상 매출', formatCredits(total.sell))}
            ${renderTotalCard('ledger.summaryProfit', '예상 이익', formatCredits(totalProfit), profitClass(totalProfit))}
            ${renderTotalCard('ledger.summaryScu', '총 SCU', cargoValue, usage.isOver ? 'ledger-profit-neg' : '', cargoDetail, usage.isOver ? 'is-over-capacity' : '')}
        </div>`;
    }

    function renderCargoSummaryDetail(usage) {
        if (usage.isOver) {
            return t('ledger.cargoSummaryOver', '최대 {capacity}\u00a0SCU · 화물칸보다 {over}\u00a0SCU 많음', {
                capacity: formatCount(usage.capacity),
                over: formatCount(usage.overBy),
            });
        }
        return t('ledger.cargoSummaryDetail', '최대 {capacity}\u00a0SCU · 남은 {remaining}\u00a0SCU', {
            capacity: formatCount(usage.capacity),
            remaining: formatCount(usage.remaining),
        });
    }

    function renderTotalCard(key, fallback, value, cls = '', detail = '', cardClass = '') {
        const detailHtml = detail ? `<small>${escapeHtml(detail)}</small>` : '';
        const safeCardClass = cardClass ? ` ${escapeHtml(cardClass)}` : '';
        return `<div class="ledger-total-card${safeCardClass}"><span>${escapeHtml(i18nT(key, fallback))}</span><strong class="${escapeHtml(cls.trim())}">${escapeHtml(value)}</strong>${detailHtml}</div>`;
    }

    function renderCargoWarning(totalQty) {
        const usage = getCargoUsage();
        if (!usage.capacity || totalQty <= usage.capacity) return '';
        const message = t('ledger.cargoOverBanner', '수익표 총량이 화물칸보다 {over}\u00a0SCU 많습니다. 그대로 기록됩니다.', {
            over: formatCount(usage.overBy),
        });
        return `<div class="ledger-cargo-warning" role="alert">${escapeHtml(message)}</div>`;
    }

    function renderDesktopTable(sorted, total, totalProfit) {
        const rows = sorted.map((it) => {
            const buyTotal = it.buyPrice * it.qty;
            const sellTotal = it.sellPrice * it.qty;
            const profit = sellTotal - buyTotal;
            return `<tr>
                <td class="ledger-commodity">${escapeHtml(it.commodity)}</td>
                <td>${escapeHtml(it.buyLoc)}<small>${escapeHtml(formatCredits(it.buyPrice))} / SCU</small></td>
                <td>${escapeHtml(it.sellLoc)}<small>${escapeHtml(formatCredits(it.sellPrice))} / SCU</small></td>
                <td class="ledger-num">${renderQtyField(it)}</td>
                <td class="ledger-num">${escapeHtml(formatCredits(buyTotal))}</td>
                <td class="ledger-num">${escapeHtml(formatCredits(sellTotal))}</td>
                <td class="ledger-num ledger-profit${profitClass(profit)}">${escapeHtml(formatCredits(profit))}</td>
                <td><button class="ledger-remove" type="button" data-ledger-remove="${escapeHtml(it.id)}" aria-label="${escapeHtml(i18nT('ledger.col.remove', '삭제'))}">×</button></td>
            </tr>`;
        }).join('');
        return `<div class="ledger-table-wrap"><table class="ledger-table" data-sort-source="planner-ledger">
            <thead><tr>
                <th>${escapeHtml(i18nT('ledger.col.commodity', '품목'))}</th>
                <th>${escapeHtml(i18nT('ledger.col.buy', '구매처'))}</th>
                <th>${escapeHtml(i18nT('ledger.col.sell', '판매처'))}</th>
                <th class="ledger-num">${escapeHtml(i18nT('ledger.col.qty', '수량'))}</th>
                <th class="ledger-num">${escapeHtml(i18nT('ledger.col.buyTotal', '매입 총액'))}</th>
                <th class="ledger-num">${escapeHtml(i18nT('ledger.col.sellTotal', '판매 총액'))}</th>
                <th class="ledger-num">${escapeHtml(i18nT('ledger.col.profit', '이익'))}</th>
                <th></th>
            </tr></thead>
            <tbody>${rows}</tbody>
            <tfoot><tr class="ledger-total-row">
                <th colspan="3">${escapeHtml(i18nT('ledger.total', '합계'))}</th>
                <td class="ledger-num">${escapeHtml(formatCount(total.qty))}\u00a0SCU</td>
                <td class="ledger-num">${escapeHtml(formatCredits(total.buy))}</td>
                <td class="ledger-num">${escapeHtml(formatCredits(total.sell))}</td>
                <td class="ledger-num ledger-profit${profitClass(totalProfit)}">${escapeHtml(formatCredits(totalProfit))}</td>
                <td></td>
            </tr></tfoot>
        </table></div>`;
    }

    // 표 안에서 수량을 바로 고친다. 값은 change(입력을 마쳤을 때)에 반영한다.
    function renderQtyField(it) {
        const overStock = stockWarning(it.stock, it.qty);
        return `<input class="ledger-qty-edit" type="number" min="1" max="${MAX_LEDGER_QTY}" step="1" inputmode="numeric" value="${escapeHtml(String(it.qty))}" data-ledger-qty="${escapeHtml(it.id)}" aria-label="${escapeHtml(i18nT('ledger.qtyLabel', '수량 (SCU)'))}">\u00a0SCU${overStock ? `<small class="ledger-over-stock">${escapeHtml(overStock)}</small>` : ''}`;
    }

    function changeItemQty(id, rawValue) {
        const item = items.find((it) => it.id === id);
        if (!item) return;
        const parsed = parseLedgerQty(rawValue);
        if (parsed.ok) {
            item.qty = parsed.qty;
            save();
        } else {
            showToast(qtyErrorMessage(parsed.reason));
        }
        render();
        renderSelectionSummary();
    }

    function renderMobileCards(sorted) {
        const cards = sorted.map((it) => {
            const profit = (it.sellPrice - it.buyPrice) * it.qty;
            return `<article class="ledger-mobile-card">
                <div><strong>${escapeHtml(it.commodity)}</strong><button class="ledger-remove" type="button" data-ledger-remove="${escapeHtml(it.id)}" aria-label="${escapeHtml(i18nT('ledger.col.remove', '삭제'))}">×</button></div>
                <dl>
                    <div><dt>${escapeHtml(i18nT('ledger.col.buy', '구매처'))}</dt><dd>${escapeHtml(it.buyLoc)} · ${escapeHtml(formatCredits(it.buyPrice))}/SCU</dd></div>
                    <div><dt>${escapeHtml(i18nT('ledger.col.sell', '판매처'))}</dt><dd>${escapeHtml(it.sellLoc)} · ${escapeHtml(formatCredits(it.sellPrice))}/SCU</dd></div>
                    <div><dt>${escapeHtml(i18nT('ledger.col.qty', '수량'))}</dt><dd>${renderQtyField(it)}</dd></div>
                    <div><dt>${escapeHtml(i18nT('ledger.col.profit', '이익'))}</dt><dd class="ledger-profit${profitClass(profit)}">${escapeHtml(formatCredits(profit))}</dd></div>
                </dl>
            </article>`;
        }).join('');
        return `<div class="ledger-mobile-list">${cards}</div>`;
    }

    function setup() {
        document.getElementById('ledger-add')?.addEventListener('click', addFromUex);
        // 누른 순간 단추에 적혀 있던 일을 한다: 수량 칸에 커서를 둔 채 누르면 칸을 떠나며 자동 값이 들어가 '수량 설정'이 '표에 추가'로 바뀐다.
        // 아주 좁은 화면에서는 그때 금액이 길어져 단추가 다음 줄로 내려간다. 그러면 누름이 단추가 아니라 막대에 닿으므로 막대에서 듣는다.
        const bar = document.getElementById('planner-quick-profit'), quick = bar?.querySelector('button');
        let pressed = '', down = null;
        bar?.addEventListener('pointerdown', (event) => { pressed = event.target.closest('button') ? quick.dataset.action : ''; down = event; });
        bar?.addEventListener('click', (event) => {
            // 손가락은 그대로인데 단추가 내려간 때만이다. 단추 밖으로 끌고 나가 놓았으면 그만둔 것이다.
            const slipped = pressed && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 16;
            if (!slipped && !event.target.closest('button')) return;
            const action = (event.detail > 0 && pressed) || quick.dataset.action; // 키보드로 누르면(detail 0) 지금 적힌 일
            pressed = '';
            if (action === 'add') return addFromUex();
            const field = document.querySelector(action);
            field?.scrollIntoView({ block: 'center' });
            field?.focus({ preventScroll: true });
        });
        document.getElementById('ledger-clear')?.addEventListener('click', clearAll);
        document.getElementById('ledger-qty')?.addEventListener('input', (event) => { qtyTyped = event.target.value !== ''; renderSelectionSummary(); });
        // 커서가 있는 동안 미뤄 둔 자동 값은 칸을 떠날 때 넣는다.
        document.getElementById('ledger-qty')?.addEventListener('blur', renderSelectionSummary);
        document.getElementById('ledger-list')?.addEventListener('click', (event) => {
            const btn = event.target.closest('[data-ledger-remove]');
            if (btn) removeItem(btn.getAttribute('data-ledger-remove'));
        });
        document.getElementById('ledger-list')?.addEventListener('change', (event) => {
            const field = event.target.closest('[data-ledger-qty]');
            if (field) changeItemQty(field.getAttribute('data-ledger-qty'), field.value);
        });
        renderSelectionSummary();
        render();
    }

    // 화물칸이 바뀌면 표의 남은 칸과 수량 칸의 자동 값(fillQuantity)이 함께 바뀐다.
    function onCargoChange() {
        render();
        renderSelectionSummary();
    }

    function onLanguageChange() {
        renderSelectionSummary();
        render();
    }

    window.VOLT_TRADE_PLANNER = {
        init,
        setup,
        onLanguageChange,
        onCargoChange,
        refreshSelectionSummary: renderSelectionSummary,
        // 다른 상품 · 넘겨받은 거래 · 입력 초기화: 앞에서 적은 수량을 쓰지 않고 다시 계획의 수량을 따른다.
        forgetTyped: () => { qtyTyped = false; },
    };
})();
