// VOLT AI — answer blocks.
//
// An answer is a list of blocks built by server code from tool results. The page draws them with
// textContent only; every value in a block is already a display string. Numbers a member sees come
// from these builders, never from model text.
//
// Block types (all fields are strings unless noted):
//   { type: 'facts',      title?, items: [{ label, value, missing?: true, note? }] }
//   { type: 'table',      title?, columns: [{ label, align?: 'right' }], rows: [[cell, ...]], total?: number, shown?: number }
//   { type: 'comparison', title?, subjects: [name, ...], rows: [{ label, values: [cell, ...], best?: number }] }
//   { type: 'steps',      title?, items: [{ title, detail? }] }
//   { type: 'list',       title?, items: [{ title, detail?, hash? }] }
//   { type: 'note',       kind: 'info' | 'warning' | 'missing' | 'limit' | 'refusal', text }
//   { type: 'links',      items: [{ label, hash }] }

export const MISSING_TEXT = { ko: '게임 자료에 없음', en: 'Not in the game data' };
export const missingText = (lang) => (lang === 'en' ? MISSING_TEXT.en : MISSING_TEXT.ko);

const MAX_BLOCKS = 12;
const MAX_ITEMS = 24;
const MAX_ROWS = 12;
const MAX_COLUMNS = 6;
const MAX_CELL = 160;
const MAX_TEXT = 600;

// Sections of the site an answer may link to, and the ones that accept "?key=value" after the name.
// Kept in step with VALID_SECTIONS / PARAM_SECTIONS in js/navigation.js ('home' is the page top).
const SECTIONS = new Set(['home', 'about', 'join', 'notices', 'schedule', 'faq', 'policy', 'guide', 'hub', 'ships', 'loadout',
  'trade-planner', 'routes', 'market', 'tours', 'missions', 'fabricator', 'mining', 'hauling', 'starmap', 'gear', 'ai', 'leadership',
  'timeline', 'gallery', 'partner-fleets', 'streamers', 'comms', 'links', 'patch', 'fleet-ships', 'builds']);
const PARAM_SECTIONS = new Set(['ships', 'gear', 'routes', 'market', 'tours', 'missions', 'fabricator', 'mining', 'hauling', 'starmap',
  'notices', 'links', 'patch', 'builds', 'fleet-ships']);

function text(value, max = MAX_CELL) {
  const out = String(value ?? '').replace(/\s+/g, ' ').trim();
  return out.length > max ? out.slice(0, max - 1).trimEnd() + '…' : out;
}

export function isMissing(value) {
  return value === null || value === undefined || value === '' || (typeof value === 'number' && !Number.isFinite(value));
}

// Number for display. Whole numbers get thousands separators; others keep up to `digits` decimals.
export function formatNumber(value, lang = 'ko', digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return value.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: digits });
}

// One display cell: a number with its unit, a string as it is, or the fixed missing-data text.
// A gap in the game files is never shown as 0.
export function cell(value, { unit = '', lang = 'ko', digits = 2 } = {}) {
  if (isMissing(value)) return missingText(lang);
  if (typeof value === 'number') return formatNumber(value, lang, digits) + (unit ? ` ${unit}` : '');
  if (typeof value === 'boolean') return value ? (lang === 'en' ? 'Yes' : '예') : (lang === 'en' ? 'No' : '아니오');
  return text(value) + (unit ? ` ${unit}` : '');
}

