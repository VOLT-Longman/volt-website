/**
 * VOLT UEX 패널(DOM 렌더링) 계층 — main.js에서 분리.
 *
 * UEX 거래 후보 패널의 DOM 렌더/상품 피커/위치·행성계 필터/추천 무역품 UI를 담당한다.
 * 순수 데이터/계산은 js/uex.js(VOLT_UEX), 공용 포매터·로컬라이즈·피커 헬퍼는 main.js에서
 * init(deps)로 주입받는다. 로드: 무역플래너를 처음 열 때 uex.js 다음에 받는다(js/helper-common.js TABS['trade-planner']).
 */
(function () {
    'use strict';

    // uex.js가 로드 실패해도 이 패널이 죽지 않도록 빈 객체 폴백. 미존재 메서드 호출은
    // 기존 try/catch·null-모델 가드가 "네트워크 실패"와 동일하게 처리해 에러 UI로 흡수한다.
    const uex = window.VOLT_UEX || {};
    if (!window.VOLT_UEX) console.warn('VOLT_UEX 미로드 — UEX 패널이 로드 실패 UI로 폴백합니다');

    // main.js가 주입하는 공용 의존성(이름 동일 → 이동한 코드 무수정).
    let escapeHtml, i18nT, formatCredits, formatPercent,
        formatCommodityLabel, getCommodityKoreanName,
        setupSearchPicker, closePicker, announcePickerSelection, trapFocus,
        UEX_CACHE_TTL_MS, RECOMMENDED_COMMODITY_CANDIDATES;

    // UEX 패널 소유 상태(main.js에서 이동).
    let currentUexModel = null;
    let candidateRequest = 0;
    // 이용자가 누르거나 다른 화면에서 넘겨받은 곳만 적는다. 빈칸이면 자동이다(화물칸 · 예산 · 가격 기준 · 필터가 바뀌면 다시 고른다).
    let currentUexSelection = { buyKey: '', sellKey: '' };
    let currentUexLocationFilter = 'all';
    let currentUexSystemFilter = [];
    let availableUexCommodities = [];
    let locationModalTrigger = null;
    let locationModalRequest = 0;
    let commodityLoad = null;
    let handedOver = false; // 다른 화면에서 거래를 넘겨받았는가

    function init(deps) {
        ({
            escapeHtml, i18nT, formatCredits, formatPercent,
            formatCommodityLabel, getCommodityKoreanName,
            setupSearchPicker, closePicker, announcePickerSelection, trapFocus,
            UEX_CACHE_TTL_MS, RECOMMENDED_COMMODITY_CANDIDATES,
        } = deps || {});
    }

    function t(key, fallback, vars = {}) {
        const template = i18nT ? i18nT(key, fallback) : fallback;
        return String(template || '').replace(/\{(\w+)\}/g, (_, name) => (
            Object.hasOwn(vars, name) ? String(vars[name]) : ''
        ));
    }

    function isEnglish() {
        return window.VOLT_I18N?.getLang?.() === 'en';
    }

    function uiLocale() {
        return isEnglish() ? 'en-US' : 'ko-KR';
    }

    function formatCount(value) {
        return Number(value).toLocaleString(uiLocale());
    }

    function formatUexLastUpdated(source, mode = 'full') {
        const timestamp = source?.date_modified || source?.lastUpdated;
        if (!timestamp) {
            return mode === 'short'
                ? t('planner.uex.updatedUnknown', '갱신 시각 미확인')
                : t('planner.uex.updatedMissing', '최근 갱신 시각을 확인할 수 없습니다.');
        }
        // 보고 시각은 다른 무역 화면처럼 "3시간 전"으로 적는다.
        const time = window.VOLT_HELPER.age(timestamp);
        if (mode === 'time') return time;
        if (mode === 'short') return `${t('planner.uex.updatedPrefix', '갱신')} ${time}`;
        return t('planner.uex.updatedFull', '최근 갱신: {time}', { time });
    }

    function refreshProfitSelection() {
        if (window.VOLT_TRADE_PLANNER?.refreshSelectionSummary) {
            window.VOLT_TRADE_PLANNER.refreshSelectionSummary();
        }
        window.VOLT_JOURNEY?.tradeSelection?.(currentUexModel);
    }

    function setupUexLivePanel() {
        const select = document.getElementById('uex-commodity-select');
        const search = document.getElementById('uex-commodity-search');
        const results = document.getElementById('uex-commodity-results');
        const uexResults = document.getElementById('uex-results');
        const button = document.getElementById('uex-refresh');
        const recommendButton = document.getElementById('uex-recommend-refresh');
        const recommendResults = document.getElementById('uex-recommend-results');
        if (!select || !search || !results || !button) return;
        setupSearchPicker(search, results, renderCommodityResults, selectCommodity);
        results.addEventListener('click', (event) => {
            const option = event.target.closest('[data-commodity-id]');
            if (option) selectCommodity(option.getAttribute('data-commodity-id'));
        });
        document.addEventListener('click', (event) => {
            if (!event.target.closest('.uex-live-controls')) closePicker(search, results);
        });
        button.addEventListener('click', () => renderUexCommodityCandidates(select.value, { forceRefresh: true }));
        uexResults?.addEventListener('click', handleUexCandidateClick);
        document.addEventListener('click', handleLocationModalBackdropClick);
        document.addEventListener('keydown', handleLocationModalKeydown);
        if (recommendButton) recommendButton.addEventListener('click', renderRecommendedCommodities);
        if (recommendResults) {
            recommendResults.addEventListener('click', (event) => {
                const option = event.target.closest('[data-recommended-commodity-id]');
                if (!option) return;
                const commodityId = option.getAttribute('data-recommended-commodity-id');
                const keep = holdPlace(option); // 위의 후보 목록이 비었다가 다시 채워져도 누른 카드는 손가락 밑에 있다
                window.VOLT_JOURNEY?.startTrip?.(); // 카드에 적힌 양과 수익이 그대로 이번 운송 계획이 된다
                selectCommodity(commodityId);
                renderUexCommodityCandidates(commodityId, {}, option);
                keep();
            });
        }
        document.querySelectorAll('[data-uex-loc]').forEach((locBtn) => {
            locBtn.addEventListener('click', () => {
                currentUexLocationFilter = locBtn.getAttribute('data-uex-loc') || 'all';
                updateUexLocFilterButtons();
                redrawRecommended();
                if (select.value) renderUexCommodityCandidates(select.value);
            });
        });
        const systemChips = document.getElementById('uex-system-chips');
        if (systemChips) {
            systemChips.addEventListener('click', (event) => {
                const chip = event.target.closest('[data-uex-system]');
                if (!chip) return;
                const value = chip.getAttribute('data-uex-system');
                if (value === '') {
                    currentUexSystemFilter = []; // 전체
                } else {
                    const next = new Set(currentUexSystemFilter);
                    if (next.has(value)) next.delete(value); else next.add(value);
                    currentUexSystemFilter = Array.from(next);
                }
                updateUexSystemChips();
                redrawRecommended();
                if (select.value) renderUexCommodityCandidates(select.value);
            });
        }
        updateUexLocFilterButtons();
        commodityLoad = loadUexCommodities();
        // 새로 연 화면에 전에 보던 거래를 되살린다. 다른 화면에서 거래를 넘겨받는 중이면 하지 않는다: 둘이 겹치면 보낸 거래의 계획이 아니라 그 위의 가게 목록에서 화면이 멈춘다.
        commodityLoad.then(() => { if (!handedOver) window.VOLT_JOURNEY?.restoreTrade?.(); });
    }

    function updateUexLocFilterButtons() {
        document.querySelectorAll('[data-uex-loc]').forEach((locBtn) => {
            const active = locBtn.getAttribute('data-uex-loc') === currentUexLocationFilter;
            locBtn.classList.toggle('uex-loc-active', active);
            locBtn.setAttribute('aria-pressed', String(active));
        });
    }

    // 행성계 칩을 현재 상품의 가격 데이터에 실제로 존재하는 행성계로만 렌더한다.
    // 데이터에 없는 선택은 떨어내(stale 방지) 빈 상태 혼동을 막는다.
    function renderUexSystemChips(model) {
        const wrap = document.getElementById('uex-system-filter');
        const chips = document.getElementById('uex-system-chips');
        if (!wrap || !chips) return;
        const systems = Array.isArray(model?.availableSystems) ? model.availableSystems : [];
        if (systems.length <= 1) {
            // 행성계가 1개 이하면 필터가 무의미 → 숨기고 선택도 초기화.
            wrap.hidden = true;
            chips.innerHTML = '';
            if (currentUexSystemFilter.length) currentUexSystemFilter = [];
            return;
        }
        currentUexSystemFilter = currentUexSystemFilter.filter((name) => systems.includes(name));
        wrap.hidden = false;
        // 같은 행성계면 단추를 새로 만들지 않는다: 키보드로 누른 단추의 초점이 남는다.
        const values = ['', ...systems];
        if (chips.children.length !== values.length || values.some((value, index) => chips.children[index].dataset.uexSystem !== value)) {
            chips.innerHTML = values.map((value) => `<button type="button" class="uex-loc-btn uex-system-chip" data-uex-system="${escapeHtml(value)}"></button>`).join('');
        }
        values.forEach((value, index) => { chips.children[index].textContent = value ? window.VOLT_HELPER.systemLabel(value) : t('planner.sys.all', '전체'); });
        updateUexSystemChips();
    }

    function updateUexSystemChips() {
        document.querySelectorAll('#uex-system-chips [data-uex-system]').forEach((chip) => {
            const value = chip.getAttribute('data-uex-system');
            const active = value === '' ? currentUexSystemFilter.length === 0 : currentUexSystemFilter.includes(value);
            chip.classList.toggle('uex-loc-active', active);
            chip.setAttribute('aria-pressed', String(active));
        });
    }

    function getUexLocationLabel(type) {
        const ko = { station: '스테이션', city: '도시', ground: '지상기지', unclassified: '미분류' }[type] || '미분류';
        return t(`planner.badge.${type}`, ko);
    }

    // 추천 무역품 "추천 기준" 문구 — 현재 위치/행성계 필터를 그대로 따른다.
    function recommendBasisText() {
        const ko = { all: '추천 기준: 전체 거래 후보', auto: '추천 기준: 스테이션/도시 거래 후보', ground: '추천 기준: 지상기지 거래 후보' };
        const key = currentUexLocationFilter === 'auto' ? 'planner.rec.basisAuto' : currentUexLocationFilter === 'ground' ? 'planner.rec.basisGround' : 'planner.rec.basisAll';
        const base = t(key, ko[currentUexLocationFilter] || ko.all);
        return currentUexSystemFilter.length ? `${base} · ${currentUexSystemFilter.map((name) => window.VOLT_HELPER.systemLabel(name)).join(', ')}` : base;
    }

    function renderUexLocBadge(row) {
        const type = uex.getLocationType ? uex.getLocationType(row) : 'unclassified';
        return `<span class="uex-loc-badge uex-loc-badge-${type}">${escapeHtml(getUexLocationLabel(type))}</span>`;
    }

    async function loadUexCommodities() {
        const select = document.getElementById('uex-commodity-select');
        const status = document.getElementById('uex-status');
        if (!select || !status) return;
        status.textContent = t('planner.uex.loadingCommodities', 'UEX 상품 목록을 불러오는 중입니다.');
        document.getElementById('uex-commodities-retry')?.remove();
        try {
            const commodities = await uex.fetchUexData('commodities', UEX_CACHE_TTL_MS.commodities);
            const visible = commodities.filter((item) => item.is_visible && item.is_available_live);
            availableUexCommodities = visible;
            select.innerHTML = `<option value="">${escapeHtml(t('planner.uex.selectCommodity', '상품 선택'))}</option>${visible.map((item) => (
                `<option value="${escapeHtml(String(item.id))}">${escapeHtml(formatCommodityLabel(item.name))}</option>`
            )).join('')}`;
            select.disabled = false;
            const search = document.getElementById('uex-commodity-search');
            if (search) search.disabled = false;
            const recommendButton = document.getElementById('uex-recommend-refresh');
            if (recommendButton) recommendButton.disabled = false;
            status.textContent = t('planner.uex.loadedCommodities', '상품 {count}종을 불러왔습니다.', { count: visible.length });
        } catch (error) {
            const errorType = uex.uexErrorType ? uex.uexErrorType(error) : 'network';
            console.warn('UEX commodity load failed', errorType, error);
            select.innerHTML = `<option value="">${escapeHtml(t('planner.uex.loadFailedOption', '상품 목록을 불러오지 못했습니다'))}</option>`;
            const recommendButton = document.getElementById('uex-recommend-refresh');
            if (recommendButton) recommendButton.disabled = true;
            status.textContent = uexErrorMessage(errorType);
            // 상품 목록을 못 받으면 검색 칸이 꺼진 채로 남는다. 바로 옆에 다시 받는 단추를 둔다.
            const retry = document.createElement('button');
            retry.type = 'button'; retry.id = 'uex-commodities-retry'; retry.className = 'uex-error-retry';
            retry.textContent = t('planner.uex.errorRetry', '다시 조회');
            retry.addEventListener('click', () => { commodityLoad = loadUexCommodities(); });
            status.after(retry);
        }
    }

    function renderCommodityResults(query = '') {
        const input = document.getElementById('uex-commodity-search');
        const results = document.getElementById('uex-commodity-results');
        if (!input || !results) return;
        const normalized = query.trim().toLowerCase();
        const items = availableUexCommodities
            .filter((item) => !normalized || buildCommoditySearchText(item).includes(normalized));
        results.innerHTML = items.length
            ? items.map(renderCommodityOption).join('')
            : `<div class="planner-picker-empty">${escapeHtml(t('planner.uex.noSearchResults', '검색 결과가 없습니다. 영문 상품명 또는 코드로 다시 검색해 보세요.'))}</div>`;
        results.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    }

    function buildCommoditySearchText(item) {
        return [item.name, getCommodityKoreanName(item.name), item.code, item.category_name].filter(Boolean).join(' ').toLowerCase();
    }
    function renderCommodityOption(item) {
        const selected = document.getElementById('uex-commodity-select')?.value === String(item.id);
        // 영어 화면에는 한글 이름을 붙이지 않는다(검색은 buildCommoditySearchText 가 계속 한글도 맞춘다).
        const korean = isEnglish() ? '' : getCommodityKoreanName(item.name);
        const meta = [korean, item.code, item.category_name].filter(Boolean).join(' · ');
        return `<button class="planner-picker-option" type="button" role="option" aria-selected="${selected}" data-commodity-id="${escapeHtml(String(item.id))}">
            <strong>${escapeHtml(item.name)}</strong>
            ${meta ? `<span>${escapeHtml(meta)}</span>` : ''}
        </button>`;
    }

    function selectCommodity(id) {
        const item = availableUexCommodities.find((commodity) => String(commodity.id) === String(id));
        const select = document.getElementById('uex-commodity-select');
        const search = document.getElementById('uex-commodity-search');
        const button = document.getElementById('uex-refresh');
        if (!item || !select || !search || !button) return;
        candidateRequest += 1;
        select.value = String(item.id);
        search.value = formatCommodityLabel(item.name);
        button.disabled = false;
        renderCommoditySummary(item);
        currentUexModel = null;
        currentUexSelection = { buyKey: '', sellKey: '' };
        // 직전 상품의 행성계 칩은 stale이므로 조회 전까지 숨긴다.
        const systemFilterWrap = document.getElementById('uex-system-filter');
        if (systemFilterWrap) { systemFilterWrap.hidden = true; }
        const uexResults = document.getElementById('uex-results');
        if (uexResults) uexResults.innerHTML = `<div class="uex-empty">${escapeHtml(t('planner.uex.selectFirst', '상품 선택 후 거래 후보를 조회할 수 있습니다.'))}</div>`;
        // 앞 상품에 적은 수량이나 무역 경로가 보낸 양이 새 상품의 계산에 남지 않게 한다.
        window.VOLT_TRADE_PLANNER?.forgetTyped?.();
        window.VOLT_JOURNEY?.goodChosen?.(Number(item.id));
        refreshProfitSelection();
        announcePickerSelection(t('planner.uex.selectedAnnouncement', '{commodity} 상품을 선택했습니다.', { commodity: formatCommodityLabel(item.name) }));
        closePicker(search, document.getElementById('uex-commodity-results'));
    }

    function renderCommoditySummary(item) {
        const summary = document.getElementById('uex-commodity-summary');
        if (!summary) return;
        summary.hidden = false;
        const meta = [isEnglish() ? '' : getCommodityKoreanName(item.name), item.code, item.category_name].filter(Boolean).join(' · ');
        summary.innerHTML = `<strong>${escapeHtml(item.name)}</strong>${meta ? `<span>${escapeHtml(meta)}</span>` : ''}<small>${escapeHtml(t('planner.uex.ready', '후보 조회 준비 완료'))}</small>`;
    }

    // 실패 종류(timeout/network/invalid)별 사용자 문구.
    function uexErrorMessage(errorType) {
        if (errorType === 'login') return t('planner.uex.errorLogin', '가격을 보려면 로그인이 필요합니다.');
        if (errorType === 'member') return t('planner.uex.errorMember', '가격은 커뮤니티 멤버만 볼 수 있습니다.');
        if (errorType === 'timeout') return t('planner.uex.errorTimeout', 'UEX 응답이 지연되고 있습니다. 잠시 후 다시 조회해 주세요.');
        if (errorType === 'unavailable') return t('planner.uex.errorUnavailable', '지금 UEX 가격을 받아 올 수 없습니다. 잠시 뒤 다시 조회해 주세요.');
        if (errorType === 'invalid') return t('planner.uex.errorInvalid', 'UEX 응답 형식이 올바르지 않습니다. 잠시 후 다시 조회해 주세요.');
        return t('planner.uex.errorNetwork', 'UEX 연결에 실패했습니다. 네트워크 상태를 확인하고 다시 조회해 주세요.');
    }

    // 조용한 빈 화면 대신 명확한 error state + 재시도 버튼을 노출한다.
    function renderUexErrorState(errorType) {
        return `<div class="uex-error" role="alert">
            <p>${escapeHtml(uexErrorMessage(errorType))}</p>
            <button type="button" class="uex-error-retry" data-uex-retry>${escapeHtml(t('planner.uex.errorRetry', '다시 조회'))}</button>
        </div>`;
    }

    // 고른 후보의 보고가 가격 기준(다른 무역 화면과 함께 쓰는 값)보다 오래됐거나 보고 시각을 모를 때만 경고한다(사용 자체는 막지 않는다).
    function renderUexStaleBanner(model) {
        if (![model.bestBuy, model.bestSell].some((row) => row?.uexOld)) return '';
        const lastLabel = model.lastUpdated
            ? t('planner.uex.lastSuccessAt', '마지막 갱신: {time}', { time: formatUexLastUpdated(model, 'time') })
            : '';
        return `<div class="uex-stale uex-stale-danger" role="status">
            <span>${escapeHtml(t('planner.uex.staleWarning', '표시된 가격은 최신이 아닐 수 있습니다. 출발 전 UEX Corp에서 재확인하세요.'))}</span>
            ${lastLabel ? `<small>${escapeHtml(lastLabel)}</small>` : ''}
        </div>`;
    }

    // 고른 곳 · 필터와 이번 운송 계획의 선택(예산 · 운송할 양 · 거래 방식)으로 계산한다. 그래서 이 화면의 모든 금액이 같은 수가 된다.
    function buildCurrentModel(prices, commodity) {
        return uex.buildUexCandidateModel(prices, commodity, currentUexSelection, currentUexLocationFilter, currentUexSystemFilter, window.VOLT_JOURNEY?.getSelection?.());
    }

    async function renderUexCommodityCandidates(commodityId, options = {}, pressed = null) {
        const requestId = ++candidateRequest;
        const isCurrent = () => requestId === candidateRequest && String(document.getElementById('uex-commodity-select')?.value) === String(commodityId);
        const status = document.getElementById('uex-status');
        const results = document.getElementById('uex-results');
        if (!commodityId || !status || !results) return;
        status.textContent = t('planner.uex.loadingCandidates', '거래 후보를 조회하는 중입니다...');
        results.innerHTML = `<div class="uex-loading">${escapeHtml(t('planner.uex.loadingCandidates', '거래 후보를 조회하는 중입니다...'))}</div>`;
        shownAllSides.clear();
        try {
            const prices = await uex.fetchUexData(`commodities/${encodeURIComponent(commodityId)}/prices`, UEX_CACHE_TTL_MS.prices, options);
            if (!isCurrent()) return;
            const keep = holdPlace(pressed, false); // 시세가 늦게 와도 적고 있던 칸이나 누른 카드가 화면 밖으로 밀리지 않는다
            const selectedCommodity = availableUexCommodities.find((item) => String(item.id) === String(commodityId));
            // 칩 소스(행성계)는 전체 가격에서 뽑고, 사라진 선택은 떨어낸 뒤 필터를 적용한다.
            const systems = uex.listStarSystems ? uex.listStarSystems(prices) : [];
            currentUexSystemFilter = currentUexSystemFilter.filter((name) => systems.includes(name));
            const model = buildCurrentModel(prices, selectedCommodity);
            // 고른 곳의 가격이 새 자료에 없으면 다른 곳으로 몰래 바꾸지 않고 알린다. 그다음 조회는 전체 후보에서 다시 고른다.
            const missing = currentUexSelection.buyKey && !model.buyPicked ? t('planner.uex.noBuyAtDeparture', '선택한 출발지의 구매 가격 자료가 없습니다.')
                : currentUexSelection.sellKey && !model.sellPicked ? t('planner.uex.noSellAtDestination', '선택한 도착지의 판매 가격 자료가 없습니다.') : '';
            if (missing) { currentUexSelection = { buyKey: '', sellKey: '' }; currentUexModel = null; results.textContent = missing; status.textContent = ''; refreshProfitSelection(); keep(); return; }
            currentUexModel = model;
            renderUexSystemChips(currentUexModel);
            results.innerHTML = renderUexCandidateCards(currentUexModel);
            status.textContent = formatUexLastUpdated(currentUexModel);
            const card = recommended.find((item) => item.commodity === selectedCommodity);
            if (card) card.prices = prices; // 이 상품의 시세를 새로 받았으면 추천 카드도 같은 시세로 적는다
            redrawRecommended();
            refreshProfitSelection();
            keep();
        } catch (error) {
            if (!isCurrent()) return;
            currentUexModel = null;
            const errorType = uex.uexErrorType ? uex.uexErrorType(error) : 'network';
            console.warn('UEX candidate load failed', errorType, error);
            const keep = holdPlace(pressed, false);
            results.innerHTML = renderUexErrorState(errorType);
            status.textContent = uexErrorMessage(errorType);
            refreshProfitSelection();
            keep();
        }
    }

    function handleUexCandidateClick(event) {
        const retryButton = event.target.closest('[data-uex-retry]');
        if (retryButton) {
            const select = document.getElementById('uex-commodity-select');
            if (select && select.value) renderUexCommodityCandidates(select.value, { forceRefresh: true });
            return;
        }
        const listButton = event.target.closest('[data-uex-location-list]');
        if (listButton) {
            openLocationTradeModal(listButton);
            return;
        }
        const moreButton = event.target.closest('[data-uex-more]');
        if (moreButton && currentUexModel) {
            const side = moreButton.getAttribute('data-uex-more');
            shownAllSides.add(side);
            refreshUexModelForPlannerInputs(false);
            document.querySelector(`#uex-results .uex-candidate-card[data-uex-side="${side}"]:nth-child(${PHONE_CANDIDATES + 1}) .uex-candidate-select`)?.focus();
            return;
        }
        const option = event.target.closest('[data-uex-side][data-uex-key]');
        if (!option || !currentUexModel) return;
        const side = option.getAttribute('data-uex-side');
        const key = option.getAttribute('data-uex-key');
        if (side === 'buy') currentUexSelection.buyKey = key;
        if (side === 'sell') currentUexSelection.sellKey = key;
        currentUexModel = buildCurrentModel(currentUexModel.rawPrices, currentUexModel.commodity);
        const keep = holdPlace(option.closest('.uex-candidate-card'));
        document.getElementById('uex-results').innerHTML = renderUexCandidateCards(currentUexModel);
        document.getElementById('uex-status').textContent = formatUexLastUpdated(currentUexModel);
        refreshProfitSelection();
        keep(); // 계획과 요약까지 다시 그린 뒤에 자리를 맞춘다: 안내가 늘거나 줄면 그 아래가 움직인다
    }

    const PHONE_CANDIDATES = 3;
    const shownAllSides = new Set();

    function renderUexCandidateCards(model) {
        const stale = renderUexStaleBanner(model);
        if (!model.buyOptions.length && !model.sellOptions.length) return `${stale}<div class="uex-empty">${escapeHtml(t('planner.uex.emptyCandidates', '현재 표시할 구매처·판매처 후보가 없습니다.'))}</div>`;
        const warning = model.bestBuy && model.bestSell && model.profitPerScu <= 0
            ? `<p class="uex-warning">${escapeHtml(t('planner.uex.lossWarning', '현재 선택 조합은 수익이 없거나 손실이 발생할 수 있습니다.'))}</p>`
            : '';
        const estimate = totalsKnown(model, 'sell')
            ? `<p class="uex-warning uex-capacity-estimate">${escapeHtml(t('planner.uex.quantityEstimate', '계산 수량 {usable}\u00a0SCU (화물칸 {cargo}\u00a0SCU, 보고된 재고와 예산 반영). 판매처가 몇 SCU까지 받아 주는지는 자료에 없습니다. 가격과 재고는 보고 시점의 참고값입니다.', { cargo: formatCount(model.cargoTarget), usable: formatCount(model.usableScu) }))}</p>`
            : '';
        return `
            ${stale}
            ${renderUexSummaryGrid(model)}
            ${warning}
            ${estimate}
            <div class="uex-candidate-layout">
                ${renderUexCandidateColumn(model, 'buy')}
                ${renderUexCandidateColumn(model, 'sell')}
            </div>`;
    }

    // 총액은 살 곳과 팔 곳이 다 있을 때만 적는다: 파는 상점이 없는 상품(퀀터늄 등)에 '필요 자금 0'이라고 적으면 공짜로 읽힌다. 이미 가진 상품을 팔 때는 판매 금액만 적는다.
    function totalsKnown(model, side) {
        return model.cargoTarget > 0 && (model.selling ? side === 'sell' && Boolean(model.bestSell) : Boolean(model.bestBuy && model.bestSell));
    }

    function renderUexSummaryGrid(model) {
        const buyPrice = model.bestBuy ? `${formatCredits(model.bestBuy.price_buy)} / SCU` : t('planner.uex.noBuy', '구매처 후보 없음');
        const sellPrice = model.bestSell ? `${formatCredits(model.bestSell.price_sell)} / SCU` : t('planner.uex.noSell', '판매처 후보 없음');
        // 화물칸 크기를 모르면 총액은 0 이 아니라 '모름'이다. 아래 막대 · 선택 요약과 같이 SCU당 값만 적는다. 사는 값이나 파는 값이 없으면 수익은 자료에 없다.
        const sized = model.cargoTarget > 0, priced = Boolean(model.bestBuy && model.bestSell);
        const [profit, rate] = !priced ? [t('planner.uex.noData', '자료에 없음'), '']
            : sized ? [formatCredits(model.estimatedProfit), t('planner.uex.profitRate', '{amount} / SCU · 이익률 {rate}', { amount: formatCredits(model.profitPerScu), rate: formatPercent(model.profitRate) })]
                : [`${formatCredits(model.profitPerScu)} / SCU`, `${t('planner.rec.rate', '예상 이익률')} ${formatPercent(model.profitRate)}`];
        return `<div class="uex-summary-grid">
            ${renderUexSummaryCard(t('planner.uex.summaryCommodity', '선택 상품'), model.commodityLabel, formatUexLastUpdated(model))}
            ${renderUexSummaryCard(t('planner.uex.summaryBuy', '선택한 구매처'), formatUexLocation(model.bestBuy), totalsKnown(model, 'buy') ? `${buyPrice} · ${t('planner.uex.requiredFunds', '필요 자금 {amount}', { amount: formatCredits(model.purchaseCost) })}` : buyPrice)}
            ${renderUexSummaryCard(t('planner.uex.summarySell', '선택한 판매처'), formatUexLocation(model.bestSell), totalsKnown(model, 'sell') ? `${sellPrice} · ${t('planner.uex.expectedRevenue', '예상 매출 {amount}', { amount: formatCredits(model.grossRevenue) })}` : sellPrice)}
            ${renderUexSummaryCard(t('planner.uex.summaryProfit', '예상 수익'), profit, rate)}
        </div>`;
    }

    function renderUexSummaryCard(label, title, detail) {
        return `<article class="uex-summary-card">
            <span>${escapeHtml(label)}</span>
            <strong>${escapeHtml(title || t('planner.uex.unselected', '미선택'))}</strong>
            <b>${escapeHtml(detail || '')}</b>
        </article>`;
    }

    function renderUexCandidateColumn(model, side) {
        const isBuy = side === 'buy';
        const rows = isBuy ? model.buyOptions : model.sellOptions;
        const selectedKey = (isBuy ? model.bestBuy : model.bestSell)?.uexKey;
        const title = isBuy ? t('planner.uex.buyColumn', '구매처 후보') : t('planner.uex.sellColumn', '판매처 후보');
        const filtered = (model.locationFilter && model.locationFilter !== 'all') || (Array.isArray(model.systemFilter) && model.systemFilter.length > 0);
        const empty = filtered
            ? t('planner.uex.emptyFiltered', '선택한 필터 조건에 해당하는 후보가 없습니다.')
            : (isBuy ? t('planner.uex.emptyBuy', '현재 UEX 기준 구매처 후보가 없습니다.') : t('planner.uex.emptySell', '현재 UEX 기준 판매처 후보가 없습니다.'));
        const summary = !totalsKnown(model, side) ? '' : isBuy
            ? t('planner.uex.buySummary', '계산 수량 {scu}\u00a0SCU 기준 필요 구매 자금: {amount}', { scu: formatCount(model.usableScu), amount: formatCredits(model.purchaseCost) })
            : t('planner.uex.sellSummary', '계산 수량 {scu}\u00a0SCU 기준 예상 판매 금액: {amount}', { scu: formatCount(model.usableScu), amount: formatCredits(model.grossRevenue) });
        // 8곳까지 보여 준다. 휴대폰에서는 먼저 3곳만 보여 주고 나머지는 '더 보기'로 편다.
        // 고른 곳(직접 누른 곳 · 넘겨받은 곳)이 그 뒤에 있으면 제 순번 그대로 덧붙인다: 고른 곳이 목록에 없으면 어디로 가는지 알 수 없다.
        const first = (count) => rows.map((row, index) => ({ row, index })).filter(({ row, index }) => index < count || row.uexKey === selectedKey);
        const top = first(8);
        const shown = !shownAllSides.has(side) && window.matchMedia('(max-width: 768px)').matches ? first(PHONE_CANDIDATES) : top;
        const hidden = top.length - shown.length;
        const more = hidden
            ? `<button type="button" class="uex-error-retry uex-candidate-more" data-uex-more="${escapeHtml(side)}">${escapeHtml(isEnglish() ? `Show ${hidden} more` : `${hidden}곳 더 보기`)}</button>`
            : '';
        const cards = rows.length
            ? shown.map(({ row, index }) => renderUexCandidateOption(row, side, selectedKey, index)).join('') + more
            : `<div class="uex-empty">${escapeHtml(empty)}</div>`;
        return `<section class="uex-candidate-column">
            <div class="uex-candidate-column-header">
                <h4>${escapeHtml(title)}</h4>
                ${summary ? `<p>${escapeHtml(summary)}</p>` : ''}
            </div>
            <div class="uex-candidate-list">${cards}</div>
        </section>`;
    }

    function renderUexCandidateOption(row, side, selectedKey, index) {
        const field = side === 'buy' ? 'price_buy' : 'price_sell';
        const isSelected = row.uexKey === selectedKey;
        const selected = isSelected ? ' is-selected' : '';
        const locationRef = getLocationPriceRef(row);
        // 고른 카드는 위쪽 '선택됨' 표시 하나로 알린다(단추는 aria-pressed).
        const actionLabel = t(side === 'buy' ? 'planner.uex.selectBuy' : 'planner.uex.selectSell', side === 'buy' ? '여기서 사기' : '여기서 팔기');
        const quantity = formatUexQuantity(row, side);
        return `<article class="uex-candidate-card${selected}" data-uex-side="${escapeHtml(side)}" data-uex-key="${escapeHtml(row.uexKey)}">
            <div class="uex-candidate-top">
                <span class="uex-candidate-location">${index + 1}. ${escapeHtml(formatUexLocation(row))}</span>
                <span class="uex-candidate-tags">
                    ${renderUexLocBadge(row)}
                    ${row.uexOld ? `<span class="uex-candidate-old">${escapeHtml(oldReportLabel())}</span>` : ''}
                    ${row.uexBlocked ? `<span class="uex-candidate-old">${escapeHtml(blockedLabel(side))}</span>` : ''}
                    ${isSelected ? `<span class="uex-candidate-selected">${escapeHtml(t('planner.uex.selected', '선택됨'))}</span>` : ''}
                </span>
            </div>
            <button class="uex-candidate-select" type="button" data-uex-side="${escapeHtml(side)}" data-uex-key="${escapeHtml(row.uexKey)}" aria-pressed="${isSelected ? 'true' : 'false'}">
                <span class="uex-candidate-action">${escapeHtml(actionLabel)}</span>
                <strong class="uex-candidate-price">${escapeHtml(formatCredits(row[field]))} / SCU</strong>
                <span class="uex-candidate-updated">${escapeHtml(formatUexUpdated(row) || t('planner.uex.updatedUnknown', '갱신 시각 미확인'))}</span>
            </button>
            <div class="uex-candidate-meta">
                ${renderLocationTradeButton(locationRef)}
                ${quantity ? `<span class="uex-candidate-quantity">${escapeHtml(quantity)}</span>` : ''}
            </div>
        </article>`;
    }

    function renderLocationTradeButton(locationRef) {
        if (!locationRef) return '';
        return `<button class="uex-location-list-btn" type="button" data-uex-location-list data-location-field="${escapeHtml(locationRef.field)}" data-location-id="${escapeHtml(locationRef.id)}" data-location-label="${escapeHtml(locationRef.label)}">${escapeHtml(t('planner.uex.locationList', '무역품 리스트'))}</button>`;
    }

    function getLocationPriceRef(row) {
        const candidates = [
            ['id_terminal', row?.id_terminal],
            ['id_outpost', row?.id_outpost],
            ['id_city', row?.id_city],
            ['id_space_station', row?.id_space_station],
            ['id_planet', row?.id_planet]
        ];
        const match = candidates.find(([, value]) => Number(value) > 0);
        if (!match) return null;
        return { field: match[0], id: String(match[1]), label: formatUexLocation(row) };
    }

    async function openLocationTradeModal(button) {
        locationModalTrigger = button;
        // 요청 토큰: 창을 닫았거나 다른 거점을 연 뒤 늦게 온 응답은 버린다(닫힌 창이 다시 열리지 않게).
        const request = ++locationModalRequest;
        const field = button.getAttribute('data-location-field');
        const id = button.getAttribute('data-location-id');
        const label = button.getAttribute('data-location-label') || '';
        const errorBody = `<div class="uex-location-modal-empty">${escapeHtml(t('planner.uex.locationListError', '거점 무역품 정보를 불러오지 못했습니다.'))}</div>`;
        if (!field || !id) {
            renderLocationTradeModal(label, errorBody);
            return;
        }
        renderLocationTradeModal(label, `<div class="uex-location-modal-loading">${escapeHtml(t('planner.uex.locationListLoading', '거점 무역품 정보를 불러오는 중입니다.'))}</div>`);
        const stillWanted = () => request === locationModalRequest && Boolean(document.querySelector('.uex-location-modal-backdrop'));
        try {
            const rows = await uex.fetchUexData(`location-prices?field=${encodeURIComponent(field)}&id=${encodeURIComponent(id)}`, UEX_CACHE_TTL_MS.prices);
            if (!stillWanted()) return;
            renderLocationTradeModal(label, renderLocationTradeColumns(rows));
        } catch (error) {
            console.warn('UEX location trade list failed', error);
            if (!stillWanted()) return;
            renderLocationTradeModal(label, errorBody);
        }
    }

    function renderLocationTradeModal(locationLabel, bodyHtml) {
        closeLocationTradeModal(false);
        const modal = document.createElement('div');
        modal.className = 'uex-location-modal-backdrop';
        modal.setAttribute('role', 'presentation');
        modal.innerHTML = `<section class="uex-location-modal" role="dialog" aria-modal="true" aria-labelledby="uex-location-modal-title">
            <div class="uex-location-modal-head">
                <div>
                    <span>${escapeHtml(t('planner.uex.locationListEyebrow', '거점 거래 정보'))}</span>
                    <h3 id="uex-location-modal-title">${escapeHtml(locationLabel || t('planner.uex.unselected', '미선택'))}</h3>
                    <p>${escapeHtml(t('planner.uex.locationListSubtitle', '이 거점에서 살 수 있는 상품과 팔 수 있는 상품을 좌우로 비교합니다.'))}</p>
                </div>
                <button class="uex-location-modal-close" type="button" data-uex-location-close aria-label="${escapeHtml(t('planner.uex.locationListClose', '닫기'))}">×</button>
            </div>
            <div class="uex-location-modal-body">${bodyHtml}</div>
        </section>`;
        document.body.appendChild(modal);
        document.body.classList.add('uex-location-modal-open');
        // 뒤로 가기는 화면을 떠나기 전에 이 창부터 닫는다. 내용만 다시 그릴 때(closeLocationTradeModal(false))는 그대로 둔다.
        if (!locationModalToken) locationModalToken = window.VOLT_HELPER?.overlay?.(() => closeLocationTradeModal(true)) || null;
        modal.querySelector('[data-uex-location-close]')?.focus();
    }

    function renderLocationTradeColumns(rows) {
        const buyRows = sortLocationRows(rows, 'price_buy', 'asc');
        const sellRows = sortLocationRows(rows, 'price_sell', 'desc');
        return `<div class="uex-location-trade-columns">
            ${renderLocationTradeColumn('planner.uex.locationListBuy', '여기서 살 수 있는 상품', buyRows, 'buy')}
            ${renderLocationTradeColumn('planner.uex.locationListSell', '여기서 팔 수 있는 상품', sellRows, 'sell')}
        </div>`;
    }

    function sortLocationRows(rows, field, order) {
        return (Array.isArray(rows) ? rows : [])
            .filter((row) => Number(row[field]) > 0)
            .sort((left, right) => order === 'asc' ? Number(left[field]) - Number(right[field]) : Number(right[field]) - Number(left[field]));
    }

    function renderLocationTradeColumn(titleKey, fallback, rows, side) {
        const items = rows.length
            ? rows.map((row) => renderLocationTradeItem(row, side)).join('')
            : `<div class="uex-location-modal-empty">${escapeHtml(t('planner.uex.locationListEmpty', '표시할 품목이 없습니다.'))}</div>`;
        return `<section class="uex-location-trade-column"><h4>${escapeHtml(t(titleKey, fallback))}</h4><div class="uex-location-trade-list">${items}</div></section>`;
    }

    function renderLocationTradeItem(row, side) {
        const priceField = side === 'buy' ? 'price_buy' : 'price_sell';
        const commodity = formatLocationCommodityName(row);
        const quantity = side === 'sell' && Number(row.status_sell) === 7 ? blockedLabel(side) : formatUexQuantity(row, side);
        return `<article class="uex-location-trade-item">
            <div><strong>${escapeHtml(commodity)}</strong><span>${escapeHtml(formatCredits(Number(row[priceField]) || 0))} / SCU</span></div>
            <p>${escapeHtml(quantity || t('planner.uex.locationListQtyUnknown', '수량 미확인'))}</p>
            <small>${escapeHtml(formatUexUpdated(row) || t('planner.uex.updatedUnknown', '갱신 시각 미확인'))}</small>
        </article>`;
    }

    function formatLocationCommodityName(row) {
        const rawName = row?.commodity_name || row?.name_commodity || '';
        if (rawName) return formatCommodityLabel(rawName);
        const commodity = availableUexCommodities.find((item) => String(item.id) === String(row?.id_commodity));
        return commodity ? formatCommodityLabel(commodity.name) : t('planner.uex.unknownCommodity', '이름 미확인 품목');
    }

    function handleLocationModalBackdropClick(event) {
        if (!(event.target instanceof Element)) return;
        if (event.target.matches('.uex-location-modal-backdrop') || event.target.closest('[data-uex-location-close]')) {
            closeLocationTradeModal(true);
        }
    }

    function handleLocationModalKeydown(event) {
        const modal = document.querySelector('.uex-location-modal');
        if (!modal) return;
        if (event.key === 'Escape') {
            closeLocationTradeModal(true);
            return;
        }
        if (event.key === 'Tab') trapLocationModalFocus(modal, event);
    }

    function trapLocationModalFocus(modal, event) {
        if (typeof trapFocus === 'function') {
            trapFocus(modal, event);
            return;
        }
        const focusable = [...modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
            .filter((element) => !element.hasAttribute('hidden') && element.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!modal.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    let locationModalToken = null;
    function closeLocationTradeModal(restoreFocus) {
        if (restoreFocus) { locationModalToken?.done(); locationModalToken = null; }
        // 사용자가 닫은 경우(restoreFocus) 진행 중인 요청을 무효로 한다. 내부 재그리기(false)는 토큰을 유지한다.
        if (restoreFocus) locationModalRequest += 1;
        document.querySelector('.uex-location-modal-backdrop')?.remove();
        document.body.classList.remove('uex-location-modal-open');
        if (restoreFocus && locationModalTrigger) locationModalTrigger.focus();
    }

    let recommended = [], rankedFor = ''; // 화면에 있는 추천 카드의 상품과 시세, 지금 순서를 정한 조건
    // 카드 순서를 정하는 조건: 방문자가 고르는 것만이다(화물칸 · 예산 · 가격 기준 · 위치 필터).
    const rankingConditions = () => JSON.stringify([document.getElementById('logistics-cargo')?.value, window.VOLT_JOURNEY?.getSelection?.().budget, window.VOLT_TRADE_ENGINE?.state?.get?.().maxAgeDays, currentUexLocationFilter, currentUexSystemFilter]);

    async function renderRecommendedCommodities() {
        const status = document.getElementById('uex-recommend-status');
        const results = document.getElementById('uex-recommend-results');
        const button = document.getElementById('uex-recommend-refresh');
        if (!status || !results || !button) return;
        if (!availableUexCommodities.length) {
            status.textContent = t('planner.rec.needCommodities', 'UEX 상품 목록을 먼저 불러와야 합니다.');
            return;
        }
        button.disabled = true;
        status.textContent = t('planner.rec.loading', '추천 무역품 후보를 조회하는 중입니다.');
        results.innerHTML = '';
        recommended = [];
        try {
            recommended = (await Promise.all(RECOMMENDED_COMMODITY_CANDIDATES.map(fetchRecommendedCommodity))).filter(Boolean);
            drawRecommendedCommodities(status, results);
        } catch (_error) {
            results.innerHTML = `<div class="uex-empty">${escapeHtml(t('planner.uex.apiUnstable', 'UEX API 연결이 불안정합니다. UEX Corp에서 직접 확인해 주세요.'))}</div>`;
            status.textContent = t('planner.rec.failed', '추천 무역품 조회에 실패했습니다.');
        } finally {
            button.disabled = false;
        }
    }

    // 받아 둔 시세로 카드를 그린다. 함선 · 화물칸 · 예산 · 가격 기준 · 위치 필터가 바뀌면 다시 받지 않고 이것만 다시 부른다: 카드의 금액이 누른 뒤의 계획과 같아야 한다.
    function redrawRecommended() {
        if (recommended.length) drawRecommendedCommodities(document.getElementById('uex-recommend-status'), document.getElementById('uex-recommend-results'));
    }
    function drawRecommendedCommodities(status, results) {
        const models = recommended.filter((item) => !item.failed).map(recommendedCommodityModel).filter(Boolean).map((model) => uex.scoreRecommendedCommodity(model));
        const shown = [...results.querySelectorAll('.uex-recommend-card')], conditions = rankingConditions();
        const modelOf = (card) => models.find((model) => String(model.commodityId) === card.querySelector('[data-recommended-commodity-id]').dataset.recommendedCommodityId);
        // 조건이 그대로면 카드 자리도 그대로 두고 금액만 고친다. 누른 상품의 시세가 새로 왔다고 순서를 바꾸면 손가락 밑에 다른 상품이 와서, 한 번 더 누르면 그것이 골라진다.
        // 더는 이익이 나지 않아 빠진 카드의 자리는 다음 상품으로 채운다.
        const kept = conditions === rankedFor ? shown.map(modelOf).filter(Boolean) : [];
        const best = models.sort((left, right) => (left.doubtful - right.doubtful) || (right.score - left.score));
        const ranked = [...kept, ...best.filter((model) => !kept.includes(model))].slice(0, 5);
        rankedFor = conditions;
        if (ranked.length) {
            const drawn = document.createElement('div');
            drawn.innerHTML = ranked.map(renderRecommendedCommodityCard).join('');
            const cards = [...drawn.children];
            if (shown.length === ranked.length && shown.every((card, index) => modelOf(card) === ranked[index])) shown.forEach((card, index) => { updateCard(card, cards[index]); });
            else results.replaceChildren(...cards);
        } else if (recommended.some((item) => item.failed)) {
            // 후보를 받아 오지 못한 것이지 '후보 없음'이 아니다.
            const note = document.createElement('div');
            note.className = 'uex-empty';
            note.textContent = uexErrorMessage('unavailable');
            results.replaceChildren(note);
        } else {
            const emptyMsg = currentUexLocationFilter !== 'all'
                ? t('planner.rec.emptyFiltered', '현재 선택한 위치 조건에서 추천 가능한 무역품이 없습니다. 전체 필터로 변경하거나 다른 상품을 선택해 주세요.')
                : t('planner.rec.emptyAll', '추천 가능한 거래 후보가 없습니다. UEX Corp에서 직접 확인해 주세요.');
            results.innerHTML = `<div class="uex-empty">${escapeHtml(emptyMsg)}</div>`;
        }
        const basis = recommendBasisText();
        if (status.textContent !== basis) status.textContent = basis; // 소리 내어 읽는 줄이라 다시 그릴 때마다 같은 말을 되풀이하지 않는다
    }

    // 같은 상품의 카드는 달라진 글만 바꾸고 단추는 새로 만들지 않는다: 누른 단추의 초점이 남는다.
    function updateCard(card, drawn) {
        const next = [...drawn.children];
        [...card.children].forEach((part, index) => {
            if (part.isEqualNode(next[index])) return;
            if (part.tagName === 'BUTTON') part.textContent = next[index].textContent; else part.replaceWith(next[index]);
        });
    }

    async function fetchRecommendedCommodity(name) {
        const commodity = findCommodityByName(name);
        if (!commodity) return null;
        try {
            return { commodity, prices: await uex.fetchUexData(`commodities/${encodeURIComponent(commodity.id)}/prices`, UEX_CACHE_TTL_MS.prices) };
        } catch (error) {
            console.warn('UEX recommendation candidate failed', name, error);
            return { failed: true };
        }
    }

    function recommendedCommodityModel({ commodity, prices }) {
        // 예산은 함께 쓰지만, 이번 운송 계획에 적은 양과 거래 방식은 그 상품의 것이라 넘기지 않는다.
        const model = uex.buildUexCandidateModel(prices, commodity, { buyKey: '', sellKey: '' }, currentUexLocationFilter, currentUexSystemFilter, { budget: window.VOLT_JOURNEY?.getSelection?.().budget });
        return model.bestBuy && model.bestSell && model.profitPerScu > 0 ? model : null;
    }

    function findCommodityByName(name) {
        const normalized = name.toLowerCase();
        return availableUexCommodities.find((item) => String(item.name).toLowerCase() === normalized);
    }

    // 추천 등급(pure 계층이 준 KO 원문)을 표시용으로 언어별 매핑한다.
    const REC_GRADE_KEYS = { '보급 적합': 'planner.rec.gradeSupply', 주의: 'planner.rec.gradeCaution', 추천: 'planner.rec.gradeRecommended' };
    function gradeLabel(grade) {
        const key = REC_GRADE_KEYS[grade];
        return key ? t(key, grade) : grade;
    }

    function renderRecommendedCommodityCard(model) {
        const stock = model.stockScu === null ? t('planner.uex.noData', '자료에 없음') : `${formatCount(model.stockScu)}\u00a0SCU`;
        return `<article class="uex-recommend-card">
            <div>
                <strong>${escapeHtml(model.commodityLabel)}</strong>
                <span class="uex-recommend-grade">${escapeHtml(gradeLabel(model.grade))}</span>
                ${model.bestBuy?.uexOld || model.bestSell?.uexOld ? `<span class="uex-candidate-old">${escapeHtml(oldReportLabel())}</span>` : ''}
            </div>
            <dl>
                <div><dt>${escapeHtml(t('planner.rec.rate', '예상 이익률'))}</dt><dd>${escapeHtml(formatPercent(model.profitRate))}</dd></div>
                <div><dt>${escapeHtml(t('planner.rec.profitPerScu', 'SCU당 예상 수익'))}</dt><dd>${escapeHtml(formatCredits(model.profitPerScu))}</dd></div>
                ${model.cargoTarget > 0 ? `<div><dt>${escapeHtml(t('planner.rec.projectedProfit', '{scu}\u00a0SCU 기준 예상 수익', { scu: formatCount(model.usableScu) }))}</dt><dd>${escapeHtml(formatCredits(model.estimatedProfit))}</dd></div>` : ''}
                <div><dt>${escapeHtml(t('planner.rec.buy', '구매처'))}</dt><dd>${escapeHtml(formatUexLocation(model.bestBuy))} ${renderUexLocBadge(model.bestBuy)}</dd></div>
                <div><dt>${escapeHtml(t('planner.rec.sell', '판매처'))}</dt><dd>${escapeHtml(formatUexLocation(model.bestSell))} ${renderUexLocBadge(model.bestSell)}</dd></div>
                <div><dt>${escapeHtml(t('planner.rec.stock', '보고된 재고'))}</dt><dd>${escapeHtml(stock)}</dd></div>
                <div><dt>${escapeHtml(t('planner.rec.updated', '최근 갱신'))}</dt><dd>${escapeHtml(formatUexLastUpdated(model, 'time'))}</dd></div>
            </dl>
            <button class="btn btn-secondary" type="button" data-recommended-commodity-id="${escapeHtml(String(model.commodityId))}">${escapeHtml(t('planner.rec.select', '이 상품 선택'))}</button>
        </article>`;
    }

    // 장소 이름은 다른 무역 화면과 같은 꼴로 적는다: "곳 [English] / 거래소 · 행성·위성 · 행성계".
    function formatUexLocation(row) {
        if (!row) return t('planner.uex.unselected', '미선택');
        const H = window.VOLT_HELPER;
        const place = row.city_name || row.outpost_name || row.space_station_name || '';
        const terminal = row.terminal_name && row.terminal_name !== place ? row.terminal_name : '';
        return [
            [H.uexPlace(place), terminal].filter(Boolean).join(' / '),
            H.uexPlace(row.moon_name || row.planet_name || ''),
            row.star_system_name ? H.systemLabel(row.star_system_name) : ''
        ].filter(Boolean).join(' · ');
    }

    // 후보 카드의 보고 시각은 다른 무역 도구처럼 "3일 전"으로 적는다.
    function formatUexUpdated(row) {
        return row?.date_modified ? formatUexLastUpdated(row, 'short') : '';
    }

    function oldReportLabel() {
        return isEnglish() ? 'Older than your price limit' : '가격 기준보다 오래됨';
    }

    // 재고 0 인 구매처 · 가득 찼다고 보고된 판매처의 표시.
    function blockedLabel(side) {
        return side === 'buy' ? t('planner.uex.soldOut', '품절로 보고됨') : t('planner.uex.sellFull', '가득 찼다고 보고됨');
    }

    // 구매처는 보고된 재고를 적는다. 판매처의 UEX scu_sell 은 '받아 주는 양'이 아니라서(docs/uex-endpoints.md) 숫자 대신 자료가 없다고 적는다.
    function formatUexQuantity(row, side) {
        if (side === 'sell') return row ? t('planner.uex.sellRoom', '받아 주는 양: 자료에 없음') : '';
        const reported = row?.scu_buy;
        // 0으로 보고된 곳은 계산에서도 0으로 센다. 그러니 빈칸(보고 없음)이 아니라 0이라고 적는다.
        const value = ['inventory', 'stock', 'quantity', 'scu_buy'].map((field) => row?.[field]).find((item) => Number(item) > 0) ?? (reported !== null && reported !== undefined && reported !== '' && Number(reported) === 0 ? 0 : null);
        return value === null ? '' : t('planner.uex.inventory', '재고 {count}', { count: formatCount(value) });
    }

    // 카드를 다시 그려도 보던 자리를 지킨다: 목록 스크롤 · 초점 · 화면 위치. 휴대폰에서는 카드가 하나 늘거나 줄면 그 아래가 통째로 움직여, 누르던 예산 칸과 단추가 손가락 밑에서 달아난다.
    // pressed: 방금 누른 카드. 아이폰은 누른 단추에 초점을 주지 않아 초점만으로는 알 수 없다.
    // plan: 붙들 것이 없으면 이번 운송 계획을 붙든다. 후보 목록이 새로 올 때는 아니다: 계획을 붙들면 방금 온 목록이 화면 위로 밀려난다.
    function holdPlace(pressed = null, plan = true) {
        const results = document.getElementById('uex-results'), active = document.activeElement;
        const topOf = (el) => { const box = el && el !== document.body ? el.getBoundingClientRect() : null; return box && box.bottom > 0 && box.top < window.innerHeight ? box.top : null; };
        const focused = results?.contains(active) ? active.closest('.uex-candidate-card') : null, card = pressed || focused;
        // 누르던 것이 화면에 있으면 그것을, 없으면 이번 운송 계획을 붙들어 둔다.
        const anchor = [card, results?.contains(active) ? null : active, plan ? document.getElementById('journey-trade-plan') : null].find((el) => topOf(el) !== null);
        const top = topOf(anchor), lists = [...document.querySelectorAll('#uex-results .uex-candidate-list')].map((list) => list.scrollTop);
        return () => {
            document.querySelectorAll('#uex-results .uex-candidate-list').forEach((list, index) => { list.scrollTop = lists[index] || 0; });
            const redrawn = card && [...results.querySelectorAll('.uex-candidate-card')].find((next) => next.dataset.uexKey === card.dataset.uexKey && next.dataset.uexSide === card.dataset.uexSide), now = anchor?.isConnected ? anchor : redrawn;
            if (focused) redrawn?.querySelector('.uex-candidate-select')?.focus({ preventScroll: true });
            const moved = now?.isConnected && top !== null ? now.getBoundingClientRect().top - top : 0;
            if (moved) window.scrollBy({ top: moved, behavior: 'instant' });
        };
    }

    function refreshUexModelForPlannerInputs(hold = true) {
        const keep = hold ? holdPlace() : null;
        redrawForPlannerInputs();
        keep?.();
    }
    function redrawForPlannerInputs() {
        redrawRecommended();
        if (!currentUexModel?.rawPrices) return;
        currentUexModel = buildCurrentModel(currentUexModel.rawPrices, currentUexModel.commodity);
        const results = document.getElementById('uex-results');
        if (results) results.innerHTML = renderUexCandidateCards(currentUexModel);
        const status = document.getElementById('uex-status');
        if (status) status.textContent = formatUexLastUpdated(currentUexModel);
        refreshProfitSelection();
    }

    // 상태 문구는 한 번 써 두면 언어를 바꿔도 이전 언어로 남는다(예: 한국어 화면에
    // "Loaded 204 commodities."). 언어 전환 시 현재 상태에 맞는 문구로 다시 쓴다.
    function refreshStatusForLanguage() {
        const status = document.getElementById('uex-status');
        const placeholder = document.querySelector('#uex-commodity-select option[value=""]');
        if (placeholder) placeholder.textContent = t('planner.uex.selectCommodity', '상품 선택');
        if (!status) return;
        if (currentUexModel) status.textContent = formatUexLastUpdated(currentUexModel);
        else if (availableUexCommodities.length) status.textContent = t('planner.uex.loadedCommodities', '상품 {count}종을 불러왔습니다.', { count: availableUexCommodities.length });
    }

    // 언어 전환 시 선택한 상품의 요약·검색칸·선택 목록 이름을 새 언어로 다시 쓴다(2-10).
    function refreshCommodityLabels() {
        const select = document.getElementById('uex-commodity-select');
        if (!select) return;
        select.querySelectorAll('option[value]:not([value=""])').forEach((option) => {
            const item = availableUexCommodities.find((commodity) => String(commodity.id) === option.value);
            if (item) option.textContent = formatCommodityLabel(item.name);
        });
        const item = availableUexCommodities.find((commodity) => String(commodity.id) === String(select.value));
        if (!item) return;
        const search = document.getElementById('uex-commodity-search');
        if (search && search.getAttribute('aria-expanded') !== 'true') search.value = formatCommodityLabel(item.name);
        if (!document.getElementById('uex-commodity-summary')?.hidden) renderCommoditySummary(item);
    }

    window.VOLT_UEX_PANEL = {
        init,
        setup: setupUexLivePanel,
        getCurrentModel: () => currentUexModel,
        openCommodity: async ({ id, name, buyTerminal, sellTerminal, focus = true } = {}) => {
            if (focus) handedOver = true;
            if (commodityLoad) await commodityLoad;
            if (!availableUexCommodities.length) { commodityLoad = loadUexCommodities(); await commodityLoad; }
            const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const matches = availableUexCommodities.filter(row => id ? String(row.id) === String(id) : normalize(row.name) === normalize(name));
            if (matches.length !== 1) return false;
            currentUexLocationFilter = 'all'; currentUexSystemFilter = []; updateUexLocFilterButtons(); updateUexSystemChips(); redrawRecommended(); // 시세를 받지 못해도 단추 · 추천 카드 · 계산이 같은 필터를 쓴다
            selectCommodity(matches[0].id);
            // 넘겨받은 곳은 직접 누른 곳처럼 고른 채로 남는다. 가격을 받기 전이라 터미널 번호만 적는다(js/uex.js findPickedRow).
            currentUexSelection = { buyKey: buyTerminal ? `${buyTerminal}|` : '', sellKey: sellTerminal ? `${sellTerminal}|` : '' };
            await renderUexCommodityCandidates(matches[0].id);
            // 시세가 늦게 왔고 그사이 플래너의 칸에 적고 있으면 커서를 뺏지 않는다.
            if (focus && !document.activeElement?.matches('#trade-planner :is(input, select, textarea)')) document.getElementById('journey-trade-mode')?.focus({ preventScroll: false });
            return true;
        },
        formatLocation: formatUexLocation,
        oldReportLabel,
        refreshForPlannerInputs: () => refreshUexModelForPlannerInputs(),
        // 언어 토글 시 행성계 칩 라벨 재번역(모델이 있을 때만).
        onLanguageChange: () => { refreshUexModelForPlannerInputs(); if (currentUexModel) renderUexSystemChips(currentUexModel); refreshProfitSelection(); refreshStatusForLanguage(); refreshCommodityLabels(); },
    };
})();
