const { typeKorean } = require('./korean-input');
const { test, expect } = require('@playwright/test');

async function setup(page) {
  await page.route('**/api/admin/session', (route) => route.fulfill({ json: { authenticated: true } }));
  await page.route('**/api/admin/notices{,?*}', (route) => {
    const url = new URL(route.request().url());
    const pageNumber = Number(url.searchParams.get('page') || 1);
    const query = url.searchParams.get('q');
    return route.fulfill({ json: { items: [{ id: `n${pageNumber}`, title: query || `공지 ${pageNumber}`, content: '본문', updatedAt: 'v1' }], pagination: { page: pageNumber, pages: 3, total: 43 } } });
  });
  await page.goto('/admin/');
  await expect(page.locator('#item-list [data-id="n1"]')).toBeVisible();
}

test('CMS 페이지 이동과 검색은 편집 중인 내용을 유지한다', async ({ page }) => {
  await setup(page);
  await expect(page.locator('#list-prev')).toBeDisabled();
  await expect(page.locator('#list-page')).toHaveText('1 / 3 페이지 · 43건');
  await page.locator('#item-list [data-id="n1"]').click();
  await page.locator('#cms-form [name="title"]').fill('작성 중인 내용');
  await page.locator('#list-next').click();
  await expect(page.locator('#item-list [data-id="n2"]')).toBeVisible();
  await expect(page.locator('#list-page')).toHaveText('2 / 3 페이지 · 43건');
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('작성 중인 내용');
  await expect(page.locator('#form-title')).toHaveText('공지 수정');
  await typeKorean(page, '#cms-search');
  await page.locator('#cms-search').fill('검색어');
  await expect(page.locator('#item-list')).toContainText('검색어');
  await expect(page.locator('#cms-search')).toBeFocused();
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('작성 중인 내용');
});

test('복구 충돌은 작성 내용을 유지하고 서버 오류를 표시한다', async ({ page }) => {
  await setup(page);
  let restoreBody;
  await page.route('**/api/admin/history{,?*}', (route) => {
    if (route.request().method() === 'POST') {
      restoreBody = route.request().postDataJSON();
      return route.fulfill({ status: 409, json: { error: '다른 관리자가 먼저 저장했습니다.' } });
    }
    return route.fulfill({ json: { items: [{ id: 1, itemId: 'n1', action: 'update', createdAt: '2026-10-04T00:00:00Z', currentUpdatedAt: 'v1', before: { title: '<script>이전 제목</script>' }, after: { title: '최신 제목' } }], next: null } });
  });
  await page.locator('#item-list [data-id="n1"]').click();
  await page.locator('#cms-form [name="title"]').fill('내 수정');
  await page.locator('#history-panel > summary').click();
  await page.locator('#history-load').click();
  await page.locator('.history-entry > summary').click();
  await expect(page.locator('.history-preview').first()).toContainText('<script>이전 제목</script>');
  await expect(page.locator('.history-preview script')).toHaveCount(0);
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '변경 전 내용으로 복구' }).click();
  await expect(page.locator('#form-message')).toContainText('다른 관리자가');
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('내 수정');
  expect(restoreBody.expectedUpdatedAt).toBe('v1');
});

test('이미지 삭제는 선택한 후보만 보내고 보호된 파일 결과를 알린다', async ({ page }) => {
  await setup(page);
  let selected;
  await page.route('**/api/admin/maintenance{,?*}', (route) => {
    if (route.request().method() === 'POST') {
      selected = route.request().postDataJSON().keys;
      return route.fulfill({ json: { results: [{ key: 'candidate-1', deleted: false }] } });
    }
    return route.fulfill({ json: { candidates: [{ key: 'candidate-1', size: 5000 }, { key: 'candidate-2', size: 5000 }], orphanRsvps: 2, storageAvailable: true } });
  });
  await page.locator('#workspace-tools').click();
  await page.locator('#maintenance-panel > summary').click();
  await page.locator('#maintenance-scan').click();
  await expect(page.locator('#upload-candidates input')).toHaveCount(2);
  await page.locator('#upload-candidates input').first().check();
  page.on('dialog', (dialog) => dialog.accept());
  await page.locator('#maintenance-delete').click();
  await expect(page.locator('#maintenance-result')).toContainText('파일 0개를 삭제');
  expect(selected).toEqual(['candidate-1']);
});

async function enforceThumbnailCsp(page) {
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "default-src 'self'; img-src 'self' data: https:; script-src 'self'; style-src 'self'; connect-src 'self'" } });
  });
}