// In-page link, in the site's own hash grammar: keys sorted, empty values left out.
export function buildHash(section, params = null) {
  if (!SECTIONS.has(section)) return null;
  if (!params || !PARAM_SECTIONS.has(section)) return `#${section}`;
  const search = new URLSearchParams();
  for (const key of Object.keys(params).sort()) {
    const value = params[key];
    if (value === null || value === undefined || value === '') continue;
    if (!/^[a-z][a-z0-9]{0,11}$/.test(key)) continue;
    search.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const query = search.toString();
  return query ? `#${section}?${query}` : `#${section}`;
}

export function isValidHash(hash) {
  if (typeof hash !== 'string' || hash.length > 300) return false;
  const match = /^#([a-z][a-z-]*)(\?[A-Za-z0-9=&%.,_~+:*'()!-]*)?$/.exec(hash);
  if (!match || !SECTIONS.has(match[1])) return false;
  // ShipDB (js/ships.js, js/ship-rank.js): one ship's detail window, or the comparison table of chosen ships.
  if (match[1] === 'ships' && match[2]) return /^\?ship=[a-z0-9-]{1,80}$/.test(match[2]) || /^\?ids=[a-z0-9-]{1,80}(%2C[a-z0-9-]{1,80}){1,3}&tab=table$/.test(match[2]);
  return !match[2] || PARAM_SECTIONS.has(match[1]);
}

export function link(label, hash) {
  return isValidHash(hash) && text(label, 60) ? { label: text(label, 60), hash } : null;
}

export function facts(title, items, lang = 'ko') {
  const rows = (items || []).filter(Boolean).slice(0, MAX_ITEMS).map((item) => {
    const missing = isMissing(item.value);
    const row = { label: text(item.label, 60), value: cell(item.value, { unit: item.unit, lang, digits: item.digits }) };
    if (missing) row.missing = true;
    if (item.note) row.note = text(item.note, 200);
    return row;
  });
  return { type: 'facts', ...(title ? { title: text(title, 100) } : {}), items: rows };
}

// columns: [{ key, label, unit?, digits?, align? }], rows: objects keyed by column key.
export function table(title, columns, rows, { lang = 'ko', total = null } = {}) {
  const used = (columns || []).slice(0, MAX_COLUMNS);
  const shown = (rows || []).slice(0, MAX_ROWS);
  const block = {
    type: 'table', ...(title ? { title: text(title, 100) } : {}),
    columns: used.map((column) => ({ label: text(column.label, 40), ...(column.align === 'right' ? { align: 'right' } : {}) })),
    rows: shown.map((row) => used.map((column) => cell(row?.[column.key], { unit: column.unit, lang, digits: column.digits })))
  };
  const count = Number.isFinite(total) ? total : (rows || []).length;
  if (count > shown.length) { block.total = count; block.shown = shown.length; }
  return block;
}

// rows: [{ label, unit?, digits?, values: [raw, ...], better?: 'high' | 'low' }]
export function comparison(title, subjects, rows, lang = 'ko') {
  const names = (subjects || []).slice(0, 4).map((name) => text(name, 60));
  return {
    type: 'comparison', ...(title ? { title: text(title, 100) } : {}), subjects: names,
    rows: (rows || []).slice(0, MAX_ITEMS).map((row) => {
      const values = names.map((_, position) => row.values?.[position]);
      const out = { label: text(row.label, 60), values: values.map((value) => cell(value, { unit: row.unit, lang, digits: row.digits })) };
      if (row.better && values.every((value) => typeof value === 'number' && Number.isFinite(value))) {
        const target = row.better === 'low' ? Math.min(...values) : Math.max(...values);
        if (values.filter((value) => value === target).length === 1) out.best = values.indexOf(target);
      }
      return out;
    })
  };
}

export function steps(title, items) {
  return {
    type: 'steps', ...(title ? { title: text(title, 100) } : {}),
    items: (items || []).slice(0, MAX_ITEMS).map((item) => typeof item === 'string' ? { title: text(item, MAX_TEXT) }
      : { title: text(item.title, 200), ...(item.detail ? { detail: text(item.detail, MAX_TEXT) } : {}) })
  };
}

export function list(title, items) {
  return {
    type: 'list', ...(title ? { title: text(title, 100) } : {}),
    items: (items || []).slice(0, MAX_ITEMS).map((item) => {
      if (typeof item === 'string') return { title: text(item, MAX_TEXT) };
      const out = { title: text(item.title, 200) };
      if (item.detail) out.detail = text(item.detail, MAX_TEXT);
      if (item.hash && isValidHash(item.hash)) out.hash = item.hash;
      return out;
    })
  };
}

const NOTE_KINDS = new Set(['info', 'warning', 'missing', 'limit', 'refusal']);
export function note(kind, value) {
  return { type: 'note', kind: NOTE_KINDS.has(kind) ? kind : 'info', text: text(value, MAX_TEXT) };
}

// "<what>: 게임 자료에 없음 (<why>)" — the fixed wording for an extraction gap.
export function missing(what, why, lang = 'ko') {
  return note('missing', `${what ? `${what}: ` : ''}${missingText(lang)}${why ? ` (${why})` : ''}`);
}

export function links(items) {
  return { type: 'links', items: (items || []).map((item) => item && link(item.label, item.hash)).filter(Boolean).slice(0, 6) };
}

// Last line of defence before a block leaves the server: known types, strings only, bounded sizes.
export function sanitizeBlocks(blocks) {
  const out = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (!block || typeof block !== 'object') continue;
    const title = block.title ? { title: text(block.title, 100) } : {};
    if (block.type === 'facts' && Array.isArray(block.items)) {
      out.push({ type: 'facts', ...title, items: block.items.slice(0, MAX_ITEMS).map((item) => ({
        label: text(item?.label, 60), value: text(item?.value), ...(item?.missing ? { missing: true } : {}), ...(item?.note ? { note: text(item.note, 200) } : {}) })) });
    } else if (block.type === 'table' && Array.isArray(block.columns) && Array.isArray(block.rows)) {
      const columns = block.columns.slice(0, MAX_COLUMNS).map((column) => ({ label: text(column?.label, 40), ...(column?.align === 'right' ? { align: 'right' } : {}) }));
      out.push({ type: 'table', ...title, columns,
        rows: block.rows.slice(0, MAX_ROWS).map((row) => columns.map((_, position) => text(Array.isArray(row) ? row[position] : ''))),
        ...(Number.isFinite(block.total) ? { total: block.total, shown: Math.min(block.rows.length, MAX_ROWS) } : {}) });
    } else if (block.type === 'comparison' && Array.isArray(block.subjects) && Array.isArray(block.rows)) {
      const subjects = block.subjects.slice(0, 4).map((name) => text(name, 60));
      out.push({ type: 'comparison', ...title, subjects, rows: block.rows.slice(0, MAX_ITEMS).map((row) => ({
        label: text(row?.label, 60), values: subjects.map((_, position) => text(row?.values?.[position])),
        ...(Number.isInteger(row?.best) && row.best >= 0 && row.best < subjects.length ? { best: row.best } : {}) })) });
    } else if (block.type === 'steps' && Array.isArray(block.items)) {
      out.push({ type: 'steps', ...title, items: block.items.slice(0, MAX_ITEMS).map((item) => ({ title: text(item?.title, 200), ...(item?.detail ? { detail: text(item.detail, MAX_TEXT) } : {}) })) });
    } else if (block.type === 'list' && Array.isArray(block.items)) {
      out.push({ type: 'list', ...title, items: block.items.slice(0, MAX_ITEMS).map((item) => ({
        title: text(item?.title, 200), ...(item?.detail ? { detail: text(item.detail, MAX_TEXT) } : {}), ...(isValidHash(item?.hash) ? { hash: item.hash } : {}) })) });
    } else if (block.type === 'note') {
      out.push(note(block.kind, block.text));
    } else if (block.type === 'links' && Array.isArray(block.items)) {
      const valid = links(block.items);
      if (valid.items.length) out.push(valid);
    }
    if (out.length >= MAX_BLOCKS) break;
  }
  return out;
}

