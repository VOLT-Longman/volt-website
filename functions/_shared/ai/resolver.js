// VOLT AI step 0 — deterministic name resolver.
//
// Turns what a member typed ("커블랙이랑 프맥", "c2 어디서 삼", "콴타늄") into entities from the site's own
// names index. Ids used by tools always come from here, never from model-written text.
//
// Index file: /data/ai/names.json, built by scripts/ai/build-ai-indexes.mjs (contract: docs/volt-ai-data.md).
//   kinds: [[kind, count, topicFile], ...]   entities are stored in this kind order
//   e:     [[id, ko, en, extra?], ...]       one row per entity
//   k:     sorted normalised keys (official names, reviewed slang, rule-made aliases, typo variants)
//   r:     r[i] = entity number, or a list of numbers (best first), for k[i]
//   v:     positions in k of vague wordings: several entities of one kind and none singled out
//          (a series word such as "호넷" or "커틀러스"). Absent in hand-made indexes: there every
//          wording with several entities of one kind counts as vague.
// The matcher below is the reference matcher from that build script, copied as its contract allows:
// longest match, left to right, whole words only, with Korean endings ("c2로", "커블랙이랑") allowed
// after a name. A binary search over the sorted keys: nothing is built at load time.
//
// If the file is missing, a ships-only index in the same shape is made from the ship layers the old
// assistant used, so ship questions keep working.

import { loadJsonAsset } from './assets.js';
import { normalizeKey } from './text.js';
import { loadShipLayers } from '../ai-tools.js';

export const NAMES_PATH = '/data/ai/names.json';
const FALLBACK_TTL_MS = 60 * 1000;
const MAX_ENTITIES = 16;
const MAX_ALTERNATIVES = 4;
// Words about a topic or a site screen ("시세", "렌트", "지도"). They are reported as entities but stay
// part of the question text, so keyword rules still see them.
export const HINT_KINDS = new Set(['term', 'site']);
const fallbackCache = new WeakMap();
const prepared = new WeakMap(); // parsed names.json -> index

const PARTICLES = new Set(['이', '가', '은', '는', '을', '를', '의', '에', '에서', '에게', '로', '으로', '와', '과', '랑', '이랑', '하고', '도', '만', '까지', '부터', '보다',
  '이나', '나', '요', '임', '이야', '야', '인데', '에는', '에도', '에선', '으로는', '이란', '란', '이면', '면', '이요', '은요', '는요', '이랑은', '랑은', '로는', '에서는', '에서도', '한테', '이고']);

// ---- index ---------------------------------------------------------------------------------

function prepare(source, origin) {
  const kinds = Array.isArray(source?.kinds) ? source.kinds : [];
  const offsets = [];
  let offset = 0;
  for (const [kind, count] of kinds) { offsets.push({ kind, from: offset, to: offset + count }); offset += count; }
  const valid = Array.isArray(source?.e) && Array.isArray(source?.k) && Array.isArray(source?.r) && source.k.length === source.r.length && offset === source.e.length;
  return {
    origin: valid ? origin : 'empty',
    e: valid ? source.e : [], k: valid ? source.k : [], r: valid ? source.r : [],
    offsets: valid ? offsets : [], kinds: new Set(valid ? offsets.map((item) => item.kind) : []),
    meta: { gameVersion: source?.gameVersion || null, builtAt: source?.builtAt || null, count: valid ? source.e.length : 0 },
    vague: valid && Array.isArray(source.v) ? new Set(source.v) : null,
    // Catalog ships whose class left the game files: [id, name, since build, [normalised names]]. They have no entity (nothing to answer with).
    gone: valid && Array.isArray(source.gone) ? source.gone : [],
    ids: null
  };
}

