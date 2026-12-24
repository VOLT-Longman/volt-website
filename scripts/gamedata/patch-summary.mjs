/**
 * 패치 변경 사항 — 게임 자료 요약(snapshot)과 두 요약의 차이.
 *
 * 저장소 data/ 아래의 게임 파일 추출물에서 비교에 필요한 값만 뽑아 작은 요약을 만든다(전체 복사가 아니다).
 * 두 요약을 id 끼리 맞춰 추가 · 삭제 · 변경(이전 값 → 새 값)을 만든다. 순서는 비교하지 않는다(모든 목록을 id 로 묶는다).
 * 숫자는 유효숫자 6자리로 맞춘다: 32비트 실수의 자잘한 흔들림(0.800000011920929)을 변경으로 세지 않는다.
 * 한국어 이름은 한국어 패치(게임 밖 파일)에서 오므로 변경으로 세지 않고 표시에만 쓴다.
 *
 * 순수 함수만 있다(파일을 읽는 함수는 인자로 받는다). 실행 파일은 scripts/gamedata/patch-changes.mjs.
 * 시험: tests/functions/patch-changes.test.mjs
 */

export const SUMMARY_SCHEMA = 1;
export const CHANGES_SCHEMA = 1;

/** 분류 순서(화면도 이 순서로 보여 준다). */
export const CATEGORIES = ['ships', 'components', 'weapons', 'armor', 'blueprints', 'minerals', 'miningLocations', 'missions', 'commodities'];

// 함선 부품 가운데 비교할 종류. 터렛 받침·문·방 같은 구조물은 수치가 거의 없어 소음만 늘린다.
const COMPONENT_TYPES = new Set(['WeaponGun', 'WeaponMining', 'WeaponDefensive', 'Missile', 'Bomb', 'MissileLauncher', 'BombLauncher', 'Shield', 'PowerPlant', 'Cooler',
    'QuantumDrive', 'JumpDrive', 'Radar', 'QuantumInterdictionGenerator', 'EMP', 'MiningModifier', 'SalvageHead', 'SalvageModifier', 'TractorBeam', 'TowingBeam', 'ToolArm']);
// 부품 값 가운데 비교하지 않는 칸: 이름·제조사(따로 다룸), 장착 자리 구조, 태그, 내부 변형 표시.
const COMPONENT_SKIP = new Set(['cls', 'name', 'short', 'mfr', 'mfrCode', 'ports', 'tags', 'req', 'alias', 'variant', 'hidden', 'dtype']);

/** 유효숫자 6자리. 숫자가 아니면 그대로(없으면 null). */
export function norm(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? Number(value.toPrecision(6)) : null;
    if (value === undefined) return null;
    return value;
}

/**
 * 객체를 "a.b.c" → 값 으로 편다. 숫자 배열은 "1/2/3" 한 칸으로 붙인다(순서가 뜻을 가진 값: 저항 구간 등).
 * 객체 배열과 skip 에 든 칸은 넘어간다.
 */
export function flatten(value, skip = new Set(), prefix = '', out = {}) {
    if (value === null || value === undefined) return out;
    if (Array.isArray(value)) {
        if (value.every((item) => item === null || ['number', 'string', 'boolean'].includes(typeof item))) out[prefix] = value.map((item) => norm(item)).join('/');
        return out;
    }
    if (typeof value === 'object') {
        for (const key of Object.keys(value).sort()) {
            if (!prefix && skip.has(key)) continue;
            flatten(value[key], skip, prefix ? `${prefix}.${key}` : key, out);
        }
        return out;
    }
    if (prefix) out[prefix] = norm(value);
    return out;
}

const pickName = (name) => {
    if (!name) return { en: '' };
    if (typeof name === 'string') return { en: name };
    return name.ko && name.ko !== name.en ? { en: name.en || '', ko: name.ko } : { en: name.en || '' };
};
const dropEmpty = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== null && value !== undefined && value !== ''));
const sum = (object) => (object && typeof object === 'object' ? Object.values(object).reduce((total, value) => total + (Number(value) || 0), 0) : null);

