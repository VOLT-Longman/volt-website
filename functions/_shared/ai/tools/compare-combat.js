// VOLT AI — what the ship comparison of the first assistant had and the index-based one lacked:
// stock combat figures, a few spoken names, and the "which F7C?" question.
//
// Stock combat figures come from /data/loadout/stock-comparison.json, the file the ShipDB comparison
// window itself reads (built from the game files by scripts/loadout/build-stock-comparison.mjs): pilot burst
// and sustained DPS, turret burst DPS, shield HP and regeneration, armour HP, all with the ship's
// stock loadout. Nothing is calculated here. A ship the file does not hold shows "게임 자료에 없음".

import { tryJsonAsset } from '../assets.js';
import { missingText } from '../blocks.js';

export const STOCK_PATH = '/data/loadout/stock-comparison.json';
const STOCK_KEYS = ['pilot', 'sustain', 'turret', 'shield', 'regen', 'armor'];
export const MAX_COMPARE_IDS = 3; // the ShipDB comparison window takes three ships

// The ships of the stock file by id, or null when the file is missing or broken.
export async function loadStock(env, ctx) {
  const file = await tryJsonAsset(env, STOCK_PATH, { meter: ctx?.meter });
  return file?.ships && typeof file.ships === 'object' && !Array.isArray(file.ships) ? file.ships : null;
}

// One ship's six figures (a figure that is not a number stays null), or null for an unknown ship.
export function stockOf(catalog, id) {
  const row = catalog && Object.hasOwn(catalog, id) ? catalog[id] : null;
  if (!row || typeof row !== 'object') return null;
  const out = {};
  for (const key of STOCK_KEYS) out[key] = typeof row[key] === 'number' && Number.isFinite(row[key]) ? row[key] : null;
  return out;
}

// Rows for blocks.comparison(), one value per ship in `stocks` (null = no stock data for that ship).
export function stockRows(stocks, lang = 'ko') {
  const tr = (ko, en) => (lang === 'en' ? en : ko);
  const each = (key) => stocks.map((stock) => (stock ? stock[key] : null));
  return [
    { label: tr('조종사 순간 DPS (기본 장착)', 'Pilot burst DPS (stock)'), digits: 1, values: each('pilot'), better: 'high' },
    { label: tr('조종사 지속 DPS (기본 장착)', 'Pilot sustained DPS (stock)'), digits: 1, values: each('sustain'), better: 'high' },
    { label: tr('포탑 순간 DPS (기본 장착)', 'Turret burst DPS (stock)'), digits: 1, values: each('turret'), better: 'high' },
    { label: tr('실드', 'Shield'), unit: 'HP', digits: 1, values: each('shield'), better: 'high' },
    { label: tr('실드 재생 (초당)', 'Shield regeneration'), unit: 'HP/s', digits: 1, values: each('regen'), better: 'high' },
    { label: tr('장갑', 'Armor'), unit: 'HP', digits: 1, values: each('armor'), better: 'high' }
  ];
}

// The same figures as sentences, as the first assistant wrote them: the plain-text answer.
export function combatText(names, stocks, lang = 'ko') {
  const en = lang === 'en';
  const number = new Intl.NumberFormat(en ? 'en-US' : 'ko-KR', { maximumFractionDigits: 1 });
  const fmt = (value) => (value === null || value === undefined ? missingText(lang) : number.format(value));
  const lines = names.map((name, position) => {
    const s = stocks[position];
    if (!s) return en ? `${name} · stock combat figures: ${missingText(lang)}` : `${name} · 기본 장착 전투 수치: ${missingText(lang)}`;
    return en ? `${name} · pilot burst / sustained DPS ${fmt(s.pilot)} / ${fmt(s.sustain)}, turret burst DPS ${fmt(s.turret)}, shield ${fmt(s.shield)} HP (+${fmt(s.regen)} HP/s), armor ${fmt(s.armor)} HP`
      : `${name} · 조종사 순간 / 지속 DPS ${fmt(s.pilot)} / ${fmt(s.sustain)}, 포탑 순간 DPS ${fmt(s.turret)}, 실드 ${fmt(s.shield)} HP (초당 ${fmt(s.regen)} 재생), 장갑 ${fmt(s.armor)} HP`;
  });
  const highlights = [];
  for (const [key, label] of [['sustain', en ? 'pilot sustained DPS' : '조종사 지속 DPS'], ['shield', en ? 'shield HP' : '실드 총량']]) {
    if (stocks.length < 2 || !stocks.every((stock) => typeof stock?.[key] === 'number')) continue;
    const order = stocks.map((stock, position) => [stock[key], position]).sort((left, right) => right[0] - left[0]);
    if (order[0][0] === order[1][0]) continue;
    highlights.push(en ? `Highest ${label}: ${names[order[0][1]]}.` : `${label} 1위는 ${names[order[0][1]]}입니다.`);
  }
  return [...highlights, lines.join('\n')].filter(Boolean).join('\n\n');
}

