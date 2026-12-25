import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { buildAll, checkOutputs, entityAt, matchNames, measure, normalizeName, placeDistanceKm, MISSION_SHARD_SIZE, NOT_IN_GAME_DATA } from '../../scripts/ai/build-ai-indexes.mjs';
import { isFleetResource } from '../../functions/_shared/fleet-access.js';
import { onRequest } from '../../functions/_middleware.js';
import { TEST_ENV, memberCookie } from './helpers.mjs';
import { createSqliteDb } from './sqlite-d1.mjs';

// VOLT AI lookup files (data/ai/**): the contract is docs/volt-ai-data.md, the builder scripts/ai/build-ai-indexes.mjs.
const root = new URL('../../', import.meta.url);
const source = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const ai = (file) => JSON.parse(readFileSync(new URL(`data/ai/${file}`, root), 'utf8'));
const colsOf = (list) => Object.fromEntries(list.map((name, n) => [name, n]));
const built = buildAll();
const names = ai('names.json');
const resolve = (text) => matchNames(names, text).map((hit) => ({ key: hit.key, found: hit.refs.map((n) => entityAt(names, n)) }));
const idsOf = (text, kind) => resolve(text).flatMap((hit) => hit.found).filter((entity) => !kind || entity.kind === kind).map((entity) => entity.id);

test('data/ai is exactly what the build script produces, and every file is stamped', () => {
    assert.deepEqual(checkOutputs(built), [], 'run: npm run ai:index');
    const manifest = ai('manifest.json');
    assert.deepEqual(Object.keys(manifest.files).sort(), [...built.keys()].filter((file) => file !== 'manifest.json').sort());
    const version = source('data/contracts/missions.json').gameVersion;
    for (const file of built.keys()) {
        const data = ai(file);
        assert.equal(data.schema, 1, file);
        assert.equal(data.file, file);
        assert.equal(data.gameVersion, version, file);
        assert.match(data.builtAt, /^\d{4}-\d{2}-\d{2}T/, file);
        assert.ok(Object.keys(data.sources).length > 0, file);
        for (const hash of Object.values(data.sources)) assert.match(hash, /^[0-9a-f]{16}$/, file);
    }
    assert.equal(existsSync(new URL('data/ai/missions', root)), true);
    assert.equal(readdirSync(new URL('data/ai/missions', root)).length, Math.ceil(source('data/contracts/missions.json').contracts.length / MISSION_SHARD_SIZE));
});

test('Every file stays inside the CPU budget: small enough to parse in well under 2 ms on a desktop', () => {
    // Measured on the build PC (docs/volt-ai-data.md): every file under 1.4 ms. The byte limits are the real guard;
    // the time limit here is loose so a slow test machine does not fail the suite.
    const limits = { 'names.json': 900_000, 'blueprints.json': 650_000 };
    for (const row of measure(built)) {
        const limit = limits[row.file] ?? (row.file.startsWith('missions/') ? 300_000 : 400_000);
        assert.ok(row.bytes <= limit, `${row.file} is ${row.bytes} B (limit ${limit})`);
        assert.ok(row.parseMs < 6, `${row.file} parses in ${row.parseMs} ms`);
    }
});

