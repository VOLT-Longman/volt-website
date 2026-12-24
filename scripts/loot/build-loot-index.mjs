#!/usr/bin/env node
/**
 * "전리품 획득처" 찾아보기 표 → data/loot/index.json
 *
 * 어떤 물건이 어떤 종류의 상자 · 장소 묶음 · NPC 몸에서 나올 수 있는지를, 설치된 게임 파일(Game2.dcb)만으로 묶는다.
 * 외부 서비스에 접근하지 않는다. 게임 파일은 읽기 전용으로만 연다.
 *
 * 입력 (둘 중 하나):
 *   --p4k <Data.p4k>      게임 자료 묶음에서 Game2.dcb 와 영어 global.ini 를 바로 꺼낸다(권장: 설치된 LIVE 가 기준).
 *                         build_manifest.id 는 Data.p4k 옆에서 읽는다. 이때 행성 · 위성 이름과 거점도 찾는다(아래 "장소" · "거점").
 *   --cache-dir <폴더>    Game2.dcb · global.ini(영어) · build.json 이 든 폴더(다른 scripts/*-data 와 같은 방식). 장소와 거점은 찾지 않는다
 *                         (거점에서만 나오는 세력 물건이 빠지므로 data/loot/index.json 은 --p4k 로 만든다).
 *   --ko-ini <경로>       한국어 패치 global.ini. 물건 · 행성 이름과 전리품 등급 이름(커먼 · 레어 …)의 한글을 여기서 읽는다.
 *   --report <파일>       (선택) 확인용 통계(빈 출처, 걸러진 이유, 묶음별 수)를 JSON 으로 쓴다. 저장소 밖에 쓴다.
 *   --check               파일을 쓰지 않고, 지금 data/loot/index.json 과 다르면 종료 코드 1
 *
 * 따라가는 길 (게임 자료에 적힌 연결만):
 *   장소 묶음(SubHarvestableConfigRecord · SubHarvestableMultiConfigRecord · HarvestableProviderPreset)
 *     → 칸(SubHarvestableSlot): harvestableEntityClass = 상자 종류 또는 바닥에 놓이는 물건 하나, lootConfig = 상자에 채울 표
 *     → 표(LootTable / LootTableV3Record) → 묶음(LootArchetype / LootArchetypeV3) → 고르는 조건(태그 · 클래스 목록)
 *     → 물건(EntityClassDefinition, 태그 CanGenerateAsLoot 가 붙은 것만 태그로 뽑힌다. 클래스 목록으로 적힌 것은 그대로)
 *   NPC · 시신: EntityClassDefinition 의 LootGenerationComponentParams.lootConfig → 같은 표.
 *     (NPC 가 입고 든 장비는 여기 없다. 몸을 뒤졌을 때 더 나오는 물건만이다.)
 *   테마(LootThemeRecord, 5.0 부터): 걸러내기(poolFilters)와 보조 선택(secondaryChoices)을 한 기록에 모은 것. 붙는 곳은 넷이다.
 *     장소 묶음(multiConfig.lootThemes) · 그 안의 설정(subConfig.lootThemes) · 칸과 NPC(lootConstraints.themes) · 거점(아래 "거점").
 *     묶음 · 설정 · 거점에 붙은 테마는 그 안의 모든 칸에 적용된다. 칸의 poolFilter · secondaryChoices(4.10 까지의 방식)도 남아 있어 그 뒤에 잇는다.
 *     5.0 은 등급 · 이벤트 조건을 거의 다 테마로 옮겼다. 테마를 읽지 않으면 조건 없이 다 나오고 등급도 붙지 않는다(4,616종 가운데 53종만).
 *
 * 해석이 필요한 규칙 (게임 자료에 동작 설명이 없다 — 이름을 보고 정했다. 바뀌면 여기와 docs 를 함께 고친다):
 *   1) 걸러내기 순서(PoolFilter_Sequence)의 mode:
 *        Cumulative = 지금까지 남은 것 가운데 이 조건에 맞는 것만 남긴다(그리고).
 *        Additive   = 이 조건에 맞는 것을 처음 후보에서 다시 더한다(또는). 순서 안에 또 순서가 들어 있어도 그대로 이어서 본다.
 *      예전 조사(loot-probe)는 둘 다 "그리고"로 보아 이벤트 물건을 더하는 단계가 나머지를 모두 지웠다(빈 상자 338곳의 주 원인).
 *   2) 보조 선택(secondaryChoices) 층: 게임이 층마다 하나를 가중치로 고른 뒤 그 조건으로 다시 거른다고 본다.
 *      그래서 어느 층의 어떤 선택에도 맞지 않는 물건은 그 상자에서 나오지 않는 것으로 친다.
 *   3) 확률은 싣지 않는다. 게임 자료에는 상대 가중치만 있고, 실제로 나올 확률을 정하는 값(뽑는 횟수 · 빈 칸 처리)은 없다.
 *      대신 물건에 붙은 전리품 등급 태그(커먼 · 언커먼 · 레어 · 에픽 · 전설)를 사실 그대로 싣는다.
 *   4) 한 칸에 테마가 여럿이면 갈래 순서(LootGenerationGlobalParams.themeCategoryOrdering: 안전망 → 이벤트 → 등급 → 세력 → 분위기 → 내용)로 잇는다.
 *      맨 앞의 안전망이 이벤트 · 세력 물건을 모두 빼고 뒤의 세력 테마가 제 물건을 Additive 로 되돌린다 — 1)의 "처음 후보에서 다시"를 뒷받침한다.
 *
 * 장소 (--p4k 일 때만):
 *   행성 · 위성 지표용 묶음(HarvestableProviderPreset HPP_<천체>)이 그 천체의 장소 파일 ObjectContainers/PU/system/<성계>/<천체>.socpak 안에
 *   고유번호로 직접 적혀 있고, 이름이 같은 StarMapObject 가 있을 때만 그 천체 이름(global.ini)을 붙인다. 그 밖의 정확한 위치는 싣지 않는다.
 *
 * 거점 (--p4k 일 때만):
 *   닉스 I 의 거점들은 같은 장소 묶음(V3SlotPreset_Loot_Generic_HCD)을 쓰고, 어느 세력의 물건이 나오는지는 장소 파일(nyx1.socpak)에 거점마다 적힌
 *   설정(HierarchicalContextualDataPresetRecord Faction_HCD_*)의 테마가 정한다. 그래서 천체의 장소 파일에서 [묶음, 천체, 거점 설정]을 찾아
 *   그 묶음의 칸을 설정마다 한 번씩 더 본다(묶음 이름 뒤에 @천체). 어느 세력의 거점인지는 싣지 않고 "닉스 성계 지역"으로만 적는다.
 *
 * 읽지 않는 것 (알려진 틈):
 *   - 장소 파일 어디에도 적혀 있지 않은 장소 묶음도 센다(예: V3SlotPreset_ContestedZones). 게임이 다른 길로 부르는지, 쓰지 않는지 파일로는 알 수 없다.
 *   - 총과 함께 채우는 탄창(SpawnWith "MostSimilar")은 고르는 법이 파일에 없어 넣지 않는다. 탄창의 획득처가 총보다 적게 보일 수 있다.
 *   - HarvestablePreset 으로 적힌 칸(돌 · 식물 · 음료 · 함선 부품). 5.0.205 에서는 읽어도 더해지는 장소가 없다.
 *   - 행사 때만 아무 보관함에나 섞이는 목록(LootGenerationGlobalParams.specialEventArchetypes). 할로윈 목록의 헬멧 3종은 그래서 찾지 못한 것으로 나온다.
 *
 * 묶음 이름: 장소 묶음 · NPC 이름을 아래 FAMILIES 표의 규칙으로 25개 안팎의 묶음으로 모으고, 묶음 이름은 손으로 쓴 한국어 · 영어다.
 *   묶음 이름 안의 고유명사(오리슨 · 레브스키 · 클래셔 · 카레아 · 코발렉스)는 한국어 패치 표기를 따른다.
 *
 * 사용: node scripts/loot/build-loot-index.mjs --p4k "<StarCitizen/LIVE/Data.p4k>" --ko-ini "<korean_(south_korea)/global.ini>"
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_FILE = resolve(ROOT, 'data/loot/index.json');

// ── 묶음 표 ────────────────────────────────────────────────────────────────
// [key, 한국어, 영어, 규칙]. 규칙은 장소 묶음 이름(예: Loot_Caves_Occupied_Rock) 또는 NPC 클래스 이름에 맞춘다. 위에서부터 처음 맞는 것.
// npc: true 인 묶음은 NPC 몸 · 시신에서 나오는 것이다.
export const FAMILIES = [
    ['npc_hostile', '적대 NPC 소지품', 'Hostile NPC bodies', /^(PU_Human_Enemy_GroundCombat|V2_Combatant_|PU_Human-(Outlaw|Criminal|Xenothreat|NineTails)|NPC_Archetypes-Male-Human-Pirate|PU_Pilots-Human-Criminal|Vanduul_Pilot)/i, { npc: true }],
    ['npc_civilian', '민간인 · 수감자 NPC 소지품', 'Civilian and prisoner NPC bodies', /^(NPC_Archetypes|PU_Human-Bounty)/i, { npc: true }],
    ['npc_corpse', '현장에 놓인 시신', 'Bodies placed in the world', /^Corpse_/i, { npc: true }],
    ['carryable', '들고 옮기는 보관함', 'Carryable containers', /^Carryable_/i],
    ['planet', '행성 · 위성 지표', 'Planet and moon surfaces', /^HPP_(Stanton|Pyro\d|AaronHalo)/i],
    ['space', '소행성대 · 우주 공간', 'Asteroid fields and open space', /^(HPP_|AsteroidCluster_)/i],
    ['cave', '동굴', 'Caves', /^(Loot_Caves_|Cave_(?!Prison)|LootGeneration_SlotPreset_Caves)/i],
    ['prison', '클래셔 교정 시설', 'Klescher Rehabilitation Facility', /Prison/i],
    ['outpost_derelict', '버려진 전초기지', 'Abandoned outposts', /DerelictOutpost/i],
    ['outpost', '지상 전초기지', 'Surface outposts', /(ColonialOutpost|TechOutpost|APX_MineFacility)/i],
    ['derelict', '난파선 · 함선 잔해', 'Derelict ships and wrecks', /(Derelict|ShipGraveyard)/i],
    ['distribution', '물류 센터', 'Distribution centres', /(DistributionCentre|DCDelving)/i],
    // Storm_LabFacility(5.0): 칸에 스톰 브레이커 출입 카드(HarvestablePreset_StormBreaker_TechnicalAccessCard_001)가 있는 ASD 시설이다.
    ['asd', 'ASD 연구 시설', 'ASD research facilities', /(ASDDelving|StormBreaker|Storm_Lab)/i],
    ['ugf', '지하 시설', 'Underground facilities', /UGFs?$/i],
    ['contested', '분쟁 구역', 'Contested zones', /(ContestedZone|GhostArena)/i],
    ['asteroid_base', '소행성 기지', 'Asteroid bases', /(AsteroidBase|_TSG$)/i],
    ['rockcracker', '암석 파쇄 작업장', 'Rock-cracking sites', /(RockCracker|Asteroid_RCD|BattagliaIntro)/i],
    ['station', '우주 정거장 · 휴게소', 'Space stations and rest stops', /(_Stations?(_|$)|Station_)/i],
    ['kareah', '보안 스테이션 카레아', 'Security Post Kareah', /Kareah/i],
    ['covalex', '코발렉스 시설', 'Covalex facilities', /Covalex/i],
    ['junk', '고철 처리장 · 판자촌', 'Junk sites and shanty towns', /Junksite/i],
    ['druglab', '불법 제조 시설', 'Illicit labs', /Jumptown/i],
    // FoodandDrink 은 이름에 장소가 없어 오리슨으로 묶지 않는다(기타).
    ['orison', '오리슨 플랫폼', 'Orison platforms', /FloatingIslands/i],
    // Kaboos: 게임 자료의 StarMapObject Nyx_Kaboos* · 한국어 패치 "QV" 정거장 — 닉스 성계의 장소다(함선 임무가 아니다).
    // @nyx1: 닉스 I 장소 파일의 거점에 놓인 묶음(아래 sites). 다른 천체의 거점이 생기면 이름 규칙대로 "여러 장소의 일반 보관함"이 된다.
    ['nyx', '닉스 성계 지역', 'Nyx system sites', /(Levski|WelcomeToNyx|VanduulInc|Battaglia|Kaboos|@nyx\d)/i],
    ['event', '이벤트 지역', 'Event sites', /(Orbageddon|Orb_|ORB_|_SOO$|Special_)/i],
    ['shipping', '화물 컨테이너', 'Shipping containers', /ShippingContainer/i],
    ['generic', '여러 장소의 일반 보관함', 'General-purpose containers', /^(V3SlotPreset_Loot_|LootGeneration_SlotPreset_Generic|V3SubHarvestableConfig_)/i],
    ['other', '기타 장소', 'Other locations', /./],
];
export const FLAG = { crate: 1, loose: 2, npc: 4 };
export const TIERS = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export function familyOf(name) {
    const short = String(name || '').split('.').pop();
    const at = FAMILIES.findIndex((row) => row[3].test(short));
    return at < 0 ? FAMILIES.length - 1 : at;
}

// ── 게임 파일 → 해석용 모형 ─────────────────────────────────────────────────
// 모형은 테스트에서 작은 손 자료(fixture)로 바꿔 끼울 수 있게 일반 객체로만 이루어진다.
//   items:   [{ id, cls, type, tags:[태그], loot:true|false, en, ko }]
//   tables:  { 표 이름: [{ w, entries: [{ w, sel }] }] }   sel = { all:[], none:[], groups:[[…]] } | { classes:[고유번호] }
//   filters: { 이름: 조건 }  조건 = { tags:{all,none} } | { white:[], black:[] } | { seq:[{ mode, f }] } | null
//   layers:  { 이름: [{ name, w, all:[], none:[] }] }
//   sources: [{ preset, slot, kind:'crate'|'loose'|'npc', container, table, filter, layers:[이름], item }]
//            filter 는 filters 의 이름 하나다. 테마가 여럿이면 순서대로 이은 이름('테마+테마+걸러내기')으로 새로 만들어 넣는다.
//   rarity:  { 태그: 'common'|… }, tierNames: { common: [en, ko] … }
//   places:  { 장소 묶음 이름: [[en, ko] …] }
// sites (--p4k 일 때만): [{ preset: 장소 묶음, body: 천체, location: 거점 설정 }] — scanPlaces 가 찾은 것
export function extractModel(df, { en, ko, sites = [] }) {
    const tagName = new Map(); const tagParent = new Map();
    for (const record of df.recordsOfType('Tag')) {
        const data = df.readRecord(record, 1);
        tagName.set(record.id, data.tagName);
        for (const child of data.children || []) if (child?.__record) tagParent.set(child.__record, record.id);
    }
    // 태그는 나무 모양이다(TagDatabase). 물건에 붙은 태그는 그 위 태그(예: Rifle → … → FPS)도 함께 가진 것으로 본다.
    // 이렇게 보지 않으면 "FPS" 처럼 위 태그로 고르는 예전 형식 표(LootTable)가 아무것도 고르지 못한다.
    const withAncestors = (list) => {
        const out = new Set();
        for (let tag of list) { let guard = 0; while (tag && !out.has(tag) && guard < 64) { out.add(tag); tag = tagParent.get(tag); guard += 1; } }
        return [...out];
    };
    const ids = (list) => {
        if (!list) return [];
        if (!Array.isArray(list)) { const inner = Object.values(list).find(Array.isArray); return inner ? ids(inner) : (list.__record ? [list.__record] : []); }
        return list.map((tag) => tag?.__record).filter(Boolean);
    };
    const term = (dnf) => ({ all: ids(dnf?.positiveTags), none: ids(dnf?.negativeTags) });
    const lootTag = [...tagName].filter(([, name]) => name === 'CanGenerateAsLoot').map(([id]) => id);
    const text = (map, key) => { const value = key ? map?.get(String(key).replace(/^@/, '').toLowerCase()) : undefined; return value && !/LOC_|PLACEHOLDER/.test(value) ? value.replace(/\\n/g, ' ').trim() : undefined; };

    const ecd = df.structByName.get('EntityClassDefinition').index;
    const items = []; const npcs = [];
    for (const record of df.records) {
        if (record.structIndex !== ecd) continue;
        let data; try { data = df.readRecord(record, 3); } catch { continue; }
        const components = data.Components || [];
        const cls = record.name.replace(/^EntityClassDefinition\./, '');
        const lootConfig = components.find((c) => c?.__type === 'LootGenerationComponentParams')?.lootConfig;
        const lootTable = lootConfig?.lootTable?.name || lootConfig?.lootTableV3?.name;
        if (lootTable) npcs.push({ preset: cls, kind: 'npc', table: lootTable, constraints: lootConfig.lootConstraints });
        const attach = components.find((c) => c?.__type === 'SAttachableComponentParams')?.AttachDef;
        if (!attach) continue;
        const tags = withAncestors(ids(data.tags));
        const key = attach.Localization?.Name;
        items.push({ id: record.id, cls, type: attach.Type, tags, loot: lootTag.some((tag) => tags.includes(tag)), en: text(en, key), ko: text(ko, key) });
    }
    const byRecordName = new Map(df.records.map((record) => [record.name, record]));
    const read = (name, depth = 10) => { const record = byRecordName.get(name); return record ? df.readRecord(record, depth) : null; };
    const itemByName = new Map(items.map((item) => [`EntityClassDefinition.${item.cls}`, item]));

    // 표
    const archetypeV3 = (node) => {
        if (!node) return [];
        if (node.__type === 'LootArchetypeV3_RecordRef') return archetypeV3(read(node.lootArchetypeRecord?.name)?.lootArchetype);
        if (node.__type === 'LootArchetypeV3Record') return archetypeV3(node.lootArchetype);
        return (node.entries || []).map((entry) => {
            const selector = entry.selector;
            if (selector?.__type === 'LootArchetypeV3Selector_EntityClasses') return { w: entry.weight, sel: { classes: ids(selector.entityClasses) } };
            if (selector?.__type === 'LootArchetypeV3Selector_Tags') return { w: entry.weight, sel: term(selector.tags) };
            return { w: entry.weight, sel: { classes: [] } };
        });
    };
    const archetypeV1 = (name) => {
        const data = read(name, 6); if (!data) return [];
        const excluded = ids(data.excludedTags?.tags);
        const groups = (data.secondaryOrGroups || []).map((group) => (group.entries || []).map((entry) => entry.tag?.__record).filter(Boolean)).filter((group) => group.length);
        return (data.primaryOrGroup?.entries || []).map((entry) => ({
            w: entry.weight,
            sel: { all: [entry.tag?.__record, ...ids(entry.additionalTags?.positiveTags)].filter(Boolean), none: [...ids(entry.additionalTags?.negativeTags), ...excluded], groups },
        }));
    };
    const tables = {};
    const useTable = (name) => {
        if (!name || tables[name]) return;
        const data = read(name, 12); const rows = [];
        if (data?.__type === 'LootTable') for (const row of data.lootArchetypes || []) rows.push({ w: row.weight, entries: archetypeV1(row.archetype?.name) });
        if (data?.__type === 'LootTableV3Record') for (const row of data.lootTable?.lootArchetypes || []) rows.push({ w: row.weight, entries: archetypeV3(row.archetype) });
        tables[name] = rows;
    };
    // 걸러내기
    const filters = {};
    const filterOf = (node) => {
        if (!node) return null;
        switch (node.__type) {
            case 'PoolFilterRecord': return filterOf(node.filter);
            case 'PoolFilter_RecordRef': return filterOf(read(node.filterRecord?.name));
            case 'PoolFilter_Tags': return { tags: term(node.tagFilter) };
            case 'PoolFilter_EntityClasses': return { white: ids(node.whitelist), black: ids(node.blacklist) };
            case 'PoolFilter_Sequence': return { seq: (node.filters || []).map((step) => ({ mode: step.mode, f: filterOf(step.filter) })) };
            // 모르는 형식을 조용히 넘기면 조건 없이 다 나오는 표가 된다(5.0 에서 테마가 그랬다) — 멈추고 규칙을 더한다.
            default: throw new Error(`모르는 걸러내기 형식: ${node.__type}`);
        }
    };
    const useFilter = (name) => { if (name && !(name in filters)) filters[name] = filterOf(read(name)); };
    const layers = {};
    const choicesOf = (layer) => (layer?.choices || []).map((choice) => ({ name: choice.name, w: choice.weight, ...term(choice.selector?.tags) }));
    const useLayer = (name) => { if (name && !layers[name]) layers[name] = choicesOf(read(name, 8)); return name; };
    const useLayers = (ref) => {
        if (!ref) return [];
        if (ref.__type === 'LootV3SecondaryChoicesRecordRef_SingleLayer') return ref.singleLayerRecord?.name ? [useLayer(ref.singleLayerRecord.name)] : [];
        if (ref.__type === 'LootV3SecondaryChoicesRecordRef_MultiLayer') return (read(ref.multiLayerRecord?.name, 4)?.layers || []).map((layer) => useLayer(layer.name)).filter(Boolean);
        return [];
    };
    // 5.0 테마(LootThemeRecord) = 걸러내기 + 보조 선택을 한 기록에 모은 것. 갈래(이벤트 · 등급 · 세력 …)마다 적용 순서가 정해져 있다.
    const themeRefs = (list) => (Array.isArray(list) ? list : []).map((theme) => theme?.name).filter(Boolean);
    const [globals] = df.recordsOfType('LootGenerationGlobalParams');
    const themeOrder = globals ? ids(df.readRecord(globals, 4).themeCategoryOrdering) : [];
    const themes = new Map();
    const useTheme = (name) => {
        if (!themes.has(name)) {
            const theme = read(name, 12)?.theme; const kinds = withAncestors(ids(theme?.tags));
            const rank = themeOrder.findIndex((tag) => kinds.includes(tag));
            filters[name] = filterOf(theme?.poolFilters);
            const own = (theme?.secondaryChoices || []).map((layer, at) => {
                if (layer.singleLayerRecord) return useLayer(layer.singleLayerRecord.name);
                layers[`${name}#${at}`] = choicesOf(layer); return `${name}#${at}`;
            }).filter((key) => layers[key]?.length);
            themes.set(name, { name, rank: rank < 0 ? themeOrder.length : rank, layers: own });
        }
        return themes.get(name);
    };
    // 여러 걸러내기를 순서대로 이은 하나
    const chain = (names) => {
        const used = names.filter((name) => filters[name]); const key = used.join('+');
        if (used.length > 1 && !(key in filters)) filters[key] = { seq: used.map((name) => ({ mode: 'Cumulative', f: filters[name] })) };
        return key;
    };

    // 장소 묶음 → 칸
    const sources = []; const referenced = new Set();
    const walk = (preset, node, slot, outer = []) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { for (const child of node) walk(preset, child, slot, outer); return; }
        const own = [...outer, ...themeRefs(node.lootThemes)]; // 묶음 · 설정에 붙은 테마는 그 안의 모든 칸에 적용된다
        if (node.__type === 'TaggedSubHarvestableConfig') { walk(preset, node.subConfig, node.name || slot, own); return; }
        if (node.__type === 'SubHarvestableConfigSingleRef' || node.__type === 'SubHarvestableConfigRef') {
            const name = node.subConfigRef?.name;
            if (name) { referenced.add(name); walk(preset, read(name, 12)?.subConfig, slot, own); }
            return;
        }
        if (node.__type === 'SubHarvestableSlot') {
            const lootConfig = node.lootConfig; const table = lootConfig?.lootTable?.name || lootConfig?.lootTableV3?.name;
            const entity = node.harvestableEntityClass?.name || node.harvestable?.name;
            if (table) sources.push({ preset, slot, kind: 'crate', container: entity?.split('.').pop(), table, constraints: lootConfig.lootConstraints, themes: own });
            else if (itemByName.has(node.harvestableEntityClass?.name)) sources.push({ preset, slot, kind: 'loose', item: itemByName.get(node.harvestableEntityClass.name).id });
            return;
        }
        for (const key in node) if (key !== '__type' && typeof node[key] === 'object') walk(preset, node[key], slot, own);
    };
    const presetTypes = ['SubHarvestableMultiConfigRecord', 'SubHarvestableConfigRecord', 'HarvestableProviderPreset'];
    for (const type of presetTypes) for (const record of df.recordsOfType(type)) walk(record.name, df.readRecord(record, 14), '');
    // 다른 장소 묶음 안에 끼워 쓰이는 묶음은 그것을 쓰는 쪽에서 이미 셌다(같은 물건이 두 번 다른 묶음으로 나오지 않게).
    const top = sources.filter((source) => !referenced.has(source.preset));
    // 거점에 놓인 묶음: 같은 칸을 거점 설정(세력)마다 한 번씩 더 본다. 거점의 테마는 묶음의 테마에 더해진다.
    const located = sites.flatMap(({ preset, body, location }) => {
        const extra = (read(location, 4)?.HCDs || []).flatMap((part) => themeRefs(part.themes));
        return top.filter((source) => source.preset === preset && source.kind === 'crate').map((source) => ({ ...source, preset: `${preset}@${body}`, themes: [...source.themes, ...extra] }));
    });
    const all = [...top, ...located, ...npcs].map((source) => {
        const out = { preset: source.preset.split('.').pop(), slot: source.slot || '', kind: source.kind };
        if (source.kind === 'loose') return { ...out, item: source.item };
        useTable(source.table);
        const filter = source.constraints?.poolFilter?.name; useFilter(filter);
        const themed = [...new Set([...(source.themes || []), ...themeRefs(source.constraints?.themes)])].map(useTheme).sort((a, b) => a.rank - b.rank);
        return { ...out, container: source.container || '', table: source.table, filter: chain([...themed.map((theme) => theme.name), filter]), layers: [...themed.flatMap((theme) => theme.layers), ...useLayers(source.constraints?.secondaryChoices)] };
    });

    // 전리품 등급: 이름이 Rarity 인 보조 선택 층의 선택 이름(Common …)과 그 선택이 가리키는 태그 하나, 그리고 이름이 Legendary 인 태그.
    const rarity = {};
    for (const [name, choices] of Object.entries(layers)) if (/Rarity/i.test(name)) for (const choice of choices) {
        const tier = String(choice.name || '').toLowerCase();
        if (TIERS.includes(tier) && choice.all.length === 1 && !choice.none.length) rarity[choice.all[0]] = tier;
    }
    // 전설 등급은 보조 선택 층에 선택지로 나오지 않는다. 걸러내기 V3PoolFilter_NoLegendaryRarity 가 빼는 태그가 그것이다.
    const noLegendary = filters.V3PoolFilter_NoLegendaryRarity !== undefined ? filters.V3PoolFilter_NoLegendaryRarity : filterOf(read('PoolFilterRecord.V3PoolFilter_NoLegendaryRarity'));
    for (const tag of noLegendary?.tags?.none || []) if (tagName.get(tag) === 'Legendary') rarity[tag] = 'legendary';
    const tierNames = Object.fromEntries(TIERS.map((tier) => [tier, [text(en, `mineabletype_rarity_${tier}`) || tier, text(ko, `mineabletype_rarity_${tier}`) || '']]));
    return { items, tables, filters, layers, sources: all, rarity, tierNames, places: {} };
}

// ── 모형 → 표 ──────────────────────────────────────────────────────────────
const matches = (item, term) => (term.all || []).every((tag) => item.tagSet.has(tag)) && !(term.none || []).some((tag) => item.tagSet.has(tag));
// pass = 앞 단계까지의 판정. 순서 안에 든 순서도 이어서 본다: Additive 는 어느 깊이에서든 처음 후보에서 다시 더한다.
function passFilter(item, filter, pass = true) {
    if (!filter) return pass;
    if (filter.tags) return pass && matches(item, filter.tags);
    if (filter.white || filter.black) return pass && (!(filter.white || []).length || filter.white.includes(item.id)) && !(filter.black || []).includes(item.id);
    for (const step of filter.seq || []) {
        if (step.mode === 'Additive') pass = pass || passFilter(item, step.f);
        else pass = passFilter(item, step.f, pass); // Cumulative (그리고 알 수 없는 값도 좁히는 쪽으로)
    }
    return pass;
}

/**
 * 모형에서 표를 만든다. → { index, report }
 * report 는 확인용 통계(빈 출처, 거른 이유)이며 저장소 파일에는 넣지 않는다.
 */
