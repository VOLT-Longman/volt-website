// VOLT AI tool — ship parts of one type, filtered by size / grade / class / gun type and ranked by a
// stat ("S2 쉴드 중에 hp 제일 높은거", "s3 레이저 리피터 중에 한발 데미지 젤 쎈거").
//
// Data: /data/ai/parts.json (game files). alpha / dps / sustainDps / range of guns are calculated the
// way the loadout screen calculates them and are labelled "계산값". Shops and prices are not in this
// file: part_info asks UEX for one part.

import { defineTool } from './registry.js';
import { table, facts, note, buildHash } from '../blocks.js';
import { getEntity } from '../resolver.js';
import { loadParts, gameSource, pairName, nameHas, wording } from './catalog.js';
import { readSize } from './words.js';

// stat -> [ko label, en label, unit, lower is better]
export const PART_STATS = {
  shieldHp: ['실드 HP', 'Shield HP', 'HP'], regen: ['초당 재생', 'Regen per second', 'HP/s'], downDelay: ['꺼진 뒤 재생 대기', 'Delay after going down', 's', true], damageDelay: ['피격 뒤 재생 대기', 'Delay after a hit', 's', true],
  alpha: ['한 발 피해 (계산값)', 'Damage per shot (calculated)', ''], dps: ['DPS (계산값)', 'DPS (calculated)', ''], sustainDps: ['지속 DPS (계산값)', 'Sustained DPS (calculated)', ''],
  rpm: ['분당 발사 수', 'Rounds per minute', 'rpm'], speed: ['속도', 'Speed', 'm/s'], range: ['사거리 (계산값)', 'Range (calculated)', 'm'], ammo: ['탄약', 'Ammo', ''],
  spool: ['스풀 시간', 'Spool time', 's', true], cooldown: ['재사용 대기', 'Cooldown', 's', true], fuelPerGm: ['연료 소모 (Gm당)', 'Fuel per Gm', '', true],
  powerGen: ['전력 생산', 'Power output', ''], coolGen: ['냉각량', 'Cooling', ''],
  damage: ['피해', 'Damage', ''], lockTime: ['조준 고정 시간', 'Lock time', 's', true], rangeMin: ['최소 사거리', 'Min range', 'm'], rangeMax: ['최대 사거리', 'Max range', 'm'], radius: ['반경', 'Radius', 'm'],
  beamDps: ['레이저 출력', 'Laser power', ''], fullRange: ['최적 거리', 'Optimal range', 'm'], zeroRange: ['최대 거리', 'Max range', 'm'], instability: ['불안정성', 'Instability', '%', true], resistance: ['저항', 'Resistance', '%', true], window: ['최적 충전 구간', 'Optimal charge window', '%'],
  charge: ['충전 시간', 'Charge time', 's', true], hp: ['부품 내구도', 'Part HP', 'HP'], powerUse: ['전력 사용', 'Power use', '', true], em: ['EM 신호', 'EM signature', '', true], ir: ['IR 신호', 'IR signature', '', true]
};
const SORTS = ['shieldHp', 'regen', 'alpha', 'dps', 'sustainDps', 'rpm', 'range', 'speed', 'spool', 'cooldown', 'fuelPerGm', 'powerGen', 'coolGen', 'damage', 'lockTime', 'rangeMax', 'radius', 'beamDps', 'hp', 'powerUse', 'em', 'ir'];
// Per type: the default ranking stat and the stat columns shown (name and size always lead).
const VIEW = {
  Shield: ['shieldHp', ['grade', 'shieldHp', 'regen', 'powerUse']], WeaponGun: ['dps', ['gunType', 'alpha', 'dps', 'rpm']], QuantumDrive: ['speed', ['grade', 'speed', 'spool', 'cooldown']],
  PowerPlant: ['powerGen', ['grade', 'class', 'powerGen']], Cooler: ['coolGen', ['grade', 'class', 'coolGen']], Missile: ['damage', ['tracking', 'damage', 'speed', 'lockTime']],
  Bomb: ['damage', ['damage', 'radius']], WeaponMining: ['beamDps', ['beamDps', 'fullRange', 'instability', 'resistance']],
  QuantumInterdictionGenerator: ['range', ['range', 'charge', 'cooldown']], EMP: ['damage', ['damage', 'radius', 'charge', 'cooldown']]
};
const FALLBACK_VIEW = ['hp', ['grade', 'class', 'hp', 'powerUse']];
const PART_TYPES = ['WeaponGun', 'Shield', 'QuantumDrive', 'PowerPlant', 'Cooler', 'Missile', 'Bomb', 'Radar', 'WeaponMining', 'MiningModifier', 'QuantumInterdictionGenerator', 'EMP',
  'SalvageHead', 'SalvageModifier', 'TractorBeam', 'JumpDrive', 'Turret', 'MissileLauncher', 'BombLauncher'];
