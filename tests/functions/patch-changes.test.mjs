// wave2a:patch-changes — game-data refresh runner and patch-change generator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addBuildRow, CATEGORIES, diffCategory, diffSummaries, flatten, norm, summarizeData, upsertIndex } from '../../scripts/gamedata/patch-summary.mjs';
import { writeChanges } from '../../scripts/gamedata/patch-changes.mjs';
import { OLD_BUILD_OK, oldBuildFiles, planSteps, readDataFiles, STEPS, VERSIONED_FILES, versionMismatches } from '../../scripts/gamedata/refresh-all.mjs';
import { parseBuildManifest, sameBuild } from '../../scripts/gamedata/game-cache.mjs';

const data = (path) => JSON.parse(readFileSync(new URL(`../../data/${path}`, import.meta.url), 'utf8'));

// A tiny data/ tree: two ships, a gun, a shield, one blueprint, one mission title.
function fixture({ gameVersion = '4.10.200.1', changelist = '100', scm = 200, extraShip = false, gunDmg = 0.800000011920929, order = 'ab', koName = '알파' } = {}) {
    const ships = [
        { id: 'alpha', gameClass: 'test_alpha', nameKo: koName, size: 'S1', crewSize: 1, cargoScu: 0, hp: 1000, speeds: { scm, navMax: 1000 }, fuel: { hydrogenScu: 1 } },
        { id: 'bravo', gameClass: 'test_bravo', nameKo: '브라보', size: 'S2', crewSize: 2, cargoScu: 8, hp: 2000, speeds: { scm: 150, navMax: 900 } },
    ];
    if (extraShip) ships.push({ id: 'charlie', gameClass: 'test_charlie', size: 'S3', crewSize: 3, cargoScu: 16, hp: 3000, speeds: { scm: 100 } });
    const files = {
        'loadout/meta.json': { gameVersion, version: `4.10.0-LIVE.${changelist}`, builtAt: '2026-12-04T00:00:00Z' },
        'canonical/ships-canonical.json': { ships: order === 'ab' ? ships : [...ships].reverse() },
        'canonical/presentation-ships.json': { records: [{ id: 'alpha', name: 'Alpha' }, { id: 'bravo', name: 'Bravo' }, { id: 'charlie', name: 'Charlie' }] },
        'loadout/index.json': { ships: [{ cls: 'test_alpha' }] },
        'loadout/stock-comparison.json': { ships: { alpha: { pilot: 100, shield: 500 } } },
        'loadout/items.json': { items: {
            'gun-1': { cls: 'GUN_1', type: 'WeaponGun', size: 1, grade: 'A', name: 'Gun One', hp: 100, power: { use: 1, gen: 0 }, w: { rpm: 600, dmg: { physical: gunDmg } }, ports: [{ name: 'x' }], tags: ['a'] },
            'shield-1': { cls: 'SHLD_1', type: 'Shield', size: 1, name: 'Shield One', sh: { hp: 1000, res: { physical: [0, 0.25] } } },
            'door-1': { cls: 'DOOR', type: 'Door', name: 'Door' },
        } },
        'loadout/ko.json': { names: { 'gun-1': '건 원' } },
        'crafting/blueprints.json': { materials: [{ id: 'Iron' }], recipes: [{ s: 60, slots: [{ o: [{ mat: 0, scu: 0.5 }] }] }], blueprints: [{ id: 'BP_1', name: { en: 'Gun One', ko: '건 원' }, r: 0 }] },
        'contracts/mission-list.json': { texts: [['Clear the Area', '지역 소탕']], contracts: [{ t: 0 }, { t: 0 }] },
    };
    return (path) => (path in files ? structuredClone(files[path]) : null);
}

test('norm keeps 6 significant digits so 32-bit float noise is not a change', () => {
    assert.equal(norm(0.800000011920929), 0.8);
    assert.equal(norm(161410896), 161411000);
    assert.equal(norm(undefined), null);
    assert.equal(norm(Number.NaN), null);
    assert.equal(norm('S1'), 'S1');
});

test('flatten joins number arrays, skips listed top-level keys and object arrays', () => {
    const out = flatten({ name: 'x', a: { b: 1, c: [1, 2] }, ports: [{ n: 1 }], list: [{ z: 1 }] }, new Set(['name', 'ports']));
    assert.deepEqual(out, { 'a.b': 1, 'a.c': '1/2' });
});

