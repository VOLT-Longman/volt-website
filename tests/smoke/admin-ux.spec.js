const { test, expect } = require('@playwright/test');
const { mockAdminShipSource } = require('./helpers');

// 관리자 CMS 사용성 회귀 가드 (API는 전부 모킹 — 정적 dev 서버에는 Functions가 없음).
// 목록 상태(불러오는 중/비어 있음/결과 없음/오류), 저장 뒤 편집 상태, 로그인 만료, 입력 검증,
// 글자 수, 빠른 게시, 복제, 충돌 뒤 최신 내용 불러오기, 휴대전화 목록 복귀 등을 다룬다.

const N1 = { id: 'n1', title: '첫 공지', content: '내용1', tag: '공지', titleEn: '', contentEn: '', tagEn: '', pinned: true, published: true, date: '2026-06-10', updatedAt: '2026-06-20T10:00:00.000Z' };
const N2 = { id: 'n2', title: '초안 공지', content: '내용2', tag: '모집', titleEn: 'Draft', contentEn: 'Body', tagEn: 'Notice', pinned: false, published: false, date: '2026-06-01', updatedAt: '2026-06-02T10:00:00.000Z' };

async function session(page) {
  await page.route('**/api/admin/session', (route) => route.fulfill({ json: { authenticated: true } }));
}

async function boot(page, notices = [N1, N2]) {
  await session(page);
  await page.route('**/api/admin/notices{,?*}', (route) => route.fulfill({ json: { items: notices } }));
  await page.goto('/admin/');
  await expect(page.locator('#dashboard')).toBeVisible();
}

const save = (page) => page.locator('button[type="submit"][form="cms-form"]');

test('목록: 불러오는 중·비어 있음·검색 결과 없음·오류(다시 시도)를 구분한다', async ({ page }) => {
  await session(page);
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  let first = true;
  await page.route('**/api/admin/notices{,?*}', async (route) => {
    if (first) { first = false; await hold; }
    await route.fulfill({ json: { items: [] } });
  });
  let galleryFails = true;
  await page.route('**/api/admin/gallery{,?*}', (route) => galleryFails
    ? route.fulfill({ status: 503, json: { error: '갤러리 조회 실패' } })
    : route.fulfill({ json: { items: [{ id: 'g1', title: '사진', src: '/assets/images/VOLT_logo.webp', published: true }] } }));
  await page.goto('/admin/');
  const list = page.locator('#item-list');
  await expect(list.locator('.list-state[data-state="loading"]')).toBeVisible();
  await expect(list).not.toContainText('등록된 항목이 없습니다');
  release();
  await expect(list.locator('.list-state[data-state="empty"]')).toContainText('아직 등록된 항목이 없습니다');

  await page.locator('#cms-search').fill('없는 검색어');
  await expect(list).toContainText('조건에 맞는 항목이 없습니다');
  await list.getByRole('button', { name: '검색·거르기 지우기' }).click();
  await expect(page.locator('#cms-search')).toHaveValue('');
  await expect(list).toContainText('아직 등록된 항목이 없습니다');

  await page.locator('[data-tab="gallery"]').click();
  await expect(list.locator('.list-state[data-state="error"]')).toContainText('갤러리 조회 실패');
  galleryFails = false;
  await list.getByRole('button', { name: '다시 시도' }).click();
  await expect(list.locator('[data-id="g1"]')).toBeVisible();
});

test('목록 행: 상태 배지, 선택 표시(aria-current), 선택하면 편집기 제목으로 포커스가 간다', async ({ page }) => {
  await boot(page);
  const first = page.locator('#item-list [data-id="n1"]');
  await expect(first).toContainText('게시');
  await expect(first).toContainText('고정');
  await expect(first).toContainText('영어 없음');
  await expect(page.locator('#item-list [data-id="n2"]')).toContainText('초안');
  await expect(page.locator('#item-list [data-id="n2"]')).not.toContainText('영어 없음');
  await first.click();
  await expect(page.locator('#item-list [data-id="n1"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#item-list [data-id="n2"]')).not.toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#form-title')).toBeFocused();
  await expect(page.locator('#view-on-site')).toHaveAttribute('href', '/?notice=n1#notices');
  await page.locator('#item-list [data-id="n2"]').click();
  await expect(page.locator('#view-on-site')).toBeHidden();
});

