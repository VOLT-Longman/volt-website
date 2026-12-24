/**
 * VOLT helper tools — shared helpers (window.VOLT_HELPER)
 *
 * 무역 경로 · 시세 · 순회 무역 · 임무 · 제작 청사진 · 채광 화면이 함께 쓰는 작은 도구 모음이다.
 * 화면별 파일(js/routes.js 등)은 이 파일을 고치지 않고 window.VOLT_HELPER만 쓴다.
 * 계약(마운트 요소, init 서명, 해시 형식, 파일 소유)은 docs/helper-tools.md 에 있다.
 *
 * 이 파일은 DOM을 createElement/textContent로만 만든다 (innerHTML 싱크 0).
 * 로드 순서: js/i18n.js 뒤, 화면별 파일 앞. navigation.js가 섹션 전환 때 onSectionShow를 부른다.
 */
(function () {
    'use strict';

    // 섹션 id → 마운트 요소 id, 화면 모듈 전역 이름, 탭 제목용 i18n 키.
    const SECTIONS = Object.freeze({
        hauling: { mount: 'hauling-app', global: 'VOLT_HAULING', titleKey: 'nav.hauling' },
        routes: { mount: 'routes-app', global: 'VOLT_ROUTES', titleKey: 'nav.routes', styles: ['routes'], needs: ['trade-engine', 'journey'] },
        market: { mount: 'market-app', global: 'VOLT_MARKET', titleKey: 'nav.market', styles: ['market'], needs: ['trade-engine'] },
        tours: { mount: 'tours-app', global: 'VOLT_TOURS', titleKey: 'nav.tours', styles: ['tours'], needs: ['trade-engine'] },
        missions: { mount: 'missions-app', global: 'VOLT_MISSIONS', titleKey: 'nav.missions', styles: ['missions'] },
        fabricator: { mount: 'fabricator-app', global: 'VOLT_FABRICATOR', titleKey: 'nav.fabricator', styles: ['fabricator'] },
        starmap: { mount: 'starmap-app', global: 'VOLT_STARMAP', titleKey: 'nav.starmap', styles: ['starmap'], needs: ['trade-engine'] },
    });
    // 해시 뒤에 ?key=value 를 붙일 수 있는 섹션 (기존 채광·운송 계약 포함).
    const HASH_SECTIONS = Object.freeze([...Object.keys(SECTIONS), 'mining']);
    // styles: 그 화면에서만 쓰는 css/ 아래 파일. 화면 파일과 함께 받고, 도착(load)한 뒤에 화면을 처음 그린다.
    // 도우미 도구가 아닌 탭 화면 중 처음 들어갈 때 파일을 받는 것: 섹션 id → 화면 모듈 전역 이름, js/ 아래 파일(적은 순서대로 실행).
    // 도우미 도구(SECTIONS)는 js/<섹션>.js 하나를 받는다. 받는 방법은 둘 다 loadTool 하나다 (docs/helper-tools.md 1.1).
    // needs: 이 화면 파일보다 먼저 받아 실행해야 하는 다른 항목(SHARED·TABS·SECTIONS 의 이름). loadTool 이 먼저 받는다.
    // mount 가 없는 탭(함선DB·무역플래너)은 본문이 index.html 에 있다. 받는 동안의 안내 자리는 main.js 가 만든다.
    const TABS = Object.freeze({
        ai: { global: 'VOLT_AI', files: ['volt-ai'], needs: ['journey'] },
        loadout: { global: 'VOLT_LOADOUT', files: ['loadout-calc', 'loadout-planner', 'loadout-layout', 'loadout'], mount: 'loadout-app', styles: ['loadout'], needs: ['ship-imagery', 'journey', 'loadout-account'] }, // wave2a:account-save (loadout-account: optional need)
        mining: { global: 'VOLT_MINING', files: ['mining'], mount: 'mining-app', styles: ['mining-extra'], needs: ['trade-engine', 'journey'] },
        gear: { global: 'VOLT_GEAR', files: ['gear'], mount: 'gear-app', styles: ['gear'] },
        links: { global: 'VOLT_LINKS', files: ['links'], mount: 'links-app', styles: ['links'] }, // wave1:links
        patch: { global: 'VOLT_PATCH', files: ['patch'], mount: 'patch-app', styles: ['patch'] }, // wave2a:patch-changes
        'fleet-ships': { global: 'VOLT_FLEET_SHIPS', files: ['fleet-ships'], mount: 'fleet-ships-app', styles: ['fleet-ships'], needs: ['fleet-core'] }, // wave2b:roster
        builds: { global: 'VOLT_BUILDS', files: ['builds'], mount: 'builds-app', styles: ['builds'] }, // wave2b:builds
        ships: { global: 'VOLT_SHIPS', files: ['ships'], needs: ['ship-imagery'] },
        'trade-planner': { global: 'VOLT_TRADE_PLANNER', files: ['uex', 'uex-panel', 'trade-planner'], needs: ['trade-engine', 'journey'] },
    });
    // 화면이 아닌 공용 파일. 여러 화면이 needs 로 함께 쓴다. optional: 받지 못해도 이것을 needs 로 적은 화면은 열린다
    // (함선 사진 목록이 없으면 사진 없이 그린다).
    const SHARED = Object.freeze({
        'trade-engine': { global: 'VOLT_TRADE_ENGINE', files: ['trade-engine'] },
        'ship-imagery': { global: 'VOLT_SHIP_IMAGERY', files: ['ship-imagery'], optional: true },
        // wave2a:account-save — 로드아웃 계정 저장. 받지 못해도 로드아웃 화면은 브라우저 저장만으로 열린다(optional).
        'loadout-account': { global: 'VOLT_LOADOUT_ACCOUNT', files: ['loadout-account'], optional: true },
        // "이어서 보기" 화면. 선택 상태(js/journey.js)는 첫 화면에 있고 같은 전역을 쓰므로, 화면 메서드(renderTrade)가 있어야 받은 것이다.
        journey: { global: 'VOLT_JOURNEY', files: ['journey-calc', 'journey-ui'], contract: 'renderTrade' },
        payout: { global: 'VOLT_PAYOUT', files: ['payout'], styles: ['payout'] }, // wave1:payout
        'cargo-fit': { global: 'VOLT_CARGO_FIT', files: ['cargo-fit'], styles: ['cargo-fit'] }, // wave1:cargo-fit
        'ship-rank': { global: 'VOLT_SHIP_RANK', files: ['ship-rank'], styles: ['ship-rank'] }, // wave1:ranking
        obtain: { global: 'VOLT_OBTAIN', files: ['obtain'], styles: ['obtain'] }, // wave1:obtain
        // wave2b:roster — 함대 보유 함선 공용 도구와 일정의 작전 배치(일정 설명을 펼칠 때 받는다).
        'fleet-core': { global: 'VOLT_FLEET_CORE', files: ['fleet-core'] },
        'event-deploy': { global: 'VOLT_EVENT_DEPLOY', files: ['event-deploy'], styles: ['fleet-ships'], needs: ['fleet-core'] },
    });

    // 소유자 결정(2026-11-19): 기본으로 3일 이내 가격 보고만 쓴다. 이용자가 바꿀 수 있고 나이는 항상 보여 준다.
    const DEFAULT_PRICE_AGE_DAYS = 3;
    const DAY_SECONDS = 86400;
    const UEX_BASE = '/api/uex';
    // The proxy can spend 5 s checking membership, 6 s waiting for a shared
    // update and 10 s waiting for UEX. Include those steps in the client budget.
    const UEX_TIMEOUT_MS = 25000;

    const TEXT = {
        ko: {
            unknownGame: '게임 자료에 없음',
            unknownUex: '보고 없음',
            soonTitle: '준비 중입니다',
            soonBody: '이 화면은 곧 열립니다.',
            moduleMissing: '화면을 불러오지 못했습니다.',
            ageNow: '방금',
            ageMin: '{n}분 전',
            ageHour: '{n}시간 전',
            ageDay: '{n}일 전',
            ageUnknown: '보고 시각 모름',
            durSec: '{n}초',
            durMin: '{n}분',
            durHour: '{n}시간',



            sourceUex: '가격·재고: UEX 이용자 보고',
            sourceUexAt: '{age} 받아 옴',
            sourceStale: 'UEX 연결이 안 되어 이전에 받아 둔 자료를 보여 줍니다',
            // wave1:patch-status
            stampPatch: '게임 자료 기준: {patch} (빌드 {build})', stampDate: '{date} 추출',
            stampBuild: '게임 자료 기준: 빌드 {version} (패치 이름 미정)', // wave2a:patch-changes — 이름이 없으면 전체 빌드 번호
            statusName: 'RSI 서버', statusOperational: '정상', statusPartial: '일부 장애', statusMaintenance: '점검·공지 있음', statusMajor: '장애',
            statusUnknown: '상태 확인 못 함', statusChecking: '상태 확인 중', statusAt: '{time} 확인', statusOpens: '공식 상태 페이지 열기 (새 탭)',
            errLogin: '가격을 보려면 로그인이 필요합니다.',
            errMember: '가격은 커뮤니티 멤버만 볼 수 있습니다.',
            errTimeout: '가격 서버의 응답이 늦습니다. 잠시 뒤 다시 시도해 주세요.',
            errUnavailable: '지금 UEX 가격을 받아 올 수 없습니다. 잠시 뒤 다시 시도해 주세요.',
            errInvalid: '받아 온 가격 자료를 읽을 수 없습니다.',
            errNetwork: '가격을 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.',
            errData: '게임 자료를 불러오지 못했습니다. 다시 시도해 주세요.',
            copied: '주소를 복사했습니다.',
            copyFailed: '주소를 복사하지 못했습니다. 주소창에서 직접 복사해 주세요.',
            moneyBad: '읽을 수 없는 값입니다. 숫자나 500k, 2m, 200만처럼 적어 주세요. 저장된 값은 바꾸지 않았습니다.',
            chipAny: '상관없음',
            chipInclude: '포함',
            chipExclude: '제외',
        },
        en: {
            unknownGame: 'Not in the game files',
            unknownUex: 'Not reported',
            soonTitle: 'Coming soon',
            soonBody: 'This screen will open shortly.',
            moduleMissing: 'This screen could not be loaded.',
            ageNow: 'just now',
            ageMin: '{n} min ago',
            ageHour: '{n} h ago',
            ageDay: '{n} d ago',
            ageUnknown: 'report time unknown',
            durSec: '{n} s',
            durMin: '{n} min',
            durHour: '{n} h',



            sourceUex: 'Prices and stock: UEX player reports',
            sourceUexAt: 'fetched {age}',
            sourceStale: 'UEX could not be reached, showing the copy fetched earlier',
            // wave1:patch-status
            stampPatch: 'Game data: {patch} (build {build})', stampDate: 'extracted {date}',
            stampBuild: 'Game data: build {version} (patch name not announced)', // wave2a:patch-changes
            statusName: 'RSI servers', statusOperational: 'Operational', statusPartial: 'Partial outage', statusMaintenance: 'Maintenance or notice', statusMajor: 'Major outage',
            statusUnknown: 'Could not check', statusChecking: 'Checking', statusAt: 'checked {time}', statusOpens: 'opens the official status page in a new tab',
            errLogin: 'Log in to see prices.',
            errMember: 'Prices are available to community members only.',
            errTimeout: 'The price server is slow to answer. Please try again shortly.',
            errUnavailable: 'UEX prices cannot be fetched right now. Please try again shortly.',
            errInvalid: 'The price data received could not be read.',
            errNetwork: 'Prices could not be loaded. Check your connection and try again.',
            errData: 'Game data could not be loaded. Please try again.',
            copied: 'Link copied.',
            copyFailed: 'The link could not be copied. Please copy it from the address bar.',
            moneyBad: 'That value could not be read. Use a number, or shorthand like 500k or 2m. The saved value was not changed.',
            chipAny: 'Any',
            chipInclude: 'Include',
            chipExclude: 'Exclude',
        },
    };

    // ── 저장소 · 시간 제한 (막힌 브라우저 대비) ────────────────────────────
    // 사이트 데이터를 막은 브라우저는 window.localStorage 를 읽기만 해도 SecurityError 를 던진다.
    // safeStorage.local / .session 은 예외를 던지지 않고, 실패하면 이 탭의 메모리에만 보관한다.
    function createSafeStorage(kind) {
        const memory = new Map();
        const native = () => window[kind]; // getter 자체가 throw 할 수 있으므로 매번 try 안에서 읽는다.
        return Object.freeze({
            getItem(key) {
                const name = String(key);
                try {
                    const value = native().getItem(name);
                    return value === null && memory.has(name) ? memory.get(name) : value;
                } catch (_error) {
                    return memory.has(name) ? memory.get(name) : null;
                }
            },
            setItem(key, value) {
                const name = String(key);
                try {
                    native().setItem(name, String(value));
                    memory.delete(name);
                    return true;
                } catch (_error) {
                    memory.set(name, String(value));
                    return false;
                }
            },
            removeItem(key) {
                const name = String(key);
                memory.delete(name);
                try { native().removeItem(name); } catch (_error) { /* memory copy already removed */ }
            },
        });
    }
    const safeStorage = Object.freeze({ local: createSafeStorage('localStorage'), session: createSafeStorage('sessionStorage') });

    // AbortSignal.timeout 이 없는 브라우저(iOS 15.0~15.3 등)용 대체.
    function timeoutSignal(ms) {
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
        const controller = new AbortController();
        window.setTimeout(() => controller.abort(), ms);
        return controller.signal;
    }

    // ── 언어 · 문구 ─────────────────────────────────────────────────────────
    function lang() {
        return window.VOLT_I18N?.getLang?.() === 'en' ? 'en' : 'ko';
    }

    function fill(template, vars) {
        return String(template).replace(/\{(\w+)\}/g, (_, key) => (vars && vars[key] !== undefined ? String(vars[key]) : ''));
    }

    // text('ageMin', { n: 3 }) — 이 파일의 공용 문구.
    function text(key, vars) {
        const table = TEXT[lang()];
        return fill(table[key] ?? TEXT.ko[key] ?? key, vars);
    }

    // 화면별 TEXT{ko,en} 표에서 문구를 꺼내는 함수를 만든다: const t = H.translator(TEXT); t('title', {n: 1})
    function translator(table) {
        return (key, vars) => fill(table?.[lang()]?.[key] ?? table?.ko?.[key] ?? key, vars);
    }

    // 자료의 이름 {en, ko?}: 한국어 화면에서 ko가 있으면 ko, 없으면 en (한글 패치 이름을 그대로 쓴다).
    function name(value) {
        if (value === null || value === undefined) return '';
        if (typeof value === 'string') return value;
        return (lang() === 'ko' && value.ko) || value.en || value.ko || '';
    }

    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    }

    // ── 숫자 · 가격 · 시간 ─────────────────────────────────────────────────
    function isKnown(value) {
        return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    }

    // 모르는 값은 0이 아니라 "게임 자료에 없음"(game) 또는 "보고 없음"(uex)으로 보여 준다.
    function unknown(kind) {
        return text(kind === 'uex' ? 'unknownUex' : 'unknownGame');
    }

    function locale() {
        return lang() === 'en' ? 'en-US' : 'ko-KR';
    }

    // num(1234.5, { digits: 1 }) → "1,234.5". 모르는 값이면 unknown(options.unknown).
    function num(value, options = {}) {
        if (!isKnown(value)) return unknown(options.unknown);
        const digits = Number.isInteger(options.digits) ? options.digits : 0;
        return Number(value).toLocaleString(locale(), { minimumFractionDigits: options.fixed ? digits : 0, maximumFractionDigits: digits });
    }

    // 숫자와 단위(SCU · aUEC)는 줄바꿈으로 갈라지지 않게 줄바꿈 없는 공백(U+00A0)으로 잇는다.
    // unit('184 SCU · 12,500 aUEC') 는 이미 만든 문장 안의 "숫자 + 공백 + 단위"를 같은 공백으로 바꾼다.
    const NBSP = ' ';
    function unit(textValue) {
        return String(textValue ?? '').replace(/(\d) (?=(?:SCU|aUEC)(?![A-Za-z]))/g, (_match, digit) => digit + NBSP);
    }

    // price(12500) → "12,500 aUEC". { compact: true } → "1.3만 aUEC" / "12.5K aUEC". { unit: false } → 숫자만.
    function price(value, options = {}) {
        if (!isKnown(value)) return unknown(options.unknown || 'uex');
        const amount = Number(value);
        const body = options.compact
            ? amount.toLocaleString(locale(), { notation: 'compact', maximumFractionDigits: 1 })
            : amount.toLocaleString(locale(), { maximumFractionDigits: Number.isInteger(options.digits) ? options.digits : 0 });
        return options.unit === false ? body : `${body}${NBSP}aUEC`;
    }

    function scu(value, options = {}) {
        if (!isKnown(value)) return unknown(options.unknown);
        return `${num(value, { digits: Number.isInteger(options.digits) ? options.digits : 0 })}${NBSP}SCU`;
    }

    function percent(value, options = {}) {
        if (!isKnown(value)) return unknown(options.unknown);
        return `${num(value, { digits: Number.isInteger(options.digits) ? options.digits : 0 })}%`;
    }

    // 보고 시각(유닉스 초) → 지금부터 몇 초 전인지. 모르거나 미래면 null.
    function ageSeconds(atSeconds, nowMs) {
        if (!isKnown(atSeconds) || Number(atSeconds) <= 0) return null;
        const seconds = Math.floor((Number.isFinite(nowMs) ? nowMs : Date.now()) / 1000 - Number(atSeconds));
        return seconds >= 0 ? seconds : null;
    }

    // age(at) → "3시간 전" / "3 h ago". 모르면 "보고 시각 모름".
    function age(atSeconds, nowMs) {
        const seconds = ageSeconds(atSeconds, nowMs);
        if (seconds === null) return text('ageUnknown');
        if (seconds < 60) return text('ageNow');
        if (seconds < 3600) return text('ageMin', { n: Math.floor(seconds / 60) });
        if (seconds < DAY_SECONDS) return text('ageHour', { n: Math.floor(seconds / 3600) });
        return text('ageDay', { n: Math.floor(seconds / DAY_SECONDS) });
    }

    // 가격 보고가 기준(일) 안인지: 'ok' | 'old' | 'unknown'. 기준을 안 주면 3일.
    function ageLevel(atSeconds, maxAgeDays, nowMs) {
        const seconds = ageSeconds(atSeconds, nowMs);
        if (seconds === null) return 'unknown';
        const limit = isKnown(maxAgeDays) && Number(maxAgeDays) > 0 ? Number(maxAgeDays) : DEFAULT_PRICE_AGE_DAYS;
        return seconds <= limit * DAY_SECONDS ? 'ok' : 'old';
    }

    // duration(4830) → "1시간 20분" / "1 h 20 min". 1분 미만은 초로.
    function duration(seconds, options = {}) {
        if (!isKnown(seconds) || Number(seconds) < 0) return unknown(options.unknown);
        const total = Math.round(Number(seconds));
        if (total < 60) return text('durSec', { n: total });
        const hours = Math.floor(total / 3600);
        const minutes = Math.round((total - hours * 3600) / 60);
        if (!hours) return text('durMin', { n: minutes });
        return minutes ? `${text('durHour', { n: hours })} ${text('durMin', { n: minutes })}` : text('durHour', { n: hours });
    }

    function sourceLine(uexMeta) {
        const parts = [];
        if (uexMeta) {
            parts.push(text('sourceUex'));
            const fetched = Date.parse(uexMeta.fetchedAt || '');
            if (Number.isFinite(fetched) && fetched <= Date.now() + 60000) {
                // A freshly fetched response can be a few seconds ahead of the browser clock.
                const ageLabel = age(Math.min(fetched, Date.now()) / 1000);
                parts.push(text('sourceUexAt', { age: ageLabel }));
            }
            if (uexMeta.stale) parts.push(text('sourceStale'));
        }
        return parts.join(' · ');
    }

    // wave1:patch-status ── 게임 자료 기준 줄 ──────────────────────────────────
    // 자료 파일의 gameVersion(빌드 문자열)을 data/build-info.json 한 곳에서 공개 패치 이름으로 바꿔 보여 준다.
    //   dataStamp(자료)      → <p class="v-data-stamp"> 요소 (DOM 으로 그리는 화면)
    //   dataStampHtml(자료)  → 같은 줄의 HTML 글 (글 한 덩어리로 그리는 화면)
    // 자료 = { gameVersion, builtAt } 가 있는 객체(자료 파일 그대로, 또는 그 header/meta). gameVersion 이 없으면 아무것도 그리지 않는다.
    // 표가 아직 안 왔거나 그 빌드가 표에 없거나 confirmed 가 아니면 빌드 번호만 보여 준다(이름을 짐작하지 않는다).
    // 표가 오면, 그리고 언어가 바뀌면 화면에 있는 모든 줄을 다시 채운다. 첫 화면에서는 표를 받지 않는다.
    let buildInfo = null;
    let buildInfoAsked = false;
    function kstParts(ms) {
        const date = new Date(ms + 9 * 3600000);
        const two = (value) => String(value).padStart(2, '0');
        return { year: date.getUTCFullYear(), month: two(date.getUTCMonth() + 1), day: two(date.getUTCDate()), hour: two(date.getUTCHours()), minute: two(date.getUTCMinutes()) };
    }
    function stampHeader(source) {
        const top = source && typeof source === 'object' ? source : {};
        const inner = top.header || top.meta || {};
        const gameVersion = String(top.gameVersion || inner.gameVersion || '');
        const builtAt = String(top.builtAt || inner.builtAt || '');
        return { gameVersion: /^[\w.-]{1,40}$/.test(gameVersion) ? gameVersion : '', builtAt: /^[\w.:+-]{1,40}$/.test(builtAt) ? builtAt : '' };
    }
    function dataStampText(source) {
        const { gameVersion, builtAt } = stampHeader(source);
        if (!gameVersion) return '';
        const row = buildInfo?.builds?.[gameVersion];
        const build = String(row?.build || gameVersion.split('.').pop());
        const patch = row?.confirmed === true && typeof row.patch === 'string' && row.patch ? row.patch : '';
        // wave2a:patch-changes — 이름이 없으면 끝 번호(58746)만이 아니라 전체 빌드(4.10.201.48085)를 적어 어느 패치인지 알아볼 수 있게 한다.
        const parts = [text(patch ? 'stampPatch' : 'stampBuild', { patch, build, version: gameVersion })];
        const built = Date.parse(builtAt);
        if (Number.isFinite(built)) {
            // 추출 날짜는 한국 시간 날짜로 적는다.
            const at = kstParts(built);
            parts.push(text('stampDate', { date: lang() === 'en' ? `${at.year}-${at.month}-${at.day}` : `${at.year}.${at.month}.${at.day}` }));
        }
        return parts.join(' · ');
    }
    function refreshDataStamps() {
        document.querySelectorAll('.v-data-stamp[data-game-version]').forEach((node) => {
            const line = dataStampText({ gameVersion: node.dataset.gameVersion, builtAt: node.dataset.builtAt });
            if (node.textContent !== line) node.textContent = line;
        });
    }
    function askBuildInfo() {
        if (buildInfoAsked) return;
        buildInfoAsked = true;
        loadJson('/data/build-info.json').then((info) => {
            buildInfo = info && typeof info === 'object' ? info : null;
            refreshDataStamps();
        }).catch(() => { buildInfoAsked = false; });
    }
    function dataStamp(source) {
        const header = stampHeader(source);
        if (!header.gameVersion) return null;
        askBuildInfo();
        return el('p', { class: 'v-data-stamp', 'data-game-version': header.gameVersion, 'data-built-at': header.builtAt || null }, dataStampText(header));
    }
    // inline: 이미 있는 문단(<p>) 안의 첫 줄로 넣을 때 <span> 으로 만든다(한 줄을 차지하는 것은 같다).
    function dataStampHtml(source, options = {}) {
        const header = stampHeader(source);
        if (!header.gameVersion) return '';
        askBuildInfo();
        if (options.inline) return `<span class="v-data-stamp" data-game-version="${esc(header.gameVersion)}"${header.builtAt ? ` data-built-at="${esc(header.builtAt)}"` : ''}>${esc(dataStampText(header))}</span>`;
        return `<p class="v-data-stamp" data-game-version="${esc(header.gameVersion)}"${header.builtAt ? ` data-built-at="${esc(header.builtAt)}"` : ''}>${esc(dataStampText(header))}</p>`;
    }

    // wave1:patch-status ── RSI 서버 상태 칩 ───────────────────────────────────
    // index.html 의 [data-status-chip] 자리마다 공식 상태 페이지로 가는 링크 하나를 만든다.
    // 상태는 /api/status (functions/api/status.js, 엣지에서 5분 보관)에서 페이지를 다 받은 뒤 한 번 가져온다.
    // 상태는 색만이 아니라 낱말로 적는다. RSI 가 쓴 제목·본문은 화면에 옮기지 않고, 풀리지 않은 공지가 있으면 링크만 그 공지로 잇는다.
    const STATUS_PAGE = 'https://status.robertsspaceindustries.com/';
    const STATUS_WORDS = Object.freeze({ operational: 'statusOperational', partial: 'statusPartial', maintenance: 'statusMaintenance', major: 'statusMajor', unknown: 'statusUnknown', checking: 'statusChecking' });
    const STATUS_RECHECK_MS = 5 * 60 * 1000;
    let statusData = null;
    let statusAskedAt = 0;
    function statusView() {
        const state = !statusData ? 'checking' : (STATUS_WORDS[statusData.state] && statusData.state !== 'checking' ? statusData.state : 'unknown');
        const checked = state === 'unknown' || state === 'checking' ? NaN : Date.parse(statusData.checkedAt || '');
        let time = '';
        if (Number.isFinite(checked)) {
            const at = kstParts(checked);
            time = text('statusAt', { time: `${at.month}.${at.day} ${at.hour}:${at.minute} KST` });
        }
        const link = String(statusData?.incident?.link || '');
        return { state, word: text(STATUS_WORDS[state]), time, href: link.startsWith(STATUS_PAGE) && !/[\s<>"']/.test(link) ? link : STATUS_PAGE };
    }
    function renderStatusChips() {
        const holders = document.querySelectorAll('[data-status-chip]');
        if (!holders.length) return;
        const view = statusView();
        holders.forEach((holder) => {
            let chip = holder.querySelector('a.v-status-chip');
            if (!chip) {
                chip = el('a', { class: 'v-status-chip', target: '_blank', rel: 'noopener noreferrer' },
                    el('span', { class: 'v-status-pill' },
                        el('span', { class: 'v-status-dot', 'aria-hidden': 'true' }),
                        el('span', { class: 'v-status-name' }), ' ',
                        el('span', { class: 'v-status-state' }), ' ',
                        el('span', { class: 'v-status-time' })),
                    el('span', { class: 'v-status-opens visually-hidden' }));
                holder.replaceChildren(chip);
            }
            chip.href = view.href;
            chip.dataset.state = view.state;
            chip.querySelector('.v-status-name').textContent = text('statusName');
            chip.querySelector('.v-status-state').textContent = view.word;
            const time = chip.querySelector('.v-status-time');
            time.textContent = view.time;
            time.hidden = !view.time;
            // 좁은 화면에서는 시각을 눈에만 감춘다(읽어 주는 이름에는 남는다). 새 탭으로 열린다는 말은 읽어 주는 글로만 붙인다.
            chip.querySelector('.v-status-opens').textContent = ` — ${text('statusOpens')}`;
        });
    }
    async function askStatus() {
        statusAskedAt = Date.now();
        try {
            const response = await fetch('/api/status', { headers: { Accept: 'application/json' }, signal: timeoutSignal(8000) });
            if (!response.ok) throw new Error(`Status ${response.status}`);
            const body = await response.json();
            statusData = body && typeof body === 'object' ? body : { state: 'unknown' };
        } catch (_error) {
            // 앞서 받은 상태가 있으면 그대로 둔다(확인 시각이 함께 보인다). 없으면 "확인 못 함".
            if (!statusData) statusData = { state: 'unknown' };
        }
        renderStatusChips();
    }
    function startStatusChips() {
        renderStatusChips();
        if (!document.querySelector('[data-status-chip]')) return;
        const idle = typeof window.requestIdleCallback === 'function' ? (run) => window.requestIdleCallback(run, { timeout: 4000 }) : (run) => window.setTimeout(run, 1200);
        const begin = () => idle(() => { askStatus(); });
        if (document.readyState === 'complete') begin();
        else window.addEventListener('load', begin, { once: true });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && statusAskedAt && Date.now() - statusAskedAt > STATUS_RECHECK_MS) askStatus();
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startStatusChips, { once: true });
    else startStatusChips();
    window.VOLT_I18N?.onChange?.(() => { refreshDataStamps(); renderStatusChips(); });
    // /wave1:patch-status

    // ── 포함/제외 칩 상태 ───────────────────────────────────────────────────
    // 칩 하나는 세 상태를 돈다: 상관없음 → 포함 → 제외 → 상관없음.
    //   const chips = H.chips('sys=stanton,-pyro'.split('=')[1]);
    //   chips.cycle('nyx'); chips.get('pyro') === 'exclude'; chips.test(['stanton']) === true; chips.encode()
    function chips(initial) {
        const include = new Set();
        const exclude = new Set();

        function set(id, state) {
            const key = String(id);
            include.delete(key);
            exclude.delete(key);
            if (state === 'include') include.add(key);
            if (state === 'exclude') exclude.add(key);
        }
        function get(id) {
            const key = String(id);
            if (include.has(key)) return 'include';
            return exclude.has(key) ? 'exclude' : 'any';
        }
        function cycle(id) {
            const next = { any: 'include', include: 'exclude', exclude: 'any' }[get(id)];
            set(id, next);
            return next;
        }
        function clear() {
            include.clear();
            exclude.clear();
        }
        // 항목이 가진 값 목록으로 판정: 제외 값이 하나라도 있으면 탈락, 포함 값이 정해져 있으면 그중 하나는 있어야 통과.
        function test(values) {
            const list = (Array.isArray(values) ? values : [values]).filter((value) => value !== null && value !== undefined).map(String);
            if (list.some((value) => exclude.has(value))) return false;
            return include.size === 0 || list.some((value) => include.has(value));
        }
        // 해시 값: 포함은 그대로, 제외는 앞에 '-'. 예: "stanton,-pyro". 값에는 쉼표를 쓸 수 없다.
        function encode() {
            return [...[...include].sort(), ...[...exclude].sort().map((id) => `-${id}`)].join(',');
        }
        function decode(value) {
            clear();
            String(value || '').split(',').map((part) => part.trim()).filter(Boolean).forEach((part) => {
                if (part.startsWith('-')) set(part.slice(1), 'exclude');
                else set(part, 'include');
            });
        }
        function label(state) {
            return text({ include: 'chipInclude', exclude: 'chipExclude' }[state] || 'chipAny');
        }

        if (typeof initial === 'string') decode(initial);
        return {
            get, set, cycle, clear, test, encode, decode, label,
            isEmpty: () => include.size === 0 && exclude.size === 0,
            included: () => [...include].sort(),
            excluded: () => [...exclude].sort(),
        };
    }

    // ── 공유 주소(해시) ─────────────────────────────────────────────────────
    // 형식: #<section>?<key>=<value>&...  (URLSearchParams 인코딩). 섹션별 키는 docs/helper-tools.md.
    function parseHash(hash) {
        const raw = String(hash ?? window.location.hash).replace(/^#/, '');
        const cut = raw.indexOf('?');
        const section = cut < 0 ? raw : raw.slice(0, cut);
        const params = {};
        if (cut >= 0) new URLSearchParams(raw.slice(cut + 1)).forEach((value, key) => { params[key] = value; });
        if (section === 'routes' && ['tour', 'mix'].includes(params.tab)) return { section: 'tours', params };
        if (section === 'missions' && params.tab === 'hauling') return { section: 'hauling', params };
        return { section, params };
    }

    function buildHash(section, params) {
        if (section === 'tours') { section = 'routes'; params = { ...params, tab: params?.tab === 'mix' ? 'mix' : 'tour' }; }
        if (section === 'hauling') { section = 'missions'; params = { ...params, tab: 'hauling' }; }
        const query = new URLSearchParams();
        Object.keys(params || {}).sort().forEach((key) => {
            const value = params[key];
            if (value === null || value === undefined || value === '' || value === false) return;
            query.set(key, String(value));
        });
        const tail = query.toString();
        return `#${section}${tail ? `?${tail}` : ''}`;
    }

    // 지금 주소가 이 섹션일 때만 값을 돌려준다. 다른 섹션이면 빈 객체.
    function readHash(section) {
        const parsed = parseHash();
        return parsed.section === section ? parsed.params : {};
    }

    // 화면 상태를 주소에 적는다. 기본은 뒤로 가기 기록을 늘리지 않는다(replace).
    // 섹션 전환은 하지 않는다 — 다른 섹션으로 보낼 때는 H.go(section, params)를 쓴다.
    function writeHash(section, params, options = {}) {
        const hash = buildHash(section, params);
        delivered.set(section, JSON.stringify(Object.entries(parseHash(hash).params).sort()));
        if (window.location.hash === hash) return hash;
        // detail: 목록에서 상세를 열며 쌓은 기록이라는 표시. 같은 기록 안에서 주소만 고칠 때(replace)는 표시를 그대로 둔다.
        const kept = !options.push && history.state?.section === section && history.state.detail ? { detail: true } : {};
        const state = { section, ...(options.push && options.detail ? { detail: true } : {}), ...kept };
        if (options.push) history.pushState(state, '', hash);
        else history.replaceState(state, '', hash);
        return hash;
    }

    // 상세의 "닫기 · 목록으로" 단추: 목록에서 연 상세(writeHash 의 push + detail 로 쌓은 기록)면 브라우저 '뒤로'와 같게 되돌리고
    // true 를 돌려준다(onRoute 가 목록을 그린다). 주소로 바로 들어온 상세면 false — 부른 쪽이 기록을 쌓지 않고 주소를 바꾼다(replace).
    // 어느 쪽이든 열고 닫기를 되풀이해도 기록이 겹치지 않고, 닫은 뒤의 '뒤로'가 상세를 다시 열지 않는다.
    function closeDetail(section) {
        if (history.state?.section !== section || !history.state.detail || parseHash().section !== section) return false;
        history.back();
        return true;
    }

    function shareUrl(section, params) {
        return `${window.location.origin}${window.location.pathname}${buildHash(section, params)}`;
    }

    // 주소를 클립보드에 복사한다. 성공 여부(boolean)를 돌려주고, 안내 문구는 H.text('copied'|'copyFailed').
    async function copyShareUrl(section, params) {
        try {
            await navigator.clipboard.writeText(shareUrl(section, params));
            return true;
        } catch (_error) {
            return false;
        }
    }

    // 다른 도구 화면으로 이동(값 전달 포함). 예: H.go('market', { c: '12' })
    function go(section, params) {
        const hash = buildHash(section, params);
        if (window.location.hash === hash) {
            onSectionShow(section, params || {});
            return;
        }
        window.location.hash = hash; // hashchange → main.js 라우터 → navigation.showSection → onSectionShow
    }

    // ── 자료 불러오기 ───────────────────────────────────────────────────────
    function makeError(type, message, status) {
        const error = new Error(message);
        error.helperType = type; // login | member | timeout | unavailable | invalid | network | data
        if (status) error.status = status;
        return error;
    }

    function errorType(error) {
        return error?.helperType || 'network';
    }

    // 이용자에게 보여 줄 실패 문구 (화면 언어).
    function errorText(error) {
        const key = { login: 'errLogin', member: 'errMember', timeout: 'errTimeout', unavailable: 'errUnavailable', invalid: 'errInvalid', data: 'errData' }[errorType(error)];
        return text(key || 'errNetwork');
    }

    // index.html이 붙인 캐시 버전(?v=YYYYMMDD-NN). /data 는 immutable로 캐시되므로 주소에 이 값을 붙여야 새 자료를 받는다.
    const CACHE_VERSION = (() => {
        try {
            return new URL(document.currentScript.src).searchParams.get('v') || '';
        } catch (_error) {
            return '';
        }
    })();

    // A short interruption can affect several reads at once when a tool opens.
    // Retry a GET once. A role denial or a server-requested cooldown is final.
    async function fetchHelperData(url, options) {
        const response = await fetch(url, options);
        if (![502, 503, 504].includes(response.status) || response.headers.has('Retry-After')) return response;
        await new Promise(resolve => setTimeout(resolve, 600));
        return fetch(url, options);
    }

    const jsonCache = new Map();

    // loadJson('/data/trade/cargo.json') → Promise<object>. 같은 파일은 한 번만 받는다. 실패하면 다음 호출에서 다시 시도한다.
    function loadJson(path) {
        if (typeof path !== 'string' || !/^\/data\/[\w./-]+\.json$/.test(path) || path.includes('..')) {
            return Promise.reject(makeError('data', `Not a data file: ${path}`));
        }
        if (jsonCache.has(path)) return jsonCache.get(path);
        const url = CACHE_VERSION ? `${path}?v=${encodeURIComponent(CACHE_VERSION)}` : path;
        const pending = (async () => {
            let response;
            try {
                response = await fetchHelperData(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
            } catch (_error) {
                throw makeError('data', `Data network error: ${path}`);
            }
            if (response.status === 401) throw makeError('login', `Data 401: ${path}`, 401);
            if (response.status === 403) throw makeError('member', `Data 403: ${path}`, 403);
            if (!response.ok) throw makeError('data', `Data ${response.status}: ${path}`, response.status);
            try {
                return await response.json();
            } catch (_error) {
                throw makeError('data', `Data JSON parse failed: ${path}`);
            }
        })();
        jsonCache.set(path, pending);
        pending.catch(() => { jsonCache.delete(path); });
        return pending;
    }

    const uexCache = new Map();
    const uexPending = new Map();

    // uex('market') → Promise<{ data, meta, stale, receivedAt }>
    //   path: '/api/uex/' 뒤 부분. 예: 'market', 'terminals', 'refineries', 'vehicle-prices',
    //         'price-history?terminal=12&commodity=34', 'commodities'
    //   options.ttlMs(기본 10분) 동안 같은 응답을 다시 쓴다. options.refresh: 캐시를 건너뛰고 ?refresh=1 을 붙인다.
    //   실패하면 helperType이 붙은 Error로 거절된다: login(401) · member(403) · timeout · unavailable(503) · invalid(502/형식) · network
    //   게임 자료 화면은 가격이 실패해도 계속 보여야 한다 — 이 실패는 가격 자리만 비우는 데 쓴다.
    async function uex(path, options = {}) {
        const key = String(path || '').replace(/^\/+/, '');
        if (!/^[a-z][a-z0-9/-]*(\?[\w=&.-]*)?$/i.test(key) || key.includes('..')) throw makeError('invalid', `Bad UEX path: ${path}`);
        const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : 10 * 60 * 1000;
        const cached = uexCache.get(key);
        if (!options.refresh && cached && Date.now() - cached.receivedAt < ttlMs) return cached;
        if (!options.refresh && uexPending.has(key)) return uexPending.get(key);

        const pending = (async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), Number.isFinite(options.timeoutMs) ? options.timeoutMs : UEX_TIMEOUT_MS);
            let response;
            try {
                const url = `${UEX_BASE}/${key}${options.refresh ? `${key.includes('?') ? '&' : '?'}refresh=1` : ''}`;
                response = await fetchHelperData(url, { headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
            } catch (error) {
                throw makeError(error?.name === 'AbortError' ? 'timeout' : 'network', `UEX ${error?.name === 'AbortError' ? 'timeout' : 'network error'}: ${key}`);
            } finally {
                clearTimeout(timer);
            }
            if (response.status === 401) throw makeError('login', 'UEX 401', 401);
            if (response.status === 403) throw makeError('member', 'UEX 403', 403);
            if (response.status === 502) throw makeError('invalid', 'UEX 502', 502);
            if (response.status === 503 || response.status === 429) throw makeError('unavailable', `UEX ${response.status}`, response.status);
            if (!response.ok) throw makeError('network', `UEX ${response.status}`, response.status);
            let payload;
            try {
                payload = await response.json();
            } catch (_error) {
                throw makeError('invalid', `UEX JSON parse failed: ${key}`);
            }
            if (!payload || payload.status !== 'ok' || payload.data === null || typeof payload.data !== 'object') {
                throw makeError('invalid', `Invalid UEX payload: ${key}`);
            }
            const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};
            const result = { data: payload.data, meta, stale: meta.stale === true, receivedAt: Date.now() };
            uexCache.set(key, result);
            return result;
        })();
        uexPending.set(key, pending);
        try {
            return await pending;
        } finally {
            if (uexPending.get(key) === pending) uexPending.delete(key);
        }
    }

    // ── DOM 도우미 (innerHTML 없이) ────────────────────────────────────────
    // el('p', { class: 'x', 'data-id': 3 }, '글자', childNode)
    function el(tag, attrs, ...children) {
        const node = document.createElement(tag);
        Object.entries(attrs || {}).forEach(([key, value]) => {
            if (value === null || value === undefined || value === false) return;
            if (key === 'class') node.className = String(value);
            else if (key === 'text') node.textContent = String(value);
            else node.setAttribute(key, value === true ? '' : String(value));
        });
        children.flat().forEach((child) => {
            if (child === null || child === undefined || child === false) return;
            node.append(child instanceof Node ? child : document.createTextNode(String(child)));
        });
        return node;
    }

    // 자리 표시 화면. 화면 파일이 완성되면 더는 부르지 않는다.
    function comingSoon(mount, section) {
        if (!mount) return;
        const title = SECTIONS[section] ? window.VOLT_I18N?.t?.(SECTIONS[section].titleKey) : '';
        mount.replaceChildren(el('div', { class: 'helper-soon', 'data-helper-soon': section || '' },
            el('strong', { class: 'helper-soon-title' }, title ? `${title} — ${text('soonTitle')}` : text('soonTitle')),
            el('p', { class: 'helper-soon-body' }, text('soonBody'))));
    }

    // ── 섹션 연결 (navigation.js가 부른다) ─────────────────────────────────
    const started = new Set();
    const delivered = new Map(); // 섹션 → 마지막으로 화면 모듈에 넘긴 주소 값
    let languageHooked = false;

    function toolEntry(section) {
        if (Object.hasOwn(SECTIONS, section)) return { global: SECTIONS[section].global, files: [section], styles: SECTIONS[section].styles, needs: SECTIONS[section].needs, contract: 'init' };
        if (Object.hasOwn(TABS, section)) return TABS[section];
        return Object.hasOwn(SHARED, section) ? SHARED[section] : null;
    }

    // 화면 모듈. 아직 받지 않았으면 null. 도우미 도구는 init 이 있어야 받은 것이다
    // (성계지도는 첫 화면의 js/starmap-links.js 가 같은 전역에 링크 API 만 먼저 둔다). 다른 항목은 contract 를 적은 것만 확인한다.
    function moduleOf(section) {
        const entry = toolEntry(section);
        const module = entry ? window[entry.global] : null;
        if (!module) return null;
        return entry.contract && typeof module[entry.contract] !== 'function' ? null : module;
    }

    const assetUrl = (file) => '/js/' + file + '.js?v=' + encodeURIComponent(CACHE_VERSION);
    const loadedFiles = new Set();
    const runningFiles = new Map();
    // 파일 하나를 실행한다. 실패한 파일은 다음 시도에서 다시 받는다. 성공한 파일은 다시 실행하지 않는다
    // (화면 파일은 실행될 때 document 리스너를 다는 것이 있어 두 번 실행하면 안 된다). 받는 중인 파일은 그 요청을 함께 기다린다.
    function runScript(file) {
        if (loadedFiles.has(file)) return Promise.resolve();
        if (runningFiles.has(file)) return runningFiles.get(file);
        const running = new Promise((resolve, reject) => {
            const script = el('script', { src: assetUrl(file) });
            script.onload = () => { loadedFiles.add(file); script.remove(); resolve(); };
            script.onerror = () => { script.remove(); reject(new Error('Tool unavailable')); };
            document.head.append(script);
        }).finally(() => { runningFiles.delete(file); });
        runningFiles.set(file, running);
        return running;
    }

    // 화면 CSS. 예전에 규칙이 있던 순서 그대로 <head> 안 자리에 넣어 규칙 적용 순서를 지킨다.
    // 'motion' 은 index.html 에 있는 css/motion.css 의 자리다: 그 앞의 loadout · gear 는 css/styles.css 에서 떼어 낸 파일이라
    // styles.css 와 motion.css 사이에, 그 뒤의 파일은 예전 index.html 순서대로 motion.css 뒤에 넣는다.
    // CSP(style-src 'self')라 <link onload=…> 속성은 쓰지 않고 요소의 load 이벤트를 기다린다.
    const STYLE_ORDER = ['loadout', 'gear', 'motion', 'routes', 'market', 'tours', 'missions', 'fabricator', 'mining-extra', 'starmap'];
    const styleRank = (node) => STYLE_ORDER.indexOf(node.dataset.toolStyle || 'motion');
    const styleUrl = (name) => '/css/' + name + '.css?v=' + encodeURIComponent(CACHE_VERSION);
    const loadedStyles = new Set();
    const loadingStyles = new Map();
    function loadStyle(name) {
        if (loadedStyles.has(name)) return Promise.resolve();
        if (loadingStyles.has(name)) return loadingStyles.get(name);
        const link = el('link', { rel: 'stylesheet', href: styleUrl(name), 'data-tool-style': name });
        const rank = STYLE_ORDER.indexOf(name);
        // 이미 놓인 화면 CSS 와 motion.css 를 순서표의 자리로 본다(문서 순서 = 순서표 순서).
        const placed = [...document.head.querySelectorAll('link[data-tool-style], link[rel="stylesheet"][href*="css/motion.css"]')];
        const later = placed.find((node) => styleRank(node) > rank);
        const anchor = placed.filter((node) => styleRank(node) < rank).pop();
        const pending = new Promise((resolve, reject) => {
            link.onload = () => { loadedStyles.add(name); resolve(); };
            link.onerror = () => { link.remove(); reject(new Error('Tool style unavailable')); };
        }).finally(() => { loadingStyles.delete(name); });
        loadingStyles.set(name, pending);
        if (later) later.before(link);
        else if (anchor) anchor.after(link);
        else document.head.append(link);
        return pending;
    }

    // 화면 파일과 CSS 를 모두 받았으면 그 모듈, 아니면 null.
    function readyModule(section) {
        const module = moduleOf(section);
        return module && (toolEntry(section).styles || []).every((name) => loadedStyles.has(name)) ? module : null;
    }

    // 받은 직후(화면을 그리기 전에) 한 번 부르는 결선: main.js 가 주입할 의존성을 여기서 넘긴다.
    const toolHooks = new Map();
    const hookedTools = new Set();
    function runHook(section, module) {
        if (hookedTools.has(section) || !toolHooks.has(section)) return;
        hookedTools.add(section);
        try {
            toolHooks.get(section)(module);
        } catch (error) {
            console.error(`[helper] ${section} wiring failed`, error);
        }
    }
    function onToolLoad(section, hook) {
        toolHooks.set(section, hook);
        const ready = readyModule(section);
        if (ready) runHook(section, ready);
    }

    const loadingTools = new Map();
    // 탭 화면 파일을 받는다 → Promise<화면 모듈>. 이미 받았으면 바로 그 모듈. 실패하면 거절되고, 다음 호출이 다시 받는다.
    // 파일이 여럿이면 한꺼번에 미리 받아 두고(preload) 적은 순서대로 하나씩 실행한다. 앞 파일이 실패하면 뒤 파일은 실행하지 않는다.
    // 화면 CSS(styles)는 같은 때 받기 시작하고, CSS 까지 도착해야 끝난다.
    function loadTool(section) {
        const ready = readyModule(section);
        if (ready) return Promise.resolve(ready);
        const entry = toolEntry(section);
        if (!entry) return Promise.reject(new Error('Unknown tool: ' + section));
        if (!loadingTools.has(section)) {
            // 화면 모듈이 이미 있으면(CSS 만 아직이면) 화면 파일을 다시 받지 않는다.
            const files = moduleOf(section) ? [] : entry.files.filter((file) => !loadedFiles.has(file));
            // 먼저 받을 항목(needs)이 있으면 그것을 기다리는 동안 이 화면의 첫 파일도 미리 받아 둔다.
            const needs = (entry.needs || []).filter((name) => !readyModule(name));
            const hints = files.slice(needs.length ? 0 : 1).map((file) => el('link', { rel: 'preload', as: 'script', href: assetUrl(file) }));
            document.head.append(...hints);
            const styles = (entry.styles || []).map(loadStyle);
            // needs 는 한꺼번에 받기 시작하고, 모두 실행된 뒤에 이 화면 파일을 적은 순서대로 실행한다. optional 항목의 실패는 넘어간다.
            const needed = Promise.all(needs.map((name) => loadTool(name).catch((error) => { if (!toolEntry(name)?.optional) throw error; })));
            const scripts = files.reduce((chain, file) => chain.then(() => runScript(file)), needed);
            const loaded = Promise.all([scripts, ...styles])
                .then(() => {
                    const module = moduleOf(section);
                    if (!module) throw new Error('Tool missing');
                    runHook(section, module);
                    return module;
                })
                .finally(() => { loadingTools.delete(section); hints.forEach((hint) => { hint.remove(); }); });
            loadingTools.set(section, loaded);
        }
        return loadingTools.get(section);
    }

    // 탭 화면 파일을 받은 뒤 use(모듈)를 부른다. 이미 받았으면 바로 부른다.
    // 받는 동안 mount 에 "불러오는 중…", 받지 못하면 실패 문구와 "다시 시도" 단추를 둔다.
    // 받는 사이에 이용자가 다른 화면으로 옮겨 갔으면 부르지 않는다 (다시 열 때 다시 부른다).
    // 받는 동안 보여 줄 자리표시의 모양. 여기 없는 화면(내용이 짧을 수 있는 화면)은 한 줄 안내를 그대로 쓴다.
    const SKELETON_SHAPE = {
        routes: 'form', 'trade-planner': 'form', ships: 'cards', loadout: 'cards', starmap: 'map',
        market: 'rows', tours: 'rows', missions: 'rows', fabricator: 'rows', hauling: 'rows', gear: 'rows', mining: 'rows',
    };
    function showTool(section, mount, use) {
        const ready = readyModule(section);
        if (ready) { use(ready); return; }
        const host = document.getElementById(section);
        const status = el('p', { role: 'status' }, lang() === 'ko' ? '불러오는 중…' : 'Loading…');
        // 자리표시(뼈대, css/styles.css X4)는 이 안내 줄에만 붙는다: data-wait 가 화면 모양을 정한다.
        // 도구가 자료를 받는 동안 스스로 띄우는 안내 문장에는 data-wait 가 없으므로 예전처럼 글자로 보인다.
        const shape = SKELETON_SHAPE[section];
        if (shape) status.setAttribute('data-wait', shape);
        mount?.replaceChildren(status);
        // 뼈대는 150ms 넘게 걸릴 때만 보인다. 금방 끝나는 로딩에서 번쩍이지 않게.
        // 표시는 이 안내 줄에 달아서, 화면이 그려져 줄이 사라지면 함께 없어진다.
        window.setTimeout(() => { status.setAttribute('data-slow', ''); }, 150);
        loadTool(section).then((module) => {
            if (host?.classList.contains('active')) use(module);
        }).catch(() => {
            if (!mount || !host?.classList.contains('active')) return;
            const retry = el('button', { type: 'button', class: 'btn' }, lang() === 'ko' ? '다시 시도' : 'Retry');
            retry.onclick = () => showTool(section, mount, use);
            mount.replaceChildren(el('p', { role: 'alert' }, text('moduleMissing')), retry);
        });
    }

    function updateTitle(section) {
        const entry = SECTIONS[section];
        const i18n = window.VOLT_I18N;
        if (!entry || !i18n?.t) return;
        document.title = `${i18n.t(entry.titleKey)} | ${i18n.t('meta.title')}`;
    }

    function hookLanguage() {
        if (languageHooked || !window.VOLT_I18N?.onChange) return;
        languageHooked = true;
        window.VOLT_I18N.onChange((nextLang) => {
            const code = nextLang === 'en' ? 'en' : 'ko';
            started.forEach((section) => {
                try {
                    moduleOf(section)?.onLanguageChange?.(code);
                } catch (error) {
                    console.error(`[helper] ${section}.onLanguageChange failed`, error);
                }
            });
            // main.js가 탭 제목을 기본값으로 되돌린 뒤에 다시 맞춘다.
            const active = parseHash().section;
            if (SECTIONS[active]) window.setTimeout(() => updateTitle(active), 0);
        });
    }

    // 섹션이 화면에 나올 때마다 불린다. 처음이면 init, 그다음부터는 onRoute.
    function onSectionShow(section, params) {
        const entry = SECTIONS[section];
        const host = document.getElementById(section);
        if (!entry || !host?.hasAttribute('data-helper-allowed') || host.hasAttribute('data-helper-checking')) return;
        hookLanguage();
        updateTitle(section);
        const mount = document.getElementById(entry.mount);
        if (!mount) return;
        const module = readyModule(section);
        const routeParams = params || readHash(section);
        // 주소가 한 번 바뀌어도 라우터는 popstate와 hashchange로 두 번 부른다. 이미 열려 있고 값이 같으면 다시 넘기지 않는다.
        const key = JSON.stringify(Object.entries(routeParams).sort());
        const alreadyOpen = document.getElementById(section)?.classList.contains('active');
        if (started.has(section) && alreadyOpen && delivered.get(section) === key) return;
        delivered.set(section, key);
        if (!module) {
            showTool(section, mount, () => onSectionShow(section));
            return;
        }
        try {
            if (!started.has(section)) {
                started.add(section);
                module.init(mount, { section, lang: lang(), params: routeParams });
            } else {
                module.onRoute?.(routeParams);
            }
        } catch (error) {
            console.error(`[helper] ${section} failed to start`, error);
            mount.replaceChildren(el('p', { class: 'helper-soon helper-soon-error', role: 'alert' }, text('moduleMissing')));
        }
    }

    // Linked tools keep their current selection while a mission is inspected.
    document.addEventListener('click', async (event) => {
        const link = event.target.closest?.('a[data-mission-preview]');
        if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const host = link.closest('section[data-helper-allowed]');
        if (!host || host.hasAttribute('data-helper-checking')) return;
        event.preventDefault();
        const ko = lang() === 'ko';
        const params = new URLSearchParams(link.hash.split('?')[1]);
        const close = el('button', { type: 'button', class: 'btn', autofocus: true }, ko ? '닫기' : 'Close');
        const title = el('h2', { id: 'mission-preview-title' }, ko ? '임무 요약' : 'Mission summary');
        const body = el('div', { class: 'mission-preview-body', 'aria-live': 'polite' }, ko ? '임무를 불러오는 중…' : 'Loading missions…');
        // 같은 탭에서 넘어간다(뒤로 가기로 돌아온다). 화면이 바뀌면 아래 guard 가 창을 닫는다. 새 탭은 Ctrl · 가운데 클릭에 맡긴다.
        const full = el('a', { class: 'btn', href: link.href }, ko ? '자세히 보기' : 'View details');
        const dialog = el('dialog', { class: 'mission-preview', 'aria-labelledby': title.id }, el('header', {}, title, close), body, full);
        document.body.append(dialog);
        close.onclick = () => dialog.close();
        const guard = new MutationObserver(() => {
            if (!host.classList.contains('active') || !host.hasAttribute('data-helper-allowed') || host.hasAttribute('data-helper-checking')) dialog.close();
        });
        guard.observe(host, { attributes: true, attributeFilter: ['class', 'data-helper-allowed', 'data-helper-checking'] });
        const token = overlay(() => dialog.close());
        dialog.onclose = () => {
            token.done();
            guard.disconnect();
            dialog.remove();
            if (link.isConnected && host.classList.contains('active')) link.focus({ preventScroll: true });
        };
        dialog.showModal();
        try {
            const missions = await loadTool('missions');
            const summary = await missions.preview(params.get('m'), params.get('place'));
            if (!dialog.open) return;
            body.replaceChildren();
            for (const item of summary.items) {
                const heading = params.has('place') ? el('a', {
                    href: buildHash('missions', { m: item.id }),
                    'aria-label': ko ? item.name + ' 자세히 보기' : item.name + ' details'
                }, item.name) : item.name;
                body.append(el('article', {}, el('h3', {}, heading), el('p', {}, item.rank), el('p', {}, item.pay)));
            }
            if (params.has('place')) body.prepend(el('p', {}, ko ? '이곳의 임무 ' + num(summary.count) + '개' : 'Missions here: ' + num(summary.count)));
            else if (!summary.count) body.append(ko ? '임무 정보를 찾을 수 없습니다.' : 'Mission details unavailable.');
        } catch {
            if (dialog.open) body.textContent = ko ? '임무를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.' : 'Could not load missions. Please try again.';
        }
    });

    function systemLabel(system) {
        if (!system) return lang() === 'ko' ? '전체 행성계' : 'All systems';
        const labels = { Stanton: '스탠턴', Pyro: '파이로', Nyx: '닉스' };
        return lang() === 'ko' ? labels[system] || system : system;
    }

    // UEX 가 보낸 장소 이름 가운데 게임 자료와 잇지 못한 것: 사이트 번역표(data/volt-localization.js, 한글 패치 이름)에 있으면
    // 다른 장소 이름처럼 "한글 [English]"로 적는다. 없으면 UEX 이름 그대로.
    function uexPlace(uex) {
        if (!uex || lang() !== 'ko') return uex || '';
        const key = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
        const table = window.VOLT_LOCALIZATION?.locations || {};
        const found = Object.keys(table).find((entry) => key(entry) === key(uex));
        return found ? `${table[found]} [${uex}]` : uex;
    }

    // 가격 보고 유효 기간: 무역 화면(단일 왕복 · 다중 경유 · 시세)이 모두 같은 목록과 같은 말을 쓴다.
    const PRICE_AGE_CHOICES = [0.25, 1, 3, 7, 15, 30];
    function priceAgeOptions(current) {
        const ko = lang() === 'ko';
        const days = PRICE_AGE_CHOICES.includes(current) || !(current > 0) ? PRICE_AGE_CHOICES : [...PRICE_AGE_CHOICES, current].sort((a, b) => a - b);
        return days.map((value) => {
            const amount = num(value < 1 ? value * 24 : value, { digits: 1 });
            const label = value < 1 ? (ko ? `${amount}시간 이내` : `${amount} hours old`) : (ko ? `${amount}일 이내` : `${amount} ${value === 1 ? 'day' : 'days'} old`);
            return { value, label: value === DEFAULT_PRICE_AGE_DAYS ? `${label} ${ko ? '(기본)' : '(default)'}` : label };
        });
    }

    function conditionSummary(state, ship, capacity) {
        const ko = lang() === 'ko';
        const budget = state.budget == null ? (ko ? '예산 제한 없음' : 'Unlimited budget') : price(state.budget);
        const vessel = ship && Number.isFinite(capacity) ? `${ship} · ${scu(capacity)}` : ship;
        return [vessel || (ko ? '함선 미선택' : 'No ship selected'), budget, systemLabel(state.system),
            ko ? `${num(state.maxAgeDays, { digits: 1 })}일 이내 가격` : `Prices within ${num(state.maxAgeDays, { digits: 1 })} days`].join(' · ');
    }

    function parseMoney(input, round = Math.round) {
        const textValue = String(input ?? '').normalize('NFKC').trim().toLowerCase().replace(/[\s,_']/g, '').replace(/(?:auec|원)$/, '');
        if (!textValue) return null;
        const match = /^(\d+(?:\.\d+)?)(k|m|b|천|만|억)?$/.exec(textValue);
        const raw = match
            ? Number(match[1]) * ({ k: 1e3, m: 1e6, b: 1e9, 천: 1e3, 만: 1e4, 억: 1e8 }[match[2]] || 1)
            : parseKoreanAmount(textValue);
        if (raw === undefined) return undefined;
        const amount = round(raw);
        return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
    }

    // 한국식 금액 표기: "1억5천만", "1억 2000만", "3만5천", "2천5백". 읽을 수 없으면 undefined.
    function parseKoreanAmount(textValue) {
        if (!/^[\d.천백십만억]+$/.test(textValue) || !/[천백십만억]/.test(textValue)) return undefined;
        const small = { 천: 1e3, 백: 1e2, 십: 10 };
        const large = { 만: 1e4, 억: 1e8 };
        const tokens = /(\d+(?:\.\d+)?)|([천백십])|([만억])/g;
        let total = 0;
        let group = 0;
        let pending = null;
        let lastLarge = Infinity;
        let position = 0;
        for (let token = tokens.exec(textValue); token; token = tokens.exec(textValue)) {
            if (token.index !== position) return undefined;
            position = tokens.lastIndex;
            if (token[1]) {
                if (pending !== null) return undefined;
                pending = Number(token[1]);
            } else if (token[2]) {
                group += (pending ?? 1) * small[token[2]];
                pending = null;
            } else {
                const unit = large[token[3]];
                if (unit >= lastLarge) return undefined; // "5만1억"처럼 큰 단위가 거꾸로 오면 거부
                total += ((group + (pending ?? 0)) || 1) * unit;
                lastLarge = unit;
                group = 0;
                pending = null;
            }
        }
        if (position !== textValue.length) return undefined;
        return total + group + (pending ?? 0);
    }

    function budgetButtons(inputId, disabled = false) {
        const ko = lang() === 'ko';
        const buttons = [[100000, ko ? '+10만' : '+100k'], [1000000, ko ? '+100만' : '+1m'], [0, ko ? '제한 없음' : 'Unlimited']];
        return `<div class="trade-budget-actions" role="group" aria-label="${ko ? '예산 빠른 설정' : 'Quick budget settings'}">${buttons.map(([step, label]) => `<button type="button" data-budget-for="${esc(inputId)}" data-increment="${step}" id="${esc(inputId)}-${step}" data-k="${esc(inputId)}-${step}"${disabled ? ' disabled' : ''}>${label}</button>`).join('')}</div>`;
    }

    function bindBudgetButtons(root) {
        // Keep a draft in the field until the button applies it. A blur can redraw the form before click.
        root.addEventListener('mousedown', event => {
            const button = event.target.closest('button[data-budget-for]');
            if (button && document.activeElement?.id === button.dataset.budgetFor) event.preventDefault();
        });
        // 칸에 읽을 수 없는 값이 남아 있어도(오류 상태) 더하기 단추가 듣도록, 마지막으로 읽을 수 있었던 값을 칸 id별로 기억한다.
        const lastValid = new Map();
        const remember = event => {
            const field = event.target;
            if (!field?.id || !root.querySelector(`button[data-budget-for="${CSS.escape(field.id)}"]`)) return;
            const value = parseMoney(field.value);
            if (value !== undefined) lastValid.set(field.id, value);
        };
        root.addEventListener('focusin', remember);
        root.addEventListener('input', remember);
        root.addEventListener('click', event => {
            const button = event.target.closest('button[data-budget-for]');
            if (!button || button.disabled) return;
            const field = document.getElementById(button.dataset.budgetFor);
            if (!field || field.disabled || !root.contains(field)) return;
            const step = Number(button.dataset.increment);
            const parsed = parseMoney(field.value);
            // 오류 상태면 마지막으로 읽을 수 있었던 값(없으면 0)에서 시작한다. 아래 change 가 화면의 오류 표시를 지운다.
            const current = parsed !== undefined ? parsed : lastValid.get(field.id) ?? 0;
            if (!step) field.value = '';
            else field.value = String((current ?? 0) + step);
            lastValid.set(field.id, step ? (current ?? 0) + step : null);
            field.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    // "내 조건" 줄(접는 구역의 summary 안). 함선과 예산은 화면 위의 입력 줄에 늘 보이므로 여기에는 나머지 조건을 칩으로 적는다.
    // 칩을 누르면 구역이 펼쳐지고 그 조건의 입력([data-cond-field="<key>"])으로 초점이 간다(아래 클릭 처리).
    // extra: 화면이 더 보여 줄 조건 [[key, label], …].
    function conditionRow(state, _ship, _capacity, extra = []) {
        const ko = lang() === 'ko';
        const age = ko ? `${num(state.maxAgeDays, { digits: 1 })}일 이내 가격` : `Prices within ${num(state.maxAgeDays, { digits: 1 })} days`;
        const chips = [['system', systemLabel(state.system)], ['age', age], ...extra]
            .map(([key, label]) => `<span class="helper-cond-chip" data-cond="${esc(key)}">${esc(label)}</span>`).join('');
        return `<strong>${ko ? '내 조건' : 'My settings'}</strong><span class="helper-condition-values">${chips}</span><span class="helper-condition-edit">${ko ? '변경' : 'Edit'}</span>`;
    }
    document.addEventListener('click', (event) => {
        const chip = event.target.closest?.('summary .helper-cond-chip[data-cond]');
        const details = chip?.closest('details');
        const host = details?.closest('.helper-app');
        if (!details || !host) return;
        // 이미 펼쳐져 있으면 접지 않고 그 입력으로 간다. 접혀 있으면 펼쳐진 뒤(화면이 다시 그려질 수 있다) 찾는다.
        if (details.open) event.preventDefault();
        window.setTimeout(() => host.querySelector(`[data-cond-field="${chip.dataset.cond}"]`)?.focus(), 0);
    });

    // ── 겹침 창과 뒤로 가기 ─────────────────────────────────────────────────
    // 대화상자 · 검색 · 휴대폰 메뉴 · 필터 창 · 부품 선택 창처럼 화면 위에 겹쳐 뜨는 것은 열 때 기록을 한 칸 쓴다(주소는 그대로).
    // 브라우저 '뒤로'는 화면을 떠나기 전에 맨 위의 겹침 창부터 닫는다.
    //   const token = H.overlay(() => closeIt());   // closeIt: 뒤로 가기로 닫힐 때 불린다
    //   token.done();                               // 다른 방법(닫기 단추 · Esc · 바깥 누르기)으로 닫혔을 때. 뒤로 가기로 닫힌 뒤에 불러도 된다
    // 기록은 겹쳐 쌓지 않는다: 겹침 창용 칸에는 깊이 표시(state.voltOverlay = 1, 2 …)를 적어 두고, 닫힌 뒤 남은 빈 칸은
    // 다음 겹침 창이 다시 쓰며(새로 쌓지 않는다), 아무 창도 없을 때 '뒤로'를 누르면 빈 칸은 건너뛰고 한 번에 이전 화면으로 간다.
    // 닫을 때 history.back() 을 부르지 않는 까닭: 주소에 #화면 이 있는 기록 사이를 오가면 브라우저가 초점을 문서로 되돌려
    // 닫으면서 돌려준 초점(연 단추)을 잃는다.
    const overlays = [];
    const depthOf = (state) => (Number.isInteger(state?.voltOverlay) && state.voltOverlay > 0 ? state.voltOverlay : 0);
    let depthNow = depthOf(history.state); // 지금 서 있는 기록의 깊이 표시(겹침 창용 칸이 아니면 0)
    let hrefNow = window.location.href;
    let swallowHashUntil = 0;
    // 몇 칸을 어느 쪽으로 갔는지는 Navigation API 가 있는 브라우저에서만 정확히 안다. 없으면 깊이 표시로 어림한다.
    const navIndex = () => { try { return window.navigation?.currentEntry?.index ?? null; } catch (_error) { return null; } };
    let lastIndex = navIndex();
    const nativePush = history.pushState.bind(history);
    const nativeReplace = history.replaceState.bind(history);
    history.pushState = (state, title, url) => {
        nativePush(state, title, url);
        depthNow = depthOf(history.state);
        hrefNow = window.location.href;
        lastIndex = navIndex();
    };
    history.replaceState = (state, title, url) => {
        // 화면이 주소를 고쳐 써도(replace) 그 기록이 겹침 창용 칸이라는 표시는 남긴다.
        nativeReplace(depthNow && !depthOf(state) ? { ...(state || {}), voltOverlay: depthNow } : state, title, url);
        hrefNow = window.location.href;
    };
    function overlay(close) {
        const entry = { close };
        overlays.push(entry);
        // 이미 그 깊이의 칸 위에 있으면(먼저 닫힌 창이 남긴 빈 칸) 다시 쓰고, 아니면 한 칸 쌓는다.
        if (depthNow < overlays.length) {
            try { history.pushState({ ...(history.state || {}), voltOverlay: overlays.length }, '', window.location.href); } catch (_error) { /* 기록을 못 쌓아도 창은 열린다 */ }
        }
        return {
            done() {
                const index = overlays.indexOf(entry);
                if (index >= 0) overlays.splice(index, 1);
            },
            // 닫기 단추 · Esc 로 닫은 창이 제 칸의 주소에 연 항목(함선 · 공지)을 적어 둔 경우에 done() 대신 부른다:
            // 그 칸은 그대로 두고 한 칸 물러난다. 브라우저 '앞으로'가 그 칸에 돌아오면 화면이 주소를 읽어 같은 창을 다시 연다.
            // after: 물러난 뒤(물러날 수 없으면 바로) 한 번 불린다. 물러났으면 true 를 돌려준다.
            back(after) {
                const index = overlays.indexOf(entry);
                const onOwnSlot = index >= 0 && index === overlays.length - 1 && depthNow === overlays.length;
                this.done();
                if (!onOwnSlot || stepBack) { after?.(); return false; }
                // 닫는 쪽이 방금 초점을 돌려준 요소(연 단추)를 적어 둔다: 기록이 움직이는 동안 브라우저가 초점을 문서로 되돌려도 다시 준다.
                const step = { after, timer: 0, focused: document.activeElement };
                // 기록이 움직이지 않는 드문 경우에도 after 는 불린다.
                step.timer = window.setTimeout(() => { if (stepBack === step) { stepBack = null; after?.(); } }, 600);
                stepBack = step;
                history.back();
                return true;
            },
        };
    }
    let stepBack = null;
    // 창이 닫히며 초점을 연 단추로 돌려준다. 주소에 #화면 이 있으면 브라우저가 기록 이동을 마치며 초점을 문서로 되돌리므로,
    // 그 뒤에 한 번 더 돌려준다.
    // 같은 까닭으로 브라우저는 그 화면(id 가 주소의 # 과 같은 요소)의 맨 위로 부드럽게 올리기 시작한다.
    // 창만 닫힌 것이므로 보던 자리에 그대로 둔다.
    function keepFocusAndScroll(remembered) {
        const isLost = () => !document.activeElement || document.activeElement === document.body;
        const focused = isLost() && remembered ? remembered : document.activeElement;
        const top = window.scrollY;
        const refocus = () => { if (isLost() && focused && focused !== document.body && focused.isConnected) focused.focus({ preventScroll: true }); };
        // 이미 문서로 빠져 있으면 바로 돌려주고(초점이 비는 시간을 줄인다), 브라우저가 이동을 마친 뒤에 한 번 더 본다.
        refocus();
        window.setTimeout(() => {
            refocus();
            window.scrollTo({ top, behavior: 'instant' });
            window.requestAnimationFrame(() => window.scrollTo({ top, behavior: 'instant' }));
        }, 0);
    }
    function closeOverlaysTo(count) {
        overlays.splice(count).reverse().forEach((entry) => {
            try { entry.close(); } catch (error) { console.error('[helper] overlay close failed', error); }
        });
    }
    window.addEventListener('popstate', (event) => {
        const was = hrefNow;
        const from = depthNow;
        const landed = depthOf(event.state);
        const index = navIndex();
        // moved: 뒤로 간 칸 수(앞으로 갔으면 음수). Navigation API 가 없으면 깊이 표시가 줄었을 때 한 칸 뒤로 간 것으로 본다.
        const moved = index !== null && lastIndex !== null ? lastIndex - index : (landed < from ? 1 : landed > from ? -1 : 0);
        lastIndex = index;
        depthNow = landed;
        hrefNow = window.location.href;
        if (!from && !overlays.length) return; // 겹침 창과 상관없는 이동
        if (moved <= 0) return;                // 앞으로 가기: 빈 칸 위에 설 뿐이다(창을 다시 열지 않는다)
        if (moved > from) { closeOverlaysTo(0); return; } // 이 화면의 기록을 지나 더 뒤로 갔다: 창을 닫고 라우터에 맡긴다
        // 여기부터는 같은 화면 안이다(주소가 같은 칸 사이). 라우터에 넘기지 않는다.
        event.stopImmediatePropagation();
        if (overlays.length > landed) {
            closeOverlaysTo(landed);
            keepFocusAndScroll();
            // 겹침 창이 열려 있는 동안 화면이 고쳐 쓴 주소(필터 값 · ?notice= 정리 등)를 아래 칸에도 옮겨 적는다. 화면은 그대로다.
            if (was !== window.location.href) {
                let hashMoved = true;
                try { hashMoved = new URL(was).hash !== window.location.hash; } catch (_error) { /* 그대로 */ }
                nativeReplace(history.state, '', was);
                hrefNow = window.location.href;
                if (hashMoved) swallowHashUntil = Date.now() + 500;
            }
            return;
        }
        // 닫기 단추 · Esc 로 닫으며 스스로 한 칸 물러난 것이다(overlay 의 back): 여기서 멈춘다. 위 칸에는 연 항목의 주소가 남는다.
        if (stepBack) {
            const step = stepBack;
            stepBack = null;
            window.clearTimeout(step.timer);
            keepFocusAndScroll(step.focused);
            let hashMoved = false;
            try { hashMoved = new URL(was).hash !== window.location.hash; } catch (_error) { /* 그대로 */ }
            if (hashMoved) swallowHashUntil = Date.now() + 500;
            step.after?.();
            return;
        }
        // 닫을 창이 없었다: 빈 칸을 지난 것이므로 한 칸 더 뒤로 간다(화면의 첫 기록이면 이전 화면으로 떠난다).
        if (was !== window.location.href) swallowHashUntil = Date.now() + 500;
        history.back();
    }, true);
    window.addEventListener('hashchange', (event) => {
        lastIndex = navIndex();
        depthNow = depthOf(history.state);
        hrefNow = window.location.href;
        if (Date.now() < swallowHashUntil) { swallowHashUntil = 0; event.stopImmediatePropagation(); }
    }, true);

    // ── 필터 창(.v-sheet) ───────────────────────────────────────────────────
    // 넓은 화면은 단추 아래 팝오버, 휴대폰은 아래에서 올라오는 시트다(모양은 css/styles.css 공용 층 O).
    // panel 은 data-open 이 있을 때만 보인다. .v-sheet--phone 을 붙인 panel 은 넓은 화면에서 늘 펼쳐진 채 그 자리에 있고 휴대폰에서만 시트가 된다.
    // 열면 초점을 창 안에 가두고, Esc · 바깥 누르기 · [data-sheet-close] 로 닫으며, 닫으면 연 단추로 초점을 돌려준다.
    // opener 를 다시 그리는 화면은 opener 대신 getOpener() 를 넘긴다.
    const sheetPhone = window.matchMedia('(max-width: 768px)');
    // 휴대폰 시트가 아래로 내려가는 시간. css/styles.css 의 v-sheet-down 220ms 와 같은 값이다.
    const SHEET_EXIT_MS = 220;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    function sheet(panel, opener, options = {}) {
        let backdrop = null;
        let token = null;
        // 닫히는 모습이 남아 있는 동안: data-open 은 그대로 두고(자리 · 모양 유지) data-closing 을 붙인다.
        // 그동안 창은 inert 이고, 초점 · 스크롤 잠금 · 가림막 누름은 닫는 순간에 이미 풀려 있다.
        let leaving = null;
        const finishClose = () => {
            if (!leaving) return;
            window.clearTimeout(leaving.timer);
            leaving.shade?.remove();
            leaving = null;
            panel.removeAttribute('data-open');
            panel.removeAttribute('data-closing');
            panel.inert = false;
        };
        // 넓은 화면의 팝오버는 뒤 화면을 막지 않는다: 바깥을 누르면 닫히고 그 누름은 그대로 전달된다.
        const outside = (event) => {
            if (panel.contains(event.target) || openerNode()?.contains(event.target)) return;
            close(false);
        };
        const onResize = () => close(false, false, true);
        const openerNode = () => (typeof options.getOpener === 'function' ? options.getOpener() : opener);
        const isOpen = () => panel.hasAttribute('data-open') && !leaving;
        const focusable = () => [...panel.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])')]
            .filter((node) => node.getClientRects().length > 0);
        // instant: 화면 폭이 바뀌어 닫을 때는 모션 없이 바로 닫는다.
        function close(restore = true, fromHistory = false, instant = false) {
            if (!isOpen()) return;
            if (!fromHistory) token?.done();
            token = null;
            panel.removeAttribute('aria-modal');
            if (backdrop && !instant && !reducedMotion.matches) {
                // 휴대폰 시트(가림막이 있을 때)만 내려가는 모습을 낸다. 넓은 화면의 팝오버는 예전처럼 바로 닫힌다.
                leaving = { shade: backdrop, timer: window.setTimeout(finishClose, SHEET_EXIT_MS) };
                backdrop.setAttribute('data-closing', '');
                panel.setAttribute('data-closing', '');
                panel.inert = true;
            } else {
                panel.removeAttribute('data-open');
                backdrop?.remove();
            }
            backdrop = null;
            document.removeEventListener('pointerdown', outside, true);
            sheetPhone.removeEventListener('change', onResize);
            document.body.classList.remove('v-sheet-open');
            openerNode()?.setAttribute('aria-expanded', 'false');
            options.onClose?.();
            if (restore) openerNode()?.focus({ preventScroll: true });
        }
        function open() {
            if (isOpen()) return;
            finishClose(); // 내려가는 중에 다시 열면 남은 정리를 바로 끝낸다
            if (sheetPhone.matches) {
                // 휴대폰 시트: 뒤 화면을 가리고(가림막) 스크롤을 잠근다.
                backdrop = el('div', { class: 'v-sheet-backdrop' });
                backdrop.addEventListener('click', () => close());
                panel.before(backdrop);
                panel.setAttribute('aria-modal', 'true');
                document.body.classList.add('v-sheet-open');
            } else {
                document.addEventListener('pointerdown', outside, true);
            }
            sheetPhone.addEventListener('change', onResize);
            panel.setAttribute('data-open', '');
            token = overlay(() => close(true, true)); // 뒤로 가기는 화면을 떠나기 전에 이 창부터 닫는다
            openerNode()?.setAttribute('aria-expanded', 'true');
            options.onOpen?.();
            panel.focus({ preventScroll: true });
        }
        panel.addEventListener('keydown', (event) => {
            if (!isOpen()) return;
            if (event.key === 'Escape') {
                if (event.defaultPrevented) return; // 창 안의 목록 상자가 먼저 닫혔다
                event.preventDefault();
                event.stopPropagation();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            const list = focusable();
            if (!list.length) { event.preventDefault(); return; }
            const active = document.activeElement;
            if (event.shiftKey && (active === list[0] || active === panel)) { event.preventDefault(); list[list.length - 1].focus(); }
            else if (!event.shiftKey && active === list[list.length - 1]) { event.preventDefault(); list[0].focus(); }
        });
        panel.addEventListener('click', (event) => { if (isOpen() && event.target.closest('[data-sheet-close]')) close(); });
        opener?.addEventListener('click', () => (isOpen() ? close() : open()));
        return { open, close, isOpen, toggle: () => (isOpen() ? close() : open()) };
    }

    // ── 휴대폰의 필터 시트(details.v-sheet-details) ────────────────────────────
    // 접는 필터 구역(<details>)에 v-sheet-details 를 붙이면 휴대폰(768px 이하)에서는 펼쳤을 때 아래에서 올라오는 시트가 된다
    // (모양: css/styles.css 공용 층 S). 넓은 화면에서는 예전처럼 그 자리에서 펼쳐진다.
    // 닫기: 머리(summary) · 바깥 누르기 · Esc · [data-sheet-done]. Tab 은 시트 안에서 돈다. 닫으면 초점은 머리로 간다.
    // 내려가는 중(data-closing)인 시트는 이미 닫힌 것으로 친다: 초점 가두기 · Esc · 바깥 누르기가 바로 풀린다.
    const openSheetDetails = () => (sheetPhone.matches ? document.querySelector('details.v-sheet-details[open]:not([data-closing])') : null);
    const closeSheetDetails = (details) => {
        const summary = details.querySelector('summary');
        if (!sheetPhone.matches || reducedMotion.matches) {
            details.open = false; // toggle 이벤트로 화면 모듈이 상태를 맞춘다
            summary?.focus({ preventScroll: true });
            return;
        }
        // 휴대폰 시트는 .v-sheet 처럼 220ms 동안 내려간 뒤에 접힌다(css/styles.css v-sheet-details-down).
        // 초점은 닫는 순간에 머리로 돌아가고, 그동안 시트는 눌리지 않는다.
        if (details.hasAttribute('data-closing')) return;
        details.setAttribute('data-closing', '');
        summary?.focus({ preventScroll: true });
        window.setTimeout(() => {
            details.removeAttribute('data-closing');
            // 그 사이에 화면이 다시 그려져 시트가 새 요소로 바뀌었으면 그 요소를 접는다.
            const target = details.isConnected ? details : (sheetPhone.matches ? document.querySelector('details.v-sheet-details[open]') : null);
            if (target) target.open = false;
        }, SHEET_EXIT_MS);
    };
    // 넓은 화면에서 펼쳐 둔 필터가 화면을 좁혔을 때(회전 등) 갑자기 시트로 화면을 덮지 않게 접는다.
    sheetPhone.addEventListener('change', () => {
        if (sheetPhone.matches) document.querySelectorAll('details.v-sheet-details[open]').forEach((details) => { details.open = false; });
    });
    // 휴대폰 시트로 열려 있는 동안에는 뒤로 가기가 시트부터 닫는다.
    const sheetTokens = new WeakMap();
    // 좁은 화면에서 옆으로 미는 탭 줄: 고른 탭이 줄 밖에 잘려 있지 않게 줄만 민다(페이지는 움직이지 않는다).
    // 고른 탭이 바뀌었을 때만 민다: 사람이 줄을 밀어 보는 동안 다른 갱신이 줄을 되돌리지 않는다.
    const TAB_ROWS = '.tool-view-links, .market-tabs, .missions-tabs, .fab-tabs, .gear-tabs, .mining-tabs, .tours-tabs, .starmap-tabs, .loadout-tabs';
    const TAB_ACTIVE = ':scope > :is(.is-active, .active, [aria-selected="true"], [aria-current="page"], [aria-pressed="true"])';
    const tabShown = new WeakMap();
    let tabRevealQueued = false;
    function revealActiveTabs() {
        tabRevealQueued = false;
        const section = document.querySelector('main .section.active');
        if (!section) return;
        for (const row of section.querySelectorAll(TAB_ROWS)) {
            if (row.scrollWidth <= row.clientWidth + 1) continue;
            const active = row.querySelector(TAB_ACTIVE);
            if (!active) continue;
            const key = active.getAttribute('href') || active.id || active.textContent;
            if (tabShown.get(row) === key) continue;
            tabShown.set(row, key);
            const box = row.getBoundingClientRect();
            const item = active.getBoundingClientRect();
            if (item.left < box.left + 8) row.scrollLeft += item.left - box.left - 16;
            else if (item.right > box.right - 8) row.scrollLeft += item.right - box.right + 16;
        }
    }
    const tabHost = document.querySelector('#main-content');
    if (tabHost && typeof MutationObserver === 'function') {
        new MutationObserver(() => {
            if (tabRevealQueued || window.innerWidth > 1024) return;
            tabRevealQueued = true;
            window.requestAnimationFrame(revealActiveTabs);
        }).observe(tabHost, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'aria-current'] });
    }

    // ---- 옆으로 밀리는 표: 가려진 쪽 가장자리를 흐리게 해 내용이 더 있음을 알린다 ----
    // data-scroll-x = start(오른쪽에 더 있음) · end(왼쪽에 더 있음) · mid(양쪽). 넘치지 않으면 속성을 뗀다.
    const SCROLL_X = '.routes-tablewrap, .market-tablewrap, .missions-tablewrap, .fab-tablewrap, .mining-tablewrap, .hauling-tablewrap, .gear-tablewrap, .ledger-table-wrap, .ship-compare-table-wrap, .loadout-table-wrap';
    function markScrollEdge(box) {
        const extra = box.scrollWidth - box.clientWidth;
        let state = '';
        if (extra > 4 && box.clientWidth > 0 && /auto|scroll/.test(window.getComputedStyle(box).overflowX)) {
            const left = Math.abs(box.scrollLeft);
            state = left <= 2 ? 'start' : left >= extra - 2 ? 'end' : 'mid';
        }
        if (state) { if (box.dataset.scrollX !== state) box.dataset.scrollX = state; }
        else if (box.dataset.scrollX) delete box.dataset.scrollX;
    }
    let scrollEdgeTimer = 0;
    function markScrollEdges() {
        scrollEdgeTimer = 0;
        for (const box of document.querySelectorAll(SCROLL_X)) markScrollEdge(box);
    }
    function queueScrollEdges() {
        if (!scrollEdgeTimer) scrollEdgeTimer = window.setTimeout(markScrollEdges, 120);
    }
    document.addEventListener('scroll', (event) => {
        const box = event.target;
        if (box?.matches?.(SCROLL_X)) markScrollEdge(box);
    }, { capture: true, passive: true });
    window.addEventListener('resize', queueScrollEdges, { passive: true });
    window.addEventListener('hashchange', queueScrollEdges);
    if (typeof MutationObserver === 'function') {
        new MutationObserver(queueScrollEdges).observe(document.body, { childList: true, subtree: true });
    }
    queueScrollEdges();

    document.addEventListener('toggle', (event) => {
        const details = event.target;
        if (!details?.matches?.('details.v-sheet-details')) return;
        if (details.open && sheetPhone.matches && !sheetTokens.has(details)) {
            sheetTokens.set(details, overlay(() => { sheetTokens.delete(details); if (details.open) closeSheetDetails(details); }));
        } else if (!details.open && sheetTokens.has(details)) {
            sheetTokens.get(details).done();
            sheetTokens.delete(details);
        }
    }, true);
    let swallowClick = 0;
    document.addEventListener('pointerdown', (event) => {
        const details = openSheetDetails();
        if (!details || details.contains(event.target)) return;
        // 바깥 누름은 시트만 닫는다: 뒤 화면의 단추가 함께 눌리지 않게 이어지는 click 은 삼킨다.
        swallowClick = Date.now();
        closeSheetDetails(details);
    }, true);
    document.addEventListener('click', (event) => {
        if (swallowClick && Date.now() - swallowClick < 500) { swallowClick = 0; event.preventDefault(); event.stopPropagation(); return; }
        swallowClick = 0;
        const done = event.target.closest?.('[data-sheet-done]');
        const details = done?.closest('details.v-sheet-details');
        if (details) { closeSheetDetails(details); return; }
        // 머리(summary)를 눌러 닫을 때도 같은 닫힘 모습을 낸다(브라우저가 바로 접지 않게 막고 대신 닫는다).
        const head = event.target.closest?.('details.v-sheet-details[open] > summary');
        if (head && sheetPhone.matches && !reducedMotion.matches) { event.preventDefault(); closeSheetDetails(head.parentElement); }
    }, true);
    document.addEventListener('keydown', (event) => {
        const details = openSheetDetails();
        if (!details) return;
        if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); closeSheetDetails(details); return; }
        if (event.key !== 'Tab') return;
        const list = [...details.querySelectorAll('summary, a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
            .filter((node) => node.getClientRects().length > 0);
        if (!list.length) return;
        const active = document.activeElement;
        if (!details.contains(active)) { event.preventDefault(); list[0].focus(); }
        else if (event.shiftKey && active === list[0]) { event.preventDefault(); list[list.length - 1].focus(); }
        else if (!event.shiftKey && active === list[list.length - 1]) { event.preventDefault(); list[0].focus(); }
    });
    // label: 화면이 결과 개수를 알면 '결과 N개 보기'처럼 넘긴다. 없으면 기본 글자.
    const sheetDone = (label) => `<button type="button" class="v-btn is-primary v-sheet-done" data-sheet-done>${esc(label || (lang() === 'ko' ? '결과 보기' : 'Show results'))}</button>`;

    window.VOLT_HELPER = {
        conditionRow, parseMoney, budgetButtons, bindBudgetButtons,
        conditionSummary, systemLabel, uexPlace, priceAgeOptions,
        SECTIONS, HASH_SECTIONS, DEFAULT_PRICE_AGE_DAYS, CACHE_VERSION,
        lang, text, translator, name, esc,
        isKnown, unknown, num, price, scu, unit, percent, age, ageSeconds, ageLevel, duration, sourceLine, dataStamp, dataStampHtml,
        chips,
        parseHash, buildHash, readHash, writeHash, closeDetail, shareUrl, copyShareUrl, go,
        loadJson, uex, errorType, errorText, fetchHelperData,
        el, comingSoon, overlay, sheet, sheetDone, phone: () => sheetPhone.matches,
        onSectionShow, updateTitle, loadTool, showTool, onToolLoad, TABS, toolReady: (section) => Boolean(readyModule(section)),
        safeStorage, timeoutSignal,
    };
})();
