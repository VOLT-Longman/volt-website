const { test, expect } = require('@playwright/test');
const { mockAdminShipSource } = require('./helpers');

// 관리 화면 사진 올리기: 서버는 받은 파일을 그대로 저장하므로, 올리기 전에 브라우저에서 줄이고 WebP 로 다시 만든다.
// (2026-12-23 점검: 80~96px 로 보이는 운영진 사진이 2.5MB PNG 로 올라가 있었다.)
test.beforeEach(async ({ page }) => {
    await mockAdminShipSource(page);
    await page.route('**/api/admin/session', (route) => route.fulfill({ json: { authenticated: true } }));
    await page.route('**/api/admin/notices{,?*}', (route) => route.fulfill({ json: { items: [] } }));
});

// 무늬가 섞여 PNG 로는 큰 파일이 되는 그림을 브라우저에서 만든다.
async function makeLargePng(page, width, height) {
    const base64 = await page.evaluate(([w, h]) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const context = canvas.getContext('2d');
        const image = context.createImageData(w, h);
        let seed = 12345;
        for (let index = 0; index < image.data.length; index += 4) {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            const x = (index / 4) % w;
            const noise = seed % 48;
            image.data[index] = (x / w) * 200 + noise;
            image.data[index + 1] = 90 + noise;
            image.data[index + 2] = 160 - noise;
            image.data[index + 3] = 255;
        }
        context.putImageData(image, 0, 0);
        return canvas.toDataURL('image/png').split(',')[1];
    }, [width, height]);
    return Buffer.from(base64, 'base64');
}

// multipart 요청 본문에서 파일 칸의 머리글과 바이트를 꺼낸다.
function uploadedFile(request) {
    const body = request.postDataBuffer();
    const boundary = body.subarray(0, body.indexOf('\r\n'));
    const headEnd = body.indexOf('\r\n\r\n');
    const bytes = body.subarray(headEnd + 4, body.lastIndexOf(boundary) - 2);
    return { head: body.subarray(0, headEnd).toString('utf8'), bytes };
}

const isWebp = (bytes) => bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
const isPng = (bytes) => bytes.subarray(1, 4).toString('latin1') === 'PNG';

async function imageSize(page, bytes, type) {
    return page.evaluate(async ([base64, mime]) => {
        const blob = await (await fetch(`data:${mime};base64,${base64}`)).blob();
        const bitmap = await createImageBitmap(blob);
        return { width: bitmap.width, height: bitmap.height };
    }, [bytes.toString('base64'), type]);
}

function captureUploads(page) {
    const uploads = [];
    return page.route('**/api/admin/upload', (route) => {
        if (route.request().method() === 'DELETE') return route.fulfill({ json: { ok: true, deleted: true } });
        uploads.push(uploadedFile(route.request()));
        return route.fulfill({ json: { key: `gallery/upload-${uploads.length}.webp`, imageUrl: `https://images.example/upload-${uploads.length}.webp` } });
    }).then(() => uploads);
}

test('운영진 사진: 큰 PNG 를 긴 쪽 512px WebP 로 줄여 올리고, 줄인 용량을 보여 준다', async ({ page }) => {
    await page.route('**/api/admin/leadership{,?*}', (route) => route.fulfill({ json: { items: [] } }));
    const uploads = await captureUploads(page);
    await page.goto('/admin/');
    await page.locator('[data-tab="leadership"]').click();
    const png = await makeLargePng(page, 1122, 1402);
    expect(png.length).toBeGreaterThan(1024 * 1024);
    await page.locator('[data-image-upload="avatarUrl"]').setInputFiles({ name: 'staff.png', mimeType: 'image/png', buffer: png });
    await expect(page.locator('[data-image-url="avatarUrl"]')).toHaveValue('https://images.example/upload-1.webp');
    expect(uploads).toHaveLength(1);
    const [upload] = uploads;
    expect(upload.head).toContain('filename="staff.webp"');
    expect(upload.head).toContain('Content-Type: image/webp');
    expect(isWebp(upload.bytes)).toBe(true);
    // 원본의 10분의 1 아래로 줄어든다.
    expect(upload.bytes.length).toBeLessThan(png.length / 10);
    expect(await imageSize(page, upload.bytes, 'image/webp')).toEqual({ width: 410, height: 512 });
    const status = page.locator('[data-image-status="avatarUrl"]');
    await expect(status).toContainText('업로드 완료 · 올리기 전에 줄였습니다');
    await expect(status).toContainText('1122×1402 → 410×512');
    await expect(status).toContainText(/\d+(\.\d+)?MB → \d+KB/);
});

