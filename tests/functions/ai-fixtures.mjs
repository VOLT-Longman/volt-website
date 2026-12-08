// Shared fixtures for the VOLT AI tests: a tiny names index, a tiny ship database, a stub model.
// No test here calls a real model.

import { namesFromEntries } from '../../functions/_shared/ai/resolver.js';
import { TEST_ENV, createMockDb, createMockKV, jsonRequest, memberCookie } from './helpers.mjs';

// VOLT AI is for fleet members only: the test member holds the role id that aiEnv() names as the fleet role.
export const FLEET_ROLE = '멤버';
export const MEMBER = { sub: 'discord-7', username: 'tester', display_name: '테스터', roles: [FLEET_ROLE] };

export const NAMES = namesFromEntries([
  { kind: 'ship', id: 'c2-hercules', ko: '크루세이더 C2 허큘리스 스타리프터', en: 'C2 Hercules', aliases: ['c2', 'C2 허큘리스', '허큘리스'] },
  { kind: 'ship', id: 'm2-hercules', ko: '크루세이더 M2 허큘리스 스타리프터', en: 'M2 Hercules', aliases: ['m2', '허큘리스'] },
  { kind: 'ship', id: 'cutlass-black', ko: '드레이크 커틀러스 블랙', en: 'Cutlass Black', aliases: ['커틀러스 블랙', '커블랙', '커틀라스 블랙'] },
  { kind: 'ship', id: 'freelancer-max', ko: 'MISC 프리랜서 MAX', en: 'Freelancer MAX', aliases: ['프맥', '프리랜서 맥스'] },
  { kind: 'ship', id: 'prospector', ko: 'MISC 프로스펙터', en: 'Prospector', aliases: ['프로스펙터'] },
  { kind: 'ship', id: 'raft', ko: '아르고 RAFT', en: 'RAFT', aliases: ['raft', '래프트'] },
  { kind: 'ship', id: 'razor', ko: 'MIRAI 레이저', en: 'Razor', aliases: ['레이저'] },
  { kind: 'ship', id: 'ghost-ship', ko: '유령선', en: 'Ghost Ship', aliases: [] },
  { kind: 'commodity', id: 'Gold', ko: '금', en: 'Gold', aliases: [] },
  { kind: 'commodity', id: 'Quantanium', ko: '퀀터늄', en: 'Quantainium', aliases: ['콴타늄', '퀀타늄', 'quantanium'] },
  { kind: 'term', id: 'topic.price', ko: '시세', en: 'Price', aliases: ['가격', '얼마', 'price', 'cost'] },
  { kind: 'term', id: 'gun.Laser Repeater', ko: '레이저 리피터', en: 'Laser repeater', aliases: [] },
  { kind: 'site', id: 'topic:join', ko: '가입', en: 'application', aliases: ['함대 가입', 'join'] },
  { kind: 'site', id: 'tool:routes', ko: '무역 경로', en: 'Trade Routes', aliases: [] }
], { gameVersion: '4.10.test', builtAt: '2026-11-19T00:00:00.000Z' });

export const CANONICAL = {
  schema: 'ships-canonical', gameVersion: '4.10.test', checkedAt: '2026-11-18',
  ships: [
    { id: 'c2-hercules', nameKo: '크루세이더 C2 허큘리스 스타리프터', manufacturer: 'Crusader Industries', role: 'Medium Freight', career: 'Transporter', size: 'S5',
      crewSize: 2, cargoScu: 696, hp: 78400, massKg: 2339240.06, speeds: { scm: 160, navMax: 950 }, dimensions: { length: 70, beam: 94, height: 23 }, fuel: { hydrogenScu: 45, quantumScu: 20.9 }, implemented: true,
      market: { purchase: [{ shop: 'New Deal - Crusader Showroom - Orison', location: 'Orison', price: 18900000 }, { shop: 'Astro Armada - Area 18', location: 'Area 18', price: 18900000 }], rentals: [] } },
    { id: 'm2-hercules', nameKo: '크루세이더 M2 허큘리스 스타리프터', manufacturer: 'Crusader Industries', role: 'Medium Freight / Gun Ship', career: 'Transporter', size: 'S5',
      crewSize: 3, cargoScu: 522, hp: 78400, massKg: null, speeds: { scm: 150, navMax: 940 }, implemented: true,
      market: { purchase: [{ shop: 'New Deal - Teasa Spaceport - Lorville', location: 'Lorville', price: 28009800 }], rentals: [] } },
    { id: 'cutlass-black', nameKo: '드레이크 커틀러스 블랙', manufacturer: 'Drake Interplanetary', role: 'Light Freight / Medium Fighter', career: 'Multi-Role', size: 'S3',
      crewSize: 3, cargoScu: 46, hp: 29760, massKg: 226260, speeds: { scm: 215, navMax: 1115 }, implemented: true,
      market: { purchase: [{ shop: 'New Deal - Teasa Spaceport - Lorville', location: 'Lorville', price: 2010960 }], rentals: [{ shop: 'Traveler Rentals - Everus Harbor', location: 'Everus Harbor', price: 50274 }, { shop: 'Vantage Rentals - Area 18', location: 'Area 18', price: 52920 }] } },
    { id: 'freelancer-max', nameKo: 'MISC 프리랜서 MAX', manufacturer: 'MISC', role: 'Medium Freight', career: 'Transporter', size: 'S3',
      crewSize: 4, cargoScu: 120, hp: 34900, speeds: { scm: 180, navMax: 1000 }, implemented: true,
      market: { purchase: [{ shop: 'New Deal - Teasa Spaceport - Lorville', location: 'Lorville', price: 4039880 }], rentals: [] } },
    { id: 'prospector', nameKo: 'MISC 프로스펙터', manufacturer: 'MISC', role: 'Light Mining', career: 'Industrial', size: 'S2',
      crewSize: 1, cargoScu: 0, hp: 34150, speeds: { scm: 156, navMax: 994 }, implemented: true,
      market: { purchase: [], rentals: [{ shop: 'Vantage Rentals - Lorville', location: 'Lorville', price: 69575 }] } },
    { id: 'raft', nameKo: '아르고 RAFT', manufacturer: 'Argo', role: 'Light Freight', career: 'Transporter', size: 'S3', crewSize: 2, cargoScu: 192, hp: 30000, speeds: {}, implemented: true, market: { purchase: [], rentals: [] } },
    { id: 'razor', nameKo: 'MIRAI 레이저', manufacturer: 'MIRAI', role: 'Racing', career: 'Competition', size: 'S1', crewSize: 1, cargoScu: 0, hp: 4000, speeds: {}, implemented: true, market: { purchase: [], rentals: [] } },
    // A ship whose numbers the game files do not hold: every gap must read "게임 자료에 없음".
    { id: 'ghost-ship', nameKo: '유령선', manufacturer: 'Nobody', role: null, career: null, size: null, crewSize: null, cargoScu: null, hp: null, massKg: null, speeds: {}, implemented: false, market: { purchase: [], rentals: [] } }
  ]
};