function summarizeShips(read) {
    const canonical = read('canonical/ships-canonical.json');
    if (!canonical) return null;
    const names = new Map((read('canonical/presentation-ships.json')?.records || []).map((record) => [record.id, record.name]));
    const stock = read('loadout/stock-comparison.json')?.ships || {};
    const loadoutShips = new Set((read('loadout/index.json')?.ships || []).map((ship) => ship.cls));
    const out = {};
    for (const ship of canonical.ships || []) {
        // 게임 파일에서 빠진 함선(gameMissing)은 요약에 넣지 않는다: 이전 빌드에 있었다면 비교에서 '삭제'로 나온다(값이 모두 '없음'으로 바뀐 '변경'이 아니다).
        if (ship.gameMissing) continue;
        const fight = stock[ship.id] || {};
        const values = dropEmpty({
            size: ship.size, platform: ship.platform, crew: ship.crewSize, cargo: ship.cargoScu, hp: ship.hp, mass: ship.massKg,
            scm: ship.speeds?.scm, boostForward: ship.speeds?.scmBoostForward, boostBackward: ship.speeds?.scmBoostBackward, navMax: ship.speeds?.navMax,
            pitch: ship.rotation?.pitch, yaw: ship.rotation?.yaw, roll: ship.rotation?.roll,
            hydrogen: ship.fuel?.hydrogenScu, quantumFuel: ship.fuel?.quantumScu,
            length: ship.dimensions?.length, beam: ship.dimensions?.beam, height: ship.dimensions?.height,
            dmgPhysical: ship.damageReduction?.physical, dmgEnergy: ship.damageReduction?.energy, dmgDistortion: ship.damageReduction?.distortion,
            pilotDps: fight.pilot, turretDps: fight.turret, shieldHp: fight.shield, shieldRegen: fight.regen, armorHp: fight.armor,
            speedsFlag: ship.speedsFlag,
        });
        out[ship.id] = {
            name: dropEmpty({ en: names.get(ship.id) || ship.gameClass || ship.id, ko: ship.nameKo }),
            v: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, norm(value)])),
            link: dropEmpty({ ship: ship.id, loadout: loadoutShips.has(ship.gameClass) ? ship.gameClass : null }),
        };
    }
    return out;
}

function summarizeComponents(read) {
    const items = read('loadout/items.json')?.items;
    if (!items) return null;
    const ko = read('loadout/ko.json')?.names || {};
    const out = {};
    for (const [id, item] of Object.entries(items)) {
        if (!COMPONENT_TYPES.has(item.type) || item.hidden) continue;
        const v = flatten(item, COMPONENT_SKIP);
        // 피해 합계는 종류별 칸과 함께 둔다(한눈에 보이는 값).
        if (item.w?.dmg) v['w.dmgTotal'] = norm(sum(item.w.dmg));
        if (item.ms?.dmg) v['ms.dmgTotal'] = norm(sum(item.ms.dmg));
        out[id] = { name: dropEmpty({ en: item.name, ko: ko[id] && ko[id] !== item.name ? ko[id] : null }), v, type: item.type };
    }
    return out;
}

function summarizeGear(read, file, kind) {
    const data = read(file);
    if (!data?.groups) return null;
    const out = {};
    for (const group of data.groups) {
        const v = kind === 'weapons'
            ? flatten({ kind: group.kind, size: group.size, mass: group.mass, mag: group.mag, ammo: group.ammo,
                modes: Object.fromEntries((group.modes || []).map((mode) => [mode.k, { rpm: mode.rpm, burst: mode.burst }])),
                slots: group.slots, variants: (group.variants || []).length })
            : flatten({ slot: group.slot, mass: group.mass, cut: group.cut, temp: group.temp, rad: group.rad, covers: group.covers, variants: (group.variants || []).length });
        out[group.id] = { name: pickName(group.name), v, link: kind === 'weapons' ? { gear: group.id } : { gear: group.id, view: 'armor' } };
    }
    return out;
}