test('저장한 항목이 목록 쪽에 없어도 응답의 item으로 편집을 이어 가 중복 등록·가짜 충돌이 없다', async ({ page }) => {
  await boot(page, [N1]);
  const posts = [];
  const puts = [];
  await page.route('**/api/admin/notices', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { item: { id: 'n9', title: '새 글', content: '본문', tag: '공지', published: true, date: '2020-01-01', updatedAt: 'v2' } } });
  });
  await page.route('**/api/admin/notices/n9', (route) => {
    puts.push(route.request().postDataJSON());
    return route.fulfill({ json: { item: { id: 'n9', title: '새 글 수정', content: '본문', tag: '공지', published: true, date: '2020-01-01', updatedAt: 'v3' } } });
  });
  await page.locator('#new-button').click();
  await page.locator('#cms-form [name="title"]').fill('새 글');
  await page.locator('#cms-form [name="content"]').fill('본문');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('저장했습니다');
  await expect(page.locator('#form-title')).toHaveText('공지 수정');
  await page.locator('#cms-form [name="title"]').fill('새 글 수정');
  await save(page).click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0].expectedUpdatedAt).toBe('v2');
  expect(posts).toHaveLength(1);
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('새 글 수정');
});

test('로그인이 만료되면 한국어로 알리고, 다시 로그인하면 쓰던 내용이 남아 있다', async ({ page }) => {
  await boot(page, [N1]);
  let attempts = 0;
  let saved;
  await page.route('**/api/admin/notices/n1', (route) => {
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { item: { ...N1, title: saved.title, updatedAt: 'v2' } } });
  });
  await page.route('**/api/admin/login', (route) => route.fulfill({ json: { ok: true } }));
  await page.locator('#item-list [data-id="n1"]').click();
  await page.locator('#cms-form [name="title"]').fill('만료 전에 쓰던 제목');
  await save(page).click();
  await expect(page.locator('#login-panel')).toBeVisible();
  await expect(page.locator('#dashboard')).toBeHidden();
  await expect(page.locator('#login-message')).toContainText('로그인이 만료됐습니다');
  await expect(page.locator('#login-message')).not.toContainText('Unauthorized');
  await page.locator('#login-password').fill('secret');
  await page.locator('#login-form button[type="submit"]').click();
  await expect(page.locator('#dashboard')).toBeVisible();
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('만료 전에 쓰던 제목');
  await expect(page.locator('#form-message')).toContainText('작성 중인 내용이 그대로');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('저장했습니다');
  expect(saved.title).toBe('만료 전에 쓰던 제목');
});

test('로그아웃이 실패하면 화면을 유지하고 이유를 보여 준다', async ({ page }) => {
  await boot(page);
  await page.route('**/api/admin/logout', (route) => route.fulfill({ status: 503, json: { error: '로그아웃을 완료하지 못했습니다. 잠시 후 다시 시도하세요.' } }));
  await page.locator('#logout-button').click();
  await expect(page.locator('#form-message')).toContainText('로그아웃하지 못했습니다');
  await expect(page.locator('#dashboard')).toBeVisible();
  await expect(page.locator('#logout-button')).toBeEnabled();
});

