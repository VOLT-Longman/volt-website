/**
 * VOLT UEX 데이터/계산 계층 (main.js에서 분리)
 *
 * UEX API 호출(+캐시)과 거래 후보 가격 모델 계산만 담당하는 순수 계층이다.
 * DOM, shipById, authState, showToast 같은 UI/전역 상태는 직접 알지 않는다.
 * DOM 의존(화물량·라벨)은 main.js가 init(deps)로 주입한다.
 *
 * 로드: index.html 에 없다. 무역플래너를 처음 열 때 VOLT_HELPER.loadTool('trade-planner') 이
 * uex.js → uex-panel.js → trade-planner.js 순서로 받아 실행하고, main.js 가 그 직후 init(deps) 를 부른다.
 */
(function () {
    'use strict';

    let deps = {};

    const UEX_API_BASE_URL = '/api/uex';
    // UEX API 요청이 무한 대기하지 않도록 하는 기본 타임아웃(ms). AbortController로 강제 취소한다.
    const UEX_REQUEST_TIMEOUT_MS = 10000;
    const SUPPLY_COMMODITY_NAMES = ['Medical Supplies', 'Processed Food'];
    const HIGH_VALUE_COMMODITY_NAMES = ['Gold', 'Beryl', 'Laranite', 'Agricium', 'Diamond'];

    const uexCache = new Map();

    // init(deps): main.js가 DOM 의존만 주입한다.
    //   getCargoTarget(): number      — 현재 화물량(SCU)
    //   formatCommodityLabel(name): string — 표시용 상품 라벨
    function init(injected) {
        deps = injected || {};
    }

    function getCargoTarget() {
        return typeof deps.getCargoTarget === 'function' ? deps.getCargoTarget() : 0;
    }

    function formatCommodityLabel(name) {
        return typeof deps.formatCommodityLabel === 'function' ? deps.formatCommodityLabel(name) : name;
    }

    // 데이터 최신성 임계값. date_modified 기준으로 stale 여부를 판정한다.
    const UEX_STALE_WARNING_MS = 15 * 60 * 1000;
    const UEX_STALE_DANGER_MS = 60 * 60 * 1000;

    // 실패 종류(timeout/network/invalid)를 uexType으로 실어 보내 패널이 상태별 문구를 고르게 한다.
    function createUexError(type, message) {
        const error = new Error(message);
        error.uexType = type;
        return error;
    }

    // 캐치한 에러에서 실패 종류를 뽑는다. 분류 못하면 network로 본다.
    function uexErrorType(error) {
        return (error && error.uexType) || 'network';
    }

    // date_modified(unix seconds) 기준 최신성 등급: fresh / warning / danger / unknown.
    function getStaleLevel(lastUpdatedSec) {
        if (!lastUpdatedSec) return 'unknown';
        const ageMs = Date.now() - Number(lastUpdatedSec) * 1000;
        if (!Number.isFinite(ageMs) || ageMs < 0) return 'unknown';
        if (ageMs >= UEX_STALE_DANGER_MS) return 'danger';
        if (ageMs >= UEX_STALE_WARNING_MS) return 'warning';
        return 'fresh';
    }

    // fetchUexData(path, ttlMs, options)
    //   options.timeoutMs: 요청 타임아웃(기본 UEX_REQUEST_TIMEOUT_MS). UEX API에만 적용한다.
    // 캐시 TTL은 그대로 유지하고, 신선한 캐시가 있으면 네트워크를 타지 않는다.
    async function fetchUexData(path, ttlMs, options = {}) {
        const cacheKey = path;
        const cached = uexCache.get(cacheKey);
        if (!options.forceRefresh && cached && Date.now() - cached.timestamp < ttlMs) return cached.data;

        const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : UEX_REQUEST_TIMEOUT_MS;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let response;
        try {
            const separator = path.includes('?') ? '&' : '?';
            response = await fetch(`${UEX_API_BASE_URL}/${path}${options.forceRefresh ? `${separator}refresh=1` : ''}`, {
                headers: { Accept: 'application/json' },
                cache: 'no-store',
                signal: controller.signal,
            });
        } catch (error) {
            if (error && error.name === 'AbortError') throw createUexError('timeout', `UEX timeout: ${path}`);
            throw createUexError('network', `UEX network error: ${path}`);
        } finally {
            clearTimeout(timer);
        }
        // 권한 거부는 연결 실패가 아니다: 로그인(401)·멤버 권한(403)을 따로 알려 준다(helper-common 과 같은 분류).
        if (response.status === 401) throw createUexError('login', 'UEX 401');
        if (response.status === 403) throw createUexError('member', 'UEX 403');
        if (!response.ok) throw createUexError('network', `UEX ${response.status}`);

        let payload;
        try {
            payload = await response.json();
        } catch (_error) {
            throw createUexError('invalid', `UEX JSON parse failed: ${path}`);
        }
        if ((payload.status && payload.status !== 'ok') || !Array.isArray(payload.data)) {
            throw createUexError('invalid', 'Invalid UEX payload');
        }
        const rows = payload.data;
        uexCache.set(cacheKey, { data: rows, timestamp: Date.now() });
        return rows;
    }

    // 거래 위치 유형 분류. 기준은 "우주 스테이션인가"가 아니라 자동 상하차 가능 여부:
    //   station(우주 스테이션) + city(랜딩존 도시) = 자동 상하차(auto) 그룹.
    function getLocationType(row) {
        if (!row) return 'unclassified';
        if (row.space_station_name) return 'station';
        if (row.city_name) return 'city';
        if (row.outpost_name) return 'ground';
        return 'unclassified';
    }

    function locationMatchesFilter(row, filter) {
        if (!filter || filter === 'all') return true;
        const type = getLocationType(row);
        if (filter === 'auto') return type === 'station' || type === 'city';
        if (filter === 'ground') return type === 'ground';
        return false; // 미분류는 auto/ground 어느 필터에도 포함하지 않는다.
    }

    // 항성계(Star System) 분류. UEX commodities_prices의 star_system_name을 그대로 쓴다.
    function getStarSystem(row) {
        return (row && row.star_system_name) ? row.star_system_name : '';
    }

    // 가격 데이터에 실제로 존재하는 항성계 목록(중복 제거·정렬). 칩 UI 소스로 쓴다.
    function listStarSystems(prices) {
        const set = new Set();
        (Array.isArray(prices) ? prices : []).forEach((row) => {
            const name = getStarSystem(row);
            if (name) set.add(name);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }

    // systems가 비어 있으면(전체) 모두 통과. 지정 시 해당 항성계만, 항성계 미상 행은 제외.
    function systemMatchesFilter(row, systems) {
        if (!Array.isArray(systems) || systems.length === 0) return true;
        const name = getStarSystem(row);
        return name ? systems.includes(name) : false;
    }

    // selectionState는 호출자(main.js)가 소유한다. 여기서는 인자로만 받아 갱신한다.
    // locationFilter: 'all' | 'auto'(스테이션·도시) | 'ground'(지상기지) — best 선정 입력까지 좁힌다.
    // systemFilter: 항성계 이름 배열(빈 배열=전체) — 위치 필터와 AND로 적용한다.
    function buildUexCandidateModel(prices, commodity = null, selectionState = { buyKey: '', sellKey: '' }, locationFilter = 'all', systemFilter = []) {
        const noLoc = !locationFilter || locationFilter === 'all';
        const noSys = !Array.isArray(systemFilter) || systemFilter.length === 0;
        const scoped = (noLoc && noSys)
            ? prices
            : prices.filter((row) => locationMatchesFilter(row, locationFilter) && systemMatchesFilter(row, systemFilter));
        const buyOptions = prepareUexRows(scoped, 'price_buy', 'asc');
        const sellOptions = prepareUexRows(scoped, 'price_sell', 'desc');
        const bestBuy = pickSelectedUexRow(buyOptions, 'buy', selectionState);
        const bestSell = pickSelectedUexRow(sellOptions, 'sell', selectionState);
        const cargoTarget = Math.max(0, Number(getCargoTarget()) || 0);
        const quantityLimit = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
        const stockScu = quantityLimit(bestBuy?.scu_buy);
        const demandScu = quantityLimit(bestSell?.scu_sell);
        const tradeLimitScu = Math.min(stockScu ?? Infinity, demandScu ?? Infinity);
        const usableScu = Math.min(cargoTarget, tradeLimitScu);
        const profitPerScu = bestBuy && bestSell ? bestSell.price_sell - bestBuy.price_buy : 0;
        const purchaseCost = bestBuy ? bestBuy.price_buy * usableScu : 0;
        const grossRevenue = bestSell ? bestSell.price_sell * usableScu : 0;
        const estimatedProfit = grossRevenue - purchaseCost;
        // 이율은 단가로 구한다: 수량이 0이어도 SCU당 이익이 있으면 0%로 보이지 않는다.
        const profitRate = bestBuy && bestSell && bestBuy.price_buy > 0 ? (profitPerScu / bestBuy.price_buy) * 100 : 0;
        // Both selected locations must be current. An unrelated fresh report
        // must never make an old selected route appear fresh.
        const reports = [bestBuy, bestSell].map(row => Number(row?.date_modified));
        const lastUpdated = reports.every(value => Number.isFinite(value) && value > 0 && value * 1000 <= Date.now()) ? Math.min(...reports) : 0;
        const commodityName = commodity?.name || prices[0]?.commodity_name || '선택 상품';
        return {
            commodityId: commodity?.id || prices[0]?.id_commodity || null,
            commodity,
            commodityName,
            commodityLabel: formatCommodityLabel(commodityName),
            buyOptions,
            sellOptions,
            bestBuy,
            bestSell,
            usableScu,
            cargoTarget,
            stockScu,
            demandScu,
            tradeLimitScu,
            profitPerScu,
            purchaseCost,
            grossRevenue,
            estimatedProfit,
            profitRate,
            rawPrices: prices,
            locationFilter: locationFilter || 'all',
            systemFilter: Array.isArray(systemFilter) ? systemFilter.slice() : [],
            availableSystems: listStarSystems(prices),
            lastUpdated,
            lastUpdatedLabel: lastUpdated ? new Date(lastUpdated * 1000).toLocaleString(window.VOLT_I18N?.getLang?.() === 'en' ? 'en-US' : 'ko-KR') : ''
        };
    }

    // 가격 기준(일)은 도구들이 함께 쓰는 값이다(기본 3일). 기준보다 오래된 보고는 uexOld 로 표시한다.
    function isOldReport(row) {
        const days = Number(window.VOLT_TRADE_ENGINE?.state?.get?.().maxAgeDays) || 3;
        const at = Number(row?.date_modified) * 1000;
        return !(at > 0 && at <= Date.now() && Date.now() - at <= days * 86400000);
    }

    // 기준 안의 보고를 먼저, 그 안에서 값 순서로 세운다. 그래서 처음 골라 주는 후보는 계산할 수 있는 후보다.
    function prepareUexRows(prices, field, order) {
        return prices
            .filter((row) => Number(row[field]) > 0)
            .map((row) => ({ ...row, uexKey: getUexRowKey(row, field), uexOld: isOldReport(row) }))
            .sort((left, right) => (left.uexOld - right.uexOld) || (order === 'asc' ? left[field] - right[field] : right[field] - left[field]));
    }

    function getUexRowKey(row, field) {
        return [
            row.id_terminal,
            row.id_city,
            row.id_planet,
            row.id_space_station,
            row.terminal_name,
            row.city_name,
            row.planet_name,
            row[field]
        ].filter((value) => value !== undefined && value !== null && value !== '').join('|');
    }

    function pickSelectedUexRow(rows, side, selectionState) {
        if (!rows.length) return null;
        const key = side === 'buy' ? selectionState.buyKey : selectionState.sellKey;
        const selected = rows.find((row) => row.uexKey === key) || rows[0];
        if (side === 'buy') selectionState.buyKey = selected.uexKey;
        if (side === 'sell') selectionState.sellKey = selected.uexKey;
        return selected;
    }

    function scoreRecommendedCommodity(model) {
        const ageHours = model.lastUpdated ? Math.max(0, (Date.now() / 1000 - model.lastUpdated) / 3600) : 999;
        const freshnessBonus = ageHours <= 6 ? 5000 : ageHours <= 24 ? 2500 : 0;
        const estimatedWeight = model.estimatedProfit / 80;
        let score = model.profitPerScu * 20 + estimatedWeight + freshnessBonus;
        const isHighValue = HIGH_VALUE_COMMODITY_NAMES.includes(model.commodityName);
        const isSupply = SUPPLY_COMMODITY_NAMES.includes(model.commodityName);

        if (isSupply) score += 5000;
        if (isHighValue) score -= 3000;
        if (!model.bestBuy || !model.bestSell) score -= 30000;
        // 화물칸은 있는데 보고된 재고·수요가 0이라 실을 수 없거나, 고른 보고가 기준보다 오래됐으면 권하지 않는다.
        const doubtful = (model.cargoTarget > 0 && model.usableScu <= 0) || Boolean(model.bestBuy?.uexOld || model.bestSell?.uexOld);
        if (doubtful) score -= 30000;

        return {
            ...model,
            score,
            grade: getCommodityRecommendationGrade({ isHighValue, isSupply, profitPerScu: model.profitPerScu, doubtful })
        };
    }

    function getCommodityRecommendationGrade({ isHighValue, isSupply, profitPerScu, doubtful }) {
        if (doubtful) return '주의';
        if (isSupply) return '보급 적합';
        if (isHighValue && profitPerScu > 0) return '주의';
        return '추천';
    }

    window.VOLT_UEX = { init, fetchUexData, buildUexCandidateModel, scoreRecommendedCommodity, getLocationType, getStarSystem, listStarSystems, uexErrorType, getStaleLevel };
})();
