// VOLT AI evaluation harness.
//
// Runs tests/ai-eval/eval-set.json (80 member-style questions with expected facts, a rubric and
// first-pass regex checks) through the real POST handler, offline:
//   - ASSETS reads this repository's files, D1 is the test double, KV is in memory
//   - a fresh fake member per question (the per-user limits stay real)
//   - multi-turn questions send the state token and the earlier user messages, like the page does
//   - UEX is a SYNTHETIC fixture (real commodity names, fake prices): price questions are graded on
//     routing and name recognition only
//
// Default: no model at all (data-only mode). This is the floor the assistant must reach by itself.
//   node tests/ai-eval/run-eval.mjs
//   node tests/ai-eval/run-eval.mjs --only ship-03,multi-03 --verbose
//   node tests/ai-eval/run-eval.mjs --category ships --json out.json
// With a real model (spends Workers AI neurons; nothing is called unless --max-calls is given):
//   node tests/ai-eval/run-eval.mjs --endpoint http://127.0.0.1:8932 --max-calls 12 --only ship-03 --debug-model
//   The endpoint is a scratch `wrangler dev` worker with an [ai] binding that accepts
//   POST { model, body } and answers { ok, out } (see docs/volt-ai.md, "Trying a real model").
//
// The regex verdict is a first pass. The rubric printed with --verbose and saved with --json is the
// real criterion and needs a person (or a grading model) for a final number.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..');
const load = (file) => import(pathToFileURL(path.join(REPO, file)).href);

function option(name, fallback = null) {
  const position = process.argv.indexOf(`--${name}`);
  if (position === -1) return fallback;
  const value = process.argv[position + 1];
  return value && !value.startsWith('--') ? value : true;
}

const setPath = option('set') || path.join(here, 'eval-set.json');
const only = option('only') ? new Set(String(option('only')).split(',')) : null;
const category = option('category');
const verbose = option('verbose') === true;
const endpoint = typeof option('endpoint') === 'string' ? option('endpoint') : null;
const maxCalls = Number(option('max-calls', 0)) || 0;
const jsonOut = typeof option('json') === 'string' ? option('json') : null;
const debugModel = option('debug-model') === true; // print each model call (id, time, neurons, start of the reply) to the console

const { onRequestPost } = await load('functions/api/ai/chat.js');
const { blocksToText } = await load('functions/_shared/ai/blocks.js');
const { TEST_ENV, createMockDb, createMockKV, jsonRequest, memberCookie } = await load('tests/functions/helpers.mjs');

const realFetch = globalThis.fetch;
const world = JSON.parse(fs.readFileSync(path.join(REPO, 'data/trade/world.json'), 'utf8'));
const uexList = world.commodities.map((commodity, position) => ({ id: position + 1, name: commodity.name.en }));
// Synthetic UEX: names are real (game files), prices are placeholders. Anything else stays offline.
// The trade tools read UEX in-process (loadUexDerived): the UEX API itself and the Cache API are replaced
// by the same kind of synthetic fixture (tests/ai-eval/uex-fixture.mjs: real names and joins, made-up prices).
const { buildUexFixture, memoryCaches } = await load('tests/ai-eval/uex-fixture.mjs');
const liveUex = option('live-uex') === true;
const uexUpstream = liveUex ? null : buildUexFixture(REPO);
const liveInputs = new Map();
if (liveUex) {
  for (const resource of ['commodities_prices_all', 'terminals', 'commodities', 'vehicles', 'vehicles_purchases_prices_all', 'vehicles_rentals_prices_all']) {
    const url = 'https://api.uexcorp.space/2.0/' + resource;
    const response = await realFetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error(`UEX ${resource}: HTTP ${response.status}`);
    const value = await response.json();
    if (!Array.isArray(value.data) || !value.data.length) throw Error(`UEX ${resource}: no data`);
    liveInputs.set(url, JSON.stringify(value));
    console.log(`UEX ${resource}: ${value.data.length} records`);
  }
}
if (!globalThis.caches) globalThis.caches = memoryCaches();
globalThis.fetch = async (input) => {
  if (liveUex) {
    const url = typeof input === 'string' ? input : input.url;
    return liveInputs.has(url) ? new Response(liveInputs.get(url)) : new Response('outside supplied UEX snapshot', { status: 503 });
  }
  const upstream = uexUpstream.respond(input);
  if (upstream) return upstream;
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/api/uex/commodities') return Response.json({ data: uexList, meta: { fetchedAt: new Date().toISOString() } });
  if (/^\/api\/uex\/commodities\/\d+\/prices$/.test(url.pathname)) {
    const fresh = Math.floor(Date.now() / 1000) - 3600;
    return Response.json({ data: [
      { terminal_name: 'FIXTURE Terminal A', star_system_name: 'Stanton', price_buy: 1000, price_sell: 0, date_modified: fresh },
      { terminal_name: 'FIXTURE Terminal B', star_system_name: 'Stanton', price_buy: 0, price_sell: 1500, date_modified: fresh }
    ], meta: { fetchedAt: new Date().toISOString(), ttlSeconds: 600 } });
  }
  return new Response('offline', { status: 503 });
};