test('작은 사진은 키우지 않고, 다시 만든 파일이 더 크면 원본을 그대로 올린다', async ({ page }) => {
    await page.route('**/api/admin/leadership{,?*}', (route) => route.fulfill({ json: { items: [] } }));
    const uploads = await captureUploads(page);
    await page.goto('/admin/');
    await page.locator('[data-tab="leadership"]').click();
    // 1×1 PNG(70바이트): WebP 로 바꿔도 작아지지 않는다.
    const tiny = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/RZkAAAAASUVORK5CYII=', 'base64');
    await page.locator('[data-image-upload="avatarUrl"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: tiny });
    await expect(page.locator('[data-image-status="avatarUrl"]')).toContainText('업로드 완료 · 원본 그대로 올렸습니다');
    expect(uploads[0].head).toContain('filename="dot.png"');
    expect(uploads[0].bytes.equals(tiny)).toBe(true);

    // 한도 안이지만 용량이 큰 사진(512×512, 200KB 초과): 크기는 그대로 두고 형식만 바꾼다.
    const heavy = await makeLargePng(page, 512, 512);
    expect(heavy.length).toBeGreaterThan(200 * 1024);
    await page.locator('[data-image-upload="avatarUrl"]').setInputFiles({ name: 'heavy.png', mimeType: 'image/png', buffer: heavy });
    await expect.poll(() => uploads.length).toBe(2);
    expect(isWebp(uploads[1].bytes)).toBe(true);
    expect(await imageSize(page, uploads[1].bytes, 'image/webp')).toEqual({ width: 512, height: 512 });
});

test('줄일 필요가 없는 작은 로고(PNG)는 다시 만들지 않고 원본 그대로 올린다: 색이 바뀌지 않는다', async ({ page }) => {
    await page.route('**/api/admin/leadership{,?*}', (route) => route.fulfill({ json: { items: [] } }));
    const uploads = await captureUploads(page);
    await page.goto('/admin/');
    await page.locator('[data-tab="leadership"]').click();
    // 단색 바탕(#112233)에 글자 모양이 있는 400×400 로고: 손실 압축으로 다시 만들면 바탕색이 조금씩 달라진다.
    const logo = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 400;
        const context = canvas.getContext('2d');
        context.fillStyle = '#112233';
        context.fillRect(0, 0, 400, 400);
        context.fillStyle = '#ffcc00';
        context.fillRect(120, 150, 160, 100);
        return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    expect(logo.length).toBeLessThan(200 * 1024);
    await page.locator('[data-image-upload="avatarUrl"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
    await expect(page.locator('[data-image-status="avatarUrl"]')).toContainText('업로드 완료 · 원본 그대로 올렸습니다');
    expect(uploads).toHaveLength(1);
    expect(uploads[0].head).toContain('filename="logo.png"');
    expect(uploads[0].bytes.equals(logo)).toBe(true);
});

test('움직이는 PNG 는 첫 장면만 남지 않게 원본 그대로 올린다', async ({ page }) => {
    await page.route('**/api/admin/leadership{,?*}', (route) => route.fulfill({ json: { items: [] } }));
    const uploads = await captureUploads(page);
    await page.goto('/admin/');
    await page.locator('[data-tab="leadership"]').click();
    const png = await makeLargePng(page, 900, 900);
    // IHDR(서명 8 + 조각 25바이트) 바로 뒤에 acTL 조각을 넣으면 움직이는 PNG 로 읽힌다.
    const actl = Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from('acTL', 'latin1'), Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]), Buffer.alloc(4)]);
    const animated = Buffer.concat([png.subarray(0, 33), actl, png.subarray(33)]);
    await page.locator('[data-image-upload="avatarUrl"]').setInputFiles({ name: 'moving.png', mimeType: 'image/png', buffer: animated });
    await expect(page.locator('[data-image-status="avatarUrl"]')).toContainText('원본 그대로 올렸습니다');
    expect(uploads[0].head).toContain('filename="moving.png"');
    expect(uploads[0].bytes.equals(animated)).toBe(true);
});

