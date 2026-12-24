// "전리품 획득처" 표 (data/loot/index.json, scripts/loot/build-loot-index.mjs) — wave2a:loot
// 1) 손으로 쓴 작은 모형(fixture)으로 해석 규칙과 출력 모양을 본다. 2) 가짜 게임 기록 몇 개로 5.0 테마를 읽는 부분을 본다.
// 3) 저장된 표가 같은 모양이고 작으며, 확률을 싣지 않고, 다른 게임 자료와 같은 빌드인지 본다.
// 저장된 표를 다시 만들려면 게임 파일이 있어야 하므로 여기서는 다시 만들지 않는다(모양만 본다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractModel, FAMILIES, FLAG, TIERS, familyOf, resolveLoot, serialize, OUT_FILE } from '../../scripts/loot/build-loot-index.mjs';

const model = JSON.parse(readFileSync(new URL('../fixtures/loot-model.json', import.meta.url), 'utf8'));
const { index, report } = resolveLoot(model);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fam = (key) => FAMILIES.findIndex((row) => row[0] === key);
const familiesOf = (id) => Object.fromEntries((index.items[id]?.f || []).map(([at, flags]) => [FAMILIES[at][0], flags]));
const ID = (n) => `00000000-0000-4000-8000-00000000000${n}`;

test('fixture: output shape — header, family / tier / place tables, items keyed by game id', () => {
    assert.equal(index.schema, 1);
    assert.equal(index.gameVersion, '9.9.9.1');
    assert.equal(index.builtAt, '2026-12-01');
    assert.equal(index.families.length, FAMILIES.length);
    for (const row of index.families) {
        assert.equal(row.length, 4);
        assert.match(row[0], /^[a-z_]+$/);
        assert.ok(row[1] && row[2], `family ${row[0]} has both names`);
        assert.ok(row[3] === 0 || row[3] === 1);
    }
    assert.deepEqual(index.tiers, [['Common', '커먼'], ['Uncommon', '언커먼'], ['Rare', '레어'], ['Epic', '에픽'], ['Legendary', '전설']]);
    assert.deepEqual(index.places, [['Hurston', '허스턴 [Hurston]']]);
    for (const [id, entry] of Object.entries(index.items)) {
        assert.match(id, UUID);
        assert.ok(entry.c && Array.isArray(entry.n) && entry.n[0]);
        assert.ok(entry.f.length > 0);
        for (const [at, flags] of entry.f) { assert.ok(index.families[at], `family ${at}`); assert.ok(flags >= 1 && flags <= 7); }
        if ('r' in entry) assert.ok(index.tiers[entry.r]);
        for (const place of entry.p || []) assert.ok(index.places[place]);
    }
});

test('fixture: Additive adds event items back, Cumulative narrows, layers keep only matching tags', () => {
    // 동굴: 이벤트를 빼고(Cumulative) 이벤트를 다시 더한다(Additive) → 일반 소총과 이벤트 소총 둘 다
    assert.equal(familiesOf(ID(1)).cave, FLAG.crate);
    assert.equal(familiesOf(ID(2)).cave, FLAG.crate);
    // 물류 센터 무기: 이벤트를 빼기만 한다 → 이벤트 소총은 없다
    assert.equal(familiesOf(ID(1)).distribution, FLAG.crate);
    assert.equal(familiesOf(ID(2)).distribution, undefined);
    // 세력 층: 세력 투구는 "Faction" 선택에 맞으므로 남는다
    assert.equal(familiesOf(ID(5)).distribution, FLAG.crate);
});

test('fixture: loose items, NPC bodies, class lists and the CanGenerateAsLoot pool', () => {
    assert.deepEqual(familiesOf(ID(3)), { generic: FLAG.loose, npc_hostile: FLAG.npc });
    assert.equal(index.families[fam('npc_hostile')][3], 1);
    // 태그로 고를 때는 CanGenerateAsLoot 가 붙은 것만: 틀(template)은 나오지 않는다
    assert.equal(index.items[ID(4)], undefined);
    // 클래스 목록으로 적힌 것은 그대로
    assert.equal(familiesOf(ID(6)).planet, FLAG.crate);
    assert.deepEqual(index.items[ID(6)].p, [0]);
    assert.equal(index.items[ID(1)].r, TIERS.indexOf('common'));
    assert.equal(index.items[ID(2)].r, TIERS.indexOf('rare'));
    assert.deepEqual(index.items[ID(1)].n, ['Test Rifle', '테스트 소총']);
    assert.deepEqual(index.items[ID(2)].n, ['Test Rifle Event']);
});

test('fixture: a source that selects nothing is reported, not invented', () => {
    assert.equal(report.empty.length, 1);
    assert.equal(report.empty[0][0], 'LootGeneration_MultiSlotpreset_Kareah');
    assert.equal(report.empty[0][4], 'table-selects-nothing');
    assert.equal(Object.values(index.items).some((entry) => entry.f.some(([at]) => at === fam('kareah'))), false);
});

