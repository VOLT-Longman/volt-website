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

    let escapeHtml, formatCredits, i18nT, showToast;
    let items = [];

    function init(deps) {
        ({ escapeHtml, formatCredits, i18nT, showToast } = deps || {});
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
    function normalizeItem(it) {
        return {
            ...it,
            qty: Math.min(MAX_LEDGER_QTY, Math.max(1, Math.floor(Number(it.qty)))),
            buyPrice: Number(it.buyPrice),
            sellPrice: Number(it.sellPrice),
        };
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
        const qty = getQuantityValue();
        panel.classList.toggle('is-ready', ready);
        renderCargoLimitState(panel, ready, qty);
        renderSelectionLocation(model, ready);
        renderSelectionProfit(model, ready, qty);
    }

    function renderCargoLimitState(panel, ready, qty) {
        const usage = getCargoUsage();
        const over = ready && qty > 0 && usage.capacity > 0 && qty > usage.remaining;
        const overloaded = over || usage.isOver;
        const blocked = ready && usage.capacity <= 0;
        panel.classList.toggle('is-over-capacity', overloaded);
        panel.classList.toggle('is-capacity-blocked', blocked);
        setText('profit-selection-status', getSelectionStatus(ready, usage.capacity, usage.remaining, overloaded));
        updateQuantityLimit();
        updateCargoHint(usage.capacity, usage.used, usage.remaining, overloaded);
        updateAddButtonState(ready, blocked);
    }

    function getSelectionStatus(ready, capacity, _remaining, over) {
        if (!ready) return t('ledger.selectionWaiting', '후보 선택 대기');
        if (capacity <= 0) return t('ledger.selectionCargoMissing', '화물칸 크기 입력 필요');
        if (over) return t('ledger.selectionCargoOver', '화물칸 초과');
        return t('ledger.selectionReady', '추가 가능');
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

    function renderSelectionProfit(model, ready, qty) {
        const profitEl = document.getElementById('profit-selected-profit');
        const detailEl = document.getElementById('profit-selected-profit-detail');
        const perScu = ready ? (Number(model.bestSell.price_sell) || 0) - (Number(model.bestBuy.price_buy) || 0) : 0;
        const total = ready && qty > 0 ? perScu * qty : 0;
        if (profitEl) {
            profitEl.textContent = ready ? formatCredits(qty > 0 ? total : perScu) : '-';
            profitEl.className = profitClass(total || perScu).trim();
        }
        const quick = document.getElementById('planner-quick-profit');
        if (quick) {
            quick.hidden = !ready || !hasValidPrices(model);
            if (!quick.hidden) {
                const ko = uiLocale() === 'ko-KR';
                const panel = document.getElementById('profit-selection-panel');
                const blocked = panel.classList.contains('is-capacity-blocked');
                const over = panel.classList.contains('is-over-capacity');
                const limited = Number.isFinite(model.tradeLimitScu) && qty > model.tradeLimitScu;
                const note = limited ? (ko ? '재고·수요 초과 · 이론 이익' : 'Above supply/demand · theoretical')
                    : (ko ? '예상 이익' : 'Est. profit');
                quick.querySelector('small').textContent = [
                    blocked || over ? document.getElementById('profit-selection-status').textContent : '',
                    note, formatCount(qty || 1) + ' SCU'
                ].filter(Boolean).join(' · ');
                const value = quick.querySelector('strong');
                value.textContent = profitEl.textContent;
                value.className = profitEl.className;
                const action = quick.querySelector('button');
                action.dataset.action = blocked ? 'logistics-cargo' : over || !qty ? 'ledger-qty' : 'add';
                action.textContent = blocked ? (ko ? '화물칸 입력' : 'Set capacity')
                    : over || !qty ? (ko ? '수량 설정' : 'Set quantity') : (ko ? '표에 추가' : 'Add to ledger');
            }
        }
        if (detailEl) {
            detailEl.textContent = ready && qty > 0
                ? `${t('ledger.selectionQtyHint', '{qty}\u00a0SCU 기준', { qty: formatCount(qty) })} · ${t('ledger.selectionPerScu', 'SCU당 {amount}', { amount: formatCredits(perScu) })}`
                : t('ledger.selectionNoQty', '수량을 입력하면 총 이익이 계산됩니다.');
            if (ready && Number.isFinite(model.tradeLimitScu) && qty > model.tradeLimitScu) {
                detailEl.textContent += ` · ${t('ledger.stockWarning', '보고된 재고·수요 한도 {limit}\u00a0SCU 초과 · 이론 수익', { limit: formatCount(model.tradeLimitScu) })}`;
            }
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
            showToast(qtyErrorMessage(qtyCheck.reason));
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
        });
        save();
        render();
        if (qtyInput) qtyInput.value = '';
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
        save();
        render();
        renderSelectionSummary();
    }

    function clearAll() {
        if (!items.length) return;
        items = [];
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
        return `<input class="ledger-qty-edit" type="number" min="1" max="${MAX_LEDGER_QTY}" step="1" inputmode="numeric" value="${escapeHtml(String(it.qty))}" data-ledger-qty="${escapeHtml(it.id)}" aria-label="${escapeHtml(i18nT('ledger.qtyLabel', '수량 (SCU)'))}">\u00a0SCU`;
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
        document.querySelector('#planner-quick-profit button')?.addEventListener('click', (event) => {
            const action = event.currentTarget.dataset.action;
            if (action === 'add') return addFromUex();
            const field = document.getElementById(action);
            field?.scrollIntoView({ block: 'center' });
            field?.focus({ preventScroll: true });
        });
        document.getElementById('ledger-clear')?.addEventListener('click', clearAll);
        document.getElementById('ledger-qty')?.addEventListener('input', renderSelectionSummary);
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

    // 화물량 입력 시, 수량 입력칸이 비어 있으면 기본값으로 채운다(편의).
    function onCargoChange() {
        const cargo = document.getElementById('logistics-cargo');
        const qty = document.getElementById('ledger-qty');
        if (cargo && qty && !qty.value && Number(cargo.value) > 0) {
            const remaining = getRemainingCargo();
            qty.value = remaining > 0 ? String(remaining) : '';
        }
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
    };
})();
