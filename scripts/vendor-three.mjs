// three.js 를 node_modules 에서 assets/vendor/three-<version>/ 으로 줄여서(minify) 옮긴다 (gsap 과 같은 방식: 고정 버전 npm 패키지 → 자체 호스팅).
//
// 왜 줄이는가:
//   npm 패키지에는 줄인 빌드가 없고(three.core.js 만 1.4MB), 배포에는 빌드 단계가 없다. 그래서 고정 버전 esbuild 로
//   파일마다 따로 줄인 ES 모듈을 저장소에 둔다. 묶지 않으므로 파일 구성과 import 경로는 원본과 같다.
//   원본의 @license 주석은 그대로 남기고(legalComments: 'inline'), 모든 파일 첫 줄에 라이선스 안내를 붙인다. LICENSE 는 원문 그대로다.
//   결과는 입력 글자와 esbuild 버전에만 달려 있다(경로·OS·줄바꿈과 무관: 원본은 LF, .gitattributes 가 이 폴더를 eol=lf 로 고정).
//
// 왜 줄이기 전에 한 줄씩 고치는가:
//   사이트 CSP 는 script-src 'self' 라서 import map(인라인 스크립트)을 쓸 수 없고, 브라우저는 import map 없이
//   'three' 라는 맨이름을 풀지 못한다. 그래서 애드온 파일의 `from 'three'` 만 상대 경로로 바꾼다.
// 왜 폴더 이름에 버전이 들어가는가:
//   /assets/* 는 1년 immutable 캐시이고 three.module.js 는 ./three.core.js 를 캐시 키 없이 불러온다.
//   버전을 올리면 폴더가 바뀌어 주소가 통째로 바뀐다.
//
// 사용법:
//   node scripts/vendor-three.mjs            줄여서 쓴다 (이전 버전 폴더는 지운다)
//   node scripts/vendor-three.mjs --verify   node_modules 에서 메모리 안에서 다시 줄인 결과와 저장된 파일이 바이트까지 같은지,
//                                            CSP 를 깨는 코드가 없는지, js/gear-viewer.js · js/starmap-viewer.js 가 지금 버전 폴더를
//                                            가리키는지 검사 (npm run check 에 포함)
//   --vendor-root <폴더>                     assets/vendor 대신 쓸 폴더 (tests/functions/vendor-three.test.mjs 가 임시 폴더로 쓴다)

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync, version as esbuildVersion } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const verify = process.argv.includes('--verify');
const source = path.join(root, 'node_modules/three');
const rootArgument = process.argv.indexOf('--vendor-root');
const vendorRoot = rootArgument >= 0 ? path.resolve(process.argv[rootArgument + 1]) : path.join(root, 'assets/vendor');

// js/gear-viewer.js · js/starmap-viewer.js 가 실제로 불러오는 파일과, 그 파일들이 불러오는 파일 전부.
const FILES = [
    'build/three.module.js',
    'build/three.core.js',
    'examples/jsm/loaders/GLTFLoader.js',
    'examples/jsm/utils/BufferGeometryUtils.js',
    'examples/jsm/utils/SkeletonUtils.js',
    'examples/jsm/controls/OrbitControls.js',
    'examples/jsm/environments/RoomEnvironment.js',
];
const VIEWERS = ['js/gear-viewer.js', 'js/starmap-viewer.js'];

