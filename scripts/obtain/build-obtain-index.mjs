#!/usr/bin/env node
/**
 * "구하는 방법 · 어디에 쓰이나" 찾아보기 표 → data/obtain/index.json
 *
 * 화면(js/obtain.js)이 큰 자료(임무 6 MB, 설계도 0.5 MB, 함선 파일 223개)를 브라우저에서 훑지 않도록,
 * 이미 저장소에 있는 VOLT 자료에서 필요한 것만 미리 묶어 둔다. 게임 파일을 다시 읽지 않고 외부에 접속하지 않는다.
 *
 * 읽는 파일 (모두 data/ 아래, 게임 파일에서 뽑아 둔 것):
 *   crafting/blueprints.json   설계도, 설계도 묶음(pools)
 *   contracts/missions.json    임무가 주는 설계도 묶음(bp) · 물건(items, itemsW), 임무 제목 · 세력 이름
 *   loadout/items.json, loadout/crafting.json, loadout/index.json, loadout/availability.json, loadout/ko.json, loadout/ships/*.json
 *   gear/weapons.json, gear/armor.json, gear/attachments.json
 * 그리고 js/loadout.js 의 UEX_CATEGORY (부품 종류 → 가격표 분류 번호) 를 그대로 읽어 온다 — 두 곳에 따로 적지 않기 위해서다.
 *
 * 잇는 방법 (추측 없이 자료에 적힌 것만):
 *   함선 부품 ↔ 설계도     loadout/crafting.json 의 recipes[부품 클래스].blueprint
 *   개인 장비 ↔ 설계도     설계도의 u (만들어지는 물건의 고유번호) = 장비 스킨·버전의 고유번호
 *   부착물 ↔ 설계도        설계도 id 가 BP_CRAFT_<부착물 클래스> 이고 영어 이름까지 같을 때만
 *   설계도 ↔ 임무          임무의 bp(설계도 묶음) → blueprints.json 의 pools[묶음].e
 *   물건 ↔ 임무(직접 보상)  임무의 items / itemsW 의 클래스 이름 = 함선 부품 · 부착물 클래스.
 *                          개인 장비는 클래스 이름이 자료에 없어, 임무 자료의 영어 이름이 장비 자료에서 딱 하나와 같을 때만 잇는다.
 *   함선 기본 장착          loadout/ships/<함선>.json 의 slots[].item (하위 ch 포함). 출시가 확인된 함선(availability.released)만.
 *
 * 묶음에서 설계도가 하나만 나오는지 모두 주는지는 게임 자료에 없다 (blueprints.json unknowns.poolDraw) — 화면이 그렇게 적는다.
 *
 * 사용: node scripts/obtain/build-obtain-index.mjs          파일을 다시 쓴다
 *       node scripts/obtain/build-obtain-index.mjs --check  쓰지 않고, 지금 파일이 최신이 아니면 종료 코드 1
 * 위 자료 가운데 하나라도 다시 만들면 이 스크립트도 다시 돌린다 (tests/functions/obtain-index.test.mjs 가 확인한다).
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_FILE = resolve(ROOT, 'data/obtain/index.json');
const read = (path) => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));

/** 저장소의 자료 파일을 읽어 buildObtainIndex 의 입력을 만든다. */
export function readSources() {
    const shipDir = resolve(ROOT, 'data/loadout/ships');
    const ships = {};
    for (const file of readdirSync(shipDir).filter((name) => name.endsWith('.json')).sort()) ships[file.replace(/\.json$/, '')] = read(`data/loadout/ships/${file}`);
    const loadoutJs = readFileSync(resolve(ROOT, 'js/loadout.js'), 'utf8');
    const literal = /const UEX_CATEGORY = \{([^}]*)\}/.exec(loadoutJs);
    if (!literal) throw new Error('js/loadout.js: UEX_CATEGORY not found');
    const categories = Object.fromEntries([...literal[1].matchAll(/(\w+):\s*(\d+)/g)].map((match) => [match[1], Number(match[2])]));
    return {
        blueprints: read('data/crafting/blueprints.json'),
        missions: read('data/contracts/missions.json'),
        items: read('data/loadout/items.json').items,
        recipes: read('data/loadout/crafting.json').recipes,
        shipIndex: read('data/loadout/index.json'),
        released: read('data/loadout/availability.json').released,
        shipKo: read('data/loadout/ko.json').ships || {},
        ships,
        weapons: read('data/gear/weapons.json'),
        armor: read('data/gear/armor.json'),
        attachments: read('data/gear/attachments.json'),
        categories,
    };
}

const interner = () => {
    const index = new Map(); const list = [];
    return { list, add(key, make) { if (!index.has(key)) { index.set(key, list.length); list.push(make()); } return index.get(key); } };
};
const pair = (en, ko) => (ko && ko !== en ? [en, ko] : [en]);
const newest = (...stamps) => stamps.filter(Boolean).sort().pop() || null;