test('입력 검증: 일정·협력함대도 저장 전에 한국어로 알리고 해당 칸에 표시한다', async ({ page }) => {
  await boot(page);
  let eventPosts = 0;
  await page.route('**/api/admin/events{,?*}', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: { items: [] } });
    eventPosts += 1;
    return route.fulfill({ status: 422, json: { error: 'Invalid event date (YYYY-MM-DD required)' } });
  });
  let partnerPosts = 0;
  await page.route('**/api/admin/partner-fleets{,?*}', (route) => {
    if (route.request().method() === 'POST') partnerPosts += 1;
    return route.fulfill({ json: { items: [] } });
  });

  await page.locator('[data-tab="events"]').click();
  const title = page.locator('#cms-form [name="title"]');
  await expect(title).toHaveAttribute('aria-required', 'true');
  await expect(page.locator('#cms-form .req').first()).toHaveText('필수');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('일정 제목은 필수');
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toBeFocused();
  await expect(page.locator('#field-error-title')).toContainText('일정 제목은 필수');
  expect(eventPosts).toBe(0);

  await title.fill('정기작전');
  await expect(title).not.toHaveAttribute('aria-invalid', 'true');
  await page.locator('#cms-form [name="startTime"]').fill('21:00');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('실제 날짜도 골라');
  await expect(page.locator('#cms-form [name="eventDate"]')).toHaveAttribute('aria-invalid', 'true');
  expect(eventPosts).toBe(0);

  // 서버가 영어로 돌려준 검증 오류도 한국어로 바꾸고 해당 칸에 붙인다.
  await page.locator('#cms-form [name="eventDate"]').fill('2026-12-07');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('실제 날짜가 올바르지 않습니다');
  await expect(page.locator('#form-message')).not.toContainText('Invalid');
  await expect(page.locator('#cms-form [name="eventDate"]')).toHaveAttribute('aria-invalid', 'true');
  expect(eventPosts).toBe(1);

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('[data-tab="partner-fleets"]').click();
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('함대 이름은 필수');
  await page.locator('#cms-form [name="name"]').fill('협력 함대');
  await page.locator('#cms-form [name="discordUrl"]').fill('discord.gg/volt');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('주소가 올바르지 않습니다');
  await expect(page.locator('#cms-form [name="discordUrl"]')).toHaveAttribute('aria-invalid', 'true');
  expect(partnerPosts).toBe(0);
});

test('글자 수: 제한이 있는 칸에 세는 숫자가 보이고 넘으면 저장을 막는다', async ({ page }) => {
  await boot(page, []);
  let posts = 0;
  await page.route('**/api/admin/notices', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts += 1;
    return route.fulfill({ json: { item: { id: 'x' } } });
  });
  const counter = page.locator('#cms-form [data-count-for="title"]');
  await expect(counter).toHaveText('0 / 200');
  await page.locator('#cms-form [name="title"]').fill('가'.repeat(201));
  await expect(counter).toHaveText('201 / 200');
  await expect(counter).toHaveClass(/is-over/);
  await page.locator('#cms-form [name="content"]').fill('본문');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('200자를 넘었습니다');
  await expect(page.locator('#cms-form [name="title"]')).toHaveAttribute('aria-invalid', 'true');
  expect(posts).toBe(0);
});

test('저장 성공 알림은 다음 입력에도 남고, Ctrl+S로 저장할 수 있다', async ({ page }) => {
  await boot(page, []);
  let posts = 0;
  await page.route('**/api/admin/notices', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts += 1;
    return route.fulfill({ status: 201, json: { item: { id: 'n5', ...route.request().postDataJSON(), updatedAt: 'v1' } } });
  });
  await page.locator('#cms-form [name="title"]').fill('단축키 저장');
  await page.locator('#cms-form [name="content"]').fill('본문');
  await page.keyboard.press('Control+s');
  await expect.poll(() => posts).toBe(1);
  const toast = page.locator('#toast-region .toast', { hasText: '저장했습니다' });
  await expect(toast).toBeVisible();
  await page.locator('#cms-form [name="title"]').fill('이어서 입력');
  await expect(page.locator('#form-message')).toHaveText('');
  await expect(toast).toBeVisible();
});

test('저장 중에 다른 곳을 누르면 처리 중이라고 알려 준다', async ({ page }) => {
  await boot(page, [N1]);
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/admin/notices/n1', async (route) => {
    await hold;
    await route.fulfill({ json: { item: N1 } });
  });
  await page.locator('#item-list [data-id="n1"]').click();
  await page.locator('#cms-form [name="title"]').fill('수정 중');
  await save(page).click();
  await expect(save(page)).toHaveAttribute('aria-busy', 'true');
  const box = await page.locator('.admin-list-card').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('#toast-region .toast', { hasText: '처리하는 중입니다' })).toBeVisible();
  release();
  await expect(save(page)).toHaveText('저장');
  await expect(save(page)).not.toHaveAttribute('aria-busy', 'true');
});