export function resolveLoot(model) {
    const items = model.items.map((item) => ({ ...item, tagSet: new Set(item.tags) }));
    const byId = new Map(items.map((item) => [item.id, item]));
    const pool = items.filter((item) => item.loot);
    const cache = new Map();
    const tableItems = (name) => {
        if (cache.has(name)) return cache.get(name);
        const found = new Set();
        for (const row of model.tables[name] || []) for (const entry of row.entries || []) {
            const sel = entry.sel || {};
            if (sel.classes) { for (const id of sel.classes) if (byId.has(id)) found.add(byId.get(id)); continue; }
            for (const item of pool) if (matches(item, sel) && (sel.groups || []).every((group) => group.some((tag) => item.tagSet.has(tag)))) found.add(item);
        }
        cache.set(name, found);
        return found;
    };
    const perItem = new Map(); // id → Map(familyIndex → flags)
    const placesOf = new Map(); // id → Set(place key)
    const report = { sources: model.sources.length, bySourceKind: {}, empty: [], emptyReasons: {}, layerDropped: 0, filterDropped: 0, familyItems: {}, familySources: {}, unnamed: [] };
    const add = (item, source, family, flag) => {
        if (!perItem.has(item.id)) perItem.set(item.id, new Map());
        const families = perItem.get(item.id);
        families.set(family, (families.get(family) || 0) | flag);
        for (const place of model.places?.[source.preset] || []) {
            if (!placesOf.has(item.id)) placesOf.set(item.id, new Map());
            placesOf.get(item.id).set(place.join('\n'), place);
        }
    };
    for (const source of model.sources) {
        report.bySourceKind[source.kind] = (report.bySourceKind[source.kind] || 0) + 1;
        const family = familyOf(source.preset);
        const key = FAMILIES[family][0];
        report.familySources[key] = (report.familySources[key] || 0) + 1;
        if (source.kind === 'loose') { const item = byId.get(source.item); if (item) add(item, source, family, FLAG.loose); continue; }
        // 전리품 칸이 달린 물건(예: 들고 옮기는 보관함)은 NPC 가 아니므로 보관함으로 친다.
        const flag = source.kind === 'npc' && FAMILIES[family][4]?.npc ? FLAG.npc : FLAG.crate;
        const candidates = tableItems(source.table);
        const filter = source.filter ? model.filters[source.filter] : null;
        const layers = (source.layers || []).map((name) => model.layers[name] || []);
        let kept = 0; let afterFilter = 0;
        for (const item of candidates) {
            if (!passFilter(item, filter)) { report.filterDropped += 1; continue; }
            afterFilter += 1;
            if (!layers.every((choices) => choices.some((choice) => matches(item, choice)))) { report.layerDropped += 1; continue; }
            kept += 1;
            add(item, source, family, flag);
        }
        if (!kept) {
            const reason = !(model.tables[source.table] || []).length ? 'table-missing-or-empty' : !candidates.size ? 'table-selects-nothing' : !afterFilter ? 'pool-filter' : 'secondary-layers';
            report.emptyReasons[reason] = (report.emptyReasons[reason] || 0) + 1;
            report.empty.push([source.preset, source.slot, source.table, source.filter, reason]);
        }
    }

    // 규칙이 모르는 이름: 기타 장소로 간 묶음, 장소 이름으로 읽힌 NPC. 5.0 의 V2_Combatant_* 337종이 이렇게 "기타 장소" 보관함이 될 뻔했다.
    const noRule = (source) => { const [key, , , , opts] = FAMILIES[familyOf(source.preset)]; return key === 'other' || (source.kind === 'npc' && !opts?.npc && key !== 'carryable'); };
    report.unnamed = [...new Set(model.sources.filter(noRule).map((source) => source.preset))].sort();

    // 표 만들기 (고유번호 순서로 — 같은 입력이면 같은 파일)
    const placeTable = new Map();
    const placeAt = (place) => { const key = place.join('\n'); if (!placeTable.has(key)) placeTable.set(key, { at: placeTable.size, place }); return placeTable.get(key).at; };
    const tierOf = (item) => { const tiers = [...new Set(item.tags.map((tag) => model.rarity?.[tag]).filter(Boolean))]; return tiers.length === 1 ? TIERS.indexOf(tiers[0]) : -1; };
    const out = {};
    for (const id of [...perItem.keys()].sort()) {
        const item = byId.get(id);
        const entry = { c: item.cls, n: item.ko && item.ko !== item.en ? [item.en || '', item.ko] : [item.en || ''] };
        entry.f = [...perItem.get(id).entries()].sort((a, b) => a[0] - b[0]);
        const tier = tierOf(item);
        if (tier >= 0) entry.r = tier;
        const places = placesOf.get(id);
        if (places) entry.p = [...places.values()].sort((a, b) => a[0].localeCompare(b[0])).map(placeAt);
        out[id] = entry;
        for (const [family] of entry.f) report.familyItems[FAMILIES[family][0]] = (report.familyItems[FAMILIES[family][0]] || 0) + 1;
    }
    report.items = Object.keys(out).length;
    report.pool = pool.length;
    report.poolReached = pool.filter((item) => out[item.id]).length;
    report.byType = {};
    for (const id of Object.keys(out)) { const type = byId.get(id).type || '?'; report.byType[type] = (report.byType[type] || 0) + 1; }
    return {
        index: {
            schema: 1,
            note: 'scripts/loot/build-loot-index.mjs 가 게임 파일에서 만든 파일. 손으로 고치지 않는다. 확률은 게임 자료에 없어 싣지 않는다.',
            gameVersion: model.gameVersion || '',
            builtAt: model.builtAt || '',
            // 묶음 = [key, 영어, 한국어, NPC 몸이면 1]
            families: FAMILIES.map(([key, ko, en, , opts]) => [key, en, ko, opts?.npc ? 1 : 0]),
            // 전리품 등급 = [영어, 한국어] (게임 글자: mineabletype_rarity_*)
            tiers: TIERS.map((tier) => model.tierNames?.[tier] || [tier, '']),
            // 장소 = [영어, 한국어] (StarMapObject 이름)
            places: [...placeTable.values()].map((row) => row.place),
            // 물건 고유번호 → { c: 클래스, n: [영어, 한국어], f: [[묶음 번호, 1 상자 | 2 바닥 | 4 NPC]], r: 등급 번호, p: [장소 번호] }
            items: out,
        },
        report,
    };
}

