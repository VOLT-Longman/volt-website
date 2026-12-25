/**
 * VOLT 함선DB UI 계층 — main.js에서 분리.
 *
 * 함선 카드/필터칩/제조사·정렬·상세필터/상세 모달/비교 모달 렌더 및 컨트롤을 담당한다.
 * 함선 데이터 접근(인덱스·정렬·태그·표시명)과 공용 유틸은 main.js에서 init(deps)로 주입한다.
 * 로드: index.html 에 없다. 함선DB를 처음 열거나 다른 화면이 함선 상세를 열 때 VOLT_HELPER.loadTool('ships') 이
 * 사진 목록(js/ship-imagery.js, 없어도 됨) 다음에 받아 실행하고, main.js 가 그 직후 init(deps) · setupShipControls() 를 부른다.
 */
(function () {
    'use strict';

    // main.js가 주입하는 의존성(이름 동일 → 이동 코드 무수정). shipById는 재할당되므로 getter.
    let currentLang, escapeHtml, i18nT, tx, getCargoValue,
        parseLargestNumber, parseSmallestNumber, getShipDisplayName, getShipSecondaryName,
        getShipManufacturers, getVisibleShips, shipManufacturerLabel,
        isPlannerEligibleShip, useShipInPlanner, isInHangar, setInHangar,
        observeNewReveals, openModal, showToast, trackEvent, shipState, getShipById,
        RSI_SHIP_MATRIX_URL, ensureShipLiveData, ensureCanonicalShips;

    function init(deps) {
        ({
            currentLang, escapeHtml, i18nT, tx, getCargoValue,
            parseLargestNumber, parseSmallestNumber, getShipDisplayName, getShipSecondaryName,
            getShipManufacturers, getVisibleShips, shipManufacturerLabel,
            isPlannerEligibleShip, useShipInPlanner, isInHangar, setInHangar,
            observeNewReveals, openModal, showToast, trackEvent, shipState, getShipById,
            RSI_SHIP_MATRIX_URL, ensureShipLiveData, ensureCanonicalShips,
        } = deps || {});
        document.addEventListener('error', handleShipImageError, true);
    }

    function handleShipImageError(event) {
        if (event.target instanceof HTMLImageElement && event.target.matches('[data-ship-image]')) {
            const figure = event.target.closest('.ship-photo');
            // 목록(카드·줄)에서는 사진 자리를 비워 두지 않고 빈 자리 표시로 바꾼다 — 카드 높이가 같게 유지된다.
            if (figure?.matches('.ship-photo-card, .ship-row-thumb')) { figure.classList.add('ship-photo-empty'); event.target.remove(); }
            else figure?.remove();
        }
    }
    function renderShipPhoto(ship, detail = false) {
        const image = window.VOLT_SHIP_IMAGERY?.get(ship.id);
        // 사진이 없는 함선도 카드에서는 같은 자리(16:9)를 차지한다: 사진 있는 카드와 줄이 맞는다.
        if (!image) return detail ? '' : `<figure class="ship-photo ship-photo-card ship-photo-empty" aria-hidden="true"><span>${escapeHtml(displayedManufacturer(ship))}</span></figure>`;
        const asset = detail ? image.detail : image.thumbnail;
        const alt = currentLang() === 'en' ? image.altEn : image.altKo;
        return `<figure class="ship-photo ${detail ? 'ship-photo-detail' : 'ship-photo-card'}">
            <img data-ship-image src="${escapeHtml(asset.path)}" width="${asset.width}" height="${asset.height}" alt="${escapeHtml(alt)}" loading="${detail ? 'eager' : 'lazy'}" decoding="async">
            ${detail ? `<figcaption><a href="${escapeHtml(image.sourcePage)}" target="_blank" rel="noopener noreferrer">${currentLang() === 'en' ? 'Image source' : '이미지 출처'} ↗</a><span>© Cloud Imperium Games</span></figcaption>` : ''}
        </figure>`;
    }

    function shipCat(catKo) { return i18nT(`ship.cat.${catKo}`, catKo); }

    // ShipDB의 유일한 사실원은 canonical(게임 파일 기준 함선 + RSI 공식 미출시 함선)이다. 레거시 fallback 경로는 없다.
    function canonicalShip(ship) {
        return window.VOLT_SHIPDB_CANONICAL ? window.VOLT_SHIPDB_CANONICAL.getShip(ship.id) : null;
    }
    function isRsiOfficialShip(ship) {
        return canonicalShip(ship)?.source === 'rsi-official';
    }
    // 게임 파일에서 빠진 함선(canonical gameMissing): 목록에는 남기되 게임에서 읽는 값은 모두 비어 있다. 어느 빌드부터 없는지 한 줄로 적는다.
    function isGameMissingShip(ship) {
        return canonicalShip(ship)?.gameMissing === true;
    }
    function notInGameData() {
        return currentLang() === 'en' ? 'Not in game data' : '게임 자료에 없음';
    }
    function gameMissingLabel(ship) {
        const since = canonicalShip(ship)?.gameMissingSince;
        if (currentLang() === 'en') return since ? `Not in the game files since build ${since}` : 'Not in the game files';
        return since ? `빌드 ${since}부터 게임 자료에 없음` : '게임 자료에 없음';
    }
    function gameMissingStatusHtml(ship) {
        return isGameMissingShip(ship) ? `<span class="ship-rsi-status ship-game-missing">${escapeHtml(gameMissingLabel(ship))}</span>` : '';
    }
    function officialMissingValue() {
        return i18nT('ships.officialNotProvided', 'RSI 공식 미제공');
    }
    function displayedManufacturer(ship) {
        return shipManufacturerLabel ? shipManufacturerLabel(ship) : ship.manufacturer;
    }
    function rsiStatusLabel(ship) {
        const status = canonicalShip(ship)?.catalogStatus;
        if (status === 'flight-ready') return i18nT('ships.rsiFlightReady', '출시 · RSI 공식 사양');
        return i18nT('ships.rsiConcept', '컨셉 · RSI 공식 사양 · 변경 가능');
    }
    function rsiCardStatusLabel(ship) {
        const status = canonicalShip(ship)?.catalogStatus;
        if (status === 'flight-ready') return i18nT('ships.rsiFlightReadyShort', '출시 · RSI 공식');
        return i18nT('ships.rsiConceptShort', '컨셉 · RSI 공식');
    }
    // 상세 창 머리의 상태 표시: 목록 카드와 같은 말(컨셉 · 출시 · 출시 미확인)을 줄이지 않고 적는다.
    function renderModalStatus(ship) {
        const parts = [];
        if (isGameMissingShip(ship)) parts.push(gameMissingStatusHtml(ship));
        else if (canonicalShip(ship)?.catalogStatus === 'unconfirmed') parts.push(`<span class="ship-rsi-status">${currentLang() === 'en' ? 'Release unconfirmed · game files' : '출시 미확인 · 게임 파일 수록'}</span>`);
        if (isRsiOfficialShip(ship)) {
            const status = canonicalShip(ship).catalogStatus || 'concept';
            parts.push(`<span class="ship-rsi-status ship-rsi-status-${escapeHtml(status)}">${escapeHtml(rsiStatusLabel(ship))}</span>`);
        }
        return parts.length ? `<p class="ship-reader-status">${parts.join('')}</p>` : '';
    }
    function rsiSizeDisplay(ship) {
        const size = canonicalShip(ship)?.size;
        const labels = { small: '소형', medium: '중형', large: '대형', capital: '캐피탈', vehicle: '지상' };
        // EN도 원시 enum(capital 등)을 그대로 보이지 않게 표시 이름으로 바꾼다.
        const labelsEn = { small: 'Small', medium: 'Medium', large: 'Large', capital: 'Capital', vehicle: 'Ground vehicle' };
        return currentLang() === 'en' ? (labelsEn[size] || size || ship.size) : (labels[size] || ship.size);
    }
    // 크기는 어디서나 같은 말(지상·소형·중형·대형·캐피탈)로 적는다. 게임 등급(S3)이 있으면 뒤에 붙인다: '중형 (S3)'.
    function shipSizeDisplay(ship) {
        const tag = shipSizeTag(ship);
        const label = tag ? taxoTagLabel('size', tag) : (isRsiOfficialShip(ship) ? rsiSizeDisplay(ship) : tx(ship, 'size'));
        const grade = String(canonicalShip(ship)?.size || '');
        return /^S\d+$/.test(grade) ? `${label} (${grade})` : label;
    }
    // crew 이관(D3): ON이면 게임 파일 live.crewSize(단일 숫자)를 공개 기준값으로. OFF는 레거시 수기값.
    function crewDisplay(ship) {
        const c = canonicalShip(ship);
        if (c?.source === 'rsi-official') {
            if (c.crewMin == null && c.crewMax == null) return officialMissingValue();
            if (c.crewMin === c.crewMax) return String(c.crewMin);
            return [c.crewMin, c.crewMax].filter((value) => value != null).join('–');
        }
        if (c?.gameMissing) return notInGameData();
        return c && c.crewSize != null ? String(c.crewSize) : tx(ship, 'crew');
    }
    function crewMax(ship) {
        const c = canonicalShip(ship);
        // 공식 미제공(null)은 0명으로 보지 않는다 — 비교에서 '최소 인원' 1위가 되지 않게 null로 둔다.
        if (c?.source === 'rsi-official') return c.crewMax ?? c.crewMin ?? null;
        if (c?.gameMissing) return null; // 게임 자료에 없는 함선은 0명이 아니다
        return c && c.crewSize != null ? c.crewSize : parseLargestNumber(ship.crew);
    }
    function crewMin(ship) {
        const c = canonicalShip(ship);
        if (c?.source === 'rsi-official') return c.crewMin ?? c.crewMax ?? null;
        if (c?.gameMissing) return null;
        return c && c.crewSize != null ? c.crewSize : parseSmallestNumber(ship.crew);
    }
    // cargo 이관: ON이면 게임 파일 live.cargoScu를 공개 기준값으로(포맷은 레거시와 동일 "N SCU"·콤마 유지).
    // 값은 219척 전부 레거시와 일치(불일치 0)이므로 표시 불변, 출처만 canonical.
    function cargoDisplay(ship) {
        const c = canonicalShip(ship);
        if (c?.source === 'rsi-official') return Number.isFinite(c.cargoScu) ? `${c.cargoScu.toLocaleString('en-US')}\u00a0SCU` : officialMissingValue();
        return c && c.cargoScu != null ? `${c.cargoScu.toLocaleString('en-US')}\u00a0SCU` : (currentLang() === 'en' ? 'Not in game data' : '게임 자료에 없음');
    }
    function cargoValueNum(ship) {
        const c = canonicalShip(ship);
        if (c?.source === 'rsi-official') return Number.isFinite(c.cargoScu) ? c.cargoScu : 0;
        return c && c.cargoScu != null ? c.cargoScu : getCargoValue(ship.cargo);
    }
    // role 이관(PM): ON이면 canonical role(영문 원문)만 사용. career 조합·VOLT 수기·추론 금지.
    function canonicalRole(ship) {
        const c = canonicalShip(ship);
        return c && c.role ? c.role : null;
    }
    // 표시용 role. OFF: 레거시 tx(ship,'role'). ON: EN 로케일=canonical EN 그대로, KO=사실 불변 UI 번역(roleKo).
    // canonical role이 없으면 '' → 배지·표시에서 제외(라이브 219/219 보유라 방어적).
    function roleDisplay(ship) {
        const en = canonicalRole(ship);
        if (!en) return '';
        return roleLabel(en);
    }
    // 영문 role 문자열의 표시 라벨(필터 칩 등). EN 로케일=원문, 그 외=roleKo(사실 불변 번역).
    function roleLabel(enRole) {
        if (!enRole) return '';
        if (currentLang() === 'en') return enRole;
        const ko = window.VOLT_SHIPDB_CANONICAL && window.VOLT_SHIPDB_CANONICAL.roleKo(enRole);
        return ko || enRole;
    }
    // ON role 필터 값 = canonical role 집합(EN, 정렬)에서만. 미로드/OFF면 빈 배열.
    function canonicalRoleFilterValues() {
        const list = window.VOLT_SHIPDB_CANONICAL ? window.VOLT_SHIPDB_CANONICAL.roleList() : null;
        return Array.isArray(list) ? list : [];
    }
    // ── 커밋 C: 2축(규모·플랫폼 + 역할) 태그 분류. 사실원 = canonical size·platform·role + taxonomy 매핑. ──
    function taxo() { return window.VOLT_SHIPDB_CANONICAL ? window.VOLT_SHIPDB_CANONICAL.taxonomy() : null; }
    // 규모·플랫폼 축: 지상 차량은 '지상', 그 외는 size 태그(캐피탈/대형/중형/소형). 카드 태그 1개.
    function shipSizeTag(ship) {
        const t = taxo(); const c = canonicalShip(ship);
        if (!t || !c) return null;
        if (c.platform === 'ground') return 'ground';
        return t.axes.size.map[c.size] || c.size || null;
    }
    // 역할 축: canonical role → 역할 태그[](다중). 매핑 없으면 [].
    function shipRoleTags(ship) {
        const t = taxo(); const c = canonicalShip(ship);
        if (!t || !c || !c.role) return [];
        return t.roleTagMap[c.role] || [];
    }
    // 태그 라벨(로케일). axis: 'size'(+ground) | 'role'.
    function taxoTagLabel(axis, key) {
        const t = taxo(); if (!t) return key;
        const en = currentLang() === 'en';
        if (axis === 'activity') {
            const group = t.browseGroups?.find((entry) => entry.key === key);
            return group ? (en ? group.en : group.ko) : key;
        }
        if (axis === 'size') {
            if (key === 'ground') return en ? t.axes.size.platform.en : t.axes.size.platform.ko;
            const tag = t.axes.size.tags.find((x) => x.key === key);
            return tag ? (en ? tag.en : tag.ko) : key;
        }
        const tag = t.axes.role.tags.find((x) => x.key === key);
        return tag ? (en ? tag.en : tag.ko) : key;
    }
    // 규모·플랫폼 축 태그 키(표시 순서). 지상은 지상 함선이 있을 때만.
    function sizeAxisTagKeys() {
        const t = taxo(); if (!t) return [];
        const hasGround = (t.summary.platformCount && t.summary.platformCount.ground > 0);
        return t.axes.size.order.filter((k) => (k === 'ground' ? hasGround : true));
    }
    // 역할 축 태그 키(표시 순서). 결과 0인 태그(예: 정제)는 숨긴다.
    function roleAxisTagKeys() {
        const t = taxo(); if (!t) return [];
        const count = t.audit && t.audit.roleTagShipCount ? t.audit.roleTagShipCount : {};
        return t.axes.role.order.filter((k) => (count[k] || 0) > 0);
    }
    // 카드 태그(ON): 규모·플랫폼 1 + 역할군 최대 2. 세부 역할은 별도 메타 행에서 렌더한다.
    function renderCardTags(ship) {
        const parts = [];
        if (isGameMissingShip(ship)) parts.push(gameMissingStatusHtml(ship));
        else if (canonicalShip(ship)?.catalogStatus === 'unconfirmed') parts.push(`<span class="ship-rsi-status">${currentLang() === 'en' ? 'Release unconfirmed · game files' : '출시 미확인 · 게임 파일 수록'}</span>`);
        if (isRsiOfficialShip(ship)) {
            const status = canonicalShip(ship).catalogStatus || 'concept';
            const fullLabel = rsiStatusLabel(ship);
            parts.push(`<span class="ship-rsi-status ship-rsi-status-${escapeHtml(status)}" title="${escapeHtml(fullLabel)}" aria-label="${escapeHtml(fullLabel)}">${escapeHtml(rsiCardStatusLabel(ship))}</span>`);
        }
        const sizeTag = shipSizeTag(ship);
        if (sizeTag) parts.push(`<span class="ship-tag-size">${escapeHtml(taxoTagLabel('size', sizeTag))}</span>`);
        for (const k of shipRoleTags(ship).slice(0, 2)) parts.push(`<span class="ship-tag-role">${escapeHtml(taxoTagLabel('role', k))}</span>`);
        return parts.join('');
    }
    function normalizeRoleLabel(value) {
        return String(value || '').trim().toLocaleLowerCase();
    }
    // 역할군 태그와 같은 세부 역할은 중복 표기하지 않는다. 예: Racing 태그 + Racing 원문 역할.
    function renderCardRoleDetail(ship) {
        const detail = roleDisplay(ship);
        if (!detail) return '';
        const tags = shipRoleTags(ship).slice(0, 2);
        if (tags.some(key => normalizeRoleLabel(key) === normalizeRoleLabel(canonicalShip(ship)?.role))) return '';
        const tagLabels = tags.map((key) => taxoTagLabel('role', key));
        if (tagLabels.some((label) => normalizeRoleLabel(label) === normalizeRoleLabel(detail))) return '';
        return `<div class="ship-card-role-detail">${escapeHtml(detail)}</div>`;
    }
    const shipCompareState = new Set();
    const SHIP_PURPOSE_COPY = {
        '입문': {
            criterion: '적은 인원으로 운용 가능하고 기본 활동을 익히기 좋은 함선을 우선합니다.',
            criterion_en: 'Prioritizes ships that can be operated solo or in small crews and are good for learning the basics.',
            useCase: '첫 구매, 복귀 유저, 1~2인 소규모 활동에 적합합니다.',
            useCase_en: 'Great for a first purchase, returning players, and 1–2 person activities.'
        },
        '화물': {
            criterion: 'SCU 적재량과 물류 운용성을 기준으로 추천합니다.',
            criterion_en: 'Recommended by SCU capacity and logistics usability.',
            useCase: '상업 운송, 반복 루트, 함대 보급 임무에 적합합니다.',
            useCase_en: 'Suited to commercial hauling, repeat routes, and fleet resupply.'
        },
        '탐사': {
            criterion: '탐사 또는 장거리 활동 태그를 가진 함선을 중심으로 묶습니다.',
            criterion_en: 'Groups ships tagged for exploration or long-range activity.',
            useCase: '장거리 항해, 정보 수집, 미지 구역 탐색에 적합합니다.',
            useCase_en: 'Suited to long-range voyages, intel gathering, and scouting unknown space.'
        },
        '인양': {
            criterion: '인양 역할을 가진 함선을 중심으로 추천합니다.',
            criterion_en: 'Recommends ships with a salvage role.',
            useCase: '난파선 회수, 자원 수거, 산업 플레이에 적합합니다.',
            useCase_en: 'Suited to wreck recovery, resource collection, and industrial play.'
        },
        '채굴': {
            criterion: '채광 또는 정제 관련 함선을 중심으로 추천합니다.',
            criterion_en: 'Recommends ships related to mining or refining.',
            useCase: '광물 채집, 현장 정제, 산업 루프 확장에 적합합니다.',
            useCase_en: 'Suited to ore extraction, on-site refining, and scaling an industrial loop.'
        },
        '의료': {
            criterion: '의료 지원 역할을 가진 함선을 중심으로 추천합니다.',
            criterion_en: 'Recommends ships with a medical support role.',
            useCase: '구조, 전투 지원, 장거리 원정 보조에 적합합니다.',
            useCase_en: 'Suited to rescue, combat support, and long-range expedition backup.'
        }
    };
    function renderShipManufacturers() {
        const select = document.getElementById('ship-manufacturer');
        if (!select) return;
        select.innerHTML = [
            `<option value="all">${escapeHtml(i18nT('ships.mfrAll', '제조사 전체'))}</option>`,
            ...getShipManufacturers().map((manufacturer) => `<option value="${escapeHtml(manufacturer.key)}">${escapeHtml(manufacturer.label)}</option>`)
        ].join('');
        select.value = shipState.manufacturer;
    }
    function renderShipTagFilters() {
        const container = document.getElementById('ship-tag-filters');
        if (!container) return;
        // ON: 2축 태그(규모·플랫폼 + 역할) + 세부 역할 검색 콤보박스(커밋 C).
        renderShipFilters2Axis(container);
        return;
    }

    // ── ON 전용: 2축 태그(규모·플랫폼 + 역할) + 세부 역할 검색 콤보박스 (커밋 C) ──────────
    // 규칙: 같은 축 복수 태그 OR · 축 간 AND · 세부 역할 검색은 canonical 원문 role만, 태그 결과를 추가로 좁힘.
    //   역할 태그 결과 0(정제)은 숨김. 전체=해당 축만 초기화. 데스크톱 줄바꿈·모바일 가로 스크롤. a11y 완비.
    // 포커스 유실 방지: 한 번만 빌드하고 이후엔 활성 상태만 sync(콤보박스 타이핑은 옵션만 필터).
    function roleSelectRoot() { return document.querySelector('.ship-role-select'); }
    function buildAxisRow(axisKey, labelText, clearLabel, tagKeys, tagAttr) {
        const row = document.createElement('div');
        row.className = 'ship-filter-axis';
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', labelText);
        const label = document.createElement('span');
        label.className = 'ship-filter-axis-label'; label.textContent = labelText;
        const options = document.createElement('div');
        options.className = 'ship-filter-axis-options';
        const clear = document.createElement('button');
        clear.type = 'button'; clear.className = 'ship-filter-btn'; clear.textContent = clearLabel;
        clear.setAttribute(`data-axis-clear`, axisKey);
        options.appendChild(clear);
        for (const key of tagKeys) {
            const btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'ship-filter-btn';
            btn.setAttribute(tagAttr, key);
            btn.textContent = taxoTagLabel(axisKey, key);
            options.appendChild(btn);
        }
        row.append(label, options);
        return row;
    }
    function buildRoleSelectRow(roles) {
        const row = document.createElement('div');
        row.className = 'ship-filter-axis ship-filter-axis--detail';
        const label = document.createElement('label');
        label.className = 'ship-filter-axis-label';
        label.htmlFor = 'ship-role-search';
        label.textContent = currentLang() === 'en' ? 'Find a role' : '역할 찾기';
        row.append(label, buildRoleCombobox(roles));
        return row;
    }
    function buildRoleCombobox(roles) {
        const root = document.createElement('div');
        root.className = 'ship-role-select';
        root.dataset.open = 'false';
        const input = document.createElement('input');
        input.type = 'text'; input.id = 'ship-role-search'; input.className = 'ship-role-search';
        input.autocomplete = 'off';
        input.placeholder = i18nT('ships.detailRoleSearchPlaceholder', '세부 역할 검색');
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', 'ship-role-listbox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-label', i18nT('ships.detailRoleSearchLabel', '세부 역할 검색 및 선택'));
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button'; clearBtn.className = 'ship-role-clear'; clearBtn.hidden = true;
        clearBtn.textContent = '✕';
        clearBtn.setAttribute('data-role-clear', '');
        clearBtn.setAttribute('aria-label', i18nT('ships.roleClear', '역할 필터 초기화'));
        const listbox = document.createElement('ul');
        listbox.id = 'ship-role-listbox'; listbox.className = 'ship-role-listbox'; listbox.hidden = true;
        listbox.setAttribute('role', 'listbox');
        listbox.setAttribute('aria-label', i18nT('ships.roleListLabel', '역할 목록'));
        ['', ...roles].forEach((en, i) => {
            const li = document.createElement('li');
            li.className = 'ship-role-option'; li.id = `ship-role-opt-${i}`;
            li.setAttribute('role', 'option');
            li.setAttribute('data-role-option', en);
            li.setAttribute('aria-selected', 'false');
            li.textContent = en ? roleLabel(en) : i18nT('ships.allRoles', '전체');
            listbox.appendChild(li);
        });
        const none = document.createElement('li');
        none.className = 'ship-role-none'; none.hidden = true;
        none.setAttribute('role', 'option');
        none.setAttribute('aria-disabled', 'true');
        none.setAttribute('aria-selected', 'false');
        none.textContent = currentLang() === 'en' ? 'No matching role.' : '맞는 역할이 없습니다.';
        listbox.appendChild(none);
        root.append(input, clearBtn, listbox);
        return root;
    }
    function renderShipFilters2Axis(container) {
        const roles = canonicalRoleFilterValues();
        const t = taxo();
        // canonical/taxonomy 지연 로드 전에는 숨긴다 — 로드 후 재렌더에서 빌드된다.
        if (roles.length === 0 || !t) { container.replaceChildren(); container.hidden = true; return; }
        container.hidden = false;
        container.classList.add('has-role-select'); // overflow 가시화(드롭다운 잘림 방지)
        if (container.dataset.filterLang !== currentLang()) {
            container.replaceChildren();
            container.dataset.filterLang = currentLang();
        }
        if (!container.querySelector('.ship-filter-axes')) {
            const axes = document.createElement('div');
            axes.className = 'ship-filter-axes';
            axes.appendChild(buildAxisRow('size', i18nT('ships.axisSize', '크기·종류'), i18nT('ships.allTags', '전체'), sizeAxisTagKeys(), 'data-size-tag'));
            axes.appendChild(buildAxisRow('activity', i18nT('ships.axisActivity', '활동 종류'), i18nT('ships.allTags', '전체'), (t.browseGroups || []).map((group) => group.key), 'data-activity'));
            axes.appendChild(buildAxisRow('role', i18nT('ships.axisRole', '역할'), i18nT('ships.allTags', '전체'), roleAxisTagKeys(), 'data-role-tag'));
            const detail = document.createElement('div');
            detail.className = 'ship-filter-axis ship-activity-details';
            detail.setAttribute('role', 'group');
            axes.appendChild(detail);
            axes.appendChild(buildRoleSelectRow(roles));
            container.replaceChildren(axes);
        }
        syncShipFilters2Axis(container);
    }
    function syncShipFilters2Axis(container) {
        syncActivityFilters(container);
        const sizeSel = new Set(shipState.sizeTags);
        const roleSel = new Set(shipState.roleTags);
        container.querySelectorAll('[data-size-tag]').forEach((b) => {
            const on = sizeSel.has(b.getAttribute('data-size-tag'));
            b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
        });
        container.querySelectorAll('[data-role-tag]').forEach((b) => {
            const on = roleSel.has(b.getAttribute('data-role-tag'));
            b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
        });
        const sizeClear = container.querySelector('[data-axis-clear="size"]');
        if (sizeClear) { sizeClear.classList.toggle('active', sizeSel.size === 0); sizeClear.setAttribute('aria-pressed', String(sizeSel.size === 0)); }
        const roleClear = container.querySelector('[data-axis-clear="role"]');
        if (roleClear) { roleClear.classList.toggle('active', roleSel.size === 0); roleClear.setAttribute('aria-pressed', String(roleSel.size === 0)); }
        syncRoleSelect(container.querySelector('.ship-role-select'));
    }
    function syncActivityFilters(container) {
        const group = taxo()?.browseGroups?.find((entry) => entry.key === shipState.activity);
        container.querySelectorAll('[data-activity]').forEach((button) => {
            const selected = button.dataset.activity === shipState.activity;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-pressed', String(selected));
        });
        const all = container.querySelector('[data-axis-clear="activity"]');
        if (all) { all.classList.toggle('active', !group); all.setAttribute('aria-pressed', String(!group)); }
        container.querySelector('[data-axis-clear="role"]')?.closest('.ship-filter-axis').toggleAttribute('hidden', Boolean(group));
        container.querySelector('.ship-filter-axes')?.classList.toggle('has-activity', Boolean(group));
        const details = container.querySelector('.ship-activity-details');
        if (!details) return;
        details.hidden = !group;
        if (!group) return;
        // 줄 이름에 고른 활동을 붙인다('전투 세부 역할') — 아래 '역할 찾기' 칸과 헷갈리지 않게.
        const detailLabel = i18nT('ships.detailRoleLabel', '세부 역할');
        const label = currentLang() === 'en' ? `${detailLabel}: ${taxoTagLabel('activity', group.key)}` : `${taxoTagLabel('activity', group.key)} ${detailLabel}`;
        details.setAttribute('aria-label', label);
        if (details.dataset.activityKey !== group.key) {
            details.dataset.activityKey = group.key;
            const heading = document.createElement('span');
            heading.className = 'ship-filter-axis-label'; heading.textContent = label;
            const options = document.createElement('div'); options.className = 'ship-filter-axis-options';
            for (const role of ['', ...group.roles]) {
                const button = document.createElement('button');
                button.type = 'button'; button.className = 'ship-filter-btn'; button.dataset.activityDetail = role;
                button.textContent = role ? roleLabel(role) : i18nT('ships.allTags', '전체');
                options.appendChild(button);
            }
            details.replaceChildren(heading, options);
        }
        details.querySelectorAll('[data-activity-detail]').forEach((button) => {
            const selected = button.dataset.activityDetail === shipState.detailRole;
            button.classList.toggle('active', selected); button.setAttribute('aria-pressed', String(selected));
        });
    }
    // 선택 상태만 DOM에 반영(빌드 없음). 열려있을 땐 input을 덮지 않는다(타이핑 보존).
    function syncRoleSelect(root) {
        if (!root) return;
        const input = root.querySelector('.ship-role-search');
        const clearBtn = root.querySelector('[data-role-clear]');
        const selected = shipState.detailRole || '';
        if (root.dataset.open !== 'true' && input) input.value = selected ? roleLabel(selected) : '';
        if (clearBtn) clearBtn.hidden = !selected;
        root.querySelectorAll('.ship-role-option').forEach((opt) => {
            opt.setAttribute('aria-selected', String(opt.getAttribute('data-role-option') === selected));
        });
    }
    function openRoleListbox() {
        const root = roleSelectRoot();
        if (!root || root.dataset.open === 'true') { if (root) filterRoleOptions(root.querySelector('.ship-role-search').value); return; }
        root.dataset.open = 'true';
        const input = root.querySelector('.ship-role-search');
        input.setAttribute('aria-expanded', 'true');
        root.querySelector('.ship-role-listbox').hidden = false;
        filterRoleOptions(input.value);
    }
    function closeRoleListbox() {
        const root = roleSelectRoot();
        if (!root) return;
        root.dataset.open = 'false';
        const input = root.querySelector('.ship-role-search');
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        root.querySelector('.ship-role-listbox').hidden = true;
        syncRoleSelect(root); // input을 선택 라벨로 복원(미선택 검색어 폐기)
    }
    // 옵션 목록만 필터(그리드 필터 아님). '전체'는 항상 표시. KO 라벨·EN 원문 부분일치.
    function filterRoleOptions(query) {
        const root = roleSelectRoot();
        if (!root) return;
        const q = String(query || '').trim().toLowerCase();
        const activity = taxo()?.browseGroups?.find((group) => group.key === shipState.activity);
        let firstVisible = null;
        let matched = 0;
        root.querySelectorAll('.ship-role-option').forEach((opt) => {
            const en = opt.getAttribute('data-role-option');
            const allowed = !en || !activity || activity.roles.includes(en);
            const show = allowed && (!q || en === '' || `${opt.textContent} ${en}`.toLowerCase().includes(q));
            opt.hidden = !show;
            if (show && en) matched += 1;
            if (show && !firstVisible) firstVisible = opt;
        });
        // 맞는 역할이 없으면 '전체' 한 줄만 남기지 않고 이유를 적는다.
        root.querySelector('.ship-role-none').hidden = matched > 0;
        setRoleActive(firstVisible);
    }
    function setRoleActive(opt) {
        const root = roleSelectRoot();
        if (!root) return;
        const input = root.querySelector('.ship-role-search');
        root.querySelectorAll('.ship-role-option.active').forEach((o) => { o.classList.remove('active'); });
        if (opt) { opt.classList.add('active'); input.setAttribute('aria-activedescendant', opt.id); opt.scrollIntoView({ block: 'nearest' }); }
        else input.removeAttribute('aria-activedescendant');
    }
    function moveRoleActive(dir) {
        const root = roleSelectRoot();
        if (!root) return;
        const visible = [...root.querySelectorAll('.ship-role-option')].filter((o) => !o.hidden);
        if (!visible.length) return;
        const current = root.querySelector('.ship-role-option.active');
        let idx = visible.indexOf(current);
        idx = idx < 0 ? (dir > 0 ? 0 : visible.length - 1) : (idx + dir + visible.length) % visible.length;
        setRoleActive(visible[idx]);
    }
    // 세부 역할 선택 확정 → 그리드 필터 적용(renderShips). 콤보박스는 rebuild 없이 sync만 되어 포커스 유지.
    function selectRoleValue(en) {
        shipState.detailRole = en || '';
        closeRoleListbox();
        syncShipControls();
        renderShips();
        roleSelectRoot()?.querySelector('.ship-role-search')?.focus();
    }
    // 규모·플랫폼 / 역할 태그 토글(같은 축 OR). 축별 '전체'는 해당 축만 초기화.
    function handleAxisTagClick(event) {
        const activity = event.target.closest('[data-activity]');
        const activityDetail = event.target.closest('[data-activity-detail]');
        if (activity || event.target.closest('[data-axis-clear="activity"]')) {
            // 켜진 활동을 다시 누르면 꺼진다(크기·역할 칩과 같게).
            const picked = activity?.dataset.activity || '';
            const next = picked === shipState.activity ? '' : picked;
            // 활동을 고르면 '역할' 줄이 그 활동의 세부 역할로 바뀌므로 먼저 고른 역할은 풀린다 — 말없이 풀지 않는다.
            const dropped = Boolean(next) && (shipState.roleTags.length > 0 || Boolean(shipState.detailRole));
            shipState.activity = next;
            shipState.roleTags = []; shipState.detailRole = '';
            closeRoleListbox(); renderShips();
            if (dropped) showToast(currentLang() === 'en' ? 'Your earlier role selection was cleared.' : '먼저 고른 역할 선택은 해제되었습니다.');
            return true;
        }
        if (activityDetail) { shipState.detailRole = activityDetail.dataset.activityDetail; renderShips(); return true; }
        const sizeBtn = event.target.closest('[data-size-tag]');
        const roleBtn = event.target.closest('[data-role-tag]');
        const clearBtn = event.target.closest('[data-axis-clear]');
        const toggle = (arr, key) => (arr.includes(key) ? arr.filter((v) => v !== key) : [...arr, key]);
        if (sizeBtn) { shipState.sizeTags = toggle(shipState.sizeTags, sizeBtn.getAttribute('data-size-tag')); renderShips(); return true; }
        if (roleBtn) { shipState.roleTags = toggle(shipState.roleTags, roleBtn.getAttribute('data-role-tag')); renderShips(); return true; }
        if (clearBtn) {
            if (clearBtn.getAttribute('data-axis-clear') === 'size') shipState.sizeTags = [];
            else shipState.roleTags = [];
            renderShips(); return true;
        }
        return false;
    }
    function handleRoleSelectClick(event) {
        if (handleAxisTagClick(event)) return;
        const opt = event.target.closest('[data-role-option]');
        if (opt) { selectRoleValue(opt.getAttribute('data-role-option')); return; }
        if (event.target.closest('[data-role-clear]')) { selectRoleValue(''); return; }
        if (event.target.id === 'ship-role-search') openRoleListbox();
    }
    function handleRoleSelectKeydown(event) {
        if (event.target.id !== 'ship-role-search' || event.isComposing || event.keyCode === 229) return;
        const root = roleSelectRoot();
        if (!root) return;
        const open = root.dataset.open === 'true';
        if (event.key === 'ArrowDown') { event.preventDefault(); if (open) moveRoleActive(1); else openRoleListbox(); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); if (open) moveRoleActive(-1); }
        else if (event.key === 'Enter') {
            const active = root.querySelector('.ship-role-option.active:not([hidden])');
            if (open && active) { event.preventDefault(); selectRoleValue(active.getAttribute('data-role-option')); }
        } else if (event.key === 'Escape') { if (open) { event.preventDefault(); closeRoleListbox(); } }
    }
    function canonicalLoadFailed() {
        return window.VOLT_SHIPDB_CANONICAL?.state === 'failed';
    }
    function renderCanonicalLoadError(container) {
        const message = i18nT('ships.canonicalLoadError', '함선 데이터를 불러오지 못했습니다. 다시 시도해 주세요.');
        const retry = i18nT('ships.canonicalRetry', '다시 시도');
        const wrapper = document.createElement('div');
        const copy = document.createElement('p');
        const button = document.createElement('button');
        wrapper.className = 'ships-empty';
        wrapper.setAttribute('role', 'alert');
        copy.textContent = message;
        button.className = 'ship-compare-toggle';
        button.type = 'button';
        button.dataset.retryCanonical = '1';
        button.textContent = retry;
        wrapper.append(copy, button);
        container.replaceChildren(wrapper);
        button.addEventListener('click', () => {
            button.disabled = true;
            // 공개 목록(main.js publicShips)을 다시 채우는 경로를 타야 0척에서 복구된다.
            // main.js가 ensureCanonicalShips를 주입하지 않은 경우에만 로더 재시도로 대신한다.
            const reload = typeof ensureCanonicalShips === 'function' ? ensureCanonicalShips : () => window.VOLT_SHIPDB_CANONICAL.retry();
            Promise.resolve().then(reload).catch(() => false).then(() => {
                renderShipManufacturers();
                renderShips();
            });
        });
    }
    // canonical 자료를 아직 받는 중이면(실패 아님) '결과 없음/0척' 대신 불러오는 중으로 보인다.
    function canonicalLoading() {
        const loader = window.VOLT_SHIPDB_CANONICAL;
        return Boolean(loader) && !loader.publicShipIds() && loader.state !== 'failed';
    }
    // HTML 문자열을 조각으로 바꾼다(그리드 전체 교체와 '더 보기' 이어 붙이기가 같은 경로를 쓴다).
    function shipFragment(html) {
        const template = document.createElement('template');
        template.innerHTML = html;
        return template.content;
    }
    // ── 목록 상태: 보기 방식(카드/목록) · 나눠 그리기 · 주소(#ships?…) ───────────────────────────
    // 한 번에 SHIP_PAGE_SIZE척만 그리고 '더 보기'로 이어 붙인다(모든 화면 폭). 248척을 한꺼번에 그리면
    // 데스크톱 34화면 · 휴대폰 10만 px 길이가 되어 찾기 어렵다. 검색·필터·정렬이 바뀌면 처음 묶음부터 다시 보여 준다.
    const SHIP_PAGE_SIZE = 24;
    const SHIP_DENSITY_KEY = 'volt-ship-density';
    const compactShipList = window.matchMedia('(max-width: 768px)');
    const el = (...args) => window.VOLT_HELPER.el(...args);
    let shipView = '';
    let shipPaging = { key: '', count: SHIP_PAGE_SIZE };
    let shipTotal = 0;
    // 첫 그리기만 등장 효과(reveal)를 쓰고, 검색·필터 등으로 다시 그린 카드는 바로 보인다.
    let shipCardsRevealOnce = true;
    // 휴대폰은 한 줄 목록, 넓은 화면은 사진 카드가 기본이다. 고른 방식은 기억한다.
    function defaultShipView() { return compactShipList.matches ? 'list' : 'cards'; }
    function savedShipView() {
        try {
            const saved = window.localStorage.getItem(SHIP_DENSITY_KEY);
            return saved === 'cards' || saved === 'list' ? saved : '';
        } catch { return ''; }
    }
    function currentShipView() { return shipView || savedShipView() || defaultShipView(); }
    function setShipView(view, remember) {
        shipView = view === 'list' ? 'list' : 'cards';
        if (!remember) return;
        try { window.localStorage.setItem(SHIP_DENSITY_KEY, shipView); } catch { /* 저장할 수 없으면 이번 방문에만 적용 */ }
    }
    // 주소에 적는 값. 기본값은 적지 않는다. 키: q 검색어 · mfr 제조사 · sort 정렬 · size/role 태그(쉼표) · act 활동 · drole 세부 역할
    // · cargo 최소 화물 · unrel/hangar/market 체크 · view 보기 방식 · n 그린 척 수.
    function shipFilterParams() {
        return {
            q: shipState.query.trim(),
            mfr: shipState.manufacturer === 'all' ? '' : shipState.manufacturer,
            sort: shipState.sort === 'name-asc' ? '' : shipState.sort,
            size: shipState.sizeTags.join(','),
            role: shipState.roleTags.join(','),
            act: shipState.activity,
            drole: shipState.detailRole,
            cargo: shipState.cargoMin > 0 ? shipState.cargoMin : '',
            unrel: shipState.hideUnreleased ? 1 : '',
            hangar: shipState.hangarOnly ? 1 : '',
            market: shipState.marketOnly ? 1 : '',
        };
    }
    function shipListKey() { return JSON.stringify(shipFilterParams()); }
    let writtenShipHash = '';
    // 상세 창에 열려 있는 함선(주소의 ship=). 창을 열면 적고 닫으면 지운다 — 그 주소를 받은 사람은 같은 함선 창이 바로 열린다.
    let openShipId = '';
    let linkedShipId = '';
    // wave1:ranking ── 하위 보기(순위 · 표로 비교 · 크기 비교) ───────────────────────────────────
    // 주소에 tab=rank|table|size 가 있으면 목록(조작 줄 · 목록 · 비교함)을 숨기고 #ship-rank-app 을 보인다.
    // 그 화면은 js/ship-rank.js(처음 쓸 때 받는다)가 그리고, 그동안 #ships?… 주소도 그 파일이 적는다 — 이 파일은 적지 않는다.
    const RANK_TABS = ['rank', 'table', 'size'];
    let rankTab = '';
    function rankTabInHash() {
        const parsed = window.VOLT_HELPER?.parseHash();
        return parsed?.section === 'ships' && RANK_TABS.includes(parsed.params.tab) ? parsed.params.tab : '';
    }
    // js/ship-rank.js 가 함선 자료를 읽는 창구. 이름 · 제조사 · 크기 · 역할 표기는 목록과 같은 함수를 쓴다.
    const rankHost = {
        ships: () => (window.VOLT_SHIPDB_CANONICAL?.publicShips() || []).map((item) => getShipById(item.id)).filter(Boolean),
        canonical: (ship) => canonicalShip(ship),
        market: (ship) => getShipLiveMarket(ship),
        name: (ship) => getShipDisplayName(ship),
        maker: (ship) => displayedManufacturer(ship),
        makerKey: (ship) => window.VOLT_SHIPDB_MANUFACTURERS?.resolve?.(canonicalShip(ship)?.manufacturer || ship.manufacturer || '')?.key || '',
        makers: () => getShipManufacturers(),
        sizeTag: (ship) => shipSizeTag(ship),
        sizeLabel: (key) => (key ? taxoTagLabel('size', key) : ''),
        sizeKeys: () => sizeAxisTagKeys(),
        roleTags: (ship) => shipRoleTags(ship),
        roleLabel: (key) => taxoTagLabel('role', key),
        roleKeys: () => roleAxisTagKeys(),
        header: () => shipDataHeader(),
        failed: () => canonicalLoadFailed(),
        retry: () => (typeof ensureCanonicalShips === 'function' ? ensureCanonicalShips() : window.VOLT_SHIPDB_CANONICAL.retry()),
        open: (id) => { const ship = getShipById(id); if (ship) openShipModal(ship); },
    };
    // ── 자료 기준 줄 (목록 아래 · 상세 창) ──
    // 함선 자료 파일(ships-canonical.json)에는 게임 빌드만 있고 추출 날짜가 없다. 그 파일의 checkedAt 은
    // RSI 출시 상태를 확인한 날이라 '추출 날짜'로 적지 않는다 — 빌드만 적고, 가격은 UEX 에서 받아 온 날을 따로 적는다.
    function shipDataHeader() {
        const data = window.VOLT_SHIPDB_CANONICAL?.data?.canonical;
        return data?.gameVersion ? { gameVersion: data.gameVersion } : null;
    }
    // 가격(UEX)을 받아 온 날 — 한국 시간 날짜. 자료에 없으면 ''.
    function shipMarketDate() {
        const first = Object.values(window.VOLT_SHIP_MARKET || {}).find((row) => row?.syncedAt);
        const at = Date.parse(first?.syncedAt || '');
        if (!Number.isFinite(at)) return '';
        const day = new Date(at + 9 * 3600000);
        const two = (value) => String(value).padStart(2, '0');
        const parts = [day.getUTCFullYear(), two(day.getUTCMonth() + 1), two(day.getUTCDate())];
        return parts.join(currentLang() === 'en' ? '-' : '.');
    }
    function shipPriceNote() {
        const date = shipMarketDate();
        if (currentLang() === 'en') return date ? `Prices: UEX player reports · fetched ${date}. In-game prices may differ.` : 'Prices: UEX player reports. In-game prices may differ.';
        return date ? `가격: UEX 이용자 보고 · ${date} 받아 옴. 게임 안 가격과 다를 수 있습니다.` : '가격: UEX 이용자 보고. 게임 안 가격과 다를 수 있습니다.';
    }
    // 목록 아래에 한 번만 둔다(#ships-grid 바로 뒤). 함선 자료를 못 받았거나 받는 중이면 숨긴다.
    function renderShipDataSource(show) {
        const grid = document.getElementById('ships-grid');
        if (!grid) return;
        let box = document.getElementById('ship-data-source');
        if (!box) {
            box = el('div', { class: 'ship-data-source', id: 'ship-data-source' });
            grid.after(box);
        }
        const stamp = show ? window.VOLT_HELPER?.dataStamp?.(shipDataHeader()) : null;
        if (!stamp) { box.hidden = true; box.replaceChildren(); return; }
        box.hidden = false;
        box.replaceChildren(stamp, el('p', { class: 'ship-data-price' }, shipPriceNote()));
    }
    function loadShipRank() { return window.VOLT_HELPER?.loadTool ? window.VOLT_HELPER.loadTool('ship-rank') : Promise.reject(new Error('ship-rank')); }
    // 주소의 tab 에 맞춰 보기를 바꾼다. 하위 보기면 그 이름을, 목록이면 '' 을 돌려준다.
    function syncRankTab() {
        const next = rankTabInHash();
        const mount = document.getElementById('ship-rank-app');
        document.querySelectorAll('#ship-view-tabs a').forEach((link) => {
            const tab = window.VOLT_HELPER.parseHash(link.getAttribute('href')).params.tab || '';
            if (tab === next) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
        });
        ['ships-controls', 'ship-results-summary', 'ships-grid', 'ship-data-source'].forEach((id) => { const node = document.getElementById(id); if (node) node.hidden = Boolean(next); });
        const left = rankTab && !next;
        rankTab = next;
        if (!mount) return next;
        if (!next) {
            mount.hidden = true;
            window.VOLT_SHIP_RANK?.hide?.();
            // 목록으로 돌아왔다: 그동안 그리지 않은 목록 · 비교함 · 추천 안내를 다시 그린다.
            if (left) renderShips();
            return next;
        }
        document.getElementById('ship-compare-bar')?.setAttribute('hidden', '');
        document.getElementById('ship-recommendation-summary')?.setAttribute('hidden', '');
        mount.hidden = false;
        if (!window.VOLT_SHIP_RANK && !mount.firstChild) mount.replaceChildren(el('div', { class: 'ships-empty', role: 'status' }, currentLang() === 'en' ? 'Loading…' : '불러오는 중…'));
        loadShipRank().then((rank) => {
            // 받는 동안 다른 보기로 옮겨 갔으면 그리지 않는다.
            if (rankTabInHash() !== rankTab || !rankTab) return;
            rank.show(mount, rankHost, window.VOLT_HELPER.parseHash().params);
        }).catch(() => {
            if (!rankTab) return;
            const retry = el('button', { class: 'btn btn-secondary', type: 'button' }, i18nT('ships.canonicalRetry', '다시 시도'));
            retry.addEventListener('click', () => syncRankTab());
            mount.replaceChildren(el('div', { class: 'ships-empty', role: 'alert' }, el('p', null, currentLang() === 'en' ? 'Could not load this view. Please try again.' : '이 보기를 불러오지 못했습니다. 다시 시도해 주세요.'), retry));
        });
        return next;
    }
    // 함선 상세 창의 순위 표시([data-ship-rank-badges])를 채운다. 받지 못하면 자리는 숨긴 채 둔다.
    function fillShipRankBadges(shipId) {
        const holder = document.querySelector(`#global-modal [data-ship-rank-badges="${CSS.escape(shipId)}"]`);
        if (!holder) return;
        loadShipRank().then((rank) => { if (holder.isConnected) rank.badges?.(holder, rankHost, shipId); }).catch(() => {});
    }
    // /wave1:ranking
    function writeShipHash() {
        const helper = window.VOLT_HELPER;
        if (!helper || helper.parseHash().section !== 'ships') return;
        if (rankTab || rankTabInHash()) return; // wave1:ranking — 하위 보기의 주소는 js/ship-rank.js 가 적는다
        const view = currentShipView();
        const count = Math.min(shipPaging.count, shipTotal || shipPaging.count);
        writtenShipHash = helper.writeHash('ships', {
            ...shipFilterParams(),
            ship: openShipId,
            view: view === defaultShipView() ? '' : view,
            n: count > SHIP_PAGE_SIZE ? count : '',
        });
    }
    function applyShipHash(params) {
        const list = (value) => String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
        shipState.query = params.q || '';
        shipState.manufacturer = params.mfr || 'all';
        shipState.sort = /^(name|size|crew|cargo)-(asc|desc)$/.test(params.sort || '') ? params.sort : 'name-asc';
        shipState.sizeTags = list(params.size);
        shipState.roleTags = list(params.role);
        shipState.activity = params.act || '';
        shipState.detailRole = params.drole || '';
        shipState.cargoMin = Math.max(0, Number(params.cargo) || 0);
        shipState.hideUnreleased = params.unrel === '1';
        shipState.hangarOnly = params.hangar === '1';
        shipState.marketOnly = params.market === '1';
        shipState.purpose = '';
        shipState.selectedTags = [];
        if (params.view === 'cards' || params.view === 'list') setShipView(params.view, false);
        linkedShipId = params.ship || '';
        const count = Math.floor(Number(params.n) || 0);
        shipPaging = { key: shipListKey(), count: count > SHIP_PAGE_SIZE ? Math.min(count, 1000) : SHIP_PAGE_SIZE };
    }
    // 주소가 바뀌었을 때(뒤로 가기 · 공유 주소 · 메뉴의 #ships). 값이 있으면 그 상태로, 없으면 지금 상태를 주소에 다시 적는다.
    function onShipLocationChange() {
        const parsed = window.VOLT_HELPER?.parseHash();
        if (!parsed || parsed.section !== 'ships') return;
        if (syncRankTab()) return; // wave1:ranking
        if (window.location.hash === writtenShipHash) return;
        if (Object.keys(parsed.params).length === 0) { writeShipHash(); return; }
        applyShipHash(parsed.params);
        syncShipControls();
        renderShips();
    }
    // 다시 그리기 전에 초점이 있던 조작 요소를 기억했다가 같은 것을 찾아 돌려준다(정렬 머리 · 비교 · 함선명).
    function focusedShipControl(container) {
        const active = document.activeElement;
        if (!active || !container.contains(active)) return null;
        const row = active.closest('[data-ship-id]');
        if (active.dataset.shipSort) return `[data-ship-sort="${active.dataset.shipSort}"]`;
        if (!row) return null;
        const id = CSS.escape(row.getAttribute('data-ship-id'));
        if (active.matches('[data-compare-ship-id]')) return `[data-ship-id="${id}"] [data-compare-ship-id]`;
        if (active.matches('[data-hangar-ship-id]')) return `[data-ship-id="${id}"] [data-hangar-ship-id]`;
        return `[data-ship-id="${id}"] .ship-name-btn`;
    }
    function renderShips() {
        const container = document.getElementById('ships-grid');
        if (!container) return;
        // wave1:ranking — 하위 보기가 열려 있으면 숨은 목록은 그리지 않고, 언어 · 자료가 바뀐 것만 그 보기에 알린다.
        if (rankTab) { window.VOLT_SHIP_RANK?.redraw?.(); return; }
        const view = currentShipView();
        container.dataset.view = view;
        document.querySelectorAll('[data-ship-density]').forEach((button) => {
            button.setAttribute('aria-pressed', String(button.dataset.shipDensity === view));
        });
        renderShipTagFilters();
        if (canonicalLoadFailed()) {
            renderShipResultsSummary(0);
            renderShipPurposeSummary(0);
            renderCanonicalLoadError(container);
            finishShipRender(0);
            return;
        }
        const ships = getVisibleShips();
        if (ships.length === 0 && canonicalLoading()) {
            renderShipResultsSummary(null);
            renderShipPurposeSummary(0);
            container.replaceChildren(el('div', { class: 'ships-empty', role: 'status' }, currentLang() === 'en' ? 'Loading ship data…' : '함선 자료를 불러오는 중…'));
            finishShipRender(null);
            return;
        }
        renderShipResultsSummary(ships.length);
        renderShipPurposeSummary(ships.length);
        if (ships.length === 0) {
            // '내 격납고만'이 켜져 있으면 왜 비었는지와 담는 방법을 적는다.
            const hangarHint = currentLang() === 'en'
                ? 'No ship in your hangar matches. Press ☆ on a ship to add it to your hangar.'
                : '내 격납고에 담은 함선 가운데 맞는 함선이 없습니다. 함선의 ☆ 를 누르면 격납고에 담깁니다.';
            const empty = el('div', { class: 'ships-empty' }, el('p', null, shipState.hangarOnly ? hangarHint : i18nT('ships.empty', '검색 결과가 없습니다.')));
            if (activeShipFilters().length || shipState.query.trim()) {
                empty.append(el('button', { class: 'btn btn-secondary', type: 'button', 'data-ship-reset': '' }, currentLang() === 'en' ? 'Clear search and filters' : '검색·필터 초기화'));
            }
            container.replaceChildren(empty);
            finishShipRender(0);
            return;
        }
        const key = shipListKey();
        if (key !== shipPaging.key) shipPaging = { key, count: SHIP_PAGE_SIZE };
        const shownShips = ships.slice(0, shipPaging.count);
        const reveal = shipCardsRevealOnce && view === 'cards';
        shipCardsRevealOnce = false;
        const focus = focusedShipControl(container);
        if (view === 'list') container.replaceChildren(shipListTable(shownShips), shipPagerNode(shownShips.length, ships.length));
        else container.replaceChildren(shipFragment(shownShips.map((ship) => shipCardHtml(ship, reveal)).join('')), shipPagerNode(shownShips.length, ships.length));
        if (focus) container.querySelector(focus)?.focus({ preventScroll: true });
        finishShipRender(ships.length);
        if (reveal) observeNewReveals(container);
    }
    // 목록을 그린 뒤 함께 맞추는 것: 적용한 필터 칩 · 필터 개수 · '보기' 단추 · 비교함 · 주소.
    function finishShipRender(total) {
        shipTotal = total || 0;
        renderShipDataSource(total !== null && !canonicalLoadFailed());
        renderShipActiveFilters();
        const apply = document.getElementById('ship-filter-apply');
        if (apply) {
            apply.textContent = total === null
                ? (currentLang() === 'en' ? 'Show results' : '결과 보기')
                : (currentLang() === 'en' ? `Show ${total} ships` : `${total}척 보기`);
        }
        const badge = document.getElementById('ship-filter-count');
        const count = activeShipFilters().length;
        if (badge) { badge.hidden = count === 0; badge.textContent = String(count); }
        document.getElementById('ship-advanced-toggle')?.classList.toggle('has-active', count > 0);
        renderShipCompareBar();
        writeShipHash();
        openLinkedShip();
    }
    // 주소에 적힌 함선(ship=)의 상세 창을 연다. 함선 자료를 다 받은 뒤, 함선DB 화면에서만.
    function openLinkedShip() {
        if (!linkedShipId || canonicalLoading() || canonicalLoadFailed()) return;
        const ship = getShipById(linkedShipId);
        linkedShipId = '';
        if (window.VOLT_HELPER?.parseHash().section !== 'ships') return;
        if (ship && ship.id !== openShipId) openShipModal(ship);
        // 함선 자료에 없는 번호다(잘못된 링크 · 목록에서 내린 함선). 주소는 이미 #ships 로 정리됐다: 없는 공지 링크처럼 알린다.
        else if (!ship) showToast(i18nT('ships.missing', '함선DB에 없는 함선입니다.'));
    }
    // 상세 창이 닫혔다(main.js closeModal 이 알려 준다): 주소에서 함선을 지운다.
    // 뒤로 가기로 닫힐 때는 겹침 창 처리가 끝난 뒤의 주소에도 한 번 더 적는다.
    // keepAddress: 닫기 단추 · Esc 로 닫아 기록을 한 칸 물러나는 중이다(main.js closeModal). 지금 칸의 ship= 은 남겨 두어
    // 브라우저 '앞으로'가 같은 함선 창을 다시 열게 하고, 물러난 뒤의 주소는 main.js 가 syncShipAddress 로 맞춘다.
    function onShipModalClosed(keepAddress = false) {
        if (!openShipId) return;
        openShipId = '';
        if (keepAddress) return;
        writeShipHash();
        window.setTimeout(writeShipHash, 0);
    }
    // 지금 주소에 열려 있는 함선이 적혀 있는가(#ships?ship=<id>).
    function shipInAddress() {
        const parsed = window.VOLT_HELPER?.parseHash();
        return Boolean(openShipId) && parsed?.section === 'ships' && parsed.params.ship === openShipId;
    }
    // "248척 중 24척 표시" + 더 보기. 개수는 role=status 라서 이어 붙일 때 화면 낭독기가 읽는다.
    function shipPagerNode(shown, total) {
        const en = currentLang() === 'en';
        const pager = el('div', { class: 'ships-pager' },
            el('p', { class: 'ships-pager-count', role: 'status' }, en ? `Showing ${shown} of ${total}` : `${total}척 중 ${shown}척 표시`));
        if (total > shown) {
            pager.append(el('button', { class: 'btn btn-secondary', type: 'button', 'data-ships-more': '' },
                i18nT('ships.showMore', '더 보기 ({count}척 남음)').replace('{count}', String(total - shown))));
        }
        return pager;
    }
        function shipCardHtml(ship, reveal) {
        return `
            <article class="ship-card${reveal ? ' reveal' : ''}${isRsiOfficialShip(ship) ? ' ship-card--rsi-official' : ''}" data-ship-id="${escapeHtml(ship.id)}" data-canonical-role="${escapeHtml(canonicalRole(ship) || '')}"${isRsiOfficialShip(ship) ? ` data-rsi-status="${escapeHtml(canonicalShip(ship).catalogStatus || 'concept')}"` : ''}>
                    ${renderShipPhoto(ship)}
                    <div class="ship-card-header">
                    <div class="ship-card-title">
                        <h3 class="ship-name"><button type="button" class="ship-name-btn" data-open-ship-id="${escapeHtml(ship.id)}" aria-label="${escapeHtml(`${getShipDisplayName(ship)} ${i18nT('ships.viewDetail', '상세 보기')}`)}">${escapeHtml(getShipDisplayName(ship))}</button></h3>
                        ${getShipSecondaryName(ship) ? `<span class="ship-name-en">${escapeHtml(getShipSecondaryName(ship))}</span>` : ''}
                        <span class="ship-mfr">${escapeHtml(displayedManufacturer(ship))}</span>
                    </div>
                    <div class="ship-card-badges">${renderCardTags(ship)}</div>
                    ${renderHangarToggleButton(ship)}
                </div>
                ${renderCardRoleDetail(ship)}
                <p class="ship-desc">${escapeHtml(shipDisplayDescription(ship))}</p>
                <div class="ship-stats ship-stats--canonical">
                    <div class="ship-stat"><span class="ship-stat-label">${escapeHtml(i18nT('ships.cargo', '\ud654\ubb3c'))}</span><span class="ship-stat-value">${escapeHtml(cargoDisplay(ship))}</span></div>
                    <div class="ship-stat"><span class="ship-stat-label">${escapeHtml(i18nT('ships.crew', '승무원'))}</span><span class="ship-stat-value">${escapeHtml(crewDisplay(ship))}</span></div>
                </div>
                <div class="ship-card-actions">
                    ${renderShipPlannerButton(ship)}
                    <button class="ship-compare-toggle${shipCompareState.has(ship.id) ? ' active' : ''}" type="button" data-compare-ship-id="${escapeHtml(ship.id)}" aria-pressed="${shipCompareState.has(ship.id)}">
                        ${escapeHtml(shipCompareState.has(ship.id) ? i18nT('ships.compareRemove', '비교 제거') : i18nT('ships.compareAdd', '비교 추가'))}
                    </button>
                </div>
            </article>`;
    }

    // 목록 보기: 한 줄(약 56px)에 한 척. 머리를 누르면 그 기준으로 정렬한다(정렬 선택 상자와 같은 상태).
    function shipLowestPrice(ship) {
        const purchase = getShipLiveMarket(ship)?.purchase || [];
        const prices = purchase.map((row) => row.price).filter((price) => typeof price === 'number' && Number.isFinite(price));
        return prices.length ? Math.min(...prices) : null;
    }
    function shipListTable(ships) {
        const en = currentLang() === 'en';
        const [field, direction] = shipState.sort.split('-');
        const head = (key, label, className, sortable) => {
            const th = el('th', { scope: 'col', class: className || null });
            // 정렬 머리가 아닌 칸은 js/table-sort.js 가 화면에 그린 줄만 정렬하는 단추를 붙이지 않게 한다(목록은 나눠 그린다).
            if (!sortable) { th.textContent = label; th.setAttribute('data-no-sort', ''); return th; }
            const active = field === key;
            th.setAttribute('aria-sort', active ? (direction === 'desc' ? 'descending' : 'ascending') : 'none');
            th.append(el('button', { type: 'button', class: 'ship-list-sort', 'data-ship-sort': key }, label,
                el('span', { class: 'ship-list-sort-mark', 'aria-hidden': 'true' }, active ? (direction === 'desc' ? '↓' : '↑') : '↕')));
            return th;
        };
        return el('div', { class: 'ship-list-wrap' }, el('table', { class: 'ship-list' },
            el('caption', { class: 'sr-only' }, en ? 'Ship list' : '함선 목록'),
            el('thead', null, el('tr', null,
                head('name', en ? 'Ship' : '함선', 'ship-list-name', true),
                head('mfr', i18nT('ships.mfr', '제조사'), 'is-wide', false),
                head('size', i18nT('ships.size', '크기'), 'is-wide', true),
                head('role', i18nT('ships.role', '역할'), 'is-wide', false),
                head('cargo', i18nT('ships.cargo', '화물'), 'is-num', true),
                head('crew', i18nT('ships.crew', '승무원'), 'is-num is-mid', true),
                head('price', en ? 'Lowest price (aUEC)' : '최저 구매가 (aUEC)', 'is-num is-wide', false),
                el('th', { scope: 'col', class: 'ship-list-actions', 'data-no-sort': '' }, el('span', { class: 'sr-only' }, en ? 'Hangar and compare' : '격납고 · 비교')))),
            el('tbody', null, ships.map(shipRowNode))));
    }
    function shipRowNode(ship) {
        const en = currentLang() === 'en';
        const name = getShipDisplayName(ship);
        const secondary = getShipSecondaryName(ship);
        const sizeTag = shipSizeTag(ship);
        const size = sizeTag ? taxoTagLabel('size', sizeTag) : '';
        const role = roleDisplay(ship);
        const maker = displayedManufacturer(ship);
        const price = shipLowestPrice(ship);
        const image = window.VOLT_SHIP_IMAGERY?.get(ship.id);
        const owned = isInHangar(ship.id);
        const hangarTitle = owned ? i18nT('ships.hangarRemove', '격납고에서 제거') : i18nT('ships.hangarAdd', '격납고에 추가');
        const comparing = shipCompareState.has(ship.id);
        return el('tr', { 'data-ship-id': ship.id, 'data-canonical-role': canonicalRole(ship) || '' },
            el('th', { scope: 'row', class: 'ship-list-name' }, el('span', { class: 'ship-row-main' },
                el('span', { class: `ship-photo ship-row-thumb${image ? '' : ' ship-photo-empty'}`, 'aria-hidden': 'true' },
                    image ? el('img', { 'data-ship-image': '', src: image.thumbnail.path, width: image.thumbnail.width, height: image.thumbnail.height, alt: '', loading: 'lazy', decoding: 'async' }) : null),
                el('span', { class: 'ship-row-title' },
                    el('button', { type: 'button', class: 'ship-name-btn', 'data-open-ship-id': ship.id, 'aria-label': `${name} ${i18nT('ships.viewDetail', '상세 보기')}` }, name),
                    secondary ? el('span', { class: 'ship-row-en' }, secondary) : null,
                    // 휴대폰 목록의 한 줄 요약: 잘려도 쓸모 있는 역할을 앞에 둔다(역할 · 크기 · 제조사). 전체 글은 title 로도 남긴다.
                    el('span', { class: 'ship-row-meta', title: [role, size, maker].filter(Boolean).join(' · ') }, [role, size, maker].filter(Boolean).join(' · '))))),
            el('td', { class: 'is-wide' }, maker),
            el('td', { class: 'is-wide' }, size || '—'),
            el('td', { class: 'is-wide' }, role || '—'),
            el('td', { class: 'is-num' }, cargoDisplay(ship)),
            el('td', { class: 'is-num is-mid' }, crewDisplay(ship)),
            el('td', { class: 'is-num is-wide' }, price === null ? '—' : fmtInt(price)),
            el('td', { class: 'ship-list-actions' },
                el('button', { class: `hangar-toggle-btn${owned ? ' owned' : ''}`, type: 'button', 'data-hangar-ship-id': ship.id, 'aria-label': hangarTitle, title: hangarTitle }, hangarGlyph(owned)),
                el('button', { class: `ship-compare-toggle is-compact${comparing ? ' active' : ''}`, type: 'button', 'data-compare-ship-id': ship.id, 'aria-pressed': String(comparing), 'aria-label': `${en ? 'Compare' : '비교'}: ${name}` }, en ? 'Compare' : '비교')));
    }
    function showMoreShips() {
        const container = document.getElementById('ships-grid');
        if (!container) return;
        const previousCount = container.querySelectorAll('[data-ship-id]').length;
        const ships = getVisibleShips();
        const pager = container.querySelector('.ships-pager');
        shipPaging.count = previousCount + SHIP_PAGE_SIZE;
        // 이미 그린 것은 그대로 두고 새 묶음만 이어 붙인다 — 전체를 다시 그리면 화면이 튄다.
        if (!pager || shipListKey() !== shipPaging.key) { renderShips(); }
        else {
            const next = ships.slice(previousCount, shipPaging.count);
            const body = container.querySelector('.ship-list tbody');
            if (body) body.append(...next.map(shipRowNode));
            else pager.before(shipFragment(next.map((ship) => shipCardHtml(ship, false)).join('')));
            pager.replaceWith(shipPagerNode(previousCount + next.length, ships.length));
            shipTotal = ships.length;
            writeShipHash();
        }
        // 새로 나타난 첫 함선으로 초점을 옮겨 키보드·화면 낭독기 사용자가 이어서 볼 수 있게 한다(화면은 움직이지 않는다).
        container.querySelectorAll('[data-ship-id]')[previousCount]?.querySelector('.ship-name-btn')?.focus({ preventScroll: true });
    }
    // ── 적용한 필터: 지울 수 있는 칩(사람이 읽는 이름) ──────────────────────────────────────────
    function activeShipFilters() {
        const filters = [];
        const add = (kind, value, label) => { filters.push({ kind, value: String(value), label }); };
        if (shipState.manufacturer !== 'all') {
            const maker = getShipManufacturers().find((entry) => entry.key === shipState.manufacturer);
            add('mfr', shipState.manufacturer, maker ? maker.label : shipState.manufacturer);
        }
        for (const key of shipState.sizeTags) add('size', key, taxoTagLabel('size', key));
        if (shipState.activity) add('act', shipState.activity, taxoTagLabel('activity', shipState.activity));
        for (const key of shipState.roleTags) add('role', key, taxoTagLabel('role', key));
        if (shipState.detailRole) add('drole', shipState.detailRole, roleLabel(shipState.detailRole));
        if (shipState.cargoMin > 0) add('cargo', shipState.cargoMin, `${shipState.cargoMin}\u00a0SCU+`);
        if (shipState.hideUnreleased) add('unrel', 1, i18nT('ships.hideUnreleased', '미구현 제외'));
        if (shipState.hangarOnly) add('hangar', 1, i18nT('ships.hangarOnly', '내 격납고만'));
        if (shipState.marketOnly) add('market', 1, i18nT('ships.marketOnly', '인게임 구매/대여 가능'));
        return filters;
    }
    function removeShipFilter(kind, value) {
        if (kind === 'mfr') shipState.manufacturer = 'all';
        else if (kind === 'size') shipState.sizeTags = shipState.sizeTags.filter((key) => key !== value);
        else if (kind === 'role') shipState.roleTags = shipState.roleTags.filter((key) => key !== value);
        else if (kind === 'act') { shipState.activity = ''; shipState.detailRole = ''; }
        else if (kind === 'drole') shipState.detailRole = '';
        else if (kind === 'cargo') shipState.cargoMin = 0;
        else if (kind === 'unrel') shipState.hideUnreleased = false;
        else if (kind === 'hangar') shipState.hangarOnly = false;
        else if (kind === 'market') shipState.marketOnly = false;
        else if (kind === 'all') {
            Object.assign(shipState, { manufacturer: 'all', sizeTags: [], roleTags: [], activity: '', detailRole: '', cargoMin: 0, hideUnreleased: false, hangarOnly: false, marketOnly: false });
        }
    }
    function renderShipActiveFilters() {
        const host = document.getElementById('ship-active-filters');
        if (!host) return;
        const en = currentLang() === 'en';
        const filters = activeShipFilters();
        host.hidden = filters.length === 0;
        const chips = filters.map((filter) => el('button', {
            type: 'button', class: 'v-chip is-removable', 'data-ship-chip': filter.kind, 'data-ship-chip-value': filter.value,
            'aria-label': en ? `${filter.label}: remove filter` : `${filter.label} 필터 해제`,
        }, el('span', null, filter.label), el('span', { class: 'v-chip-x', 'aria-hidden': 'true' }, '×')));
        if (filters.length > 1) chips.push(el('button', { type: 'button', class: 'ship-chip-clear', 'data-ship-chip': 'all', 'data-ship-chip-value': '' }, en ? 'Clear all' : '모두 지우기'));
        host.replaceChildren(...chips);
    }
    function handleShipChipClick(event) {
        const chip = event.target.closest('[data-ship-chip]');
        if (!chip) return;
        const host = chip.parentElement;
        const index = [...host.children].indexOf(chip);
        removeShipFilter(chip.dataset.shipChip, chip.dataset.shipChipValue);
        syncShipControls();
        renderShips();
        // 지운 칩 자리의 다음 칩, 없으면 필터 단추로 초점을 옮긴다.
        const next = host.children[Math.min(index, host.children.length - 1)];
        (next || document.getElementById('ship-advanced-toggle'))?.focus({ preventScroll: true });
    }
    function renderShipCompareBar() {
        const bar = document.getElementById('ship-compare-bar');
        const summary = document.getElementById('ship-compare-summary');
        const openButton = document.getElementById('ship-compare-open');
        if (!bar || !summary || !openButton) return;
        const en = currentLang() === 'en';
        summary.textContent = en ? `${shipCompareState.size} / 3 selected` : `${shipCompareState.size} / 3척 선택`;
        bar.hidden = shipCompareState.size === 0;
        openButton.disabled = shipCompareState.size < 2;
        const names = document.getElementById('ship-compare-names');
        names?.replaceChildren(...[...shipCompareState].map((id) => {
            const ship = getShipById(id);
            if (!ship) return null;
            const name = getShipDisplayName(ship);
            return el('button', { type: 'button', class: 'ship-compare-chip', 'data-compare-remove': id, 'aria-label': en ? `${name}: remove from compare` : `${name} 비교에서 빼기` },
                el('span', null, name), el('span', { 'aria-hidden': 'true' }, '×'));
        }));
    }
    function renderShipPlannerButton(ship) {
        if (!isPlannerEligibleShip(ship)) return '';
        return `<button class="ship-planner-toggle" type="button" data-use-planner-ship-id="${escapeHtml(ship.id)}">${escapeHtml(i18nT('ships.usePlanner', '\ubb34\uc5ed\ud50c\ub798\ub108\uc5d0\uc11c \uc0ac\uc6a9'))}</button>`;
    }
    // 별 기호(☆ · ★)는 글자 노드로 두지 않고 CSS 가 그린다(css/styles.css .v-glyph): 별 단추의 이름은 aria-label 하나뿐이다.
    function hangarGlyph(owned) { return el('span', { class: 'v-glyph', 'aria-hidden': 'true', 'data-glyph': owned ? '★' : '☆' }); }
    function renderHangarToggleButton(ship, label = false) {
        const owned = isInHangar(ship.id);
        const title = owned ? i18nT('ships.hangarRemove', '\uaca9\ub0a9\uace0\uc5d0\uc11c \uc81c\uac70') : i18nT('ships.hangarAdd', '\uaca9\ub0a9\uace0\uc5d0 \ucd94\uac00');
        const text = label ? (owned ? i18nT('ships.hangarOwned', '\uaca9\ub0a9\uace0\uc5d0 \uc788\uc74c') : i18nT('ships.hangarAdd', '\uaca9\ub0a9\uace0\uc5d0 \ucd94\uac00')) : hangarGlyph(owned).outerHTML;
        return `<button class="hangar-toggle-btn${owned ? ' owned' : ''}${label ? ' modal-hangar-btn' : ''}" type="button" data-hangar-ship-id="${escapeHtml(ship.id)}" aria-label="${label && owned ? `${text} · ${title}` : title}" title="${title}">${text}</button>`;
    }
    function setupShipControls() {
        const search = document.getElementById('ship-search');
        const manufacturer = document.getElementById('ship-manufacturer');
        const hideUnreleased = document.getElementById('ship-hide-unreleased');
        const sort = document.getElementById('ship-sort');
        // priceUsd 제거(D4): ON이면 가격 정렬 옵션을 제거한다. OFF는 그대로.
        if (sort) {
            sort.querySelectorAll('option[value^="price"]').forEach((opt) => { opt.remove(); });
            if (String(sort.value).startsWith('price')) sort.value = 'name-asc';
        }
        const grid = document.getElementById('ships-grid');
        const purpose = document.getElementById('ship-purpose');
        const hangarOnly = document.getElementById('ship-hangar-only');
        const tagFilters = document.getElementById('ship-tag-filters');
        const advancedToggle = document.getElementById('ship-advanced-toggle');
        const filterReset = document.getElementById('ship-filter-reset');
        const cargoButtons = [...document.querySelectorAll('.cargo-filter-btn')];
        if (!search || !manufacturer || !hideUnreleased || !sort || !grid || !purpose) return;
        // role 이관(PM): purpose(VOLT 편집 분류 프리셋)는 ON에서 숨긴다 — focus/tags(D7)와 동일 취급.
        //   ON 필터는 canonical role 칩으로 대체된다(재구성은 새 VOLT 편집을 낳아 계약 위반). OFF는 완전 불변.
        (purpose.closest('.ship-advanced-row') || purpose).hidden = true;
        shipState.purpose = '';
        grid.addEventListener('click', (event) => {
            if (event.target.closest('[data-ships-more]')) showMoreShips();
            else if (event.target.closest('[data-ship-reset]')) { resetShipState(); search.focus({ preventScroll: true }); }
            const sortButton = event.target.closest('[data-ship-sort]');
            if (sortButton) {
                // 같은 머리를 다시 누르면 방향을 뒤집는다. 정렬 선택 상자와 같은 상태를 쓴다.
                const [field, direction] = shipState.sort.split('-');
                const key = sortButton.dataset.shipSort;
                shipState.sort = `${key}-${field === key && direction === 'asc' ? 'desc' : 'asc'}`;
                syncShipControls();
                renderShips();
            }
        });
        // 보기 방식(카드/목록): 고른 값을 기억하고 주소에도 적는다.
        document.querySelector('.ship-density')?.addEventListener('click', (event) => {
            const button = event.target.closest('[data-ship-density]');
            if (!button || button.dataset.shipDensity === currentShipView()) return;
            setShipView(button.dataset.shipDensity, true);
            renderShips();
        });
        // 필터 창: 넓은 화면은 단추 아래 팝오버, 휴대폰은 아래에서 올라오는 시트(초점 가둠 · Esc · 닫으면 단추로 초점).
        const filterPanel = document.getElementById('ship-filter-panel');
        if (filterPanel && advancedToggle && window.VOLT_HELPER?.sheet) window.VOLT_HELPER.sheet(filterPanel, advancedToggle);
        document.getElementById('ship-active-filters')?.addEventListener('click', handleShipChipClick);
        document.getElementById('ship-compare-names')?.addEventListener('click', (event) => {
            const chip = event.target.closest('[data-compare-remove]');
            if (!chip) return;
            shipCompareState.delete(chip.dataset.compareRemove);
            syncCompareButtons();
            (document.querySelector('#ship-compare-names button') || document.getElementById('ships-grid')?.querySelector('.ship-name-btn'))?.focus({ preventScroll: true });
        });
        // 제조사 선택은 넓은 화면에서는 도구막대, 휴대폰에서는 필터 시트 안에 둔다(같은 요소를 옮긴다).
        const placeManufacturer = () => {
            const slot = document.getElementById('ship-filter-mfr');
            if (!slot) return;
            if (compactShipList.matches) slot.append(manufacturer);
            else search.after(manufacturer);
        };
        placeManufacturer();
        // 화면 폭이 휴대폰↔넓은 화면으로 바뀌면(회전 등) 기본 보기 방식과 제조사 자리를 다시 맞춘다.
        compactShipList.addEventListener('change', () => { placeManufacturer(); renderShips(); });
        window.addEventListener('hashchange', onShipLocationChange);
        window.addEventListener('popstate', onShipLocationChange);
        const initial = window.VOLT_HELPER?.parseHash();
        if (initial?.section === 'ships' && Object.keys(initial.params).length) { applyShipHash(initial.params); syncShipControls(); }
        syncRankTab(); // wave1:ranking
        tagFilters?.addEventListener('click', handleShipTagFilterClick);
        // ON 전용 역할 콤보박스: 위임 리스너(빌드는 renderRoleSelect가 1회). 타이핑=옵션 필터만(그리드 재렌더 없음).
        if (tagFilters) {
            tagFilters.addEventListener('input', (event) => {
                if (event.target.id === 'ship-role-search') { openRoleListbox(); filterRoleOptions(event.target.value); }
            });
            tagFilters.addEventListener('keydown', handleRoleSelectKeydown);
            tagFilters.addEventListener('click', handleRoleSelectClick);
            document.addEventListener('click', (event) => {
                const root = roleSelectRoot();
                if (root && root.dataset.open === 'true' && !event.target.closest('.ship-role-select')) closeRoleListbox();
            });
        }
        // 한 글자마다 그리드 전체를 다시 그리지 않게 150ms 묶고, 한글 조합 중에는 기다린다(gear.js와 같은 방식).
        // 첫 입력은 바로 그리고, 이어지는 입력은 150ms 동안 모아 마지막에 한 번 그린다.
        let searchTimer = 0;
        let searchPending = false;
        let searchComposing = false;
        const searchWindow = () => {
            searchTimer = window.setTimeout(() => {
                searchTimer = 0;
                if (!searchPending) return;
                searchPending = false;
                renderShips();
                searchWindow();
            }, 150);
        };
        const applySearch = () => {
            // 검색어 상태는 바로 바꿔 둔다(다른 컨트롤이 먼저 다시 그려도 입력이 되돌아가지 않게).
            shipState.query = search.value;
            if (searchTimer) { searchPending = true; return; }
            renderShips();
            searchWindow();
        };
        search.addEventListener('compositionstart', () => { searchComposing = true; });
        search.addEventListener('compositionend', () => { searchComposing = false; applySearch(); });
        search.addEventListener('input', (event) => { if (searchComposing || event.isComposing) return; applySearch(); });
        manufacturer.addEventListener('change', () => { shipState.manufacturer = manufacturer.value; renderShips(); });
        hideUnreleased.addEventListener('change', () => { shipState.hideUnreleased = hideUnreleased.checked; syncShipControls(); renderShips(); });
        sort.addEventListener('change', () => { shipState.sort = sort.value; renderShips(); });
        // 카드 본문 클릭은 그리드 위임으로 처리. 키보드 접근은 카드 내 함선명 버튼(.ship-name-btn,
        // data-open-ship-id → handleShipPlannerActions)이 담당한다 — a11y: 카드 자체는 인터랙티브 role 없음.
        grid.addEventListener('click', openShipFromEvent);
        purpose.addEventListener('change', () => applyShipPurpose(purpose.value));
        cargoButtons.forEach((button) => {
            button.addEventListener('click', () => {
                shipState.cargoMin = Number(button.dataset.cargoMin) || 0;
                syncShipControls();
                renderShips();
            });
        });
        hangarOnly?.addEventListener('change', () => {
            shipState.hangarOnly = hangarOnly.checked;
            syncShipControls();
            renderShips();
        });
        const marketOnly = document.getElementById('ship-market-only');
        marketOnly?.addEventListener('change', () => {
            shipState.marketOnly = marketOnly.checked;
            syncShipControls();
            renderShips();
        });
        filterReset?.addEventListener('click', () => resetShipState());
        document.addEventListener('click', handleShipPlannerActions);
        setupShipCompareControls();
    }
    function handleShipTagFilterClick(event) {
        const clearButton = event.target.closest('[data-ship-tag-clear]');
        if (clearButton) {
            shipState.selectedTags = [];
            shipState.purpose = '';
            syncShipControls();
            renderShips();
            return;
        }
        const button = event.target.closest('[data-ship-tag-filter]');
        if (!button) return;
        const tag = button.getAttribute('data-ship-tag-filter');
        shipState.selectedTags = shipState.selectedTags.includes(tag)
            ? shipState.selectedTags.filter((value) => value !== tag)
            : [...shipState.selectedTags, tag];
        // 목적별 추천으로 선택된 태그를 직접 해제하면 추천 모드도 함께 종료한다.
        if (shipState.purpose && !shipState.selectedTags.includes(shipState.purpose)) shipState.purpose = '';
        syncShipControls();
        renderShips();
    }
    function handleShipPlannerActions(event) {
        // wave1:ranking — 상세 · 비교 창 안의 순위 · 표 · 크기 비교 링크: 창을 닫고 그 주소로 간다.
        const rankLink = event.target.closest('#global-modal a[data-ship-rank-link]');
        if (rankLink) {
            event.preventDefault();
            const target = rankLink.getAttribute('href');
            document.querySelector('#global-modal .modal-close')?.click();
            window.location.hash = target;
            return;
        }
        const hangarButton = event.target.closest('[data-hangar-ship-id]');
        if (hangarButton) {
            event.preventDefault();
            event.stopPropagation();
            handleHangarToggle(hangarButton);
            return;
        }
        const plannerButton = event.target.closest('[data-use-planner-ship-id]');
        if (plannerButton) {
            event.preventDefault();
            useShipInPlanner(plannerButton.getAttribute('data-use-planner-ship-id'));
            return;
        }
        const openButton = event.target.closest('[data-open-ship-id]');
        if (!openButton) return;
        event.preventDefault();
        const ship = getShipById(openButton.getAttribute('data-open-ship-id'));
        if (ship) openShipModal(ship);
    }
    function handleHangarToggle(button) {
        const shipId = button.getAttribute('data-hangar-ship-id');
        const ship = getShipById(shipId);
        if (!ship) return;
        // 단추에 보이는 대로 한다: 저장한 목록이 늦게 도착하면 '격납고에 추가'가 보이는 함선이 이미 목록에 있을 수 있다.
        const owned = !button.classList.contains('owned');
        setInHangar(shipId, owned);
        document.querySelectorAll(`[data-hangar-ship-id="${CSS.escape(shipId)}"]`).forEach((item) => {
            item.classList.toggle('owned', owned);
            const label = item.classList.contains('modal-hangar-btn');
            if (label) item.textContent = owned ? i18nT('ships.hangarOwned', '\uaca9\ub0a9\uace0\uc5d0 \uc788\uc74c') : i18nT('ships.hangarAdd', '\uaca9\ub0a9\uace0\uc5d0 \ucd94\uac00');
            else item.replaceChildren(hangarGlyph(owned));
            const title = owned ? i18nT('ships.hangarRemove', '\uaca9\ub0a9\uace0\uc5d0\uc11c \uc81c\uac70') : i18nT('ships.hangarAdd', '\uaca9\ub0a9\uace0\uc5d0 \ucd94\uac00');
            // 모달 버튼은 글자(격납고에 있음)가 보이므로 읽어 주는 이름도 그 글자로 시작한다 (WCAG 2.5.3).
            item.setAttribute('aria-label', label && owned ? `${item.textContent} · ${title}` : title);
            item.setAttribute('title', title);
        });
        if (shipState.hangarOnly) renderShips();
    }
    function applyShipPurpose(purpose) {
        shipState.purpose = purpose;
        shipState.selectedTags = purpose ? [purpose] : [];
        syncShipControls();
        renderShips();
    }
    function renderShipPurposeSummary(visibleCount = getVisibleShips().length) {
        const container = document.getElementById('ship-recommendation-summary');
        if (!container) return;
        const copy = SHIP_PURPOSE_COPY[shipState.purpose];
        if (!copy) {
            container.hidden = true;
            container.innerHTML = '';
            return;
        }
        container.hidden = false;
        const purposeLabel = shipCat(shipState.purpose);
        const heading = currentLang() === 'en' ? `${purposeLabel} picks` : `${purposeLabel} 추천`;
        const countText = currentLang() === 'en' ? `${visibleCount} ships` : `${visibleCount}척`;
        container.innerHTML = `
            <strong>${escapeHtml(heading)}</strong>
            <p>${escapeHtml(tx(copy, 'criterion'))}</p>
            <div>
                <span>${escapeHtml(i18nT('ships.currentPicks', '현재 추천 함선'))}</span>
                <b>${escapeHtml(countText)}</b>
            </div>
            <small>${escapeHtml(tx(copy, 'useCase'))}</small>`;
    }
    function renderShipResultsSummary(visibleCount) {
        const container = document.getElementById('ship-results-summary');
        if (!container) return;
        const label = i18nT('ships.resultsLabel', '검색 결과');
        // null = 아직 불러오는 중(0척으로 보이지 않게).
        const count = visibleCount === null ? '…' : currentLang() === 'en'
            ? `${visibleCount} ${i18nT('ships.resultsUnit', 'ships')}`
            : `${visibleCount}${i18nT('ships.resultsUnit', '척')}`;
        const labelElement = document.createElement('span');
        const countElement = document.createElement('strong');
        labelElement.textContent = label;
        countElement.textContent = count;
        container.replaceChildren(labelElement, countElement);
    }
    function setupShipCompareControls() {
        const grid = document.getElementById('ships-grid');
        const clearButton = document.getElementById('ship-compare-clear');
        const openButton = document.getElementById('ship-compare-open');
        if (!grid || !clearButton || !openButton) return;
        grid.addEventListener('click', handleShipCompareToggle);
        clearButton.addEventListener('click', clearShipComparison);
        openButton.addEventListener('click', openShipComparison);
    }
    function resetShipState() {
        shipState.manufacturer = 'all';
        shipState.hideUnreleased = false;
        shipState.query = '';
        shipState.sort = 'name-asc';
        shipState.purpose = '';
        shipState.cargoMin = 0;
        shipState.hangarOnly = false;
        shipState.marketOnly = false;
        shipState.selectedTags = [];
        shipState.sizeTags = [];
        shipState.roleTags = [];
        shipState.detailRole = '';
        shipState.activity = '';
        syncShipControls();
        renderShips();
    }
    function syncShipControls() {
        const search = document.getElementById('ship-search');
        const manufacturer = document.getElementById('ship-manufacturer');
        const hideUnreleased = document.getElementById('ship-hide-unreleased');
        const sort = document.getElementById('ship-sort');
        const purpose = document.getElementById('ship-purpose');
        const hangarOnly = document.getElementById('ship-hangar-only');
        if (search) search.value = shipState.query;
        if (manufacturer) manufacturer.value = shipState.manufacturer;
        if (hideUnreleased) hideUnreleased.checked = shipState.hideUnreleased;
        if (sort) sort.value = shipState.sort;
        if (purpose) purpose.value = shipState.purpose;
        if (hangarOnly) hangarOnly.checked = shipState.hangarOnly;
        const marketOnly = document.getElementById('ship-market-only');
        if (marketOnly) marketOnly.checked = shipState.marketOnly;
        document.querySelectorAll('.cargo-filter-btn').forEach((button) => {
            const isActive = Number(button.dataset.cargoMin) === shipState.cargoMin;
            button.classList.toggle('active', isActive);
            button.setAttribute('aria-pressed', String(isActive));
        });
    }
    function openShipFromEvent(event) {
        // 함선명 버튼(data-open-ship-id)은 문서 레벨 핸들러가 처리하므로 이중 오픈 방지를 위해 제외
        if (event.target.closest('[data-compare-ship-id], [data-use-planner-ship-id], [data-hangar-ship-id], [data-open-ship-id]')) return;
        const card = event.target.closest('[data-ship-id]');
        if (!card) return;
        event.preventDefault();
        const ship = getShipById(card.getAttribute('data-ship-id'));
        if (ship) openShipModal(ship);
    }
    function handleShipCompareToggle(event) {
        const button = event.target.closest('[data-compare-ship-id]');
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        const shipId = button.getAttribute('data-compare-ship-id');
        if (shipCompareState.has(shipId)) {
            shipCompareState.delete(shipId);
        } else if (shipCompareState.size < 3) {
            shipCompareState.add(shipId);
        } else {
            showToast(i18nT('ships.compareMax', '함선 비교는 최대 3척까지 가능합니다.'));
        }
        // 그리드 전체를 다시 그리지 않고 버튼만 바꾼다 — 스크롤 위치와 초점(누른 버튼)이 그대로 남는다.
        syncCompareButtons();
    }
    function syncCompareButtons() {
        document.querySelectorAll('#ships-grid [data-compare-ship-id]').forEach((button) => {
            const selected = shipCompareState.has(button.getAttribute('data-compare-ship-id'));
            button.classList.toggle('active', selected);
            button.setAttribute('aria-pressed', String(selected));
            if (!button.classList.contains('is-compact')) button.textContent = selected ? i18nT('ships.compareRemove', '비교 제거') : i18nT('ships.compareAdd', '비교 추가');
        });
        renderShipCompareBar();
    }
    function clearShipComparison() {
        shipCompareState.clear();
        syncCompareButtons();
    }
    const stockAsset = '/data/loadout/stock-comparison.json' + new URL(document.currentScript?.src || location.href).search;
    let stockRequest;
    function openComparisonIds(ids) {
        const selected = [...new Set(ids)].filter(id => getShipById(id)).slice(0, 3);
        if (selected.length < 2) return;
        shipCompareState.clear();
        selected.forEach(id => { shipCompareState.add(id); });
        renderShips();
        openShipComparison();
    }
    async function fillStockComparison(panel, ships) {
        const en = currentLang() === 'en';
        try {
            stockRequest ??= fetch(stockAsset).then(response => {
                if (!response.ok) throw Error('stock');
                return response.json();
            }).catch(error => { stockRequest = null; throw error; });
            const stock = await stockRequest;
            if (!panel.isConnected) return;
            const records = ships.map(ship => stock.ships[ship.id]);
            const cell = (row, tag, value) => {
                const entry = document.createElement(tag);
                entry.textContent = value;
                row.append(entry);
                return entry;
            };
            const table = document.createElement('table');
            table.className = 'ship-compare-table';
            const head = table.createTHead().insertRow();
            cell(head, 'th', en ? 'Stock loadout' : '기본 장착 상태');
            ships.forEach(ship => { cell(head, 'th', getShipDisplayName(ship)); });
            const body = table.createTBody();
            const metrics = [['pilot','조종사 순간 DPS','Pilot burst DPS'],['sustain','조종사 지속 DPS','Pilot sustained DPS'],
                ['turret','포탑 순간 DPS','Turret burst DPS'],['shield','실드 총량 (HP)','Shield HP'],['regen','실드 재생 (HP/s)','Shield regen (HP/s)'],['armor','장갑 내구도 (HP)','Armor HP']];
            const format = new Intl.NumberFormat(en ? 'en' : 'ko', { maximumFractionDigits: 1 });
            for (const [key, ko, english] of metrics) {
                const row = body.insertRow();
                cell(row, 'th', en ? english : ko).scope = 'row';
                const values = records.map(record => record?.[key]);
                // 자료가 있는 함선끼리만 견준다 — 자료 없는 함선이 끼어도 '가장 높음' 표시가 남는다.
                const known = values.filter(Number.isFinite);
                for (const value of values) {
                    const td = cell(row, 'td', value == null ? '—' : format.format(value));
                    if (Number.isFinite(value) && value === Math.max(...known) && known.some(other => other < value)) {
                        td.classList.add('compare-winner');
                        td.append(' ');
                        const note = cell(td, 'small', en ? 'Highest' : '가장 높음');
                        note.className = 'stock-best';
                    }
                }
            }
            const wrapper = document.createElement('div');
            wrapper.className = 'ship-compare-table-wrap';
            wrapper.tabIndex = 0;
            wrapper.setAttribute('role', 'group');
            wrapper.setAttribute('aria-label', currentLang() === 'en' ? 'Stock loadout' : '기본 장착 상태');
            wrapper.append(table);
            const details = document.createElement('details');
            cell(details, 'summary', en ? 'Compare installed components' : '장착 부품 비교');
            const label = document.createElement('label');
            const toggle = document.createElement('input');
            toggle.type = 'checkbox';
            toggle.checked = true;
            label.append(toggle, en ? ' Differences only' : ' 다른 부품만 보기');
            details.append(label);
            const partsTable = table.cloneNode(false);
            partsTable.append(head.parentElement.cloneNode(true));
            partsTable.tHead.rows[0].cells[0].textContent = en ? 'Component · size' : '부품 · 크기';
            const partsBody = partsTable.createTBody();
            const keys = [...new Set(records.flatMap(record => Object.keys(record?.equipment || {})))];
            const groups = { weapon: en ? 'Weapons' : '무장', shield: en ? 'Shields' : '실드',
                power: en ? 'Power plants' : '발전기', cooler: en ? 'Coolers' : '쿨러' };
            const renderParts = () => {
                partsBody.replaceChildren();
                for (const [group, title] of Object.entries(groups)) {
                    let started = false;
                    for (const id of keys.filter(id => stock.parts[id].group === group)) {
                        const counts = records.map(record => record ? record.equipment[id] || 0 : null);
                        if (toggle.checked && new Set(counts).size === 1) continue;
                        if (!started) {
                            cell(partsBody.insertRow(), 'th', title).colSpan = ships.length + 1;
                            started = true;
                        }
                        const part = stock.parts[id];
                        const row = partsBody.insertRow();
                        cell(row, 'th', (en ? part.en : part.ko) + (part.size == null ? '' : ' · S' + part.size)).scope = 'row';
                        counts.forEach(count => { cell(row, 'td', count == null ? '—' : String(count)); });
                    }
                }
                if (!partsBody.rows.length) cell(partsBody.insertRow(), 'td', en ? 'No components to show.' : '표시할 부품이 없습니다.').colSpan = ships.length + 1;
            };
            toggle.addEventListener('change', renderParts);
            renderParts();
            const partWrap = wrapper.cloneNode(false);
            partWrap.append(partsTable);
            details.append(partWrap);
            const hint = document.createElement('p');
            hint.textContent = en ? 'Sustained DPS includes cooling and recharge time. A dash means data is unavailable.' : '지속 DPS는 냉각·재충전 시간까지 포함한 초당 피해량입니다. —는 자료가 없는 항목입니다.';
            panel.replaceChildren(wrapper, hint, details);
        } catch {
            panel.textContent = en ? 'Stock loadout data unavailable.' : '기본 장착 자료를 불러오지 못했습니다.';
        }
    }
    function openShipComparison() {
        const ships = [...shipCompareState].map((id) => getShipById(id)).filter(Boolean);
        if (ships.length < 2) return;
        openModal(renderShipComparison(ships), true);
        loadShipRank().catch(() => {}); // wave1:ranking — 링크 줄의 배치(css/ship-rank.css)
        const panel = document.querySelector('[data-stock-comparison]');
        if (panel) fillStockComparison(panel, ships);
    }
    function renderShipComparison(ships) {
        const fields = [
            { label: i18nT('ships.mfr', '\uc81c\uc870\uc0ac'), key: 'manufacturer', format: (ship) => displayedManufacturer(ship) },
            { label: i18nT('ships.role', '\uc5ed\ud560'), key: 'role', format: (ship) => roleDisplay(ship) },
            // focus \uc81c\uac70(D7): ON\uc740 VOLT \ud3b8\uc9d1 \ubd84\ub958 \ud589\uc744 \ube44\uad50\ud45c\uc5d0\uc11c \ube80\ub2e4.
            { label: i18nT('ships.size', '\ud06c\uae30'), key: 'size', format: (ship) => shipSizeDisplay(ship) },
            { label: i18nT('ships.crew', '\uc2b9\ubb34\uc6d0'), key: 'crew', format: (ship) => crewDisplay(ship) },
            { label: i18nT('ships.cargo', '\ud654\ubb3c'), key: 'cargo', format: (ship) => cargoDisplay(ship), rawValue: (ship) => cargoValueNum(ship), numeric: true, higherIsBetter: true },
            // priceUsd: \ud50c\ub798\uadf8 ON\uc774\uba74 \uacf5\uac1c \ubaa8\ub378\uc5d0\uc11c \uc81c\uac70(D4). OFF\ub294 \ub808\uac70\uc2dc \uc720\uc9c0.
        ];
        return `<div class="modal-header">
                <div>
                    <h2>${escapeHtml(i18nT('ships.compareTitle', '\ud568\uc120 \ube44\uad50'))}</h2>
                </div>
                <button class="modal-close" type="button" aria-label="${escapeHtml(i18nT('ships.modalClose', '\ubaa8\ub2ec \ub2eb\uae30'))}">\u00d7</button>
            </div>
            <div class="modal-body">
                <section class="stock-comparison" data-stock-comparison aria-label="${currentLang() === 'en' ? 'Stock loadout' : '기본 장착 상태'}">${currentLang() === 'en' ? 'Loading stock loadouts…' : '기본 장착 자료를 불러오는 중…'}</section>
                ${renderShipComparisonSummary(ships)}
                <div class="ship-compare-table-wrap" tabindex="0" role="group" aria-label="${escapeHtml(i18nT('ships.compareTitle', '함선 비교'))}">
                    <table class="ship-compare-table">
                        <thead>
                            <tr>
                                <th scope="col">${escapeHtml(i18nT('ships.compareField', '\ud56d\ubaa9'))}</th>
                                ${ships.map((ship) => `<th scope="col">${escapeHtml(getShipDisplayName(ship))}</th>`).join('')}
                            </tr>
                        </thead>
                        <tbody>
                            ${fields.map((field) => renderComparisonRow(field, ships)).join('')}
                        </tbody>
                    </table>
                </div>
                ${renderShipCompareMore(ships)}
                <div class="ship-compare-tags">
                    ${ships.map((ship) => `<section>
                        <h3>${escapeHtml(getShipDisplayName(ship))}</h3>
                        <button class="btn btn-secondary ship-compare-use" type="button" data-open-ship-id="${escapeHtml(ship.id)}">${currentLang() === 'en' ? 'View details' : '상세 보기'}</button>
                        ${renderShipPlannerAction(ship, 'btn btn-secondary ship-compare-use')}
                    </section>`).join('')}
                </div>
            </div>`;
    }
    // wave1:ranking — 비교 창에서 같은 함선들을 표 · 크기 비교로 넘긴다(js/ship-rank.js).
    function renderShipCompareMore(ships) {
        const helper = window.VOLT_HELPER;
        if (!helper?.buildHash) return '';
        const ids = ships.map((ship) => ship.id).join(',');
        const en = currentLang() === 'en';
        return `<div class="ship-rank-app ship-rank-badges" role="group" aria-label="${en ? 'More ways to compare' : '다른 방법으로 비교'}">
                    <a class="v-chip" data-ship-rank-link href="${escapeHtml(helper.buildHash('ships', { tab: 'table', ids }))}">${en ? 'Compare in a table' : '표로 비교'}</a>
                    <a class="v-chip" data-ship-rank-link href="${escapeHtml(helper.buildHash('ships', { tab: 'size', ids }))}">${en ? 'Size comparison' : '크기 비교'}</a>
                </div>`;
    }
    function renderShipComparisonSummary(ships) {
        const cargoLeader = getShipByMetric(ships, (ship) => cargoValueNum(ship), 'max');
        const crewLeader = getShipByMetric(ships, (ship) => crewMin(ship), 'min');
        const largeOpsLeader = getShipByMetric(ships, (ship) => (crewMax(ship) == null ? null : cargoValueNum(ship) + crewMax(ship) * 10), 'max');
        // 소규모/입문: 최소 승무원이 가장 적은 함선. 같으면 화물이 많은 쪽.
        const fewestCrew = crewLeader ? crewMin(crewLeader) : null;
        const smallOpsLeader = getShipByMetric(ships.filter((ship) => fewestCrew != null && crewMin(ship) === fewestCrew), (ship) => cargoValueNum(ship), 'max');
        return `<section class="ship-compare-summary">
            <h3>${escapeHtml(i18nT('ships.compareSummary', '비교 요약'))}</h3>
            <div>
                ${renderComparisonSummaryItem(i18nT('ships.maxCargo', '최대 화물량'), cargoLeader)}
                ${renderComparisonSummaryItem(i18nT('ships.minCrew', '최소 인원 운용'), crewLeader)}
                ${renderComparisonSummaryItem(i18nT('ships.largeOps', '대형 작전'), largeOpsLeader)}
                ${renderComparisonSummaryItem(i18nT('ships.smallOps', '소규모/입문 운용'), smallOpsLeader)}
            </div>
        </section>`;
    }
    // 값을 모르는 함선(null)은 순위에서 뺀다. 모두 모르면 null → 요약에 '—'.
    function getShipByMetric(ships, getValue, direction) {
        const known = ships.map((ship) => ({ ship, value: getValue(ship) })).filter((entry) => entry.value != null && Number.isFinite(Number(entry.value)));
        return known.sort((left, right) => {
            const delta = Number(left.value) - Number(right.value);
            return direction === 'max' ? -delta : delta;
        })[0]?.ship || null;
    }
    function renderComparisonSummaryItem(label, ship) {
        return `<article><span>${escapeHtml(label)}</span><strong>${escapeHtml(ship ? getShipDisplayName(ship) : '—')}</strong></article>`;
    }
    function renderComparisonRow(field, ships) {
        const values = ships.map((ship) => {
            if (!field.numeric) return null;
            const value = field.rawValue?.(ship);
            if (value == null) return null;
            const raw = Number(value);
            return Number.isFinite(raw) ? raw : null;
        });
        const comparable = values.filter((value) => value !== null);
        const bestIndex = field.numeric && ships.length > 1 && comparable.length
            ? values.reduce((best, value, index) => {
                if (value === null) return best;
                if (best === -1) return index;
                const bestValue = values[best];
                return field.higherIsBetter ? (value > bestValue ? index : best) : (value < bestValue ? index : best);
            }, -1)
            : -1;
        const displays = ships.map((ship, index) => {
            const display = field.format(ship);
            const winner = field.numeric && index === bestIndex && values[index] !== null && comparable.some((value) => value < values[index]);
            return `<td class="${winner ? 'compare-winner' : ''}">${escapeHtml(display)}${winner ? ` <small class="stock-best">${currentLang() === 'en' ? 'Highest' : '가장 높음'}</small>` : ''}</td>`;
        }).join('');
        return `<tr class="${new Set(ships.map((ship) => field.format(ship))).size > 1 ? 'is-different' : ''}">
            <th scope="row">${escapeHtml(field.label)}</th>
            ${displays}
        </tr>`;
    }
    // ===== ShipDB 2.0 Live 레이어 (A-6) =====
    // data/ship-live-stats.js·ship-market.js는 A-4 matched 210척만 담는 표시 전용 레이어.
    // 레이어에 없는 함선(미출시/변형)은 아래 렌더러들이 빈 문자열을 반환해 기존 모달 그대로 표시된다.
    function getShipLiveStats(ship) { return (window.VOLT_SHIP_LIVE_STATS || {})[ship.id] || null; }
    function getShipLiveMarket(ship) { return (window.VOLT_SHIP_MARKET || {})[ship.id] || null; }
    function fmtInt(value) { return typeof value === 'number' && Number.isFinite(value) ? Math.round(value).toLocaleString('en-US') : null; }
    function fmtAuec(value) { const n = fmtInt(value); return n === null ? null : `${n}\u00a0aUEC`; }
    function fmtSpeed(value) { return typeof value === 'number' ? `${value.toLocaleString('en-US')} m/s` : null; }
    function fmtDegSec(value) { return typeof value === 'number' ? `${value} °/s` : null; }
    function fmtScu(value) { return typeof value === 'number' ? `${value.toLocaleString('en-US')}\u00a0SCU` : null; }
    // 배율 원본(1=감소 없음) → "n%" 감소 표기. A-2 damageReduction 정책.
    function fmtReduction(value) { return typeof value === 'number' ? `${Math.round((1 - value) * 100)}%` : null; }
    function fmtMinutesHms(minutes) {
        if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return null;
        const total = Math.round(minutes * 60);
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
    }
    function liveStatItem(label, value) {
        if (value === null || value === undefined || value === '') return '';
        return `<div class="ship-modal-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></div>`;
    }
    function shipModalDescription(ship, live) {
        const canonical = canonicalShip(ship);
        if (canonical?.source === 'rsi-official') {
            const description = currentLang() === 'en' ? canonical.descriptions?.en : canonical.descriptions?.ko;
            return description || officialMissingValue();
        }
        // 게임 파일에서 빠진 함선: 설명도 게임 자료라 없다. 왜 비어 있는지만 적는다.
        if (canonical?.gameMissing) {
            return currentLang() === 'en'
                ? `${gameMissingLabel(ship)}. Values read from the game (role, size, crew, cargo, speeds) are left empty; they are not carried over from an older build.`
                : `${gameMissingLabel(ship)}. 게임에서 읽는 값(역할 · 크기 · 승무원 · 화물 · 속도)은 비워 두었습니다. 이전 빌드의 값을 가져오지 않습니다.`;
        }
        // A-9 정책: EN 모드 = 게임 영문 설명 우선, KO 모드 = 한국어 패치 설명 우선.
        // 둘 다 없으면 기존 volt-data 설명(legacy)으로 폴백한다.
        if (currentLang() === 'en' && live?.descriptions?.en) return live.descriptions.en;
        if (currentLang() !== 'en' && live?.descriptions?.ko) return live.descriptions.ko;
        if (live?.source === 'game-files') return (currentLang() === 'en' ? live.descriptions?.en : '한국어 패치에 설명이 없어 영문을 표시합니다.\n' + (live.descriptions?.en || '')) || '';
        return tx(ship, 'description');
    }
    // 카드(외부)·모달(내부) 설명을 하나로 통합. live 레이어가 로드돼 있으면 게임 자료 설명,
    // 아직 로드 전이거나 미매칭 함선이면 기존 volt-data 설명으로 폴백한다.
    // (live는 지연 로드되므로 renderShipsSection이 로드 완료 후 한 번 더 렌더해 카드 설명을 갱신한다.)
    function shipDisplayDescription(ship) {
        return shipModalDescription(ship, getShipLiveStats(ship));
    }
    function renderShipLiveSummary(ship, live, market) {
        if (!live) return '';
        const purchase = market ? market.purchase : [];
        const lowest = purchase.length ? Math.min(...purchase.map((row) => row.price).filter((p) => typeof p === 'number')) : null;
        const items = [
            liveStatItem(i18nT('ships.live.size', '크기'), shipSizeDisplay(ship)),
            liveStatItem(i18nT('ships.live.crew', '승무원'), isGameMissingShip(ship) ? notInGameData() : live.crewSize),
            // 화물을 모르는 함선(자료에 null)은 칸을 빼지 않고 카드와 같은 말로 적는다.
            liveStatItem(i18nT('ships.live.cargo', '화물'), fmtScu(live.cargoScu) ?? (currentLang() === 'en' ? 'Not in game data' : '게임 자료에 없음')),
            liveStatItem(i18nT('ships.live.hp', 'HP'), fmtInt(live.hp)),
            liveStatItem(i18nT('ships.live.scm', 'SCM 속도'), fmtSpeed(live.speeds?.scm)),
            liveStatItem(i18nT('ships.live.nav', 'NAV 최고 속도'), fmtSpeed(live.speeds?.navMax)),
            liveStatItem(i18nT('ships.live.lowestPrice', '최저 구매가'), Number.isFinite(lowest) ? fmtAuec(lowest) : null),
            liveStatItem(i18nT('ships.live.purchaseCount', '구매처 수'), purchase.length || null)
        ].join('');
        if (!items) return '';
        return `<section class="ship-live-summary">
                <div class="ship-live-heading">
                    <h3>${escapeHtml(i18nT('ships.live.title', 'Live 상세 정보'))}</h3>
                    <span class="ship-live-meta">${currentLang() === 'en' ? 'Prices: UEX' : '가격 출처: UEX'}</span>
                </div>
                <div class="ship-modal-grid ship-live-grid">${items}</div>
                <p class="ship-live-meta">${escapeHtml(i18nT('ships.live.cargoScope', '화물량은 일반 화물칸 기준이며 채광용 광석 저장량과는 다릅니다.'))}</p>
            </section>`;
    }
    // 가게 이름 끝에 붙은 장소('Vantage Rentals - Lorville')가 옆의 장소 칸과 겹치면 한 번만 적는다.
    function marketShopName(row) {
        const shop = String(row.shop || '?');
        const cut = shop.lastIndexOf(' - ');
        const place = String(row.location || '');
        return cut > 0 && place && place.toLowerCase().startsWith(shop.slice(cut + 3).toLowerCase()) ? shop.slice(0, cut) : shop;
    }
    // 한국어 화면의 장소 이름은 무역 화면과 같은 게임 자료 표기('로어빌 [Lorville]')로 적는다. 표에 없는 곳은 원문 그대로.
    function marketPlaceName(location) {
        return (currentLang() !== 'en' && window.VOLT_LOCALIZATION?.marketPlaces?.[location]) || location;
    }
    // 줄이 많으면(대여소 30곳 등) '몇 곳 · 얼마부터' 한 줄로 접어 두고 누르면 펼친다.
    const MARKET_ROWS_OPEN = 6;
    function renderMarketBlock(title, rows, isRental) {
        if (!rows.length) return '';
        const sorted = [...rows].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
        const list = `<ul class="ship-market-list">${sorted.map((row) => renderMarketRow(row, isRental)).join('')}</ul>`;
        if (sorted.length <= MARKET_ROWS_OPEN) return `<h4>${escapeHtml(title)}</h4>${list}`;
        const en = currentLang() === 'en';
        const lowest = typeof sorted[0].price === 'number' ? fmtAuec(sorted[0].price) : null;
        const count = en ? `${sorted.length} places` : `${sorted.length}곳`;
        const from = lowest ? (en ? `from ${lowest}` : `${lowest}부터`) : '';
        return `<details class="ship-market-fold"><summary><span>${escapeHtml(title)}</span> ${escapeHtml([count, from].filter(Boolean).join(' · '))}</summary>${list}</details>`;
    }
    function renderMarketRow(row, isRental) {
        const parts = [
            `<strong class="ship-market-shop">${escapeHtml(marketShopName(row))}</strong>`,
            row.location ? `<span>${escapeHtml(marketPlaceName(row.location))}</span>` : '',
            `<span class="ship-market-price">${escapeHtml(typeof row.price === 'number' ? fmtAuec(row.price) : i18nT('ships.live.priceUnknown', '가격 미표기'))}</span>`,
            typeof row.available === 'number' ? `<span class="ship-market-stock">${escapeHtml(`${i18nT('ships.live.stockAvailable', '재고')} ${row.available}`)}</span>` : '',
            typeof row.unavailable === 'number' ? `<span class="ship-market-stock is-out">${escapeHtml(`${i18nT('ships.live.stockUnavailable', '미가용')} ${row.unavailable}`)}</span>` : ''
        ].filter(Boolean).join('<span class="ship-market-sep" aria-hidden="true">·</span>');
        return `<li class="ship-market-row${isRental ? ' is-rental' : ''}">${parts}</li>`;
    }
    function renderShipMarketPanel(live, market) {
        if (!live && !market) return '';
        const purchase = market ? market.purchase : [];
        const rentals = market ? market.rentals : [];
        let body;
        if (!purchase.length && !rentals.length) {
            body = `<p class="ship-market-empty">${escapeHtml(i18nT('ships.live.noMarket', '확인된 인게임 구매처 없음'))}</p>`;
        } else {
            body = renderMarketBlock(i18nT('ships.live.purchase', '구매'), purchase, false) + renderMarketBlock(i18nT('ships.live.rental', '대여'), rentals, true)
                + `<p class="ship-market-date">${escapeHtml(shipPriceNote())}</p>`;
        }
        return `<section class="ship-market-panel">
                <h3>${escapeHtml(i18nT('ships.live.marketTitle', '인게임 구매처'))}</h3>
                ${body}
            </section>`;
    }
    function liveDetailGroup(title, rows, note) {
        const items = rows
            .filter(([, value]) => value !== null && value !== undefined && value !== '')
            .map(([label, value]) => `<div class="ship-live-detail-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></div>`)
            .join('');
        if (!items) return '';
        const noteHtml = note ? `<p class="ship-live-detail-note" data-speeds-flag>${escapeHtml(note)}</p>` : '';
        return `<div class="ship-live-detail-group"><h4>${escapeHtml(title)}</h4>${items}${noteHtml}</div>`;
    }
    function renderShipLiveDetails(live) {
        if (!live) return '';
        const dims = live.dimensions || {};
        const dimText = [dims.length, dims.beam, dims.height].every((v) => typeof v === 'number')
            ? `${dims.length} × ${dims.beam} × ${dims.height} m`
            : null;
        const groups = [
            liveDetailGroup(i18nT('ships.live.speeds', '속도'), [
                [i18nT('ships.live.scm', '전투 속도(SCM)'), fmtSpeed(live.speeds?.scm)],
                [i18nT('ships.live.scmBoostFwd', '전투 부스트 속도(전진)'), fmtSpeed(live.speeds?.scmBoostForward)],
                [i18nT('ships.live.scmBoostBack', '전투 부스트 속도(후진)'), fmtSpeed(live.speeds?.scmBoostBackward)],
                [i18nT('ships.live.nav', '항행 최고 속도(NAV)'), fmtSpeed(live.speeds?.navMax)]
            ], live.speedsFlag === 'game-outlier' ? i18nT('ships.live.speedsOutlier', '게임 자료에 적힌 값 그대로입니다. 같은 계열 함선과 차이가 커서 실제 비행에서는 다를 수 있습니다. 속도 순위에서는 제외했습니다.') : null),
            liveDetailGroup(i18nT('ships.live.rotation', '회전'), [
                [currentLang() === 'en' ? 'Pitch' : '상하 회전(Pitch)', fmtDegSec(live.rotation?.pitch)],
                [currentLang() === 'en' ? 'Yaw' : '좌우 회전(Yaw)', fmtDegSec(live.rotation?.yaw)],
                [currentLang() === 'en' ? 'Roll' : '기울기(Roll)', fmtDegSec(live.rotation?.roll)]
            ]),
            liveDetailGroup(i18nT('ships.live.fuel', '연료'), [
                [i18nT('ships.live.fuelHydrogen', '수소 연료'), fmtScu(live.fuel?.hydrogenScu)],
                [i18nT('ships.live.fuelQuantum', '퀀텀 연료'), fmtScu(live.fuel?.quantumScu)]
            ]),
            liveDetailGroup(i18nT('ships.live.insurance', '보험'), [
                [i18nT('ships.live.claimTime', '클레임 시간'), fmtMinutesHms(live.insurance?.claimTime)],
                [i18nT('ships.live.expediteTime', '신속 처리 시간'), fmtMinutesHms(live.insurance?.expediteTime)],
                [i18nT('ships.live.expeditionFee', '신속 처리 비용'), fmtAuec(live.insurance?.expeditionFee)]
            ]),
            liveDetailGroup(i18nT('ships.live.dimensions', '크기/질량'), [
                [i18nT('ships.live.dimensionsLbh', '길이 × 폭 × 높이'), dimText],
                [i18nT('ships.live.mass', '질량'), fmtInt(live.massKg) ? `${fmtInt(live.massKg)} kg` : null]
            ]),
            liveDetailGroup(i18nT('ships.live.damageReduction', '피해 감소'), [
                [i18nT('ships.live.drPhysical', '물리'), fmtReduction(live.damageReduction?.physical)],
                [i18nT('ships.live.drEnergy', '에너지'), fmtReduction(live.damageReduction?.energy)],
                [i18nT('ships.live.drDistortion', '왜곡'), fmtReduction(live.damageReduction?.distortion)],
                [i18nT('ships.live.drFuse', '퓨즈 관통'), fmtReduction(live.damageReduction?.fuse)],
                [i18nT('ships.live.drComponent', '부품 관통'), fmtReduction(live.damageReduction?.component)]
            ])
        ].join('');
        if (!groups) return '';
        return `<details class="ship-live-details">
                <summary>${escapeHtml(i18nT('ships.live.details', '상세 스펙'))}</summary>
                <div class="ship-live-detail-groups">${groups}</div>
            </details>`;
    }
    // 모달 상단 기본 스펙 그리드. live 레이어가 있으면 크기/승무원/화물은
    // renderShipLiveSummary(게임 파일 기준)로 단일화하고 여기서는 중복 표기하지 않는다.
    // live가 없는 함선(미출시/변형)만 legacy volt-data 값으로 전부 폴백한다.
    function renderShipBaseGrid(ship, live) {
        const stat = (label, value) => `<div class="ship-modal-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></div>`;
        const items = [stat(i18nT('ships.role', '역할'), roleDisplay(ship) || (isGameMissingShip(ship) ? notInGameData() : ''))];
        if (!live) {
            items.push(stat(i18nT('ships.size', '크기'), shipSizeDisplay(ship)));
            items.push(stat(i18nT('ships.crew', '승무원'), crewDisplay(ship)));
            items.push(stat(i18nT('ships.cargo', '화물'), cargoDisplay(ship)));
        }
        return `<div class="ship-modal-grid">${items.join('')}</div>`;
    }
    // 로드아웃 자료는 게임에 출시된 함선에만 있다(data/loadout). RSI 공식 사양만 있는 함선과 출시 미확인 함선에는 단추를 그리지 않는다.
    function shipHasLoadout(ship) {
        const c = canonicalShip(ship);
        return Boolean(c) && c.source !== 'rsi-official' && c.catalogStatus !== 'unconfirmed' && c.gameMissing !== true;
    }
    let liveRefreshShipId = null;
    function openShipModal(ship, isLiveRefresh = false) {
        if (!isLiveRefresh) trackEvent('ship_modal_open', { shipId: ship?.id || '', shipName: ship?.name || '' });
        const officialUrl = getShipOfficialUrl(ship);
        const officialLabel = isRsiOfficialShip(ship) || ship.rsiUrl
            ? i18nT('ships.officialPage', 'RSI 공식 페이지')
            : i18nT('ships.shipMatrix', 'RSI 함선 매트릭스');
        const liveStats = getShipLiveStats(ship);
        const liveMarket = getShipLiveMarket(ship);
        const en = currentLang() === 'en';
        const canPlan = isPlannerEligibleShip(ship);
        // live 레이어 지연 로드 레이스: 아직 로드 전이면 로드 후 같은 함선 모달이 열려 있을 때만 다시 렌더한다.
        if (!isRsiOfficialShip(ship) && !liveStats && !liveMarket && typeof ensureShipLiveData === 'function') {
            liveRefreshShipId = ship.id;
            ensureShipLiveData().then(() => {
                if (liveRefreshShipId !== ship.id) return;
                if (!getShipLiveStats(ship) && !getShipLiveMarket(ship)) return; // 로드 실패 또는 레이어에 없는 함선(미출시)
                const modalRoot = document.getElementById('global-modal');
                // 그사이 다른 모달(비교·공지 등)이 열렸으면 덮어쓰지 않는다 — 같은 함선 상세일 때만 갱신.
                const sameShipModal = modalRoot?.querySelector(`.ship-reader-actions [data-hangar-ship-id="${CSS.escape(ship.id)}"]`);
                if (modalRoot?.classList.contains('active') && sameShipModal) openShipModal(ship, true);
            });
        }
        openModal(`<div class="modal-header ship-reader-header">
                <div>
                    <div class="ship-mfr">${escapeHtml(displayedManufacturer(ship))}</div>
                    <h2 class="modal-title">${escapeHtml(getShipDisplayName(ship))}</h2>
                    ${getShipSecondaryName(ship) ? `<p class="modal-subtitle-en">${escapeHtml(getShipSecondaryName(ship))}</p>` : ''}
                    ${renderModalStatus(ship)}
                </div>
                <button class="modal-close" type="button" aria-label="${escapeHtml(i18nT('ships.modalClose', '모달 닫기'))}">×</button>
            </div>
            <div class="modal-body ship-reader-body">
                ${renderShipPhoto(ship, true)}
                <div class="ship-reader-overview">
                    ${renderShipBaseGrid(ship, liveStats)}
                    ${renderShipLiveSummary(ship, liveStats, liveMarket)}
                </div>
                <aside class="ship-reader-market">${renderShipMarketPanel(liveStats, liveMarket)}</aside>
                <p class="ship-reader-description">${escapeHtml(shipModalDescription(ship, liveStats))}</p>
                ${renderShipLiveDetails(liveStats)}
                ${liveStats ? `<div class="ship-rank-app ship-rank-badges" data-ship-rank-badges="${escapeHtml(ship.id)}" hidden></div>` : ''}
                <div class="ship-reader-more">
                    ${canPlan ? `<button class="btn btn-secondary ship-modal-link" type="button" data-use-planner-ship-id="${escapeHtml(ship.id)}">${escapeHtml(i18nT('ships.usePlanner', '무역플래너에서 사용'))}</button>` : ''}
                    <button class="btn btn-secondary ship-modal-link" type="button" data-volt-open="ai" data-volt-ship-id="${escapeHtml(ship.id)}">${en ? 'Ask VOLT AI' : 'VOLT AI에 물어보기'}</button>
                    <button class="btn btn-secondary ship-modal-link" type="button" data-volt-open="fleet-ships" data-volt-ship-id="${escapeHtml(ship.id)}">${en ? 'Fleet owners' : '함대 보유 현황'}</button>
                    <a class="ship-modal-link ship-reader-official" href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(officialLabel)} ↗</a>
                </div>
                ${liveStats?.source === 'game-files' ? (window.VOLT_HELPER?.dataStampHtml?.({ gameVersion: liveStats.gameVersion }) || '') : ''}
            </div>
                <div class="ship-modal-actions ship-reader-actions">
                    ${canPlan ? `<button class="btn btn-primary ship-modal-link" type="button" data-volt-open="routes" data-volt-ship-id="${escapeHtml(ship.id)}">${en ? 'Find trade routes with this ship' : '이 함선으로 무역 경로 찾기'}</button>` : ''}
                    ${shipHasLoadout(ship) ? `<button class="btn ${canPlan ? 'btn-secondary' : 'btn-primary'} ship-modal-link" type="button" data-volt-open="loadout" data-volt-ship-id="${escapeHtml(ship.id)}">${en ? 'Open loadout' : '로드아웃에서 구성'}</button>` : ''}
                    ${renderHangarToggleButton(ship, true)}
                </div>`, true, { refresh: isLiveRefresh });
        // 창이 쌓은 뒤로 가기 칸에만 함선을 적는다(아래 칸의 목록 주소는 그대로) — 뒤로 가면 창만 닫히고 목록 주소로 돌아간다.
        if (!isLiveRefresh) { openShipId = ship.id; writeShipHash(); }
        if (liveStats) fillShipRankBadges(ship.id); // wave1:ranking
    }
    function renderShipPlannerAction(ship, className) {
        if (!isPlannerEligibleShip(ship)) return '';
        return `<button class="${escapeHtml(className)}" type="button" data-volt-open="routes" data-volt-ship-id="${escapeHtml(ship.id)}">${currentLang() === 'en' ? 'Find trade routes with this ship' : '이 함선으로 무역 경로 찾기'}</button><button class="${escapeHtml(className)}" type="button" data-use-planner-ship-id="${escapeHtml(ship.id)}">${escapeHtml(i18nT('ships.usePlanner', '무역플래너에서 사용'))}</button>`;
    }
    function getShipOfficialUrl(ship) {
        return canonicalShip(ship)?.sourceUrl || ship.rsiUrl || RSI_SHIP_MATRIX_URL;
    }

    window.VOLT_SHIPS = {
        init,
        renderShips,
        renderShipManufacturers,
        setupShipControls,
        setupShipCompareControls,
        resetShipState,
        syncShipControls,
        openShipModal,
        onShipModalClosed,
        shipInAddress,
        syncShipAddress: () => { if (!openShipId) writeShipHash(); },
        openShipFromEvent,
        openComparisonIds,
        renderShipPurposeSummary,
    };
})();