test('summary keeps only compared values, links and Korean names; missing source files stay null (not zero)', () => {
    const summary = summarizeData(fixture());
    assert.equal(summary.gameVersion, '4.10.200.1');
    assert.equal(summary.changelist, '100');
    assert.equal(summary.missionsTotal, 2);
    assert.deepEqual(summary.categories.ships.alpha.link, { ship: 'alpha', loadout: 'test_alpha' });
    assert.deepEqual(summary.categories.ships.bravo.link, { ship: 'bravo' });
    assert.equal(summary.categories.ships.alpha.v.pilotDps, 100);
    assert.equal(summary.categories.ships.bravo.v.pilotDps, undefined, 'no stock loadout: field left out, not 0');
    assert.ok(summary.categories.components['gun-1']);
    assert.equal(summary.categories.components['door-1'], undefined, 'structural parts are not compared');
    assert.equal(summary.categories.components['gun-1'].v['w.dmgTotal'], 0.8);
    assert.equal(summary.categories.components['gun-1'].v.ports, undefined);
    assert.equal(summary.categories.components['shield-1'].v['sh.res.physical'], '0/0.25');
    assert.equal(summary.categories.blueprints.BP_1.v.materials, 'Iron 0.5 SCU');
    assert.equal(summary.categories.missions['Clear the Area'].v.count, 2);
    assert.equal(summary.categories.weapons, null);
    assert.equal(summary.categories.commodities, null);
});

test('diff: added, removed and changed (old -> new) by id; ordering, float noise and Korean-only renames are ignored', () => {
    const before = summarizeData(fixture());
    const same = summarizeData(fixture({ order: 'ba', gunDmg: 0.8, koName: '알파 개정' }));
    const quiet = diffSummaries(before, same, { generatedAt: 'x' });
    for (const key of CATEGORIES) {
        const { added, removed, changed } = quiet.totals[key];
        assert.equal((added || 0) + (removed || 0) + (changed || 0), 0, key);
    }
    const after = summarizeData(fixture({ gameVersion: '4.10.201.2', changelist: '200', scm: 250, extraShip: true }));
    const diff = diffSummaries(before, after, { generatedAt: '2026-12-04T00:00:00Z' });
    assert.deepEqual(diff.from, { gameVersion: '4.10.200.1', changelist: '100', builtAt: '2026-12-04T00:00:00Z' });
    assert.equal(diff.to.gameVersion, '4.10.201.2');
    assert.deepEqual(diff.categories.ships.added.map((row) => row.id), ['charlie']);
    assert.deepEqual(diff.categories.ships.changed, [{ id: 'alpha', name: { en: 'Alpha', ko: '알파' }, link: { ship: 'alpha', loadout: 'test_alpha' }, changes: [['scm', 200, 250]] }]);
    assert.equal(diff.totals.ships.before, 2);
    assert.equal(diff.totals.ships.after, 3);
    assert.equal(diff.totals.weapons.missing, 'both');
    const back = diffSummaries(after, before, { generatedAt: 'x' });
    assert.deepEqual(back.categories.ships.removed.map((row) => row.id), ['charlie']);
});

test('a value that disappears is reported as null (shown as "not in game data"), never as 0', () => {
    const diff = diffCategory({ a: { name: { en: 'A' }, v: { hp: 10 } } }, { a: { name: { en: 'A' }, v: {} } });
    assert.deepEqual(diff.changed[0].changes, [['hp', 10, null]]);
    assert.deepEqual(diffCategory(null, { a: { v: {} } }).missing, 'before');
});

test('an id change under the same English name is one changed row (id old -> new), not an added plus a removed row', () => {
    const diff = diffCategory({ PlasmaFuel: { name: { en: 'Hydrogen Fuel', ko: '수소 연료' }, v: { group: 'Fuel' } }, Iron: { name: { en: 'Iron' }, v: {} } },
        { HydrogenFuel: { name: { en: 'Hydrogen Fuel', ko: '수소 연료' }, v: { group: 'Gas' } }, Iron: { name: { en: 'Iron' }, v: {} } });
    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, []);
    assert.deepEqual(diff.changed, [{ id: 'HydrogenFuel', name: { en: 'Hydrogen Fuel', ko: '수소 연료' }, changes: [['id', 'PlasmaFuel', 'HydrogenFuel'], ['group', 'Fuel', 'Gas']] }]);
    // Two candidates with the same name on one side: not paired (it is not clear which one was renamed).
    const unclear = diffCategory({ a: { name: { en: 'Same' }, v: {} } }, { b: { name: { en: 'Same' }, v: {} }, c: { name: { en: 'Same' }, v: {} } });
    assert.equal(unclear.added.length, 2);
    assert.equal(unclear.removed.length, 1);
});

