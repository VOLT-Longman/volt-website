#!/usr/bin/env node
/**
 * 게임 자료 한 번에 다시 뽑기 — npm run gamedata:refresh
 *
 * 순서
 *   1. 설치본의 build_manifest.id 에서 빌드(Version · RequestedP4ChangeNum)를 읽는다.
 *   2. 지금 data/ 의 게임 자료를 요약해 둔다(패치 변경 사항 비교용, 캐시 폴더에 저장. 저장소에 넣지 않는다).
 *   3. Data.p4k 에서 공용 캐시(Game2.dcb · 영어 global.ini · 함선 구조 XML · 빌드 표)를 한 번만 꺼낸다.
 *   4. 추출 스크립트를 정해진 순서로 돌린다(모두 같은 캐시 · 같은 한국어 패치 global.ini). 하나라도 실패하면 바로 멈춘다.
 *      마지막 단계(ai-index)는 새로 뽑은 자료로 VOLT AI 색인(data/ai)을 다시 만든다. 게임 파일은 읽지 않는다.
 *   5. 자료 파일의 gameVersion 이 설치본 빌드와 같은지 확인한다. 이어서 data/ 의 모든 파일에서 빌드 표시를 찾아, 옛 빌드가 남은 파일이 있으면
 *      목록을 보이고 멈춘다(단계에 넣는 것을 잊은 표를 찾는다). 일부러 남기는 파일과 이유는 아래 OLD_BUILD_OK 에 적는다.
 *   6. data/build-info.json 에 새 빌드 줄을 더한다(공개 패치 이름은 비워 두고 소유자 확인 표시).
 *   7. 이전 요약과 비교해 data/patch-changes/<빌드>.json · index.json 을 쓴다.
 *   8. npm run check · npm run test:functions 를 돌린다.
 *
 * 사용: node scripts/gamedata/refresh-all.mjs [--cache-dir <폴더>] [--p4k <Data.p4k>] [--ko-ini <한국어 global.ini>]
 *        [--research <power-profiles.json>] [--from <단계>] [--only <단계,…>] [--skip-checks] [--plan]
 *   --cache-dir  기본: <저장소>/.cache/gamedata/<빌드>  (.gitignore 에 있다. 원본 캐시는 커밋하지 않는다)
 *   --research   scripts/loadout/build-systems-data.mjs 에 넘기는 전력 조사 자료. 아래 "자동으로 돌리지 않는 것" 참고.
 *   --from       그 단계부터 다시(앞 단계가 이미 끝난 경우). 요약(2)은 처음 실행 때 만든 것을 쓴다.
 *   --only       그 단계들만(쉼표로 구분). 검사 단계(5~8)는 --only 일 때 돌리지 않는다.
 *   --plan       실행하지 않고 순서만 보여 준다.
 *
 * 자동으로 돌리지 않는 것(이유)
 *   scripts/loadout/build-systems-data.mjs 의 조사 입력 — data/loadout-research/power-profiles.json 은 research/loadout-data
 *       가지의 scripts/loadout-research/extract-profiles.mjs 가 만든다. 이 저장소에 없는 가지라 자동으로 돌리지 않는다.
 *       새 빌드에서는 그 가지에서 같은 캐시로 다시 만든 파일을 --research 로 넘긴다(없으면 4단계 loadout-systems 가 빌드 불일치로 멈춘다).
 *   scripts/shipdb-rewrite/fetch-ship-sources.mjs — 게임 파일이 아니라 RSI 출시 상태 · UEX 가격을 인터넷에서 받는다. 따로 돌린다.
 *   scripts/gear/export-models.mjs · upload-models.mjs · sync-model-version.mjs — 3D 모형(게임 그림). 비공개 R2 로만 올리고 Git 에 넣지 않는다.
 *   scripts/gear/extract-gear-icons.mjs — 게임 아이콘 그림. 그림 파일은 소유자 확인 뒤에만 바꾼다.
 *   scripts/starmap/export-textures.mjs · upload-textures.mjs — 행성 그림(게임 그림). 비공개 R2 전용.
 *   scripts/gear/fetch-wiki-images.mjs · wiki-images-survey.mjs — 외부 사이트 그림 조사. 게임 자료가 아니다.
 *   scripts/shipdb-rewrite/build-rsi-official*.mjs · build-presentation-ships.mjs · build-role-localization.mjs — RSI 공식 자료 · 번역 계층.
 *       게임 파일에서 나오지 않고, 번역 후보 파일(KO_CANDIDATE) 같은 사람 손이 필요한 입력이 있다.
 *   scripts/build-ship-imagery.mjs — RSI 공식 그림 목록. npm run check 가 --verify 로 확인만 한다.
 *   새 함선 — data/canonical/ship-identities.json 에 사람이 id 를 더해야 ShipDB 에 들어간다(docs/ship-data-pipeline.md).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_KO_INI, DEFAULT_P4K, ensureGameCache, readInstalledBuild } from './game-cache.mjs';
import { addBuildRow, summarizeData } from './patch-summary.mjs';
import { readRepoData, writeChanges } from './patch-changes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * 추출 단계. 뒤 단계는 앞 단계의 출력을 읽는다(needs 에 적은 것). 순서를 바꾸지 않는다.
 * args 의 {cache} {p4k} {ko} {research} 는 실행 때 채운다.
 */