const OPERATIONAL = { records: CANONICAL.ships.map((ship) => ({ id: ship.id, syncedAt: '2026-11-18T00:00:00.000Z', gameClass: '' })) };
const PRESENTATION = { records: [['c2-hercules', 'C2 Hercules'], ['m2-hercules', 'M2 Hercules'], ['cutlass-black', 'Cutlass Black'], ['freelancer-max', 'Freelancer MAX'], ['prospector', 'Prospector'], ['raft', 'RAFT'], ['razor', 'Razor'], ['ghost-ship', 'Ghost Ship']].map(([id, name]) => ({ id, name })) };

export function mockAssets(extra = {}) {
  const bodies = {
    '/data/ai/names.json': JSON.stringify(NAMES),
    '/data/canonical/ships-canonical.json': JSON.stringify(CANONICAL),
    '/data/canonical/operational-ships.json': JSON.stringify(OPERATIONAL),
    '/data/canonical/presentation-ships.json': JSON.stringify(PRESENTATION),
    '/data/volt-localization.js': 'window.VOLT_LOCALIZATION = ' + JSON.stringify({ commodities: { Gold: '금' }, ships: {} }) + ';',
    ...extra
  };
  return {
    requested: [],
    async fetch(url) {
      const path = new URL(url).pathname;
      this.requested.push(path);
      const body = bodies[path];
      if (body === undefined || body === null) return new Response('not found', { status: 404 });
      return new Response(body, { status: 200 });
    }
  };
}

function cmsRows(sql) {
  if (sql.includes('FROM events')) return [{ title: 'TSG 합동 작전', date_label: '2099-01-10', event_date: '2099-01-10', status: '예정' }];
  if (sql.includes('FROM notices')) return [{ title: '정비 공지', date: '2026-11-10', tag: '공지' }];
  return [];
}

export function aiEnv(overrides = {}) {
  return {
    ...TEST_ENV,
    VOLT_AI_ENABLED: 'true',
    DISCORD_FLEET_ROLE_ID: FLEET_ROLE,
    RATE_LIMIT_KV: createMockKV(),
    DB: createMockDb(cmsRows),
    ASSETS: mockAssets(),
    ...overrides
  };
}

// A model that answers from a script. `reply(purpose, input, model)` returns text (or throws);
// purpose is 'plan' or 'explain', read off the system prompt. Calls are recorded, never sent anywhere.
export function stubModel(reply, { neurons = 30 } = {}) {
  const calls = [];
  return {
    calls,
    async run(model, input) {
      const system = input.messages[0].content;
      const purpose = system.includes('lookup planner') ? 'plan' : 'explain';
      calls.push({ model, purpose, system, user: input.messages[1].content, input });
      const content = await reply(purpose, input, model);
      return { choices: [{ message: { role: 'assistant', content } }], usage: { prompt_tokens: 500, completion_tokens: 100, neurons } };
    }
  };
}

export async function chat(env, body, { cookie = null, member = MEMBER } = {}) {
  const session = cookie ?? await memberCookie(member, env);
  const pending = [];
  const { onRequestPost } = await import('../../functions/api/ai/chat.js');
  const response = await onRequestPost({ request: jsonRequest('https://volt.ceo/api/ai/chat', { cookie: session, body }), env, waitUntil: (promise) => pending.push(promise) });
  await Promise.all(pending).catch(() => {});
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (_error) { /* an event stream */ }
  return { status: response.status, body: parsed, text, headers: response.headers };
}