test('Names index: sorted unique normalised keys, valid references, one entity table in kind order', () => {
    assert.equal(names.k.length, names.r.length);
    for (let i = 0; i < names.k.length; i += 1) {
        assert.equal(names.k[i], normalizeName(names.k[i]));
        if (i) assert.ok(names.k[i - 1] < names.k[i], `keys out of order at ${names.k[i]}`);
        for (const ref of [names.r[i]].flat()) assert.ok(Number.isInteger(ref) && ref >= 0 && ref < names.e.length);
    }
    assert.equal(names.kinds.reduce((total, [, count]) => total + count, 0), names.e.length);
    const kinds = Object.fromEntries(names.kinds.map(([kind, count]) => [kind, count]));
    // Catalog ships whose class left the game files (gameMissing) have no entity: they are listed in names.json `gone`.
    const canonShips = source('data/canonical/ships-canonical.json').ships;
    assert.equal(kinds.ship, canonShips.filter((ship) => !ship.gameMissing).length);
    assert.deepEqual((names.gone || []).map((row) => row[0]), canonShips.filter((ship) => ship.gameMissing).map((ship) => ship.id));
    for (const [, , since, keys] of names.gone || []) { assert.match(since, /^\d+\.\d+\.\d+\.\d+$/); assert.ok(keys.length && keys.every((key) => key.length >= 6 && !names.k.includes(key)), 'a gone name is not also an entity key'); }
    assert.equal(kinds.commodity, source('data/trade/world.json').commodities.length);
    for (const kind of ['mineral', 'material', 'place', 'region', 'system', 'faction', 'scope', 'rank', 'mtype', 'part', 'weapon', 'armor', 'attachment', 'blueprint', 'maker', 'term', 'site']) assert.ok(kinds[kind] > 0, kind);
    assert.equal(normalizeName(' 허스턴 [Hurston] — C2/헐 C! '), '허스턴hurstonc2헐c');
});

test('Member wording, typos and model codes resolve to the right entity', () => {
    const cases = [
        ['커블랙이랑 프맥 뭐가 더 나음?', 'ship', ['cutlass-black', 'freelancer-max']],
        ['헐c 화물 몇 scu야', 'ship', ['hull-c']],
        ['c2 어디서 삼?', 'ship', ['c2-hercules']],
        ['How many 32 SCU boxes fit in a C2 Hercules?', 'ship', ['c2-hercules']],
        ['카터필러로 3군데 들르는 루트', 'ship', ['caterpillar']],
        ['캐터필러 얼마', 'ship', ['caterpillar']],
        ['타우러스 화물칸', 'ship', ['constellation-taurus']],
        ['프로스펙터 렌트 되나요', 'ship', ['prospector']],
        ['콴타늄 어디서 캠?', 'mineral', ['Raw_Quantainium']],
        ['퀀타늄 시세', 'commodity', ['Quantanium', 'Raw_Quantainium']],
        ['퀀터늄 정제', 'commodity', ['Quantanium', 'Raw_Quantainium']],
        ['price of Quantainium', 'commodity', ['Quantanium', 'Raw_Quantainium']],
        ['금 시세 알려줘', 'commodity', ['Gold']],
        ['위도우 불법임?', 'commodity', ['Widow']],
        ['하다나이트로 뭐 만들 수 있음?', 'material', ['Hadanite']],
        ['에어리어18에서 사서 로어빌에 팔만한거', 'place', ['Stanton3_Area18', 'Stanton1_Lorville']],
        ['그림헥스 어디있음?', 'place', ['GrimHEX']],
        ['루인 스테이션 어느 행성에 있어', 'place', ['RR_P6_LEO']],
        ['아론 헤일로에서 뭐 나옴', 'region', ['AaronHalo']],
        ['파이로에 병원 있는 정거장', 'system', ['pyro']],
        ['바운티헌터 길드 평판', 'faction', ['Lawful_BountyHuntersGuild']],
        ['폭스웰 미션 뭐뭐 있음', 'faction', ['Lawful_FoxwellEnforcement']],
        ['레드윈드 계약 몇개', 'faction', ['Lawful_RedWindLinehaul']],
        ['How much standing do I need for Head Contractor?', 'rank', ['FactionReputationScope#5', 'ReputationScope_Guild#5']], // 5.0.205.33738: the new Guild ladder has the same rank name
        ['옴니스키 III 캐논 만들려면 재료', 'blueprint', ['BP_CRAFT_AMRS_LaserCannon_S1']],
        ['p4-ar에 달 수 있는 스코프', 'weapon', ['behr_rifle_ballistic_01']],
        ['스칼펠 저격총 설계도', 'weapon', ['ksar_sniper_ballistic_01']],
        ['스칼펠 저격총 청사진', 'weapon', ['ksar_sniper_ballistic_01']],
        ['청사진 어디서 얻어', 'term', ['topic.blueprint']],
        ['설계도 어디서 얻어', 'term', ['topic.blueprint']],
        ['청사진 화면 어디야', 'site', ['tool:fabricator']],
        ['S2 쉴드 중에 hp 제일 높은거', 'term', ['part.Shield']],
        ['s3 레이저 리피터 중에 젤 쎈거', 'term', ['gun.Laser Repeater']],
        ['헤비아머 코어 물리방어', 'term', ['armor.cls.heavy', 'armor.slot.core']],
        ['함대 가입 어떻게 함?', 'site', ['topic:join']],
        ['무역 경로 도구 어떻게 써요', 'site', ['tool:routes']],
    ];
    for (const [text, kind, ids] of cases) assert.deepEqual(idsOf(text, kind), ids, text);
});

