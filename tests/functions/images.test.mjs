// 저장소에 둔 그림: scripts/optimize-images.mjs --verify 가 통과하고, 첫 화면 자료와 서비스 워커가 가리키는 그림 파일이 실제로 있다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(path.join(root, file), 'utf8');

test('optimize-images --verify passes: no lossless gear photo, every list thumbnail present, extensions match formats', () => {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/optimize-images.mjs'), '--verify'], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /images verified: \d+ gear photos .+ list thumbnails/);
});

test('gear image index: every photo and its list thumbnail exists, thumbnails fit 128px', () => {
    const { images } = JSON.parse(read('data/gear/images.json'));
    const entries = Object.entries(images);
    assert.ok(entries.length > 400);
    for (const [id, entry] of entries) {
        assert.ok(existsSync(path.join(root, entry.file)), `${id}: ${entry.file}`);
        assert.match(entry.thumb?.file || '', /^assets\/images\/gear\/wiki\/thumb\/[^/]+\.webp$/, id);
        assert.ok(existsSync(path.join(root, entry.thumb.file)), `${id}: ${entry.thumb.file}`);
        assert.equal(Math.max(entry.thumb.width, entry.thumb.height), 128, id);
        // 작은 사본은 큰 그림과 같은 비율이다(한 화소 반올림 차이까지).
        assert.ok(Math.abs(entry.thumb.width / entry.thumb.height - entry.width / entry.height) < 0.03, id);
    }
});

test('image paths in data/volt-data.js and the service worker precache list exist with a matching extension', () => {
    const paths = [
        ...[...read('data/volt-data.js').matchAll(/\bimage:\s*"(assets\/[^"]+)"/g)].map((match) => match[1]),
        ...[...read('sw.js').matchAll(/'\/(assets\/images\/[^']+\.\w+)'/g)].map((match) => match[1]),
    ];
    assert.ok(paths.some((file) => file.startsWith('assets/images/streamers/')));
    for (const file of paths) {
        assert.ok(existsSync(path.join(root, file)), file);
        const head = readFileSync(path.join(root, file)).subarray(0, 12);
        if (file.endsWith('.webp')) assert.equal(head.subarray(8, 12).toString('latin1'), 'WEBP', file);
        if (file.endsWith('.png')) assert.equal(head.subarray(1, 4).toString('latin1'), 'PNG', file);
    }
});