test('family rules: NPC bodies, planets and caves land in the right family; unknown names fall to "other"', () => {
    assert.equal(FAMILIES[familyOf('EntityClassDefinition.PU_Human-Xenothreat-Grunt-Male-Heavy_01')][0], 'npc_hostile');
    assert.equal(FAMILIES[familyOf('NPC_Archetypes_Male_Human_Civilians_Prisoner_03')][0], 'npc_civilian');
    assert.equal(FAMILIES[familyOf('Corpse_Civilian')][0], 'npc_corpse');
    assert.equal(FAMILIES[familyOf('HarvestableProviderPreset.HPP_Stanton3a')][0], 'planet');
    assert.equal(FAMILIES[familyOf('HPP_Lagrange_A')][0], 'space');
    assert.equal(FAMILIES[familyOf('Loot_Caves_Unoccupied_Sand_Pyro')][0], 'cave');
    assert.equal(FAMILIES[familyOf('Cave_Prison_Harvestables')][0], 'prison');
    assert.equal(FAMILIES[familyOf('LootGeneration_SlotPreset_DerelictOutpost')][0], 'outpost_derelict');
    assert.equal(FAMILIES[familyOf('V3SlotPreset_DistributionCentres_HighSecurtiy')][0], 'distribution');
    assert.equal(FAMILIES[familyOf('SomethingNew_2027')][0], 'other');
    // 검토 뒤 고침: Kaboos 는 닉스 성계의 정거장(StarMapObject Nyx_Kaboos*), 이름에 장소가 없는 묶음은 기타.
    assert.equal(FAMILIES[familyOf('SubHarvestableMultiConfigRecord.LootGeneration_SlotPreset_Kaboos')][0], 'nyx');
    assert.equal(FAMILIES[familyOf('LootGeneration_SlotPreset')][0], 'other');
    assert.equal(FAMILIES[familyOf('LootGeneration_SlotPreset_FoodandDrink')][0], 'other');
    assert.equal(FAMILIES.some((row) => row[0] === 'ship_mission'), false);
    // 5.0.205.33738 의 새 이름: 337종의 교전 NPC, 스톰 브레이커 시설, 닉스 I 거점에 놓인 일반 묶음(@천체는 만드는 스크립트가 붙인다)
    assert.equal(FAMILIES[familyOf('V2_Combatant_Criminal_Light_SMG_GenericOutlaws')][0], 'npc_hostile');
    assert.equal(FAMILIES[familyOf('V2_Combatant_Lawful_Heavy_LMG_Foxwell')][0], 'npc_hostile');
    assert.equal(FAMILIES[familyOf('Storm_LabFacility')][0], 'asd');
    assert.equal(FAMILIES[familyOf('SubHarvestableMultiConfigRecord.V3SlotPreset_Loot_Generic_HCD')][0], 'generic');
    assert.equal(FAMILIES[familyOf('V3SlotPreset_Loot_Generic_HCD@nyx1')][0], 'nyx');
    assert.ok(FAMILIES.length >= 20 && FAMILIES.length <= 32);
});