test('Matching rule: longest match, word boundaries, short names need a clean ending, ambiguity returns candidates', () => {
    // "레이저 리피터" is the weapon type, not the ship Razor (레이저); alone, 레이저 is still the ship.
    assert.deepEqual(idsOf('s3 레이저 리피터', 'ship'), []);
    assert.deepEqual(idsOf('레이저 얼마야', 'ship').slice(0, 1), ['razor']);
    // Latin names only match whole words: craft is not RAFT, golden is not Gold.
    assert.deepEqual(idsOf('What do I need to craft it?', 'ship'), []);
    assert.deepEqual(idsOf('golden hour', 'commodity'), []);
    // A one or two letter Korean name must end the word or be followed by a particle, and may not span a space.
    assert.deepEqual(idsOf('금속 가격', 'commodity'), []);
    assert.deepEqual(idsOf('금은 어디서 팔아', 'commodity'), ['Gold']);
    assert.deepEqual(resolve('c2로 500만 들고 돌만한 무역루트').map((hit) => hit.key), ['c2', '무역루트']);
    assert.deepEqual(idsOf('몰이랑 프로스펙터 비교', 'ship'), ['mole', 'prospector']);
    assert.deepEqual(resolve('혼자 몰 수 있는 배').map((hit) => hit.key), []);
    // A name several entities share comes back with every candidate, the curated owner first.
    assert.deepEqual(idsOf('허큘리스 얼마', 'ship'), ['c2-hercules', 'a2-hercules', 'm2-hercules']);
    assert.deepEqual(idsOf('커틀러스 얼마', 'ship'), ['cutlass-black', 'cutlass-blue', 'cutlass-red', 'cutlass-steel']);
    const hadanite = resolve('Where can I find Hadanite?')[0].found.map((entity) => entity.kind);
    assert.deepEqual(hadanite, ['commodity', 'mineral', 'material']);
    // Positions point into the lower-cased question.
    const [hit] = matchNames(names, '그럼 Cutlass Black 은?');
    assert.equal('그럼 cutlass black 은?'.slice(hit.from, hit.to), 'cutlass black');
    // Nothing outside the game is ever a name.
    assert.deepEqual(resolve('오늘 저녁 뭐 먹지 ㅋㅋ'), []);
});