// Plain text of the blocks: the `answer` fallback for old clients, the data-only answer, and the
// text a model is given to explain. `maxChars` cuts on a line boundary.
export function blocksToText(blocks, { maxChars = 4000, lang = 'ko' } = {}) {
  const lines = [];
  for (const block of blocks || []) {
    if (block.type === 'links') continue; // buttons, not part of the answer text
    if (block.title) lines.push(`[${block.title}]`);
    if (block.type === 'facts') for (const item of block.items) lines.push(`${item.label}: ${item.value}${item.note ? ` (${item.note})` : ''}`);
    else if (block.type === 'table') {
      lines.push(block.columns.map((column) => column.label).join(' | '));
      for (const row of block.rows) lines.push(row.join(' | '));
      if (block.total) lines.push(lang === 'en' ? `(${block.shown} of ${block.total} shown)` : `(전체 ${block.total}개 중 ${block.shown}개 표시)`);
    } else if (block.type === 'comparison') {
      lines.push(['', ...block.subjects].join(' | ').trim());
      for (const row of block.rows) lines.push(`${row.label}: ${row.values.join(' | ')}`);
    } else if (block.type === 'steps') {
      for (const [position, item] of block.items.entries()) lines.push(`${position + 1}. ${item.title}${item.detail ? ` — ${item.detail}` : ''}`);
    } else if (block.type === 'list') for (const item of block.items) lines.push(`- ${item.title}${item.detail ? `: ${item.detail}` : ''}`);
    else if (block.type === 'note') lines.push(block.text);
  }
  let out = '';
  for (const line of lines) {
    if (out.length + line.length + 1 > maxChars) { out += (lang === 'en' ? '…(cut)' : '…(생략)'); break; }
    out += (out ? '\n' : '') + line;
  }
  return out;
}

// How many items the blocks list (used to allow "3곳" style counts in model prose).
export function listedCounts(blocks) {
  const counts = new Set();
  for (const block of blocks || []) {
    if (block.type === 'table') { counts.add(block.rows.length); if (block.total) counts.add(block.total); }
    else if (block.type === 'comparison') counts.add(block.subjects.length);
    else if (Array.isArray(block.items)) counts.add(block.items.length);
  }
  counts.delete(0);
  return counts;
}