// Same shape as names.json from a plain list: [{ kind, id, ko, en, aliases: [] }]. Used for the
// ships-only fallback and by tests.
export function namesFromEntries(entries, meta = {}) {
  const order = [];
  const grouped = new Map();
  for (const entry of entries) {
    if (!entry?.kind || !entry?.id) continue;
    if (!grouped.has(entry.kind)) { grouped.set(entry.kind, []); order.push(entry.kind); }
    grouped.get(entry.kind).push(entry);
  }
  const e = [];
  const byKey = new Map();
  for (const kind of order) {
    for (const entry of grouped.get(kind)) {
      const number = e.length;
      e.push(entry.x ? [String(entry.id), entry.ko || '', entry.en || '', entry.x] : [String(entry.id), entry.ko || '', entry.en || '']);
      const names = [entry.ko, entry.en, ...(entry.aliases || [])];
      if (/^[a-z][a-z0-9-]{2,40}$/.test(entry.id)) names.push(entry.id); // "cutlass-black" reads like a name
      for (const name of names) {
        const key = normalizeKey(name);
        if (!key || (key.length < 2 && !/^[가-힣]$/.test(key))) continue;
        if (!byKey.has(key)) byKey.set(key, []);
        if (!byKey.get(key).includes(number)) byKey.get(key).push(number);
      }
    }
  }
  const k = [...byKey.keys()].sort(); // UTF-16 code unit order: the binary search relies on it
  return {
    schema: 1, file: 'names.json', gameVersion: meta.gameVersion || null, builtAt: meta.builtAt || null,
    kinds: order.map((kind) => [kind, grouped.get(kind).length, '']), e, k,
    r: k.map((key) => (byKey.get(key).length === 1 ? byKey.get(key)[0] : byKey.get(key)))
  };
}

export function buildIndex(source, origin = 'names.json') {
  return prepare(source, origin);
}

async function legacyShipIndex(env) {
  const known = fallbackCache.get(env.ASSETS);
  if (known && Date.now() - known.at < FALLBACK_TTL_MS) return known.index;
  let index;
  try {
    const { ships, syncedAt } = await loadShipLayers(env);
    const entries = Object.entries(ships).map(([id, ship]) => {
      const aliases = [].concat(ship.aliases || []).filter(Boolean);
      const classTail = ship.gameClass ? ship.gameClass.split('_').slice(1).join('') : '';
      // The old matcher ignored names shorter than three characters unless they were Hangul.
      const usable = [...aliases, classTail].filter((name) => normalizeKey(name).length >= 3 || /^[가-힣]{2,}$/.test(normalizeKey(name)));
      return { kind: 'ship', id, ko: aliases[0] || '', en: ship.name || id, aliases: usable };
    });
    index = prepare(namesFromEntries(entries, { builtAt: syncedAt }), 'ship-layers');
  } catch (_error) {
    index = prepare(null, 'empty');
  }
  fallbackCache.set(env.ASSETS, { at: Date.now(), index });
  return index;
}

export async function loadIndex(env, meter = null) {
  let source = null;
  try { source = await loadJsonAsset(env, NAMES_PATH, { meter }); } catch (_error) { source = null; }
  if (source && !prepared.has(source)) prepared.set(source, prepare(source, 'names.json'));
  const index = source ? prepared.get(source) : null;
  return index && index.origin !== 'empty' ? index : legacyShipIndex(env);
}

export function resetResolverForTests(env) {
  if (env?.ASSETS) fallbackCache.delete(env.ASSETS);
}

function entityAt(index, number) {
  for (const { kind, from, to } of index.offsets) {
    if (number >= from && number < to) {
      const [id, ko, en, x] = index.e[number];
      return { kind, id, ko: ko || en || '', en: en || ko || '', x: x || '' };
    }
  }
  return null;
}

export function getEntity(index, kind, id) {
  if (!index) return null;
  index.ids ??= new Map();
  let byId = index.ids.get(kind);
  if (!byId) {
    const group = index.offsets.find(entry => entry.kind === kind);
    if (!group) return null;
    byId = new Map();
    for (let i = group.from; i < group.to; i += 1) byId.set(index.e[i][0], i);
    index.ids.set(kind, byId);
  }
  const number = byId.get(id);
  return number === undefined ? null : entityAt(index, number);
}

export function entityName(entity, lang = 'ko') {
  if (!entity) return '';
  return lang === 'en' ? (entity.en || entity.ko || entity.id) : (entity.ko || entity.en || entity.id);
}

// ---- matcher (reference implementation from scripts/ai/build-ai-indexes.mjs) ----------------------