test('Missions index: one row per contract, decoded the way the mission screen decodes it', () => {
    const raw = source('data/contracts/missions.json');
    const index = ai('missions.json');
    const col = colsOf(index.cols);
    assert.equal(index.rows.length, raw.contracts.length);
    assert.equal(index.payCalcNote, NOT_IN_GAME_DATA);
    assert.equal(index.rows.filter((row) => row[col.pay] === 0).length, raw.stats.payCalculated);
    assert.equal(index.rows.filter((row) => row[col.pay] === 1).length, raw.stats.payFixed);
    assert.equal(index.rows.filter((row) => row[col.illegal] === 1).length, raw.stats.illegal);
    // A calculated reward never carries an amount: the game files have none.
    for (const row of index.rows) if (row[col.pay] !== 1) assert.equal(row[col.payAmount], null);
    const plain = (value) => String(value ?? '').replace(/\{[^{}]*\}/g, '…').replace(/[ \t]+/g, ' ').trim();
    for (const n of [0, 137, 404, 700, 911, 1203, 1500, 1750, 2001, raw.contracts.length - 1]) {
        const c = raw.contracts[n];
        const row = index.rows[n];
        assert.equal(row[col.id], c.id);
        assert.equal(index.titles[row[col.title]][1], plain(raw.texts[c.t]?.[0]));
        assert.equal(index.types[row[col.type]]?.[0] ?? '', c.type ?? '');
        assert.equal(index.factions[row[col.faction]]?.[0] ?? '', c.by ?? '');
        assert.deepEqual(Object.entries(index.systemBits).filter(([, bit]) => row[col.sys] & bit).map(([id]) => id).sort(), [...(c.sys || [])].sort());
        assert.equal(row[col.pay] === 1 ? row[col.payAmount] : null, typeof c.pay === 'object' && c.pay ? c.pay.a : null);
        assert.equal(row[col.minRank], Number.isInteger(c.min) ? c.min : null);
        if (Number.isInteger(c.min) && c.scope) assert.equal(row[col.minRep], raw.scopes[c.scope].ranks[c.min].min);
        assert.deepEqual(row[col.blueprints].map(([pool, chance]) => [index.pools[pool], chance]), (c.bp || []).map(([pool, chance]) => [pool, chance]));
        const shard = ai(`missions/d${String(Math.floor(n / index.shardSize)).padStart(2, '0')}.json`);
        const detail = shard.contracts[n - shard.from];
        assert.equal(detail.id, c.id);
        assert.equal(detail.pay.kind, index.payKinds[row[col.pay]]);
        if (detail.pay.kind === 'calc') assert.equal(detail.pay.note, NOT_IN_GAME_DATA);
        assert.equal(shard.texts[detail.desc][1], plain(raw.texts[c.d]?.[0]));
        for (const entry of detail.blueprints || []) assert.equal(shard.pools[entry.pool].length, raw.pools[entry.pool].filter((item) => (Array.isArray(item) ? item[0] : item) !== null).length);
    }
    // The Korean patch's own notes are split off the game text.
    for (const [ko] of index.titles) assert.ok(!ko.includes('미션 상세 정보'));
    // Bounty Hunters Guild "Guild Member" needs 2,100; hauling "Junior" needs 500 (game files, 5.0.205.33738).
    assert.equal(index.ranks.ReputationScope_Bounty_BountyHuntersGuild.find((rank) => rank[1] === 'Guild Member')[2], 2100);
    assert.equal(ai('reputation.json').scopes.ReputationScope_Hauling.ranks.find((rank) => rank[1] === 'Junior')[2], 500);
});

test('Hauling contracts are grouped by the rank that opens them', () => {
    const raw = source('data/contracts/hauling.json');
    const hauling = ai('hauling.json');
    const col = colsOf(hauling.cols);
    assert.equal(hauling.rows.length, raw.contracts.length);
    assert.equal(hauling.byRank.length, raw.ranks.length);
    hauling.byRank.forEach((list, rank) => { assert.equal(list.length, raw.contracts.filter((c) => c.min <= rank && rank <= c.max).length); });
    for (const row of hauling.rows) for (const cargo of row[col.cargo]) assert.notEqual(cargo[2], 0, 'an unknown upper limit is null, never 0');
});