export const serialize = (index) => `${JSON.stringify(index)}\n`;

// ── 실행 ──────────────────────────────────────────────────────────────────
function loadIni(text) {
    const map = new Map();
    for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) { const at = line.indexOf('='); if (at > 0) map.set(line.slice(0, at).replace(/,P$/i, '').trim().toLowerCase(), line.slice(at + 1).trim()); }
    return map;
}
function unzip(buffer, zlib) {
    // socpak 은 보통 ZIP 이다(안쪽 파일은 deflate 또는 zstd).
    const out = []; const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0) return out;
    const count = buffer.readUInt16LE(end + 10); let p = buffer.readUInt32LE(end + 16);
    for (let i = 0; i < count && p + 46 <= buffer.length && buffer.readUInt32LE(p) === 0x02014b50; i += 1) {
        const method = buffer.readUInt16LE(p + 10); const size = buffer.readUInt32LE(p + 20); const nameLength = buffer.readUInt16LE(p + 28); const local = buffer.readUInt32LE(p + 42);
        const name = buffer.toString('latin1', p + 46, p + 46 + nameLength);
        p += 46 + nameLength + buffer.readUInt16LE(p + 30) + buffer.readUInt16LE(p + 32);
        const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        let data = buffer.subarray(start, start + size);
        try { if (method === 8) data = zlib.inflateRawSync(data); else if (method !== 0) data = zlib.zstdDecompressSync(data); } catch { continue; }
        out.push([name, data]);
    }
    return out;
}
/**
 * 천체의 장소 파일(ObjectContainers/PU/system/<성계>/<천체>.socpak)을 훑는다.
 * places: 행성 · 위성 지표 묶음(HPP_<천체>)이 그 천체의 장소 파일에 직접 적혀 있으면 천체 이름을 붙인다.
 * sites:  거점에 놓인 장소 묶음과 그 거점의 설정(세력). 거점 하나를 같은 고유번호로 hcd/<거점>.xml(설정)과 entdata(놓인 묶음)가 나누어 적는다.
 */