test('a ship that left the game files (gameMissing) is reported as removed, not as changed to empty values', () => {
    const base = fixture();
    const gone = (path) => {
        const file = base(path);
        if (path === 'canonical/ships-canonical.json') file.ships = file.ships.map((ship) => (ship.id === 'bravo' ? { id: 'bravo', gameClass: 'test_bravo', gameMissing: true, nameKo: null, size: null, crewSize: null, cargoScu: null, hp: null, speeds: { scm: null } } : ship));
        if (path === 'loadout/meta.json') file.gameVersion = '5.0.1.1';
        return file;
    };
    const diff = diffSummaries(summarizeData(base), summarizeData(gone), { generatedAt: 'x' });
    assert.deepEqual(diff.categories.ships.removed.map((row) => row.id), ['bravo']);
    assert.deepEqual(diff.categories.ships.changed, []);
    assert.equal(diff.totals.ships.after, 1);
});

test('English name changes are reported; summaries of another schema are refused', () => {
    const diff = diffCategory({ a: { name: { en: 'Old' }, v: {} } }, { a: { name: { en: 'New' }, v: {} } });
    assert.deepEqual(diff.changed[0].changes, [['name', 'Old', 'New']]);
    assert.throws(() => diffSummaries({ schema: 0 }, { schema: 1 }));
});

test('index keeps one row per build, newest first', () => {
    const make = (to, from) => ({ from: { gameVersion: from }, to: { gameVersion: to }, generatedAt: 'x', totals: { ships: { added: 1, removed: 0, changed: 2 } } });
    let index = upsertIndex(null, make('4.10.200.5', '4.10.100.1'), '4.10.200.5.json');
    index = upsertIndex(index, make('4.10.201.2', '4.10.200.5'), '4.10.201.2.json');
    index = upsertIndex(index, make('4.10.201.2', '4.10.200.5'), '4.10.201.2.json');
    assert.deepEqual(index.builds.map((row) => row.to), ['4.10.201.2', '4.10.200.5']);
    assert.deepEqual(index.builds[0].totals.ships, { added: 1, removed: 0, changed: 2 });
});