export const STEPS = [
    { id: 'loadout', script: 'scripts/loadout/build-loadout-data.mjs', args: ['--cache-dir', '{cache}', '--p4k', '{p4k}'], out: 'data/loadout/{meta,index,items,namekeys}.json, data/loadout/ships/*.json' },
    { id: 'loadout-ko', script: 'scripts/loadout/build-loadout-ko.mjs', args: ['--ini', '{ko}'], needs: ['loadout'], out: 'data/loadout/ko.json' },
    { id: 'trade', script: 'scripts/trade/build-cargo-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}', '--p4k', '{p4k}'], out: 'data/trade/{cargo,world}.json' },
    { id: 'mining', script: 'scripts/mining/build-mining-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}', '--p4k', '{p4k}'], needs: ['trade'], out: 'data/mining/{helper,mining}.json' },
    { id: 'loadout-crafting', script: 'scripts/loadout/build-crafting-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}'], needs: ['loadout', 'mining'], out: 'data/loadout/crafting.json' },
    { id: 'loadout-systems', script: 'scripts/loadout/build-systems-data.mjs', args: ['--cache-dir', '{cache}', '{research}'], needs: ['loadout'], out: 'data/loadout/comparison.json' },
    { id: 'shipdb', script: 'scripts/shipdb-rewrite/build-canonical.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}', '--p4k', '{p4k}'], needs: ['loadout'], out: 'data/canonical/*, data/ship-live-stats.js, data/ship-market.js, data/loadout/availability.json' },
    { id: 'gear', script: 'scripts/gear/build-gear-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}'], out: 'data/gear/{weapons,armor,body}.json' },
    { id: 'gear-attachments', script: 'scripts/gear/build-attachment-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}'], needs: ['gear'], out: 'data/gear/attachments.json' },
    { id: 'contracts', script: 'scripts/contracts/build-contracts-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}'], out: 'data/contracts/{missions,mission-list}.json' },
    { id: 'hauling', script: 'scripts/contracts/build-hauling-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}'], needs: ['contracts'], out: 'data/contracts/hauling.json' },
    { id: 'blueprints', script: 'scripts/crafting/build-blueprints-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}'], needs: ['mining'], out: 'data/crafting/blueprints.json' },
    { id: 'pool-givers', script: 'scripts/crafting/build-pool-givers.mjs', args: [], needs: ['contracts'], out: 'data/crafting/pool-givers.json' },
    { id: 'starmap', script: 'scripts/starmap/build-starmap-data.mjs', args: ['--cache-dir', '{cache}', '--ko-ini', '{ko}', '--p4k', '{p4k}'], needs: ['trade', 'mining', 'contracts'], out: 'data/starmap/{index,stanton,pyro,nyx,links}.json' },
    { id: 'place-previews', script: 'scripts/contracts/build-place-previews.mjs', args: [], needs: ['contracts', 'starmap'], out: 'data/contracts/place-previews.json' },
    // 캐시가 아니라 Data.p4k 를 바로 읽는다: 거점마다 다른 세력 물건이 천체의 장소 파일에 적혀 있다.
    { id: 'loot', script: 'scripts/loot/build-loot-index.mjs', args: ['--p4k', '{p4k}', '--ko-ini', '{ko}'], out: 'data/loot/index.json' },
    { id: 'obtain', script: 'scripts/obtain/build-obtain-index.mjs', args: [], needs: ['blueprints', 'contracts', 'loadout-crafting', 'shipdb', 'gear-attachments'], out: 'data/obtain/index.json' },
    { id: 'stock-comparison', script: 'scripts/loadout/build-stock-comparison.mjs', args: [], needs: ['loadout-ko', 'loadout-systems', 'shipdb'], out: 'data/loadout/stock-comparison.json' },
    // VOLT AI 색인. 저장소 안의 자료만 읽으므로 맨 마지막에 돌린다(앞 단계의 출력이 모두 새 빌드여야 한다. 하나라도 옛 빌드면 스스로 멈춘다).
    { id: 'ai-index', script: 'scripts/ai/build-ai-indexes.mjs', args: [], needs: ['loadout-ko', 'trade', 'mining', 'shipdb', 'gear-attachments', 'hauling', 'blueprints', 'starmap'], out: 'data/ai/*.json, data/ai/missions/*.json' },
];

