// scripts/vendor-three.mjs: 줄인 three.js 가 node_modules 에서 다시 만든 결과와 바이트까지 같은지,
// 라이선스 안내와 모듈 구성이 남는지, 한 바이트만 달라도 --verify 가 실패하는지 확인한다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const version = JSON.parse(readFileSync(path.join(root, 'node_modules/three/package.json'), 'utf8')).version;
const vendored = path.join(root, 'assets/vendor', `three-${version}`);
const run = (...args) => spawnSync(process.execPath, [path.join(root, 'scripts/vendor-three.mjs'), ...args], { cwd: root, encoding: 'utf8' });
const listFiles = (folder, prefix = '') => readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? listFiles(path.join(folder, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`])).sort();

test('vendored three.js equals a fresh in-memory minify of the installed package', () => {
    const result = run('--verify');
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`three\\.js ${version.replaceAll('.', '\\.')} vendor verified \\(7 files, \\d+ -> \\d+ bytes`));
});

test('vendored three.js files are minified ES modules with the license notice, LF only, relative imports only', () => {
    const files = listFiles(vendored);
    assert.deepEqual(files, ['LICENSE', 'README.md', 'build/three.core.js', 'build/three.module.js', 'examples/jsm/controls/OrbitControls.js',
        'examples/jsm/environments/RoomEnvironment.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/utils/BufferGeometryUtils.js', 'examples/jsm/utils/SkeletonUtils.js']);
    assert.equal(readFileSync(path.join(vendored, 'LICENSE'), 'utf8'), readFileSync(path.join(root, 'node_modules/three/LICENSE'), 'utf8'));
    for (const file of files.filter((name) => name.endsWith('.js'))) {
        const text = readFileSync(path.join(vendored, file), 'utf8');
        const upstream = readFileSync(path.join(root, 'node_modules/three', file), 'utf8');
        assert.ok(!text.includes('\r'), `${file}: CR`);
        assert.match(text, new RegExp(`^/\\*! three\\.js ${version.replaceAll('.', '\\.')} \\| MIT License \\| Copyright .+ three\\.js authors \\| full text: LICENSE in this folder`), `${file}: notice`);
        assert.ok(Buffer.byteLength(text) < Buffer.byteLength(upstream) * 0.6, `${file}: not minified`);
        if (upstream.includes('@license')) assert.match(text, /@license[\s\S]{0,80}SPDX-License-Identifier: MIT/, `${file}: upstream @license comment`);
        const specifiers = [...text.matchAll(/\bfrom\s*"([^"]+)"/g)].map((match) => match[1]).filter((specifier) => /^[.\w@/-]+$/.test(specifier) && /\.js$|^three/.test(specifier));
        for (const specifier of specifiers) assert.match(specifier, /^\.\.?\//, `${file}: bare import ${specifier}`);
        assert.match(text, /\bexport\s*\{/, `${file}: export list`);
    }
});

test('vendor-three --verify fails when a vendored byte differs, and passes again after re-vendoring', () => {
    const scratch = mkdtempSync(path.join(tmpdir(), 'volt-three-'));
    try {
        assert.equal(run('--vendor-root', scratch).status, 0);
        assert.deepEqual(listFiles(path.join(scratch, `three-${version}`)), listFiles(vendored));
        for (const file of listFiles(vendored)) {
            assert.ok(readFileSync(path.join(scratch, `three-${version}`, file)).equals(readFileSync(path.join(vendored, file))), `${file}: repository copy differs from a fresh run`);
        }
        assert.equal(run('--verify', '--vendor-root', scratch).status, 0);
        const target = path.join(scratch, `three-${version}`, 'examples/jsm/controls/OrbitControls.js');
        writeFileSync(target, `${readFileSync(target, 'utf8')}\n`);
        const tampered = run('--verify', '--vendor-root', scratch);
        assert.equal(tampered.status, 1);
        assert.match(tampered.stderr, /OrbitControls\.js/);
        // 줄바꿈이 CRLF 로 바뀐 사본도 같은 파일이 아니다(바이트 비교).
        assert.equal(run('--vendor-root', scratch).status, 0);
        const readme = path.join(scratch, `three-${version}`, 'README.md');
        writeFileSync(readme, readFileSync(readme, 'utf8').replaceAll('\n', '\r\n'));
        assert.equal(run('--verify', '--vendor-root', scratch).status, 1);
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
});
