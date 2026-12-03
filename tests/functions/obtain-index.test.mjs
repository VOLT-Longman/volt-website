// "구하는 방법 · 어디에 쓰이나" 찾아보기 표 (data/obtain/index.json, scripts/obtain/build-obtain-index.mjs).
// 표가 바탕 자료와 맞는지(최신인지), 그리고 잇는 규칙이 자료에 적힌 것만 쓰는지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildObtainIndex, readSources, serialize, OUT_FILE } from '../../scripts/obtain/build-obtain-index.mjs';

const sources = readSources();
const built = buildObtainIndex(sources);
const saved = JSON.parse(readFileSync(OUT_FILE, 'utf8'));

test('the saved index is current: rebuilding it from the data files gives the same file', () => {
    assert.equal(readFileSync(OUT_FILE, 'utf8'), serialize(built), 'Run: node scripts/obtain/build-obtain-index.mjs');
});

test('the index carries the game build of its sources and stays small', () => {
    assert.equal(saved.schema, 1);
    assert.equal(saved.gameVersion, sources.blueprints.gameVersion);
    assert.equal(saved.gameVersion, sources.missions.gameVersion);
    assert.match(saved.builtAt, /^\d{4}-\d{2}-\d{2}T/);
    // 임무 6 MB · 설계도 0.5 MB · 함선 파일 223개를 대신하는 표다. 300 KB 를 넘으면 무엇이 불었는지 본다.
    assert.ok(serialize(built).length < 300 * 1024, `index is ${serialize(built).length} bytes`);
});

test('every reference inside the index points at an existing row', () => {
    const missionRow = (row) => {
        assert.ok(row[0] === -1 || saved.titles[row[0]], 'title');
        assert.ok(row[1] === -1 || saved.givers[row[1]], 'giver');
        assert.match(row[2], /^[0-9a-f-]{36}$/);
        assert.ok(row[3] >= 1);
    };
    for (const pool of saved.pools) { assert.ok(pool.length > 0); pool.forEach(missionRow); }
    for (const [id, owned, pools] of saved.bps) {
        assert.ok(sources.blueprints.blueprints.some((bp) => bp.id === id), id);
        assert.ok(owned === 0 || owned === 1);
        for (const pool of pools) assert.ok(saved.pools[pool], `pool ${pool}`);
    }
    for (const entry of Object.values(saved.ship)) {
        for (const bp of entry.b || []) assert.ok(saved.bps[bp]);
        for (const [ship, count] of entry.u || []) { assert.ok(saved.ships[ship]); assert.ok(count >= 1); }
        (entry.m || []).forEach(missionRow);
    }
    for (const [id, entry] of Object.entries(saved.gear)) {
        const group = [...sources.weapons.groups, ...sources.armor.groups].find((item) => item.id === id);
        assert.ok(group, id);
        for (const [bp, at] of entry.b || []) { assert.ok(saved.bps[bp]); assert.ok(group.variants[at], `${id} variant ${at}`); }
        (entry.m || []).forEach(missionRow);
    }
    for (const [cls, entry] of Object.entries(saved.att)) {
        assert.ok(sources.attachments.attachments[cls], cls);
        for (const bp of entry.b || []) assert.ok(saved.bps[bp]);
    }
});

test('links are the ones written in the data, not guesses', () => {
    const blueprintById = new Map(sources.blueprints.blueprints.map((bp) => [bp.id, bp]));
    const missionIds = new Set(sources.missions.contracts.map((contract) => contract.id));
    // 함선 부품 → 설계도: loadout/crafting.json 에 적힌 그 설계도
    for (const [uuid, entry] of Object.entries(saved.ship)) {
        const item = sources.items[uuid];
        assert.ok(item, uuid);
        if (entry.b) assert.equal(saved.bps[entry.b[0]][0], sources.recipes[item.cls].blueprint);
        if (entry.c) assert.equal(entry.c, sources.categories[item.type]);
    }
    // 개인 장비 → 설계도: 설계도의 u 가 그 스킨·버전의 고유번호
    for (const [id, entry] of Object.entries(saved.gear)) {
        const group = [...sources.weapons.groups, ...sources.armor.groups].find((item) => item.id === id);
        for (const [bp, at] of entry.b || []) assert.equal(blueprintById.get(saved.bps[bp][0]).u.toLowerCase(), String(group.variants[at][0]).toLowerCase());
    }
    // 부착물 → 설계도: id 와 영어 이름이 모두 같다
    for (const [cls, entry] of Object.entries(saved.att)) for (const bp of entry.b || []) {
        const blueprint = blueprintById.get(saved.bps[bp][0]);
        assert.equal(blueprint.id.toLowerCase(), `bp_craft_${cls.toLowerCase()}`);
        assert.equal(blueprint.name.en, sources.attachments.attachments[cls].name.en);
    }
    // 임무: 대표 임무가 실제로 있고, 그 임무가 그 묶음을 준다
    const poolIds = Object.keys(sources.blueprints.pools).filter((id) => sources.missions.contracts.some((contract) => (contract.bp || []).some((row) => row[0] === id)));
    assert.equal(saved.pools.length, poolIds.length);
    for (const pool of saved.pools) for (const row of pool) assert.ok(missionIds.has(row[2]));
    // 설계도가 속한 묶음: blueprints.json 의 pools 그대로
    const sample = saved.bps.find((row) => row[2].length);
    const sampleIndex = sources.blueprints.blueprints.findIndex((bp) => bp.id === sample[0]);
    const expected = Object.entries(sources.blueprints.pools).filter(([id, pool]) => poolIds.includes(id) && pool.e.some((row) => row[0] === sampleIndex)).length;
    assert.equal(sample[2].length, expected);
});

test('"used by" counts only default fittings of released ships', () => {
    const released = new Set(sources.released);
    for (const [cls] of saved.ships) assert.ok(released.has(cls), cls);
    // 글라디우스의 기본 동력 장치는 글라디우스를 싣고 있어야 한다.
    const gladius = sources.ships.aegs_gladius;
    const plant = gladius.slots.find((slot) => slot.port === 'hardpoint_power_plant').item;
    const at = saved.ships.findIndex((row) => row[0] === 'aegs_gladius');
    assert.ok(at >= 0);
    assert.ok(saved.ship[plant].u.some(([ship]) => ship === at));
    // 같은 부품을 둘 단 함선은 개수가 2다 (글라디우스의 냉각기 둘).
    const cooler = gladius.slots.find((slot) => slot.port === 'Hardpoint_cooler_left').item;
    assert.equal(saved.ship[cooler].u.find(([ship]) => ship === at)[1], 2);
});

test('an item with nothing known is simply absent (the screen then says "not in the data")', () => {
    const bare = Object.entries(sources.items).find(([uuid, item]) => !sources.recipes[item.cls] && !saved.ship[uuid]);
    assert.ok(bare, 'expected at least one part with no blueprint, mission or carrier');
    for (const entry of [...Object.values(saved.ship), ...Object.values(saved.gear), ...Object.values(saved.att)]) assert.ok(Object.keys(entry).length > 0);
});