export function buildObtainIndex(src) {
    const { blueprints: B, missions: M } = src;
    const titles = interner(); const givers = interner(); const poolTable = interner(); const bpTable = interner();

    // ── 임무: 묶음 → 그 묶음을 주는 임무(제목 · 세력이 같은 것은 한 줄), 물건 클래스 → 그 물건을 주는 임무 ──
    const titleOf = (contract) => { const row = M.texts?.[contract.t]; return row?.[0] ? titles.add(`${row[0]}\n${row[1] || ''}`, () => pair(row[0], row[1])) : -1; };
    const giverOf = (contract) => {
        const faction = contract.by && M.factions?.[contract.by];
        if (faction?.en) return givers.add(`${faction.en}\n${faction.ko || ''}`, () => pair(faction.en, faction.ko));
        const row = M.texts?.[contract.con];
        // 게임이 나중에 채우는 자리뿐인 의뢰처({InitiatorName} 등)는 이름이 아니다.
        return row?.[0] && !/[{}]/.test(row[0]) ? givers.add(`${row[0]}\n${row[1] || ''}`, () => pair(row[0], row[1])) : -1;
    };
    const contracts = [...(M.contracts || [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const groupsBy = (keysOf) => {
        const map = new Map();
        for (const contract of contracts) {
            const keys = new Set(keysOf(contract));
            if (!keys.size) continue;
            const title = titleOf(contract); const giver = giverOf(contract);
            for (const key of keys) {
                if (!map.has(key)) map.set(key, new Map());
                const groups = map.get(key); const group = `${title}|${giver}`;
                // 줄 하나 = [제목 번호, 세력 번호, 대표 임무 id(가장 앞선 id), 같은 줄의 임무 수]
                if (groups.has(group)) groups.get(group)[3] += 1; else groups.set(group, [title, giver, contract.id, 1]);
            }
        }
        return map;
    };
    const poolMissions = groupsBy((contract) => [...(contract.bp || []).map((entry) => entry[0]), ...(contract.res || []).filter((entry) => entry[0] === 'bp').map((entry) => entry[2])].filter(Boolean));
    const itemMissions = groupsBy((contract) => [...(contract.items || []).map((entry) => entry[0]), ...(contract.itemsW || []).flatMap((entry) => (entry[1] || []).map((item) => item[0]))].filter(Boolean));
    const directOf = (cls) => [...(itemMissions.get(cls)?.values() || [])];

    // ── 설계도 → 묶음 번호 ──
    const bpPools = new Map();
    for (const [poolId, pool] of Object.entries(B.pools || {})) {
        const rows = [...(poolMissions.get(poolId)?.values() || [])];
        if (!rows.length) continue; // 임무가 주지 않는 묶음(이벤트 점수 · 교환 전용)은 여기서 쓰지 않는다
        const at = poolTable.add(poolId, () => rows);
        for (const [bpIndex] of pool.e || []) {
            if (!bpPools.has(bpIndex)) bpPools.set(bpIndex, []);
            if (!bpPools.get(bpIndex).includes(at)) bpPools.get(bpIndex).push(at);
        }
    }
    const bpIndexById = new Map(B.blueprints.map((bp, index) => [bp.id, index]));
    const bpIndexByOutput = new Map(B.blueprints.filter((bp) => bp.u).map((bp) => [bp.u.toLowerCase(), bpIndexById.get(bp.id)]));
    // 표의 한 줄 = [설계도 id, 처음부터 가진 설계도면 1, [묶음 번호…]]. 이름은 넣지 않는다(화면이 제 자료의 이름을 쓴다).
    const useBp = (index) => bpTable.add(index, () => {
        const bp = B.blueprints[index];
        return [bp.id, bp.d ? 1 : 0, (bpPools.get(index) || []).slice().sort((a, b) => a - b)];
    });

    // ── 함선 부품 ──
    const canonical = (uuid) => { const item = src.items[uuid]; return item?.hidden && item.alias && src.items[item.alias] ? item.alias : uuid; };
    const released = new Set(src.released || []);
    const shipList = (src.shipIndex.ships || []).filter((ship) => released.has(ship.cls) && src.ships[ship.cls]);
    const carriers = new Map(); // 부품 고유번호 → Map(함선 번호 → 개수)
    shipList.forEach((ship, shipAt) => {
        const walk = (slot) => {
            if (slot.item && src.items[slot.item]) {
                const id = canonical(slot.item);
                if (!carriers.has(id)) carriers.set(id, new Map());
                carriers.get(id).set(shipAt, (carriers.get(id).get(shipAt) || 0) + 1);
            }
            for (const child of slot.ch || []) walk(child);
        };
        for (const slot of src.ships[ship.cls].slots || []) walk(slot);
    });
    const ship = {};
    for (const uuid of Object.keys(src.items).sort()) {
        const item = src.items[uuid];
        if (canonical(uuid) !== uuid) continue;
        const entry = {};
        const recipe = src.recipes?.[item.cls];
        if (recipe && bpIndexById.has(recipe.blueprint)) entry.b = [useBp(bpIndexById.get(recipe.blueprint))];
        const direct = directOf(item.cls);
        if (direct.length) entry.m = direct;
        const used = carriers.get(uuid);
        if (used) entry.u = [...used.entries()].sort((a, b) => a[0] - b[0]);
        // c = 가격표 분류 번호(제작 화면이 판매처를 스스로 물어볼 때 쓴다). 설계도가 있는 부품에만 적는다.
        if (entry.b && src.categories[item.type]) entry.c = src.categories[item.type];
        if (Object.keys(entry).length) ship[uuid] = entry;
    }

    // ── 개인 장비 (무기 · 방어구 묶음) ──
    const gearNames = new Map(); // 영어 이름 → [묶음 id …] (임무 직접 보상을 이름으로 이을 때, 하나뿐인 이름만 쓴다)
    for (const group of [...(src.weapons.groups || []), ...(src.armor.groups || [])]) for (const variant of group.variants || []) {
        if (!gearNames.has(variant[1])) gearNames.set(variant[1], []);
        gearNames.get(variant[1]).push(group.id);
    }
    const directByGroup = new Map();
    for (const cls of itemMissions.keys()) {
        const name = M.items?.[cls]?.en; const owners = name ? gearNames.get(name) : null;
        if (!owners || owners.length !== 1) continue;
        if (!directByGroup.has(owners[0])) directByGroup.set(owners[0], new Map());
        for (const row of directOf(cls)) directByGroup.get(owners[0]).set(`${row[0]}|${row[1]}`, row);
    }
    const gear = {};
    for (const [view, file] of [['weapon', src.weapons], ['armor', src.armor]]) for (const group of file.groups || []) {
        const entry = {};
        // b = [[설계도 번호, 그 설계도로 만들어지는 스킨·버전이 variants 의 몇 번째인지] …]
        const made = (group.variants || []).map((variant, at) => [bpIndexByOutput.get(String(variant[0]).toLowerCase()), at]).filter(([bp]) => bp !== undefined).map(([bp, at]) => [useBp(bp), at]);
        if (made.length) entry.b = made;
        const direct = [...(directByGroup.get(group.id)?.values() || [])];
        if (direct.length) entry.m = direct;
        if (Object.keys(entry).length) gear[group.id] = { v: view, ...entry };
    }

    // ── 부착물 ──
    const att = {};
    for (const cls of Object.keys(src.attachments.attachments || {}).sort()) {
        const part = src.attachments.attachments[cls];
        const entry = {};
        const bpAt = B.blueprints.findIndex((bp) => bp.id.toLowerCase() === `bp_craft_${cls.toLowerCase()}` && bp.name?.en === part.name?.en);
        if (bpAt >= 0) entry.b = [useBp(bpAt)];
        const direct = directOf(cls);
        if (direct.length) entry.m = direct;
        if (Object.keys(entry).length) att[cls] = entry;
    }

    return {
        schema: 1,
        note: 'scripts/obtain/build-obtain-index.mjs 가 만든 파일. 손으로 고치지 않는다. 줄 모양은 그 스크립트의 설명 참고.',
        version: B.version,
        gameVersion: B.gameVersion,
        // 화면의 "게임 자료 기준" 줄에 쓰는 날짜: 바탕이 된 자료 가운데 가장 늦게 뽑은 것.
        builtAt: newest(B.builtAt, M.builtAt, src.weapons.builtAt, src.armor.builtAt, src.attachments.builtAt),
        titles: titles.list,
        givers: givers.list,
        pools: poolTable.list,
        bps: bpTable.list,
        // 한 줄 = [로드아웃 클래스, 영어 이름, 한글 이름 또는 '', 함선DB id 또는 ''] — 함선DB id 가 있으면 #ships?ship=<id> 로 잇는다.
        ships: shipList.map((entry) => [entry.cls, entry.name, src.shipKo[entry.cls] && src.shipKo[entry.cls] !== entry.name ? src.shipKo[entry.cls] : '', entry.volt || '']),
        ship, gear, att,
    };
}

export const serialize = (index) => `${JSON.stringify(index)}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const text = serialize(buildObtainIndex(readSources()));
    if (process.argv.includes('--check')) {
        const current = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, 'utf8') : '';
        if (current !== text) { console.error('data/obtain/index.json is not current. Run: node scripts/obtain/build-obtain-index.mjs'); process.exit(1); }
        console.log('data/obtain/index.json is current.');
    } else {
        mkdirSync(dirname(OUT_FILE), { recursive: true });
        writeFileSync(OUT_FILE, text);
        console.log(`Wrote ${OUT_FILE} (${Math.round(text.length / 1024)} KB)`);
    }
}