const GUN_TYPES = ['Laser Repeater', 'Laser Cannon', 'Ballistic Repeater', 'Ballistic Cannon', 'Ballistic Gatling', 'Laser Scattergun', 'Ballistic Scattergun', 'Distortion Repeater', 'Distortion Cannon',
  'Distortion Scattergun', 'Neutron Cannon', 'Neutron Repeater', 'Plasma Cannon', 'Plasma Repeater', 'Plasma Scattergun', 'Tachyon Cannon', 'Mass Driver Cannon', 'Laser Gatling', 'Laser Beam', 'Rocket Pod'];
const CLASSES = ['Military', 'Civilian', 'Industrial', 'Stealth', 'Competition'];
const COLUMN_NAME = { grade: ['등급', 'Grade'], class: ['분류', 'Class'], gunType: ['무기 종류', 'Gun type'], tracking: ['추적 방식', 'Tracking'] };

const SUPERLATIVE = /제일|가장|젤|최고|최대|최강|순위|1위|쎈|센|강한|높은|큰|빠른|좋은|\b(top|best|most|highest|strongest|fastest|biggest|largest|lowest|least)\b/i;
const LIST = /뭐\s*있|뭐뭐|목록|종류|리스트|알려|보여|어떤|\b(list|show|which|what)\b/i;
const LOWEST = /낮은|적은|작은|짧은|최소|가벼운|\b(lowest|least|smallest|shortest|weakest)\b/i;
const OTHER_TOPIC = /설계도|청사진|제작|재료|만들|임무|미션|평판|blueprint|craft|recipe|material|mission|contract/i;

// The stat a question asks about, for one part type. null = the type's default.
function statFromText(type, text) {
  const has = (pattern) => pattern.test(text);
  if (type === 'Shield') return has(/재생|회복|regen|recharge/i) ? 'regen' : has(/hp|체력|내구|용량|튼튼|단단|capacity|strong|tank/i) ? 'shieldHp' : null;
  if (type === 'WeaponGun') {
    if (has(/한\s*발|한\s*방|알파|alpha|per shot|one shot/i)) return 'alpha';
    if (has(/지속|sustain/i)) return 'sustainDps';
    if (has(/dps|초당/i)) return 'dps';
    if (has(/사거리|range/i)) return 'range';
    if (has(/탄속|projectile|velocity/i)) return 'speed';
    if (has(/연사|rpm|fire rate|발사\s*속도/i)) return 'rpm';
    return null;
  }
  if (type === 'QuantumDrive') return has(/스풀|spool/i) ? 'spool' : has(/쿨|재사용|cooldown/i) ? 'cooldown' : has(/연료|효율|fuel|efficien/i) ? 'fuelPerGm' : has(/빠른|속도|fast|speed|quick/i) ? 'speed' : null;
  if (type === 'Missile') return has(/조준|락|lock/i) ? 'lockTime' : has(/사거리|range/i) ? 'rangeMax' : has(/속도|빠른|speed|fast/i) ? 'speed' : null;
  if (has(/전력\s*(사용|소모)|power (use|draw)/i)) return 'powerUse';
  if (has(/내구|체력|\bhp\b/i)) return 'hp';
  return null;
}