function summarizeBlueprints(read) {
    const data = read('crafting/blueprints.json');
    if (!data?.blueprints) return null;
    const materials = data.materials || [];
    const out = {};
    for (const blueprint of data.blueprints) {
        const recipe = data.recipes?.[blueprint.r];
        const parts = [];
        for (const slot of recipe?.slots || []) {
            for (const option of slot.o || []) {
                const material = materials[option.mat]?.id ?? `#${option.mat}`;
                parts.push(`${material} ${option.scu !== undefined ? `${norm(option.scu)} SCU` : option.pc !== undefined ? `${norm(option.pc)}` : ''}`.trim());
            }
        }
        out[blueprint.id] = {
            name: pickName(blueprint.name),
            v: dropEmpty({ time: norm(recipe?.s), materials: parts.sort().join(', ') || null }),
            link: { bp: blueprint.id },
        };
    }
    return out;
}

function summarizeMinerals(read) {
    const helper = read('mining/helper.json');
    if (!helper?.minerals) return null;
    const out = {};
    for (const mineral of [...helper.minerals, ...(helper.extraMinerals || [])]) {
        out[mineral.id] = {
            name: pickName(mineral.name),
            v: Object.fromEntries(Object.entries(dropEmpty({ instability: mineral.instability, resistance: mineral.resistance, window: mineral.window,
                windowThinness: mineral.windowThinness, explosion: mineral.explosion, refined: mineral.refined?.id, modes: (mineral.modes || []).slice().sort().join('/') || null }))
                .map(([key, value]) => [key, norm(value)])),
        };
    }
    return out;
}

function summarizeMiningLocations(read) {
    const mining = read('mining/mining.json');
    if (!mining?.locations) return null;
    const out = {};
    for (const location of mining.locations) {
        const minerals = new Set();
        for (const group of location.groups || []) for (const rock of group.rocks || []) for (const mineral of rock.minerals || []) minerals.add(mineral.id);
        out[location.id] = { name: pickName(location.name), v: dropEmpty({ system: location.system, minerals: [...minerals].sort().join(', ') || null }) };
    }
    return out;
}

function summarizeMissions(read) {
    const list = read('contracts/mission-list.json');
    if (!list?.contracts) return null;
    // 같은 제목의 임무가 여럿이다. 제목(영문 원문) 하나를 한 줄로 센다.
    const out = {};
    for (const contract of list.contracts) {
        const text = list.texts?.[contract.t];
        if (!text?.[0] || contract.tRaw) continue; // tRaw: 제목이 자리 표시("{Title}")뿐인 임무는 제목으로 세지 않는다
        const key = text[0];
        out[key] ||= { name: dropEmpty({ en: text[0], ko: text[1] && text[1] !== text[0] ? text[1] : null }), v: { count: 0 } };
        out[key].v.count += 1;
    }
    return out;
}

function summarizeCommodities(read) {
    const world = read('trade/world.json');
    if (!world?.commodities) return null;
    const out = {};
    for (const commodity of world.commodities) {
        out[commodity.id] = { name: pickName(commodity.name), v: dropEmpty({ group: commodity.group, boxes: (commodity.boxes || []).join('/') || null }) };
    }
    return out;
}

/**
 * read(경로) → 그 data/ 파일의 JSON (없으면 null). 돌려주는 값: 비교용 요약.
 * 분류의 원본 파일이 없으면 그 분류는 null 이다(비교에서 "자료 없음"으로 남는다. 0 개로 세지 않는다).
 */
