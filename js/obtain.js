/**
 * VOLT "획득 경로 · 사용처" 묶음 (화면이 아니라, 상세 화면 안에 들어가는 한 칸)
 *
 * 쓰는 곳: 함선 로드아웃의 부품 상세(js/loadout.js), 개인 장비의 장비 상세 · 무기 개조의 부착물(js/gear.js), 제작의 청사진 상세(js/fabricator.js).
 * 자료: /data/obtain/index.json — scripts/obtain/build-obtain-index.mjs 가 저장소의 게임 자료에서 미리 묶어 둔 작은 표.
 *       판매처 · 가격은 UEX (사이트의 기존 통로 /api/uex/loadout-prices). 보통은 부른 화면이 이미 받은 값을 넘겨주고,
 *       제작 화면처럼 가격을 받지 않는 화면에서만 이 파일이 스스로 묻는다.
 * 전리품(상자 · 바닥에 놓인 물건 · NPC 소지품): /data/loot/index.json — scripts/loot/build-loot-index.mjs 가 게임 파일에서 만든 표. // wave2a:loot
 *   이 묶음을 처음 그릴 때 함께 받는다(따로, 실패해도 나머지는 그대로). 확률은 게임 자료에 없어 보여 주지 않는다.
 *   물건 찾기: ship = 고유번호, att = 클래스(표의 c), gear = data-obtain-items(쉼표로 나눈 스킨·버전 고유번호), bp = data-obtain-item.
 * 현금 구매(플레지)는 넣지 않는다.
 *
 * 부르는 법: 화면이 자기 HTML 에 빈 자리만 넣고, 그린 뒤에 VOLT_OBTAIN.fill(뿌리 요소, 옵션) 을 한 번 부른다.
 *   <div data-obtain-kind="ship|gear|att|bp" data-obtain-id="…"></div>
 *     ship  함선 부품 — id = 부품 고유번호(data/loadout/items.json 의 키)
 *     gear  개인 무기 · 방어구 — id = 장비 묶음 id(data/gear/weapons.json · armor.json 의 groups[].id)
 *     att   무기 부착물 — id = 부착물 클래스(data/gear/attachments.json 의 attachments 키)
 *     bp    청사진 — id = 청사진 id(data/crafting/blueprints.json). 제작 화면용: 그 청사진으로 만드는 물건을 찾아 보여 준다.
 *   판매처(부른 화면이 아는 값, 모두 선택):
 *     data-obtain-price = ready | loading | error | none   없으면 bp 는 스스로 묻고, 나머지는 none(판매처 자료 없음)으로 본다
 *     data-obtain-shops = 판매처 수, data-obtain-min = 최저가(aUEC)
 *     data-obtain-buy   = 판매처 목록을 여는 그 화면의 단추나 목록을 가리키는 CSS 선택자 — 구매 칩을 누르면 그것을 누르거나 그리로 간다
 *   data-obtain-item  = (bp) 청사진이 만드는 물건의 고유번호. 개인 장비의 판매처를 찾을 때 쓴다.
 *   옵션: { variantName(묶음 id, 몇 번째) → 스킨·버전 이름 } — 개인 장비 화면이 준다(표에는 이름을 넣지 않았다).
 *
 * 주소 값: 이 묶음은 자기 주소가 없다. 다른 화면으로 보내는 연결만 만든다:
 *   #fabricator?bp=<청사진 id> · #missions?m=<임무 id> · #ships?ship=<함선 id> · #gear?view=…&item=<묶음 id>
 *
 * 공개 형태: window.VOLT_OBTAIN = { fill(root, options), load(), lookup(kind, id), loot(ids) }
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const INDEX_URL = '/data/obtain/index.json';
    const KINDS = ['ship', 'gear', 'att', 'bp'];
    // 개인 장비의 UEX 분류 번호 (js/gear.js 의 PRICE_CATEGORIES 와 같은 값): 개인 무기 18 · 팔 1 · 배낭 2 · 투구 3 · 다리 4 · 몸통 5 · 언더수트 24
    const GEAR_CATEGORIES = { weapon: [18], armor: [1, 2, 3, 4, 5, 24] };
    const SHOWN = 5; // 목록은 다섯 줄까지 바로 보이고 나머지는 접어 둔다

    const TEXT = {
        ko: {
            title: '획득 경로', titleItem: '제작품 획득 경로', usedTitle: '사용처',
            loading: '획득 경로를 불러오는 중입니다…', failed: '획득 경로 자료를 불러오지 못했습니다.', retry: '다시 시도',
            buy: '구매', craft: '제작', mission: '임무 보상',
            buyFact: '판매처 {n}곳 · 최저 {price}', buyFactOne: '판매처 1곳 · {price}', buyLoading: '판매처 확인 중', buyHere: '판매처 목록으로 가기', buyGear: '개인 장비 화면에서 판매처 보기',
            buyFailed: '판매처를 확인하지 못했습니다. 판매처가 없다는 뜻은 아닙니다.',
            craftHas: '청사진 있음', craftMany: '청사진 {n}개', craftDefault: '기본 보유 청사진', craftCurrent: '지금 보는 청사진',
            craftOpen: '제작 화면에서 이 청사진 보기',
            missionCount: '임무 {n}개', missionOne: '임무 1개', missionToggle: '임무 목록 펼치기',
            none: '획득 경로가 자료에 없음',
            noShopData: '이 종류는 판매처 자료가 없습니다.',
            cheapest: '최저가: {shop} — {price}', priceSource: '판매처 · 가격 출처: UEX',
            bpList: '스킨·버전별 청사진 {n}개', bpNoName: '이름이 자료에 없는 스킨·버전', bpDefaultTag: '기본 보유',
            bpMissionsList: '이 청사진을 주는 임무 {n}개', itemMissionsList: '이 물건을 바로 주는 임무 {n}개',
            poolNote: '임무는 청사진 묶음을 줍니다. 묶음에서 이 청사진이 꼭 나오는지, 하나만 나오는지는 게임 자료에 없습니다.',
            noTitle: '제목이 게임 자료에 없는 임무', sameTitle: '같은 이름 {n}건', missionOpen: '임무 화면에서 보기',
            more: '외 {n}개', moreMissions: '임무 {n}개 더 보기',
            usedShips: '기본 장착 함선 {n}척', usedNone: '이 부품을 기본으로 단 함선이 자료에 없습니다.', usedMore: '외 {n}척', usedAll: '기본 장착 함선 {n}척 보기',
            usedNote: '출시가 확인된 함선의 기본 장착만 셉니다.', perShip: '{n}개 장착', shipOpen: '함선DB에서 보기',
            // wave2a:loot
            loot: '전리품', lootFact: '획득처 {n}종', lootWaiting: '확인 중', lootToggle: '전리품 획득처 펼치기',
            lootTitle: '전리품 획득처 {n}종', lootPlaces: '보관함 · 장소', lootNpc: 'NPC',
            lootCrate: '보관함', lootLoose: '바닥에 놓인 물건', lootTier: '전리품 등급(게임 자료): {tiers}',
            lootVariants: '스킨·버전 {n}종 가운데 {m}종이 전리품 표에 있습니다.', lootBodies: '확인된 천체: {places}',
            lootBasis: '게임 파일 기준 · 확률은 게임 자료에 없음 · 위치는 일부만 확인',
            lootNpcNote: 'NPC 소지품은 쓰러진 NPC나 시신을 뒤질 때 나오는 물건입니다. NPC가 입고 든 장비는 여기에 넣지 않았습니다.',
            lootMissing: '게임 파일의 전리품 표에서 이 물건을 찾지 못했습니다.', lootFailed: '전리품 자료를 불러오지 못했습니다.',
            lootMissingBuild: '게임 빌드 {build}의 전리품 표에서 이 물건을 찾지 못했습니다. 지금 게임과 다를 수 있습니다.',
        },
        en: {
            title: 'How to obtain', titleItem: 'How to obtain the crafted item', usedTitle: 'Used by',
            loading: 'Loading acquisition sources…', failed: 'Could not load acquisition sources.', retry: 'Retry',
            buy: 'Buy', craft: 'Craft', mission: 'Mission reward',
            buyFact: '{n} shops · from {price}', buyFactOne: '1 shop · {price}', buyLoading: 'Checking shops', buyHere: 'Go to the shop list', buyGear: 'See shops on the Gear screen',
            buyFailed: 'Shops could not be checked. That does not mean there are none.',
            craftHas: 'Blueprint', craftMany: '{n} blueprints', craftDefault: 'Default blueprint', craftCurrent: 'The blueprint you are viewing',
            craftOpen: 'Open this blueprint in Crafting',
            missionCount: '{n} missions', missionOne: '1 mission', missionToggle: 'Show the mission list',
            none: 'No acquisition source in the data',
            noShopData: 'There is no shop data for this kind of item.',
            cheapest: 'Lowest price: {shop} — {price}', priceSource: 'Shops and prices: UEX',
            bpList: '{n} blueprints, one per variant', bpNoName: 'Variant with no name in the data', bpDefaultTag: 'Default',
            bpMissionsList: '{n} missions give this blueprint', itemMissionsList: '{n} missions give this item directly',
            poolNote: 'Missions give a blueprint pool. Whether this blueprint always comes out of the pool, or only one of them does, is not in the game data.',
            noTitle: 'Mission with no title in the game data', sameTitle: '{n} with the same name', missionOpen: 'Open in Missions',
            more: '{n} more', moreMissions: 'Show {n} more missions',
            usedShips: 'Fitted by default on {n} ships', usedNone: 'No ship in the data carries this part by default.', usedMore: '{n} more', usedAll: 'Show the {n} ships that carry it by default',
            usedNote: 'Only default fittings of ships confirmed as released are counted.', perShip: '×{n}', shipOpen: 'Open in the Ship DB',
            // wave2a:loot
            loot: 'Loot', lootFact: '{n} sources', lootWaiting: 'Checking', lootToggle: 'Show the loot sources',
            lootTitle: '{n} loot sources', lootPlaces: 'Containers and sites', lootNpc: 'NPCs',
            lootCrate: 'Container', lootLoose: 'Placed loose', lootTier: 'Loot rarity (game data): {tiers}',
            lootVariants: '{m} of {n} variants are in the loot tables.', lootBodies: 'Confirmed bodies: {places}',
            lootBasis: 'From the game files · drop chances are not in the game data · locations are only partly known',
            lootNpcNote: 'NPC loot is what you find when you search a downed NPC or a body. Equipment the NPC wears or carries is not included.',
            lootMissing: 'This item was not found in the loot tables of the game files.', lootFailed: 'Could not load the loot data.',
            lootMissingBuild: 'This item was not found in the loot tables of game build {build}. The current game may differ.',
        },
    };
    const t = H.translator(TEXT);
    const el = H.el;

    let index = null; // 받은 표
    let indexState = 'idle'; // idle | loading | ready | error
    let indexWait = null;
    let bpOwners = null; // 청사진 번호 → { kind, id } (제작 화면용 거꾸로 찾기)
    const folds = new Set(); // 펼쳐 둔 접는 구역. 부른 화면이 통째로 다시 그려도 그대로 둔다.
    const priceTables = new Map(); // UEX 분류 번호 → { state, table }
    let lastFill = null; // 가격이나 표가 늦게 오면 마지막으로 채운 자리를 다시 채운다

    function load() {
        if (indexState === 'ready') return Promise.resolve(index);
        if (indexWait) return indexWait;
        indexState = 'loading';
        indexWait = H.loadJson(INDEX_URL).then((data) => {
            if (!data || data.schema !== 1) throw new Error('Unknown obtain index');
            index = data; indexState = 'ready'; bpOwners = null;
            return data;
        }).catch((error) => { indexState = 'error'; throw error; }).finally(() => { indexWait = null; });
        return indexWait;
    }

    // ── 전리품 표 (wave2a:loot) ────────────────────────────────────────────────
    const LOOT_URL = '/data/loot/index.json';
    const LOOT = { crate: 1, loose: 2, npc: 4 };
    let lootIndex = null; let lootState = 'idle'; let lootWait = null; let lootByClass = null;
    function loadLoot() {
        if (lootState === 'ready') return Promise.resolve(lootIndex);
        if (lootWait) return lootWait;
        lootState = 'loading';
        lootWait = H.loadJson(LOOT_URL).then((data) => {
            if (!data || data.schema !== 1 || !data.items) throw new Error('Unknown loot index');
            lootIndex = data; lootState = 'ready'; lootByClass = null;
            return data;
        }).catch((error) => { lootState = 'error'; throw error; }).finally(() => { lootWait = null; });
        return lootWait;
    }
    const lootKey = (id) => {
        const key = String(id || '').trim();
        if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(key)) return key.toLowerCase();
        if (!lootByClass) { lootByClass = new Map(); for (const [uuid, entry] of Object.entries(lootIndex.items)) if (entry.c) lootByClass.set(entry.c.toLowerCase(), uuid); }
        return lootByClass.get(key.toLowerCase()) || '';
    };
    /**
     * 물건 여러 개(스킨·버전 등)의 전리품 획득처를 합친다. 표를 받기 전이면 null.
     * ids: 고유번호 또는 클래스 이름 → { asked, found, families: [{ key, name, npc, flags }], tiers: [이름], places: [이름] }
     */
    function loot(ids) {
        if (lootState !== 'ready') return null;
        const keys = [...new Set((ids || []).map(lootKey).filter(Boolean))];
        const families = new Map(); const tiers = new Set(); const places = new Set();
        let found = 0;
        for (const key of keys) {
            const entry = lootIndex.items[key];
            if (!entry) continue;
            found += 1;
            for (const [family, flags] of entry.f || []) families.set(family, (families.get(family) || 0) | flags);
            if (Number.isInteger(entry.r) && lootIndex.tiers?.[entry.r]) tiers.add(entry.r);
            for (const place of entry.p || []) places.add(place);
        }
        const asked = (ids || []).filter(Boolean).length;
        return {
            asked, found,
            families: [...families.entries()].sort((a, b) => a[0] - b[0]).map(([at, flags]) => {
                const row = lootIndex.families[at] || [];
                return { key: row[0] || String(at), name: H.name({ en: row[1], ko: row[2] }) || row[1] || '', npc: row[3] === 1 || Boolean(flags & LOOT.npc), flags };
            }),
            tiers: [...tiers].sort((a, b) => a - b).map((at) => H.name({ en: lootIndex.tiers[at][0], ko: lootIndex.tiers[at][1] })),
            places: [...places].map((at) => lootIndex.places?.[at]).filter(Boolean).map((row) => H.name({ en: row[0], ko: row[1] })),
        };
    }
    // 이 자리에서 찾을 물건들
    function lootIds(node, found) {
        const list = node.getAttribute('data-obtain-items');
        if (list) return list.split(',').map((item) => item.trim()).filter(Boolean);
        if (found.kind === 'ship' || found.kind === 'att') return [found.id];
        const item = node.getAttribute('data-obtain-item');
        return item ? [item] : [];
    }

    // ── 표 읽기 ──────────────────────────────────────────────────────────────
    const nameOf = (row) => (row ? H.name({ en: row[0], ko: row[1] }) : '');
    function owners() {
        if (bpOwners) return bpOwners;
        bpOwners = new Map();
        for (const [id, entry] of Object.entries(index.ship || {})) for (const bp of entry.b || []) bpOwners.set(bp, { kind: 'ship', id });
        for (const [id, entry] of Object.entries(index.gear || {})) for (const [bp] of entry.b || []) bpOwners.set(bp, { kind: 'gear', id });
        for (const [id, entry] of Object.entries(index.att || {})) for (const bp of entry.b || []) bpOwners.set(bp, { kind: 'att', id });
        return bpOwners;
    }
    // 임무 줄 [제목 번호, 세력 번호, 대표 임무 id, 같은 줄의 임무 수] 들을 제목 · 세력이 같은 것끼리 합친다.
    function mergeMissions(lists) {
        const merged = new Map();
        for (const row of lists.flat()) {
            const key = `${row[0]}|${row[1]}`;
            const seen = merged.get(key);
            if (seen) seen.count += row[3] || 1;
            else merged.set(key, { title: row[0], giver: row[1], id: row[2], count: row[3] || 1 });
        }
        return [...merged.values()].sort((a, b) => missionTitle(a).localeCompare(missionTitle(b), H.lang()));
    }
    // 게임이 나중에 채우는 자리({Location} 등)는 말줄임표로 바꾼다.
    const missionTitle = (mission) => (mission.title >= 0 ? nameOf(index.titles[mission.title]).replace(/\{[^}]*\}/g, '…').replace(/\s+/g, ' ').trim() : '') || t('noTitle');

    /**
     * 표에서 한 물건을 찾는다. 표를 받기 전이거나 없는 종류면 null.
     * → { kind, id, known, blueprints: [{ id, owned, variant }], bpMissions, itemMissions, ships: [{ cls, name, id, count }] | null, category, view }
     */
    function lookup(kind, id) {
        if (indexState !== 'ready' || !KINDS.includes(kind)) return null;
        let currentBp = '';
        if (kind === 'bp') {
            const at = index.bps.findIndex((row) => row[0] === id);
            const owner = at >= 0 ? owners().get(at) : null;
            if (!owner) return null;
            currentBp = id; kind = owner.kind; id = owner.id;
        }
        const entry = index[kind]?.[id] || null;
        const refs = (entry?.b || []).map((ref) => (Array.isArray(ref) ? ref : [ref, -1]));
        const blueprints = refs.map(([bp, variant]) => ({ id: index.bps[bp][0], owned: index.bps[bp][1] === 1, pools: index.bps[bp][2], variant }));
        // 제작 화면에서는 지금 보는 청사진 하나만 따진다.
        const counted = currentBp ? blueprints.filter((bp) => bp.id === currentBp) : blueprints;
        return {
            kind, id, known: Boolean(entry), currentBp,
            blueprints: counted,
            bpMissions: mergeMissions(counted.flatMap((bp) => bp.pools.map((pool) => index.pools[pool] || []))),
            itemMissions: mergeMissions([entry?.m || []]),
            ships: kind === 'ship' ? (entry?.u || []).map(([at, count]) => ({ cls: index.ships[at][0], name: H.name({ en: index.ships[at][1], ko: index.ships[at][2] }), id: index.ships[at][3], count })) : null,
            category: entry?.c || null,
            view: entry?.v || '',
        };
    }

    // ── 가격 (제작 화면처럼 부른 화면이 가격을 모를 때만) ─────────────────────
    const priceRetries = new Map();
    function priceTable(category) {
        if (priceTables.has(category)) return priceTables.get(category);
        const slot = { state: 'loading', table: new Map() };
        priceTables.set(category, slot);
        fetch(`/api/uex/loadout-prices?category=${category}`, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
            .then((response) => {
                // 분당 한도(429)는 잠깐이다: 1분 뒤 이 분류를 한 번 더 묻는다(한 방문에 두 번까지).
                if (response.status === 429 && (priceRetries.get(category) || 0) < 2) {
                    priceRetries.set(category, (priceRetries.get(category) || 0) + 1);
                    setTimeout(() => { if (priceTables.get(category) === slot) { priceTables.delete(category); refill(); } }, 60000);
                }
                if (!response.ok) throw new Error(`prices ${response.status}`);
                return response.json();
            })
            .then((payload) => {
                const data = payload?.data;
                if (data && typeof data === 'object' && !Array.isArray(data)) for (const [uuid, shops] of Object.entries(data)) if (Array.isArray(shops)) slot.table.set(uuid.toLowerCase(), shops);
                slot.state = 'ready';
            })
            .catch(() => { slot.state = 'error'; slot.failed = true; }) // 실패한 분류는 이 방문 동안 다시 묻지 않는다
            .finally(refill);
        return slot;
    }
    // → { state, count, min, best } — 고유번호가 같은 판매 기록만 쓴다(이름으로 어림잡지 않는다).
    function fetchedPrice(found, itemId) {
        const uuid = String(found.kind === 'ship' ? found.id : itemId || '').toLowerCase();
        const categories = found.kind === 'ship' ? (found.category ? [found.category] : []) : found.kind === 'gear' ? GEAR_CATEGORIES[found.view] || [] : [];
        if (!uuid || !categories.length) return { state: 'none' };
        const slots = categories.map(priceTable);
        const shops = slots.flatMap((slot) => slot.table.get(uuid) || []).filter((shop) => Number(shop?.price) > 0).sort((a, b) => a.price - b.price);
        if (shops.length) return { state: 'ready', count: shops.length, min: shops[0].price, best: shops[0] };
        if (slots.some((slot) => slot.state === 'loading')) return { state: 'loading' };
        // 일부 분류를 못 받았으면 "없다"고 하지 않는다.
        return { state: slots.some((slot) => slot.failed) ? 'error' : 'ready', count: 0 };
    }
    function hostPrice(node) {
        const state = node.getAttribute('data-obtain-price');
        const count = Number(node.getAttribute('data-obtain-shops'));
        const min = Number(node.getAttribute('data-obtain-min'));
        if (!['ready', 'loading', 'error', 'none'].includes(state)) return null;
        if (state === 'ready' && count > 0 && min > 0) return { state, count, min };
        return { state: state === 'ready' ? 'ready' : state, count: 0 };
    }

    // ── 그리기 ───────────────────────────────────────────────────────────────
    const chipBody = (way, fact) => [el('span', { class: 'obtain-way' }, way), fact ? el('span', { class: 'obtain-fact' }, fact) : null];
    function foldable(key, summary, ...body) {
        const details = el('details', { class: 'obtain-fold', 'data-obtain-fold': key }, el('summary', {}, summary), ...body);
        details.open = folds.has(key);
        details.addEventListener('toggle', () => { if (details.open) folds.add(key); else folds.delete(key); });
        return details;
    }
    // 임무 요약 창(js/helper-common.js)은 그 기능이 켜진 화면(section[data-helper-allowed], 지금은 제작)에서만 열린다.
    // 거기서는 제작 화면의 다른 임무 연결과 같이 요약 창부터 열고, 다른 화면에서는 보통 연결로 임무 화면에 간다.
    const previewAttrs = (node) => (node.closest('section[data-helper-allowed]') ? { 'data-mission-preview': '', 'aria-haspopup': 'dialog' } : {});
    function missionList(key, heading, missions, note, preview) {
        const row = (mission) => {
            const meta = [mission.giver >= 0 ? nameOf(index.givers[mission.giver]) : '', mission.count > 1 ? t('sameTitle', { n: H.num(mission.count) }) : ''].filter(Boolean).join(' · ');
            return el('li', {}, el('a', { class: 'obtain-link', href: H.buildHash('missions', { m: mission.id }), title: t('missionOpen'), ...preview }, missionTitle(mission)), meta ? el('span', { class: 'obtain-meta' }, meta) : null);
        };
        const rest = missions.slice(SHOWN);
        return foldable(key, heading,
            el('ul', { class: 'obtain-list' }, missions.slice(0, SHOWN).map(row)),
            rest.length ? foldable(`${key}:rest`, t('moreMissions', { n: H.num(rest.length) }), el('ul', { class: 'obtain-list' }, rest.map(row))) : null,
            note ? el('p', { class: 'obtain-note' }, note) : null);
    }

    function draw(node, options) {
        const kind = node.getAttribute('data-obtain-kind');
        const id = node.getAttribute('data-obtain-id') || '';
        node.classList.add('obtain');
        if (indexState !== 'ready') {
            if (indexState === 'error') {
                const retry = el('button', { type: 'button', class: 'v-btn obtain-retry' }, t('retry'));
                retry.addEventListener('click', () => { load().catch(() => {}).finally(refill); refill(); });
                node.replaceChildren(el('p', { class: 'obtain-status', role: 'alert' }, t('failed'), ' ', retry));
            } else node.replaceChildren(el('p', { class: 'obtain-status', role: 'status' }, t('loading')));
            return;
        }
        const asBlueprint = kind === 'bp';
        const found = lookup(kind, id);
        // 제작 화면: 청사진으로 만드는 물건을 우리 자료에서 찾지 못하면 아무것도 그리지 않는다(청사진 얻는 법은 그 화면이 이미 보여 준다).
        if (!found) { node.replaceChildren(); node.hidden = true; return; }
        node.hidden = false;
        const key = `${found.kind}:${found.id}:${found.currentBp}`;
        const price = hostPrice(node) || (asBlueprint ? fetchedPrice(found, node.getAttribute('data-obtain-item')) : { state: 'none' });
        const chips = []; const extra = [];

        // 구매
        if (price.state === 'ready' && price.count > 0) {
            const fact = t(price.count === 1 ? 'buyFactOne' : 'buyFact', { n: H.num(price.count), price: H.price(price.min) });
            const target = node.getAttribute('data-obtain-buy');
            if (target) {
                const chip = el('button', { type: 'button', class: 'v-chip obtain-chip', 'data-obtain-way': 'buy', title: t('buyHere') }, chipBody(t('buy'), fact));
                chip.addEventListener('click', () => goTo(target));
                chips.push(chip);
            } else if (asBlueprint && found.kind === 'gear') {
                chips.push(el('a', { class: 'v-chip obtain-chip', 'data-obtain-way': 'buy', href: `#gear?${new URLSearchParams({ ...(found.view === 'armor' ? { view: 'armor' } : {}), item: found.id })}`, title: t('buyGear') }, chipBody(t('buy'), fact)));
            } else chips.push(el('span', { class: 'v-chip obtain-chip is-static', 'data-obtain-way': 'buy' }, chipBody(t('buy'), fact)));
            if (price.best) {
                const place = [price.best.shop, price.best.place, price.best.system].filter(Boolean).join(' · ');
                if (place) extra.push(el('p', { class: 'obtain-note' }, t('cheapest', { shop: place, price: H.price(price.best.price) }), ' ', el('span', { class: 'obtain-meta' }, `(${t('priceSource')})`)));
            }
        } else if (price.state === 'loading') {
            chips.push(el('span', { class: 'v-chip obtain-chip is-static is-waiting', 'data-obtain-way': 'buy', role: 'status' }, chipBody(t('buy'), t('buyLoading'))));
        }

        // 제작
        const blueprints = found.blueprints;
        if (blueprints.length) {
            const allOwned = blueprints.every((bp) => bp.owned);
            const fact = asBlueprint ? t('craftCurrent') : blueprints.length > 1 ? t('craftMany', { n: H.num(blueprints.length) }) : allOwned ? t('craftDefault') : t('craftHas');
            if (asBlueprint) chips.push(el('span', { class: 'v-chip obtain-chip is-static', 'data-obtain-way': 'craft', 'aria-current': 'true' }, chipBody(t('craft'), fact)));
            else chips.push(el('a', { class: 'v-chip obtain-chip', 'data-obtain-way': 'craft', href: H.buildHash('fabricator', { bp: blueprints[0].id }), title: t('craftOpen') }, chipBody(t('craft'), fact)));
            if (!asBlueprint && blueprints.length > 1) {
                extra.push(foldable(`${key}:bp`, t('bpList', { n: H.num(blueprints.length) }), el('ul', { class: 'obtain-list' }, blueprints.map((bp) => el('li', {},
                    el('a', { class: 'obtain-link', href: H.buildHash('fabricator', { bp: bp.id }), title: t('craftOpen') }, options?.variantName?.(found.id, bp.variant) || t('bpNoName')),
                    bp.owned ? el('span', { class: 'v-tag obtain-tag' }, t('bpDefaultTag')) : null)))));
            }
        }

        // 임무 보상
        const missions = mergeMissions([found.bpMissions.map((m) => [m.title, m.giver, m.id, m.count]), found.itemMissions.map((m) => [m.title, m.giver, m.id, m.count])]);
        if (missions.length === 1) {
            chips.push(el('a', { class: 'v-chip obtain-chip', 'data-obtain-way': 'mission', href: H.buildHash('missions', { m: missions[0].id }), title: t('missionOpen'), ...previewAttrs(node) }, chipBody(t('mission'), t('missionOne'))));
        } else if (missions.length > 1) {
            const first = found.itemMissions.length ? `${key}:im` : `${key}:bm`;
            const chip = el('button', { type: 'button', class: 'v-chip obtain-chip', 'data-obtain-way': 'mission', 'aria-expanded': String(folds.has(first)), title: t('missionToggle') }, chipBody(t('mission'), t('missionCount', { n: H.num(missions.length) })));
            chip.addEventListener('click', () => {
                const fold = [...node.querySelectorAll('[data-obtain-fold]')].find((item) => item.getAttribute('data-obtain-fold') === first);
                if (!fold) return;
                fold.open = !fold.open;
                chip.setAttribute('aria-expanded', String(fold.open));
                if (fold.open) fold.querySelector('summary')?.focus({ preventScroll: true });
            });
            chips.push(chip);
        }
        if (found.itemMissions.length && (missions.length > 1 || found.bpMissions.length)) extra.push(missionList(`${key}:im`, t('itemMissionsList', { n: H.num(found.itemMissions.length) }), found.itemMissions, '', previewAttrs(node)));
        if (found.bpMissions.length && (missions.length > 1 || found.itemMissions.length)) extra.push(missionList(`${key}:bm`, t('bpMissionsList', { n: H.num(found.bpMissions.length) }), found.bpMissions, t('poolNote'), previewAttrs(node)));
        if (missions.length === 1 && found.bpMissions.length === 1 && !found.itemMissions.length) extra.push(el('p', { class: 'obtain-note' }, t('poolNote')));

        // 전리품 (wave2a:loot) — 다른 방법과 같은 칩 하나 + 접는 목록 "전리품 획득처"
        const ids = lootIds(node, found);
        const drop = ids.length ? loot(ids) : null;
        let lootLine = '';
        if (ids.length && lootState === 'loading') {
            chips.push(el('span', { class: 'v-chip obtain-chip is-static is-waiting', 'data-obtain-way': 'loot', role: 'status' }, chipBody(t('loot'), t('lootWaiting'))));
        } else if (ids.length && lootState === 'error') lootLine = t('lootFailed');
        else if (drop && !drop.families.length) {
            // 전리품 표만 다른 빌드로 남아 있으면 "없다"로 읽히지 않게 그 빌드를 적는다.
            const build = lootIndex.gameVersion !== index.gameVersion && lootIndex.gameVersion;
            lootLine = build ? t('lootMissingBuild', { build }) : t('lootMissing');
        } else if (drop) {
            const foldKey = `${key}:loot`;
            const chip = el('button', { type: 'button', class: 'v-chip obtain-chip', 'data-obtain-way': 'loot', 'aria-expanded': String(folds.has(foldKey)), title: t('lootToggle') }, chipBody(t('loot'), t('lootFact', { n: H.num(drop.families.length) })));
            chip.addEventListener('click', () => {
                const fold = [...node.querySelectorAll('[data-obtain-fold]')].find((item) => item.getAttribute('data-obtain-fold') === foldKey);
                if (!fold) return;
                fold.open = !fold.open;
                chip.setAttribute('aria-expanded', String(fold.open));
                if (fold.open) fold.querySelector('summary')?.focus({ preventScroll: true });
            });
            chips.push(chip);
            // 보관함이 기본이라 따로 적지 않는다. 바닥에 놓이는 물건으로도 나오면 그것만 덧붙인다.
            const row = (family) => el('li', {}, el('span', {}, family.name),
                !family.npc && family.flags & LOOT.loose ? el('span', { class: 'obtain-meta' }, family.flags & LOOT.crate ? `${t('lootCrate')} · ${t('lootLoose')}` : t('lootLoose')) : null);
            const sites = drop.families.filter((family) => !family.npc);
            const npcs = drop.families.filter((family) => family.npc);
            extra.push(foldable(foldKey, t('lootTitle', { n: H.num(drop.families.length) }),
                sites.length ? el('p', { class: 'obtain-count' }, t('lootPlaces')) : null,
                sites.length ? el('ul', { class: 'obtain-list obtain-loot' }, sites.map(row)) : null,
                npcs.length ? el('p', { class: 'obtain-count' }, t('lootNpc')) : null,
                npcs.length ? el('ul', { class: 'obtain-list obtain-loot' }, npcs.map(row)) : null,
                drop.tiers.length ? el('p', { class: 'obtain-note' }, t('lootTier', { tiers: drop.tiers.join(' · ') })) : null,
                drop.places.length ? el('p', { class: 'obtain-note' }, t('lootBodies', { places: drop.places.join(' · ') })) : null,
                drop.asked > 1 ? el('p', { class: 'obtain-note' }, t('lootVariants', { n: H.num(drop.asked), m: H.num(drop.found) })) : null,
                npcs.length ? el('p', { class: 'obtain-note' }, t('lootNpcNote')) : null,
                el('p', { class: 'obtain-note', 'data-obtain-loot-basis': '' }, t('lootBasis')),
                // 전리품 표는 획득 경로 표와 따로 뽑으므로 게임 빌드를 따로 적는다.
                // wave2a:loot (integration) — 같은 빌드면 아래 획득 경로 기준 줄과 겹치므로 따로 적지 않는다.
                (() => { if (lootIndex?.gameVersion && lootIndex.gameVersion === index?.gameVersion) return null; /* 전리품 표의 builtAt 은 게임 빌드 날짜라 '추출' 날짜로 적지 않는다 — 빌드만 적는다. */ const stamp = H.dataStamp?.({ gameVersion: lootIndex?.gameVersion }); return stamp instanceof Node ? stamp : null; })()));
        }

        const parts = [el('h4', { class: 'obtain-title' }, t(asBlueprint ? 'titleItem' : 'title'))];
        if (chips.length) parts.push(el('ul', { class: 'obtain-chips' }, chips.map((chip) => el('li', {}, chip))));
        // 판매처를 확인하지 못했으면 "없다"고 하지 않는다.
        if (price.state === 'error') parts.push(el('p', { class: 'obtain-note', role: 'status' }, t('buyFailed')));
        else if (!chips.length) parts.push(el('p', { class: 'v-empty obtain-empty' }, t('none')));
        parts.push(...extra);
        const tail = [price.state === 'none' ? t('noShopData') : '', lootLine].filter(Boolean).join(' ');
        if (tail) parts.push(el('p', { class: 'obtain-note' }, tail));

        // 사용처 (함선 부품만: 기본으로 달고 나오는 함선)
        if (found.ships) {
            parts.push(el('h4', { class: 'obtain-title' }, t('usedTitle')));
            if (!found.ships.length) parts.push(el('p', { class: 'obtain-note' }, t('usedNone')));
            else {
                const ships = [...found.ships].sort((a, b) => a.name.localeCompare(b.name, H.lang()));
                const row = (ship) => el('li', {},
                    ship.id ? el('a', { class: 'obtain-link', href: H.buildHash('ships', { ship: ship.id }), title: t('shipOpen') }, ship.name) : el('span', {}, ship.name),
                    ship.count > 1 ? el('span', { class: 'obtain-meta' }, t('perShip', { n: H.num(ship.count) })) : null);
                const list = (rows) => el('ul', { class: 'obtain-list obtain-ships' }, rows.map(row));
                // 휴대폰: 목록을 접어 둔다. 넓은 화면: 다섯 척까지 보이고 나머지는 "외 N척" 뒤에.
                if (H.phone?.()) parts.push(foldable(`${key}:ships`, t('usedAll', { n: H.num(ships.length) }), list(ships)));
                else {
                    parts.push(el('p', { class: 'obtain-count' }, t('usedShips', { n: H.num(ships.length) })), list(ships.slice(0, SHOWN)));
                    if (ships.length > SHOWN) parts.push(foldable(`${key}:ships`, t('usedMore', { n: H.num(ships.length - SHOWN) }), list(ships.slice(SHOWN))));
                }
                parts.push(el('p', { class: 'obtain-note' }, t('usedNote')));
            }
        }
        const stamp = H.dataStamp?.(index);
        if (stamp instanceof Node) parts.push(stamp);
        node.replaceChildren(...parts);
        // 다른 화면으로 가는 연결을 누르면 부른 화면에 알린다(로드아웃은 떠 있는 상세 창을 닫는다).
        // 임무 요약 창이 그 클릭을 가로챘으면(화면을 떠나지 않으면) 알리지 않는다 — 문서 단의 처리가 끝난 뒤에 본다.
        node.onclick = (event) => {
            if (!event.target.closest?.('a[href^="#"]')) return;
            window.setTimeout(() => { if (!event.defaultPrevented) options?.onLeave?.(); }, 0);
        };
    }

    // 구매 칩: 부른 화면의 판매처 단추(탭)를 누르거나, 판매처 목록으로 옮겨 간다.
    function goTo(selector) {
        let target = null;
        try { target = document.querySelector(selector); } catch (_error) { target = null; }
        if (!target) return;
        if (target.matches('button, [role="tab"]')) { target.click(); return; }
        target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        const focus = target.matches('a, [tabindex]') ? target : target.querySelector('h3, h4, summary, a, button');
        if (focus) { if (!focus.matches('a, button, summary, [tabindex]')) focus.setAttribute('tabindex', '-1'); focus.focus({ preventScroll: true }); }
    }

    function refill() {
        if (lastFill?.root?.isConnected) fill(lastFill.root, lastFill.options);
    }

    /** root 안의 빈 자리([data-obtain-kind][data-obtain-id])를 모두 채운다. 화면을 다시 그릴 때마다 불러도 된다. */
    function fill(root, options) {
        if (!root?.querySelectorAll) return;
        const nodes = [...(root.matches?.('[data-obtain-kind][data-obtain-id]') ? [root] : []), ...root.querySelectorAll('[data-obtain-kind][data-obtain-id]')];
        if (!nodes.length) return;
        lastFill = { root, options };
        if (indexState === 'idle') load().catch(() => {}).finally(refill);
        if (lootState === 'idle') loadLoot().catch(() => {}).finally(refill); // wave2a:loot
        for (const node of nodes) {
            try { draw(node, options); } catch (error) { console.warn('obtain: draw failed', error); node.replaceChildren(); node.hidden = true; }
        }
    }

    window.VOLT_OBTAIN = { fill, load, lookup, loot };
})();
