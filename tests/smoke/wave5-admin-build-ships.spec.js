// wave5: 빌드 모음 관리 목록은 내부 함선 id 대신 공개 빌드 모음과 같은 함선 이름을 보여 준다.
const { test, expect } = require('@playwright/test');

function buildItem(id, ship, title) {
  return { id, ship, title, purpose: 'combat', author: '', gameBuild: '4.10.201.48085', createdAt: '2026-12-01T00:00:00Z', staffPick: false, hidden: false, pickNote: '' };
}

async function openBuilds(page) {
  await page.route('**/api/admin/session', (route) => route.fulfill({ json: { authenticated: true } }));
  await page.route('**/api/admin/notices{,?*}', (route) => route.fulfill({ json: { items: [], pagination: { page: 1, pages: 1, total: 0 } } }));
  await page.route('**/api/admin/builds{,?*}', (route) => route.fulfill({
    json: {
      items: [
        buildItem('b1', 'anvl_carrack', '캐럭 탐사 빌드'),
        // index.json 의 aliases 로 옛 id 를 지금 id 로 바꿔 찾는다.
        buildItem('b2', 'rsi_constellation_taurus', '토러스 화물 빌드'),
        buildItem('b3', 'unknown_ship_xyz', '모르는 함선 빌드')
      ],
      hasMore: false
    }
  }));
  await page.goto('/admin/');
  await page.locator('#workspace-tools').click();
  await page.locator('#builds-panel > summary').click();
  await page.locator('#builds-load').click();
  await expect(page.locator('#builds-list .build-admin-row')).toHaveCount(3);
}

test('빌드 모음 관리 목록은 함선 이름을 보이고 내부 id 는 작게 덧붙인다', async ({ page }) => {
  await openBuilds(page);
  const carrack = page.locator('.build-admin-row[data-build-id="b1"] .build-admin-ship');
  await expect(carrack.locator('.build-admin-ship-name')).toHaveText('앤빌 캐럭');
  await expect(carrack.locator('.build-admin-ship-id')).toHaveText('anvl_carrack');
  await expect(carrack).toHaveAttribute('title', 'anvl_carrack');
  await expect(page.locator('.build-admin-row[data-build-id="b1"] .build-admin-meta')).not.toContainText('anvl_carrack');

  const taurus = page.locator('.build-admin-row[data-build-id="b2"] .build-admin-ship-name');
  await expect(taurus).not.toHaveText('rsi_constellation_taurus');
  await expect(taurus).toHaveText('RSI 컨스틸레이션 Mk IV 타우러스');

  // 이름을 모르는 함선은 id 를 그대로 한 번만 보여 준다.
  const unknown = page.locator('.build-admin-row[data-build-id="b3"] .build-admin-ship');
  await expect(unknown.locator('.build-admin-ship-name')).toHaveText('unknown_ship_xyz');
  await expect(unknown.locator('.build-admin-ship-id')).toHaveCount(0);
});

test('함선 이름 자료를 받지 못해도 목록은 내부 id 로 보인다', async ({ page }) => {
  await page.route('**/data/loadout/index.json{,?*}', (route) => route.fulfill({ status: 500, body: '' }));
  await openBuilds(page);
  await expect(page.locator('.build-admin-row[data-build-id="b1"] .build-admin-ship-name')).toHaveText('anvl_carrack');
  await expect(page.locator('#builds-result')).toContainText('빌드 3개를 불러왔습니다');
});