async function scanPlaces(p4k, df, en, ko) {
    const zlib = await import('node:zlib');
    const presets = new Map(df.recordsOfType('HarvestableProviderPreset').map((record) => [record.id, record.name.split('.').pop()]));
    const locations = new Map(df.recordsOfType('HierarchicalContextualDataPresetRecord').map((record) => [record.id, record.name]));
    const slotSets = new Map(df.recordsOfType('SubHarvestableMultiConfigRecord').map((record) => [record.id, record.name]));
    const stars = new Map();
    for (const record of df.recordsOfType('StarMapObject')) {
        const data = df.readRecord(record, 0); const key = String(data.name || '').replace(/^@/, '').toLowerCase();
        const english = en.get(key); if (english) stars.set(record.name.split('.').pop().toLowerCase(), [english, ko?.get(key) || '']);
    }
    const guids = (file) => [...new Set([...file.toString('latin1').matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)].map((match) => match[0].toLowerCase()))];
    const places = {}; const sites = new Map();
    for (const entry of p4k.find((name) => /^Data[\\/]ObjectContainers[\\/]PU[\\/]system[\\/][^\\/]+[\\/][^\\/]+\.socpak$/i.test(name))) {
        const body = entry.name.split(/[\\/]/).pop().replace(/\.socpak$/i, '').toLowerCase();
        const star = stars.get(body); if (!star) continue;
        let files; try { files = unzip(p4k.extract(entry), zlib); } catch { continue; }
        const here = new Map(); // 거점 고유번호 → 거점 설정
        for (const [name, file] of files) if (/\/hcd\/[^/]+\.xml$/i.test(name)) for (const id of guids(file)) if (locations.has(id)) here.set(name.slice(-40, -4).toLowerCase(), locations.get(id));
        for (const [name, file] of files) {
            const found = guids(file);
            for (const id of found) if (presets.get(id)?.toLowerCase() === `hpp_${body}`) places[presets.get(id)] = [star];
            if (!here.size || !/\/entdata\//i.test(name)) continue;
            const location = here.get(found.find((id) => here.has(id)));
            for (const id of found) if (location && slotSets.has(id)) sites.set([slotSets.get(id), body, location].join(), { preset: slotSets.get(id), body, location });
        }
    }
    return { places, sites: [...sites.values()] };
}

