import test from 'node:test';
import assert from 'node:assert/strict';
import resize from '../../admin/image-resize.js';

// 관리 화면이 사진을 올리기 전에 줄일 크기를 정하는 계산(admin/image-resize.js).

test('fitWithin: 긴 쪽을 한도에 맞추고 비율을 지킨다', () => {
  // 라이브에 올라가 있던 운영진 사진 두 장의 크기.
  assert.deepEqual(resize.fitWithin(1122, 1402, 512), { width: 410, height: 512, resized: true });
  assert.deepEqual(resize.fitWithin(1254, 1254, 512), { width: 512, height: 512, resized: true });
  assert.deepEqual(resize.fitWithin(3840, 2160, 2000), { width: 2000, height: 1125, resized: true });
  assert.deepEqual(resize.fitWithin(1080, 1920, 2000), { width: 1080, height: 1920, resized: false });
});

test('fitWithin: 작은 사진은 키우지 않는다', () => {
  assert.deepEqual(resize.fitWithin(300, 200, 512), { width: 300, height: 200, resized: false });
  assert.deepEqual(resize.fitWithin(512, 512, 512), { width: 512, height: 512, resized: false });
  assert.deepEqual(resize.fitWithin(1, 1, 2000), { width: 1, height: 1, resized: false });
});

test('fitWithin: 아주 길쭉한 사진도 한 변이 0이 되지 않고, 결과는 한도를 넘지 않는다', () => {
  assert.deepEqual(resize.fitWithin(10000, 3, 512), { width: 512, height: 1, resized: true });
  for (const [width, height] of [[513, 512], [1999, 2001], [4096, 4095], [7, 9001]]) {
    for (const limit of [512, 2000]) {
      const fitted = resize.fitWithin(width, height, limit);
      assert.ok(fitted.width <= Math.max(limit, 1) && fitted.height <= Math.max(limit, 1), `${width}x${height} @${limit}`);
      assert.ok(fitted.width >= 1 && fitted.height >= 1);
      assert.ok(fitted.width <= width && fitted.height <= height);
    }
  }
});

test('fitWithin: 크기를 알 수 없으면 null(원본을 그대로 올린다)', () => {
  assert.equal(resize.fitWithin(0, 100, 512), null);
  assert.equal(resize.fitWithin(100, Number.NaN, 512), null);
  assert.equal(resize.fitWithin(100, 100, 0), null);
  assert.equal(resize.fitWithin(undefined, undefined, 512), null);
});

test('maxEdgeFor: 작은 칸 사진은 512, 갤러리 사진은 2000, 모르는 쓰임새는 큰 쪽', () => {
  assert.equal(resize.maxEdgeFor('avatar'), 512);
  assert.equal(resize.maxEdgeFor('photo'), 2000);
  assert.equal(resize.maxEdgeFor('unknown'), 2000);
  assert.equal(resize.maxEdgeFor(undefined), 2000);
  assert.equal(resize.WEBP_QUALITY, 0.85);
});

test('shouldKeepOriginal: WebP 가 아니거나 작아지지 않으면 원본을 쓴다', () => {
  assert.equal(resize.shouldKeepOriginal(1000, { type: 'image/webp', size: 400 }), false);
  assert.equal(resize.shouldKeepOriginal(1000, { type: 'image/webp', size: 1000 }), true);
  assert.equal(resize.shouldKeepOriginal(1000, { type: 'image/webp', size: 1400 }), true);
  assert.equal(resize.shouldKeepOriginal(1000, { type: 'image/png', size: 400 }), true);
  assert.equal(resize.shouldKeepOriginal(1000, { type: 'image/webp', size: 0 }), true);
  assert.equal(resize.shouldKeepOriginal(1000, null), true);
});

