const { test, expect } = require('@playwright/test');

// 관리자 저장 왕복(round-trip) 가드.
// 실제 서버 변환 함수(functions/_shared/cms.js)로 DB 행 → 화면 항목을 만들고,
// 화면에서 한 칸만 고쳐 저장한(또는 목록에서 게시 상태만 바꾼) 요청 본문을 다시 서버 입력 함수에 넣어
// "고친 칸 말고는 DB의 어떤 칸도 바뀌지 않는다"를 콘텐츠 종류마다 확인한다. API는 전부 모킹한다.

const UPDATED = '2026-06-20T10:00:00.000Z';
const CREATED = '2026-06-01T00:00:00.000Z';
const IMG = 'https://img.example.test/gallery/a.webp';

const CASES = [
  {
    tab: 'notices', mapper: 'mapNotice', input: 'noticeInput', edit: 'content', column: 'content',
    row: { id: 'n1', title: '공지 제목', content: '공지 본문', tag: '모집', title_en: 'Notice', content_en: 'Body', tag_en: 'Recruit', pinned: 1, published: 1, date: '2026-06-10', created_at: CREATED, updated_at: UPDATED }
  },
  {
    tab: 'events', mapper: 'mapEvent', input: 'eventInput', edit: 'description', column: 'description',
    row: { id: 'e1', title: '정기 작전', description: '설명', type: '합동작전', status: '연기', date_label: '6월 셋째 주 토요일', event_date: '2026-06-20', start_time: '21:30', published: 1, created_at: CREATED, updated_at: UPDATED, translations_json: JSON.stringify({ title: 'Operation', description: 'Desc', type: 'Joint', status: 'Delayed', dateLabel: 'Third Saturday' }) }
  },
  {
    tab: 'gallery', mapper: 'mapGallery', input: 'galleryInput', edit: 'description', column: 'description',
    row: { id: 'g1', title: '사진 제목', description: '사진 설명', category: '함선', image_url: IMG, thumb_url: 'https://img.example.test/gallery/a-thumb.webp', date: '2026-05-05', sort_order: 7, published: 1, created_at: CREATED, updated_at: UPDATED, translations_json: JSON.stringify({ title: 'Photo', description: 'Photo desc', category: 'Ships' }) }
  },
  {
    tab: 'partner-fleets', mapper: 'mapPartnerFleet', input: 'partnerFleetInput', edit: 'description', column: 'description',
    row: { id: 'p1', name: '협력 함대', region: '아시아', game: 'Star Citizen', focus: '무역', description: '소개', member_count: 42, discord_url: 'https://discord.example.test/abc', website_url: 'https://fleet.example.test/', photo_url: 'https://img.example.test/gallery/photo.webp', logo_url: 'https://img.example.test/gallery/logo.webp', established: '2950년', sort_order: 3, published: 1, created_at: CREATED, updated_at: UPDATED, translations_json: JSON.stringify({ name: 'Partner', region: 'Asia', game: 'SC', focus: 'Trade', description: 'About', established: '2950' }) }
  },
  {
    tab: 'leadership', mapper: 'mapLeader', input: 'leaderInput', edit: 'description', column: 'description',
    row: { id: 'l1', name: '홍길동', role: '대표이사', discord: 'gildong', description: '소개', duties: '운영 총괄', avatar: '홍', avatar_url: 'https://img.example.test/gallery/avatar.webp', avatar_gradient: 'linear-gradient(135deg, #111, #222)', avatar_style: 'ceo', extras: JSON.stringify({ details: [{ title: '경력', content: '10년' }, { title: '담당', content: '작전' }], competencies: ['지휘', '무역'] }), sort_order: 2, published: 1, created_at: CREATED, updated_at: UPDATED, translations_json: JSON.stringify({ name: 'Hong', role: 'CEO', description: 'Intro', duties: 'Operations', competencies: ['Command', 'Trade'], details: [{ title: 'Career', content: '10 years' }, { title: 'Area', content: 'Ops' }] }) }
  },
  {
    tab: 'timeline', mapper: 'mapTimelineEntry', input: 'timelineInput', edit: 'description', column: 'description',
    row: { id: 't1', date_label: '2026.05', title: '창설', description: '함대 창설', sort_order: 4, published: 1, created_at: CREATED, updated_at: UPDATED, translations_json: JSON.stringify({ title: 'Founded', description: 'Fleet founded', dateLabel: 'May 2026' }) }
  }
];

function comparable(record) {
  const copy = { ...record };
  delete copy.updated_at;
  if (typeof copy.translations_json === 'string') copy.translations_json = JSON.parse(copy.translations_json);
  return copy;
}

async function open(page, cms, entry) {
  const item = cms[entry.mapper](entry.row);
  const puts = [];
  await page.route('**/api/admin/session', (route) => route.fulfill({ json: { authenticated: true } }));
  await page.route('**/api/admin/notices{,?*}', (route) => route.fulfill({ json: { items: entry.tab === 'notices' ? [item] : [] } }));
  if (entry.tab !== 'notices') await page.route(`**/api/admin/${entry.tab}{,?*}`, (route) => route.fulfill({ json: { items: [item] } }));
  await page.route(`**/api/admin/${entry.tab}/${entry.row.id}`, (route) => {
    const body = route.request().postDataJSON();
    puts.push(body);
    const saved = cms[entry.input]({ ...body, id: entry.row.id }, entry.row);
    return route.fulfill({ json: { item: cms[entry.mapper](saved), startTimeSupported: true } });
  });
  await page.goto('/admin/');
  await expect(page.locator('#dashboard')).toBeVisible();
  if (entry.tab !== 'notices') await page.locator(`[data-tab="${entry.tab}"]`).click();
  await expect(page.locator(`#item-list [data-id="${entry.row.id}"]`)).toBeVisible();
  return puts;
}

for (const entry of CASES) {
  test(`${entry.tab}: 한 칸만 고쳐 저장하면 나머지 칸은 그대로 저장된다`, async ({ page }) => {
    const cms = await import('../../functions/_shared/cms.js');
    const puts = await open(page, cms, entry);
    await page.locator(`#item-list [data-id="${entry.row.id}"]`).click();
    await page.locator(`#cms-form [name="${entry.edit}"]`).fill('고친 내용');
    await page.locator('button[type="submit"][form="cms-form"]').click();
    await expect(page.locator('#form-message')).toContainText('저장했습니다');
    expect(puts).toHaveLength(1);
    expect(puts[0].expectedUpdatedAt).toBe(UPDATED);
    const saved = cms[entry.input]({ ...puts[0], id: entry.row.id }, entry.row);
    expect(comparable(saved)).toEqual(comparable({ ...entry.row, [entry.column]: '고친 내용' }));
  });

  test(`${entry.tab}: 목록의 ‘내리기’는 게시 상태만 바꾼다`, async ({ page }) => {
    const cms = await import('../../functions/_shared/cms.js');
    const puts = await open(page, cms, entry);
    await page.locator('#item-list [data-row-action="toggle-publish"]').click();
    await expect(page.locator('#toast-region')).toContainText('내렸습니다');
    expect(puts).toHaveLength(1);
    expect(puts[0].expectedUpdatedAt).toBe(UPDATED);
    const saved = cms[entry.input]({ ...puts[0], id: entry.row.id }, entry.row);
    expect(comparable(saved)).toEqual(comparable({ ...entry.row, published: 0 }));
  });
}
