#!/usr/bin/env node
/**
 * 저장소에 둔 그림을 화면에 보이는 크기에 맞춰 다시 만든다 (배포 때 도는 것이 아니다. 고친 결과를 커밋한다).
 *
 * 1) 개인 장비 사진 (assets/images/gear/wiki/*.webp, data/gear/images.json)
 *    - 위키가 준 320px 사본 가운데 무손실 WebP(VP8L, PNG 원본에서 온 것)만 손실 WebP 로 다시 만든다 (품질 90, 선명한 색 경계 유지).
 *      상세 그림은 원래 크기로 보이거나 조금 늘려 보이므로 크기는 줄이지 않는다. 투명한 부분은 그대로 둔다.
 *      이미 손실 WebP 인 파일은 다시 압축하지 않는다(다시 압축하면 화질만 떨어진다). 그래서 여러 번 돌려도 결과가 같다.
 *    - 목록의 작은 그림(.gear-thumb, 64×64 CSS px 안에 맞춰 보임)용으로 128×128 안에 들어가는 사본을
 *      assets/images/gear/wiki/thumb/ 에 만들고 images.json 의 각 항목에 thumb { file, width, height } 를 적는다.
 * 2) 스트리머 사진 (assets/images/streamers): 확장자와 실제 형식이 다른 파일(예: .png 인데 JPEG)을 WebP 로 바꿔 쓴다.
 *    옛 파일은 지운다. 주소를 적은 곳(data/volt-data.js, sw.js)은 손으로 고친다. 이 스크립트가 바뀐 이름을 알려 준다.
 *
 * 함선 사진(assets/images/ships)은 scripts/build-ship-imagery.mjs 가 이미 640 / 1280px 손실 WebP 로 만들므로 건드리지 않는다.
 * 무기 윤곽 아이콘(assets/images/gear/*.png)은 64px 투명 PNG 26개, 합쳐 20KB 라 그대로 둔다.
 *
 * 사용:
 *   node scripts/optimize-images.mjs            다시 만든다 (scripts/gear/fetch-wiki-images.mjs 로 사진을 새로 받은 뒤에도 돌린다)
 *   node scripts/optimize-images.mjs --verify   고칠 것이 남아 있지 않은지 검사한다 (npm run check 에 포함). 파일을 쓰지 않는다.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const verify = process.argv.includes('--verify');
const at = (file) => path.join(root, file);

const GEAR_DIR = 'assets/images/gear/wiki';
const THUMB_DIR = `${GEAR_DIR}/thumb`;
const GEAR_INDEX = 'data/gear/images.json';
const STREAMER_DIR = 'assets/images/streamers';
// .gear-thumb 는 64×64 CSS px (css/gear.css). 화면 배율 2 까지 원래 화소로 보이도록 그 두 배.
const THUMB_BOX = 128;
const PHOTO_WEBP = { quality: 90, alphaQuality: 100, smartSubsample: true, effort: 6 };
const THUMB_WEBP = { quality: 80, alphaQuality: 100, effort: 6 };
const REENCODED = 'wiki-thumbnail-reencoded';

// 파일 앞머리로 실제 형식을 본다.
function formatOf(bytes) {
    if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
    if (bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
    if (bytes.subarray(4, 12).toString('latin1') === 'ftypavif') return 'avif';
    if (bytes.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
    return 'unknown';
}
const EXTENSION_FORMAT = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.avif': 'avif', '.gif': 'gif' };
// WebP 가 무손실인지: 단순 형식은 첫 덩어리가 'VP8L', 확장 형식(VP8X)은 그 뒤 덩어리 가운데 'VP8L' 이 그림이다.
function isLosslessWebp(bytes) {
    for (let offset = 12; offset + 8 <= bytes.length;) {
        const tag = bytes.subarray(offset, offset + 4).toString('latin1');
        if (tag === 'VP8L') return true;
        if (tag === 'VP8 ') return false;
        const size = bytes.readUInt32LE(offset + 4);
        offset += 8 + size + (size % 2);
    }
    return false;
}

const problems = [];
const done = [];
const sizes = { gearBefore: 0, gearAfter: 0, thumbs: 0, streamersBefore: 0, streamersAfter: 0 };

// ── 1) 개인 장비 사진 ─────────────────────────────────────────────────────
const indexText = readFileSync(at(GEAR_INDEX), 'utf8');
const index = JSON.parse(indexText);
let reencoded = 0, thumbsMade = 0;
for (const [id, entry] of Object.entries(index.images)) {
    const file = entry.file;
    if (!file?.startsWith(`${GEAR_DIR}/`) || !existsSync(at(file))) { problems.push(`${GEAR_INDEX}: ${id} 의 파일이 없습니다 (${file})`); continue; }
    let bytes = readFileSync(at(file));
    sizes.gearBefore += bytes.length;
    if (formatOf(bytes) !== 'webp') { problems.push(`${file}: WebP 가 아닙니다`); continue; }
    const thumbFile = `${THUMB_DIR}/${path.posix.basename(file)}`;
    const lossless = isLosslessWebp(bytes);
    if (verify) {
        if (lossless) problems.push(`${file}: 무손실 WebP 입니다 (${bytes.length} bytes). node scripts/optimize-images.mjs 를 실행하세요.`);
        if (!existsSync(at(thumbFile))) problems.push(`${thumbFile} 이 없습니다. node scripts/optimize-images.mjs 를 실행하세요.`);
        else {
            const meta = await sharp(readFileSync(at(thumbFile))).metadata();
            const photo = await sharp(bytes).metadata();
            const expected = { file: thumbFile, width: meta.width, height: meta.height };
            if (meta.format !== 'webp' || Math.max(meta.width, meta.height) > THUMB_BOX) problems.push(`${thumbFile}: ${THUMB_BOX}px 안에 드는 WebP 가 아닙니다 (${meta.format} ${meta.width}×${meta.height})`);
            if (Math.max(meta.width, meta.height) !== Math.min(THUMB_BOX, Math.max(photo.width, photo.height))) problems.push(`${thumbFile}: 긴 변이 ${Math.max(meta.width, meta.height)}px 입니다 (${THUMB_BOX}px 이어야 함)`);
            if (JSON.stringify(entry.thumb) !== JSON.stringify(expected)) problems.push(`${GEAR_INDEX}: ${id}.thumb 가 실제 파일과 다릅니다. node scripts/optimize-images.mjs 를 실행하세요.`);
            sizes.thumbs += statSync(at(thumbFile)).size;
        }
        sizes.gearAfter += bytes.length;
        continue;
    }
    // 작은 사본은 다시 압축하기 전의 그림에서 만든다.
    if (!existsSync(at(thumbFile)) || !entry.thumb) {
        const thumb = await sharp(bytes).resize({ width: THUMB_BOX, height: THUMB_BOX, fit: 'inside', withoutEnlargement: true }).webp(THUMB_WEBP).toBuffer({ resolveWithObject: true });
        mkdirSync(path.dirname(at(thumbFile)), { recursive: true });
        writeFileSync(at(thumbFile), thumb.data);
        entry.thumb = { file: thumbFile, width: thumb.info.width, height: thumb.info.height };
        thumbsMade += 1;
    }
    if (lossless) {
        const before = await sharp(bytes).metadata();
        const output = await sharp(bytes).webp(PHOTO_WEBP).toBuffer({ resolveWithObject: true });
        if (output.info.width !== before.width || output.info.height !== before.height) throw new Error(`${file}: 크기가 달라졌습니다`);
        if (Boolean(before.hasAlpha) !== (output.info.channels === 4)) throw new Error(`${file}: 투명도 채널이 달라졌습니다`);
        if (output.data.length < bytes.length) {
            writeFileSync(at(file), output.data);
            bytes = output.data; entry.modification = REENCODED; reencoded += 1;
        }
    }
    sizes.gearAfter += bytes.length;
    sizes.thumbs += statSync(at(thumbFile)).size;
}
// 목록에 없는 파일이 남아 있지 않은지.
const listed = new Set(Object.values(index.images).flatMap((entry) => [entry.file, entry.thumb?.file]));
for (const [folder, names] of [[GEAR_DIR, readdirSync(at(GEAR_DIR))], [THUMB_DIR, existsSync(at(THUMB_DIR)) ? readdirSync(at(THUMB_DIR)) : []]]) {
    for (const name of names) {
        if (!name.endsWith('.webp') || listed.has(`${folder}/${name}`)) continue;
        if (folder === THUMB_DIR && !verify) { rmSync(at(`${folder}/${name}`)); done.push(`지움: ${folder}/${name} (목록에 없는 작은 사본)`); }
        else problems.push(`${folder}/${name}: ${GEAR_INDEX} 에 없는 파일입니다`);
    }
}
if (!verify) {
    // scripts/gear/fetch-wiki-images.mjs 와 같은 모양(한 줄 + 줄바꿈)으로 쓴다. 작업 폴더의 줄바꿈(CRLF/LF)은 그대로 둔다.
    const eol = indexText.endsWith('\r\n') ? '\r\n' : '\n';
    const next = `${JSON.stringify(index)}${eol}`;
    if (next !== indexText) writeFileSync(at(GEAR_INDEX), next);
}

// ── 2) 스트리머 사진: 확장자와 실제 형식 맞추기 ────────────────────────────
for (const name of readdirSync(at(STREAMER_DIR))) {
    const file = `${STREAMER_DIR}/${name}`;
    const bytes = readFileSync(at(file));
    sizes.streamersBefore += bytes.length;
    const actual = formatOf(bytes), claimed = EXTENSION_FORMAT[path.extname(name).toLowerCase()];
    if (actual === claimed) { sizes.streamersAfter += bytes.length; continue; }
    if (verify) { problems.push(`${file}: 확장자는 ${claimed || '알 수 없음'} 인데 실제 형식은 ${actual} 입니다. node scripts/optimize-images.mjs 를 실행하세요.`); continue; }
    const target = `${STREAMER_DIR}/${path.basename(name, path.extname(name))}.webp`;
    if (existsSync(at(target))) throw new Error(`${target} 이 이미 있습니다`);
    const output = await sharp(bytes).webp(PHOTO_WEBP).toBuffer();
    writeFileSync(at(target), output);
    rmSync(at(file));
    sizes.streamersAfter += output.length;
    done.push(`바꿈: ${file} (${actual}, ${bytes.length} bytes) -> ${target} (${output.length} bytes). 이 주소를 적은 곳을 고치세요.`);
}

// ── 2-1) 화면에 보이는 크기에 맞춘 사본 (저장소에 이미 있는 그림에서 만든다) ──
//  · 로고: 원본은 1000×1000 인데 메뉴 32px · 바닥글 40px · 첫 화면 112px 로 보인다. 384px 사본이면 화면 배율 3 까지 넉넉하다.
//  · 첫 화면 카드 사진: 휴대폰(카드 폭 약 350~400 CSS px, 화면 배율 3)은 800px 로는 모자라 1600px 를 받았다. 그 사이 1200px 사본을 둔다.
// 사본이 이미 있고 크기가 맞으면 다시 만들지 않는다(다시 압축하면 파일만 달라진다).
const SIZED_COPIES = [
    { from: 'assets/images/VOLT_logo.webp', to: 'assets/images/VOLT_logo-384.webp', width: 384, webp: { quality: 90, alphaQuality: 100, effort: 6 } },
    ...['hercules-fleet', 'hercules-cargo', 'starlancer-crew'].map((name) => (
        { from: `assets/images/landing/${name}-1600.webp`, to: `assets/images/landing/${name}-1200.webp`, width: 1200, webp: { quality: 80, effort: 6 } })),
];
const sized = { made: 0, bytes: 0 };
for (const copy of SIZED_COPIES) {
    if (!existsSync(at(copy.from))) { problems.push(`${copy.from} 이 없습니다 (${copy.to} 의 원본)`); continue; }
    const meta = existsSync(at(copy.to)) ? await sharp(readFileSync(at(copy.to))).metadata() : null;
    if (meta && meta.format === 'webp' && meta.width === copy.width) { sized.bytes += statSync(at(copy.to)).size; continue; }
    if (verify) { problems.push(`${copy.to}: ${copy.width}px WebP 사본이 없거나 크기가 다릅니다. node scripts/optimize-images.mjs 를 실행하세요.`); continue; }
    const output = await sharp(readFileSync(at(copy.from))).resize({ width: copy.width, withoutEnlargement: true }).webp(copy.webp).toBuffer();
    writeFileSync(at(copy.to), output);
    sized.made += 1; sized.bytes += output.length;
    done.push(`만듦: ${copy.to} (${output.length} bytes, 원본 ${copy.from} ${statSync(at(copy.from)).size} bytes)`);
}

// ── 3) assets/images 전체: 확장자와 실제 형식이 같은지 (검사만) ─────────────
function walk(folder) {
    return readdirSync(at(folder), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${folder}/${entry.name}`) : [`${folder}/${entry.name}`]));
}
let checked = 0;
for (const file of walk('assets/images')) {
    const claimed = EXTENSION_FORMAT[path.extname(file).toLowerCase()];
    if (!claimed) continue;
    checked += 1;
    const handle = readFileSync(at(file)).subarray(0, 16);
    if (formatOf(handle) !== claimed) problems.push(`${file}: 확장자는 ${claimed} 인데 실제 형식은 ${formatOf(handle)} 입니다`);
}

for (const line of done) console.log(line);
if (problems.length > 0) {
    console.error(`그림 문제 ${problems.length}건:`);
    for (const problem of problems.slice(0, 40)) console.error(` - ${problem}`);
    if (problems.length > 40) console.error(` - … 외 ${problems.length - 40}건`);
    process.exit(1);
}
const count = Object.keys(index.images).length;
if (verify) console.log(`images verified: ${count} gear photos (${sizes.gearAfter} bytes, no lossless WebP) + ${count} list thumbnails (${sizes.thumbs} bytes, <= ${THUMB_BOX}px), ${checked} files under assets/images match their extension`);
else console.log(`images optimized: gear photos ${sizes.gearBefore} -> ${sizes.gearAfter} bytes (${reencoded} re-encoded), list thumbnails ${sizes.thumbs} bytes (${thumbsMade} new), streamers ${sizes.streamersBefore} -> ${sizes.streamersAfter} bytes`);
