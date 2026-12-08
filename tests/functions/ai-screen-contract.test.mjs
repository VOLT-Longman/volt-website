import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { onRequestGet, onRequestPost } from '../../functions/api/ai/chat.js';
import { buildUexFixture, memoryCaches } from '../ai-eval/uex-fixture.mjs';
import { TEST_ENV, createMockDb, createMockKV, jsonRequest, memberCookie } from './helpers.mjs';

// VOLT AI: the server's answers and the screen that draws them must agree.
// The real POST handler answers on this repository's data (no model, synthetic UEX prices), and each
// answer is checked against what js/volt-ai.js and js/navigation.js really accept. The accepted forms
// are read from those two files, so a change on either side shows up here, not only in a mocked page test.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8');

const screen = read('js/volt-ai.js');
const navigation = read('js/navigation.js');
const i18n = read('js/i18n.js');

function sourceRegex(source, name) {
  const match = new RegExp(`const ${name} = (/.+/[a-z]*);`).exec(source);
  assert.ok(match, `${name} is declared in the screen file`);
  const [, body, flags] = /^\/(.+)\/([a-z]*)$/.exec(match[1]);
  return new RegExp(body, flags);
}
function sourceList(source, name) {
  const match = new RegExp(`const ${name} = \\[([^\\]]+)\\]`).exec(source);
  assert.ok(match, `${name} is declared`);
  return new Set([...match[1].matchAll(/'([a-z0-9-]+)'/g)].map((found) => found[1]));
}

const HASH_PATTERN = sourceRegex(screen, 'HASH_PATTERN');
const SHIP_ID_PATTERN = sourceRegex(screen, 'SHIP_ID_PATTERN');
const DRAWN_BLOCKS = new Set([...screen.matchAll(/block\.type === '([a-z]+)'/g)].map((found) => found[1]));
const NOTE_KINDS = new Set(/const kind = \[([^\]]+)\]\.includes\(block\.kind\)/.exec(screen)[1].match(/[a-z]+/g));
const VALID_SECTIONS = sourceList(navigation, 'VALID_SECTIONS');
const PARAM_SECTIONS = sourceList(navigation, 'PARAM_SECTIONS');
const shipIds = new Set(JSON.parse(read('data/canonical/ships-canonical.json')).ships.map((ship) => ship.id));

function examples(lang) {
  const start = i18n.indexOf(lang === 'en' ? '"ai.ex.trade.1"' : '"ai.ex.trade.1"', lang === 'en' ? i18n.lastIndexOf('"ai.ex.trade.1"') : 0);
  const out = [];
  for (const match of i18n.slice(start).matchAll(/"ai\.ex\.([a-z]+)\.(\d)": "((?:[^"\\]|\\.)*)"/g)) {
    out.push({ topic: match[1], text: JSON.parse(`"${match[3]}"`) });
    if (out.length === 24) break;
  }
  return out;
}

const realFetch = globalThis.fetch;
const realCaches = globalThis.caches;
const upstream = buildUexFixture(REPO);
test.before(() => {
  if (!globalThis.caches) globalThis.caches = memoryCaches();
  globalThis.fetch = async (input) => upstream.respond(input) || new Response('offline', { status: 503 });
});
test.after(() => { globalThis.fetch = realFetch; globalThis.caches = realCaches; });

function cmsRows(sql) {
  if (sql.includes('FROM events')) return [{ title: 'TSG 합동 작전', date_label: '2099-01-10', event_date: '2099-01-10', status: '예정' }];
  if (sql.includes('FROM notices')) return [{ title: '정비 공지', date: '2026-11-10', tag: '공지' }];
  return [];
}
function realEnv(overrides = {}) {
  return {
    ...TEST_ENV, VOLT_AI_ENABLED: 'true', VOLT_AI_DAILY_REQUEST_LIMIT: '100000',
    DISCORD_FLEET_ROLE_ID: '멤버', // VOLT AI is for fleet members only: the test members hold this role
    RATE_LIMIT_KV: createMockKV(), DB: createMockDb(cmsRows),
    ASSETS: { async fetch(url) {
      try { return new Response(fs.readFileSync(path.join(REPO, decodeURIComponent(new URL(url).pathname)))); }
      catch (_error) { return new Response('not found', { status: 404 }); }
    } },
    ...overrides
  };
}

let member = 0;
async function ask(env, body, cookie) {
  member += 1;
  const session = cookie ?? await memberCookie({ sub: `contract-${member}`, username: 'contract', display_name: '계약', roles: ['멤버'] }, env);
  const pending = [];
  const response = await onRequestPost({ request: jsonRequest('https://volt.ceo/api/ai/chat', { cookie: session, body }), env, waitUntil: (promise) => pending.push(promise) });
  await Promise.all(pending).catch(() => {});
  return response;
}