export function summarizeData(read) {
    const meta = read('loadout/meta.json') || {};
    const missions = read('contracts/mission-list.json');
    const changelist = String(meta.version || '').split('.').pop() || null;
    return {
        schema: SUMMARY_SCHEMA,
        gameVersion: meta.gameVersion || null,
        changelist: /^\d+$/.test(changelist || '') ? changelist : null,
        builtAt: meta.builtAt || null,
        missionsTotal: Array.isArray(missions?.contracts) ? missions.contracts.length : null,
        categories: {
            ships: summarizeShips(read),
            components: summarizeComponents(read),
            weapons: summarizeGear(read, 'gear/weapons.json', 'weapons'),
            armor: summarizeGear(read, 'gear/armor.json', 'armor'),
            blueprints: summarizeBlueprints(read),
            minerals: summarizeMinerals(read),
            miningLocations: summarizeMiningLocations(read),
            missions: summarizeMissions(read),
            commodities: summarizeCommodities(read),
        },
    };
}

const entryHead = (id, entry) => dropEmpty({ id, name: entry.name, type: entry.type, link: entry.link && Object.keys(entry.link).length ? entry.link : null });
const byName = (a, b) => String(a.name?.en || a.id).localeCompare(String(b.name?.en || b.id)) || String(a.id).localeCompare(String(b.id));

/** 한 분류의 차이. before/after 가 null 이면 그 쪽 자료가 없다는 뜻이다. */
export function diffCategory(before, after) {
    if (!before || !after) return { missing: !before && !after ? 'both' : !before ? 'before' : 'after', added: [], removed: [], changed: [] };
    const added = []; const removed = []; const changed = [];
    for (const [id, entry] of Object.entries(after)) {
        const old = before[id];
        if (!old) { added.push(entryHead(id, entry)); continue; }
        const fields = [...new Set([...Object.keys(old.v || {}), ...Object.keys(entry.v || {})])].sort();
        const changes = [];
        for (const field of fields) {
            const a = old.v?.[field] ?? null; const b = entry.v?.[field] ?? null;
            if (a !== b) changes.push([field, a, b]);
        }
        if ((old.name?.en || '') !== (entry.name?.en || '')) changes.unshift(['name', old.name?.en || null, entry.name?.en || null]);
        if (changes.length) changed.push({ ...entryHead(id, entry), changes });
    }
    for (const [id, entry] of Object.entries(before)) if (!after[id]) removed.push(entryHead(id, entry));
    // id 만 바뀐 항목(영문 이름이 같고, 추가 · 삭제 양쪽에 그 이름이 하나씩만 있을 때)은 추가 + 삭제가 아니라 변경 한 줄로 적는다.
    // 예: 5.0.205.33738 의 상품 PlasmaFuel → HydrogenFuel (둘 다 "Hydrogen Fuel").
    const nameCount = (list) => { const count = new Map(); for (const row of list) { const key = row.name?.en || ''; count.set(key, (count.get(key) || 0) + 1); } return count; };
    const addedNames = nameCount(added); const removedNames = nameCount(removed);
    for (const gone of [...removed]) {
        const key = gone.name?.en || '';
        if (!key || addedNames.get(key) !== 1 || removedNames.get(key) !== 1) continue;
        const fresh = added.find((row) => (row.name?.en || '') === key);
        const old = before[gone.id]; const entry = after[fresh.id];
        const changes = [['id', gone.id, fresh.id]];
        for (const field of [...new Set([...Object.keys(old.v || {}), ...Object.keys(entry.v || {})])].sort()) {
            const a = old.v?.[field] ?? null; const b = entry.v?.[field] ?? null;
            if (a !== b) changes.push([field, a, b]);
        }
        added.splice(added.indexOf(fresh), 1); removed.splice(removed.indexOf(gone), 1);
        changed.push({ ...fresh, changes });
    }
    return { added: added.sort(byName), removed: removed.sort(byName), changed: changed.sort(byName) };
}