// 게임 기록 몇 개를 흉내 낸 것: 기록 이름 → 내용. 실제 자료처럼 테마를 묶음 · 안쪽 설정 · 칸 · 거점에 나누어 붙였다.
const ref = (name) => ({ __record: name, name });
const tagList = (...names) => names.map((name) => ref(`Tag.${name}`));
const tagFilter = (all, none = []) => ({ __type: 'PoolFilter_Tags', tagFilter: { positiveTags: tagList(...all), negativeTags: tagList(...none) } });
const theme = (kind, steps, layers = []) => ({ theme: { tags: tagList(kind), secondaryChoices: layers, poolFilters: { __type: 'PoolFilter_Sequence', filters: steps.map(([mode, filter]) => ({ mode, filter })) } } });
const themes = (...names) => names.map((name) => ref(`LootThemeRecord.${name}`));
const rifle = (...names) => ({ tags: tagList('CanGenerateAsLoot', 'Rifle', ...names), Components: [{ __type: 'SAttachableComponentParams', AttachDef: { Type: 'WeaponPersonal' } }] });
const crate = (...names) => ({ __type: 'SubHarvestableSlot', lootConfig: { lootTableV3: ref('LootTableV3Record.Rifles'), lootConstraints: { themes: themes(...names) } } });
function fakeGame(extra = {}) {
    const data = {
        ...Object.fromEntries(['CanGenerateAsLoot', 'Rifle', 'Event', 'Common', 'Outlaws', 'SafetyNet', 'Rarity', 'FactionTheme'].map((name) => [`Tag.${name}`, { tagName: name }])),
        'Tag.Faction': { tagName: 'Faction', children: tagList('Outlaws') },
        'LootGenerationGlobalParams.Params': { themeCategoryOrdering: { tags: tagList('SafetyNet', 'Rarity', 'FactionTheme') } },
        'EntityClassDefinition.plain': rifle('Common'), 'EntityClassDefinition.outlaw': rifle('Common', 'Outlaws'), 'EntityClassDefinition.event': rifle('Common', 'Event'), 'EntityClassDefinition.ungraded': rifle(),
        'LootTableV3Record.Rifles': { __type: 'LootTableV3Record', lootTable: { lootArchetypes: [{ weight: 1, archetype: { entries: [{ weight: 1, selector: { __type: 'LootArchetypeV3Selector_Tags', tags: { positiveTags: tagList('Rifle') } } }] } }] } },
        'LootThemeRecord.Net': theme('SafetyNet', [['Cumulative', tagFilter([], ['Event'])], ['Cumulative', tagFilter([], ['Faction'])]]),
        'LootThemeRecord.Rarity': theme('Rarity', [], [{ choices: [{ name: 'Common', weight: 1, selector: { tags: { positiveTags: tagList('Common') } } }] }]),
        'LootThemeRecord.Outlaws': theme('FactionTheme', [['Additive', tagFilter(['Outlaws'])]]),
        'SubHarvestableMultiConfigRecord.V3SlotPreset_TechOutpost': { multiConfig: { lootThemes: themes('Outlaws'), taggedConfigs: [{ __type: 'TaggedSubHarvestableConfig', name: 'Weapons', subConfig: { subConfigManual: { lootThemes: themes('Rarity'), subHarvestables: [crate('Net')] } } }] } },
        'SubHarvestableMultiConfigRecord.V3SlotPreset_Loot_Generic_HCD': { multiConfig: { lootThemes: themes('Net'), subHarvestables: [crate()] } },
        'HierarchicalContextualDataPresetRecord.Faction_HCD_Outlaws': { HCDs: [{ themes: themes('Outlaws') }] }, ...extra,
    };
    const records = Object.keys(data).map((name) => ({ id: name, name, structIndex: name.startsWith('EntityClassDefinition.') ? 1 : 0 }));
    return { records, structByName: new Map([['EntityClassDefinition', { index: 1 }]]), recordsOfType: (type) => records.filter((record) => record.name.startsWith(`${type}.`)), readRecord: (record) => data[record.name] };
}

test('5.0 themes: read on the preset, the inner config, the slot and the site, and applied in the game order', () => {
    const names = { en: new Map(), ko: new Map() };
    const read = (sites) => resolveLoot(extractModel(fakeGame(), { ...names, sites })).index;
    const kinds = (table, cls) => (Object.values(table.items).find((entry) => entry.c === cls)?.f || []).map(([at]) => FAMILIES[at][0]);
    const table = read([{ preset: 'SubHarvestableMultiConfigRecord.V3SlotPreset_Loot_Generic_HCD', body: 'nyx1', location: 'HierarchicalContextualDataPresetRecord.Faction_HCD_Outlaws' }]);
    // 칸에 붙은 안전망(이벤트 · 세력 모두 빼기)이 먼저, 묶음에 붙은 세력 테마가 나중이다: 세력 소총은 되돌아오고 이벤트 소총은 빠진다.
    assert.deepEqual(kinds(table, 'plain'), ['outpost', 'nyx', 'generic']);
    assert.deepEqual(kinds(table, 'outlaw'), ['outpost', 'nyx']);
    assert.deepEqual(kinds(table, 'event'), []);
    // 안쪽 설정의 등급 테마: 등급 태그가 없는 소총은 그 상자에서 나오지 않고, 커먼 태그는 등급이 된다.
    assert.deepEqual(kinds(table, 'ungraded'), ['nyx', 'generic']);
    assert.deepEqual(Object.values(table.items).map((entry) => [entry.c, entry.r]).sort(), [['outlaw', 0], ['plain', 0], ['ungraded', undefined]]);
    // 거점을 모르면(--cache-dir) 거점에서만 되돌아오는 세력 물건은 빠진다.
    assert.deepEqual(kinds(read([]), 'outlaw'), ['outpost']);
    // 다음 패치에 모르는 걸러내기 형식이 생기면 조용히 넘기지 않고 멈춘다.
    assert.throws(() => extractModel(fakeGame({ 'LootThemeRecord.Net': theme('SafetyNet', [['Cumulative', { __type: 'PoolFilter_New' }]]) }), names), /PoolFilter_New/);
});