test('isAnimatedWebp: 움직이는 WebP 만 가려낸다', () => {
  const header = (chunk, flags) => {
    const bytes = new Uint8Array(32);
    bytes.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
    bytes.set([...'WEBP'].map((c) => c.charCodeAt(0)), 8);
    bytes.set([...chunk].map((c) => c.charCodeAt(0)), 12);
    bytes[20] = flags;
    return bytes;
  };
  assert.equal(resize.isAnimatedWebp(header('VP8X', 0x02)), true);
  assert.equal(resize.isAnimatedWebp(header('VP8X', 0x12)), true);
  assert.equal(resize.isAnimatedWebp(header('VP8X', 0x10)), false); // 투명도만 있는 한 장짜리
  assert.equal(resize.isAnimatedWebp(header('VP8 ', 0x02)), false);
  assert.equal(resize.isAnimatedWebp(header('VP8L', 0xff)), false);
  assert.equal(resize.isAnimatedWebp(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false);
  assert.equal(resize.isAnimatedWebp(null), false);
});

test('isAnimatedPng: 그림 자료(IDAT) 앞에 acTL 조각이 있는 PNG 만 가려낸다', () => {
  const chunk = (type, length) => {
    const bytes = new Uint8Array(12 + length);
    new DataView(bytes.buffer).setUint32(0, length);
    bytes.set([...type].map((c) => c.charCodeAt(0)), 4);
    return bytes;
  };
  const png = (...chunks) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunks.flatMap((part) => [...part])]);
  assert.equal(resize.isAnimatedPng(png(chunk('IHDR', 13), chunk('acTL', 8), chunk('IDAT', 20), chunk('IEND', 0))), true);
  assert.equal(resize.isAnimatedPng(png(chunk('IHDR', 13), chunk('iCCP', 300), chunk('acTL', 8), chunk('IDAT', 20))), true);
  assert.equal(resize.isAnimatedPng(png(chunk('IHDR', 13), chunk('IDAT', 20), chunk('IEND', 0))), false);
  assert.equal(resize.isAnimatedPng(png(chunk('IHDR', 13), chunk('pHYs', 9), chunk('IDAT', 20))), false);
  // IDAT 뒤에 나오는 acTL 은 규격상 무시된다(한 장짜리).
  assert.equal(resize.isAnimatedPng(png(chunk('IHDR', 13), chunk('IDAT', 20), chunk('acTL', 8))), false);
  // 받은 앞부분이 IDAT 전에 끝나면 판단할 수 없다: 원본을 지키는 쪽으로 본다.
  assert.equal(resize.isAnimatedPng(png(chunk('IHDR', 13), chunk('iCCP', 300)).subarray(0, 60)), true);
  // PNG 가 아니면 해당 없음.
  assert.equal(resize.isAnimatedPng(Uint8Array.from([...'RIFF0000WEBPVP8X0000'].map((c) => c.charCodeAt(0)))), false);
  assert.equal(resize.isAnimatedPng(new Uint8Array(4)), false);
  assert.equal(resize.isAnimatedPng(null), false);
});

test('isAlreadySmall: 줄일 필요가 없고 200KB 이하인 파일은 다시 만들지 않는다', () => {
  assert.equal(resize.KEEP_SMALL_BYTES, 200 * 1024);
  assert.equal(resize.isAlreadySmall({ width: 400, height: 400, resized: false }, 11 * 1024), true);
  assert.equal(resize.isAlreadySmall({ width: 512, height: 512, resized: false }, 200 * 1024), true);
  // 한도 안이어도 무거운 파일은 형식을 바꿔 줄인다.
  assert.equal(resize.isAlreadySmall({ width: 512, height: 512, resized: false }, 200 * 1024 + 1), false);
  // 줄여야 하는 사진은 용량이 작아도 줄인다.
  assert.equal(resize.isAlreadySmall({ width: 512, height: 256, resized: true }, 50 * 1024), false);
  assert.equal(resize.isAlreadySmall(null, 10), false);
  assert.equal(resize.isAlreadySmall({ width: 1, height: 1, resized: false }, Number.NaN), false);
});

test('probeMatches: canvas 가 칠한 색을 그대로 돌려줄 때만 믿는다', () => {
  const fill = (rgba, count = 4) => Uint8ClampedArray.from(Array.from({ length: count }, () => rgba).flat());
  const [red, green, blue, alpha] = resize.PROBE_COLOR;
  assert.equal(resize.probeMatches(fill([red, green, blue, alpha])), true);
  // 손실 압축으로 생기는 작은 차이는 허용한다.
  assert.equal(resize.probeMatches(fill([red - 4, green + 5, blue + 3, alpha])), true);
  // 빈(흰 · 투명) 그림, 흐트러진 그림은 믿지 않는다.
  assert.equal(resize.probeMatches(fill([255, 255, 255, 255])), false);
  assert.equal(resize.probeMatches(fill([0, 0, 0, 0])), false);
  assert.equal(resize.probeMatches(Uint8ClampedArray.from([red, green, blue, alpha, red, green + 40, blue, alpha])), false);
  assert.equal(resize.probeMatches(new Uint8ClampedArray(0)), false);
  assert.equal(resize.probeMatches(null), false);
});

test('formatBytes · describeChange: 관리자에게 보여 줄 전후 용량', () => {
  assert.equal(resize.formatBytes(512), '512B');
  assert.equal(resize.formatBytes(48 * 1024), '48KB');
  assert.equal(resize.formatBytes(2.46 * 1024 * 1024), '2.46MB');
  assert.equal(resize.formatBytes(-1), '');
  assert.equal(resize.formatBytes(undefined), '');
  assert.equal(resize.describeChange({ changed: false, originalSize: 10, size: 10 }), '');
  assert.equal(resize.describeChange(null), '');
  assert.equal(
    resize.describeChange({ changed: true, originalSize: 2.46 * 1024 * 1024, size: 41 * 1024, originalWidth: 1122, originalHeight: 1402, width: 410, height: 512 }),
    '2.46MB → 41KB · 1122×1402 → 410×512'
  );
  // 크기는 그대로이고 형식만 바뀐 경우에는 용량만 적는다.
  assert.equal(
    resize.describeChange({ changed: true, originalSize: 300 * 1024, size: 20 * 1024, originalWidth: 300, originalHeight: 200, width: 300, height: 200 }),
    '300KB → 20KB'
  );
});