/** 두 요약 → 패치 변경 파일 내용. */
export function diffSummaries(before, after, { generatedAt = new Date().toISOString() } = {}) {
    if (before?.schema !== SUMMARY_SCHEMA || after?.schema !== SUMMARY_SCHEMA) throw new Error('요약 형식이 다릅니다.');
    const categories = {};
    const totals = {};
    for (const key of CATEGORIES) {
        const a = before.categories?.[key] ?? null; const b = after.categories?.[key] ?? null;
        const diff = diffCategory(a, b);
        categories[key] = diff;
        totals[key] = dropEmpty({ before: a ? Object.keys(a).length : null, after: b ? Object.keys(b).length : null,
            added: diff.added.length, removed: diff.removed.length, changed: diff.changed.length, missing: diff.missing });
    }
    totals.missions = { ...totals.missions, contractsBefore: before.missionsTotal ?? null, contractsAfter: after.missionsTotal ?? null };
    return {
        schema: CHANGES_SCHEMA,
        from: dropEmpty({ gameVersion: before.gameVersion, changelist: before.changelist, builtAt: before.builtAt }),
        to: dropEmpty({ gameVersion: after.gameVersion, changelist: after.changelist, builtAt: after.builtAt }),
        generatedAt,
        note: 'Game-file values only (Data.p4k). Korean names come from the Korean patch global.ini and are not counted as changes. Numbers are compared at 6 significant digits.',
        totals,
        categories,
    };
}

/** 색인에 한 줄을 넣는다(같은 to 빌드는 바꾼다). 새 빌드가 위로 온다. */
export function upsertIndex(index, changes, file) {
    const builds = (index?.builds || []).filter((row) => row.to !== changes.to.gameVersion);
    const totals = Object.fromEntries(Object.entries(changes.totals).map(([key, value]) => [key, { added: value.added, removed: value.removed, changed: value.changed }]));
    builds.push({ to: changes.to.gameVersion, from: changes.from.gameVersion || null, toChangelist: changes.to.changelist || null, fromChangelist: changes.from.changelist || null,
        generatedAt: changes.generatedAt, file, totals });
    const parts = (version) => String(version || '').split('.').map(Number);
    builds.sort((a, b) => { const x = parts(a.to); const y = parts(b.to); for (let i = 0; i < Math.max(x.length, y.length); i += 1) { if ((y[i] || 0) !== (x[i] || 0)) return (y[i] || 0) - (x[i] || 0); } return 0; });
    return { schema: CHANGES_SCHEMA, note: 'One row per extracted game build. Each file lists added, removed and changed game-file values against the build extracted before it.', builds };
}

/**
 * data/build-info.json 에 새 빌드 줄을 더한다(이미 있으면 그대로 둔다). 공개 패치 이름은 게임 파일에 없으므로 비워 두고
 * confirmed:false + needsName:true 로 표시한다. 소유자가 RSI 공식 페이지를 보고 patch · confirmed · confirmedFrom 을 채운다.
 * 돌려주는 값: { info, added }
 */
export function addBuildRow(info, build) {
    const version = String(build?.Version || '');
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(version)) throw new Error(`알 수 없는 빌드 형식: ${version}`);
    const next = { schema: 1, ...info, builds: { ...(info?.builds || {}) } };
    if (next.builds[version]) return { info: next, added: false };
    next.builds[version] = {
        patch: null,
        channel: 'LIVE',
        changelist: String(build.RequestedP4ChangeNum || ''),
        build: version.split('.').pop(),
        confirmed: false,
        needsName: true,
        addedBy: 'scripts/gamedata/refresh-all.mjs',
        note: '공개 패치 이름은 게임 파일에 없다. RSI 공식 페이지(상태 페이지 배포 공지 등)에서 이 changelist 를 확인하고 patch · confirmed · confirmedFrom 을 채운 뒤 needsName 을 지운다.',
    };
    return { info: next, added: true };
}