test('빠른 게시: 목록에서 바로 게시/내리기 하고, 게시 상태로 걸러 요청한다', async ({ page }) => {
  await session(page);
  const urls = [];
  let items = [N1, N2];
  await page.route('**/api/admin/notices{,?*}', (route) => {
    urls.push(route.request().url());
    return route.fulfill({ json: { items } });
  });
  let body;
  await page.route('**/api/admin/notices/n2', (route) => {
    body = route.request().postDataJSON();
    items = [N1, { ...N2, published: true, updatedAt: 'v2' }];
    return route.fulfill({ json: { item: items[1] } });
  });
  await page.goto('/admin/');
  const toggle = page.locator('#item-list [data-row-action="toggle-publish"][data-row-id="n2"]');
  await expect(toggle).toHaveText('게시');
  await toggle.click();
  await expect.poll(() => body?.published).toBe(true);
  expect(body.expectedUpdatedAt).toBe(N2.updatedAt);
  expect(body).toMatchObject({ title: N2.title, content: N2.content, tag: N2.tag, titleEn: 'Draft', contentEn: 'Body', tagEn: 'Notice', date: N2.date, pinned: false });
  await expect(page.locator('#toast-region .toast', { hasText: '게시했습니다' })).toBeVisible();
  await expect(page.locator('#item-list [data-row-action][data-row-id="n2"]')).toHaveText('내리기');

  await page.locator('#status-filter [data-status="draft"]').click();
  await expect.poll(() => urls.some((url) => new URL(url).searchParams.get('status') === 'draft')).toBe(true);
});

test('복제: 선택한 글을 새 초안으로 복사해 새 항목으로 저장한다', async ({ page }) => {
  await boot(page);
  let posted;
  let puts = 0;
  await page.route('**/api/admin/notices', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { item: { id: 'copy', ...posted, updatedAt: 'v1' } } });
  });
  await page.route('**/api/admin/notices/*', (route) => { puts += 1; return route.fulfill({ json: { item: N1 } }); });
  await page.locator('#item-list [data-id="n1"]').click();
  await page.locator('#duplicate-button').click();
  await expect(page.locator('#form-title')).toHaveText('공지 작성');
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('첫 공지 (복사)');
  await expect(page.locator('#cms-form [name="published"]')).not.toBeChecked();
  await expect(page.locator('#cms-form [name="pinned"]')).not.toBeChecked();
  await expect(page.locator('#editor-status')).toHaveText('저장하지 않은 변경');
  await save(page).click();
  await expect.poll(() => posted?.title).toBe('첫 공지 (복사)');
  expect(posted.published).toBe(false);
  expect(posted.expectedUpdatedAt).toBeUndefined();
  expect(puts).toBe(0);
  await expect(page.locator('#form-message')).toContainText('초안이라 홈페이지에는 아직 보이지 않습니다');
});

test('충돌 뒤 ‘최신 내용 불러오기’로 다른 관리자가 저장한 내용을 연다', async ({ page }) => {
  await session(page);
  let items = [N1];
  await page.route('**/api/admin/notices{,?*}', (route) => route.fulfill({ json: { items } }));
  await page.route('**/api/admin/notices/n1', (route) => {
    items = [{ ...N1, title: '다른 관리자가 고친 제목', updatedAt: 'v2' }];
    return route.fulfill({ status: 409, json: { error: '다른 관리자가 먼저 저장했습니다. 목록을 새로고침해 최신 내용을 확인한 뒤 다시 수정해 주세요.' } });
  });
  await page.goto('/admin/');
  await page.locator('#item-list [data-id="n1"]').click();
  await page.locator('#cms-form [name="title"]').fill('내가 고친 제목');
  await save(page).click();
  await expect(page.locator('#form-message')).toContainText('다른 관리자가 먼저 저장');
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('내가 고친 제목');
  let asked = '';
  page.once('dialog', (dialog) => { asked = dialog.message(); dialog.accept(); });
  await page.locator('#load-latest-button').click();
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('다른 관리자가 고친 제목');
  expect(asked).toContain('지금 쓴 내용은 사라집니다');
  await expect(page.locator('#load-latest-button')).toBeHidden();
  await expect(page.locator('#form-message')).toContainText('최신 내용을 불러왔습니다');
});