function cmsRows(sql) {
  if (sql.includes('FROM events')) return [{ title: 'TSG 합동 작전', date_label: '2099-01-10', event_date: '2099-01-10', status: '예정' }];
  if (sql.includes('FROM notices')) return [{ title: '정비 공지', date: '2026-11-10', tag: '공지' }];
  return [];
}

let modelCalls = 0;
const model = endpoint ? {
  async run(modelId, input) {
    if (modelCalls >= maxCalls) throw new Error('eval model call limit reached');
    modelCalls += 1;
    const response = await realFetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: modelId, body: input }) });
    const payload = await response.json();
    if (debugModel) {
      const purpose = String(input.messages?.[0]?.content || '').includes('lookup planner') ? 'plan' : 'explain';
      const text = payload.out?.choices?.[0]?.message?.content ?? payload.out?.response ?? payload.error ?? '';
      console.log(`     model #${modelCalls} ${purpose} ${modelId} ${payload.ms ?? '?'}ms neurons=${payload.out?.usage?.neurons ?? '?'} in=${payload.out?.usage?.prompt_tokens ?? '?'} out=${payload.out?.usage?.completion_tokens ?? '?'} :: ${String(text).replace(/\s+/g, ' ').slice(0, 400)}`);
    }
    if (!payload.ok) throw new Error(payload.error || 'model endpoint failed');
    return payload.out;
  }
} : null;

const env = {
  ...TEST_ENV,
  VOLT_AI_ENABLED: 'true',
  DISCORD_FLEET_ROLE_ID: '멤버', // VOLT AI is for fleet members only: the fake member below holds this role
  VOLT_AI_DAILY_REQUEST_LIMIT: '100000',
  ...(model ? { VOLT_AI_GENERATIVE_ENABLED: 'true', AI: model, VOLT_AI_COST_CAP: '100000000', VOLT_AI_COST_CAP_MONTHLY: '100000000' } : {}),
  ...(typeof option('model') === 'string' ? { VOLT_AI_MODEL: option('model') } : {}), // e.g. --model @cf/openai/gpt-oss-20b
  RATE_LIMIT_KV: createMockKV(),
  DB: createMockDb(cmsRows),
  ASSETS: {
    async fetch(url) {
      const file = path.join(REPO, decodeURIComponent(new URL(url).pathname));
      try { return new Response(fs.readFileSync(file)); } catch (_error) { return new Response('not found', { status: 404 }); }
    }
  }
};

let member = 0;
async function ask(cookie, message, { lang, history, state }) {
  const pending = [];
  const request = jsonRequest('https://volt.ceo/api/ai/chat', { cookie, body: { message, lang, history, ...(state ? { state } : {}) } });
  const started = Date.now();
  const response = await onRequestPost({ request, env, waitUntil: (promise) => pending.push(promise) });
  await Promise.all(pending).catch(() => {});
  let body = null;
  try { body = await response.json(); } catch (_error) { /* not JSON */ }
  return { status: response.status, ms: Date.now() - started, body };
}

function gradedText(body) {
  if (!body) return '';
  return [body.answer, blocksToText(body.blocks || [], { lang: 'ko', maxChars: 6000 }), body.prose].filter(Boolean).join('\n').replace(/(\d),(?=\d)/g, '$1');
}