// Everything the screen would do with one answer, as assertions.
function checkAnswer(body, label) {
  assert.equal(body.ok, true, label);
  assert.equal(body.v, 2, label);
  assert.equal(typeof body.answer, 'string', label);
  assert.ok(body.answer.length > 0, `${label}: plain answer text for the live region`);
  assert.ok(Array.isArray(body.blocks), label);
  assert.ok(body.prose === null || typeof body.prose === 'string', label);
  assert.ok(body.state === null || typeof body.state === 'string', label);
  const hashes = [];
  for (const block of body.blocks) {
    assert.ok(DRAWN_BLOCKS.has(block.type), `${label}: the screen draws block type "${block.type}"`);
    if (block.type === 'note') assert.ok(NOTE_KINDS.has(block.kind), `${label}: note kind ${block.kind}`);
    if (block.type === 'comparison') for (const row of block.rows) assert.equal(row.values.length, block.subjects.length, `${label}: one value per compared subject`);
    if (block.type === 'table') for (const row of block.rows) assert.equal(row.length, block.columns.length, `${label}: one cell per column`);
    if (block.type === 'list' || block.type === 'links') for (const item of block.items) if (item.hash) hashes.push(item.hash);
  }
  for (const item of body.links) { assert.equal(typeof item.label, 'string', label); hashes.push(item.hash); }
  for (const hash of hashes) {
    assert.match(hash, HASH_PATTERN, `${label}: the screen accepts ${hash}`);
    const [section, query] = hash.slice(1).split('?');
    assert.ok(section === 'home' || VALID_SECTIONS.has(section), `${label}: the site has a screen for ${hash}`);
    if (query !== undefined) assert.ok(PARAM_SECTIONS.has(section), `${label}: ${section} reads values from the address (${hash})`);
    assert.doesNotMatch(hash, /^#ships\?id=/, `${label}: ship links use ?ship=`);
    if (section === 'ships' && query) {
      const params = new URLSearchParams(query);
      if (params.has('ship')) assert.ok(shipIds.has(params.get('ship')), `${label}: ${hash} names a ship in ShipDB`);
      if (params.has('ids')) for (const id of params.get('ids').split(',')) assert.ok(shipIds.has(id), `${label}: ${hash} names ships in ShipDB`);
    }
  }
  for (const source of body.sources) assert.equal(typeof source.label, 'string', label);
  for (const suggestion of body.suggestions) assert.equal(typeof suggestion, 'string', label);
  assert.ok(body.suggestions.length <= 3, label);
  if (body.compareIds !== undefined) {
    assert.ok(Array.isArray(body.compareIds), label);
    for (const id of [...body.compareIds, ...(body.compareChoices || [])]) {
      assert.match(id, SHIP_ID_PATTERN, `${label}: the screen accepts ship id ${id}`);
      assert.ok(shipIds.has(id), `${label}: ${id} is a ship in ShipDB`);
    }
    if (body.compareChoices) assert.ok(body.compareIds.length >= 1 && body.compareIds.length <= 2, `${label}: a picked variant joins one or two ships`);
    else assert.ok(body.compareIds.length >= 2 && body.compareIds.length <= 3, `${label}: the comparison window takes two or three ships`);
  }
  assert.equal(typeof body.usage.dayLimit, 'number', label);
  assert.ok(body.usage.dayCount === null || Number.isInteger(body.usage.dayCount), `${label}: dayCount is a number, or null for a free answer`);
}

test('Status answer has the fields the screen reads', async () => {
  const off = await (await onRequestGet({ env: { ...TEST_ENV } })).json();
  assert.equal(off.enabled, false);
  const on = await (await onRequestGet({ env: realEnv() })).json();
  assert.deepEqual({ enabled: on.enabled, memberOnly: on.memberOnly, mode: on.mode, v: on.v }, { enabled: true, memberOnly: true, mode: 'data', v: 2 });
  assert.match(screen, /status\.data\.enabled|data\.enabled|\.enabled/);
});

for (const lang of ['ko', 'en']) {
  test(`Every example question on the first screen (${lang}) gets a real answer the screen can draw`, async () => {
    const env = realEnv();
    const list = examples(lang);
    assert.equal(list.length, 24, 'eight topics, three examples each');
    for (const example of list) {
      const response = await ask(env, { message: example.text, lang });
      const label = `[${lang}] ${example.text}`;
      assert.equal(response.status, 200, label);
      const body = await response.json();
      checkAnswer(body, label);
      assert.notEqual(body.intent, 'unknown', `${label}: an example must not fall through to "I did not understand"`);
      assert.notEqual(body.intent, 'refusal', label);
      assert.ok(!body.blocks.some((block) => block.type === 'note' && block.kind === 'refusal'), label);
    }
  });
}

test('Ship comparison: compareIds and compareChoices reach the body and the stream the way the screen reads them', async () => {
  const env = realEnv();
  const plain = await (await ask(env, { message: 'C2랑 M2 비교해줘', lang: 'ko' })).json();
  checkAnswer(plain, 'C2 vs M2');
  assert.deepEqual(plain.compareIds, ['c2-hercules', 'm2-hercules']);
  assert.equal(plain.compareChoices, undefined);
  assert.ok(plain.blocks.some((block) => block.type === 'comparison'));
  assert.ok(plain.links.some((item) => item.hash === '#ships?ids=c2-hercules%2Cm2-hercules&tab=table'));

  const picker = await (await ask(env, { message: 'F7C랑 글래디우스 비교해줘', lang: 'ko' })).json();
  checkAnswer(picker, 'bare F7C');
  assert.ok(picker.compareChoices.length >= 2 && picker.compareChoices.every((id) => id.startsWith('f7c')));
  assert.deepEqual(picker.compareIds, ['gladius']);

  // The stream: the "blocks" event and the "done" event both carry the same top-level fields.
  const response = await ask(env, { message: 'C2랑 M2 비교해줘', lang: 'ko', stream: true });
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const events = (await response.text()).split('\n\n').filter(Boolean).map((chunk) => {
    const name = /^event: (.+)$/m.exec(chunk)[1];
    return [name, JSON.parse(/^data: (.+)$/m.exec(chunk)[1])];
  });
  const names = events.map(([name]) => name);
  assert.equal(names.at(-1), 'done');
  assert.ok(names.every((name) => ['status', 'blocks', 'done'].includes(name)), `events the screen handles: ${names.join(',')}`);
  for (const [name, data] of events) {
    if (name === 'status') assert.match(screen + i18n, new RegExp(`ai\\.status\\.${data.step}`), `status step ${data.step} has a text`);
    if (name === 'blocks' || name === 'done') { checkAnswer(data, `stream ${name}`); assert.deepEqual(data.compareIds, ['c2-hercules', 'm2-hercules']); }
  }
});

test('Refusals the screen shows as errors: status and the code it reads', async () => {
  const env = realEnv({ VOLT_AI_USER_DAILY_LIMIT: '1' });
  const anonymous = await ask(env, { message: '금 시세' }, '');
  assert.equal(anonymous.status, 401);
  const outsider = await ask(env, { message: '금 시세' }, await memberCookie({ sub: 'contract-none', username: 'none', display_name: 'none', roles: [] }, env));
  assert.equal(outsider.status, 403);

  const cookie = await memberCookie({ sub: 'contract-limit', username: 'limit', display_name: 'limit', roles: ['멤버'] }, env);
  assert.equal((await ask(env, { message: '금 시세 알려줘' }, cookie)).status, 200);
  for (const stream of [false, true]) {
    const daily = await ask(env, { message: '금 시세 알려줘', stream }, cookie);
    assert.equal(daily.status, 429);
    assert.match(daily.headers.get('content-type'), /application\/json/, 'a limit is plain JSON for a stream request too');
    const body = await daily.json();
    assert.equal(body.code, 'user-daily');
    assert.equal(typeof body.error, 'string');
  }
  assert.equal((await ask(env, { message: '' }, cookie)).status, 400);
  assert.equal((await ask(env, { message: 'x'.repeat(501) }, cookie)).status, 400, 'the screen cuts at 500 characters, the server refuses more');

  // The site-wide limit is a different code: the screen must not tell the member they used up their own questions.
  const shared = realEnv({ VOLT_AI_DAILY_REQUEST_LIMIT: '1' });
  assert.equal((await ask(shared, { message: '금 시세 알려줘' })).status, 200);
  const full = await ask(shared, { message: '금 시세 알려줘' });
  assert.equal(full.status, 429);
  assert.equal((await full.json()).code, 'daily');

  // Eight a minute, then "too often".
  const busy = realEnv();
  const fast = await memberCookie({ sub: 'contract-fast', username: 'fast', display_name: 'fast', roles: ['멤버'] }, busy);
  let last = null;
  for (let count = 0; count < 9; count += 1) last = await ask(busy, { message: '안녕' }, fast);
  assert.equal(last.status, 429);
  assert.equal((await last.json()).code, 'rate');

  const off = await ask({ ...realEnv(), VOLT_AI_ENABLED: 'false' }, { message: '금 시세' });
  assert.equal(off.status, 503);
  assert.equal((await off.json()).code, 'off');
  assert.ok(screen.includes("strings(data?.code) === 'off'"));
  // main.js hands the server's fleet flag to the screen, so /auth/me is asked once.
  const main = read('js/main.js');
  assert.ok(main.includes("fleetMember: typeof payload.features?.fleetMember === 'boolean'"));
  assert.ok(main.includes('fleetMember: authState.loggedIn ? authState.fleetMember : false'));
  assert.ok(screen.includes("typeof known.fleetMember === 'boolean'"));

  // The screen's own mapping of these codes.
  assert.match(screen, /code === 'rate'/);
  assert.match(screen, /code === 'user-daily'/);
});
