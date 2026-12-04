import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestGet, parseStatusFeed, STATUS_PAGE } from '../../functions/api/status.js';
import { isCommunityResource } from '../../functions/_shared/community-access.js';
import { isFleetResource } from '../../functions/_shared/fleet-access.js';

// cState index.json 과 같은 모양의 시험용 자료 (2026-12-03 에 공식 주소에서 확인한 열 이름).
function feed(overrides = {}) {
  return JSON.stringify({
    is: 'index', cStateVersion: '5.5.2', apiVersion: '2.0', title: 'RSI Status',
    baseURL: 'https://status.robertsspaceindustries.com',
    description: 'long text that must never be passed on',
    summaryStatus: 'operational',
    systems: [
      { name: 'Platform', category: 'Uncategorized', status: 'operational', unresolvedIssues: [] },
      { name: 'Persistent Universe', category: 'Uncategorized', status: 'operational', unresolvedIssues: [] },
      { name: 'Arena Commander', category: 'Uncategorized', status: 'operational', unresolvedIssues: [] },
    ],
    buildDate: '2026-11-12', buildTime: '18:18', buildTimezone: 'UTC',
    ...overrides,
  });
}

const ISSUE = {
  is: 'issue', title: 'Live Service Maintenance', createdAt: '2026-12-03 12:40:00 +0000 UTC',
  permalink: 'https://status.robertsspaceindustries.com/issues/2026-12-03_live-service-maintenance/',
  severity: 'notice', resolved: false, description: 'body text that must never be passed on',
};

function harness(upstream) {
  const store = new Map();
  const pending = [];
  const calls = [];
  const original = { fetch: globalThis.fetch, caches: globalThis.caches, warn: console.warn };
  globalThis.caches = { default: {
    match: async (key) => store.get(key.url)?.clone(),
    put: async (key, response) => { store.set(key.url, response); },
  } };
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return upstream(calls.length); };
  console.warn = () => {};
  return {
    store, calls,
    async get(path = '/api/status') {
      const response = await onRequestGet({ request: new Request(`https://www.volt.ceo${path}`), env: {}, waitUntil: (p) => pending.push(p) });
      await Promise.all(pending.splice(0));
      return response;
    },
    drop(copy) { store.delete(`https://www.volt.ceo/api/status?copy=${copy}`); },
    restore() { globalThis.fetch = original.fetch; globalThis.caches = original.caches; console.warn = original.warn; },
  };
}

test('status feed states map to the site states; unknown words are refused', () => {
  assert.deepEqual(parseStatusFeed(feed()), { state: 'operational', incident: null });
  assert.equal(parseStatusFeed(feed({ summaryStatus: 'disrupted' })).state, 'partial');
  assert.equal(parseStatusFeed(feed({ summaryStatus: 'down' })).state, 'major');
  assert.equal(parseStatusFeed(feed({ summaryStatus: 'notice' })).state, 'maintenance');
  assert.throws(() => parseStatusFeed(feed({ summaryStatus: 'sparkling' , systems: [] })));
  assert.throws(() => parseStatusFeed('<html>blocked</html>'));
  assert.throws(() => parseStatusFeed('[]'));
  assert.throws(() => parseStatusFeed(''));
  assert.throws(() => parseStatusFeed(`{"summaryStatus":"operational","pad":"${'x'.repeat(200001)}"}`));
});

test('without a summary the worst service state is used', () => {
  const systems = [{ name: 'Platform', status: 'operational' }, { name: 'Persistent Universe', status: 'down' }, { name: 'Arena Commander', status: 'disrupted' }];
  assert.equal(parseStatusFeed(feed({ summaryStatus: undefined, systems })).state, 'major');
});

test('only the title, time and official link of the latest open incident are kept', () => {
  const older = { ...ISSUE, title: 'Older notice', createdAt: '2026-12-01T01:00:00Z', permalink: 'https://example.com/phish' };
  const parsed = parseStatusFeed(feed({ summaryStatus: 'notice', systems: [
    { name: 'Platform', status: 'operational', unresolvedIssues: [older] },
    { name: 'Persistent Universe', status: 'notice', unresolvedIssues: [ISSUE, 'not-an-object', null, { title: '' }] },
  ] }));
  assert.deepEqual(parsed.incident, { title: 'Live Service Maintenance', time: '2026-12-03T12:40:00.000Z', link: ISSUE.permalink });
  // A link that is not on the official status site is replaced by the status page itself.
  const outside = parseStatusFeed(feed({ systems: [{ name: 'Platform', status: 'operational', unresolvedIssues: [older] }] }));
  assert.deepEqual(outside.incident, { title: 'Older notice', time: '2026-12-01T01:00:00.000Z', link: STATUS_PAGE });
  const long = parseStatusFeed(feed({ systems: [{ unresolvedIssues: [{ title: 'x'.repeat(500), createdAt: 'nonsense' }] }] }));
  assert.equal(long.incident.title.length, 120);
  assert.equal(long.incident.time, null);
});