test('Blueprints: recipes, sources and the material → blueprint reverse index agree with the game data', () => {
    const raw = source('data/crafting/blueprints.json');
    const index = ai('blueprints.json');
    const col = colsOf(index.cols);
    assert.equal(index.rows.length, raw.blueprints.length);
    for (const n of [0, 77, 250, 500, 640, 901, 1150, 1333, 1500, raw.blueprints.length - 1]) {
        const bp = raw.blueprints[n];
        const row = index.rows[n];
        assert.equal(row[col.id], bp.id);
        const [seconds, slots] = index.recipes[row[col.recipe]];
        assert.equal(seconds, raw.recipes[bp.r].s);
        assert.deepEqual(slots.map(([, options]) => options.map(([material, unit, amount]) => [index.materials[material][0], unit, amount])),
            raw.recipes[bp.r].slots.map((slot) => slot.o.map((option) => [raw.materials[option.mat].id, option.scu !== undefined ? 'scu' : 'pc', option.scu ?? option.pc])));
        const pools = Object.entries(raw.pools).filter(([, pool]) => (pool.e || []).some(([at]) => at === n)).map(([id]) => id).sort();
        assert.deepEqual(row[col.pools].map((pool) => index.pools[pool][0]).sort(), pools);
        assert.equal(row[col.default], bp.d ? 1 : 0);
    }
    // Omnisky III Cannon: 0.36 SCU of the frame material and two 7-piece slots (data/crafting/blueprints.json recipe 0).
    const omnisky = index.rows.find((row) => row[col.id] === 'BP_CRAFT_AMRS_LaserCannon_S1');
    assert.deepEqual(index.recipes[omnisky[col.recipe]][1].map(([, options]) => options[0].slice(1, 3)), [['scu', 0.36], ['pc', 7], ['pc', 7]]);
    // Reverse index: every use is a real recipe line, and every material of every recipe is listed.
    let uses = 0;
    index.materials.forEach(([, , , , , list], material) => {
        for (const [bp, amount, unit] of list) {
            uses += 1;
            const options = raw.recipes[raw.blueprints[bp].r].slots.flatMap((slot) => slot.o);
            assert.ok(options.some((option) => option.mat === material && (unit === 'scu' ? option.scu : option.pc) === amount));
        }
    });
    const expected = raw.blueprints.reduce((total, bp) => total + new Set(raw.recipes[bp.r].slots.flatMap((slot) => slot.o.map((option) => option.mat))).size, 0);
    assert.equal(uses, expected);
    // Missions that award a pool: each group points at a real contract that lists that pool.
    const missions = source('data/contracts/missions.json');
    const byId = new Map(missions.contracts.map((c) => [c.id, c]));
    for (const [pool, groups] of Object.entries(index.poolMissions)) {
        for (const group of groups) {
            const c = byId.get(group[10]);
            assert.ok(c && [...(c.bp || []).map((entry) => entry[0]), ...(c.res || []).filter((entry) => entry[0] === 'bp').map((entry) => entry[2])].includes(index.pools[pool][0]));
        }
    }
    assert.equal(index.dismantle.efficiency, raw.dismantle.efficiency);
});

test('Mining: where each mineral is found, rock signals and the scanner rule note', () => {
    const raw = source('data/mining/helper.json');
    const mining = ai('mining.json');
    const col = colsOf(mining.mineralCols);
    for (const id of ['Raw_Quantainium', 'Hadanite', 'Ore_Gold', 'Raw_Ice', 'Ore_Agricium', 'Beradom', 'Janalite', 'Ore_Stileron', 'Ore_Tungsten', 'Raw_Corundum']) {
        const row = mining.minerals.find((entry) => entry[col.id] === id);
        const expected = [];
        for (const location of raw.locations) for (const group of location.groups) for (const rock of group.rocks) for (const part of rock.minerals) if (part.id === id) expected.push([location.id, group.mode, rock.id, rock.share, part.min, part.max]);
        const got = row[col.where].map(([location, mode, rock, share, min, max]) => [mining.locations[location][0], mode, mining.rocks[rock][0], share, min, max]);
        const order = (list) => list.map((entry) => entry.join('|')).sort();
        assert.deepEqual(order(got), order(expected), id);
        for (let n = 1; n < got.length; n += 1) assert.ok((got[n - 1][3] || 0) >= (got[n][3] || 0), `${id} is sorted best share first`);
        const mineral = [...raw.minerals, ...raw.extraMinerals].find((entry) => entry.id === id);
        assert.deepEqual([row[col.instability], row[col.resistance], row[col.window]], [mineral.instability, mineral.resistance, mineral.window]);
    }
    const sig = colsOf(mining.signalCols);
    const quantainium = mining.signals.filter((item) => item[sig.sig] === 3170);
    assert.deepEqual(quantainium.map((item) => item[sig.mineral]), ['Raw_Quantainium']);
    assert.match(mining.unknowns.scanner, /게임 파일에 적혀 있지 않다/);
    assert.equal(mining.refineries.length, raw.refineries.length);
});

