/**
 * 설계도 묶음마다 "누가 주는가"를 임무 자료에서 뽑아 작은 파일로 만든다 → data/crafting/pool-givers.json
 *
 * 제작 화면(js/fabricator.js)은 묶음 이름을 "첫 설계도 외 N개"로만 만들 수 있어 서로 구분이 안 됐다.
 * 임무 자료(6 MB)를 받지 않고도 묶음 이름 앞에 주는 세력을 붙일 수 있게, 필요한 것만 덜어 둔다.
 *   pools[묶음 id] = { by: [세력 id … 임무가 많은 순], n: 그 묶음을 주는 임무 수, con?: [의뢰처 이름 { en, ko? } …] }
 *     con 은 그 묶음을 주는 임무 어디에도 세력이 적혀 있지 않을 때만 넣는다 (임무에 적힌 의뢰처 글 그대로).
 *   factions[세력 id] = 이름 { en, ko? } (임무 자료의 것 그대로)
 * 게임 파일을 다시 읽지 않는다. data/contracts/missions.json 을 다시 만들면 이 스크립트도 다시 돌린다:
 *   node scripts/crafting/build-pool-givers.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function buildPoolGivers(missions) {
    const seen = new Map(); // 묶음 id → Map(세력 id → 임무 수), Map(의뢰처 글 번호 → 임무 수), 임무 id 모음
    const put = (pool, contract) => {
        if (!pool) return;
        if (!seen.has(pool)) seen.set(pool, { by: new Map(), con: new Map(), ids: new Set() });
        const entry = seen.get(pool);
        if (entry.ids.has(contract.id)) return;
        entry.ids.add(contract.id);
        if (contract.by) entry.by.set(contract.by, (entry.by.get(contract.by) || 0) + 1);
        // 게임이 나중에 채우는 자리뿐인 의뢰처({InitiatorName} 등)는 이름이 아니므로 세지 않는다.
        else if (missions.texts?.[contract.con]?.[0] && !/[{}]/.test(missions.texts[contract.con][0])) entry.con.set(contract.con, (entry.con.get(contract.con) || 0) + 1);
    };
    for (const contract of missions.contracts || []) {
        for (const entry of contract.bp || []) put(entry[0], contract);
        for (const entry of contract.res || []) if (entry[0] === 'bp') put(entry[2], contract);
    }
    const pools = {};
    const factions = {};
    for (const id of [...seen.keys()].sort()) {
        const entry = seen.get(id);
        const by = [...entry.by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([faction]) => faction);
        for (const faction of by) if (missions.factions?.[faction]) factions[faction] = missions.factions[faction];
        pools[id] = { by, n: entry.ids.size };
        if (!by.length && entry.con.size) {
            pools[id].con = [...entry.con.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([index]) => {
                const [en, ko] = missions.texts[index];
                return ko ? { en, ko } : { en };
            });
        }
    }
    return { sourceHash: missions.sourceHash, factions, pools };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const data = new URL('../../data/', import.meta.url);
    const missions = JSON.parse(readFileSync(new URL('contracts/missions.json', data)));
    writeFileSync(new URL('crafting/pool-givers.json', data), `${JSON.stringify(buildPoolGivers(missions))}\n`);
}