for (const conflict of [false, true]) {
test(`기존 이미지 최적화는 CSP 아래 원본을 보존하고 ${conflict ? '충돌한 썸네일을 정리한다' : '640px WebP 썸네일을 저장한다'}`, async ({ page }) => {
  await enforceThumbnailCsp(page);
  await setup(page);
  const src = 'https://cdn.volt.ceo/gallery/original.png';
  await page.route('**/api/admin/gallery{,?*}', (route) => route.fulfill({ json: { items: [{ id: 'g1', title: '기존 사진', src, thumb: src, updatedAt: 'v1', published: true }] } }));
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, 1280, 720);
    gradient.addColorStop(0, '#13214b');
    gradient.addColorStop(1, '#b85a69');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 1280, 720);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.route('**/api/admin/image-source?*', (route) => route.fulfill({ body: Buffer.from(base64, 'base64'), contentType: 'image/png' }));
  let savedBody;
  let cleaned;
  let uploadBody;
  await page.route('**/api/admin/upload', (route) => {
    if (route.request().method() === 'DELETE') { cleaned = route.request().postDataJSON().key; return route.fulfill({ json: { deleted: true } }); }
    uploadBody = route.request().postDataBuffer();
    return route.fulfill({ json: { key: 'gallery/thumb.webp', imageUrl: 'https://cdn.volt.ceo/gallery/thumb.webp' } });
  });
  await page.route('**/api/admin/gallery/g1', (route) => {
    savedBody = route.request().postDataJSON();
    return conflict
      ? route.fulfill({ status: 409, json: { error: '다른 관리자가 먼저 저장했습니다.' } })
      : route.fulfill({ json: { item: { id: 'g1' } } });
  });
  await page.locator('#workspace-tools').click();
  await page.locator('#maintenance-panel > summary').click();
  page.on('dialog', (dialog) => dialog.accept());
  await page.locator('#gallery-optimize').click();
  await expect(page.locator('#maintenance-result')).toContainText(conflict ? '오류 1건' : '최적화 1건');
  expect(savedBody.imageUrl).toBe(src);
  expect(savedBody.thumbUrl).toContain('thumb.webp');
  expect(savedBody.expectedUpdatedAt).toBe('v1');
  expect(cleaned).toBe(conflict ? 'gallery/thumb.webp' : undefined);
  const start = uploadBody.indexOf(Buffer.from('RIFF'));
  const webp = uploadBody.subarray(start, start + uploadBody.readUInt32LE(start + 4) + 8);
  expect(webp.subarray(8, 12).toString()).toBe('WEBP');
  expect(webp.length).toBeLessThan(Buffer.from(base64, 'base64').length);
  const dimensions = await page.evaluate(async (bytes) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/webp' }));
    const result = [image.width, image.height];
    image.close();
    return result;
  }, Array.from(webp));
  expect(dimensions).toEqual([640, 360]);
});
}

test('디코딩 실패는 크기 유지로 오인하지 않고 원본과 저장 내용을 보존한다', async ({ page }) => {
  await enforceThumbnailCsp(page);
  await setup(page);
  const src = 'https://cdn.volt.ceo/gallery/broken.png';
  await page.route('**/api/admin/gallery{,?*}', (route) => route.fulfill({ json: { items: [{ id: 'g1', src, thumb: src, updatedAt: 'v1' }] } }));
  await page.route('**/api/admin/image-source?*', (route) => route.fulfill({ body: 'not an image', contentType: 'image/png' }));
  let writes = 0;
  await page.route('**/api/admin/upload', (route) => { writes++; return route.fulfill({ status: 500 }); });
  await page.route('**/api/admin/gallery/g1', (route) => { writes++; return route.fulfill({ status: 500 }); });
  await page.locator('#workspace-tools').click();
  await page.locator('#maintenance-panel > summary').click();
  page.on('dialog', (dialog) => dialog.accept());
  await page.locator('#gallery-optimize').click();
  await expect(page.locator('#maintenance-result')).toContainText('크기 유지 0건, 오류 1건');
  expect(writes).toBe(0);
});