// Figures for the result's `facts` (the only numbers model prose may repeat), rounded as displayed.
export function stockFacts(stock) {
  if (!stock) return null;
  const out = {};
  for (const key of STOCK_KEYS) out[key] = typeof stock[key] === 'number' ? Math.round(stock[key] * 10) / 10 : null;
  return out;
}

// ---- spoken names and the F7C question ---------------------------------------------------------

// Names members use in a comparison that the first assistant knew by rule. The names index knows
// most of them too; these rules keep the rest working, and keep the older data path working.
const COMPARE_ALIASES = [
  ['f8c-lightning', /라이트닝|\blightning\b/i],
  ['ares-inferno', /인페르노|\binferno\b/i],
  ['ares-ion', /(?<![가-힣])이온|\bion\b/i],
  ['marauder', /머라우더|머라더|머로더|\bmarauder\b/i]
];
export const COMPARING = /비교|차이|compare|\bvs\.?(?![a-z])|versus/i;
const BARE_F7C = /(?<![a-z0-9])f[- ]?7c(?![a-z0-9])/i;

export function aliasShipIds(text) {
  const value = String(text ?? '');
  return COMPARE_ALIASES.filter(([, pattern]) => pattern.test(value)).map(([id]) => id);
}

// True for a single word that one of the alias rules reads ("머라우더"), so it is not reported as unknown.
export function isCompareAlias(word) {
  return aliasShipIds(word).length > 0 || BARE_F7C.test(String(word ?? ''));
}

// What a compare rule needs from one message:
//   ships      ids named in it without doubt (resolver entities first, then alias rules when it is a comparison)
//   among      ids to choose from when a name was written that several ships share and none is singled
//              out ("f7c-m", "슈퍼 호넷", "커틀러스"), next to at least one other ship; else null.
//              The ship the resolver would have picked is never compared silently.
//   chooseF7c  true when "F7C" is written with no variant at all, next to at least one other ship:
//              every F7C is offered, as the first assistant did
//   unclear    the typed words of every such name, when there is no other ship to compare with
export function readCompareQuestion(q) {
  const comparing = COMPARING.test(q.text);
  const vague = q.entities.filter((entity) => entity.kind === 'ship' && entity.vague && Array.isArray(entity.variants) && entity.variants.length > 1);
  const bareEntity = vague.find((entity) => /^f[- ]?7c$/i.test(String(entity.text || '').trim()));
  const seen = new Set();
  const ships = [];
  const add = (id) => { if (!seen.has(id)) { seen.add(id); ships.push(id); } };
  for (const entity of q.entities) if (entity.kind === 'ship' && !vague.includes(entity)) add(entity.id);
  if (comparing) for (const id of aliasShipIds(q.text)) add(id);
  // A narrower shared name ("f7c-m": three ships) is asked about as it is; only a bare "F7C" offers every F7C.
  const pick = vague.find((entity) => entity !== bareEntity);
  const narrowed = pick && ships.length > 0 ? pick.variants.filter((id) => !seen.has(id)).slice(0, 12) : null;
  const among = narrowed && narrowed.length > 1 ? narrowed : null;
  const chooseF7c = !among && (comparing ? BARE_F7C.test(q.text) : Boolean(bareEntity)) && ships.length > 0 && !ships.some((id) => id.startsWith('f7c-'));
  const unclear = !ships.length && vague.length >= 2 ? vague.map((entity) => ({ text: entity.text, variants: entity.variants.slice(0, 12) })) : null;
  return { ships, chooseF7c, among, unclear, comparing };
}

// The answer that asks which variant is meant. `choices` are ship ids, `nameOf(id)` their display names.
// The wording names the F7C Hornet when every choice is one; otherwise it stays general.
export function f7cQuestion({ ships, choices, nameOf, lang = 'ko' }) {
  const en = lang === 'en';
  const hornets = choices.every((id) => id.startsWith('f7c-'));
  const answer = hornets ? (en ? 'Which F7C Hornet variant do you mean?' : '어느 F7C 호넷과 비교할까요? 기종을 골라 주세요.')
    : (en ? 'That name fits several ships. Which one do you want to compare?' : '그 이름에 맞는 기종이 여러 가지예요. 어느 기종과 비교할까요? 골라 주세요.');
  const base = ships.slice(0, 2);
  const first = base[0] ? nameOf(base[0]) : '';
  return {
    answer,
    choices: choices.slice(0, 12),
    compareIds: base,
    title: hornets ? (en ? 'F7C Hornet variants' : 'F7C 호넷 기종') : (en ? 'Ships that name fits' : '그 이름에 맞는 기종'),
    items: choices.slice(0, 12).map((id) => ({ title: nameOf(id) })),
    suggestions: first ? choices.slice(0, 3).map((id) => (en ? `${first} vs ${nameOf(id)}` : `${first} vs ${nameOf(id)} 비교`)) : []
  };
}