/** 다시 뽑은 뒤 gameVersion 이 설치본 빌드와 같아야 하는 파일. */
export const VERSIONED_FILES = ['loadout/meta.json', 'loadout/comparison.json', 'loadout/crafting.json', 'canonical/ships-canonical.json', 'gear/weapons.json', 'gear/armor.json',
    'gear/attachments.json', 'trade/cargo.json', 'trade/world.json', 'mining/helper.json', 'mining/mining.json', 'contracts/missions.json', 'contracts/mission-list.json',
    'contracts/hauling.json', 'crafting/blueprints.json', 'starmap/index.json', 'starmap/links.json', 'loot/index.json', 'obtain/index.json'];

/** 옛 빌드 표시가 남아 있어도 되는 파일(data/ 기준, / 로 끝나면 폴더)과 이유. */
export const OLD_BUILD_OK = {
    'build-info.json': '지난 빌드의 공개 패치 이름을 남겨 두는 표',
    'patch-changes/': '이전 빌드와 견준 기록',
    'gear/models.json': '3D 모형 목록. 모형은 게임 그림이라 따로 뽑아 비공개 R2 로 올린다',
    'gear/models.check.json': '위 3D 모형을 뽑을 때의 검사 기록',
    'starmap/textures.json': '행성 그림 목록. 그림은 게임 그림이라 따로 뽑아 비공개 R2 로 올린다',
};

/** 단계 목록 + 실행 인자. from/only 로 고른다. */
export function planSteps({ cache, p4k, ko, research, from, only } = {}) {
    let steps = STEPS;
    if (only?.length) {
        const unknown = only.filter((id) => !STEPS.some((step) => step.id === id));
        if (unknown.length) throw new Error(`모르는 단계: ${unknown.join(', ')}`);
        steps = STEPS.filter((step) => only.includes(step.id));
    } else if (from) {
        const at = STEPS.findIndex((step) => step.id === from);
        if (at < 0) throw new Error(`모르는 단계: ${from}`);
        steps = STEPS.slice(at);
    }
    const fill = (value) => ({ '{cache}': [cache], '{p4k}': [p4k], '{ko}': [ko], '{research}': research ? ['--research', research] : [] })[value] ?? [value];
    return steps.map((step) => ({ ...step, argv: [step.script, ...step.args.flatMap(fill)] }));
}

/** gameVersion 이 다른 파일 목록. */
export function versionMismatches(read, version) {
    return VERSIONED_FILES.map((file) => [file, read(file)?.gameVersion ?? null]).filter(([, value]) => value !== version);
}

/** data/ 의 모든 파일: [[data/ 기준 경로, 내용], …] */
export function readDataFiles(root = ROOT) {
    const dir = resolve(root, 'data');
    return readdirSync(dir, { recursive: true }).filter((file) => statSync(resolve(dir, file)).isFile()).map((file) => [file.replace(/\\/g, '/'), readFileSync(resolve(dir, file), 'utf8')]);
}