test('이 항목의 변경 이력은 itemId로 조회하고 전체 이력으로 되돌아갈 수 있다', async ({ page }) => {
  await setup(page);
  const requests = [];
  await page.route('**/api/admin/history{,?*}', (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push({ collection: params.get('collection'), itemId: params.get('itemId') });
    return route.fulfill({ json: { items: params.get('itemId') ? [{ id: 7, itemId: 'n1', action: 'update', createdAt: '2026-10-04T00:00:00Z', currentUpdatedAt: 'v1', before: { title: '옛 제목' }, after: { title: '공지 1' } }] : [], next: null } });
  });
  // 새 글을 쓰는 중에는 버튼이 없고, 저장된 항목을 열면 나타난다.
  await expect(page.locator('#item-history-button')).toBeHidden();
  await page.locator('#item-list [data-id="n1"]').click();
  await page.locator('#item-history-button').click();
  await expect(page.locator('#history-panel')).toHaveAttribute('open', '');
  await expect(page.locator('#history-scope')).toContainText('공지 1');
  await expect(page.locator('.history-entry')).toHaveCount(1);
  expect(requests).toEqual([{ collection: 'notices', itemId: 'n1' }]);
  await page.locator('#history-load').click();
  await expect(page.locator('#history-scope')).toBeHidden();
  await expect(page.locator('#history-result .list-state[data-state="empty"]')).toContainText('기록된 이력이 없습니다');
  expect(requests[1]).toEqual({ collection: 'notices', itemId: null });
  await page.locator('#new-button').click();
  await expect(page.locator('#item-history-button')).toBeHidden();
});

test('이력은 바뀐 항목을 맨 위에 표시하고, 조회 실패는 다시 시도할 수 있다', async ({ page }) => {
  await setup(page);
  let fail = true;
  await page.route('**/api/admin/history{,?*}', (route) => {
    if (fail) return route.fulfill({ status: 503, json: { error: '변경 이력 기능은 운영 DB에 0015 마이그레이션을 적용한 뒤 사용할 수 있습니다.' } });
    return route.fulfill({ json: { items: [{ id: 3, itemId: 'n1', action: 'update', createdAt: '2026-10-04T00:00:00Z', actor: JSON.stringify({ name: '관리자 A' }), currentUpdatedAt: 'v1', before: { content: '같은 본문', title: '옛 제목', published: 1, updated_at: 'v0' }, after: { content: '같은 본문', title: '새 제목', published: 1, updated_at: 'v1' } }], next: null } });
  });
  await page.locator('#history-panel > summary').click();
  await page.locator('#history-load').click();
  const error = page.locator('#history-result .list-state[data-state="error"]');
  await expect(error).toContainText('이력을 불러오지 못했습니다');
  await expect(error).not.toContainText('마이그레이션');
  fail = false;
  await error.getByRole('button', { name: '다시 시도' }).click();
  const entry = page.locator('.history-entry');
  await expect(entry.locator('> summary')).toContainText('수정');
  await expect(entry.locator('> summary')).toContainText('관리자 A');
  await expect(entry.locator('> summary')).toContainText('바뀐 곳: 제목');
  await entry.locator('> summary').click();
  await expect(entry.locator('.history-changes')).toHaveText('바뀐 항목: 제목');
  for (const [index, value] of [[0, '옛 제목'], [1, '새 제목']]) {
    const preview = entry.locator('.history-preview').nth(index);
    await expect(preview.locator('dt.is-changed')).toHaveCount(1);
    await expect(preview.locator('dt').first()).toContainText('제목');
    await expect(preview.locator('dt').first().locator('.diff-mark')).toHaveText('변경');
    await expect(preview.locator('dd').first()).toHaveText(value);
    await expect(preview.locator('dd.is-changed')).toHaveCount(1);
  }
});

test('정리 후보는 사진과 함께 보이고 전체 선택으로 한 번에 고를 수 있다', async ({ page }) => {
  await setup(page);
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://cdn.volt.ceo/**', (route) => route.fulfill({ body: pixel, contentType: 'image/png' }));
  let selected;
  await page.route('**/api/admin/maintenance{,?*}', (route) => {
    if (route.request().method() === 'POST') {
      selected = route.request().postDataJSON().keys;
      return route.fulfill({ json: { results: selected.map((key) => ({ key, deleted: true })) } });
    }
    return route.fulfill({ json: { candidates: [
      { key: 'gallery/1700000000000-a.webp', size: 5000, url: 'https://cdn.volt.ceo/gallery/1700000000000-a.webp' },
      { key: 'gallery/1700000000000-b.webp', size: 2 * 1024 * 1024, url: '' }
    ], orphanRsvps: 0, storageAvailable: true } });
  });
  await page.locator('#workspace-tools').click();
  await page.locator('#maintenance-panel > summary').click();
  await page.locator('#maintenance-scan').click();
  await expect(page.locator('#upload-candidates input')).toHaveCount(2);
  await expect(page.locator('#upload-candidates img')).toHaveAttribute('src', 'https://cdn.volt.ceo/gallery/1700000000000-a.webp');
  await expect(page.locator('#upload-candidates .thumb-empty')).toHaveText('미리보기 없음');
  await expect(page.locator('#upload-candidates')).toContainText('2.0 MB');
  await expect(page.locator('#maintenance-result')).toContainText('후보 2개');
  // 아무것도 고르지 않고 누르면 확인 창 없이 안내만 한다.
  await page.locator('#maintenance-delete').click();
  await expect(page.locator('#maintenance-result')).toContainText('먼저 골라');
  expect(selected).toBeUndefined();
  await page.locator('#upload-select-all').check();
  await expect(page.locator('#upload-candidates input:checked')).toHaveCount(2);
  await expect(page.locator('#upload-selected-count')).toHaveText('후보 2개 중 2개 선택');
  await page.locator('#upload-candidates input').first().uncheck();
  await expect(page.locator('#upload-select-all')).not.toBeChecked();
  await expect(page.locator('#upload-selected-count')).toHaveText('후보 2개 중 1개 선택');
  await page.locator('#upload-select-all').check();
  page.on('dialog', (dialog) => dialog.accept());
  await page.locator('#maintenance-delete').click();
  await expect(page.locator('#maintenance-result')).toContainText('파일 2개를 삭제');
  expect(selected).toEqual(['gallery/1700000000000-a.webp', 'gallery/1700000000000-b.webp']);
  await expect(page.locator('#upload-candidates input')).toHaveCount(0);
  await expect(page.locator('#upload-select-bar')).toBeHidden();
  await expect(page.locator('#maintenance-delete')).toBeHidden();
  await expect(page.locator('#toast-region .toast')).toContainText('파일 2개를 삭제');
});

