// VOLT AI — small helpers shared by the mission, crafting and mining tools.
//
// Every tool here reads one prebuilt file under /data/ai/ (contract: docs/volt-ai-data.md). Those files
// hold game-file values only: a null (or "") means the game files do not have the value, and the
// answer must say "게임 자료에 없음" (blocks.js writes that text for null), never 0.

import { loadJsonAsset } from '../assets.js';
import { buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';

export const loadTopic = (env, ctx, file) => loadJsonAsset(env, `/data/ai/${file}`, { meter: ctx?.meter || null });

// "ko" may be empty when the Korean patch has no wording of its own: show the English name then.
export const pickName = (lang, ko, en, fallback = '') => (lang === 'en' ? (en || ko || fallback) : (ko || en || fallback));

const columnCache = new WeakMap();
// { columnName: position } for a `cols` array, made once per parsed file.
export function columns(list) {
  if (!columnCache.has(list)) columnCache.set(list, Object.fromEntries(list.map((name, position) => [name, position])));
  return columnCache.get(list);
}

const derived = new WeakMap();
// A value computed once per parsed file (kept as long as the file stays in the isolate cache).
export function once(file, key, make) {
  if (!derived.has(file)) derived.set(file, new Map());
  const store = derived.get(file);
  if (!store.has(key)) store.set(key, make());
  return store.get(key);
}

export const SYSTEM_IDS = { stanton: 'Stanton', pyro: 'Pyro', nyx: 'Nyx' };
const SYSTEM_KO = { stanton: '스탠턴', pyro: '파이로', nyx: '닉스' };
export function systemLabel(ctx, id) {
  const key = String(id || '').toLowerCase();
  const entity = getEntity(ctx?.index, 'system', key);
  if (entity) return entityName(entity, ctx.lang);
  return ctx?.lang === 'en' ? (SYSTEM_IDS[key] || String(id || '')) : (SYSTEM_KO[key] || String(id || ''));
}

export function gameSource(file, lang, label, section, params = null) {
  return {
    label: lang === 'en' ? `${label.en} · game files` : `${label.ko} · 게임 파일`,
    detail: file?.gameVersion ? (lang === 'en' ? `Game version ${file.gameVersion}` : `게임 버전 ${file.gameVersion}`) : '',
    url: buildHash(section, params), at: file?.builtAt || undefined
  };
}

export const gameFreshness = (file, lang) => ({ label: lang === 'en' ? 'Game data built' : '게임 자료 기준', at: file?.builtAt || null });

// Counts values and returns [[value, count], ...] largest first.
export function tally(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts.entries()].sort((left, right) => right[1] - left[1]);
}

// The thing a rule is about: named in this message, else (for a short follow-up) the previous turn's.
// Returns { id, entity, fresh } or null.
export function subject(q, kind) {
  const now = q.of(kind);
  if (now.length) return { id: now[0].id, entity: now[0], fresh: true };
  if (!q.prev || q.entities.some((entity) => !entity.hint)) return null;
  if (!(q.followUp || q.text.length <= 30)) return null;
  const before = (q.prev.entities || []).filter((entity) => entity.kind === kind);
  return before.length ? { id: before[0].id, entity: before[0], fresh: false } : null;
}

// Every candidate of a kind the resolver found in this message, the alternatives of an ambiguous
// wording included ("주니어" is a rank on several ladders).
export function candidates(q, kind) {
  const out = [];
  for (const entity of q.of(kind)) {
    out.push(entity.id);
    for (const other of entity.alternatives || []) out.push(other.id);
  }
  return out;
}

export const unitLabel = (lang, unit) => (unit === 'pc' ? (lang === 'en' ? 'pcs' : '개') : 'SCU');
