// 함선 상세 창 '인게임 구매처'의 한글 장소 이름표(data/volt-localization.js marketPlaces).
//  · 구매처 자료(data/ship-market.js)에 나오는 장소는 빠짐없이 표에 있다.
//  · 한글 이름은 무역 화면과 같은 게임 자료(data/trade/world.json, 한국어 패치 표기)에서 온 것이다 — 따로 지어낸 이름이 없다.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function loadWindow(path) {
  const context = { window: {} };
  vm.runInNewContext(await readFile(join(ROOT, path), 'utf8'), context);
  return context.window;
}
const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

test('구매처 장소 이름표: 모든 장소가 있고, 한글 이름은 게임 자료의 장소 이름이다', async () => {
  const places = (await loadWindow('data/volt-localization.js')).VOLT_LOCALIZATION.marketPlaces;
  const market = (await loadWindow('data/ship-market.js')).VOLT_SHIP_MARKET;
  const world = JSON.parse(await readFile(join(ROOT, 'data/trade/world.json'), 'utf8'));
  const systemKo = Object.fromEntries(world.bodies.filter((body) => body.kind === 'star').map((body) => [body.system, body.name.ko]));
  const used = new Set(Object.values(market).flatMap((entry) => [...entry.purchase, ...entry.rentals].map((row) => row.location)));

  assert.deepEqual([...used].filter((name) => !places[name]), [], '이름표에 없는 장소');
  assert.deepEqual(Object.keys(places).filter((name) => !used.has(name)), [], '구매처 자료에 없는 장소');
  for (const [name, korean] of Object.entries(places)) {
    // 성계 사이 관문은 UEX 가 '이름 (있는 성계)'로 적는다. 나머지는 이름 그대로(끝의 ' Station' 유무만 다를 수 있다).
    const gateway = name.match(/^(.+ Gateway) \((\w+)\)$/);
    const matches = gateway
      ? world.locations.filter((place) => place.name.en === gateway[1] && place.system === gateway[2])
      : world.locations.filter((place) => plain(place.name.en) === plain(name) || `${plain(place.name.en)}station` === plain(name));
    assert.equal(matches.length, 1, `${name}: 게임 자료의 장소 하나와 맞아야 한다`);
    const expected = gateway
      ? matches[0].name.ko.replace(/ \[([^\]]+)\]$/, (_, label) => ` (${systemKo[gateway[2]]}) [${label} (${gateway[2]})]`)
      : matches[0].name.ko;
    assert.equal(korean, expected, name);
  }
});