async function main() {
    const arg = (name) => { const at = process.argv.indexOf(name); return at > -1 ? process.argv[at + 1] : null; };
    const { DataForge } = await import('../gamedata/dataforge.mjs');
    const p4kPath = arg('--p4k'); const cacheDir = arg('--cache-dir'); const koPath = arg('--ko-ini');
    let dcb; let enText; let manifest; let p4k = null;
    if (p4kPath) {
        const { P4k } = await import('../gamedata/p4k.mjs');
        p4k = new P4k(p4kPath);
        const [dcbEntry] = p4k.find((name) => /^Data[\\/]Game2\.dcb$/i.test(name));
        const [iniEntry] = p4k.find((name) => /^Data[\\/]Localization[\\/]english[\\/]global\.ini$/i.test(name));
        if (!dcbEntry || !iniEntry) throw new Error('Data.p4k 안에서 Game2.dcb 또는 영어 global.ini 를 찾지 못했습니다.');
        dcb = p4k.extract(dcbEntry); enText = p4k.extract(iniEntry).toString('utf8');
        const manifestPath = resolve(dirname(p4kPath), 'build_manifest.id');
        manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
    } else if (cacheDir && existsSync(resolve(cacheDir, 'Game2.dcb'))) {
        dcb = readFileSync(resolve(cacheDir, 'Game2.dcb')); enText = readFileSync(resolve(cacheDir, 'global.ini'), 'utf8');
        const manifestPath = ['build.json', 'build_manifest.id'].map((name) => resolve(cacheDir, name)).find(existsSync);
        manifest = manifestPath ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
    } else {
        console.error('--p4k <Data.p4k> 또는 --cache-dir <Game2.dcb 가 있는 폴더> 가 필요합니다.'); process.exit(2);
    }
    const build = manifest.Data || manifest;
    const df = new DataForge(dcb);
    const en = loadIni(enText); const ko = koPath && existsSync(koPath) ? loadIni(readFileSync(koPath, 'utf8')) : null;
    const { places = {}, sites } = p4k ? await scanPlaces(p4k, df, en, ko) : {};
    p4k?.close();
    const model = extractModel(df, { en, ko, sites });
    model.places = places;
    model.gameVersion = build.Version || '';
    // 화면의 "게임 자료 기준" 날짜: 게임 빌드 날짜(같은 빌드면 같은 파일이 나오게 실행 시각을 쓰지 않는다).
    const stamp = Date.parse(build.BuildDateStamp || ''); model.builtAt = Number.isFinite(stamp) ? new Date(stamp).toISOString().slice(0, 10) : '';
    const { index, report } = resolveLoot(model);
    const text = serialize(index);
    const reportPath = arg('--report');
    if (reportPath) writeFileSync(reportPath, JSON.stringify({ ...report, places: model.places, size: text.length }, null, 1));
    console.log(`items ${report.items} (CanGenerateAsLoot pool ${report.pool}, reached ${report.poolReached}) · sources ${report.sources} · sites ${sites?.length || 0} · empty ${report.empty.length} ${JSON.stringify(report.emptyReasons)} · ${Math.round(text.length / 1024)} KB`);
    if (report.unnamed.length) console.log(`이름 규칙(FAMILIES)에 없는 묶음 ${report.unnamed.length}개 — 새로 생긴 이름이면 규칙을 더한다: ${report.unnamed.slice(0, 12).join(', ')}`);
    if (process.argv.includes('--check')) {
        const current = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, 'utf8').replace(/\r\n/g, '\n') : '';
        if (current !== text) { console.error('data/loot/index.json is not current. Re-run scripts/loot/build-loot-index.mjs.'); process.exit(1); }
        console.log('data/loot/index.json is current.');
        return;
    }
    mkdirSync(dirname(OUT_FILE), { recursive: true });
    writeFileSync(OUT_FILE, text);
    console.log(`Wrote ${OUT_FILE}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