function scanText(text) {
  const source = String(text ?? '').normalize('NFKC').toLowerCase();
  let norm = '';
  // starts[i] = 1 when norm[i] begins a word: after a space or sign, a Latin letter or digit right after
  // Hangul, or Hangul right after a letter-digit code (scu넘는, s3레이저). Hangul after a plain number is a
  // unit (500만), not a word.
  const starts = [];
  const gaps = []; // gaps[i] = 1 when something was dropped (a space, a sign) just before norm[i]
  const at = []; // at[i] = index in `source`
  let previous = '';
  let gap = true;
  let code = false; // the current run of Latin letters and digits holds a letter
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const cls = ch >= 'a' && ch <= 'z' ? 'L' : ch >= '0' && ch <= '9' ? 'D' : ch >= '가' && ch <= '힣' ? 'H' : '';
    if (!cls) { gap = true; continue; }
    if (cls !== 'H' && (gap || previous === 'H')) code = false;
    starts.push(gap || (previous === 'H' && cls !== 'H') || (cls === 'H' && previous !== 'H' && code) ? 1 : 0);
    code = cls === 'L' || (cls === 'D' && code);
    gaps.push(gap ? 1 : 0);
    at.push(i);
    norm += ch;
    previous = cls;
    gap = false;
  }
  return { source, norm, starts, gaps, at };
}

// Longest match, left to right, no overlaps: [{ key, from, to, refs }] with from/to in the lower-cased text.
function matchNames(index, text) {
  const keys = index.k;
  const { source, norm, starts, gaps, at } = scanText(text);
  const wordEnd = (i) => { let j = i; while (j < norm.length && !starts[j]) j += 1; return j; };
  const endOk = (from, to) => {
    if (to - from === 1 && norm[from] === '몰' && /^\s+수(?:\s|$)/u.test(source.slice(at[from] + 1))) return false;
    if (to === norm.length || starts[to]) return true;
    const last = norm[to - 1];
    if (last < '가' || last > '힣') return norm[to] >= '가' && norm[to] <= '힣'; // c2로, 에어리어18에서
    if (to - from <= 2) { for (let n = from + 1; n < to; n += 1) if (gaps[n]) return false; } // "500만 들고" is not 만들
    return to - from >= 3 || PARTICLES.has(norm.slice(to, wordEnd(to)));
  };
  const out = [];
  let i = 0;
  while (i < norm.length) {
    if (!starts[i]) { i += 1; continue; }
    let lo = 0; let hi = keys.length; let best = -1; let bestEnd = -1;
    for (let depth = 0; i + depth < norm.length && lo < hi; depth += 1) {
      const code = norm.charCodeAt(i + depth);
      const codeAt = (n) => (keys[n].length > depth ? keys[n].charCodeAt(depth) : -1);
      let a = lo; let b = hi;
      while (a < b) { const mid = (a + b) >> 1; if (codeAt(mid) < code) a = mid + 1; else b = mid; }
      lo = a; b = hi;
      while (a < b) { const mid = (a + b) >> 1; if (codeAt(mid) <= code) a = mid + 1; else b = mid; }
      hi = a;
      if (lo < hi && keys[lo].length === depth + 1 && endOk(i, i + depth + 1)) { best = lo; bestEnd = i + depth + 1; }
    }
    if (best < 0) { i += 1; continue; }
    const refs = index.r[best];
    out.push({ key: keys[best], position: best, from: at[i], to: at[bestEnd - 1] + 1, refs: Array.isArray(refs) ? refs : [refs] });
    i = bestEnd;
  }
  return { source, matches: out };
}

// "f7c-m mk2", "호넷 마크 2": a mark written after a name that several ships share picks the ships of
// that mark. Returns { list, to } (the narrowed candidates and where the mark ends) or null.
const MARK_AFTER = /^[\s-]*(?:mk|마크)[\s-]*(ii|2|i|1)(?![a-z0-9])/i;
function narrowByMark(list, source, to) {
  const found = MARK_AFTER.exec(source.slice(to));
  if (!found) return null;
  const second = found[1] === 'ii' || found[1] === '2';
  const pattern = second ? /-mk-?(ii|2)(-|$)/ : /-mk-?(i|1)(-|$)/;
  const kept = list.filter((entry) => pattern.test(entry.id));
  return kept.length && kept.length < list.length ? { list: kept, to: to + found[0].length } : null;
}

// ---- resolve -----------------------------------------------------------------------------------

