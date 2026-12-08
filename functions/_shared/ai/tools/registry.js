// VOLT AI — tool registry.
//
// A tool is a deterministic lookup that runs inside the Pages Function. Definition:
//
//   defineTool({
//     name: 'find_ship',                       // snake_case, unique
//     intent: 'ship',                          // optional short label for anonymous counts (default: name)
//     description: { ko: '...', en: '...' },   // one line each; shown to the planner model
//     kinds: ['ship'],                         // entity kinds that make this tool a candidate
//     keywords: [/대여|rent/i],                // optional hints for the shortlist
//     examples: { ko: ['...'], en: ['...'] },  // optional example questions (help text, suggestions)
//     gate: 'member' | 'community' | 'fleet',  // who may use it (default 'member' = any fleet member; see gateAllows)
//     planner: true,                           // false = never offered to the planner (context tools)
//     explain: true,                           // false = never send this result to the explain call
//     quota: true,                             // false = an answer from this tool alone uses no daily quota (site guidance)
//     args: {                                  // every argument the tool accepts
//       ship:  { type: 'id', kind: 'ship', required: true },        // or kinds: [...]; list: 4 for an array
//       focus: { type: 'enum', values: ['overview', 'buy', 'rent'], default: 'overview' },
//       minCargo: { type: 'number', min: 0, max: 100000, integer: true },
//       legalOnly: { type: 'boolean' },
//       query: { type: 'text', maxLength: 60 }                      // search text only, never shown as a fact
//     },
//     fast(q) { return { args: {...}, score: 0.9 } | null },        // rule that needs no model (see planner.js)
//     async run(env, request, args, ctx) {
//       return { blocks, facts, sources, freshness, links, suggestions?, entities?, status?, answer? };
//     }
//   })
//
// run() result:
//   blocks      built with ../blocks.js builders
//   facts       flat values (object or array) the answer rests on; numbers here are the only numbers
//               model prose may use
//   sources     [{ label, detail?, url: '#section', at? }] — written by code, never by a model
//   freshness   { label, at, status?: 'ok' | 'stale' | 'unavailable', ttlSeconds? } or null
//   links       [{ label, hash }] deep links into site screens (blocks.buildHash)
//   suggestions up to 3 follow-up questions built from the data
//   entities    [{ kind, id }] things the answer was about, remembered for follow-ups
//   status      'ok' (default) | 'empty' | 'unavailable' | 'stale' | 'not-found'
//   answer      optional plain-text answer; when absent it is made from the blocks

import { communityToolsRequireMembership } from '../../community-access.js';
import { publicHelperTools } from '../../fleet-access.js';
import { sanitizeBlocks, blocksToText, link, note } from '../blocks.js';
import { getEntity, resolveOne } from '../resolver.js';
import { clip, promptData } from '../text.js';

export const TOOL_TEXT_LIMIT = 1500; // characters of one tool result sent to a model
const ARG_TYPES = new Set(['id', 'enum', 'number', 'boolean', 'text']);
const GATES = new Set(['member', 'community', 'fleet']);

export function defineTool(definition) {
  const tool = { gate: 'member', planner: true, explain: true, quota: true, kinds: [], keywords: [], args: {}, ...definition };
  if (!/^[a-z][a-z0-9_]{2,40}$/.test(tool.name || '')) throw new Error(`Invalid tool name: ${tool.name}`);
  if (typeof tool.run !== 'function') throw new Error(`Tool ${tool.name} has no run()`);
  if (!tool.description?.ko || !tool.description?.en) throw new Error(`Tool ${tool.name} needs description.ko and description.en`);
  if (!GATES.has(tool.gate)) throw new Error(`Tool ${tool.name} has an unknown gate`);
  for (const [key, spec] of Object.entries(tool.args)) {
    if (!/^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(key) || !ARG_TYPES.has(spec?.type)) throw new Error(`Tool ${tool.name}: bad argument ${key}`);
    if (spec.type === 'id' && !spec.kind && !Array.isArray(spec.kinds)) throw new Error(`Tool ${tool.name}: id argument ${key} needs a kind`);
    if (spec.type === 'enum' && !(Array.isArray(spec.values) && spec.values.length)) throw new Error(`Tool ${tool.name}: enum argument ${key} needs values`);
  }
  tool.intent = tool.intent || tool.name;
  return Object.freeze(tool);
}

export function createRegistry(tools) {
  const byName = new Map();
  for (const tool of tools) {
    if (byName.has(tool.name)) throw new Error(`Duplicate tool: ${tool.name}`);
    byName.set(tool.name, tool);
  }
  return {
    list: [...byName.values()],
    get: (name) => byName.get(name) || null,
    available: (env, session) => [...byName.values()].filter((tool) => gateAllows(tool, env, session))
  };
}