test('정리 화면으로 옮겨도 작성 중인 내용은 남고, 저장하지 않았다는 안내가 보인다', async ({ page }) => {
  await setup(page);
  let dialogs = 0;
  page.on('dialog', (dialog) => { dialogs += 1; return dialog.dismiss(); });
  await page.locator('#workspace-tools').click();
  await expect(page.locator('#tools-unsaved-note')).toHaveCount(0);
  await page.locator('#workspace-content').click();
  await page.locator('#cms-form [name="title"]').fill('작성 중인 내용');
  await page.locator('#workspace-tools').click();
  await expect(page.locator('#tools-workspace')).toBeVisible();
  await expect(page.locator('#tools-unsaved-note')).toContainText('저장하지 않은 내용');
  await page.locator('#tools-unsaved-back').click();
  await expect(page.locator('#content-workspace')).toBeVisible();
  await expect(page.locator('#workspace-content')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('작성 중인 내용');
  expect(dialogs).toBe(0);
});

test('정리 후보 확인이 실패하면 쉬운 말로 알리고, 정리할 것이 없으면 그렇게 알린다', async ({ page }) => {
  await setup(page);
  let fail = true;
  await page.route('**/api/admin/maintenance{,?*}', (route) => fail
    ? route.fulfill({ status: 503, json: { error: 'Missing R2 binding' } })
    : route.fulfill({ json: { candidates: [], orphanRsvps: 0, storageAvailable: true, cursor: null } }));
  await page.locator('#workspace-tools').click();
  await page.locator('#maintenance-panel > summary').click();
  await page.locator('#maintenance-scan').click();
  await expect(page.locator('#maintenance-result')).toHaveAttribute('data-tone', 'error');
  await expect(page.locator('#maintenance-result')).toContainText('사진 저장소가 연결되어 있지 않습니다');
  fail = false;
  await page.locator('#maintenance-scan').click();
  await expect(page.locator('#maintenance-result')).toHaveAttribute('data-tone', 'success');
  await expect(page.locator('#maintenance-result')).toContainText('쓰이지 않는 사진이 없습니다');
  await expect(page.locator('#maintenance-delete')).toBeHidden();
});

test('게시 상태 거르기는 admin.js가 state.listStatus를 제공할 때만 나타나 목록을 다시 불러온다', async ({ page }) => {
  await setup(page);
  // admin.js 쪽 연결(state.listStatus)이 아직 없으면 버튼을 만들지 않는다.
  const supported = await page.evaluate(() => Object.hasOwn(state, 'listStatus'));
  if (!supported) {
    await expect(page.locator('#status-filter')).toHaveCount(0);
    await page.evaluate(() => { state.listStatus = ''; document.dispatchEvent(new Event('cms-tab-change')); });
  }
  const filter = page.locator('#status-filter');
  await expect(filter.locator('[data-status="all"]')).toHaveAttribute('aria-pressed', 'true');
  const reload = page.waitForRequest((request) => request.url().includes('/api/admin/notices'));
  await filter.locator('[data-status="draft"]').click();
  await reload;
  await expect(filter.locator('[data-status="draft"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(filter.locator('[data-status="all"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => state.listStatus)).toBe('draft');
});