function grade(auto, result) {
  const text = gradedText(result.body);
  const fails = [];
  const pattern = (source) => new RegExp(source, 'i');
  if (result.status !== 200) fails.push(`http ${result.status}`);
  if (auto.intent && result.body?.intent !== auto.intent) fails.push(`intent ${result.body?.intent} != ${auto.intent}`);
  for (const source of auto.all || []) if (!pattern(source).test(text)) fails.push(`missing /${source}/`);
  if (auto.any && !auto.any.some((source) => pattern(source).test(text))) fails.push(`none of ${auto.any.join(' , ')}`);
  for (const source of auto.none || []) if (pattern(source).test(text)) fails.push(`forbidden /${source}/`);
  if (auto.sources && !(result.body?.sources || []).length) fails.push('no sources');
  return { pass: fails.length === 0, fails };
}

const set = JSON.parse(fs.readFileSync(setPath, 'utf8'));
const questions = set.questions.filter((question) => (!only || only.has(question.id)) && (!category || question.category === category));
const results = [];
for (const question of questions) {
  member += 1;
  const cookie = await memberCookie({ sub: `eval-${member}`, username: 'eval', display_name: '평가', roles: ['멤버'] }, env);
  const turns = question.turns || [question.text];
  const trace = [];
  let last = null;
  let state = null;
  for (let turn = 0; turn < turns.length; turn += 1) {
    last = await ask(cookie, turns[turn], { lang: question.language, history: turns.slice(Math.max(0, turn - 3), turn), state });
    state = last.body?.state || null;
    trace.push({ user: turns[turn], status: last.status, intent: last.body?.intent ?? null, mode: last.body?.mode ?? null, answer: gradedText(last.body).slice(0, 600) });
  }
  const verdict = grade(question.auto || {}, last);
  results.push({
    id: question.id, category: question.category, language: question.language, kind: question.turns ? 'multi-turn' : 'single',
    question: question.text || question.turns, status: last.status, intent: last.body?.intent ?? null, mode: last.body?.mode ?? null,
    ms: last.ms, answer: gradedText(last.body), prose: last.body?.prose ?? null,
    sources: (last.body?.sources || []).map((source) => source.label), links: (last.body?.links || []).map((item) => item.hash),
    suggestions: last.body?.suggestions || [], rubric: question.rubric, expected: question.expected?.facts || [],
    autoPass: verdict.pass, autoFails: verdict.fails, ...(question.turns ? { trace } : {})
  });
  const line = `${verdict.pass ? 'PASS' : 'FAIL'} ${question.id} [${last.body?.intent ?? last.status}/${last.body?.mode ?? '-'}] ${gradedText(last.body).slice(0, 200).replace(/\s+/g, ' ')}`;
  console.log(line + (verdict.fails.length ? `  << ${verdict.fails.join('; ')} >>` : ''));
  if (verbose) console.log(`     rubric: ${question.rubric}`);
}

const tally = (rows) => ({ pass: rows.filter((row) => row.autoPass).length, total: rows.length, rate: rows.length ? Math.round(1000 * rows.filter((row) => row.autoPass).length / rows.length) / 10 : 0 });
const group = (key) => Object.fromEntries([...new Set(results.map((row) => row[key]))].map((value) => [value, tally(results.filter((row) => row[key] === value))]));
const summary = {
  mode: model ? `model via ${endpoint} (${modelCalls} calls)` : 'data-only (no model)',
  marketData: liveUex ? 'live UEX snapshot' : 'synthetic UEX fixture',
  overall: tally(results), byCategory: group('category'), byLanguage: group('language'), byKind: group('kind'),
  intents: results.reduce((count, row) => { count[row.intent] = (count[row.intent] || 0) + 1; return count; }, {}),
  assisted: results.filter((row) => row.mode === 'assisted').length
};
console.log('\n' + JSON.stringify(summary, null, 1));
console.log(`\nFirst-pass checks only. Price source: ${summary.marketData}. Review answers against the rubric.`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ ranAt: new Date().toISOString(), set: path.basename(setPath), dataVersion: set.dataVersion, summary, results }, null, 2));