// env.ASSETS.fetch does not pass through the site middleware, so the gates are checked here.
// 'community' and 'fleet' only bite when the owner has switched the matching membership rule back on.
// 'member' (the default) is a VOLT AI member, which means the fleet member role and nothing less:
// POST /api/ai/chat already demands it (requireFleetMember), and it is checked again here so that the
// tools reading /data/ai/* never answer someone else if that entrance is ever loosened.
export function gateAllows(tool, env, session) {
  if (tool.gate === 'fleet') return publicHelperTools(env) || session?.fleetAccess?.allowed === true;
  if (tool.gate === 'community') return !communityToolsRequireMembership(env) || session?.communityAccess?.allowed === true;
  return session?.fleetAccess?.allowed === true;
}

function idKinds(spec) {
  return Array.isArray(spec.kinds) ? spec.kinds : [spec.kind];
}

// An id is accepted only if the names index holds it. A name written out instead of an id is looked
// up again in the index; the text itself is never passed on.
// `candidates` (a Set of "kind:id", given for model plans) narrows that further: only the things the
// resolver found in this conversation may be used, so a model cannot steer the answer to something
// the member never named. Fast rules and the state token pass no set and keep the index-wide check.
function checkId(spec, raw, index, candidates) {
  const found = lookUpId(spec, raw, index, !candidates);
  if (found === undefined || !candidates) return found;
  const kinds = idKinds(spec);
  const key = typeof found === 'object' ? `${found.kind}:${found.id}` : `${kinds[0]}:${found}`;
  return candidates.has(key) ? found : undefined;
}

