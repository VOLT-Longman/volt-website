// VOLT AI — the lookup files under /data/ai/ are built from fleet-gated game data, so the site
// middleware serves them to fleet members only. That holds whatever the helper-tool switch says:
// isAiIndex() sits inside routeRequest() in functions/_middleware.js, before the static asset.

import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest } from '../../functions/_middleware.js';
import { isAiIndex, isFleetResource } from '../../functions/_shared/fleet-access.js';
import { TEST_ENV, memberCookie } from './helpers.mjs';
import { createSqliteDb } from './sqlite-d1.mjs';

const FLEET = '1120508650520330310';
const COMMUNITY = '1150059971887771718';
const FILES = ['/data/ai/names.json', '/data/ai/ships.json', '/data/ai/site.json', '/data/ai/manifest.json', '/data/ai/missions/d00.json'];

function environment(overrides = {}) {
  return { ...TEST_ENV, DB: createSqliteDb(), FLEET_TOOLS_REQUIRE_MEMBERSHIP: 'false', COMMUNITY_TOOLS_REQUIRE_MEMBERSHIP: 'false', ...overrides };
}

async function call(env, path, { cookie = '', method = 'GET' } = {}) {
  let served = 0;
  const response = await onRequest({
    env, request: new Request(`https://www.volt-fleet.com${path}`, { method, headers: { Cookie: cookie } }),
    next: async () => { served += 1; return new Response(method === 'HEAD' ? null : '{"k":[]}', { headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } }); }
  });
  return { status: response.status, served, cache: response.headers.get('Cache-Control'), cdn: response.headers.get('CDN-Cache-Control') };
}

test('/data/ai/*.json: a logged-out visitor is refused before the file is read, with every helper switch set to public', async () => {
  const env = environment();
  for (const path of FILES) for (const method of ['GET', 'HEAD']) {
    assert.deepEqual(await call(env, path, { method }), { status: 401, served: 0, cache: 'private, no-store', cdn: 'no-store' }, `${method} ${path}`);
  }
  // A forged or stale cookie is the same as none.
  assert.equal((await call(env, '/data/ai/names.json', { cookie: 'volt_user_session=not-a-session' })).status, 401);
});

test('/data/ai/*.json: a logged-in account without the fleet member role is refused (no role, community only, administrator)', async () => {
  for (const env of [environment(), environment({ FLEET_TOOLS_REQUIRE_MEMBERSHIP: 'true' }), environment({ COMMUNITY_TOOLS_REQUIRE_MEMBERSHIP: 'true' })]) {
    const visitors = [
      await memberCookie({ sub: 'no-role', roles: [] }, env),
      await memberCookie({ sub: 'community-only', roles: [COMMUNITY] }, env),
      await memberCookie({ sub: 'admin-only', roles: ['admin'] }, env),
      await memberCookie({ sub: 'label-only', roles: ['VOLT 함대원', '멤버'] }, env)
    ];
    for (const cookie of visitors) for (const path of FILES) {
      assert.deepEqual(await call(env, path, { cookie }), { status: 403, served: 0, cache: 'private, no-store', cdn: 'no-store' }, path);
    }
  }
});

test('/data/ai/*.json: a fleet member gets the file, never from a shared cache', async () => {
  const env = environment();
  const cookie = await memberCookie({ sub: 'fleet', roles: [FLEET] }, env);
  for (const path of FILES) {
    assert.deepEqual(await call(env, path, { cookie }), { status: 200, served: 1, cache: 'private, no-store', cdn: 'no-store' }, path);
  }
});

test('/data/ai: other spellings of the path reach the same gate, and nothing next to it is caught by mistake', async () => {
  const env = environment();
  for (const path of ['/DATA/AI/names.json', '/data/%61i/ships.json', '/data//ai/site.json', '/data/./ai/names.json', '/data/x/../ai/names.json', '/data/ai', '/data/ai/', '/data/ai/names.json?v=20261208-01']) {
    const result = await call(env, path);
    assert.equal(result.status, 401, path);
    assert.equal(result.served, 0, path);
  }
  for (const path of ['/data/ai', '/data/ai/names.json', '/data/ai/missions/d07.json', '/DATA/AI/names.json']) assert.equal(isAiIndex(path) && isFleetResource(path), true, path);
  for (const path of ['/data/ai.json', '/data/aix/names.json', '/js/volt-ai.js', '/api/ai/chat', '/data/canonical/ships-canonical.json']) assert.equal(isAiIndex(path), false, path);
  // The public status endpoint of the assistant is not a data file and stays reachable.
  assert.equal((await call(env, '/api/ai/chat')).served, 1);
});