test('Ships, parts and gear: game values kept, unknown stays null, prices are marked as a UEX snapshot', () => {
    const canon = source('data/canonical/ships-canonical.json');
    const ships = ai('ships.json');
    const col = colsOf(ships.cols);
    assert.equal(ships.rows.length, canon.ships.filter((ship) => !ship.gameMissing).length);
    assert.deepEqual(ships.notInGameFiles, canon.ships.filter((ship) => ship.gameMissing).map((ship) => ship.id));
    assert.equal(ships.priceSource, 'UEX');
    for (const ship of canon.ships.filter((entry) => !entry.gameMissing)) {
        const row = ships.rows.find((entry) => entry[col.id] === ship.id);
        assert.equal(row[col.scu], ship.cargoScu ?? null, ship.id);
        assert.equal(row[col.crew], ship.crewSize ?? null, ship.id);
        assert.equal(row[col.buy].length, (ship.market?.purchase || []).filter((entry) => entry.price > 0).length, ship.id);
    }
    const hullC = ships.rows.find((row) => row[col.id] === 'hull-c');
    assert.equal(hullC[col.scu], 4608);
    assert.ok(ships.groups.cargo.map((n) => ships.rows[n][col.id]).includes('c2-hercules'));
    assert.ok(!ships.groups.cargo.map((n) => ships.rows[n][col.id]).includes('gladius'));
    const loadouts = ai('ship-loadouts.json');
    const asgardShields = loadouts.ships.asgard[0].filter(([accepts]) => accepts === 'Shield');
    assert.deepEqual(asgardShields.map(([, min, max, count]) => [min, max, count]), [[2, 2, 4]]);
    const parts = ai('parts.json');
    const items = source('data/loadout/items.json').items;
    const shield = colsOf(parts.types.Shield.cols);
    for (const row of parts.types.Shield.rows) assert.equal(row[shield.shieldHp], items[row[shield.guid]].sh.hp);
    assert.equal(parts.types.Shield.uexCategory, 23);
    const gear = ai('gear.json');
    const weapon = colsOf(gear.weaponCols);
    const fs9 = gear.weapons.find((row) => row[weapon.id] === 'behr_lmg_ballistic_01');
    const rawFs9 = source('data/gear/weapons.json').groups.find((group) => group.id === 'behr_lmg_ballistic_01');
    assert.deepEqual([fs9[weapon.mag], fs9[weapon.rpm]], [rawFs9.mag, rawFs9.modes[0].rpm]);
    assert.ok(gear.fits.behr_rifle_ballistic_01.some(([kind, , , , , compatible]) => kind === 'optics' && compatible.length > 0));
});

