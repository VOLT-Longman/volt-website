// VOLT AI tool — what a ship carries by default and what its hardpoints take
// ("글라디우스 순정 무기 뭐 달려있음", "아스가르드 쉴드 몇 개 들어가고 사이즈 뭐임").
//
// Data: /data/ai/ship-loadouts.json (game files): the top-level hardpoints of each ship (what they
// accept, size range, how many) and every part of the default fit, including parts on gimbals and
// turrets. Part stats are not in this file: the answer points to part_info / find_parts for them.
// A craft carried on a docking collar (the Constellation's P-52 Merlin) is a ship of its own: its
// parts are not in the carrier's list. The answer names the craft and offers its own loadout.

import { defineTool } from './registry.js';
import { table, note, missing, buildHash } from '../blocks.js';
import { loadLoadouts, gameSource, nameOf, pairName, wording, shipVariantNote } from './catalog.js';
import { getEntity } from '../resolver.js';

// Part types a member can ask about, and the group "weapons".
const TYPES = ['WeaponGun', 'Missile', 'MissileLauncher', 'Turret', 'Shield', 'PowerPlant', 'Cooler', 'QuantumDrive', 'JumpDrive', 'Radar', 'EMP',
  'QuantumInterdictionGenerator', 'WeaponMining', 'TractorBeam', 'SalvageHead', 'Bomb', 'BombLauncher'];
const GROUPS = {
  weapons: ['WeaponGun', 'Missile', 'Bomb', 'EMP', 'QuantumInterdictionGenerator'],
  systems: ['Shield', 'PowerPlant', 'Cooler', 'QuantumDrive', 'JumpDrive', 'Radar']
};
const TYPE_NAME = {
  WeaponGun: ['기총', 'Guns'], Missile: ['미사일', 'Missiles'], MissileLauncher: ['미사일 랙', 'Missile racks'], Turret: ['터렛', 'Turrets'], Shield: ['실드', 'Shields'],
  PowerPlant: ['파워 플랜트', 'Power plants'], Cooler: ['쿨러', 'Coolers'], QuantumDrive: ['퀀텀 드라이브', 'Quantum drive'], JumpDrive: ['점프 모듈', 'Jump module'], Radar: ['레이더', 'Radar'],
  EMP: ['EMP', 'EMP'], QuantumInterdictionGenerator: ['퀀텀 차단 제네레이터', 'Quantum interdiction'], WeaponMining: ['채광 레이저 헤드', 'Mining lasers'], TractorBeam: ['트랙터 빔', 'Tractor beams'],
  SalvageHead: ['샐비징 빔', 'Salvage heads'], Bomb: ['폭탄', 'Bombs'], BombLauncher: ['폭탄 발사기', 'Bomb racks'], weapons: ['무장', 'Weapons'], systems: ['주요 부품', 'Systems'], all: ['기본 장착 부품', 'Default fit']
};
const TERM_TYPE = Object.fromEntries(TYPES.map((type) => [`part.${type}`, type]));
const FIT_WORDS = /순정|기본\s*(장착|무장|무기|부품|장비|로드아웃|세팅)|달려\s*있|뭐\s*달|뭐가\s*달|장착\s*(된|돼|되어)|로드아웃|몇\s*개\s*(들어|달|장착)|몇개\s*(들어|달|장착)|슬롯|하드포인트|들어가|\b(loadout|come with|comes with|stock|default|fitted|equipped|hardpoints?|slots?|how many|fits?|mount)\b/i;
const WEAPON_WORDS = /무기|무장|기총|화력|\b(weapons?|guns?|armament)\b/i;

function typeFromQuery(q) {
  const terms = [...new Set(q.of('term').map(entity => TERM_TYPE[entity.id]).filter(Boolean))];
  if (terms.length > 1) return terms.every(type => GROUPS.systems.includes(type)) ? 'systems' : 'all';
  if (terms.length) return terms[0];
  if (q.of('term').some((entity) => entity.id.startsWith('gun.'))) return 'WeaponGun';
  if (q.test(WEAPON_WORDS)) return 'weapons';
  return null;
}

