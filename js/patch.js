/**
 * VOLT 패치 변경 사항 (#patch) — window.VOLT_PATCH  (wave2a:patch-changes)
 *
 * 게임 빌드마다 게임 파일(Data.p4k)에서 뽑은 자료가 이전 빌드와 견주어 무엇이 추가 · 삭제 · 변경됐는지 보여 주는 읽는 화면이다.
 * 로드: index.html 에 없다. #patch 를 처음 열 때 VOLT_HELPER.loadTool('patch') 이 받는다(js/helper-common.js TABS).
 * 자료: data/patch-changes/index.json(빌드 목록), data/patch-changes/<빌드>.json(변경 내용),
 *       data/build-info.json(빌드 → 공개 패치 이름). 만드는 곳: scripts/gamedata/refresh-all.mjs · patch-changes.mjs.
 *
 * 주소: #patch?b=<빌드>&c=<분류>&k=<added|removed|changed>&q=<찾을 말>   (모르는 값은 조용히 무시)
 *
 * 규칙
 * - 값은 자료 파일 그대로 보여 준다. 없는 값은 "게임 자료에 없음"으로 적고 0 으로 채우지 않는다.
 * - 공개 패치 이름은 data/build-info.json 에서 confirmed 인 것만 쓴다. 없으면 전체 빌드 번호를 적는다(짐작하지 않는다).
 * - 이름은 한국어 화면에서 게임 한국어 패치 이름(ko)을 먼저, 영문 원문을 함께 적는다.
 * - DOM 은 createElement/textContent 로만 만든다(HTML 문자열을 넣지 않는다).
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const el = H.el;
    const lang = () => (window.VOLT_I18N?.getLang?.() === 'en' ? 'en' : 'ko');
    const INDEX_URL = '/data/patch-changes/index.json';
    const BUILD_INFO_URL = '/data/build-info.json';
    const PAGE = 40;

    const CATEGORY_ORDER = ['ships', 'components', 'weapons', 'armor', 'blueprints', 'minerals', 'miningLocations', 'missions', 'commodities'];
    const KINDS = ['added', 'removed', 'changed'];

    const TEXT = {
        ko: {
            loading: '변경 사항을 불러오는 중…',
            loadFailed: '변경 사항을 불러오지 못했습니다.',
            retry: '다시 시도',
            noBuilds: '아직 비교한 게임 빌드가 없습니다.',
            notice: '설치된 게임 파일(Data.p4k)에서 뽑은 값만 이전 빌드와 비교합니다. 가격 · 재고(UEX)는 포함하지 않습니다. 한국어 이름은 게임 한국어 패치 표기를 따르며, 한국어 이름만 바뀐 것은 변경으로 세지 않습니다.',
            build: '비교할 빌드',
            buildPair: '{from} → {to}',
            patchName: '{patch} (빌드 {build})',
            buildOnly: '패치 이름 미정 (빌드 {version})',
            buildShortUnnamed: '빌드 {build} (이름 미정)',
            noPrevious: '이전 빌드 없음',
            current: '이번: {to}',
            compared: '비교 대상: {from}',
            generated: '{date} 비교',
            filters: '필터',
            category: '분류',
            allCategories: '전체 분류',
            kind: '변경 종류',
            allKinds: '전체',
            added: '추가',
            removed: '삭제',
            changed: '변경',
            search: '이름으로 찾기',
            searchPlaceholder: '함선 · 부품 · 장비 · 청사진 이름',
            summary: '분류별 요약',
            summaryLine: '추가 {added} · 삭제 {removed} · 변경 {changed}',
            notInData: '게임 자료에 없음',
            noChangesAtAll: '이 빌드에서는 비교한 게임 자료 값이 이전 빌드와 같습니다. 추가 · 삭제 · 변경된 항목이 없습니다.',
            noMatch: '선택한 필터에 맞는 변경 사항이 없습니다.',
            missingCategory: '이 분류는 한쪽 빌드의 자료가 없어 비교하지 못했습니다.',
            count: '{n}개',
            showMore: '{n}개 더 보기',
            field: '항목',
            before: '이전 값',
            after: '새 값',
            openShip: '함선DB에서 보기',
            openLoadout: '로드아웃에서 보기',
            openGear: '개인 장비에서 보기',
            openBlueprint: '제작에서 보기',
            contracts: '임무 수 {before} → {after}',
            resultCount: '변경 사항 {n}건',
        },
        en: {
            loading: 'Loading changes…',
            loadFailed: 'Could not load the changes.',
            retry: 'Retry',
            noBuilds: 'No game builds have been compared yet.',
            notice: 'Only values extracted from the installed game files (Data.p4k) are compared with the previous build. Prices and stock (UEX) are not included. Korean names follow the in-game Korean patch; a change to a Korean name alone is not counted.',
            build: 'Build to compare',
            buildPair: '{from} → {to}',
            patchName: '{patch} (build {build})',
            buildOnly: 'Patch name TBD (build {version})',
            buildShortUnnamed: 'build {build} (name TBD)',
            noPrevious: 'no previous build',
            current: 'This build: {to}',
            compared: 'Compared with: {from}',
            generated: 'compared {date}',
            filters: 'Filters',
            category: 'Category',
            allCategories: 'All categories',
            kind: 'Change type',
            allKinds: 'All',
            added: 'Added',
            removed: 'Removed',
            changed: 'Changed',
            search: 'Find by name',
            searchPlaceholder: 'Ship, component, gear or blueprint name',
            summary: 'Summary by category',
            summaryLine: '{added} added · {removed} removed · {changed} changed',
            notInData: 'Not in game data',
            noChangesAtAll: 'The compared game-file values in this build are the same as in the previous build. Nothing was added, removed or changed.',
            noMatch: 'No changes match the selected filters.',
            missingCategory: 'This category could not be compared because one of the builds has no data for it.',
            count: '{n}',
            showMore: 'Show {n} more',
            field: 'Field',
            before: 'Before',
            after: 'After',
            openShip: 'Open in Ship DB',
            openLoadout: 'Open in Loadout',
            openGear: 'Open in Personal Gear',
            openBlueprint: 'Open in Crafting',
            contracts: 'Missions {before} → {after}',
            resultCount: '{n} changes',
        },
    };
    const t = H.translator(TEXT);

    const CATEGORY_NAMES = {
        ships: { ko: '함선', en: 'Ships' },
        components: { ko: '함선 부품', en: 'Ship components' },
        weapons: { ko: '개인 무기', en: 'Personal weapons' },
        armor: { ko: '개인 방어구', en: 'Personal armor' },
        blueprints: { ko: '제작 청사진', en: 'Blueprints' },
        minerals: { ko: '광물', en: 'Minerals' },
        miningLocations: { ko: '채광 장소', en: 'Mining locations' },
        missions: { ko: '임무 제목', en: 'Mission titles' },
        commodities: { ko: '상품', en: 'Commodities' },
    };
    // 비교 항목 이름. 없는 항목은 자료의 칸 이름을 그대로 적는다.
    const FIELD_NAMES = {
        name: ['영문 이름', 'English name'], size: ['크기', 'Size'], platform: ['운용 환경', 'Platform'], crew: ['승무원', 'Crew'], cargo: ['화물칸 (SCU)', 'Cargo (SCU)'],
        hp: ['내구도', 'Hit points'], mass: ['질량 (kg)', 'Mass (kg)'], scm: ['SCM 속도', 'SCM speed'], boostForward: ['전진 부스트 속도', 'Forward boost speed'],
        boostBackward: ['후진 부스트 속도', 'Backward boost speed'], navMax: ['최고 속도', 'Max speed'], pitch: ['피치', 'Pitch'], yaw: ['요', 'Yaw'], roll: ['롤', 'Roll'],
        hydrogen: ['수소 연료 (SCU)', 'Hydrogen fuel (SCU)'], quantumFuel: ['퀀텀 연료 (SCU)', 'Quantum fuel (SCU)'], length: ['길이 (m)', 'Length (m)'], beam: ['폭 (m)', 'Beam (m)'],
        height: ['높이 (m)', 'Height (m)'], dmgPhysical: ['물리 피해 배율', 'Physical damage multiplier'], dmgEnergy: ['에너지 피해 배율', 'Energy damage multiplier'],
        dmgDistortion: ['디스토션 피해 배율', 'Distortion damage multiplier'], pilotDps: ['기본 장착 조종사 DPS', 'Stock pilot DPS'], turretDps: ['기본 장착 터렛 DPS', 'Stock turret DPS'],
        shieldHp: ['기본 장착 실드 HP', 'Stock shield HP'], shieldRegen: ['기본 장착 실드 재생', 'Stock shield regen'], armorHp: ['장갑 HP', 'Armor HP'], speedsFlag: ['속도 이상값 표시', 'Speed outlier flag'],
        grade: ['등급', 'Grade'], type: ['종류', 'Type'], sub: ['세부 종류', 'Subtype'], klass: ['분류', 'Class'], em: ['EM 신호', 'EM signature'], ir: ['IR 신호', 'IR signature'],
        'power.use': ['전력 사용', 'Power use'], 'power.gen': ['전력 생산', 'Power output'], 'cool.use': ['냉각 사용', 'Cooling use'], 'cool.gen': ['냉각 생산', 'Cooling output'],
        'w.kind': ['발사 방식', 'Fire mode'], 'w.rpm': ['연사 (RPM)', 'Fire rate (RPM)'], 'w.heat': ['발열', 'Heat'], 'w.speed': ['탄속', 'Projectile speed'], 'w.life': ['탄 수명 (초)', 'Projectile life (s)'],
        'w.ammo': ['탄약', 'Ammo'], 'w.dmgTotal': ['1발 피해 합계', 'Damage per shot (total)'], 'sh.hp': ['실드 HP', 'Shield HP'], 'sh.regen': ['실드 재생', 'Shield regen'],
        'sh.downDelay': ['실드 붕괴 후 재생 지연', 'Regen delay after drop'], 'sh.dmgDelay': ['피격 후 재생 지연', 'Regen delay after damage'],
        'qd.speed': ['퀀텀 속도', 'Quantum speed'], 'qd.spool': ['퀀텀 준비 시간', 'Spool time'], 'qd.cool': ['퀀텀 재사용 대기', 'Cooldown'], 'qd.fuel': ['퀀텀 연료 소모', 'Quantum fuel use'],
        'ms.dmgTotal': ['피해 합계', 'Damage (total)'], 'ms.speed': ['속도', 'Speed'], 'ms.lock': ['조준 고정 시간', 'Lock time'], kind: ['종류', 'Kind'], mag: ['탄창', 'Magazine'],
        'ammo.speed': ['탄속', 'Projectile speed'], 'ammo.range': ['사거리', 'Range'], variants: ['스킨 · 버전 수', 'Skins and versions'], slot: ['부위', 'Slot'], cut: ['피해 감소', 'Damage reduction'],
        temp: ['견디는 온도', 'Temperature range'], rad: ['방사선 보호', 'Radiation protection'], covers: ['보호 부위', 'Covers'], time: ['제작 시간 (초)', 'Crafting time (s)'], materials: ['재료', 'Materials'],
        instability: ['불안정성', 'Instability'], resistance: ['저항', 'Resistance'], window: ['최적 구간', 'Optimal window'], windowThinness: ['최적 구간 폭', 'Window thinness'], explosion: ['폭발 배율', 'Explosion multiplier'],
        refined: ['정제 결과', 'Refined into'], modes: ['채광 방식', 'Mining modes'], system: ['항성계', 'System'], minerals: ['나오는 광물', 'Minerals found'], count: ['같은 제목의 임무 수', 'Missions with this title'],
        group: ['상품 분류', 'Commodity group'], boxes: ['상자 크기 (SCU)', 'Box sizes (SCU)'],
        'w.regen.cd': ['에너지 재충전 대기 (초)', 'Capacitor regen delay (s)'], 'w.regen.load': ['에너지 탄창', 'Capacitor capacity'], 'w.regen.perSec': ['초당 에너지 충전', 'Capacitor regen per second'],
        'ammo.blast.radius': ['폭발 반경 (m)', 'Blast radius (m)'], 'slots.optics': ['조준경 슬롯 크기', 'Optics slot size'], 'slots.barrel': ['총열 슬롯 크기', 'Barrel slot size'], 'slots.under': ['하부 슬롯 크기', 'Underbarrel slot size'],
        id: ['게임 자료 ID', 'Game-data id'],
    };

    const state = { index: null, info: null, changes: new Map(), build: '', category: '', kind: '', q: '', shown: {}, error: null };
    const mount = () => document.getElementById('patch-app');
    const active = () => document.getElementById('patch')?.classList.contains('active');
    const pick = (name) => (name && typeof name === 'object' ? name[lang()] || name.ko || name.en : name);
    const fmtNumber = (value) => (Math.abs(value) >= 1000 ? value.toLocaleString(lang() === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 3 }) : String(value));
    function fmtValue(value) {
        if (value === null || value === undefined || value === '') return t('notInData');
        if (typeof value === 'number') return fmtNumber(value);
        if (typeof value === 'boolean') return value ? 'true' : 'false';
        return String(value);
    }
    // 피해 종류가 끝에 붙는 칸(w.dmg.energy · sh.res.physical …): 앞부분 이름 + 피해 종류. 낱말은 로드아웃 · 개인 장비 화면과 같다.
    const DAMAGE_TYPES = { physical: ['물리', 'Physical'], energy: ['에너지', 'Energy'], distortion: ['디스토션', 'Distortion'], thermal: ['열', 'Thermal'], biochemical: ['생화학', 'Biochemical'], stun: ['스턴', 'Stun'] };
    const TYPED_FIELDS = {
        'w.dmg': ['1발 {type} 피해', '{type} damage per shot'], 'w.beamDps': ['{type} 레이저 출력 (초당)', '{type} beam damage per second'], 'ms.dmg': ['{type} 피해', '{type} damage'],
        'sh.res': ['실드 {type} 저항 (최소/최대)', 'Shield {type} resistance (min/max)'], 'sh.abs': ['실드 {type} 흡수 (최소/최대)', 'Shield {type} absorption (min/max)'],
        'ammo.dmg': ['1발 {type} 피해', '{type} damage per shot'], 'ammo.blast.dmg': ['폭발 {type} 피해', '{type} blast damage'],
    };
    function fieldName(key) {
        const at = lang() === 'en' ? 1 : 0;
        if (FIELD_NAMES[key]) return FIELD_NAMES[key][at];
        const cut = String(key).lastIndexOf('.');
        const head = cut > 0 ? TYPED_FIELDS[key.slice(0, cut)] : null; const type = cut > 0 ? DAMAGE_TYPES[key.slice(cut + 1)] : null;
        return head && type ? head[at].replace('{type}', type[at]) : key;
    }

    /** data/build-info.json 의 이름. confirmed 이고 이름이 있을 때만 패치 이름, 아니면 전체 빌드 번호. */
    function buildLabel(version) {
        if (!version) return t('noPrevious');
        const row = state.info?.builds?.[version];
        const patch = row?.confirmed === true && typeof row.patch === 'string' && row.patch ? row.patch : '';
        return patch ? t('patchName', { patch, build: String(row.build || version.split('.').pop()) }) : t('buildOnly', { version });
    }
    /** 빌드 고르기 칸의 짧은 이름(휴대폰 356px 에 들어가게). 확인된 패치 이름, 없으면 빌드 번호 끝자리 + "이름 미정". */
    function buildShortLabel(version) {
        if (!version) return t('noPrevious');
        const row = state.info?.builds?.[version];
        if (row?.confirmed === true && typeof row.patch === 'string' && row.patch) return row.patch;
        const build = String(row?.build || version.split('.').pop());
        return t('buildShortUnnamed', { build });
    }
    function itemName(entry) {
        const name = entry.name || {};
        if (lang() === 'ko' && name.ko) return { main: name.ko, sub: name.en && name.en !== name.ko ? name.en : '' };
        return { main: name.en || name.ko || entry.id, sub: '' };
    }

    // ── 주소 ───────────────────────────────────────────────────────────────
    function readRoute() {
        const params = H.readHash('patch');
        state.build = /^\d+\.\d+\.\d+\.\d+$/.test(params.b || '') ? params.b : '';
        state.category = CATEGORY_ORDER.includes(params.c) ? params.c : '';
        state.kind = KINDS.includes(params.k) ? params.k : '';
        state.q = typeof params.q === 'string' ? params.q.slice(0, 80) : '';
    }
    function writeRoute() {
        const params = {};
        if (state.build && state.build !== state.index?.builds?.[0]?.to) params.b = state.build;
        if (state.category) params.c = state.category;
        if (state.kind) params.k = state.kind;
        if (state.q) params.q = state.q;
        const hash = H.buildHash('patch', params);
        if (window.location.hash !== hash) window.history.replaceState(window.history.state, '', hash);
    }

    // ── 자료 ───────────────────────────────────────────────────────────────
    async function loadBuild(version) {
        if (state.changes.has(version)) return state.changes.get(version);
        const row = state.index.builds.find((item) => item.to === version);
        if (!row || !/^[\w.-]+\.json$/.test(row.file || '')) throw new Error('Unknown build');
        const data = await H.loadJson(`/data/patch-changes/${row.file}`);
        state.changes.set(version, data);
        return data;
    }
    async function load() {
        state.error = null;
        draw();
        try {
            const [index, info] = await Promise.all([H.loadJson(INDEX_URL), H.loadJson(BUILD_INFO_URL).catch(() => null)]);
            state.index = index && Array.isArray(index.builds) ? index : { builds: [] };
            state.info = info;
            if (!state.index.builds.some((row) => row.to === state.build)) state.build = state.index.builds[0]?.to || '';
            if (state.build) await loadBuild(state.build);
        } catch (error) {
            state.error = error;
        }
        draw();
    }

    // ── 그리기 ─────────────────────────────────────────────────────────────
    function entryMatches(entry) {
        if (!state.q) return true;
        const needle = state.q.toLowerCase().replace(/\s+/g, '');
        const hay = [entry.id, entry.name?.en, entry.name?.ko].filter(Boolean).join('|').toLowerCase().replace(/\s+/g, '');
        return hay.includes(needle);
    }
    // 삭제된 항목은 다른 화면(로드아웃 · 장비 · 제작)에 더 없다. 함선DB 만 목록에 남겨 두므로(게임 자료에 없음 표시) 그 링크만 둔다.
    function links(entry, kind) {
        const link = kind === 'removed' ? { ship: entry.link?.ship } : entry.link || {};
        const out = [];
        if (link.ship) out.push(el('a', { class: 'patch-link', href: H.buildHash('ships', { ship: link.ship }) }, t('openShip')));
        if (link.loadout) out.push(el('a', { class: 'patch-link', href: `?${new URLSearchParams({ loadout: link.loadout })}#loadout` }, t('openLoadout')));
        if (link.gear) out.push(el('a', { class: 'patch-link', href: `#gear?${new URLSearchParams({ ...(link.view === 'armor' ? { view: 'armor' } : {}), item: link.gear })}` }, t('openGear')));
        if (link.bp) out.push(el('a', { class: 'patch-link', href: H.buildHash('fabricator', { bp: link.bp }) }, t('openBlueprint')));
        return out.length ? el('p', { class: 'patch-links' }, out) : null;
    }
    function entryCard(entry, kind) {
        const name = itemName(entry);
        const head = el('div', { class: 'patch-entry-head' },
            el('span', { class: `patch-kind patch-kind-${kind}` }, t(kind)),
            el('strong', { class: 'patch-entry-name' }, name.main),
            name.sub ? el('span', { class: 'patch-entry-en', lang: 'en' }, name.sub) : null);
        let body = null;
        if (kind === 'changed' && Array.isArray(entry.changes)) {
            body = el('table', { class: 'patch-table' },
                el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, t('field')), el('th', { scope: 'col' }, t('before')), el('th', { scope: 'col' }, t('after')))),
                el('tbody', {}, entry.changes.map(([field, before, after]) => el('tr', {},
                    el('th', { scope: 'row' }, fieldName(field)),
                    el('td', { class: before === null ? 'patch-none' : null }, fmtValue(before)),
                    el('td', { class: after === null ? 'patch-none' : null }, fmtValue(after))))));
        }
        return el('li', { class: 'patch-entry', 'data-patch-kind': kind, 'data-patch-id': entry.id }, head, body, links(entry, kind));
    }
    function categoryBlock(key, diff, totals) {
        const rows = [];
        for (const kind of KINDS) {
            if (state.kind && state.kind !== kind) continue;
            for (const entry of diff[kind] || []) if (entryMatches(entry)) rows.push([entry, kind]);
        }
        const headingId = `patch-c-${key}`;
        const limit = state.shown[key] || PAGE;
        const extra = key === 'missions' && (totals?.contractsBefore != null || totals?.contractsAfter != null)
            ? el('p', { class: 'patch-meta' }, t('contracts', { before: fmtValue(totals.contractsBefore), after: fmtValue(totals.contractsAfter) })) : null;
        const section = el('section', { class: 'patch-category', 'data-patch-category': key, 'data-patch-missing': diff.missing ? 'true' : null, 'aria-labelledby': headingId },
            el('h3', { id: headingId }, pick(CATEGORY_NAMES[key]), ' ', el('span', { class: 'patch-count' }, t('count', { n: rows.length }))), extra);
        if (diff.missing) section.append(el('p', { class: 'patch-meta' }, t('missingCategory')));
        if (!rows.length) return diff.missing || extra ? section : null;
        section.append(el('ul', { class: 'patch-list' }, rows.slice(0, limit).map(([entry, kind]) => entryCard(entry, kind))));
        if (rows.length > limit) {
            const more = el('button', { type: 'button', class: 'v-btn patch-more' }, t('showMore', { n: Math.min(PAGE, rows.length - limit) }));
            more.addEventListener('click', () => { state.shown[key] = limit + PAGE; draw(); });
            section.append(more);
        }
        return section;
    }
    function summaryCards(data) {
        return el('ul', { class: 'patch-summary', 'aria-label': t('summary') }, CATEGORY_ORDER.map((key) => {
            const total = data.totals?.[key] || {};
            const button = el('button', { type: 'button', class: 'patch-summary-card', 'aria-pressed': state.category === key ? 'true' : 'false', 'data-patch-summary': key },
                el('strong', {}, pick(CATEGORY_NAMES[key])),
                el('span', {}, total.missing ? t('notInData') : t('summaryLine', { added: total.added || 0, removed: total.removed || 0, changed: total.changed || 0 })));
            button.addEventListener('click', () => { state.category = state.category === key ? '' : key; writeRoute(); draw(); });
            return el('li', {}, button);
        }));
    }
    function filterBar() {
        const buildSelect = el('select', { id: 'patch-build', class: 'v-field' }, state.index.builds.map((row) => {
            // 고르기 칸에는 짧은 이름, 전체 이름(빌드 번호 전체)은 title 과 제목 줄에 둔다.
            const option = el('option', { value: row.to, title: t('buildPair', { from: buildLabel(row.from), to: buildLabel(row.to) }) }, t('buildPair', { from: buildShortLabel(row.from), to: buildShortLabel(row.to) }));
            if (row.to === state.build) option.selected = true;
            return option;
        }));
        buildSelect.addEventListener('change', async () => {
            state.build = buildSelect.value; state.shown = {}; writeRoute();
            try { await loadBuild(state.build); } catch (error) { state.error = error; }
            draw();
        });
        const categorySelect = el('select', { id: 'patch-category', class: 'v-field' },
            el('option', { value: '' }, t('allCategories')),
            CATEGORY_ORDER.map((key) => { const option = el('option', { value: key }, pick(CATEGORY_NAMES[key])); if (state.category === key) option.selected = true; return option; }));
        categorySelect.addEventListener('change', () => { state.category = categorySelect.value; writeRoute(); draw(); });
        const kinds = el('div', { class: 'patch-kinds', role: 'group', 'aria-label': t('kind') }, ['', ...KINDS].map((kind) => {
            const chip = el('button', { type: 'button', class: 'v-chip', 'aria-pressed': state.kind === kind ? 'true' : 'false', 'data-patch-kind-filter': kind || 'all' }, kind ? t(kind) : t('allKinds'));
            chip.addEventListener('click', () => { state.kind = kind; writeRoute(); draw(); });
            return chip;
        }));
        const search = el('input', { id: 'patch-search', class: 'v-field', type: 'search', placeholder: t('searchPlaceholder'), value: state.q, autocomplete: 'off', maxlength: '80' });
        let timer = 0;
        search.addEventListener('input', () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => { state.q = search.value.trim(); state.shown = {}; writeRoute(); drawResults(); }, 200);
        });
        return el('div', { class: 'patch-filters', role: 'search', 'aria-label': t('filters') },
            el('label', { class: 'patch-field', for: 'patch-build' }, el('span', {}, t('build')), buildSelect),
            el('label', { class: 'patch-field', for: 'patch-category' }, el('span', {}, t('category')), categorySelect),
            el('label', { class: 'patch-field', for: 'patch-search' }, el('span', {}, t('search')), search),
            el('div', { class: 'patch-field' }, el('span', {}, t('kind')), kinds));
    }
    function results(data) {
        const total = CATEGORY_ORDER.reduce((sum, key) => sum + (data.totals?.[key]?.added || 0) + (data.totals?.[key]?.removed || 0) + (data.totals?.[key]?.changed || 0), 0);
        if (!total) return [el('p', { class: 'v-empty patch-empty', role: 'status' }, t('noChangesAtAll'))];
        const blocks = CATEGORY_ORDER.filter((key) => !state.category || state.category === key)
            .map((key) => categoryBlock(key, data.categories?.[key] || { added: [], removed: [], changed: [] }, data.totals?.[key])).filter(Boolean);
        const shown = blocks.reduce((sum, block) => sum + block.querySelectorAll('.patch-entry').length, 0);
        // 고른 분류에 비교하지 못한 자료가 있으면 그 안내는 남기고, 그 밖에 보일 항목이 없으면 "맞는 변경 없음"을 적는다.
        if (!shown && !blocks.some((block) => block.dataset.patchMissing === 'true')) return [el('p', { class: 'v-empty patch-empty', role: 'status' }, t('noMatch'))];
        return blocks;
    }
    function drawResults() {
        const holder = mount()?.querySelector('.patch-results');
        const data = state.changes.get(state.build);
        if (!holder || !data) return;
        holder.replaceChildren(...results(data));
    }
    function draw() {
        const root = mount();
        if (!root) return;
        if (state.error) {
            const retry = el('button', { type: 'button', class: 'v-btn' }, t('retry'));
            retry.addEventListener('click', () => { load(); });
            root.replaceChildren(el('p', { role: 'alert' }, state.error?.helperType ? H.errorText(state.error) : t('loadFailed')), retry);
            return;
        }
        if (!state.index) { root.replaceChildren(el('p', { role: 'status' }, t('loading'))); return; }
        if (!state.index.builds.length) { root.replaceChildren(el('p', { class: 'v-empty patch-empty' }, t('noBuilds'))); return; }
        const data = state.changes.get(state.build);
        if (!data) { root.replaceChildren(el('p', { role: 'status' }, t('loading'))); return; }
        const generated = Date.parse(data.generatedAt || '');
        root.replaceChildren(
            el('div', { class: 'patch-notice' }, el('p', {}, t('notice'))),
            el('div', { class: 'patch-head' },
                el('p', { class: 'patch-title-line' }, el('strong', {}, t('current', { to: buildLabel(data.to?.gameVersion) })), ' ', el('span', {}, t('compared', { from: buildLabel(data.from?.gameVersion) }))),
                Number.isFinite(generated) ? el('p', { class: 'patch-meta' }, t('generated', { date: new Date(generated).toISOString().slice(0, 10) })) : null),
            H.dataStamp ? H.dataStamp({ gameVersion: data.to?.gameVersion, builtAt: data.to?.builtAt }) : null,
            filterBar(),
            summaryCards(data),
            el('div', { class: 'patch-results', 'aria-live': 'polite' }, results(data)));
    }

    readRoute();
    load();
    window.addEventListener('hashchange', () => {
        if (!active()) return;
        const before = JSON.stringify([state.build, state.category, state.kind, state.q]);
        readRoute();
        if (JSON.stringify([state.build, state.category, state.kind, state.q]) === before) return;
        if (state.index && !state.index.builds.some((row) => row.to === state.build)) state.build = state.index.builds[0]?.to || '';
        if (state.build && !state.changes.has(state.build) && state.index) loadBuild(state.build).then(draw, (error) => { state.error = error; draw(); });
        else draw();
    });
    window.VOLT_I18N?.onChange?.(() => { draw(); });

    window.VOLT_PATCH = { render: draw, reload: load };
})();
