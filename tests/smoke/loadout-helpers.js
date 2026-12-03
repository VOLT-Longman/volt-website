// 로드아웃 스모크 테스트 공통 도우미.

// 휴대폰 너비(720px 이하)에서는 장비 패널이 접힌 채 시작한다(제목과 개수만 보인다).
// 장비 줄을 직접 다루는 시험은 함선을 고른 뒤 먼저 모두 편다. 넓은 화면에서는 아무것도 하지 않는다.
async function expandEquipment(page) {
    await page.locator('.loadout-group-toggle').first().waitFor();
    if (await page.locator('.loadout-group-toggle[aria-expanded="false"]').count()) await page.locator('[data-loadout-collapse-all]').click();
}

module.exports = { expandEquipment };
