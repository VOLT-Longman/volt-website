// VOLT AI tool — personal (hand-held) weapons of one class ranked by a stat
// ("저격총 중에 한방 데미지 제일 쎈게 뭐임", "가장 빠른 기관단총").
//
// Data: /data/ai/gear.json (game files). damage = one projectile, all damage types added up;
// rpm = the first fire mode. Skins and editions with the same numbers are one row.
// Shops and prices are not in this file: gear_item asks UEX for one weapon.

import { defineTool } from './registry.js';
import { table, facts, note, buildHash } from '../blocks.js';
import { getEntity } from '../resolver.js';
import { loadGear, gameSource, pairName, nameHas, wording } from './catalog.js';

const KINDS = ['pistol', 'smg', 'rifle', 'lmg', 'hmg', 'shotgun', 'sniper', 'launcher', 'crossbow', 'tool'];
export const WEAPON_KIND = {
  pistol: ['권총', 'pistols'], smg: ['기관단총', 'SMGs'], rifle: ['소총', 'rifles'], lmg: ['경기관총', 'LMGs'], hmg: ['중기관총', 'HMGs'], shotgun: ['산탄총', 'shotguns'],
  sniper: ['저격소총', 'sniper rifles'], launcher: ['발사기', 'launchers'], crossbow: ['석궁', 'crossbows'], tool: ['도구', 'tools'], any: ['개인 무기', 'personal weapons']
};
// stat -> [ko, en, unit, lower is better]
export const WEAPON_STATS = {
  damage: ['한 발 피해', 'Damage per shot', ''], rpm: ['분당 발사 수', 'Rounds per minute', 'rpm'], mag: ['탄창', 'Magazine', '발'], range: ['사거리', 'Range', 'm'],
  speed: ['탄속', 'Projectile speed', 'm/s'], massKg: ['무게', 'Mass', 'kg', true]
};
const SORTS = ['damage', 'rpm', 'mag', 'range', 'speed', 'massKg'];
export const DAMAGE_KO = { physical: '물리', energy: '에너지', distortion: '디스토션', thermal: '열', biochemical: '생화학', stun: '기절' };
const DAMAGE_TYPES = ['physical', 'energy', 'distortion', 'thermal', 'biochemical', 'stun'];
const SUPERLATIVE = /제일|가장|젤|최고|최대|최강|순위|1위|쎈|쎔|쎄|센|강한|높은|큰|빠른|좋은|긴|먼|\b(top|best|most|highest|strongest|fastest|biggest|largest|longest|lightest|hardest)\b/i;
const LIST = /뭐\s*있|뭐뭐|목록|종류|리스트|알려|보여|어떤|\b(list|show|which|what)\b/i;
const OTHER_TOPIC = /설계도|청사진|제작|재료|만들|임무|미션|blueprint|craft|recipe|material|mission|함선|기총|\bship\b/i;

function statFromText(text) {
  if (/탄창|장탄|몇\s*발|\bmag(azine)?\b|rounds/i.test(text)) return 'mag';
  if (/사거리|range|먼|멀리/i.test(text)) return 'range';
  if (/탄속|projectile|velocity/i.test(text)) return 'speed';
  if (/연사|rpm|fire rate|발사\s*속도|빠른|fastest/i.test(text)) return 'rpm';
  if (/가벼운|무게|lightest|weight|mass/i.test(text)) return 'massKg';
  if (/한\s*발|한\s*방|데미지|대미지|피해|화력|쎈|쎔|쎄|센|강한|damage|strong|powerful|hardest/i.test(text)) return 'damage';
  return null;
}