test('saved index: same shape, small enough for a lazy load, and no chances or percentages', () => {
    // Windows 작업트리는 core.autocrlf 로 줄 끝이 CRLF 일 수 있다(저장소에는 LF).
    const text = readFileSync(OUT_FILE, 'utf8').replace(/\r\n/g, '\n');
    const saved = JSON.parse(text);
    assert.equal(saved.schema, 1);
    assert.match(saved.gameVersion, /^\d+\.\d+\.\d+\.\d+$/);
    assert.match(saved.builtAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(text.length < 2 * 1024 * 1024, `index is ${text.length} bytes`);
    assert.equal(serialize(saved), text, 'file is written by serialize()');
    assert.deepEqual(saved.families.map((row) => row[0]), FAMILIES.map((row) => row[0]));
    assert.equal(saved.tiers.length, TIERS.length);
    for (const [en, ko] of saved.tiers) assert.ok(en && ko, 'tier names come from global.ini');
    const items = Object.entries(saved.items);
    assert.ok(items.length > 2000, `${items.length} items`);
    for (const [id, entry] of items) {
        assert.match(id, UUID);
        assert.deepEqual(Object.keys(entry).filter((key) => !['c', 'n', 'f', 'r', 'p'].includes(key)), [], id);
        for (const [at, flags] of entry.f) { assert.ok(saved.families[at], id); assert.ok(flags >= 1 && flags <= 7, id); }
        if ('r' in entry) assert.ok(saved.tiers[entry.r], id);
        for (const place of entry.p || []) assert.ok(saved.places[place], id);
    }
    assert.doesNotMatch(text, /\d\s*%|chance|probab|확률\s*\d/i);
});

test('saved index: same game build as the other data, grades kept, and six sample items', () => {
    const data = (path) => JSON.parse(readFileSync(new URL(`../../data/${path}`, import.meta.url), 'utf8'));
    const saved = data('loot/index.json');
    assert.equal(saved.gameVersion, data('loadout/meta.json').gameVersion);
    // 테마를 읽지 못하면 등급이 거의 다 사라진다(5.0 을 예전 방식으로 읽으면 4,616종 가운데 53종). 지금은 91.6%.
    const items = Object.values(saved.items);
    const graded = items.filter((entry) => 'r' in entry).length;
    assert.ok(graded / items.length >= 0.85, `${graded} of ${items.length} items have a grade`);
    // 화면처럼 스킨·버전을 합쳐 센 획득처 수와 등급. 5.0.205.33738 기준이라 새 빌드를 뽑으면 함께 바꾼다.
    const groups = new Map(['weapons', 'armor'].flatMap((file) => data(`gear/${file}.json`).groups).map((group) => [group.id, group]));
    const sample = (id) => {
        const entries = groups.get(id).variants.map(([uuid]) => saved.items[uuid]).filter(Boolean);
        return [new Set(entries.flatMap((entry) => entry.f.map(([at]) => at))).size, [...new Set(entries.map((entry) => entry.r))].sort().map((at) => saved.tiers[at][1]).join(' · ')];
    };
    assert.deepEqual(sample('behr_rifle_ballistic_03'), [19, '커먼 · 언커먼']); // CQ7 소총 (4.10 표에서는 3)
    assert.deepEqual(sample('asad_rifle_energy_01'), [19, '커먼 · 언커먼']); // 모델-K2 소총
    assert.deepEqual(sample('rsi_odyssey_centurion_helmet_01'), [15, '언커먼 · 레어']); // 카우딜로 헬멧
    assert.deepEqual(sample('srvl_utility_light_core_02'), [12, '커먼']); // 마이즈마 코어
    assert.deepEqual(sample('ccc_medium_armor_helmet_01~2'), [1, '전설']); // 에이브스 헬멧 에포크: 닉스 I 거점에서만 나온다. --cache-dir 로 만든 표에는 없다
    assert.deepEqual(sample('doom_armor_medium_helmet_xenothreatcommader'), [0, '']); // 이벤트 전용 도살자 헬멧: 전리품으로 뽑히는 태그가 없다
});

test('saved index: sample items from the report are present with their families', () => {
    const saved = JSON.parse(readFileSync(OUT_FILE, 'utf8'));
    const byClass = new Map(Object.values(saved.items).map((entry) => [entry.c, entry]));
    for (const cls of ['behr_rifle_ballistic_01', 'ksar_rifle_energy_01', 'rrs_specialist_heavy_core_01_01_01', 'vgl_armor_medium_helmet_01_01_01', 'crlf_consumable_healing_01']) {
        const entry = byClass.get(cls);
        assert.ok(entry, cls);
        assert.ok(entry.f.length > 0, cls);
    }
    // 메드펜은 바닥에 놓인 물건으로도, NPC 몸에서도 나온다
    const medpen = byClass.get('crlf_consumable_healing_01');
    assert.ok(medpen.f.some(([, flags]) => flags & FLAG.loose));
    assert.ok(medpen.f.some(([, flags]) => flags & FLAG.npc));
});