test('갤러리: 정렬 순서를 고칠 수 있고, 삭제 확인 문구에 항목 이름이 나온다', async ({ page }) => {
  await boot(page);
  const photo = { id: 'g1', title: '함대 단체 사진', description: '', category: '작전', date: '2026-09-01', src: '/assets/images/VOLT_logo.webp', thumb: '/assets/images/VOLT_logo.webp', sortOrder: 3, published: true, updatedAt: 'v1' };
  await page.route('**/api/admin/gallery{,?*}', (route) => route.fulfill({ json: { items: [photo] } }));
  let put;
  let deleted = false;
  await page.route('**/api/admin/gallery/g1', (route) => {
    if (route.request().method() === 'DELETE') { deleted = true; return route.fulfill({ json: { ok: true } }); }
    put = route.request().postDataJSON();
    return route.fulfill({ json: { item: { ...photo, sortOrder: put.sortOrder, updatedAt: 'v2' } } });
  });
  await page.locator('[data-tab="gallery"]').click();
  await page.locator('#item-list [data-id="g1"]').click();
  const order = page.locator('#cms-form [name="sortOrder"]');
  await expect(order).toHaveValue('3');
  await order.fill('7');
  await save(page).click();
  await expect.poll(() => put?.sortOrder).toBe(7);
  expect(put.imageUrl).toBe(photo.src);
  await expect(page.locator('#form-message')).toContainText('저장했습니다');
  let asked = '';
  page.once('dialog', (dialog) => { asked = dialog.message(); dialog.accept(); });
  await page.locator('#delete-button').click();
  await expect.poll(() => deleted).toBe(true);
  expect(asked).toContain('함대 단체 사진');
  await expect(page.locator('#toast-region .toast', { hasText: '삭제했습니다' })).toBeVisible();
});

test('임원진: 사진을 뺄 수 있고, 영어 상세 항목·핵심 역량을 줄 단위로 입력한다', async ({ page }) => {
  await boot(page);
  const leader = {
    id: 'ceo', name: '대표', role: '대표이사', discord: '', description: '', duties: '', avatar: 'V', avatarUrl: 'https://images.example/face.png', avatarGradient: '',
    details: [{ title: '철학', content: '철학 원문' }], competencies: ['역량 원문'], detailsEn: [], competenciesEn: [], sortOrder: 1, published: true, updatedAt: 'v1',
  };
  await page.route('**/api/admin/leadership{,?*}', (route) => route.fulfill({ json: { items: [leader] } }));
  let put;
  await page.route('**/api/admin/leadership/ceo', (route) => {
    put = route.request().postDataJSON();
    return route.fulfill({ json: { item: { ...leader, avatarUrl: '', updatedAt: 'v2' } } });
  });
  await page.locator('[data-tab="leadership"]').click();
  await page.locator('#item-list [data-id="ceo"]').click();
  await expect(page.locator('#cms-form')).not.toContainText('JSON');
  await expect(page.locator('[data-image-url="avatarUrl"]')).toHaveValue(leader.avatarUrl);
  await page.locator('[data-image-clear="avatarUrl"]').click();
  await expect(page.locator('[data-image-url="avatarUrl"]')).toHaveValue('');
  await expect(page.locator('[data-image-clear="avatarUrl"]')).toBeHidden();

  await page.getByText('영어 콘텐츠 (EN)', { exact: true }).click();
  await expect(page.locator('[data-repeat="detailsEn"]')).toContainText('한국어 원문: 철학');
  await expect(page.locator('[data-repeat="competenciesEn"]')).toContainText('한국어 원문: 역량 원문');
  await page.getByLabel('영어 상세 항목 1 제목').fill('Philosophy');
  await page.getByLabel('영어 상세 항목 1 내용').fill('Translated philosophy');
  await page.getByLabel('영어 핵심 역량 1', { exact: true }).fill('Leadership');
  await page.locator('[data-repeat-add="competenciesEn"]').click();
  await page.getByLabel('영어 핵심 역량 2', { exact: true }).fill('Strategy');
  await save(page).click();
  await expect.poll(() => put?.avatarUrl).toBe('');
  expect(JSON.parse(put.detailsEn)).toEqual([{ title: 'Philosophy', content: 'Translated philosophy' }]);
  expect(JSON.parse(put.competenciesEn)).toEqual(['Leadership', 'Strategy']);
});