export const findWeapons = defineTool({
  name: 'find_weapons',
  intent: 'gear',
  description: {
    ko: '개인 무기(권총·기관단총·소총·저격소총·산탄총 등)를 종류별로 추려 한 발 피해·연사·탄창·사거리 순으로 보여 준다.',
    en: 'Lists personal (FPS) weapons of one class (pistol, smg, rifle, lmg, hmg, shotgun, sniper, launcher, crossbow) ranked by damage per shot, fire rate, magazine, range, projectile speed or mass.'
  },
  kinds: [],
  keywords: [/권총|기관단총|소총|라이플|저격|스나이퍼|산탄총|샷건|경기관총|개인\s*무기|pistol|smg|rifle|sniper|shotgun|lmg|fps weapon|personal weapon/i, SUPERLATIVE],
  examples: { ko: ['저격총 중에 한 발 피해 제일 센 거', '탄창 제일 큰 경기관총'], en: ['Which sniper rifle hits hardest?'] },
  args: {
    kind: { type: 'enum', values: KINDS, description: 'weapon class; leave out for all classes' },
    sort: { type: 'enum', values: SORTS, default: 'damage' },
    order: { type: 'enum', values: ['desc', 'asc'], description: 'default: best first' },
    damageType: { type: 'enum', values: DAMAGE_TYPES },
    query: { type: 'text', maxLength: 40, description: 'part of a weapon name to search for, when the weapon is not in CANDIDATES' }
  },
  fast(q) {
    if (q.of('weapon').length || q.of('ship').length || q.of('armor').length || q.of('place').length) return null;
    const term = q.of('term').find((entity) => entity.id.startsWith('fps.'));
    if (!term) return null;
    // "저격총 설계도 주는 임무" is about blueprints; "best sniper rifle for bunker missions" is still about the rifle.
    const picks = SUPERLATIVE.test(q.text) || /추천|recommend|suggest|뭐\s*(들|쓸|써)|what (should|to) (i )?(use|bring|take)/i.test(q.text);
    if (OTHER_TOPIC.test(q.text) && !(picks && !/설계도|청사진|제작|재료|만들|blueprint|craft|recipe|material|함선|기총|\bship\b/i.test(q.text))) return null;
    const kind = term.id.slice(4);
    const args = KINDS.includes(kind) ? { kind } : {};
    const sort = statFromText(q.text);
    if (sort) args.sort = sort;
    const type = [[/에너지|레이저|energy|laser/i, 'energy'], [/실탄|물리|ballistic|physical/i, 'physical'], [/디스토션|distortion/i, 'distortion']].find(([pattern]) => pattern.test(q.text));
    if (type) args.damageType = type[1];
    if (/낮은|적은|작은|짧은|최소|약한|\b(lowest|least|smallest|shortest|weakest)\b/i.test(q.text) && sort && !WEAPON_STATS[sort][3]) args.order = 'asc';
    if (SUPERLATIVE.test(q.text) || sort) return { args, score: 0.9 };
    if (LIST.test(q.text)) return { args, score: 0.78 };
    if (/추천|recommend|suggest/i.test(q.text)) return { args, score: 0.7 };
    return { args, score: 0.5 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = wording(lang);
    const view = await loadGear(env, ctx);
    const stamp = gameSource(view, lang, tr('개인 장비 · 게임 파일', 'Personal gear · game files'), 'gear');
    const openGear = { label: tr('개인 장비 화면에서 보기', 'Open personal gear'), hash: buildHash('gear') };
    const sort = SORTS.includes(args.sort) ? args.sort : 'damage';
    const ascending = args.order ? args.order === 'asc' : Boolean(WEAPON_STATS[sort][3]);
    let rows = view.weapons;
    if (args.kind) rows = rows.filter((row) => row.kind === args.kind);
    if (args.damageType) rows = rows.filter((row) => String(row.damageType || '').split('+').includes(args.damageType));
    if (args.query) rows = rows.filter((row) => nameHas(row, args.query));
    const kindName = tr(WEAPON_KIND[args.kind || 'any'][0], WEAPON_KIND[args.kind || 'any'][1]);
    if (!rows.length) return { status: 'empty', facts: { matched: 0 }, ...stamp, links: [openGear], blocks: [note('info', tr(`조건에 맞는 ${kindName}이(가) 자료에 없습니다.`, `No ${kindName} in the data match.`))] };
    const known = rows.filter((row) => typeof row[sort] === 'number').sort((left, right) => (ascending ? left[sort] - right[sort] : right[sort] - left[sort]) || String(left.en).localeCompare(String(right.en)));
    const unknown = rows.filter((row) => typeof row[sort] !== 'number');
    const ranked = [...known, ...unknown];
    const label = (stat) => tr(WEAPON_STATS[stat][0], WEAPON_STATS[stat][1]);
    const stats = ['damage', 'rpm', 'mag', 'range'];
    if (!stats.includes(sort)) stats[3] = sort;
    const columns = [
      { key: 'name', label: tr('무기', 'Weapon') },
      ...(args.kind ? [] : [{ key: 'kindName', label: tr('종류', 'Class') }]),
      ...stats.map((stat) => ({ key: stat, label: label(stat), unit: stat === 'mag' ? tr('발', '') : WEAPON_STATS[stat][2], align: 'right' }))
    ];
    const shown = ranked.slice(0, 8).map((row) => ({ ...row, name: pairName(row.ko, row.en, lang, { both: true }), kindName: tr(WEAPON_KIND[row.kind]?.[0] || row.kind, WEAPON_KIND[row.kind]?.[1] || row.kind) }));
    const blocks = [table(tr(`${kindName} · ${label(sort)} ${ascending ? '낮은 순' : '높은 순'}`, `${kindName} · ${label(sort)}, ${ascending ? 'lowest' : 'highest'} first`), columns, shown, { lang, total: ranked.length })];
    const best = known[0];
    const tied = best ? known.filter((row) => row[sort] === best[sort]) : [];
    if (best) {
      blocks.push(facts(tr('1위', 'Top'), [
        { label: label(sort), value: best[sort], unit: sort === 'mag' ? tr('발', '') : WEAPON_STATS[sort][2], note: sort === 'damage' && best.damageType ? tr(`피해 종류: ${String(best.damageType).split('+').map((type) => DAMAGE_KO[type] || type).join(' + ')}`, `damage type: ${best.damageType}`) : '' },
        { label: tied.length > 1 ? tr(`공동 1위 ${tied.length}종`, `${tied.length} weapons tied`) : tr('무기', 'Weapon'), value: tied.slice(0, 6).map((row) => pairName(row.ko, row.en, lang, { both: true })).join(', ') }
      ], lang));
    }
    if (unknown.length) blocks.push(note('missing', tr(`${label(sort)} 값이 게임 자료에 없는 무기 ${unknown.length}종은 순위 뒤에 두었습니다.`, `${unknown.length} weapons without a ${label(sort)} value in the game data are listed after the ranking.`)));
    blocks.push(note('limit', tr('한 발 피해는 발사체 하나의 피해(피해 종류 합계)이고, 분당 발사 수는 첫 번째 발사 방식 기준입니다. 게임 파일 값이며 게임 안에서 잰 값이 아닙니다.',
      'Damage per shot is one projectile (all damage types added); rounds per minute is the first fire mode. Game-file values, not measured in game.')));
    // Remember the ranked weapons (first = the top one) so "그거 탄창 몇 발이야" works. Only ids the names index knows.
    const remembered = ranked.filter((row) => getEntity(ctx.index, 'weapon', row.id)).slice(0, 3);
    const topName = remembered[0] ? pairName(remembered[0].ko, remembered[0].en, lang) : '';
    return {
      status: 'ok', blocks, ...stamp,
      facts: { kind: args.kind || null, matched: ranked.length, sort, tied: tied.length, weapons: shown.map((row) => ({ name: row.name, en: row.en, damage: row.damage, damageType: row.damageType, rpm: row.rpm, mag: row.mag, range: row.range, [sort]: row[sort] })) },
      links: [openGear],
      suggestions: topName ? [tr(`${topName}에 달 수 있는 조준경 뭐 있어?`, `Which scopes fit the ${topName}?`), tr(`${topName} 어디서 팔아?`, `Where is the ${topName} sold?`)] : [],
      entities: remembered.map((row) => ({ kind: 'weapon', id: row.id }))
    };
  }
});