// Every name in a message. One entity per matched wording and kind: the best candidate, with the
// other candidates of that kind listed under `alternatives` (ambiguous = true).
//   entities: [{ kind, id, ko, en, x, name, text, from, to, ambiguous, vague, variants, alternatives, hint }]
//   vague:    the wording does not single out the entity that was picked ("호넷" is twelve ships):
//             a tool must ask which one, or say which one it answered for and name the others.
//   variants: ids of every candidate of that kind when ambiguous (the picked one first), else null.
//   alternatives: [{ id, ko, en, name, of, typed, vague, more }] — the next candidates (at most 4); each
//             also carries the id that was picked (`of`), the words typed, the vague flag and how many
//             further candidates are not listed (`more`), so a tool that only gets this list can still tell.
//   rest / restText: the words that are not part of a name (hint kinds stay in)
export function resolve(index, text, { lang = 'ko', kinds = null } = {}) {
  const { source, matches } = matchNames(index, text);
  const wanted = kinds ? new Set(kinds) : null;
  const entities = [];
  const consumed = [];
  for (const match of matches) {
    const byKind = new Map();
    for (const number of match.refs) {
      const entry = entityAt(index, number);
      if (!entry || (wanted && !wanted.has(entry.kind))) continue;
      if (!byKind.has(entry.kind)) byKind.set(entry.kind, []);
      byKind.get(entry.kind).push(entry);
    }
    let named = false;
    // A category word ("채광 레이저", "실드") that is also a loose alias of many parts is the category,
    // not the first of those parts.
    const category = byKind.has('term');
    let end = match.to;
    for (let [kind, list] of byKind) {
      if (entities.length >= MAX_ENTITIES) break;
      const hint = HINT_KINDS.has(kind);
      if (category && !hint && list.length > 1) continue;
      const marked = kind === 'ship' && list.length > 1 ? narrowByMark(list, source, match.to) : null;
      if (marked) { list = marked.list; end = Math.max(end, marked.to); }
      const first = list[0];
      if (!hint) named = true;
      if (entities.some((known) => known.kind === kind && known.id === first.id)) continue;
      const text = source.slice(match.from, marked ? marked.to : match.to);
      const vague = list.length > 1 && !hint && (index.vague ? index.vague.has(match.position) : true);
      const more = Math.max(0, list.length - 1 - MAX_ALTERNATIVES);
      entities.push({
        kind, id: first.id, ko: first.ko, en: first.en, x: first.x, name: entityName(first, lang),
        text, from: match.from, to: marked ? marked.to : match.to, hint,
        ambiguous: list.length > 1, vague, candidates: list.length > 1 ? list.map((entry) => entry.id) : null,
        alternatives: list.slice(1, 1 + MAX_ALTERNATIVES).map((entry) => ({ id: entry.id, ko: entry.ko, en: entry.en, name: entityName(entry, lang), of: first.id, typed: text, vague, more }))
      });
    }
    if (named) consumed.push([match.from, end]);
  }
  // "허큘리스 a2": the series word alone could be three ships, but one of them is named right there.
  // The vague reading is dropped so the question is about the A2, not about "C2 and A2".
  for (let position = entities.length - 1; position >= 0; position -= 1) {
    const vague = entities[position];
    if (!vague.ambiguous || vague.hint) continue;
    const exact = entities.some((other) => other !== vague && other.kind === vague.kind && !other.ambiguous && vague.candidates.includes(other.id));
    if (exact) entities.splice(position, 1);
  }
  for (const entity of entities) { entity.variants = entity.candidates; delete entity.candidates; }
  let remaining = '';
  let cursor = 0;
  for (const [from, to] of consumed) { remaining += source.slice(cursor, from) + ' '; cursor = to; }
  remaining += source.slice(cursor);
  // A Korean ending left behind by a name ("c2로" -> "로") is not a word of its own.
  const rest = (remaining.match(/[^\s,.!?;:()[\]{}"'“”‘’~·…/\\|<>=+*&^%$#@`]+/g) || []).filter((word) => !PARTICLES.has(word));
  return { entities, rest, restText: rest.join(' ') };
}

// One name -> one entity of the given kinds, or null when nothing or several things match.
// Used to check an id a model wrote as a name.
/** A catalog ship that is no longer in the game files, when the text names it: { id, name, since } (longest name wins), else null. */
export function findGone(index, text) {
  const typed = normalizeKey(text);
  let best = null;
  for (const [id, name, since, keys] of index?.gone || []) {
    for (const key of keys || []) if (key && typed.includes(key) && (!best || key.length > best.key.length)) best = { id, name, since, key };
  }
  return best ? { id: best.id, name: best.name, since: best.since } : null;
}

export function resolveOne(index, text, kinds) {
  const { entities } = resolve(index, text, { kinds });
  const named = entities.filter((entity) => !entity.ambiguous);
  return named.length === 1 && entities.length === 1 ? named[0] : null;
}