test('일정: 시작 시간을 보내고, 서버가 아직 저장하지 못하면 그 사실을 알린다', async ({ page }) => {
  await boot(page);
  let posted;
  await page.route('**/api/admin/events{,?*}', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: { items: [{ id: 'e1', title: '기존 일정', eventDate: '2026-12-01', startTime: '20:30', status: '예정', type: '정기작전', published: true, updatedAt: 'v1' }] } });
    posted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { item: { id: 'e2', ...posted, startTime: '', updatedAt: 'v1' }, startTimeSupported: false } });
  });
  await page.locator('[data-tab="events"]').click();
  await expect(page.locator('#item-list [data-id="e1"]')).toContainText('2026.12.01 20:30');
  await page.locator('#item-list [data-id="e1"]').click();
  await expect(page.locator('#cms-form [name="startTime"]')).toHaveValue('20:30');
  await page.locator('#new-button').click();
  await expect(page.locator('#cms-form label', { hasText: '시작 시간' })).toContainText('한국 시간');
  await page.locator('#cms-form [name="title"]').fill('정기작전');
  await page.locator('#cms-form [name="eventDate"]').fill('2026-12-07');
  await page.locator('#cms-form [name="startTime"]').fill('21:00');
  await save(page).click();
  await expect.poll(() => posted?.startTime).toBe('21:00');
  expect(posted.eventDate).toBe('2026-12-07');
  await expect(page.locator('#form-message')).toContainText('시작 시간은 아직 저장할 수 없습니다');
});

test('함선DB: 숨김·이름 변경으로 거르고, 화면에 옛 자료 출처 이름이나 개발 용어가 없다', async ({ page }) => {
  await mockAdminShipSource(page);
  await boot(page);
  const ships = require('../../data/canonical/ships-canonical.json').ships;
  const overrides = [
    { id: ships[0].id, shipId: ships[0].id, name: null, nameKo: null, hidden: true, updatedAt: 'v1' },
    { id: ships[1].id, shipId: ships[1].id, name: null, nameKo: '새 한글 이름', hidden: null, updatedAt: 'v1' },
  ];
  await page.route('**/api/admin/ships', (route) => route.fulfill({ json: { items: overrides } }));
  await page.locator('[data-tab="ships"]').click();
  const rows = page.locator('#ship-admin-results [data-id]');
  await expect(rows).toHaveCount(20);
  await expect(page.locator('#new-button')).toBeHidden();
  await page.locator('#item-list [data-ship-filter="hidden"]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-id', ships[0].id);
  await expect(rows.first()).toContainText('숨김');
  await page.locator('#item-list [data-ship-filter="renamed"]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-id', ships[1].id);
  await expect(page.locator('#list-page')).toHaveText('1 / 1 페이지 · 1건');
  await rows.first().click();
  await expect(page.locator('#cms-form')).toContainText('게임 자료 기준');
  await expect(page.locator('#cms-form [name="nameKo"]')).toHaveValue('새 한글 이름');
  const text = await page.locator('#content-workspace').innerText();
  expect(text).not.toMatch(/erkul|canonical/i);
  await expect(page.locator('#erkul-sync-card')).toHaveCount(0);
});

test('휴대전화: 항목을 열면 편집기만 보이고 ‘목록으로’로 돌아간다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await expect(page.locator('#back-to-list')).toBeHidden();
  // 항목이 있으면 첫 화면은 목록만 보인다: 떠 있는 저장 줄이 목록을 가리지 않는다.
  await expect(page.locator('#content-workspace')).toHaveAttribute('data-pane', 'list');
  await expect(save(page)).toBeHidden();
  const small = await page.evaluate(() => Array.from(document.querySelectorAll('#dashboard button')).filter((node) => node.offsetParent && node.getBoundingClientRect().height < 44).map((node) => node.textContent.trim()));
  expect(small).toEqual([]);
  await page.locator('#item-list [data-id="n1"]').click();
  await expect(page.locator('#content-workspace')).toHaveAttribute('data-pane', 'editor');
  await expect(page.locator('.admin-list-card')).toBeHidden();
  await expect(page.locator('#cms-form [name="title"]')).toHaveValue('첫 공지');
  await expect(page.locator('#back-to-list')).toBeVisible();
  await page.locator('#back-to-list').click();
  await expect(page.locator('#content-workspace')).toHaveAttribute('data-pane', 'list');
  await expect(page.locator('.admin-list-card')).toBeVisible();
  await expect(page.locator('.admin-form-card')).toBeHidden();
  await page.locator('#new-button').click();
  await expect(page.locator('#content-workspace')).toHaveAttribute('data-pane', 'editor');
  await expect(page.locator('#form-title')).toHaveText('공지 작성');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