test('one upstream request serves five minutes of visitors and passes on nothing but the summary', async () => {
  const h = harness(() => new Response(feed({ summaryStatus: 'notice', systems: [{ name: 'Persistent Universe', status: 'notice', unresolvedIssues: [ISSUE] }] })));
  try {
    const first = await h.get();
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('Cache-Control'), 'public, max-age=300');
    assert.equal(first.headers.get('X-Content-Type-Options'), 'nosniff');
    const body = await first.json();
    assert.deepEqual(Object.keys(body).sort(), ['checkedAt', 'incident', 'source', 'stale', 'state']);
    assert.equal(body.state, 'maintenance');
    assert.equal(body.stale, false);
    assert.equal(body.source, STATUS_PAGE);
    assert.deepEqual(Object.keys(body.incident).sort(), ['link', 'time', 'title']);
    assert.ok(!JSON.stringify(body).includes('never be passed on'));
    assert.ok(Number.isFinite(Date.parse(body.checkedAt)));

    const second = await h.get('/api/status?anything=1');
    assert.deepEqual(await second.json(), body);
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].url, 'https://status.robertsspaceindustries.com/index.json');
    assert.ok(h.calls[0].init.signal, 'the upstream request has a time limit');
  } finally { h.restore(); }
});

test('upstream failure serves the kept copy as stale and does not ask again for a minute', async () => {
  let fail = false;
  const h = harness(() => (fail ? new Response('nope', { status: 503 }) : new Response(feed())));
  try {
    const ok = await (await h.get()).json();
    fail = true;
    h.drop('fresh'); // five minutes later
    const stale = await h.get();
    assert.equal(stale.headers.get('Cache-Control'), 'public, max-age=60');
    assert.deepEqual(await stale.json(), { ...ok, stale: true });
    assert.equal(h.calls.length, 2);
    await h.get();
    await h.get();
    assert.equal(h.calls.length, 2, 'a recent failure is remembered');
    h.drop('fail'); // a minute later, RSI is back
    fail = false;
    assert.equal((await (await h.get()).json()).stale, false);
    assert.equal(h.calls.length, 3);
  } finally { h.restore(); }
});

test('with no kept copy a failure, a block page or a thrown fetch answers "unknown" with the official link', async () => {
  for (const upstream of [
    () => new Response('<html>Just a moment...</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    () => new Response('', { status: 403 }),
    () => { throw new Error('network down'); },
    () => new Response(feed(), { headers: { 'Content-Length': '999999' } }),
  ]) {
    const h = harness(upstream);
    try {
      const response = await h.get();
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.state, 'unknown');
      assert.equal(body.incident, null);
      assert.equal(body.source, STATUS_PAGE);
    } finally { h.restore(); }
  }
});

test('a broken cache does not break the answer', async () => {
  const h = harness(() => new Response(feed()));
  try {
    globalThis.caches = { default: { match: async () => { throw new Error('cache down'); }, put: async () => { throw new Error('cache down'); } } };
    assert.equal((await (await h.get()).json()).state, 'operational');
  } finally { h.restore(); }
});

test('the status route is public and the build table is a public, confirmed mapping', () => {
  assert.equal(isCommunityResource('/api/status'), false);
  assert.equal(isFleetResource('/api/status'), false);
  assert.equal(isCommunityResource('/data/build-info.json'), false);
  assert.equal(isFleetResource('/data/build-info.json'), false);
  const info = JSON.parse(readFileSync(new URL('../../data/build-info.json', import.meta.url), 'utf8'));
  assert.equal(info.schema, 1);
  for (const [gameVersion, row] of Object.entries(info.builds)) {
    assert.match(gameVersion, /^\d+\.\d+\.\d+\.\d+$/);
    assert.equal(gameVersion.split('.').pop(), row.build);
    assert.equal(typeof row.confirmed, 'boolean');
    // wave2a:patch-changes — the refresh runner adds a row with no public name (patch: null, needsName: true) for the owner to fill.
    if (row.patch === null) { assert.equal(row.confirmed, false); assert.equal(row.needsName, true); assert.match(row.changelist, /^\d+$/); }
    else assert.match(row.patch, /^\d+\.\d+(\.\d+)?$/);
    if (row.confirmed) assert.match(row.confirmedFrom, /^https:\/\/(?:[a-z]+\.)?robertsspaceindustries\.com\//, 'a confirmed name cites an official RSI page');
  }
  // Every game-file dataset on the site is covered by the table.
  for (const file of ['trade/cargo.json', 'contracts/hauling.json', 'crafting/blueprints.json', 'mining/helper.json', 'gear/weapons.json', 'loadout/meta.json', 'starmap/index.json']) {
    const data = JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url), 'utf8'));
    assert.ok(info.builds[data.gameVersion], `${file}: ${data.gameVersion}`);
    assert.ok(String(data.version).endsWith(info.builds[data.gameVersion].changelist), file);
  }
});