// 빌드 표시는 두 가지다: 4.10.201.48085(gameVersion) · 4.10.0-LIVE.13220821(로드아웃 자료의 version, 끝이 변경 번호)
const BUILD_STAMP = /\b\d+\.\d+\.\d+(?:\.\d{4,}|-live\.\d+)\b/gi;

/** 옛 빌드 표시가 남은 파일: [[경로, [표시, …]], …]. VERSIONED_FILES 에 없는 파일도 찾는다. */
export function oldBuildFiles(files, build) {
    const kept = (file) => Object.keys(OLD_BUILD_OK).some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));
    const old = (stamp) => stamp !== build.Version && !stamp.endsWith(`.${build.RequestedP4ChangeNum}`);
    return files.filter(([file]) => !kept(file)).map(([file, text]) => [file, [...new Set(text.match(BUILD_STAMP))].filter(old)]).filter(([, stamps]) => stamps.length);
}

function banner(text) {
    const line = '='.repeat(Math.min(100, Math.max(40, text.length + 4)));
    console.error(`\n${line}\n  ${text}\n${line}\n`);
}

function run(command, args, label) {
    const started = Date.now();
    console.log(`\n▶ ${label}: ${command} ${args.join(' ')}`);
    const result = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit', shell: command === 'npm' && process.platform === 'win32' });
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    if (result.error || result.status !== 0) {
        banner(`실패: ${label} (종료 코드 ${result.status ?? result.error?.message}, ${seconds}초). 이 단계부터 다시: --from ${label}`);
        return { ok: false, seconds };
    }
    console.log(`✔ ${label} (${seconds}초)`);
    return { ok: true, seconds };
}