export const shipLoadout = defineTool({
  name: 'ship_loadout',
  intent: 'parts',
  description: {
    ko: '함선 한 척의 기본 장착 부품(순정 무기·실드·파워 플랜트 등)과 하드포인트(받는 부품 종류·크기·개수)를 보여 준다.',
    en: 'Default fit of one ship (stock guns, missiles, shields, power plants, coolers, …) and its hardpoints: what each takes, size and count. Use for "what does X come with" and "what size / how many Y fit on X".'
  },
  kinds: ['ship'],
  keywords: [FIT_WORDS, WEAPON_WORDS, /실드|쉴드|쿨러|파워\s*플랜트|레이더|미사일|shield|cooler|power plant|radar|missile/i],
  examples: { ko: ['글라디우스 순정 무기 뭐 달려있어?', '아스가르드 실드 몇 개 들어가?'], en: ['What weapons does the Gladius come with?'] },
  gate: 'community',
  args: {
    ship: { type: 'id', kind: 'ship', required: true },
    type: { type: 'enum', values: [...TYPES, 'weapons', 'systems', 'all'], default: 'all', description: 'part type or group asked about' }
  },
  fast(q) {
    const ships = q.of('ship');
    if (ships.length > 1) return null;
    const type = typeFromQuery(q);
    // The default quantum drive with its speed is answered by find_ship (it holds the drive numbers).
    if (type === 'QuantumDrive') return null;
    const asks = q.test(FIT_WORDS);
    if (ships.length === 1) {
      if (type && (asks || q.rest.length <= 4)) return { args: { ship: ships[0].id, type }, score: 0.9 };
      if (type) return { args: { ship: ships[0].id, type }, score: 0.8 };
      if (asks && !q.test(/scu|상자|박스|box|crew|승무원|화물/i)) return { args: { ship: ships[0].id, type: 'all' }, score: 0.86 };
      return null;
    }
    // "그럼 실드는?" right after a ship answer.
    const before = [...new Set((q.prev?.entities || []).filter((entity) => entity.kind === 'ship').map((entity) => entity.id))];
    if (before.length === 1 && type && (asks || q.prevCall('ship_loadout')) && !q.entities.some((entity) => !entity.hint) && (q.followUp || q.text.length <= 30)) return { args: { ship: before[0], type }, score: 0.82 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = wording(lang);
    const view = await loadLoadouts(env, ctx);
    const entry = view.get(args.ship);
    const name = nameOf(ctx, 'ship', args.ship);
    const stamp = gameSource(view, lang, tr('함선 기본 로드아웃 · 게임 파일', 'Default ship loadouts · game files'), 'loadout');
    const openLoadout = { label: tr('로드아웃 화면에서 열기', 'Open the loadout editor'), hash: buildHash('loadout') };
    if (!entry) {
      return { status: 'not-found', facts: {}, ...stamp, blocks: [missing(name, tr('기본 로드아웃이 추출되지 않은 함선', 'no default loadout was extracted for this ship'), lang)], links: [openLoadout] };
    }
    const wanted = args.type === 'all' ? null : new Set(GROUPS[args.type] || [args.type]);
    const label = tr(TYPE_NAME[args.type][0], TYPE_NAME[args.type][1]);
    const typeLabel = (type) => (TYPE_NAME[type] ? tr(TYPE_NAME[type][0], TYPE_NAME[type][1]) : type);
    // Hardpoints: a slot counts when it accepts a wanted type (a gun slot is usually "Turret+WeaponGun").
    const slotWanted = wanted ? new Set([...wanted, ...(wanted.has('WeaponGun') ? ['Turret'] : []), ...(wanted.has('Missile') ? ['MissileLauncher'] : []), ...(wanted.has('Bomb') ? ['BombLauncher'] : [])]) : null;
    const slots = entry.slots.filter((slot) => slot.accepts.length && (!slotWanted || slot.accepts.some((type) => slotWanted.has(type))))
      .filter((slot) => wanted || slot.accepts.some((type) => TYPES.includes(type)));
    const fitted = entry.fitted.filter((item) => (wanted ? wanted.has(item.type) : TYPES.includes(item.type) && item.type !== 'Turret' && item.type !== 'MissileLauncher' && item.type !== 'BombLauncher'))
      .sort((left, right) => TYPES.indexOf(left.type) - TYPES.indexOf(right.type) || right.size - left.size);
    // Gun types have Korean patch wording in the names index ("레이저 리피터"); other parts show their part type.
    const kindLabel = (item) => {
      if (lang === 'en') return item.sub || typeLabel(item.type);
      const term = item.type === 'WeaponGun' && item.sub && ctx.index ? getEntity(ctx.index, 'term', `gun.${item.sub}`) : null;
      return term?.ko || (item.type === 'WeaponGun' && item.sub ? item.sub : typeLabel(item.type));
    };
    const blocks = [];
    // "커틀러스 순정 무기": four ships answer to that name. Say which one this is and name the others.
    const variant = shipVariantNote(ctx, args.ship, name);
    if (variant) blocks.push(variant.note);
    const docked = entry.docked.map((id) => ({ id, name: nameOf(ctx, 'ship', id) }));
    const sizeText = (slot) => (slot.minSize === slot.maxSize ? `S${slot.maxSize}` : `S${slot.minSize}–S${slot.maxSize}`);
    if (fitted.length) {
      blocks.push(table(tr(`${name} · 순정 ${label}`, `${name} · stock ${label.toLowerCase()}`), [
        { key: 'name', label: tr('부품', 'Part') }, { key: 'kind', label: tr('종류', 'Type') }, { key: 'size', label: tr('크기', 'Size') }, { key: 'count', label: tr('개수', 'Count'), align: 'right' }
      ], fitted.map((item) => ({ name: pairName(item.ko, item.en, lang, { both: true }), kind: kindLabel(item), size: `S${item.size}`, count: item.count })), { lang }));
      // Parts on a detachable module of the ship (the Drake command module) are the ship's, but not on its hull hardpoints.
      const onModule = fitted.filter((item) => item.module);
      if (onModule.length) {
        const moduleName = pairName(onModule[0].module.ko, onModule[0].module.en, lang);
        const parts = onModule.map((item) => `${pairName(item.ko, item.en, lang)} S${item.size} ×${item.count}`).join(', ');
        blocks.push(note('info', tr(`이 가운데 ${parts}은(는) 분리되는 ${moduleName}에 달린 부품이라 아래 하드포인트 자리 수에는 들어 있지 않습니다.`,
          `Of these, ${parts} sit on the detachable ${moduleName}, so they are not counted in the hardpoints below.`)));
      }
    } else {
      blocks.push(note('info', tr(`${name}: 기본 장착에 ${label} 부품이 없습니다.`, `${name}: no ${label.toLowerCase()} in the default fit.`)));
    }
    if (slots.length) {
      blocks.push(table(tr('하드포인트 (받는 부품 · 크기 · 자리 수)', 'Hardpoints (accepts · size · count)'), [
        { key: 'accepts', label: tr('받는 부품', 'Accepts') }, { key: 'size', label: tr('크기', 'Size') }, { key: 'count', label: tr('자리 수', 'Count'), align: 'right' }
      ], slots.map((slot) => ({ accepts: slot.accepts.map(typeLabel).join(' / '), size: sizeText(slot), count: slot.count })), { lang }));
    }
    if (wanted && (wanted.has('WeaponGun') || wanted.has('Missile'))) {
      blocks.push(note('info', tr('순정 부품 개수에는 짐벌·터렛에 달린 것도 들어 있어, 하드포인트 자리 수와 다를 수 있습니다.', 'The stock part count includes parts on gimbals and turrets, so it can differ from the hardpoint count.')));
    }
    if (docked.length) {
      const craft = docked.map((item) => item.name).join(', ');
      blocks.push(note('info', tr(`도킹 칸에 실려 나오는 ${craft}의 부품은 이 목록에 넣지 않았습니다. 그 기체의 부품은 따로 물어봐 주세요.`,
        `The parts of the ${craft} carried on the docking collar are not in this list. Ask about that craft separately.`)));
    }
    const top = fitted[0];
    const topName = top ? pairName(top.ko, top.en, lang) : '';
    const shield = slots.find((slot) => slot.accepts.includes('Shield'));
    return {
      status: fitted.length || slots.length ? 'ok' : 'empty', blocks,
      facts: {
        ship: name, id: args.ship,
        fitted: fitted.map((item) => ({ name: pairName(item.ko, item.en, lang), en: item.en, type: item.type, size: item.size, count: item.count, ...(item.module ? { module: pairName(item.module.ko, item.module.en, lang) } : {}) })),
        slots: slots.map((slot) => ({ accepts: slot.accepts.join('+'), minSize: slot.minSize, maxSize: slot.maxSize, count: slot.count })),
        docked: docked.map((item) => item.name)
      },
      ...stamp,
      links: [openLoadout, { label: tr('함선DB에서 보기', 'Open Ship DB'), hash: buildHash('ships', { ship: args.ship }) }],
      suggestions: [
        docked[0] ? tr(`${docked[0].name} 순정 ${label} 뭐야?`, `What ${label.toLowerCase()} does the ${docked[0].name} come with?`) : null,
        topName ? tr(`${topName} 스펙 알려줘`, `Show the stats of the ${topName}`) : null,
        topName ? tr(`${topName} 어디서 팔아?`, `Where is the ${topName} sold?`) : null,
        shield && args.type !== 'Shield' ? tr(`S${shield.maxSize} 실드 중에 HP 제일 높은 거`, `Which S${shield.maxSize} shield has the most HP?`) : null,
        args.type === 'Shield' && shield ? tr(`S${shield.maxSize} 실드 중에 HP 제일 높은 거`, `Which S${shield.maxSize} shield has the most HP?`) : null
      ].filter(Boolean).slice(0, 3),
      entities: [{ kind: 'ship', id: args.ship }, ...fitted.slice(0, 3).filter((item) => ctx.index && getEntity(ctx.index, 'part', item.guid)).map((item) => ({ kind: 'part', id: item.guid }))]
    };
  }
});
