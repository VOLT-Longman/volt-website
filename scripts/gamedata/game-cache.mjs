/**
 * 설치된 게임의 빌드 확인과 공용 게임 캐시 만들기.
 *
 * 여러 추출 스크립트가 같은 --cache-dir 를 읽는다. 이 모듈은 그 폴더를 한 번만 채운다.
 *   build_manifest.id  설치본의 빌드 표(원본 그대로 복사). scripts/loadout/build-systems-data.mjs 가 읽는다.
 *   build.json         그 표의 Data 부분. 나머지 스크립트가 읽는다(build-loadout-data.mjs 가 쓰는 모양과 같다).
 *   Game2.dcb          게임 정의 자료
 *   global.ini         영어 문자열
 *   vehicles/*.xml     함선 구조 XML (build-loadout-data.mjs 가 읽는 자리)
 * 캐시의 build.json 이 설치본과 같으면(Branch · Version · RequestedP4ChangeNum) 다시 꺼내지 않는다.
 * Data.p4k 는 읽기 전용으로 연다. 외부 서비스에 접근하지 않는다.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { P4k } from './p4k.mjs';

export const DEFAULT_P4K = 'C:/Program Files/Roberts Space Industries/StarCitizen/LIVE/Data.p4k';
export const DEFAULT_KO_INI = 'C:/Program Files/Roberts Space Industries/StarCitizen/LIVE/data/Localization/korean_(south_korea)/global.ini';
const BUILD_KEYS = ['Branch', 'Version', 'RequestedP4ChangeNum'];

/** build_manifest.id 의 글을 읽어 Data 부분을 돌려준다. 빌드 번호가 없으면 멈춘다. */
export function parseBuildManifest(text) {
    const data = JSON.parse(String(text).replace(/^\uFEFF/, '')).Data;
    if (!data?.Version || !data?.RequestedP4ChangeNum) throw new Error('build_manifest.id 에 Version / RequestedP4ChangeNum 이 없습니다.');
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(data.Version)) throw new Error(`알 수 없는 빌드 형식: ${data.Version}`);
    return data;
}

export const manifestPath = (p4kPath) => resolve(dirname(p4kPath), 'build_manifest.id');

export function readInstalledBuild(p4kPath = DEFAULT_P4K) {
    const file = manifestPath(p4kPath);
    if (!existsSync(file)) throw new Error(`${file} 이 없습니다. --p4k 경로를 확인하세요.`);
    return parseBuildManifest(readFileSync(file, 'utf8'));
}

export const sameBuild = (a, b) => BUILD_KEYS.every((key) => String(a?.[key] ?? '') === String(b?.[key] ?? ''));

/** 캐시가 설치본과 같은 빌드로 이미 채워져 있는가. */
export function cacheMatches(cacheDir, build) {
    const need = ['Game2.dcb', 'global.ini', 'build.json', 'build_manifest.id', 'vehicles'];
    if (!need.every((name) => existsSync(resolve(cacheDir, name)))) return false;
    if (!readdirSync(resolve(cacheDir, 'vehicles')).length) return false;
    try { return sameBuild(JSON.parse(readFileSync(resolve(cacheDir, 'build.json'), 'utf8')), build); } catch { return false; }
}

/** 캐시를 채운다(필요할 때만). 돌려주는 값: { build, extracted: 새로 꺼냈으면 true } */
export function ensureGameCache({ p4kPath = DEFAULT_P4K, cacheDir, log = console.log } = {}) {
    if (!cacheDir) throw new Error('cacheDir 가 필요합니다.');
    const build = readInstalledBuild(p4kPath);
    if (cacheMatches(cacheDir, build)) return { build, extracted: false };
    mkdirSync(resolve(cacheDir, 'vehicles'), { recursive: true });
    log(`Data.p4k 에서 ${build.Version} (changelist ${build.RequestedP4ChangeNum}) 캐시를 꺼냅니다: ${cacheDir}`);
    const p4k = new P4k(p4kPath);
    try {
        const wanted = p4k.find((name) => /^Data\\Game2\.dcb$/i.test(name) || /^Data\\Localization\\english\\global\.ini$/i.test(name)
            || /^Data\\Scripts\\Entities\\Vehicles\\Implementations\\Xml\\[^\\]+\.xml$/i.test(name));
        const pick = (pattern) => {
            const entry = wanted.find((item) => pattern.test(item.name));
            if (!entry) throw new Error(`Data.p4k 에 ${pattern} 이 없습니다.`);
            return entry;
        };
        writeFileSync(resolve(cacheDir, 'Game2.dcb'), p4k.extract(pick(/Game2\.dcb$/i)));
        writeFileSync(resolve(cacheDir, 'global.ini'), p4k.extract(pick(/global\.ini$/i)).toString('utf8'));
        let vehicles = 0;
        for (const entry of wanted) {
            if (!/\.xml$/i.test(entry.name)) continue;
            writeFileSync(resolve(cacheDir, 'vehicles', entry.name.split('\\').pop().toLowerCase()), p4k.extract(entry));
            vehicles += 1;
        }
        if (!vehicles) throw new Error('Data.p4k 에서 함선 구조 XML 을 찾지 못했습니다.');
    } finally {
        p4k.close();
    }
    // 빌드 표는 마지막에 쓴다: 중간에 멈춘 캐시는 다음 실행이 다시 꺼낸다.
    copyFileSync(manifestPath(p4kPath), resolve(cacheDir, 'build_manifest.id'));
    writeFileSync(resolve(cacheDir, 'build.json'), JSON.stringify(build));
    return { build, extracted: true };
}

// 단독 실행: node scripts/gamedata/game-cache.mjs --cache-dir <폴더> [--p4k <Data.p4k>]
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const arg = (name) => { const index = process.argv.indexOf(name); return index > -1 ? process.argv[index + 1] : null; };
    const result = ensureGameCache({ p4kPath: arg('--p4k') || DEFAULT_P4K, cacheDir: arg('--cache-dir') });
    console.log(`${result.extracted ? '꺼냄' : '이미 있음'}: ${result.build.Version} / ${result.build.RequestedP4ChangeNum}`);
}