test('writeChanges writes the build file and index, and refuses to compare a build with itself', () => {
    const dir = mkdtempSync(join(tmpdir(), 'volt-patch-'));
    try {
        const before = summarizeData(fixture());
        const after = summarizeData(fixture({ gameVersion: '4.10.201.2', scm: 300 }));
        assert.throws(() => writeChanges({ before, after: before, outDir: dir }), /같은 빌드/);
        const { file } = writeChanges({ before, after, outDir: dir, generatedAt: 'x' });
        assert.ok(existsSync(file));
        const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
        assert.equal(index.builds[0].file, '4.10.201.2.json');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('build-info row: added once with no public name, flagged for the owner; existing rows are kept', () => {
    const base = { schema: 1, note: 'n', builds: { '4.10.200.58746': { patch: '4.10.3', build: '58746', changelist: '13165946', confirmed: true } } };
    const { info, added } = addBuildRow(base, { Version: '4.10.201.48085', RequestedP4ChangeNum: '13220821' });
    assert.equal(added, true);
    assert.deepEqual(info.builds['4.10.200.58746'], base.builds['4.10.200.58746']);
    const row = info.builds['4.10.201.48085'];
    assert.equal(row.patch, null);
    assert.equal(row.confirmed, false);
    assert.equal(row.needsName, true);
    assert.equal(row.build, '48085');
    assert.equal(row.changelist, '13220821');
    assert.equal(addBuildRow(info, { Version: '4.10.201.48085', RequestedP4ChangeNum: '1' }).added, false);
    assert.throws(() => addBuildRow(base, { Version: 'latest' }));
});

test('runner: every step runs after the steps it reads from, and --from / --only select steps', () => {
    const seen = new Set();
    for (const step of STEPS) {
        for (const need of step.needs || []) assert.ok(seen.has(need), `${step.id} needs ${need} first`);
        seen.add(step.id);
        assert.ok(existsSync(new URL(`../../${step.script}`, import.meta.url)), step.script);
    }
    const plan = planSteps({ cache: 'C', p4k: 'P', ko: 'K', research: null, from: 'contracts' });
    assert.equal(plan[0].id, 'contracts');
    assert.deepEqual(plan[0].argv, ['scripts/contracts/build-contracts-data.mjs', '--cache-dir', 'C', '--ko-ini', 'K']);
    const systems = planSteps({ cache: 'C', p4k: 'P', ko: 'K', research: 'R.json', only: ['loadout-systems'] });
    assert.deepEqual(systems[0].argv, ['scripts/loadout/build-systems-data.mjs', '--cache-dir', 'C', '--research', 'R.json']);
    assert.deepEqual(planSteps({ cache: 'C', p4k: 'P', ko: 'K', only: ['loadout-systems'] })[0].argv.slice(-2), ['--cache-dir', 'C']);
    assert.throws(() => planSteps({ from: 'nope' }));
    assert.throws(() => planSteps({ only: ['nope'] }));
    // The loot table was missing here for one patch. It reads Data.p4k itself: the site files are not in the cache.
    const [loot, obtain] = planSteps({ cache: 'C', p4k: 'P', ko: 'K', only: ['loot', 'obtain'] });
    assert.deepEqual([loot.id, obtain.id], ['loot', 'obtain']);
    assert.deepEqual(loot.argv, ['scripts/loot/build-loot-index.mjs', '--p4k', 'P', '--ko-ini', 'K']);
    assert.ok(VERSIONED_FILES.includes('loot/index.json'));
});

test('runner helpers: build manifest parsing and version consistency', () => {
    const build = parseBuildManifest('﻿{"Data":{"Branch":"sc-alpha-4.10.0","Version":"4.10.201.48085","RequestedP4ChangeNum":"13220821"}}');
    assert.equal(build.Version, '4.10.201.48085');
    assert.throws(() => parseBuildManifest('{"Data":{"Version":"4.10"}}'));
    assert.ok(sameBuild(build, { ...build, BuildId: 'other' }));
    assert.ok(!sameBuild(build, { ...build, RequestedP4ChangeNum: '1' }));
    const read = (file) => (file === 'trade/cargo.json' ? { gameVersion: 'old' } : { gameVersion: 'new' });
    assert.deepEqual(versionMismatches(read, 'new'), [['trade/cargo.json', 'old']]);
});

test('old-build scan: names every data file that still carries an older build, except the ones kept on purpose', () => {
    const build = { Version: '5.0.205.33738', RequestedP4ChangeNum: '13468618' };
    const files = [
        ['loot/index.json', '{"gameVersion":"4.10.201.48085"}'], ['new/table.json', '{"note":"4.10.201.48085, 4.10.201.48085","build":"4.10.200.58746"}'], ['loadout/ko.json', '{"dataVersion":"4.10.0-LIVE.13220821"}'],
        ['gear/weapons.json', '{"gameVersion":"5.0.205.33738"}'], ['loadout/items.json', '{"version":"5.0.0-LIVE.13468618"}'], ['volt-data.js', 'patch 4.10.3, schema 1.2.3'],
        ['patch-changes/5.0.205.33738.json', '{"from":"4.10.201.48085"}'], ['gear/models.json', '{"gameBuild":"4.10.200.58746"}'], ['patch-changes.json', '{"from":"4.10.201.48085"}'],
    ];
    assert.deepEqual(oldBuildFiles(files, build), [
        ['loot/index.json', ['4.10.201.48085']], ['new/table.json', ['4.10.201.48085', '4.10.200.58746']], ['loadout/ko.json', ['4.10.0-LIVE.13220821']], ['patch-changes.json', ['4.10.201.48085']],
    ]);

    // The committed data: nothing is left behind, and every exception names a real file and says why.
    const { gameVersion, version } = data('loadout/meta.json');
    const committed = readDataFiles();
    assert.ok(committed.some(([file]) => file === 'loot/index.json'));
    assert.deepEqual(oldBuildFiles(committed, { Version: gameVersion, RequestedP4ChangeNum: version.split('.').pop() }), []);
    for (const [path, reason] of Object.entries(OLD_BUILD_OK)) {
        assert.ok(existsSync(new URL(`../../data/${path}`, import.meta.url)), path);
        assert.ok(reason.length > 5, path);
    }
});

test('committed patch-change files match the index, the build table and the data build', () => {
    const index = data('patch-changes/index.json');
    const info = data('build-info.json');
    assert.ok(index.builds.length >= 1);
    for (const row of index.builds) {
        const changes = data(`patch-changes/${row.file}`);
        assert.equal(changes.to.gameVersion, row.to);
        assert.equal(changes.from.gameVersion, row.from);
        assert.ok(info.builds[row.to], `build-info has ${row.to}`);
        for (const key of CATEGORIES) {
            const diff = changes.categories[key];
            assert.equal(diff.added.length, changes.totals[key].added, key);
            assert.equal(diff.removed.length, changes.totals[key].removed, key);
            assert.equal(diff.changed.length, changes.totals[key].changed, key);
        }
        assert.ok(readFileSync(new URL(`../../data/patch-changes/${row.file}`, import.meta.url)).length < 2_000_000, 'summaries, not full dumps');
    }
    // The newest compared build is the build the site data was extracted from.
    assert.equal(index.builds[0].to, data('loadout/meta.json').gameVersion);
    for (const file of VERSIONED_FILES) assert.equal(data(file).gameVersion, index.builds[0].to, file);
});
