import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { SHIP_CATALOG_EXCLUSIONS, isExcludedShip } from '../../functions/_shared/ship-catalog-policy.js';
import { parseDataLayerJs } from '../../functions/_shared/data-layer.js';

test('permanent exclusions match stable upstream identities without excluding base models or future unpictured ships', () => {
  assert.equal(SHIP_CATALOG_EXCLUSIONS.length, 8);
  for (const entry of SHIP_CATALOG_EXCLUSIONS) {
    assert.ok(isExcludedShip(entry.id));
    assert.ok(isExcludedShip({ name: entry.name }));
    if (entry.ref) assert.ok(isExcludedShip({ id: 'renamed', data: { ref: entry.ref, name: 'renamed' } }));
    if (entry.localName) assert.ok(isExcludedShip({ localName: entry.localName }));
  }
  for (const id of ['600i-explorer', 'caterpillar', 'constellation-phoenix', 'dragonfly', 'f8c-lightning', 'gladius', 'nautilus', 'new-ship-without-photo']) {
    assert.equal(isExcludedShip(id), false, id);
  }
});

test('all active catalog layers exclude the eight entries and each remaining ship has a verified photo or an explicit held review', async () => {
  const read = async (file) => JSON.parse(await readFile(new URL(`../../${file}`, import.meta.url), 'utf8'));
  for (const file of ['ships-canonical', 'presentation-ships', 'ships-rsi-official', 'localization-ships', 'localization-rsi-official', 'operational-ships']) {
    const layer = await read(`data/canonical/${file}.json`);
    for (const row of layer.ships || layer.records) assert.equal(isExcludedShip(row), false, `${file}: ${row.id}`);
  }
  for (const [file, variable] of [['ship-live-stats', 'VOLT_SHIP_LIVE_STATS'], ['ship-market', 'VOLT_SHIP_MARKET']]) {
    const layer = parseDataLayerJs(await readFile(new URL(`../../data/${file}.js`, import.meta.url), 'utf8'), variable);
    assert.equal(Object.keys(layer).length, 221);
    for (const [id, row] of Object.entries(layer)) assert.equal(isExcludedShip(id, row), false, id);
  }
  const live = await read('data/canonical/ships-canonical.json');
  const official = await read('data/canonical/ships-rsi-official.json');
  const imagery = await read('data/ship-imagery.json');
  assert.equal(live.count + official.count, 248);
  const reviews = await read('data/ship-imagery-review.json');
  const held = reviews.records.filter(r => r.status === 'held');
  // 2026-12-06: 보류였던 hyun·marauder도 공식 제품 사진을 검수해 연결했다. 지금은 보류가 없다.
  assert.deepEqual(held.map(r => r.id).sort(), []);
  assert.deepEqual([...live.ships, ...official.records].map(row => row.id).sort(), [...imagery.records, ...held].map(row => row.id).sort());
});
