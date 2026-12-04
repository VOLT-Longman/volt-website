/**
 * 함선DB 안의 세 보기: 순위 · 표로 비교 · 크기 비교 (wave1: ranking).
 *
 * 로드: index.html 에 없다. js/ships.js 가 #ships?tab=rank|table|size 를 만나거나 함선 상세를 열 때
 *       VOLT_HELPER.loadTool('ship-rank') 으로 받는다(js/helper-common.js SHARED).
 * 자료: 함선DB가 이미 쓰는 자료만 쓴다 — data/canonical(게임 파일에서 뽑은 제원), data/loadout/stock-comparison.json(기본 장착의 실드 · 장갑 · DPS),
 *       구매 · 대여 가격은 함선DB의 UEX 가격 자료. 값이 없는 함선은 순위에서 빼고 몇 척인지 적는다(0 으로 치지 않는다).
 * 그리기: innerHTML 을 쓰지 않는다(VOLT_HELPER.el · createElementNS).
 *
 * 주소 키 — tab 이 있는 동안 이 파일이 #ships?… 를 적는다(js/ships.js 는 그동안 적지 않는다):
 *   tab   rank | table | size
 *   stat  순위 기준(STATS 의 id, 기본 cargo)          ord   asc | desc (그 기준의 기본 순서와 다를 때만)
 *   cls   크기 태그(쉼표: ground,small,medium,large,capital)   role  역할 태그(쉼표)   mfr  제조사 키   fly=1 출시된 함선만
 *   cols  표의 열(쉼표, 기본 열과 다를 때만)            sort  표 정렬 열(앞의 - 는 큰 값 · 역순부터, 기본 이름순)
 *   ids   함선 id(쉼표): 표에서는 그 함선만, 크기 비교에서는 고른 함선(4척까지)
 *   n     그린 줄 수(처음 30줄보다 많을 때만)
 * "내 함선"은 주소에 넣지 않는다(VOLT_JOURNEY.context).
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const el = (...args) => H.el(...args);
    const NBSP = ' ';
    const PAGE = 30;
    const SIZE_MAX = 4;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const TABS = ['rank', 'table', 'size'];

    const TEXT = {
        ko: {
            statLabel: '순위 기준',
            orderAria: '순서',
            orderDesc: '큰 값부터',
            orderAsc: '작은 값부터',
            filter: '필터',
            filterTitle: '함선 필터',
            filterClose: '필터 닫기',
            filterReset: '초기화',
            filterShow: '{n}척 보기',
            axisSize: '크기',
            axisRole: '역할',
            axisMaker: '제조사',
            makerAll: '모든 제조사',
            flyOnly: '출시된 함선만',
            activeFilters: '적용한 필터',
            removeFilter: '{name} 필터 해제',
            share: '이 화면 주소 복사',
            shareNote: '복사한 주소에 내 함선은 들어가지 않습니다.',
            rankNo: '{n}위',
            rankSummary: '{n}척 순위',
            rankSummaryMissing: '{n}척 순위 · 값이 없는 {m}척은 순위에서 뺐습니다',
            rankListAria: '{stat} 순위',
            mine: '내 함선',
            mineLine: '{name}: {rank}위 / {total}척 · {value}',
            mineNoValue: '{name}: 이 값이 자료에 없어 순위에 없습니다',
            mineFiltered: '{name}: 지금 필터에 맞지 않아 목록에 없습니다',
            mineGo: '내 함선 행으로 이동',
            missingGame: '값이 게임 자료에 없는 함선 {n}척',
            missingUex: '판매처 보고가 없는 함선 {n}척',
            missingNote: '순위에 넣지 않았습니다. 아직 게임에 없는 컨셉 함선이거나, 지상 차량처럼 게임 자료에 이 값이 없는 탈것입니다.',
            missingNoteUex: '순위에 넣지 않았습니다. 게임 안 가게에서 팔거나 빌려준다는 보고가 없는 함선입니다.',
            outlierTitle: '순위에서 제외한 게임 자료 이상값 {n}척',
            outlierNote: '게임 자료에 적힌 값 그대로입니다. 같은 계열 함선과 차이가 커서 실제 비행에서는 다를 수 있으므로 순위에는 넣지 않았습니다.',
            outlierTag: '이상값',
            mineOutlier: '{name}: {value} · 게임 자료 이상값이라 순위에서 제외했습니다',
            more: '더 보기',
            shown: '{total}척 중 {shown}척 표시',
            empty: '필터에 맞는 함선이 없습니다.',
            emptyReset: '필터 초기화',
            loading: '함선 자료를 불러오는 중…',
            loadFailed: '함선 자료를 불러오지 못했습니다. 다시 시도해 주세요.',
            stockLoading: '기본 장착 자료를 불러오는 중…',
            stockFailed: '기본 장착 자료를 불러오지 못했습니다.',
            retry: '다시 시도',
            stockNote: '실드 · 장갑 · DPS 는 함선을 샀을 때 달려 있는 기본 장비 기준입니다.',
            priceNote: '가격: UEX 이용자 보고 · {date} 받아 옴. 게임 안 가격과 다를 수 있습니다.',
            priceNoteNoDate: '가격: UEX 이용자 보고. 게임 안 가격과 다를 수 있습니다.',
            sourceGame: '자료: 게임 파일에서 뽑은 함선 제원',
            unitShips: '{n}척',
            // 표
            columns: '열 선택',
            columnsTitle: '표에 넣을 열',
            columnsClose: '열 선택 닫기',
            columnsDefault: '기본 열로',
            columnsDone: '열 {n}개 보기',
            csv: 'CSV 내려받기',
            csvDone: '{n}척을 CSV 파일로 내려받았습니다.',
            csvCopied: '내려받지 못해 표를 복사했습니다. 엑셀 등에 붙여 넣으세요.',
            csvFailed: '내려받지 못했습니다. 브라우저의 내려받기 설정을 확인해 주세요.',
            colShip: '함선',
            colShipEn: '영문 이름',
            colMaker: '제조사',
            colSize: '크기',
            colRole: '역할',
            tableAria: '함선 비교 표. 옆으로 밀어 더 볼 수 있습니다.',
            tableCaption: '함선 비교 표',
            sortBy: '{name} 기준으로 정렬',
            onlyChosen: '선택 함선 {n}척만',
            onlyChosenClear: '선택 함선만 보기 해제',
            // 크기 비교
            sizePick: '함선 추가',
            sizePickPlaceholder: '함선 선택…',
            sizeFull: '4척까지 고를 수 있습니다. 하나를 빼면 다시 고를 수 있습니다.',
            sizeAddMine: '내 함선 추가',
            sizeRemove: '{name} 제외',
            sizeChosen: '선택한 함선',
            sizeEmpty: '함선을 2~4척 고르면 같은 축척의 상자로 크기를 견줍니다.',
            sizeCaption: '실제 모양이 아닌 길이·폭·높이 상자',
            sizeTop: '위에서 본 크기 (길이 × 폭)',
            sizeSide: '옆에서 본 크기 (길이 × 높이)',
            sizeScale: '눈금 막대 = {n} m',
            sizeTableCaption: '고른 함선의 길이 · 폭 · 높이',
            sizeLabelTop: '{l} × {b} m',
            sizeLabelSide: '{l} × {h} m',
            // 상세 창
            badgesAria: '이 함선의 순위',
            badge: '{stat} {rank}위 / {total}척',
            badgeSize: '크기 비교',
            // 기준 이름
            g_haul: '적재 · 승무원', g_def: '내구 · 방어', g_atk: '화력', g_move: '속도 · 회전', g_fuel: '연료', g_dim: '크기 · 질량', g_price: '가격 (UEX)',
            s_cargo: '화물', s_crew: '승무원', s_hp: '선체 HP', s_shield: '실드 총량', s_regen: '실드 재생', s_armor: '장갑 내구도',
            s_drp: '물리 피해 감소', s_dre: '에너지 피해 감소', s_dps: '조종사 순간 DPS', s_sustain: '조종사 지속 DPS',
            s_scm: '전투 속도(SCM)', s_boost: '전투 부스트 속도(전진)', s_nav: '항행 최고 속도(NAV)',
            s_pitch: '상하 회전(Pitch)', s_yaw: '좌우 회전(Yaw)', s_roll: '기울기(Roll)',
            s_h2: '수소 연료', s_qt: '퀀텀 연료', s_len: '길이', s_beam: '폭', s_height: '높이', s_mass: '질량',
            s_buy: '최저 구매가', s_rent: '최저 대여가',
            u_crew: '명',
        },
        en: {
            statLabel: 'Rank by',
            orderAria: 'Order',
            orderDesc: 'Highest first',
            orderAsc: 'Lowest first',
            filter: 'Filters',
            filterTitle: 'Filter ships',
            filterClose: 'Close filters',
            filterReset: 'Reset',
            filterShow: 'Show {n} ships',
            axisSize: 'Size',
            axisRole: 'Role',
            axisMaker: 'Manufacturer',
            makerAll: 'All manufacturers',
            flyOnly: 'Flyable ships only',
            activeFilters: 'Active filters',
            removeFilter: 'Remove filter: {name}',
            share: 'Copy link to this view',
            shareNote: 'The link does not include your ship.',
            rankNo: '#{n}',
            rankSummary: '{n} ships ranked',
            rankSummaryMissing: '{n} ships ranked · {m} without this value are left out',
            rankListAria: 'Ranking by {stat}',
            mine: 'My ship',
            mineLine: '{name}: #{rank} of {total} · {value}',
            mineNoValue: '{name}: not ranked, this value is not in the data',
            mineFiltered: '{name}: not in the list with these filters',
            mineGo: 'Jump to my ship',
            missingGame: '{n} ships without this value in the game data',
            missingUex: '{n} ships with no shop report',
            missingNote: 'Not ranked. These are concept ships not yet in the game, or vehicles (such as ground vehicles) whose game data has no value for this.',
            missingNoteUex: 'Not ranked. No in-game shop is reported to sell or rent these ships.',
            outlierTitle: '{n} ships with an outlier game-data value, not ranked',
            outlierNote: 'This is the value as written in the game data. It differs sharply from its sister ships and may not match actual flight, so it is not ranked.',
            outlierTag: 'outlier',
            mineOutlier: '{name}: {value} · an outlier in the game data, not ranked',
            more: 'Show more',
            shown: 'Showing {shown} of {total}',
            empty: 'No ship matches these filters.',
            emptyReset: 'Reset filters',
            loading: 'Loading ship data…',
            loadFailed: 'Could not load the ship data. Please try again.',
            stockLoading: 'Loading stock loadout data…',
            stockFailed: 'Could not load the stock loadout data.',
            retry: 'Retry',
            stockNote: 'Shield, armor and DPS are for the stock loadout the ship is sold with.',
            priceNote: 'Prices: UEX player reports · fetched {date}. In-game prices may differ.',
            priceNoteNoDate: 'Prices: UEX player reports. In-game prices may differ.',
            sourceGame: 'Source: ship specs extracted from the game files',
            unitShips: '{n} ships',
            columns: 'Columns',
            columnsTitle: 'Columns in the table',
            columnsClose: 'Close column picker',
            columnsDefault: 'Default columns',
            columnsDone: 'Show {n} columns',
            csv: 'Download CSV',
            csvDone: 'Downloaded {n} ships as a CSV file.',
            csvCopied: 'The download did not start, so the table was copied. Paste it into a spreadsheet.',
            csvFailed: 'The download did not start. Please check your browser’s download settings.',
            colShip: 'Ship',
            colShipEn: 'English name',
            colMaker: 'Manufacturer',
            colSize: 'Size',
            colRole: 'Role',
            tableAria: 'Ship comparison table. Scroll sideways to see more.',
            tableCaption: 'Ship comparison table',
            sortBy: 'Sort by {name}',
            onlyChosen: 'Only the {n} chosen ships',
            onlyChosenClear: 'Stop showing only the chosen ships',
            sizePick: 'Add a ship',
            sizePickPlaceholder: 'Choose a ship…',
            sizeFull: 'You can choose up to 4. Remove one to choose another.',
            sizeAddMine: 'Add my ship',
            sizeRemove: 'Remove {name}',
            sizeChosen: 'Chosen ships',
            sizeEmpty: 'Choose 2 to 4 ships to compare their size as boxes at one scale.',
            sizeCaption: 'Boxes of length, beam and height, not the real outline',
            sizeTop: 'Seen from above (length × beam)',
            sizeSide: 'Seen from the side (length × height)',
            sizeScale: 'Scale bar = {n} m',
            sizeTableCaption: 'Length, beam and height of the chosen ships',
            sizeLabelTop: '{l} × {b} m',
            sizeLabelSide: '{l} × {h} m',
            badgesAria: 'Where this ship ranks',
            badge: '{stat} #{rank} of {total}',
            badgeSize: 'Size comparison',
            g_haul: 'Cargo · crew', g_def: 'Hull · defence', g_atk: 'Firepower', g_move: 'Speed · rotation', g_fuel: 'Fuel', g_dim: 'Size · mass', g_price: 'Price (UEX)',
            s_cargo: 'Cargo', s_crew: 'Crew', s_hp: 'Hull HP', s_shield: 'Shield HP', s_regen: 'Shield regen', s_armor: 'Armor HP',
            s_drp: 'Physical damage reduction', s_dre: 'Energy damage reduction', s_dps: 'Pilot burst DPS', s_sustain: 'Pilot sustained DPS',
            s_scm: 'SCM speed', s_boost: 'SCM boost speed (forward)', s_nav: 'NAV top speed',
            s_pitch: 'Pitch', s_yaw: 'Yaw', s_roll: 'Roll',
            s_h2: 'Hydrogen fuel', s_qt: 'Quantum fuel', s_len: 'Length', s_beam: 'Beam', s_height: 'Height', s_mass: 'Mass',
            s_buy: 'Lowest purchase price', s_rent: 'Lowest rental price',
            u_crew: '',
        },
    };
    const t = H.translator(TEXT);

    // 피해 감소는 함선 상세와 같은 식으로 적는다: 자료의 배율 0.75 → 25% 감소.
    const reduction = (value) => (typeof value === 'number' && Number.isFinite(value) ? Math.round((1 - value) * 100) : null);
    const lowest = (rows) => {
        const prices = (Array.isArray(rows) ? rows : []).map((row) => row?.price).filter((price) => typeof price === 'number' && Number.isFinite(price) && price > 0);
        return prices.length ? Math.min(...prices) : null;
    };
    // get: 게임 파일 제원(canonical)에서 · stock: 기본 장착 자료에서 · market: UEX 가격 자료에서. low: 작은 값이 먼저인 기준.
    const STATS = [
        { id: 'cargo', group: 'haul', kind: 'scu', get: (c) => c.cargoScu },
        { id: 'crew', group: 'haul', unitKey: 'u_crew', get: (c) => c.crewSize },
        { id: 'hp', group: 'def', get: (c) => c.hp },
        { id: 'shield', group: 'def', unit: 'HP', stock: 'shield' },
        { id: 'regen', group: 'def', unit: 'HP/s', stock: 'regen' },
        { id: 'armor', group: 'def', unit: 'HP', stock: 'armor' },
        { id: 'drp', group: 'def', unit: '%', tight: true, get: (c) => reduction(c.damageReduction?.physical) },
        { id: 'dre', group: 'def', unit: '%', tight: true, get: (c) => reduction(c.damageReduction?.energy) },
        { id: 'dps', group: 'atk', digits: 1, stock: 'pilot' },
        { id: 'sustain', group: 'atk', digits: 1, stock: 'sustain' },
        { id: 'scm', group: 'move', unit: 'm/s', get: (c) => c.speeds?.scm },
        { id: 'boost', group: 'move', unit: 'm/s', get: (c) => c.speeds?.scmBoostForward },
        { id: 'nav', group: 'move', unit: 'm/s', get: (c) => c.speeds?.navMax },
        { id: 'pitch', group: 'move', unit: '°/s', get: (c) => c.rotation?.pitch },
        { id: 'yaw', group: 'move', unit: '°/s', get: (c) => c.rotation?.yaw },
        { id: 'roll', group: 'move', unit: '°/s', get: (c) => c.rotation?.roll },
        { id: 'h2', group: 'fuel', kind: 'scu', digits: 1, get: (c) => c.fuel?.hydrogenScu },
        { id: 'qt', group: 'fuel', kind: 'scu', digits: 1, get: (c) => c.fuel?.quantumScu },
        { id: 'len', group: 'dim', unit: 'm', digits: 1, get: (c) => c.dimensions?.length },
        { id: 'beam', group: 'dim', unit: 'm', digits: 1, get: (c) => c.dimensions?.beam },
        { id: 'height', group: 'dim', unit: 'm', digits: 1, get: (c) => c.dimensions?.height },
        { id: 'mass', group: 'dim', unit: 'kg', get: (c) => c.massKg },
        { id: 'buy', group: 'price', kind: 'auec', low: true, market: 'purchase' },
        { id: 'rent', group: 'price', kind: 'auec', low: true, market: 'rentals' },
    ];
    const STAT_BY_ID = new Map(STATS.map((stat) => [stat.id, stat]));
    const GROUPS = ['haul', 'def', 'atk', 'move', 'fuel', 'dim', 'price'];
    const TEXT_COLS = ['mfr', 'cls', 'role'];
    const COLS_WIDE = ['mfr', 'cls', 'cargo', 'crew', 'hp', 'shield', 'scm', 'nav', 'buy'];
    const COLS_PHONE = ['cargo', 'scm', 'buy'];
    const BADGE_STATS = ['cargo', 'hp', 'scm', 'nav'];
    // 게임 자료에 적힌 속도가 같은 계열과 크게 다른 함선(speedsFlag: 'game-outlier', 지금은 Fury LX 하나).
    // 값은 그대로 보여 주되 속도 순위 · 순위 배지에서는 뺀다. scripts/shipdb-rewrite/build-game-ships.mjs 의 speedOutlier 참고.
    const SPEED_STATS = new Set(['scm', 'boost', 'nav']);

    // ── 계산(화면 없이 쓸 수 있다) ────────────────────────────────────────────────
    // 값이 있는 것만 차례를 매긴다. 같은 값은 같은 순위이고 다음 순위는 그만큼 건너뛴다(1 · 2 · 2 · 4).
    function rankList(items, desc) {
        const known = items.filter((item) => typeof item.value === 'number' && Number.isFinite(item.value));
        const sorted = known.map((item, index) => ({ item, index }))
            .sort((a, b) => ((desc ? b.item.value - a.item.value : a.item.value - b.item.value) || a.index - b.index));
        let previous = null;
        let rank = 0;
        return sorted.map(({ item }, position) => {
            if (previous === null || item.value !== previous) { rank = position + 1; previous = item.value; }
            return { ...item, rank };
        });
    }
    function csvCell(value) {
        const cell = String(value ?? '');
        return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
    }
    // 엑셀이 한글을 바로 읽도록 맨 앞에 UTF-8 BOM 을 둔다.
    function csvText(rows) {
        return `﻿${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
    }
    // 눈금 막대 길이: 가장 긴 함선의 1/4 을 넘지 않는 1 · 2 · 5 × 10ⁿ m.
    function niceScale(maxLength) {
        const target = Math.max(1, maxLength / 4);
        const power = 10 ** Math.floor(Math.log10(target));
        const step = [5, 2, 1].find((value) => value * power <= target) || 1;
        return step * power;
    }

    // ── 상태 ────────────────────────────────────────────────────────────────────
    let mount = null;
    let host = null;
    let visible = false;
    let state = defaults();
    let stock = null; // null = 아직, 'failed', 또는 자료
    let stockRequest = null;
    let mineSubscribed = false;
    let statusText = '';
    let drawnLang = '';
    const phone = () => (typeof H.phone === 'function' ? H.phone() : window.matchMedia('(max-width: 768px)').matches);

    function defaults() {
        return { tab: 'rank', stat: 'cargo', ord: '', cls: [], role: [], mfr: '', fly: false, cols: null, sort: '', ids: [], n: PAGE };
    }
    const list = (value) => [...new Set(String(value || '').split(',').map((item) => item.trim()).filter(Boolean))];
    function applyParams(params) {
        const next = defaults();
        const p = params || {};
        next.tab = TABS.includes(p.tab) ? p.tab : 'rank';
        next.stat = STAT_BY_ID.has(p.stat) ? p.stat : 'cargo';
        next.ord = p.ord === 'asc' || p.ord === 'desc' ? p.ord : '';
        next.cls = list(p.cls);
        next.role = list(p.role);
        next.mfr = p.mfr || '';
        next.fly = p.fly === '1';
        const cols = list(p.cols).filter((id) => TEXT_COLS.includes(id) || STAT_BY_ID.has(id));
        next.cols = 'cols' in p && (cols.length || p.cols === '-') ? cols : null;
        next.sort = /^-?(name|mfr|cls|role|[a-z0-9]+)$/.test(p.sort || '') && (['name', ...TEXT_COLS].includes(String(p.sort).replace(/^-/, '')) || STAT_BY_ID.has(String(p.sort).replace(/^-/, ''))) ? p.sort : '';
        next.ids = list(p.ids);
        const count = Math.floor(Number(p.n) || 0);
        next.n = count > PAGE ? Math.min(count, 1000) : PAGE;
        state = next;
    }
    function hashParams() {
        const stat = STAT_BY_ID.get(state.stat);
        const params = { tab: state.tab };
        if (state.tab === 'size') { params.ids = sizeIds().join(','); return params; }
        params.cls = state.cls.join(',');
        params.role = state.role.join(',');
        params.mfr = state.mfr;
        params.fly = state.fly ? 1 : '';
        params.n = state.n > PAGE ? state.n : '';
        if (state.tab === 'rank') {
            params.stat = state.stat === 'cargo' ? '' : state.stat;
            params.ord = state.ord && state.ord !== (stat.low ? 'asc' : 'desc') ? state.ord : '';
        } else {
            params.cols = state.cols ? (state.cols.join(',') || '-') : '';
            params.sort = state.sort;
            params.ids = state.ids.join(',');
        }
        return params;
    }
    function writeHash() {
        if (!visible || H.parseHash().section !== 'ships') return;
        H.writeHash('ships', hashParams());
    }

    // ── 자료 ────────────────────────────────────────────────────────────────────
    function entries() {
        return (host?.ships?.() || []).map((ship) => {
            const c = host.canonical(ship);
            return { ship, id: ship.id, c, game: c && c.source !== 'rsi-official' ? c : null };
        });
    }
    function statValue(stat, entry) {
        let value = null;
        if (stat.stock) value = stock && stock !== 'failed' ? stock.ships?.[entry.id]?.[stat.stock] : null;
        else if (stat.market) value = lowest((host.market(entry.ship) || entry.game?.market || {})[stat.market]);
        else if (entry.game) value = stat.get(entry.game);
        return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
    function isOutlier(stat, entry) { return SPEED_STATS.has(stat.id) && entry?.game?.speedsFlag === 'game-outlier'; }
    function statName(stat) { return t(`s_${stat.id}`); }
    function statUnit(stat) {
        if (stat.kind === 'scu') return 'SCU';
        if (stat.kind === 'auec') return 'aUEC';
        return stat.unitKey ? t(stat.unitKey) : (stat.unit || '');
    }
    function formatValue(stat, value) {
        if (value === null || value === undefined) return H.unknown(stat.market ? 'uex' : 'game');
        if (stat.kind === 'scu') return H.scu(value, { digits: stat.digits || 0 });
        if (stat.kind === 'auec') return H.price(value);
        const number = H.num(value, { digits: stat.digits || 0 });
        const unit = statUnit(stat);
        return unit ? `${number}${stat.tight || stat.unitKey ? '' : NBSP}${unit}` : number;
    }
    function matchesFilters(entry) {
        if (state.cls.length && !state.cls.includes(host.sizeTag(entry.ship))) return false;
        if (state.role.length && !host.roleTags(entry.ship).some((key) => state.role.includes(key))) return false;
        if (state.mfr && host.makerKey(entry.ship) !== state.mfr) return false;
        if (state.fly && entry.c?.implemented !== true) return false;
        return true;
    }
    function filtered() { return entries().filter(matchesFilters); }
    function filterCount() { return state.cls.length + state.role.length + (state.mfr ? 1 : 0) + (state.fly ? 1 : 0); }
    function myShipId() { return window.VOLT_JOURNEY?.context?.get?.()?.ship || ''; }
    function needStock(ids) { return ids.some((id) => STAT_BY_ID.get(id)?.stock); }
    function loadStock() {
        if (stock && stock !== 'failed') return Promise.resolve(stock);
        stockRequest ??= H.loadJson('/data/loadout/stock-comparison.json')
            .then((data) => { stock = data && typeof data.ships === 'object' ? data : 'failed'; })
            .catch(() => { stock = 'failed'; })
            .then(() => { stockRequest = null; if (visible) drawBody(); return stock; });
        return stockRequest;
    }
    function marketDate() {
        const first = Object.values(window.VOLT_SHIP_MARKET || {}).find((row) => row?.syncedAt);
        const at = Date.parse(first?.syncedAt || '');
        if (!Number.isFinite(at)) return '';
        const day = new Date(at + 9 * 3600000);
        const two = (value) => String(value).padStart(2, '0');
        return H.lang() === 'en' ? `${day.getUTCFullYear()}-${two(day.getUTCMonth() + 1)}-${two(day.getUTCDate())}` : `${day.getUTCFullYear()}.${two(day.getUTCMonth() + 1)}.${two(day.getUTCDate())}`;
    }

    // ── 공용 조각 ────────────────────────────────────────────────────────────────
    let filterSheet = null;
    let columnSheet = null;
    let body = null;
    let chipsRow = null;
    let status = null;

    function setStatus(message) {
        statusText = message || '';
        if (status) status.textContent = statusText;
    }
    function nameButton(entry) {
        const button = el('button', { type: 'button', class: 'ship-rank-open', 'data-rk': `ship:${entry.id}` }, host.name(entry.ship));
        button.addEventListener('click', () => host.open(entry.id));
        return button;
    }
    function mineTag() { return el('span', { class: 'v-tag ship-rank-minetag' }, t('mine')); }
    function shareButton() {
        const button = el('button', { type: 'button', class: 'v-btn ship-rank-share', 'data-rk': 'share', title: t('shareNote') }, t('share'));
        button.addEventListener('click', async () => {
            const ok = await H.copyShareUrl('ships', hashParams());
            setStatus(ok ? `${H.text('copied')} ${t('shareNote')}` : H.text('copyFailed'));
        });
        return button;
    }
    function chip(label, pressed, onToggle, key) {
        const button = el('button', { type: 'button', class: 'v-chip', 'aria-pressed': String(pressed), 'data-rk': key }, label);
        button.addEventListener('click', () => {
            const next = button.getAttribute('aria-pressed') !== 'true';
            button.setAttribute('aria-pressed', String(next));
            onToggle(next);
        });
        return button;
    }
    function toggleIn(array, key, on) {
        const set = new Set(array);
        if (on) set.add(key); else set.delete(key);
        return [...set];
    }
    function changed({ keepPage = false } = {}) {
        if (!keepPage) state.n = PAGE;
        writeHash();
        drawChips();
        drawBody();
        syncSheetFoot();
    }
    function resetFilters() {
        state.cls = []; state.role = []; state.mfr = ''; state.fly = false;
    }
    function syncSheetFoot() {
        const apply = mount?.querySelector('[data-rank-filter-apply]');
        if (apply) apply.textContent = t('filterShow', { n: filtered().length });
        const badge = mount?.querySelector('[data-rank-filter-count]');
        if (badge) { const count = filterCount(); badge.hidden = count === 0; badge.textContent = String(count); }
    }
    // 필터 창: 넓은 화면은 단추 아래 팝오버, 휴대폰은 아래 시트(VOLT_HELPER.sheet).
    function buildFilter(bar) {
        const opener = el('button', { type: 'button', class: 'v-btn ship-rank-filterbtn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'ship-rank-filter', 'data-rk': 'filter' },
            t('filter'), ' ', el('span', { class: 'ship-filter-count', 'data-rank-filter-count': '', hidden: filterCount() === 0 }, String(filterCount())));
        const group = (label, nodes) => el('div', { class: 'ship-rank-axis', role: 'group', 'aria-label': label },
            el('span', { class: 'ship-rank-axis-label' }, label), el('div', { class: 'ship-rank-chips' }, nodes));
        const maker = el('select', { class: 'v-field', id: 'ship-rank-maker', 'data-rk': 'maker' },
            el('option', { value: '' }, t('makerAll')),
            host.makers().map((item) => el('option', { value: item.key, selected: item.key === state.mfr }, item.label)));
        maker.value = state.mfr;
        maker.addEventListener('change', () => { state.mfr = maker.value; changed(); });
        const fly = el('input', { type: 'checkbox', id: 'ship-rank-fly', 'data-rk': 'fly' });
        fly.checked = state.fly;
        fly.addEventListener('change', () => { state.fly = fly.checked; changed(); });
        const reset = el('button', { type: 'button', class: 'v-btn', 'data-rk': 'filter-reset' }, t('filterReset'));
        reset.addEventListener('click', () => {
            resetFilters();
            panel.querySelectorAll('.v-chip[aria-pressed]').forEach((node) => { node.setAttribute('aria-pressed', 'false'); });
            maker.value = ''; fly.checked = false;
            changed();
        });
        const panel = el('div', { class: 'v-sheet ship-rank-sheet', id: 'ship-rank-filter', role: 'dialog', 'aria-labelledby': 'ship-rank-filter-title', tabindex: '-1' },
            el('div', { class: 'v-sheet-head' }, el('h3', { id: 'ship-rank-filter-title' }, t('filterTitle')),
                el('button', { type: 'button', class: 'v-sheet-close', 'data-sheet-close': '', 'aria-label': t('filterClose') }, '×')),
            el('div', { class: 'v-sheet-body ship-rank-sheet-body' },
                group(t('axisSize'), host.sizeKeys().map((key) => chip(host.sizeLabel(key), state.cls.includes(key), (on) => { state.cls = toggleIn(state.cls, key, on); changed(); }, `cls:${key}`))),
                group(t('axisRole'), host.roleKeys().map((key) => chip(host.roleLabel(key), state.role.includes(key), (on) => { state.role = toggleIn(state.role, key, on); changed(); }, `role:${key}`))),
                el('div', { class: 'ship-rank-axis' }, el('label', { class: 'ship-rank-axis-label', for: 'ship-rank-maker' }, t('axisMaker')), maker),
                el('label', { class: 'ship-rank-check', for: 'ship-rank-fly' }, fly, el('span', null, t('flyOnly')))),
            el('div', { class: 'v-sheet-foot' }, reset,
                el('button', { type: 'button', class: 'v-btn is-primary', 'data-sheet-close': '', 'data-rank-filter-apply': '' }, t('filterShow', { n: filtered().length }))));
        bar.append(opener, panel);
        filterSheet = H.sheet(panel, opener);
    }
    function drawChips() {
        if (!chipsRow) return;
        const chips = [];
        const removable = (label, remove, key) => {
            const button = el('button', { type: 'button', class: 'v-chip is-removable', 'aria-label': t('removeFilter', { name: label }), 'data-rk': `rm:${key}` },
                el('span', null, label), el('span', { class: 'v-chip-x', 'aria-hidden': 'true' }, '×'));
            button.addEventListener('click', () => {
                remove();
                draw();
                writeHash();
                (mount.querySelector('.ship-rank-active .v-chip') || mount.querySelector('[data-rk="filter"]'))?.focus({ preventScroll: true });
            });
            return button;
        };
        if (state.tab === 'table' && state.ids.length) chips.push(removable(t('onlyChosen', { n: state.ids.length }), () => { state.ids = []; }, 'ids'));
        state.cls.forEach((key) => { chips.push(removable(host.sizeLabel(key), () => { state.cls = state.cls.filter((item) => item !== key); }, `cls:${key}`)); });
        state.role.forEach((key) => { chips.push(removable(host.roleLabel(key), () => { state.role = state.role.filter((item) => item !== key); }, `role:${key}`)); });
        if (state.mfr) chips.push(removable(host.makers().find((item) => item.key === state.mfr)?.label || state.mfr, () => { state.mfr = ''; }, 'mfr'));
        if (state.fly) chips.push(removable(t('flyOnly'), () => { state.fly = false; }, 'fly'));
        chipsRow.hidden = chips.length === 0;
        chipsRow.replaceChildren(...chips);
    }
    function pager(shown, total) {
        const node = el('div', { class: 'ship-rank-pager' }, el('p', { class: 'ship-rank-count', role: 'status' }, t('shown', { shown, total })));
        if (total > shown) {
            const more = el('button', { type: 'button', class: 'v-btn', 'data-rk': 'more' }, t('more'));
            more.addEventListener('click', () => {
                const first = shown;
                state.n += PAGE;
                writeHash();
                drawBody();
                // 새로 그린 첫 줄의 함선 이름으로 초점을 옮긴다(이어 읽기).
                mount.querySelectorAll('.ship-rank-open')[first]?.focus({ preventScroll: true });
            });
            node.append(more);
        }
        return node;
    }
    function emptyBox() {
        const box = el('div', { class: 'v-empty' }, el('p', null, t('empty')));
        if (filterCount() || state.ids.length) {
            const clear = el('button', { type: 'button', class: 'v-btn', 'data-rk': 'empty-reset' }, t('emptyReset'));
            clear.addEventListener('click', () => { resetFilters(); state.ids = []; draw(); writeHash(); });
            box.append(clear);
        }
        return box;
    }
    function sourceLines(statIds) {
        const lines = el('div', { class: 'ship-rank-source' });
        const stamp = H.dataStamp?.(host.header?.());
        lines.append(stamp || el('p', null, t('sourceGame')));
        if (needStock(statIds)) lines.append(el('p', null, t('stockNote')));
        if (statIds.some((id) => STAT_BY_ID.get(id)?.market)) {
            const date = marketDate();
            lines.append(el('p', null, date ? t('priceNote', { date }) : t('priceNoteNoDate')));
        }
        return lines;
    }
    function stockState(statIds) {
        if (!needStock(statIds) || (stock && stock !== 'failed')) return null;
        if (stock === 'failed') {
            const retry = el('button', { type: 'button', class: 'v-btn', 'data-rk': 'stock-retry' }, t('retry'));
            retry.addEventListener('click', () => { stock = null; drawBody(); });
            return el('div', { class: 'v-empty ship-rank-error', role: 'alert' }, el('p', null, t('stockFailed')), retry);
        }
        loadStock();
        return el('div', { class: 'v-empty', role: 'status' }, t('stockLoading'));
    }

    // ── 순위 ────────────────────────────────────────────────────────────────────
    function rankDesc(stat) { return state.ord ? state.ord === 'desc' : !stat.low; }
    function buildRankBar(bar) {
        const select = el('select', { class: 'v-field', id: 'ship-rank-stat', 'data-rk': 'stat' },
            GROUPS.map((group) => el('optgroup', { label: t(`g_${group}`) },
                STATS.filter((stat) => stat.group === group).map((stat) => el('option', { value: stat.id }, statName(stat))))));
        select.value = state.stat;
        select.addEventListener('change', () => { state.stat = select.value; state.ord = ''; syncOrder(); changed(); });
        const orderButton = (value, label) => {
            const button = el('button', { type: 'button', 'data-order': value, 'data-rk': `ord:${value}` }, label);
            button.addEventListener('click', () => { state.ord = value; syncOrder(); changed(); });
            return button;
        };
        const order = el('div', { class: 'v-seg ship-rank-order', role: 'group', 'aria-label': t('orderAria') }, orderButton('desc', t('orderDesc')), orderButton('asc', t('orderAsc')));
        function syncOrder() {
            const desc = rankDesc(STAT_BY_ID.get(state.stat));
            order.querySelectorAll('button').forEach((button) => { button.setAttribute('aria-pressed', String((button.dataset.order === 'desc') === desc)); });
        }
        syncOrder();
        bar.append(el('div', { class: 'ship-rank-field' }, el('label', { for: 'ship-rank-stat' }, t('statLabel')), select), order);
        buildFilter(bar);
        bar.append(shareButton());
    }
    function drawRank() {
        const stat = STAT_BY_ID.get(state.stat);
        const waiting = stockState([stat.id]);
        if (waiting) { body.replaceChildren(waiting, sourceLines([stat.id])); return; }
        const rows = filtered().map((entry) => ({ entry, value: statValue(stat, entry) }));
        if (!rows.length) { body.replaceChildren(emptyBox(), sourceLines([stat.id])); return; }
        const outliers = rows.filter((row) => row.value !== null && isOutlier(stat, row.entry));
        const ranked = rankList(rows.filter((row) => !outliers.includes(row)), rankDesc(stat));
        const missing = rows.filter((row) => row.value === null);
        const max = Math.max(0, ...ranked.map((row) => row.value));
        const mineId = myShipId();
        const nodes = [];
        // 내 함선: 목록 위에 한 줄로 먼저 알린다.
        const mineEntry = mineId ? entries().find((entry) => entry.id === mineId) : null;
        if (mineEntry) {
            const name = host.name(mineEntry.ship);
            const mineRow = ranked.find((row) => row.entry.id === mineId);
            const line = el('p', { class: 'ship-rank-mine' }, mineTag(), ' ');
            if (mineRow) {
                line.append(t('mineLine', { name, rank: mineRow.rank, total: ranked.length, value: formatValue(stat, mineRow.value) }));
                const go = el('button', { type: 'button', class: 'ship-rank-minego', 'data-rk': 'mine-go' }, t('mineGo'));
                go.addEventListener('click', () => {
                    const index = ranked.indexOf(mineRow);
                    if (index >= state.n) { state.n = Math.ceil((index + 1) / PAGE) * PAGE; writeHash(); drawBody(); }
                    const target = mount.querySelector('.ship-rank-row.is-mine .ship-rank-open');
                    target?.scrollIntoView({ block: 'center' });
                    target?.focus({ preventScroll: true });
                });
                line.append(' ', go);
            } else if (outliers.some((row) => row.entry.id === mineId)) line.append(t('mineOutlier', { name, value: formatValue(stat, outliers.find((row) => row.entry.id === mineId).value) }));
            else if (rows.some((row) => row.entry.id === mineId)) line.append(t('mineNoValue', { name }));
            else line.append(t('mineFiltered', { name }));
            nodes.push(line);
        }
        nodes.push(el('p', { class: 'ship-rank-summary', role: 'status' },
            missing.length ? t('rankSummaryMissing', { n: ranked.length, m: missing.length }) : t('rankSummary', { n: ranked.length })));
        if (ranked.length) {
            const shown = ranked.slice(0, state.n);
            const listNode = el('ol', { class: 'ship-rank-list', 'aria-label': t('rankListAria', { stat: statName(stat) }) }, shown.map((row) => {
                const mine = row.entry.id === mineId;
                const fill = el('span', { class: 'ship-rank-fill' });
                fill.style.setProperty('--ship-rank-w', `${max > 0 ? Math.max(0, Math.min(100, (row.value / max) * 100)).toFixed(2) : 0}%`);
                return el('li', { class: `ship-rank-row${mine ? ' is-mine' : ''}`, 'data-ship-id': row.entry.id },
                    el('span', { class: 'ship-rank-no' }, t('rankNo', { n: row.rank })),
                    el('span', { class: 'ship-rank-name' }, nameButton(row.entry), mine ? mineTag() : null,
                        el('span', { class: 'ship-rank-sub' }, [host.maker(row.entry.ship), host.sizeLabel(host.sizeTag(row.entry.ship))].filter(Boolean).join(' · '))),
                    el('span', { class: 'ship-rank-value' }, formatValue(stat, row.value)),
                    el('span', { class: 'ship-rank-track', 'aria-hidden': 'true' }, fill));
            }));
            nodes.push(listNode, pager(shown.length, ranked.length));
        }
        if (outliers.length) {
            nodes.push(el('details', { class: 'ship-rank-missing ship-rank-outlier', open: '' },
                el('summary', { 'data-rk': 'outlier' }, t('outlierTitle', { n: outliers.length })),
                el('p', null, t('outlierNote')),
                el('ul', null, outliers.map((row) => el('li', { class: row.entry.id === mineId ? 'is-mine' : null, 'data-ship-id': row.entry.id },
                    nameButton(row.entry), row.entry.id === mineId ? mineTag() : null, el('span', { class: 'ship-rank-value' }, formatValue(stat, row.value)))))));
        }
        if (missing.length) {
            nodes.push(el('details', { class: 'ship-rank-missing' },
                el('summary', { 'data-rk': 'missing' }, t(stat.market ? 'missingUex' : 'missingGame', { n: missing.length })),
                el('p', null, t(stat.market ? 'missingNoteUex' : 'missingNote')),
                el('ul', null, missing.map((row) => el('li', { class: row.entry.id === mineId ? 'is-mine' : null }, nameButton(row.entry), row.entry.id === mineId ? mineTag() : null)))));
        }
        nodes.push(sourceLines([stat.id]));
        body.replaceChildren(...nodes);
    }

    // ── 표로 비교 ───────────────────────────────────────────────────────────────
    function activeCols() { return state.cols || (phone() ? COLS_PHONE : COLS_WIDE); }
    function colName(id) {
        if (id === 'name') return t('colShip');
        if (id === 'mfr') return t('colMaker');
        if (id === 'cls') return t('colSize');
        if (id === 'role') return t('colRole');
        return statName(STAT_BY_ID.get(id));
    }
    function colHead(id) {
        const unit = STAT_BY_ID.has(id) ? statUnit(STAT_BY_ID.get(id)) : '';
        return unit ? `${colName(id)} (${unit})` : colName(id);
    }
    function textValue(id, entry) {
        if (id === 'name') return host.name(entry.ship);
        if (id === 'mfr') return host.maker(entry.ship) || '';
        if (id === 'cls') return host.sizeLabel(host.sizeTag(entry.ship)) || '';
        if (id === 'role') return host.roleTags(entry.ship).map((key) => host.roleLabel(key)).join(', ');
        return '';
    }
    function tableRows() {
        let rows = filtered();
        if (state.ids.length) rows = rows.filter((entry) => state.ids.includes(entry.id));
        const key = state.sort.replace(/^-/, '') || 'name';
        const desc = state.sort.startsWith('-');
        const stat = STAT_BY_ID.get(key);
        const collator = new Intl.Collator(H.lang() === 'en' ? 'en' : 'ko', { numeric: true });
        const byName = (a, b) => collator.compare(host.name(a.ship), host.name(b.ship));
        return rows.map((entry) => ({ entry, key: stat ? statValue(stat, entry) : textValue(key, entry) })).sort((a, b) => {
            // 값이 없는 함선은 어느 방향으로 정렬해도 맨 아래에 둔다.
            const aMissing = a.key === null || a.key === '';
            const bMissing = b.key === null || b.key === '';
            if (aMissing || bMissing) return (Number(aMissing) - Number(bMissing)) || byName(a.entry, b.entry);
            const by = stat ? a.key - b.key : collator.compare(a.key, b.key);
            return (desc ? -by : by) || byName(a.entry, b.entry);
        }).map((row) => row.entry);
    }
    function buildTableBar(bar) {
        const opener = el('button', { type: 'button', class: 'v-btn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'ship-rank-columns', 'data-rk': 'columns' }, t('columns'));
        const boxes = [];
        const check = (id) => {
            const input = el('input', { type: 'checkbox', id: `ship-rank-col-${id}`, 'data-col': id });
            input.checked = activeCols().includes(id);
            input.addEventListener('change', () => {
                const all = [...TEXT_COLS, ...STATS.map((stat) => stat.id)];
                const chosen = new Set(boxes.filter((box) => box.checked).map((box) => box.dataset.col));
                state.cols = all.filter((item) => chosen.has(item));
                done.textContent = t('columnsDone', { n: state.cols.length });
                changed({ keepPage: true });
            });
            boxes.push(input);
            return el('label', { class: 'ship-rank-check', for: `ship-rank-col-${id}` }, input, el('span', null, colHead(id)));
        };
        const groupBox = (label, ids) => el('fieldset', { class: 'ship-rank-colgroup' }, el('legend', null, label), ids.map(check));
        const reset = el('button', { type: 'button', class: 'v-btn' }, t('columnsDefault'));
        const done = el('button', { type: 'button', class: 'v-btn is-primary', 'data-sheet-close': '' }, t('columnsDone', { n: activeCols().length }));
        reset.addEventListener('click', () => {
            state.cols = null;
            boxes.forEach((box) => { box.checked = activeCols().includes(box.dataset.col); });
            done.textContent = t('columnsDone', { n: activeCols().length });
            changed({ keepPage: true });
        });
        const panel = el('div', { class: 'v-sheet ship-rank-sheet', id: 'ship-rank-columns', role: 'dialog', 'aria-labelledby': 'ship-rank-columns-title', tabindex: '-1' },
            el('div', { class: 'v-sheet-head' }, el('h3', { id: 'ship-rank-columns-title' }, t('columnsTitle')),
                el('button', { type: 'button', class: 'v-sheet-close', 'data-sheet-close': '', 'aria-label': t('columnsClose') }, '×')),
            el('div', { class: 'v-sheet-body ship-rank-sheet-body ship-rank-colgrid' },
                groupBox(t('colShip'), TEXT_COLS),
                GROUPS.map((group) => groupBox(t(`g_${group}`), STATS.filter((stat) => stat.group === group).map((stat) => stat.id)))),
            el('div', { class: 'v-sheet-foot' }, reset, done));
        const csv = el('button', { type: 'button', class: 'v-btn', 'data-rk': 'csv' }, t('csv'));
        csv.addEventListener('click', downloadCsv);
        bar.append(opener, panel);
        columnSheet = H.sheet(panel, opener);
        buildFilter(bar);
        bar.append(csv, shareButton());
    }
    function sortHead(id, numeric) {
        const key = state.sort.replace(/^-/, '') || 'name';
        const desc = state.sort.startsWith('-');
        const selected = key === id;
        const button = el('button', { type: 'button', class: 'ship-rank-sort', 'data-rk': `sort:${id}`, 'aria-label': t('sortBy', { name: colHead(id) }) },
            el('span', null, colName(id)), el('span', { class: 'ship-rank-sortmark', 'aria-hidden': 'true' }, selected ? (desc ? '↓' : '↑') : '↕'));
        button.addEventListener('click', () => {
            // 숫자 열은 큰 값부터(가격처럼 작은 값이 먼저인 열은 작은 값부터), 글자 열은 가나다순부터. 다시 누르면 뒤집는다.
            const firstDesc = numeric && !STAT_BY_ID.get(id)?.low;
            const nextDesc = selected ? !desc : firstDesc;
            state.sort = id === 'name' && !nextDesc ? '' : `${nextDesc ? '-' : ''}${id}`;
            changed();
            mount.querySelector(`[data-rk="sort:${id}"]`)?.focus({ preventScroll: true });
        });
        return el('th', { scope: 'col', class: numeric ? 'is-num' : null, 'aria-sort': selected ? (desc ? 'descending' : 'ascending') : null }, button);
    }
    function drawTable() {
        const cols = activeCols();
        const waiting = stockState([...cols, state.sort.replace(/^-/, '')]);
        if (waiting) { body.replaceChildren(waiting, sourceLines(cols)); return; }
        const rows = tableRows();
        if (!rows.length) { body.replaceChildren(emptyBox(), sourceLines(cols)); return; }
        const mineId = myShipId();
        const shown = rows.slice(0, state.n);
        const table = el('table', { class: 'ship-rank-table' },
            el('caption', { class: 'visually-hidden' }, t('tableCaption')),
            el('thead', null, el('tr', null, sortHead('name', false), cols.map((id) => sortHead(id, STAT_BY_ID.has(id))))),
            el('tbody', null, shown.map((entry) => {
                const mine = entry.id === mineId;
                return el('tr', { class: mine ? 'is-mine' : null, 'data-ship-id': entry.id },
                    el('th', { scope: 'row' }, nameButton(entry), mine ? mineTag() : null),
                    cols.map((id) => {
                        const stat = STAT_BY_ID.get(id);
                        if (!stat) return el('td', null, textValue(id, entry) || H.unknown('game'));
                        const value = statValue(stat, entry);
                        const flag = value !== null && isOutlier(stat, entry) ? el('span', { class: 'v-tag ship-rank-outtag', title: t('outlierNote') }, t('outlierTag')) : null;
                        return el('td', { class: `is-num${value === null ? ' is-unknown' : ''}` }, formatValue(stat, value), flag);
                    }));
            })));
        body.replaceChildren(
            el('p', { class: 'ship-rank-summary', role: 'status' }, t('unitShips', { n: rows.length })),
            el('div', { class: 'ship-rank-tablewrap', tabindex: '0', role: 'group', 'aria-label': t('tableAria') }, table),
            pager(shown.length, rows.length),
            sourceLines(cols));
    }
    function csvRows() {
        const cols = activeCols();
        const head = [t('colShip'), t('colShipEn'), ...cols.map(colHead)];
        const rows = tableRows().map((entry) => [host.name(entry.ship), entry.ship.name || '', ...cols.map((id) => {
            const stat = STAT_BY_ID.get(id);
            if (!stat) return textValue(id, entry) || H.unknown('game');
            const value = statValue(stat, entry);
            // 숫자는 쉼표 · 단위 없이 적는다(단위는 머리글). 없는 값은 0 이 아니라 그 말로 적는다.
            return value === null ? H.unknown(stat.market ? 'uex' : 'game') : String(value);
        })]);
        return [head, ...rows];
    }
    // CSV 는 브라우저 안에서 만든 파일(Blob)을 <a download> 로 내려받는다: 서버로 가는 요청이 없고 CSP 가 막지 않는다.
    // 내려받기가 막힌 환경에서는 탭으로 나눈 표를 복사한다.
    async function downloadCsv() {
        const run = async () => {
            const rows = csvRows();
            try {
                const url = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
                const day = new Date();
                const stamp = `${day.getFullYear()}${String(day.getMonth() + 1).padStart(2, '0')}${String(day.getDate()).padStart(2, '0')}`;
                const link = el('a', { href: url, download: `volt-ships-${stamp}.csv`, hidden: true });
                document.body.append(link);
                link.click();
                link.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 10000);
                setStatus(t('csvDone', { n: rows.length - 1 }));
            } catch (_error) {
                try {
                    await navigator.clipboard.writeText(rows.map((row) => row.map((cell) => String(cell).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n'));
                    setStatus(t('csvCopied'));
                } catch (_copyError) { setStatus(t('csvFailed')); }
            }
        };
        // 기본 장착 값이 열에 있으면 그 자료가 온 뒤에 만든다.
        if (needStock(activeCols()) && (!stock || stock === 'failed')) { if (stock === 'failed') stock = null; await loadStock(); }
        await run();
    }

    // ── 크기 비교 ───────────────────────────────────────────────────────────────
    function dims(entry) {
        const d = entry?.game?.dimensions;
        return d && [d.length, d.beam, d.height].every((value) => typeof value === 'number' && Number.isFinite(value) && value > 0) ? d : null;
    }
    function sizeIds() {
        const known = new Map(entries().map((entry) => [entry.id, entry]));
        // 자료를 아직 받지 않았으면 주소의 값을 그대로 둔다(받은 뒤에 거른다).
        if (!known.size) return state.ids.slice(0, SIZE_MAX);
        return state.ids.filter((id) => dims(known.get(id))).slice(0, SIZE_MAX);
    }
    function svg(tag, attrs) {
        const node = document.createElementNS(SVG_NS, tag);
        Object.entries(attrs || {}).forEach(([key, value]) => { if (value !== null && value !== undefined) node.setAttribute(key, String(value)); });
        return node;
    }
    // 모든 상자는 가로 1000칸 = 가장 긴 함선의 길이인 같은 그림판(viewBox)에 그린다. 폭이 같은 두 칸에 놓이므로 축척이 같다.
    function boxFigure(lengthM, acrossM, unitsPerM) {
        const width = Math.max(2, lengthM * unitsPerM);
        const height = Math.max(2, acrossM * unitsPerM);
        const figure = svg('svg', { class: 'ship-rank-box', viewBox: `0 0 1000 ${height.toFixed(2)}`, 'aria-hidden': 'true', focusable: 'false' });
        figure.append(svg('rect', { x: 0, y: 0, width: width.toFixed(2), height: height.toFixed(2) }));
        return figure;
    }
    function scaleFigure(scaleM, unitsPerM) {
        const width = scaleM * unitsPerM;
        const figure = svg('svg', { class: 'ship-rank-scale', viewBox: '0 0 1000 12', 'aria-hidden': 'true', focusable: 'false' });
        figure.append(svg('path', { d: `M0.5 1V11M0.5 6H${width.toFixed(2)}M${width.toFixed(2)} 1V11` }));
        return figure;
    }
    function buildSizeBar(bar) {
        const chosen = sizeIds();
        const all = entries().filter((entry) => dims(entry));
        const collator = new Intl.Collator(H.lang() === 'en' ? 'en' : 'ko', { numeric: true });
        all.sort((a, b) => collator.compare(host.name(a.ship), host.name(b.ship)));
        const full = chosen.length >= SIZE_MAX;
        const select = el('select', { class: 'v-field', id: 'ship-rank-add', 'data-rk': 'size-add', disabled: full, 'aria-describedby': full ? 'ship-rank-full' : null },
            el('option', { value: '' }, t('sizePickPlaceholder')),
            all.filter((entry) => !chosen.includes(entry.id)).map((entry) => el('option', { value: entry.id }, host.name(entry.ship))));
        const setIds = (ids, focusKey) => {
            state.ids = ids.slice(0, SIZE_MAX);
            writeHash();
            draw();
            (mount.querySelector(`[data-rk="${focusKey}"]:not(:disabled)`) || mount.querySelector('.ship-rank-picked .v-chip') || mount.querySelector('[data-rk="size-add"]'))?.focus({ preventScroll: true });
        };
        select.addEventListener('change', () => { if (select.value) setIds([...chosen, select.value], 'size-add'); });
        bar.append(el('div', { class: 'ship-rank-field' }, el('label', { for: 'ship-rank-add' }, t('sizePick')), select));
        const mineId = myShipId();
        if (mineId && !full && !chosen.includes(mineId) && all.some((entry) => entry.id === mineId)) {
            const add = el('button', { type: 'button', class: 'v-btn', 'data-rk': 'size-mine' }, t('sizeAddMine'));
            add.addEventListener('click', () => setIds([...chosen, mineId], 'size-add'));
            bar.append(add);
        }
        bar.append(shareButton());
        if (full) bar.append(el('p', { class: 'ship-rank-hint', id: 'ship-rank-full' }, t('sizeFull')));
        const byId = new Map(all.map((entry) => [entry.id, entry]));
        chipsRow.setAttribute('aria-label', t('sizeChosen'));
        chipsRow.classList.add('ship-rank-picked');
        chipsRow.hidden = chosen.length === 0;
        chipsRow.replaceChildren(...chosen.map((id) => {
            const name = host.name(byId.get(id).ship);
            const button = el('button', { type: 'button', class: 'v-chip is-removable', 'aria-label': t('sizeRemove', { name }), 'data-rk': `size-rm:${id}` },
                el('span', null, name), el('span', { class: 'v-chip-x', 'aria-hidden': 'true' }, '×'));
            button.addEventListener('click', () => setIds(chosen.filter((item) => item !== id), 'size-add'));
            return button;
        }));
    }
    function drawSize() {
        const byId = new Map(entries().map((entry) => [entry.id, entry]));
        const chosen = sizeIds().map((id) => byId.get(id)).filter(Boolean);
        if (!chosen.length) { body.replaceChildren(el('div', { class: 'v-empty' }, t('sizeEmpty')), sourceLines([])); return; }
        const mineId = myShipId();
        const maxLength = Math.max(...chosen.map((entry) => dims(entry).length));
        const unitsPerM = 1000 / maxLength;
        const scaleM = niceScale(maxLength);
        const meters = (value) => H.num(value, { digits: 1 });
        const view = (title, across, labelKey) => el('section', { class: 'ship-rank-view' },
            el('h3', null, title),
            chosen.map((entry, index) => {
                const d = dims(entry);
                return el('div', { class: `ship-rank-item${entry.id === mineId ? ' is-mine' : ''}` },
                    el('p', { class: 'ship-rank-itemlabel' }, el('span', { class: 'ship-rank-itemno' }, `${index + 1}.`), ' ',
                        el('strong', null, host.name(entry.ship)), entry.id === mineId ? mineTag() : null, ' ',
                        el('span', { class: 'ship-rank-itemdim' }, t(labelKey, { l: meters(d.length), b: meters(d.beam), h: meters(d.height) }))),
                    boxFigure(d.length, d[across], unitsPerM));
            }),
            el('div', { class: 'ship-rank-scalerow' }, scaleFigure(scaleM, unitsPerM), el('p', null, t('sizeScale', { n: H.num(scaleM) }))));
        const numbers = ['len', 'beam', 'height', 'mass'].map((id) => STAT_BY_ID.get(id));
        const table = el('table', { class: 'ship-rank-table' },
            el('caption', { class: 'visually-hidden' }, t('sizeTableCaption')),
            el('thead', null, el('tr', null, el('th', { scope: 'col' }, t('colShip')), numbers.map((stat) => el('th', { scope: 'col', class: 'is-num' }, statName(stat))))),
            el('tbody', null, chosen.map((entry) => el('tr', { class: entry.id === mineId ? 'is-mine' : null },
                el('th', { scope: 'row' }, nameButton(entry), entry.id === mineId ? mineTag() : null),
                numbers.map((stat) => { const value = statValue(stat, entry); return el('td', { class: `is-num${value === null ? ' is-unknown' : ''}` }, formatValue(stat, value)); })))));
        body.replaceChildren(
            el('p', { class: 'ship-rank-caption' }, t('sizeCaption')),
            el('div', { class: 'ship-rank-views' }, view(t('sizeTop'), 'beam', 'sizeLabelTop'), view(t('sizeSide'), 'height', 'sizeLabelSide')),
            el('div', { class: 'ship-rank-tablewrap', tabindex: '0', role: 'group', 'aria-label': t('sizeTableCaption') }, table),
            sourceLines([]));
    }

    // ── 그리기 ──────────────────────────────────────────────────────────────────
    function drawBody() {
        if (!body || !visible) return;
        if (state.tab === 'table') drawTable();
        else if (state.tab === 'size') drawSize();
        else drawRank();
    }
    function draw() {
        if (!mount || !host || !visible) return;
        const focusKey = mount.contains(document.activeElement) ? document.activeElement.dataset?.rk : '';
        filterSheet?.close?.(false);
        columnSheet?.close?.(false);
        filterSheet = null;
        columnSheet = null;
        drawnLang = H.lang();
        mount.dataset.tab = state.tab;
        if (host.failed()) {
            const retry = el('button', { type: 'button', class: 'v-btn' }, t('retry'));
            retry.addEventListener('click', () => { retry.disabled = true; Promise.resolve().then(() => host.retry()).catch(() => false).then(() => draw()); });
            mount.replaceChildren(el('div', { class: 'v-empty ship-rank-error', role: 'alert' }, el('p', null, t('loadFailed')), retry));
            body = null;
            return;
        }
        if (!entries().length) {
            mount.replaceChildren(el('div', { class: 'v-empty', role: 'status' }, t('loading')));
            body = null;
            return;
        }
        const bar = el('div', { class: 'ship-rank-bar' });
        chipsRow = el('div', { class: 'ship-rank-active', role: 'group', 'aria-label': t('activeFilters'), hidden: true });
        body = el('div', { class: 'ship-rank-body' });
        status = el('p', { class: 'ship-rank-status', role: 'status' }, statusText);
        if (state.tab === 'table') buildTableBar(bar);
        else if (state.tab === 'size') buildSizeBar(bar);
        else buildRankBar(bar);
        if (state.tab !== 'size') drawChips();
        mount.replaceChildren(bar, chipsRow, status, body);
        drawBody();
        if (focusKey) mount.querySelector(`[data-rk="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
    }

    // ── 바깥에서 부르는 것 (js/ships.js) ─────────────────────────────────────────
    function show(mountNode, hostAdapter, params) {
        mount = mountNode;
        host = hostAdapter;
        const previousTab = visible ? state.tab : '';
        applyParams(params);
        visible = true;
        mount.hidden = false;
        if (previousTab !== state.tab) setStatus('');
        if (!mineSubscribed && window.VOLT_JOURNEY?.context?.subscribe) {
            mineSubscribed = true;
            window.VOLT_JOURNEY.context.subscribe(() => { if (visible) (state.tab === 'size' ? draw : drawBody)(); });
        }
        draw();
        // 주소를 정리해 다시 적는다(모르는 값 · 기본값은 빠진다).
        writeHash();
    }
    function hide() {
        if (!visible) return;
        filterSheet?.close?.(false);
        columnSheet?.close?.(false);
        visible = false;
        if (mount) { mount.hidden = true; mount.replaceChildren(); }
        body = null;
    }
    // 언어가 바뀌었거나 함선 자료가 (다시) 왔을 때.
    function redraw() {
        if (!visible) return;
        if (drawnLang !== H.lang() || !body) draw();
        else drawBody();
    }
    // 함선 상세 창의 순위 표시: "화물 37위 / 220척" 링크 몇 개와 크기 비교 링크. 값이 없거나 0 인 기준은 그리지 않는다.
    function badges(node, hostAdapter, shipId) {
        if (!node || !hostAdapter) return;
        const previous = host;
        host = hostAdapter;
        try {
            const all = entries();
            const self = all.find((entry) => entry.id === shipId);
            const links = [];
            if (self?.game) {
                BADGE_STATS.forEach((id) => {
                    const stat = STAT_BY_ID.get(id);
                    if (isOutlier(stat, self)) return;
                    const ranked = rankList(all.filter((entry) => !isOutlier(stat, entry)).map((entry) => ({ id: entry.id, value: statValue(stat, entry) })), true);
                    const row = ranked.find((item) => item.id === shipId);
                    if (!row || !(row.value > 0)) return;
                    links.push(el('a', { class: 'v-chip', href: H.buildHash('ships', { tab: 'rank', stat: id === 'cargo' ? '' : id }), 'data-ship-rank-link': '' },
                        t('badge', { stat: statName(stat), rank: row.rank, total: ranked.length })));
                });
                if (dims(self)) links.push(el('a', { class: 'v-chip', href: H.buildHash('ships', { tab: 'size', ids: shipId }), 'data-ship-rank-link': '' }, t('badgeSize')));
            }
            node.setAttribute('role', 'group');
            node.setAttribute('aria-label', t('badgesAria'));
            node.replaceChildren(...links);
            node.hidden = links.length === 0;
        } finally { host = previous || hostAdapter; }
    }

    window.VOLT_SHIP_RANK = { show, hide, redraw, badges, rankList, csvText, niceScale, STATS: STATS.map((stat) => stat.id) };
})();