test('Commodities and places: legal flags, real positions and the in-system distance helper', () => {
    const commodities = ai('commodities.json');
    const col = colsOf(commodities.cols);
    const toxin = commodities.rows.find((row) => row[col.id] === 'AltruciaToxin');
    assert.equal(toxin[col.illegal].HurstonDynamics, 'c1');
    assert.equal(commodities.rows.find((row) => row[col.id] === 'Gold')[col.illegal], null);
    const places = ai('places.json');
    const pcol = colsOf(places.cols);
    const at = (id) => places.rows.findIndex((row) => row[pcol.id] === id);
    const stanton = source('data/starmap/stanton.json');
    const pos = (id) => stanton.objects.find((object) => object.id === id).pos;
    const [a, b] = [pos('Stanton1_Lorville'), pos('Stanton3_Area18')];
    const km = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 1000;
    assert.ok(Math.abs(placeDistanceKm(places, at('Stanton1_Lorville'), at('Stanton3_Area18')) - km) < 3, 'positions are rounded to whole km');
    assert.equal(placeDistanceKm(places, at('Stanton1_Lorville'), at('RR_P6_LEO')), null, 'no straight line between systems');
    const ruin = places.rows[at('RR_P6_LEO')];
    assert.equal(places.rows[ruin[pcol.parent]][pcol.en], 'Terminus');
    assert.ok(ruin[pcol.amenities].split(' ').includes('ref'));
    assert.ok(ruin[pcol.flags] & places.flagBits.trade);
    for (const row of places.rows) assert.equal(row[pcol.pos] === null, Boolean(row[pcol.flags] & places.flagBits.noPosition), row[pcol.id]);
    const usable = places.jumps.filter((jump) => jump[2] === 1).map((jump) => `${places.systems[jump[1]][0]}>${places.systems[jump[3]][0]}`).sort();
    assert.deepEqual(usable, ['nyx>pyro', 'nyx>stanton', 'pyro>nyx', 'pyro>stanton', 'stanton>nyx', 'stanton>pyro']);
});

test('Site knowledge: join, policy and FAQ text with links; tools carry their gate; no fan-site links', () => {
    const site = ai('site.json');
    const chunk = colsOf(site.chunkCols);
    assert.ok(site.topics.join.length && site.topics.policy.length && site.topics.faq.length);
    const warning = site.chunks.find((row) => row[chunk.topic] === 'faq' && /경고/.test(row[chunk.textKo]));
    assert.match(warning[chunk.textKo], /영구 추방\(3회\)/);
    assert.equal(warning[chunk.link], '#faq');
    const tool = colsOf(site.toolCols);
    const gates = Object.fromEntries(site.tools.map((row) => [row[tool.section], row[tool.gate]]));
    assert.equal(gates.routes, 'fleet');
    assert.equal(gates.ships, 'community');
    assert.equal(gates.gear, 'public');
    for (const row of site.tools) assert.ok(row[tool.textKo] && row[tool.textEn] && row[tool.link] === `#${row[tool.section]}`);
    assert.ok(!/erkul|sc-trade|scmdb|cargodeck/i.test(JSON.stringify(site)));
});

test('data/ai stays fleet-gated when helper tools are public', async () => {
    for (const path of ['/data/ai', '/data/ai/names.json', '/data/ai/missions/d00.json', '/DATA/AI/names.json']) assert.equal(isFleetResource(path), true, path);
    for (const path of ['/data/ai.json', '/data/aix/names.json', '/js/volt-ai.js', '/api/ai/chat']) assert.equal(isFleetResource(path), false, path);
    const FLEET = '1120508650520330310';
    const COMMUNITY = '1150059971887771718';
    const env = { ...TEST_ENV, DB: createSqliteDb(), FLEET_TOOLS_REQUIRE_MEMBERSHIP: 'false', COMMUNITY_TOOLS_REQUIRE_MEMBERSHIP: 'false' };
    const call = async (path, cookie = '') => {
        let calls = 0;
        const response = await onRequest({ env, request: new Request(`https://www.volt-fleet.com${path}`, { headers: { Cookie: cookie } }), next: async () => { calls += 1; return new Response('{}', { headers: { 'Cache-Control': 'public, max-age=600' } }); } });
        return { status: response.status, calls, cache: response.headers.get('Cache-Control') };
    };
    const community = await memberCookie({ sub: 'community-only', roles: [COMMUNITY] }, env);
    const fleet = await memberCookie({ sub: 'fleet', roles: [FLEET] }, env);
    for (const path of ['/data/ai/names.json', '/data/ai/missions/d07.json', '/data/%61i/ships.json', '/data//ai/site.json']) {
        assert.deepEqual(await call(path), { status: 401, calls: 0, cache: 'private, no-store' }, path);
        assert.deepEqual(await call(path, community), { status: 403, calls: 0, cache: 'private, no-store' }, path);
    }
    assert.deepEqual(await call('/data/ai/names.json', fleet), { status: 200, calls: 1, cache: 'private, no-store' });
});
