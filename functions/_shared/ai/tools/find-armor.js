// VOLT AI tool — armour pieces by slot and weight class, ranked by protection, temperature range,
// radiation capacity, storage or mass ("헤비아머 코어 물리방어 몇퍼임", "Which helmet handles the coldest temperature?").
//
// Data: /data/ai/gear.json (game files). cut = damage reduction in % for six damage types;
// temp = lowest / highest temperature in °C; rad = [capacity, clear rate]. Skins with the same
// numbers are one row. Shops and prices: gear_item asks UEX for one piece.

import { defineTool } from './registry.js';
import { table, facts, note, buildHash } from '../blocks.js';
import { getEntity } from '../resolver.js';
import { loadGear, gameSource, pairName, nameHas, wording } from './catalog.js';

const SLOTS = ['helmet', 'core', 'arms', 'legs', 'undersuit', 'backpack'];
const CLASSES = ['light', 'medium', 'heavy'];
export const SLOT_NAME = { helmet: ['헬멧', 'Helmet'], core: ['코어 (몸통)', 'Core'], arms: ['팔', 'Arms'], legs: ['다리', 'Legs'], undersuit: ['언더수트', 'Undersuit'], backpack: ['배낭', 'Backpack'] };
export const CLASS_NAME = { light: ['라이트 아머', 'Light'], medium: ['미디움 아머', 'Medium'], heavy: ['헤비 아머', 'Heavy'], '': ['분류 없음', 'No class'] };
export const CUT_TYPES = ['physical', 'energy', 'distortion', 'thermal', 'biochemical', 'stun'];
// sort -> [ko, en, unit, lower is better, value(row)]
export const ARMOR_STATS = {
  physical: ['물리 피해 감소', 'Physical damage reduction', '%', false, (row) => row.cut?.[0]],
  energy: ['에너지 피해 감소', 'Energy damage reduction', '%', false, (row) => row.cut?.[1]],
  distortion: ['디스토션 피해 감소', 'Distortion damage reduction', '%', false, (row) => row.cut?.[2]],
  thermal: ['열 피해 감소', 'Thermal damage reduction', '%', false, (row) => row.cut?.[3]],
  biochemical: ['생화학 피해 감소', 'Biochemical damage reduction', '%', false, (row) => row.cut?.[4]],
  stun: ['기절 피해 감소', 'Stun damage reduction', '%', false, (row) => row.cut?.[5]],
  tempMin: ['견디는 최저 온도', 'Lowest temperature', '°C', true, (row) => row.temp?.[0]],
  tempMax: ['견디는 최고 온도', 'Highest temperature', '°C', false, (row) => row.temp?.[1]],
  radiation: ['방사선 용량', 'Radiation capacity', '', false, (row) => row.rad?.[0]],
  storage: ['수납공간', 'Storage', 'µSCU', false, (row) => row.storeMicroScu],
  mass: ['무게', 'Mass', 'kg', true, (row) => row.massKg]
};
const SORTS = Object.keys(ARMOR_STATS);
const SUPERLATIVE = /제일|가장|젤|최고|최대|최강|순위|1위|쎈|센|강한|높은|큰|좋은|튼튼|\b(top|best|most|highest|strongest|biggest|largest|coldest|hottest|lightest|lowest)\b/i;
const LIST = /뭐\s*있|뭐뭐|목록|종류|리스트|알려|보여|어떤|\b(list|show|which|what)\b/i;
const VALUE = /몇\s*(퍼|%|프로|도)|얼마|how much|what(?:'s| is) the/i;
const OTHER_TOPIC = /설계도|청사진|제작|재료|만들|임무|미션|파는|팔아|어디서|blueprint|craft|recipe|material|mission|where/i;

function statFromText(text) {
  if (/추위|추운|저온|최저\s*온도|영하|\b(cold|coldest|freezing|lowest temp)/i.test(text)) return 'tempMin';
  if (/더위|더운|고온|최고\s*온도|\b(hot|hottest|heat resist|survive[s]? (?:the )?heat|highest temp)/i.test(text)) return 'tempMax';
  if (/방사선|radiation|\brad\b/i.test(text)) return 'radiation';
  if (/수납|인벤|저장|용량|storage|inventory|capacity/i.test(text)) return 'storage';
  if (/가벼운|무게|lightest|weight|\bmass\b/i.test(text)) return 'mass';
  if (/에너지|energy/i.test(text)) return 'energy';
  if (/디스토션|distortion/i.test(text)) return 'distortion';
  if (/생화학|biochem/i.test(text)) return 'biochemical';
  if (/기절|스턴|stun/i.test(text)) return 'stun';
  if (/열\s*(피해|방어|저항)|화염|thermal/i.test(text)) return 'thermal';
  if (/물리|방어|보호|피해\s*감소|physical|protect|defen|armor rating|damage reduction/i.test(text)) return 'physical';
  return null;
}

export const findArmor = defineTool({
  name: 'find_armor',
  intent: 'gear',
  description: {
    ko: '방어구를 부위(헬멧·코어·팔·다리·언더수트·배낭)와 종류(라이트·미디움·헤비)로 추려 피해 감소·견디는 온도·방사선·수납공간·무게 순으로 보여 준다.',
    en: 'Lists armour pieces by slot (helmet, core, arms, legs, undersuit, backpack) and weight class (light, medium, heavy), ranked by damage reduction (physical, energy, …), temperature range, radiation capacity, storage or mass. Also answers "how much protection does heavy core armour give".'
  },
  kinds: [],
  keywords: [/방어구|갑옷|아머|헬멧|투구|코어|언더수트|배낭|armor|armour|helmet|undersuit|backpack/i, SUPERLATIVE],
  examples: { ko: ['헤비 아머 코어 물리 방어 몇 퍼센트야?', '추위에 제일 강한 헬멧'], en: ['Which helmet handles the coldest temperature?'] },
  args: {
    slot: { type: 'enum', values: SLOTS },
    armorClass: { type: 'enum', values: CLASSES, description: 'weight class' },
    sort: { type: 'enum', values: SORTS, default: 'physical' },
    order: { type: 'enum', values: ['desc', 'asc'], description: 'default: best first' },
    query: { type: 'text', maxLength: 40, description: 'part of an armour name to search for, when the piece is not in CANDIDATES' }
  },
  fast(q) {
    if (q.of('armor').length || q.of('weapon').length || q.of('ship').length || q.of('place').length) return null;
    const terms = q.of('term').filter((entity) => entity.id.startsWith('armor.'));
    if (!terms.length) return null;
    const sort = statFromText(q.text);
    if (OTHER_TOPIC.test(q.text) && !sort) return null;
    const args = {};
    const slot = terms.find((entity) => entity.id.startsWith('armor.slot.'));
    const cls = terms.find((entity) => entity.id.startsWith('armor.cls.'));
    if (slot && SLOTS.includes(slot.id.slice(11))) args.slot = slot.id.slice(11);
    if (cls && CLASSES.includes(cls.id.slice(10))) args.armorClass = cls.id.slice(10);
    if (sort) args.sort = sort;
    if (SUPERLATIVE.test(q.text) || sort || VALUE.test(q.text)) return { args, score: 0.9 };
    if (LIST.test(q.text) && (args.slot || args.armorClass)) return { args, score: 0.78 };
    if (/추천|recommend|suggest/i.test(q.text)) return { args, score: 0.7 };
    return { args, score: 0.5 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = wording(lang);
    const view = await loadGear(env, ctx);
    const stamp = gameSource(view, lang, tr('개인 장비 · 게임 파일', 'Personal gear · game files'), 'gear');
    const openGear = { label: tr('개인 장비 화면에서 보기', 'Open personal gear'), hash: buildHash('gear') };
    const sort = SORTS.includes(args.sort) ? args.sort : 'physical';
    const [koLabel, enLabel, unit, lowBetter, statOf] = ARMOR_STATS[sort];
    const label = tr(koLabel, enLabel);
    const ascending = args.order ? args.order === 'asc' : lowBetter;
    let rows = view.armor;
    if (args.slot) rows = rows.filter((row) => row.slot === args.slot);
    if (args.armorClass) rows = rows.filter((row) => row.cls === args.armorClass);
    if (args.query) rows = rows.filter((row) => nameHas(row, args.query));
    const what = [args.armorClass ? tr(CLASS_NAME[args.armorClass][0], CLASS_NAME[args.armorClass][1]) : null, args.slot ? tr(SLOT_NAME[args.slot][0], SLOT_NAME[args.slot][1]) : tr('방어구', 'armour')].filter(Boolean).join(' ');
    if (!rows.length) return { status: 'empty', facts: { matched: 0 }, ...stamp, links: [openGear], blocks: [note('info', tr(`조건에 맞는 방어구가 자료에 없습니다: ${what}`, `No armour in the data matches: ${what}`))] };
    const known = rows.filter((row) => typeof statOf(row) === 'number').sort((left, right) => (ascending ? statOf(left) - statOf(right) : statOf(right) - statOf(left)) || String(left.en).localeCompare(String(right.en)));
    const unknown = rows.filter((row) => typeof statOf(row) !== 'number');
    const ranked = [...known, ...unknown];
    // How the value spreads over the matching pieces: "29종 모두 40 %" or a count per value.
    const spread = new Map();
    for (const row of known) spread.set(statOf(row), (spread.get(statOf(row)) || 0) + 1);
    const values = [...spread.entries()].sort((left, right) => (ascending ? left[0] - right[0] : right[0] - left[0]));
    const blocks = [];
    if (values.length === 1) {
      blocks.push(facts(tr(`${what} · ${label}`, `${what} · ${label}`), [{ label: tr(`${known.length}종 모두`, `All ${known.length} pieces`), value: values[0][0], unit }], lang));
    } else if (values.length) {
      blocks.push(facts(tr(`${what} · ${label} (값마다 몇 종인지)`, `${what} · ${label} (pieces per value)`), values.slice(0, 6).map(([value, count]) => ({ label: tr(`${count}종`, count === 1 ? '1 piece' : `${count} pieces`), value, unit })), lang));
    }
    const columns = [
      { key: 'name', label: tr('방어구', 'Armour') },
      ...(args.slot ? [] : [{ key: 'slotName', label: tr('부위', 'Slot') }]),
      ...(args.armorClass ? [] : [{ key: 'className', label: tr('종류', 'Class') }]),
      { key: 'value', label, unit, align: 'right' },
      ...(sort.startsWith('temp') ? [{ key: 'tempRange', label: tr('견디는 온도', 'Temperature range') }] : [{ key: 'physical', label: tr('물리 피해 감소', 'Physical reduction'), unit: '%', align: 'right' }].filter(() => sort !== 'physical')),
      { key: 'variants', label: tr('스킨·버전', 'Skins'), unit: tr('종', ''), align: 'right' }
    ];
    const shown = ranked.slice(0, 8).map((row) => ({
      id: row.id, name: pairName(row.ko, row.en, lang, { both: true }), en: row.en, value: statOf(row), physical: row.cut?.[0], variants: row.variants,
      slotName: tr(SLOT_NAME[row.slot]?.[0] || row.slot, SLOT_NAME[row.slot]?.[1] || row.slot), className: tr(CLASS_NAME[row.cls || '']?.[0], CLASS_NAME[row.cls || '']?.[1]),
      tempRange: row.temp ? `${row.temp[0]} ~ ${row.temp[1]} °C` : null
    }));
    blocks.push(table(tr(`${what} · ${label} ${ascending ? '낮은 순' : '높은 순'}`, `${what} · ${label}, ${ascending ? 'lowest' : 'highest'} first`), columns, shown, { lang, total: ranked.length }));
    if (unknown.length) blocks.push(note('missing', tr(`${label} 값이 게임 자료에 없는 방어구 ${unknown.length}종은 순위 뒤에 두었습니다.`, `${unknown.length} pieces without a ${label} value in the game data are listed after the ranking.`)));
    blocks.push(note('limit', tr('게임 파일 값이며 게임 안에서 잰 값이 아닙니다. 같은 수치의 스킨·버전은 한 줄로 묶었습니다.', 'Game-file values, not measured in game. Skins and editions with the same numbers are one row.')));
    const remembered = ranked.filter((row) => getEntity(ctx.index, 'armor', row.id)).slice(0, 3);
    const topName = remembered[0] ? pairName(remembered[0].ko, remembered[0].en, lang) : '';
    return {
      status: 'ok', blocks, ...stamp,
      facts: { slot: args.slot || null, armorClass: args.armorClass || null, matched: ranked.length, sort, spread: values.slice(0, 6), armor: shown.map((row) => ({ name: row.name, en: row.en, value: row.value, physical: row.physical, temp: row.tempRange, variants: row.variants })) },
      links: [openGear],
      suggestions: topName ? [tr(`${topName} 스펙 알려줘`, `Show the stats of the ${topName}`), tr(`${topName} 어디서 팔아?`, `Where is the ${topName} sold?`)] : [],
      entities: remembered.map((row) => ({ kind: 'armor', id: row.id }))
    };
  }
});