// script-src 'self' 아래에서 막히거나(문자열 실행), 우리 CSP 가 허용하지 않는 주소를 만드는 코드.
// createObjectURL 은 GLTFLoader 가 .glb 안에 넣은 그림을 읽을 때만 쓰는 경로라 허용 목록에 둔다
// (우리 모형은 그림을 별도 파일로 두므로 그 경로를 타지 않는다).
const FORBIDDEN = [
    [/\beval\s*\(/, 'eval('],
    [/\bnew\s+Function\b/, 'new Function'],
    [/\bset(?:Timeout|Interval)\s*\(\s*['"`]/, '문자열 setTimeout/setInterval'],
    [/\bimportScripts\s*\(/, 'importScripts('],
    [/\bnew\s+Worker\s*\(/, 'new Worker('],
    [/\bWebAssembly\s*\.\s*(?:instantiate|compile|Module)/, 'WebAssembly 실행'],
    [/\bdocument\s*\.\s*write\s*\(/, 'document.write('],
];

const pkg = JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8'));
const folder = `three-${pkg.version}`;
const target = path.join(vendorRoot, folder);
const problems = [];
const license = readFileSync(path.join(source, 'LICENSE'), 'utf8');
const copyright = license.split('\n').find((line) => /^Copyright\b/.test(line))?.trim();
if (!copyright) problems.push('node_modules/three/LICENSE 에서 Copyright 줄을 찾지 못했습니다.');
// 줄인 파일마다 첫 줄에 붙는 안내. /*! 로 시작하므로 다른 도구가 다시 줄여도 남는다.
const BANNER = `/*! three.js ${pkg.version} | ${pkg.license} License | ${copyright} | full text: LICENSE in this folder (assets/vendor/${folder}/LICENSE) */`;

function stripComments(text) {
    // 주석 속 예시 코드(예: "@three_import import ... from 'three/addons/...'")를 검사에서 뺀다.
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function transform(file) {
    const original = readFileSync(path.join(source, file), 'utf8');
    const depth = file.split('/').length - 1;
    const core = `${'../'.repeat(depth)}build/three.module.js`;
    let rewritten = 0;
    const text = original.replace(/^(\s*(?:import\b[^'"\n]*|\}\s*)from\s+)'three'/gm, (_all, head) => {
        rewritten += 1;
        return `${head}'${core}'`;
    });
    const code = stripComments(text);
    for (const match of code.matchAll(/(?:^|[\s;}])(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g)) {
        const specifier = match[1] || match[2];
        if (!specifier.startsWith('./') && !specifier.startsWith('../')) problems.push(`${file}: 풀리지 않은 맨이름 import '${specifier}'`);
        else {
            const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
            if (!FILES.includes(resolved)) problems.push(`${file}: '${specifier}' (${resolved}) 가 복사 목록에 없습니다`);
        }
    }
    for (const [pattern, label] of FORBIDDEN) if (pattern.test(code)) problems.push(`${file}: CSP 를 깨는 코드 발견 — ${label}`);
    // 파일 하나씩 줄인다(묶지 않는다). sourcefile 을 주지 않으므로 결과에 경로가 들어가지 않고, target 을 주지 않으므로 문법을 낮추지 않는다.
    const minified = transformSync(text, { loader: 'js', format: 'esm', minify: true, charset: 'utf8', legalComments: 'inline', banner: BANNER }).code;
    if (minified.includes('\r')) problems.push(`${file}: 줄인 결과에 CR 이 있습니다.`);
    if (!minified.startsWith(BANNER)) problems.push(`${file}: 줄인 결과가 라이선스 안내로 시작하지 않습니다.`);
    if (/@license/.test(original) && !/@license/.test(minified)) problems.push(`${file}: 원본의 @license 주석이 줄인 결과에 없습니다.`);
    return { text: minified, rewritten, sourceBytes: Buffer.byteLength(original) };
}

const outputs = FILES.map((file) => ({ file, ...transform(file) }));
const readme = [
    `# three.js ${pkg.version}`,
    '',
    `Self-hosted three.js ${pkg.version} (${pkg.license}), minified from the pinned npm package by \`scripts/vendor-three.mjs\`.`,
    'Only the files the weapon viewer (`js/gear-viewer.js`) and the star map (`js/starmap-viewer.js`) import are here.',
    '',
    'Changes to the upstream files:',
    '',
    "1. The bare module specifier `'three'` in the addon files is rewritten to a relative path",
    "   (`../../../build/three.module.js`), because the site CSP (`script-src 'self'`) rules out an import map.",
    `2. Each file is minified on its own (not bundled) with esbuild ${esbuildVersion}: \`minify\`, \`format: 'esm'\`, \`legalComments: 'inline'\`,`,
    '   no `target`. The npm package ships no minified builds. Module structure, export names and import paths are unchanged.',
    '',
    'Copyright and license: the full MIT text is `LICENSE` in this folder (unchanged). Upstream `@license` comments are kept,',
    'and every file starts with a `/*! … */` notice that names the license and points to `LICENSE`.',
    '',
    `- Source: https://www.npmjs.com/package/three/v/${pkg.version}`,
    '- Refresh: `npm ci && npm run three:vendor` (then update the import paths at the top of `js/gear-viewer.js` and `js/starmap-viewer.js` if the version changed)',
    '- Verify: `node scripts/vendor-three.mjs --verify` (included in `npm run check`) minifies the installed package again in memory',
    '  and compares the result with these files byte for byte.',
    '',
    '| file | upstream bytes | bytes here | rewritten imports |',
    '|---|---:|---:|---:|',
    ...outputs.map((entry) => `| ${entry.file} | ${entry.sourceBytes} | ${Buffer.byteLength(entry.text)} | ${entry.rewritten} |`),
    '',
].join('\n');

if (problems.length === 0) {
    if (verify) {
        const expected = [...outputs.map((entry) => [entry.file, entry.text]), ['LICENSE', license], ['README.md', readme]];
        for (const [file, text] of expected) {
            const destination = path.join(target, file);
            if (!existsSync(destination)) problems.push(`${folder}/${file} 이 없습니다. npm run three:vendor 를 실행하세요.`);
            else if (!readFileSync(destination).equals(Buffer.from(text, 'utf8'))) problems.push(`${folder}/${file} 이 node_modules 에서 다시 만든 결과와 다릅니다(바이트 비교). npm run three:vendor 를 실행하세요.`);
        }
        const stale = existsSync(vendorRoot) ? readdirSync(vendorRoot).filter((name) => /^three-/.test(name) && name !== folder) : [];
        for (const name of stale) problems.push(`assets/vendor/${name} 은 이전 버전 폴더입니다. npm run three:vendor 로 정리하세요.`);
    } else {
        if (existsSync(vendorRoot)) {
            for (const name of readdirSync(vendorRoot)) if (/^three-/.test(name)) rmSync(path.join(vendorRoot, name), { recursive: true });
        }
        for (const entry of outputs) {
            const destination = path.join(target, entry.file);
            mkdirSync(path.dirname(destination), { recursive: true });
            writeFileSync(destination, entry.text);
        }
        writeFileSync(path.join(target, 'LICENSE'), license);
        writeFileSync(path.join(target, 'README.md'), readme);
    }
    // 뷰어가 지금 버전 폴더를 가리키는지 (파일이 아직 없으면 건너뛴다).
    for (const VIEWER of VIEWERS) {
        const viewerPath = path.join(root, VIEWER);
        if (!existsSync(viewerPath)) continue;
        const viewer = stripComments(readFileSync(viewerPath, 'utf8'));
        const imports = [...viewer.matchAll(/\bfrom\s*['"]([^'"]*assets\/vendor\/three-[^'"]+)['"]/g)].map((match) => match[1]);
        if (imports.length === 0) problems.push(`${VIEWER}: three.js import 를 찾지 못했습니다.`);
        for (const specifier of imports) {
            const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(VIEWER), specifier));
            const prefix = `assets/vendor/${folder}/`;
            if (!resolved.startsWith(prefix)) problems.push(`${VIEWER}: '${specifier}' 가 지금 버전 폴더(${prefix})를 가리키지 않습니다.`);
            else if (!FILES.includes(resolved.slice(prefix.length))) problems.push(`${VIEWER}: '${specifier}' 가 복사 목록에 없습니다.`);
        }
    }
}

if (problems.length > 0) {
    console.error(`three.js vendor 문제 ${problems.length}건:`);
    for (const problem of problems) console.error(` - ${problem}`);
    process.exit(1);
}

const total = outputs.reduce((sum, entry) => sum + Buffer.byteLength(entry.text), 0);
const upstream = outputs.reduce((sum, entry) => sum + entry.sourceBytes, 0);
console.log(`three.js ${pkg.version} vendor ${verify ? 'verified' : 'minified'} (${outputs.length} files, ${upstream} -> ${total} bytes, esbuild ${esbuildVersion}, ${pkg.license} LICENSE kept) -> ${path.relative(root, target).replaceAll('\\', '/')}`);
