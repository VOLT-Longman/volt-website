#!/usr/bin/env node
/**
 * 패치 변경 사항 파일 만들기 — 두 게임 빌드의 추출 자료 요약을 비교한다.
 *
 * 사용:
 *   node scripts/gamedata/patch-changes.mjs --snapshot <요약.json>
 *       지금 data/ 의 게임 자료를 요약해 파일로 적는다(다시 뽑기 전에 한 번).
 *   node scripts/gamedata/patch-changes.mjs --before <요약.json> [--after <요약.json>] [--out-dir data/patch-changes] [--allow-same-build]
 *       before 요약과 after 요약(없으면 지금 data/)을 비교해
 *       data/patch-changes/<새 빌드>.json 과 data/patch-changes/index.json 을 쓴다.
 * 두 요약의 빌드가 같으면 멈춘다(--allow-same-build 로 시험할 때만 허용).
 * 요약 형식과 비교 규칙: scripts/gamedata/patch-summary.mjs 머리말.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diffSummaries, summarizeData, upsertIndex } from './patch-summary.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function readRepoData(root = ROOT) {
    return (path) => {
        const file = resolve(root, 'data', path);
        if (!existsSync(file)) return null;
        return JSON.parse(readFileSync(file, 'utf8'));
    };
}

export function writeSnapshot(file, root = ROOT) {
    const summary = summarizeData(readRepoData(root));
    mkdirSync(dirname(resolve(file)), { recursive: true });
    writeFileSync(resolve(file), `${JSON.stringify(summary)}\n`);
    return summary;
}

/** 돌려주는 값: { changes, file } */
export function writeChanges({ before, after, outDir = resolve(ROOT, 'data/patch-changes'), allowSameBuild = false, generatedAt } = {}) {
    if (!before?.gameVersion || !after?.gameVersion) throw new Error('비교할 두 요약에 gameVersion 이 없습니다.');
    if (before.gameVersion === after.gameVersion && !allowSameBuild) throw new Error(`두 요약이 같은 빌드(${after.gameVersion})입니다. 다시 뽑기 전에 --snapshot 을 먼저 만드세요.`);
    const changes = diffSummaries(before, after, generatedAt ? { generatedAt } : {});
    mkdirSync(outDir, { recursive: true });
    const name = `${after.gameVersion}.json`;
    writeFileSync(resolve(outDir, name), `${JSON.stringify(changes)}\n`);
    const indexFile = resolve(outDir, 'index.json');
    const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : null;
    writeFileSync(indexFile, `${JSON.stringify(upsertIndex(index, changes, name), null, 1)}\n`);
    return { changes, file: resolve(outDir, name) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const arg = (name) => { const index = process.argv.indexOf(name); return index > -1 ? process.argv[index + 1] : null; };
    const readJson = (file) => JSON.parse(readFileSync(resolve(file), 'utf8'));
    if (arg('--snapshot')) {
        const summary = writeSnapshot(arg('--snapshot'));
        console.log(`요약을 적었습니다: ${arg('--snapshot')} (${summary.gameVersion})`);
    } else if (arg('--before')) {
        const before = readJson(arg('--before'));
        const after = arg('--after') ? readJson(arg('--after')) : summarizeData(readRepoData());
        const { changes, file } = writeChanges({ before, after, outDir: arg('--out-dir') ? resolve(arg('--out-dir')) : undefined, allowSameBuild: process.argv.includes('--allow-same-build') });
        console.log(`${changes.from.gameVersion} → ${changes.to.gameVersion}: ${file}`);
        for (const [key, total] of Object.entries(changes.totals)) console.log(`  ${key.padEnd(16)} +${total.added} -${total.removed} ~${total.changed}${total.missing ? ` (자료 없음: ${total.missing})` : ''}`);
    } else {
        console.error('사용: --snapshot <파일> | --before <요약.json> [--after <요약.json>] [--out-dir <폴더>]');
        process.exit(2);
    }
}