function lookUpId(spec, raw, index, allowName) {
  const kinds = idKinds(spec);
  if (raw && typeof raw === 'object' && typeof raw.id === 'string') {
    return kinds.includes(raw.kind) && getEntity(index, raw.kind, raw.id) ? (kinds.length > 1 ? { kind: raw.kind, id: raw.id } : raw.id) : undefined;
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
  const value = String(raw).trim().slice(0, 120);
  if (!value) return undefined;
  const prefixed = /^([a-z_]+):(.+)$/.exec(value);
  for (const kind of kinds) {
    const id = prefixed && prefixed[1] === kind ? prefixed[2] : value;
    if (getEntity(index, kind, id)) return kinds.length > 1 ? { kind, id } : id;
  }
  if (!allowName) return undefined;
  const found = resolveOne(index, value, kinds);
  if (found) return kinds.length > 1 ? { kind: found.kind, id: found.id } : found.id;
  return undefined;
}

function checkValue(spec, raw, index, candidates) {
  if (raw === null || raw === undefined || raw === '') return undefined;
  switch (spec.type) {
    case 'id': {
      if (!spec.list) return checkId(spec, Array.isArray(raw) ? raw[0] : raw, index, candidates);
      const seen = new Set();
      const out = [];
      for (const item of [].concat(raw).slice(0, 12)) {
        const id = checkId(spec, item, index, candidates);
        const key = typeof id === 'object' ? `${id?.kind}:${id?.id}` : id;
        if (id === undefined || seen.has(key)) continue;
        seen.add(key); out.push(id);
        if (out.length >= spec.list) break;
      }
      return out.length ? out : undefined;
    }
    case 'enum': {
      const value = String(raw).trim().toLowerCase();
      return spec.values.find((option) => String(option).toLowerCase() === value);
    }
    case 'number': {
      const value = typeof raw === 'number' ? raw : typeof raw === 'string' && /^-?\d+(\.\d+)?$/.test(raw.trim().replace(/,/g, '')) ? Number(raw.trim().replace(/,/g, '')) : NaN;
      if (!Number.isFinite(value)) return undefined;
      if (spec.integer && !Number.isInteger(value)) return undefined;
      if (value < (spec.min ?? -Infinity) || value > (spec.max ?? Infinity)) return undefined;
      return value;
    }
    case 'boolean':
      return raw === true || raw === 'true' ? true : raw === false || raw === 'false' ? false : undefined;
    case 'text': {
      if (typeof raw !== 'string') return undefined;
      // promptData() turns control characters into spaces and angle brackets into look-alikes that cannot open a tag.
      const value = promptData(raw, 400).replace(/[‹›]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, spec.maxLength || 60);
      return value || undefined;
    }
    default:
      return undefined;
  }
}

// Returns { ok, args, errors }. Unknown keys are dropped; a bad optional value is dropped; a bad or
// absent required value fails the whole call.
export function validateArgs(tool, rawArgs, index, { candidates = null } = {}) {
  const args = {};
  const errors = [];
  const input = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  for (const [key, spec] of Object.entries(tool.args)) {
    const value = checkValue(spec, input[key], index, candidates);
    if (value !== undefined) args[key] = value;
    else if (spec.required) errors.push(key);
    else if (spec.default !== undefined) args[key] = spec.default;
  }
  return { ok: errors.length === 0, args, errors };
}

// The arguments kept in the conversation state: ids, enums, numbers and booleans. Free text (a search
// phrase taken from the member's words) is never kept, so the state token holds no conversation text.
export function memoryArgs(tool, args) {
  const out = {};
  for (const [key, value] of Object.entries(args || {})) if (tool.args[key] && tool.args[key].type !== 'text') out[key] = value;
  return out;
}

function flatten(value, out, depth = 0) {
  if (value === null || value === undefined || depth > 6 || out.length > 800) return;
  if (typeof value === 'number') { if (Number.isFinite(value)) out.push(value); return; }
  if (typeof value === 'string') { out.push(value.slice(0, 300)); return; }
  if (typeof value === 'boolean') return;
  if (Array.isArray(value)) { for (const item of value) flatten(item, out, depth + 1); return; }
  if (typeof value === 'object') for (const item of Object.values(value)) flatten(item, out, depth + 1);
}

function cleanSources(sources) {
  return (Array.isArray(sources) ? sources : []).slice(0, 4).map((source) => {
    const hash = link('x', source?.url || source?.hash)?.hash;
    return {
      label: clip(String(source?.label ?? ''), 120), ...(source?.detail ? { detail: clip(String(source.detail), 200) } : {}),
      ...(hash ? { url: hash } : {}), ...(source?.at ? { at: String(source.at).slice(0, 40) } : {})
    };
  }).filter((source) => source.label);
}

function cleanFreshness(freshness) {
  if (!freshness || typeof freshness !== 'object') return null;
  return {
    label: clip(String(freshness.label ?? ''), 80), at: freshness.at ? String(freshness.at).slice(0, 40) : null,
    ...(freshness.status ? { status: String(freshness.status).slice(0, 20) } : {}),
    ...(Number.isFinite(freshness.ttlSeconds) ? { ttlSeconds: freshness.ttlSeconds } : {})
  };
}

// Puts whatever run() returned into the fixed shape the pipeline works with.
export function normalizeResult(tool, result, lang = 'ko') {
  const blocks = sanitizeBlocks(result?.blocks);
  const facts = [];
  flatten(result?.facts, facts);
  const out = {
    tool: tool.name, status: typeof result?.status === 'string' ? result.status : 'ok',
    blocks, facts,
    sources: cleanSources(result?.sources), freshness: cleanFreshness(result?.freshness),
    links: (Array.isArray(result?.links) ? result.links : []).map((item) => item && link(item.label, item.hash)).filter(Boolean).slice(0, 4),
    suggestions: (Array.isArray(result?.suggestions) ? result.suggestions : []).filter((item) => typeof item === 'string' && item.trim()).map((item) => clip(item.trim(), 80)).slice(0, 3),
    entities: (Array.isArray(result?.entities) ? result.entities : []).filter((item) => item && typeof item.kind === 'string' && typeof item.id === 'string').slice(0, 8).map((item) => ({ kind: item.kind, id: item.id })),
    answer: typeof result?.answer === 'string' && result.answer.trim() ? result.answer.trim() : null
  };
  if (result?.review) { out.review = result.review; out.actions = result.actions; }
  // Ship ids for the ShipDB comparison window (compare_ships only): ids as the site writes them, nothing else.
  const shipIds = (value, max) => (Array.isArray(value) ? value.filter((id) => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(id)).slice(0, max) : []);
  if (Array.isArray(result?.compareIds)) out.compareIds = shipIds(result.compareIds, 3);
  if (Array.isArray(result?.compareChoices) && result.compareChoices.length) out.compareChoices = shipIds(result.compareChoices, 12);
  const currentBlocks = result?.blocks?.some(block => block?.referenceOnly)
    ? sanitizeBlocks(result.blocks.filter(block => !block?.referenceOnly)) : blocks;
  out.explanationBlocks = currentBlocks;
  out.text = clip(out.answer && !blocks.length ? out.answer : blocksToText(currentBlocks, { maxChars: TOOL_TEXT_LIMIT, lang }), TOOL_TEXT_LIMIT);
  return out;
}

export function gatedResult(tool, lang = 'ko') {
  return normalizeResult(tool, {
    status: 'unavailable',
    blocks: [note('warning', lang === 'en' ? 'This lookup needs the fleet member role on Discord.' : '이 조회는 디스코드의 함대원 역할이 있어야 쓸 수 있습니다.')]
  }, lang);
}

export function failedResult(tool, lang = 'ko') {
  return normalizeResult(tool, {
    status: 'unavailable',
    blocks: [note('warning', lang === 'en' ? 'This lookup is not available right now. Please try again later.' : '지금은 이 자료를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.')]
  }, lang);
}

// One line per tool for the planner prompt: name, what it does, arguments with enums and id kinds.
export function describeTool(tool, lang = 'ko') {
  const parts = Object.entries(tool.args).map(([key, spec]) => {
    let type = spec.type;
    if (spec.type === 'id') type = `id:${idKinds(spec).join('|')}${spec.list ? `[1-${spec.list}]` : ''}`;
    else if (spec.type === 'enum') type = spec.values.join('|');
    else if (spec.type === 'number') type = `number${Number.isFinite(spec.min) || Number.isFinite(spec.max) ? ` ${spec.min ?? ''}..${spec.max ?? ''}` : ''}`;
    return `${key}${spec.required ? '*' : ''}(${type})${spec.description ? ` ${spec.description}` : ''}`;
  });
  return `- ${tool.name}: ${lang === 'en' ? tool.description.en : tool.description.ko}${parts.length ? ` args: ${parts.join(', ')}` : ''}`;
}