export const findParts = defineTool({
  name: 'find_parts',
  intent: 'parts',
  description: {
    ko: '함선 부품(실드·기총·퀀텀 드라이브·파워 플랜트·쿨러·미사일 등)을 종류·크기·등급으로 추려 원하는 수치 순으로 보여 준다.',
    en: 'Lists ship parts of one type (shield, gun, quantum drive, power plant, cooler, missile, …) filtered by size, grade, class or gun type and ranked by a stat. Use for "best / highest / fastest S2 shield" style questions.'
  },
  kinds: [],
  keywords: [/실드|쉴드|기총|리피터|캐논|개틀링|스캐터건|퀀텀\s*드라이브|파워\s*플랜트|쿨러|미사일|레이더|부품|shield|repeater|cannon|gatling|scattergun|quantum drive|power plant|cooler|missile|component/i, SUPERLATIVE],
  examples: { ko: ['S2 실드 중에 HP 제일 높은 거', 'S3 레이저 리피터 중에 한 발 피해 제일 센 거'], en: ['Which S2 shield has the most HP?', 'fastest size 1 quantum drive'] },
  gate: 'community',
  args: {
    type: { type: 'enum', values: PART_TYPES, description: 'needed unless query is given' },
    query: { type: 'text', maxLength: 40, description: 'part of a part name to search for, when the part is not in CANDIDATES' },
    size: { type: 'number', min: 0, max: 12, integer: true },
    gunType: { type: 'enum', values: GUN_TYPES, description: 'only for type WeaponGun' },
    grade: { type: 'enum', values: ['A', 'B', 'C', 'D'] },
    partClass: { type: 'enum', values: CLASSES },
    sort: { type: 'enum', values: SORTS, description: 'stat to rank by; default depends on the type' },
    order: { type: 'enum', values: ['desc', 'asc'], description: 'default: best first' }
  },
  fast(q) {
    // A ship, a named part or a place in the question belongs to ship_loadout, part_info or the place tools.
    if (q.of('ship').length || q.of('part').length || q.of('place').length || OTHER_TOPIC.test(q.text)) return null;
    const terms = q.of('term');
    const gun = terms.find((entity) => entity.id.startsWith('gun.'));
    const part = terms.find((entity) => entity.id.startsWith('part.'));
    const type = gun ? 'WeaponGun' : part ? part.id.slice(5) : null;
    if (!type || !PART_TYPES.includes(type)) return null;
    const args = { type };
    if (gun && GUN_TYPES.includes(gun.id.slice(4))) args.gunType = gun.id.slice(4);
    const size = readSize(q.restText);
    if (size !== null) args.size = size;
    const grade = /(?:^|[^a-z])([abcd])\s*(?:등급|급)|grade\s*([abcd])\b/i.exec(q.text);
    if (grade) args.grade = (grade[1] || grade[2]).toUpperCase();
    const partClass = [[/군용|밀리터리|military/i, 'Military'], [/스텔스|stealth/i, 'Stealth'], [/산업|인더스트리얼|industrial/i, 'Industrial'], [/민간|시빌리언|civilian/i, 'Civilian'], [/경주|컴페티션|competition/i, 'Competition']].find(([pattern]) => pattern.test(q.text));
    if (partClass) args.partClass = partClass[1];
    const sort = statFromText(type, q.text);
    if (sort) args.sort = sort;
    if (LOWEST.test(q.text) && sort && !PART_STATS[sort][3]) args.order = 'asc';
    const superlative = SUPERLATIVE.test(q.text);
    if (superlative || sort) return { args, score: 0.9 };
    if (size !== null || args.grade || args.partClass) return { args, score: 0.8 };
    if (LIST.test(q.text)) return { args, score: 0.78 };
    if (/추천|recommend|suggest/i.test(q.text)) return { args, score: 0.7 };
    return { args, score: 0.5 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = wording(lang);
    const view = await loadParts(env, ctx);
    // A name search without a type looks through every part type and shows the common columns.
    const table_ = args.type ? view.types[args.type] : args.query ? { ko: '', cols: ['guid', 'ko', 'en', 'size', 'grade', 'class', 'hp', 'powerUse'], rows: Object.values(view.types).flatMap((entry) => entry.rows) } : null;
    const stamp = gameSource(view, lang, tr('함선 부품 · 게임 파일', 'Ship parts · game files'), 'loadout');
    const openLoadout = { label: tr('로드아웃 화면에서 열기', 'Open the loadout editor'), hash: buildHash('loadout') };
    const typeName = args.type ? tr(table_?.ko || args.type, getEntity(ctx.index, 'term', `part.${args.type}`)?.en || args.type) : tr('부품', 'parts');
    if (!table_) return { status: 'not-found', facts: {}, ...stamp, blocks: [note('info', tr('어떤 부품을 찾는지 종류(실드, 기총, 퀀텀 드라이브 등)를 알려 주세요.', 'Say which kind of part to look for (shield, gun, quantum drive, …).'))], links: [openLoadout] };

    const [defaultSort, defaultColumns] = VIEW[args.type] || FALLBACK_VIEW;
    const sort = args.sort && table_.cols.includes(args.sort) ? args.sort : defaultSort;
    const ascending = args.order ? args.order === 'asc' : Boolean(PART_STATS[sort]?.[3]);
    let rows = table_.rows;
    if (typeof args.size === 'number') rows = rows.filter((row) => row.size === args.size);
    if (args.gunType && args.type === 'WeaponGun') rows = rows.filter((row) => row.gunType === args.gunType);
    if (args.grade) rows = rows.filter((row) => row.grade === args.grade);
    if (args.partClass) rows = rows.filter((row) => row.class === args.partClass);
    if (args.query) rows = rows.filter((row) => nameHas(row, args.query));
    else rows = rows.filter((row) => !row.unnamed); // parts without a display name (capital-ship internals) are not ranked
    const known = rows.filter((row) => typeof row[sort] === 'number');
    const unknown = rows.filter((row) => typeof row[sort] !== 'number');
    known.sort((left, right) => (ascending ? left[sort] - right[sort] : right[sort] - left[sort]) || String(left.en).localeCompare(String(right.en)));
    const ranked = [...known, ...unknown];

    const gunTerm = args.gunType ? getEntity(ctx.index, 'term', `gun.${args.gunType}`) : null;
    const what = [typeof args.size === 'number' ? `S${args.size}` : null, args.grade ? tr(`${args.grade}등급`, `grade ${args.grade}`) : null, args.partClass || null,
      args.gunType ? tr(gunTerm?.ko || args.gunType, args.gunType) : typeName].filter(Boolean).join(' ');
    if (!ranked.length) {
      return { status: 'empty', facts: { type: args.type, matched: 0 }, ...stamp, links: [openLoadout],
        blocks: [note('info', tr(`조건에 맞는 부품이 자료에 없습니다: ${what}`, `No part in the data matches: ${what}`))] };
    }
    const statLabel = (stat) => (PART_STATS[stat] ? tr(PART_STATS[stat][0], PART_STATS[stat][1]) : COLUMN_NAME[stat] ? tr(COLUMN_NAME[stat][0], COLUMN_NAME[stat][1]) : stat);
    // Columns: name, size (when not filtered), then up to four stat columns with the ranking stat among them.
    const stats = defaultColumns.filter((stat) => table_.cols.includes(stat) && !(stat === 'gunType' && args.gunType) && !(stat === 'grade' && args.grade) && !(stat === 'class' && args.partClass));
    if (!stats.includes(sort)) stats.splice(Math.min(stats.length, 3), stats.length >= 4 ? 1 : 0, sort);
    const columns = [
      { key: 'name', label: tr('부품', 'Part') },
      ...(typeof args.size === 'number' ? [] : [{ key: 'sizeText', label: tr('크기', 'Size') }]),
      ...stats.slice(0, typeof args.size === 'number' ? 5 : 4).map((stat) => ({ key: stat, label: statLabel(stat), unit: PART_STATS[stat]?.[2] || '', align: PART_STATS[stat] ? 'right' : undefined }))
    ];
    const shown = ranked.slice(0, 8).map((row) => ({ ...row, name: pairName(row.ko, row.en, lang, { both: true }), sizeText: `S${row.size}` }));
    const orderName = ascending ? tr('낮은 순', 'lowest first') : tr('높은 순', 'highest first');
    const blocks = [table(tr(`${what} · ${statLabel(sort)} ${orderName}`, `${what} · ${statLabel(sort)}, ${orderName}`), columns, shown, { lang, total: ranked.length })];
    const best = known[0];
    const tied = best ? known.filter((row) => row[sort] === best[sort]) : [];
    if (best) {
      blocks.push(facts(tr('1위', 'Top'), [
        { label: statLabel(sort), value: best[sort], unit: PART_STATS[sort]?.[2] || '' },
        { label: tied.length > 1 ? tr(`공동 1위 ${tied.length}종`, `${tied.length} parts tied`) : tr('부품', 'Part'), value: tied.slice(0, 6).map((row) => pairName(row.ko, row.en, lang, { both: true })).join(', ') }
      ], lang));
    }
    if (unknown.length) blocks.push(note('missing', tr(`${statLabel(sort)} 값이 게임 자료에 없는 부품 ${unknown.length}종은 순위 뒤에 두었습니다.`, `${unknown.length} parts without a ${statLabel(sort)} value in the game data are listed after the ranking.`)));
    if (['alpha', 'dps', 'sustainDps', 'range'].some((stat) => stats.includes(stat))) {
      blocks.push(note('limit', tr('"계산값"은 게임 파일 수치로 로드아웃 화면과 같은 방식으로 계산한 값입니다. 게임 안에서 잰 값이 아닙니다.', '"Calculated" values are computed from game-file numbers the same way as the loadout screen, not measured in game.')));
    }
    const topName = best ? pairName(best.ko, best.en, lang) : pairName(ranked[0].ko, ranked[0].en, lang);
    return {
      status: 'ok', blocks,
      facts: {
        type: args.type, size: args.size ?? null, matched: ranked.length, sort, tied: tied.length,
        parts: shown.map((row) => ({ name: row.name, en: row.en, size: row.size, grade: row.grade, ...Object.fromEntries(stats.map((stat) => [stat, row[stat]])), [sort]: row[sort] }))
      },
      ...stamp,
      links: [openLoadout],
      suggestions: [tr(`${topName} 어디서 팔아?`, `Where is the ${topName} sold?`), tr(`${topName} 스펙 알려줘`, `Show the stats of the ${topName}`)],
      entities: ranked.slice(0, 3).filter((row) => getEntity(ctx.index, 'part', row.guid)).map((row) => ({ kind: 'part', id: row.guid }))
    };
  }
});