function main() {
    const arg = (name) => { const index = process.argv.indexOf(name); return index > -1 ? process.argv[index + 1] : null; };
    const flag = (name) => process.argv.includes(name);
    const p4k = resolve(arg('--p4k') || DEFAULT_P4K);
    const ko = resolve(arg('--ko-ini') || DEFAULT_KO_INI);
    const build = readInstalledBuild(p4k);
    const cache = resolve(arg('--cache-dir') || resolve(ROOT, '.cache/gamedata', build.Version));
    const research = arg('--research') ? resolve(arg('--research')) : null;
    const only = arg('--only') ? arg('--only').split(',').map((id) => id.trim()).filter(Boolean) : null;
    const steps = planSteps({ cache, p4k, ko, research, from: arg('--from'), only });
    const read = readRepoData(ROOT);
    const current = read('loadout/meta.json')?.gameVersion || null;

    console.log(`설치본 빌드: ${build.Version} (changelist ${build.RequestedP4ChangeNum}, ${build.Branch})`);
    console.log(`저장소 자료: ${current || '없음'}`);
    console.log(`캐시: ${cache}\n한국어 패치: ${ko}${research ? `\n전력 조사 자료: ${research}` : ''}`);
    if (flag('--plan')) {
        for (const step of steps) console.log(`  ${step.id.padEnd(18)} node ${step.argv.join(' ')}\n  ${''.padEnd(18)} → ${step.out}`);
        return 0;
    }
    if (!existsSync(ko)) { banner(`한국어 패치 global.ini 가 없습니다: ${ko} (--ko-ini 로 알려 주세요)`); return 1; }
    if (research && !existsSync(research)) { banner(`--research 파일이 없습니다: ${research}`); return 1; }

    // 2. 이전 자료 요약. 처음 실행(자료가 아직 옛 빌드)일 때만 새로 만든다. 다시 실행할 때는 그때 만든 것을 쓴다.
    mkdirSync(cache, { recursive: true });
    const snapshotFile = resolve(cache, 'before-snapshot.json');
    if (current && current !== build.Version) {
        if (!only && !arg('--from')) {
            writeFileSync(snapshotFile, `${JSON.stringify(summarizeData(read))}\n`);
            console.log(`이전 자료 요약: ${snapshotFile} (${current})`);
        } else if (!existsSync(snapshotFile)) {
            banner(`--from/--only 인데 이전 요약이 없습니다: ${snapshotFile}. 처음부터 다시 돌리세요.`);
            return 1;
        }
    }

    // 3. 공용 캐시.
    try {
        const cached = ensureGameCache({ p4kPath: p4k, cacheDir: cache });
        console.log(cached.extracted ? '캐시를 새로 꺼냈습니다.' : '같은 빌드의 캐시가 있어 다시 꺼내지 않습니다.');
    } catch (error) {
        banner(`캐시를 꺼내지 못했습니다: ${error.message}`);
        return 1;
    }

    // 4. 추출.
    const log = { build: build.Version, changelist: build.RequestedP4ChangeNum, startedAt: new Date().toISOString(), steps: [] };
    const saveLog = () => writeFileSync(resolve(cache, 'refresh-log.json'), `${JSON.stringify(log, null, 1)}\n`);
    for (const step of steps) {
        const result = run(process.execPath, step.argv, step.id);
        log.steps.push({ id: step.id, ...result });
        saveLog();
        if (!result.ok) {
            if (step.id === 'loadout-systems' && !research) console.error('전력 조사 자료(power-profiles.json)가 이 빌드와 다를 수 있습니다. research/loadout-data 가지에서 같은 캐시로 다시 만든 뒤 --research <파일> --from loadout-systems 로 이어서 돌리세요.');
            return 1;
        }
    }
    if (only) { console.log('\n--only 실행이라 검사 단계는 건너뜁니다.'); return 0; }

    // 5. 빌드 일치.
    const stale = new Map([...versionMismatches(read, build.Version).map(([file, value]) => [file, [value || '빌드 표시 없음']]), ...oldBuildFiles(readDataFiles(), build)]);
    if (stale.size) {
        banner(`빌드가 ${build.Version} 이 아닌 파일이 있습니다`);
        for (const [file, stamps] of stale) console.error(`  data/${file}: ${stamps.join(', ')}`);
        console.error('다시 뽑는 단계가 없는 파일이면 STEPS 에 넣고, 일부러 남기는 파일이면 OLD_BUILD_OK 에 이유를 적습니다.');
        return 1;
    }
    const outliers = (read('canonical/ships-canonical.json')?.ships || []).filter((ship) => ship.speedsFlag).map((ship) => `${ship.id}(${ship.speedsFlag})`);
    console.log(`\n속도 이상값 표시가 남은 함선: ${outliers.join(', ') || '없음'}`);

    // 6. 빌드 표.
    const infoFile = resolve(ROOT, 'data/build-info.json');
    const { info, added } = addBuildRow(JSON.parse(readFileSync(infoFile, 'utf8')), build);
    if (added) {
        writeFileSync(infoFile, `${JSON.stringify(info, null, 2)}\n`);
        console.log(`data/build-info.json 에 ${build.Version} 줄을 더했습니다. 공개 패치 이름은 비어 있습니다(needsName) — 소유자가 RSI 공식 페이지로 확인해 채웁니다.`);
    }

    // 7. 패치 변경 사항.
    if (existsSync(snapshotFile)) {
        const before = JSON.parse(readFileSync(snapshotFile, 'utf8'));
        if (before.gameVersion && before.gameVersion !== build.Version) {
            const { changes, file } = writeChanges({ before, after: summarizeData(read) });
            console.log(`\n패치 변경 사항 ${changes.from.gameVersion} → ${changes.to.gameVersion}: ${file}`);
            for (const [key, total] of Object.entries(changes.totals)) console.log(`  ${key.padEnd(16)} 추가 ${total.added} · 삭제 ${total.removed} · 변경 ${total.changed}`);
        }
    } else {
        console.log('\n이전 요약이 없어(같은 빌드를 다시 뽑음) 패치 변경 사항은 만들지 않습니다.');
    }

    // 8. 저장소 검사.
    if (flag('--skip-checks')) { console.log('\n--skip-checks: npm run check / test:functions 를 건너뜁니다.'); return 0; }
    for (const script of ['check', 'test:functions']) {
        const result = run('npm', ['run', script], `npm run ${script}`);
        log.steps.push({ id: `npm run ${script}`, ...result });
        saveLog();
        if (!result.ok) return 1;
    }
    log.finishedAt = new Date().toISOString();
    saveLog();
    console.log(`\n완료: ${build.Version}. git diff --stat 으로 바뀐 자료를 확인하세요.`);
    return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