test('canvas 읽기를 막는 브라우저(빈 그림을 돌려줌)에서는 원본 파일을 그대로 올린다', async ({ page }) => {
    // 지문 방지 설정 · 확장 프로그램은 오류 없이 빈(흰) 그림을 WebP 로 돌려준다.
    await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function toBlob(callback, type, quality) {
            const blank = document.createElement('canvas');
            blank.width = this.width;
            blank.height = this.height;
            const context = blank.getContext('2d');
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, blank.width, blank.height);
            return original.call(blank, callback, type, quality);
        };
    });
    await page.route('**/api/admin/leadership{,?*}', (route) => route.fulfill({ json: { items: [] } }));
    const uploads = await captureUploads(page);
    await page.goto('/admin/');
    await page.locator('[data-tab="leadership"]').click();
    const png = await makeLargePng(page, 900, 900);
    await page.locator('[data-image-upload="avatarUrl"]').setInputFiles({ name: 'staff.png', mimeType: 'image/png', buffer: png });
    await expect(page.locator('[data-image-status="avatarUrl"]')).toContainText('원본 그대로 올렸습니다');
    expect(uploads[0].head).toContain('filename="staff.png"');
    expect(uploads[0].bytes.equals(png)).toBe(true);
});

test('브라우저가 WebP 를 만들지 못하면 원본 파일을 그대로 올린다', async ({ page }) => {
    // WebP 인코딩이 없는 브라우저는 toBlob 이 PNG 를 돌려준다.
    await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function toBlob(callback) { return original.call(this, callback, 'image/png'); };
    });
    await page.route('**/api/admin/leadership{,?*}', (route) => route.fulfill({ json: { items: [] } }));
    const uploads = await captureUploads(page);
    await page.goto('/admin/');
    await page.locator('[data-tab="leadership"]').click();
    const png = await makeLargePng(page, 900, 900);
    await page.locator('[data-image-upload="avatarUrl"]').setInputFiles({ name: 'staff.png', mimeType: 'image/png', buffer: png });
    await expect(page.locator('[data-image-status="avatarUrl"]')).toContainText('원본 그대로 올렸습니다');
    expect(uploads[0].head).toContain('filename="staff.png"');
    expect(isPng(uploads[0].bytes)).toBe(true);
    expect(uploads[0].bytes.equals(png)).toBe(true);
});

test('갤러리 사진: 원본은 긴 쪽 2000px WebP 로, 목록용은 640px 로 올린다', async ({ page }) => {
    const items = [];
    await page.route('**/api/admin/gallery{,?*}', (route) => {
        if (route.request().method() !== 'POST') return route.fulfill({ json: { items } });
        const body = route.request().postDataJSON();
        items.push({ id: 'g1', ...body, src: body.imageUrl, thumb: body.thumbUrl, updatedAt: '2026-12-23T00:00:00.000Z' });
        return route.fulfill({ json: { item: items[0] } });
    });
    const uploads = await captureUploads(page);
    await page.goto('/admin/');
    await page.locator('[data-tab="gallery"]').click();
    await expect(page.locator('.gallery-upload-panel')).toContainText('긴 쪽 2000px 이하 WebP로 줄여 저장합니다');
    const png = await makeLargePng(page, 3000, 1500);
    await page.locator('#upload-file').setInputFiles({ name: 'operation.png', mimeType: 'image/png', buffer: png });
    await page.locator('#cms-form [name="title"]').fill('작전 사진');
    await page.locator('button[type="submit"][form="cms-form"]').click();
    await expect(page.locator('#form-message')).toContainText('성공 1건, 실패 0건');
    await expect(page.locator('#form-message')).toContainText(/사진 용량: \d+(\.\d+)?MB → \d+(KB|\.\d+MB)\(올리기 전에 줄였습니다\)/);
    expect(uploads).toHaveLength(2);
    expect(uploads[0].head).toContain('filename="operation.webp"');
    expect(isWebp(uploads[0].bytes)).toBe(true);
    expect(uploads[0].bytes.length).toBeLessThan(png.length / 4);
    expect(await imageSize(page, uploads[0].bytes, 'image/webp')).toEqual({ width: 2000, height: 1000 });
    expect(uploads[1].head).toContain('filename="operation-thumb.webp"');
    expect(await imageSize(page, uploads[1].bytes, 'image/webp')).toEqual({ width: 640, height: 320 });
    expect(items[0].imageUrl).toBe('https://images.example/upload-1.webp');
    expect(items[0].thumbUrl).toBe('https://images.example/upload-2.webp');
});
