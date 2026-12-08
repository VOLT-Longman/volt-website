// VOLT AI tool — one personal weapon, armour piece or weapon attachment: its numbers, the
// attachments that fit a weapon, how many skins it has and where it is sold; or two or three of the
// same kind side by side ("p4-ar에 달 수 있는 스코프", "FS-9 탄창 몇 발", "그거 어디서 팔아").
//
// Numbers: /data/ai/gear.json (game files). Attachments and what fits which weapon come from the
// fleet-only attachment data, so that part is checked against the fleet gate here.
// Shops and prices: UEX item prices, asked in-process, joined by the game record ids of every skin
// of the piece; the cheapest row per shop is shown with the day it was reported.
// Skin names are not in the index: the answer gives the count and links to the gear screen.

import { defineTool, gateAllows } from './registry.js';
import { facts, comparison, list, note, missing, buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadGear, gameSource, itemOffers, pairName, wording, GEAR_UEX_CATEGORY } from './catalog.js';
import { offerBlocks, offerSource } from './part-info.js';
import { WEAPON_KIND, DAMAGE_KO } from './find-weapons.js';
import { SLOT_NAME, CLASS_NAME, CUT_TYPES, ARMOR_STATS } from './find-armor.js';

const KINDS = ['weapon', 'armor', 'attachment'];
const ATTACH_KINDS = ['optics', 'barrel', 'underbarrel', 'magazine'];
const BUY = /어디서\s*(사|삼|살|구매|구입|팔|파|구해|얻)|파는\s*(곳|데)|판매|얼마|가격|구매|구입|살\s*수|사려|\b(price|cost|buy|purchase|sold|sell|sells|how much|where (can|do) i (buy|get|find))\b/i;
const ATTACH = /달\s*수|달수|부착|장착|맞는|호환|끼울|개조|스코프|조준경|총열|소음기|\b(fits?|attach|attachments?|compatible|mount|scopes?|optics?|sights?|suppressors?|barrels?)\b/i;
const SPECS = /스펙|사양|제원|성능|수치|스탯|데미지|피해|사거리|탄속|연사|탄창|몇\s*발|무게|방어|온도|방사선|수납|스킨|버전|\b(specs?|stats?|damage|range|fire rate|rpm|mag(azine)?|rounds|weight|protection|temperature|skins?)\b/i;
const ABOUT = /알려|정보|어때|뭐야|뭔가요|소개|설명|tell me|about|info|what is|describe/i;
const COMPARE = /비교|차이|vs\b|compare|versus|더 나|better/i;
const OTHER_TOPIC = /설계도|청사진|제작|재료|만들|분해|임무|미션|blueprint|craft|recipe|material|dismantle|mission/i;
const MODE_KO = { single: '단발', rapid: '연사', burst: '점사', charged: '충전', beam: '빔', sequence: '순차 발사' };

function attachKindFromQuery(q) {
  const term = q.of('term').map((entity) => (entity.id.startsWith('attach.') ? entity.id.slice(7) : null)).find((kind) => ATTACH_KINDS.includes(kind));
  if (term && term !== 'magazine') return term;
  if (/스코프|조준경|scope|optic|sight/i.test(q.text)) return 'optics';
  if (/소음기|총열|suppress|barrel|compensator/i.test(q.text)) return /하부|under/i.test(q.text) ? 'underbarrel' : 'barrel';
  return term === 'magazine' && q.test(ATTACH) ? 'magazine' : null;
}

export const gearItem = defineTool({
  name: 'gear_item',
  intent: 'gear',
  description: {
    ko: '개인 무기·방어구·부착물 하나의 수치, 무기에 맞는 부착물(조준경·총열·하부·탄창), 스킨 수, UEX 판매처·가격을 보여 주거나 2~3개를 비교한다.',
    en: 'One named personal weapon, armour piece or weapon attachment: stats (focus=overview), the attachments that fit a weapon (focus=attachments, attach=optics|barrel|underbarrel|magazine), or shops and UEX prices (focus=buy). With 2-3 items of one kind: a comparison.'
  },
  kinds: KINDS,
  keywords: [BUY, ATTACH, SPECS],
  examples: { ko: ['P4-AR에 달 수 있는 조준경 뭐 있어?', 'FS-9 경기관총 탄창 몇 발이야?'], en: ['What is the mag size and fire rate of the FS-9 LMG?'] },
  args: {
    items: { type: 'id', kinds: KINDS, list: 3, required: true },
    focus: { type: 'enum', values: ['overview', 'attachments', 'buy'], default: 'overview' },
    attach: { type: 'enum', values: ATTACH_KINDS, description: 'attachment slot, with focus=attachments' }
  },
  fast(q) {
    const seen = new Set();
    const now = q.entities.filter((entity) => KINDS.includes(entity.kind) && !seen.has(entity.id) && seen.add(entity.id)).map((entity) => ({ kind: entity.kind, id: entity.id }));
    const craft = OTHER_TOPIC.test(q.text);
    const attach = attachKindFromQuery(q);
    const focusOf = (kind) => (kind === 'weapon' && (attach || q.test(ATTACH)) ? 'attachments' : q.test(BUY) ? 'buy' : 'overview');
    if (now.length) {
      if (craft) return { args: { items: now.slice(0, 1) }, score: 0.3 };
      const sameKind = now.filter((item) => item.kind === now[0].kind);
      if (sameKind.length >= 2 && (COMPARE.test(q.text) || q.rest.length <= 4)) return { args: { items: sameKind.slice(0, 3) }, score: 0.9 };
      // "P4-AR에 감마 플러스 달 수 있어?" names a weapon and an attachment: show what fits the weapon.
      const weapon = now.find((item) => item.kind === 'weapon');
      const item = weapon || now[0];
      const focus = focusOf(item.kind);
      // With a weapon and an attachment both named, the attachment rides along so the answer can say whether it fits.
      const extra = weapon && focus === 'attachments' ? now.filter((other) => other.kind === 'attachment').slice(0, 2) : [];
      const args = { items: [item, ...extra], focus, ...(focus === 'attachments' && attach ? { attach } : {}) };
      if (focus !== 'overview' || q.test(SPECS)) return { args, score: 0.9 };
      if (q.rest.length <= 2 || (q.rest.length <= 4 && q.test(ABOUT))) return { args, score: 0.8 };
      return { args, score: 0.45 };
    }
    // "그거 탄창 몇 발이야" / "그건 어디서 팔아" right after an answer about a weapon or armour piece.
    const before = (q.prev?.entities || []).filter((entity) => KINDS.includes(entity.kind));
    const prevTool = q.prev?.calls?.[0]?.tool;
    if (before.length && !craft && !q.entities.some((entity) => !entity.hint) && (q.followUp || q.text.length <= 30) && ['gear_item', 'find_weapons', 'find_armor'].includes(prevTool)) {
      const item = { kind: before[0].kind, id: before[0].id };
      const focus = focusOf(item.kind);
      if (focus !== 'overview' || q.test(SPECS)) return { args: { items: [item], focus, ...(focus === 'attachments' && attach ? { attach } : {}) }, score: 0.82 };
    }
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = wording(lang);
    const view = await loadGear(env, ctx);
    const stamp = gameSource(view, lang, tr('개인 장비 · 게임 파일', 'Personal gear · game files'), 'gear');
    const openGear = { label: tr('개인 장비 화면에서 보기', 'Open personal gear'), hash: buildHash('gear') };
    const fleet = gateAllows({ gate: 'fleet' }, env, ctx.session);
    const lookup = (item) => (item.kind === 'weapon' ? view.weapon(item.id) : item.kind === 'armor' ? view.armorPiece(item.id) : view.attachment(item.id));
    const found = args.items.map((item) => ({ kind: item.kind, row: lookup(item) })).filter((item) => item.row);
    if (!found.length) {
      const entity = getEntity(ctx.index, args.items[0].kind, args.items[0].id);
      return { status: 'not-found', facts: {}, ...stamp, links: [openGear], blocks: [missing(entity ? entityName(entity, lang) : tr('이 장비', 'This item'), tr('수치가 추출되지 않은 품목', 'no stats were extracted for this item'), lang)] };
    }
    const full = (row) => pairName(row.ko, row.en, lang, { both: true });
    const short = (row) => pairName(row.ko, row.en, lang);
    const damageType = (row) => (lang === 'en' ? row.damageType : String(row.damageType || '').split('+').map((type) => DAMAGE_KO[type] || type).join(' + ')) || null;
    const modes = (row) => String(row.modes || '').split(' ').filter(Boolean).map((mode) => { const [kind, rpm] = mode.split(':'); return `${lang === 'en' ? kind : MODE_KO[kind] || kind} ${rpm}`; }).join(' · ') || null;
    const kind = found[0].kind;
    const same = found.filter((item) => item.kind === kind).map((item) => item.row);

    // ---- two or three of one kind: side by side ----
    if (same.length >= 2 && kind !== 'attachment') {
      const rows = kind === 'weapon' ? [
        { label: tr('종류', 'Class'), values: same.map((row) => tr(WEAPON_KIND[row.kind]?.[0] || row.kind, WEAPON_KIND[row.kind]?.[1] || row.kind)) },
        { label: tr('한 발 피해', 'Damage per shot'), values: same.map((row) => row.damage), better: 'high' },
        { label: tr('피해 종류', 'Damage type'), values: same.map(damageType) },
        { label: tr('분당 발사 수', 'Rounds per minute'), unit: 'rpm', values: same.map((row) => row.rpm), better: 'high' },
        { label: tr('탄창', 'Magazine'), unit: tr('발', ''), values: same.map((row) => row.mag), better: 'high' },
        { label: tr('사거리', 'Range'), unit: 'm', values: same.map((row) => row.range), better: 'high' },
        { label: tr('탄속', 'Projectile speed'), unit: 'm/s', values: same.map((row) => row.speed), better: 'high' },
        { label: tr('무게', 'Mass'), unit: 'kg', values: same.map((row) => row.massKg), better: 'low' }
      ] : [
        { label: tr('부위', 'Slot'), values: same.map((row) => tr(SLOT_NAME[row.slot]?.[0] || row.slot, SLOT_NAME[row.slot]?.[1] || row.slot)) },
        { label: tr('종류', 'Class'), values: same.map((row) => tr(CLASS_NAME[row.cls || ''][0], CLASS_NAME[row.cls || ''][1])) },
        ...CUT_TYPES.map((type, position) => ({ label: tr(ARMOR_STATS[type][0], ARMOR_STATS[type][1]), unit: '%', values: same.map((row) => row.cut?.[position]), better: 'high' })),
        { label: tr('견디는 최저 온도', 'Lowest temperature'), unit: '°C', values: same.map((row) => row.temp?.[0]), better: 'low' },
        { label: tr('견디는 최고 온도', 'Highest temperature'), unit: '°C', values: same.map((row) => row.temp?.[1]), better: 'high' },
        { label: tr('방사선 용량', 'Radiation capacity'), values: same.map((row) => row.rad?.[0]), better: 'high' },
        { label: tr('무게', 'Mass'), unit: 'kg', values: same.map((row) => row.massKg), better: 'low' }
      ];
      return {
        status: 'ok', ...stamp, links: [openGear],
        blocks: [comparison(tr(kind === 'weapon' ? '무기 비교' : '방어구 비교', kind === 'weapon' ? 'Weapon comparison' : 'Armour comparison'), same.map(full), rows, lang)],
        facts: { items: same.map((row) => ({ name: full(row), damage: row.damage, rpm: row.rpm, mag: row.mag, range: row.range, speed: row.speed, massKg: row.massKg, cut: row.cut, temp: row.temp, rad: row.rad })) },
        suggestions: same.slice(0, 2).map((row) => tr(`${short(row)} 어디서 팔아?`, `Where is the ${short(row)} sold?`)),
        entities: same.map((row) => ({ kind, id: row.id }))
      };
    }

    const row = found[0].row;
    const name = full(row);
    const label = short(row);
    const blocks = [];
    const sources = [...stamp.sources];
    let freshness = stamp.freshness;
    let status = 'ok';
    let shops = [];
    const links = [kind === 'attachment' ? openGear : { ...openGear, hash: buildHash('gear', { view: kind, item: row.id }) }];
    const extraFacts = {};
    const blueprint = kind === 'attachment' ? null : getEntity(ctx.index, 'blueprint', `BP_CRAFT_${row.id}`);

    // ---- attachment ----
    if (kind === 'attachment') {
      if (!fleet) {
        return { status: 'unavailable', facts: {}, ...stamp, links: [openGear], blocks: [note('warning', tr('부착물 자료는 디스코드의 함대원 역할이 있어야 볼 수 있습니다.', 'Attachment data needs the fleet member role on Discord.'))] };
      }
      const weapons = view.fitsWeapons(row.id);
      blocks.push(facts(name, [
        { label: tr('종류', 'Type'), value: lang === 'en' ? row.typeEn : row.typeKo || row.typeEn },
        { label: tr('크기', 'Size'), value: row.size === null ? null : `S${row.size}` },
        { label: tr('제조사', 'Maker'), value: row.maker },
        { label: tr('맞는 무기', 'Fits'), value: weapons.length, unit: tr('종', ' weapons') }
      ], lang));
      const effects = (lang === 'en' ? row.descEn : row.descKo) || [];
      if (effects.length) blocks.push(list(tr('효과 (게임 설명)', 'Effects (game text)'), effects.slice(0, 8)));
      if (weapons.length) blocks.push(list(tr('이 부착물이 맞는 무기', 'Weapons it fits'), weapons.slice(0, 12).map((weapon) => ({ title: full(weapon), hash: buildHash('gear', { mod: weapon.id }) }))));
      extraFacts.fits = weapons.length;
      extraFacts.effects = effects.slice(0, 8);
      return {
        status: 'ok', blocks, ...stamp, links: [{ label: tr('무기 개조 화면에서 보기', 'Open the weapon modding view'), hash: buildHash('gear', { view: 'mod' }) }],
        facts: { name, size: row.size, ...extraFacts },
        suggestions: weapons[0] ? [tr(`${short(weapons[0])}에 달 수 있는 부착물 뭐 있어?`, `Which attachments fit the ${short(weapons[0])}?`)] : [],
        entities: [{ kind, id: row.id }]
      };
    }

    // ---- weapon: attachments that fit ----
    if (kind === 'weapon' && args.focus === 'attachments') {
      links.unshift({ label: tr('무기 개조 화면에서 열기', 'Open in weapon modding'), hash: buildHash('gear', { mod: row.id }) });
      if (!fleet) {
        blocks.push(note('warning', tr('부착물 자료는 디스코드의 함대원 역할이 있어야 볼 수 있습니다.', 'Attachment data needs the fleet member role on Discord.')));
        status = 'unavailable';
      } else {
        const every = view.fits(row.id);
        const kindName = (port) => tr(view.kinds[port.kind]?.[0] || port.kind, view.kinds[port.kind]?.[1] || port.kind);
        // "P4-AR에 감마 플러스 달 수 있어?": a plain yes or no per named attachment, from the weapon's own compatibility list.
        const named = found.filter((item) => item.kind === 'attachment').map((item) => item.row);
        if (named.length) {
          blocks.push(facts(tr(`${label}에 맞는지`, `Fits the ${label}?`), named.map((item) => {
            const port = every.find((candidate) => candidate.compatible.some((other) => other.id === item.id));
            return { label: short(item), value: port ? tr(`맞습니다 (${kindName(port)} 자리)`, `Yes (${kindName(port)} slot)`) : tr('맞지 않습니다', 'No, it does not fit') };
          }), lang));
          extraFacts.asked = named.map((item) => [short(item), every.some((candidate) => candidate.compatible.some((other) => other.id === item.id))]);
        }
        const askedKinds = new Set(named.map((item) => item.kind));
        const ports = every.filter((port) => (args.attach ? port.kind === args.attach : !askedKinds.size || askedKinds.has(port.kind)));
        if (!ports.length) {
          blocks.push(note('info', tr(`${label}: ${args.attach ? '그 종류의 ' : ''}부착물 자리가 자료에 없습니다.`, `${label}: no ${args.attach ? 'such ' : ''}attachment slot in the data.`)));
          status = 'empty';
        }
        blocks.push(...ports.length ? [facts(tr(`${name} · 부착물 자리`, `${name} · attachment slots`), ports.map((port) => ({
          label: kindName(port),
          value: `${port.minSize === port.maxSize ? `S${port.maxSize}` : `S${port.minSize}–S${port.maxSize}`} · ${tr(`맞는 부착물 ${port.compatible.length}종`, `${port.compatible.length} compatible`)}`,
          note: [port.default ? tr(`기본 장착: ${short(port.default)}`, `default: ${short(port.default)}`) : null, port.editable ? null : tr('바꿀 수 없음', 'not swappable')].filter(Boolean).join(' · ')
        })), lang)] : []);
        // One slot asked (or only one slot has choices): list what fits it, with the attachment's type ("2x 홀로그래픽").
        const detailed = args.attach || named.length ? ports.slice(0, 2) : ports.filter((port) => port.editable && port.compatible.length > 1).slice(0, 1);
        for (const port of detailed) {
          // Names end with what the attachment is ("감마 듀오 (2x 홀로그래픽)"): one line per kind, so all of them fit.
          const groups = new Map();
          for (const item of [...port.compatible].sort((left, right) => (left.size ?? 0) - (right.size ?? 0) || String(left.en).localeCompare(String(right.en)))) {
            const shown = short(item);
            const split = /^(.*) \(([^()]*)\)$/.exec(shown);
            const what = split ? split[2] : (lang === 'en' ? item.typeEn : item.typeKo || item.typeEn) || tr('기타', 'Other');
            const key = `${what} · S${item.size ?? '?'}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(split ? split[1] : shown);
          }
          blocks.push(list(tr(`${kindName(port)} · 맞는 부착물 ${port.compatible.length}종`, `${kindName(port)} · ${port.compatible.length} compatible`),
            [...groups.entries()].slice(0, 20).map(([key, names]) => ({ title: key, detail: names.join(', ') }))));
          extraFacts[port.kind] = { compatible: port.compatible.length, sizes: [port.minSize, port.maxSize], names: [...groups.entries()].map(([key, names]) => `${key}: ${names.join(', ')}`) };
        }
        extraFacts.slots = ports.map((port) => [port.kind, port.minSize, port.maxSize, port.compatible.length]);
      }
    } else if (args.focus === 'buy') {
      // ---- where it is sold ----
      blocks.push(facts(name, kind === 'weapon' ? [
        { label: tr('종류', 'Class'), value: tr(WEAPON_KIND[row.kind]?.[0] || row.kind, WEAPON_KIND[row.kind]?.[1] || row.kind) },
        { label: tr('스킨·버전', 'Skins and editions'), value: row.variants, unit: tr('종', '') }
      ] : [
        { label: tr('부위', 'Slot'), value: tr(SLOT_NAME[row.slot]?.[0] || row.slot, SLOT_NAME[row.slot]?.[1] || row.slot) },
        { label: tr('스킨·버전', 'Skins and editions'), value: row.variants, unit: tr('종', '') }
      ], lang));
      const category = kind === 'weapon' ? GEAR_UEX_CATEGORY.weapon : GEAR_UEX_CATEGORY[row.slot];
      const uuids = Array.isArray(row.uuids) ? row.uuids : [];
      if (!category || !uuids.length) {
        blocks.push(note('missing', tr('이 품목은 UEX 가격 조회에 쓸 게임 기록 번호가 자료에 없어 판매처를 알려 드릴 수 없습니다. 개인 장비 화면에서 확인해 주세요.', 'The data has no game record id to look this item up on UEX. Check the personal gear screen.')));
        status = 'empty';
      } else {
        const offers = await itemOffers(ctx, category, uuids, { now: ctx.now });
        const result = offerBlocks(offers, lang, { what: label, screen: tr('개인 장비 화면', 'personal gear screen') });
        blocks.push(...result.blocks);
        status = result.status;
        shops = result.rows;
        const uex = offerSource(offers, lang, 'gear');
        sources.push(uex.source);
        freshness = uex.freshness;
        if (row.variants > 1 && offers.status === 'ok') {
          blocks.push(note('info', tr(`스킨·버전 ${row.variants}종 가운데 상점마다 가장 싼 가격입니다. 스킨별 판매처는 개인 장비 화면에서 볼 수 있습니다.`, `The cheapest price per shop over its ${row.variants} skins and editions. The personal gear screen lists shops per skin.`)));
        }
      }
    } else if (kind === 'weapon') {
      // ---- weapon numbers ----
      const slots = String(row.slots || '').split(' ').filter(Boolean).map((slot) => { const [slotKind, size] = slot.split(':'); const names = { optics: tr('조준경', 'optics'), barrel: tr('총열', 'barrel'), under: tr('하부', 'underbarrel') }; return `${names[slotKind] || slotKind} S${size}`; }).join(' · ');
      blocks.push(facts(name, [
        { label: tr('종류', 'Class'), value: tr(WEAPON_KIND[row.kind]?.[0] || row.kind, WEAPON_KIND[row.kind]?.[1] || row.kind) },
        { label: tr('제조사', 'Maker'), value: row.maker },
        { label: tr('한 발 피해', 'Damage per shot'), value: row.damage, note: damageType(row) ? tr(`피해 종류: ${damageType(row)}`, `damage type: ${damageType(row)}`) : '' },
        { label: tr('분당 발사 수', 'Rounds per minute'), value: row.rpm, unit: 'rpm', note: modes(row) ? tr(`발사 방식: ${modes(row)}`, `fire modes: ${modes(row)}`) : '' },
        { label: tr('탄창', 'Magazine'), value: row.mag, unit: tr('발', 'rounds') },
        { label: tr('사거리', 'Range'), value: row.range, unit: 'm' },
        { label: tr('탄속', 'Projectile speed'), value: row.speed, unit: 'm/s' },
        { label: tr('무게', 'Mass'), value: row.massKg, unit: 'kg' },
        { label: tr('부착물 자리', 'Attachment slots'), value: slots || null },
        { label: tr('스킨·버전', 'Skins and editions'), value: row.variants, unit: tr('종', '') }
      ], lang));
      blocks.push(note('limit', tr('게임 파일 값이며 게임 안에서 잰 값이 아닙니다. 한 발 피해는 발사체 하나 기준입니다.', 'Game-file values, not measured in game. Damage per shot is one projectile.')));
    } else {
      // ---- armour numbers ----
      blocks.push(facts(name, [
        { label: tr('부위', 'Slot'), value: tr(SLOT_NAME[row.slot]?.[0] || row.slot, SLOT_NAME[row.slot]?.[1] || row.slot) },
        { label: tr('종류', 'Class'), value: tr(CLASS_NAME[row.cls || ''][0], CLASS_NAME[row.cls || ''][1]) },
        { label: tr('제조사', 'Maker'), value: row.maker },
        ...CUT_TYPES.map((type, position) => ({ label: tr(ARMOR_STATS[type][0], ARMOR_STATS[type][1]), value: row.cut ? row.cut[position] : null, unit: '%' })),
        { label: tr('견디는 온도', 'Temperature range'), value: row.temp ? `${row.temp[0]} ~ ${row.temp[1]} °C` : null },
        { label: tr('방사선 용량', 'Radiation capacity'), value: row.rad ? row.rad[0] : null, note: row.rad ? tr(`해소율 초당 ${row.rad[1]}`, `clears ${row.rad[1]} per second`) : '' },
        { label: tr('수납공간', 'Storage'), value: row.storeMicroScu, unit: 'µSCU' },
        { label: tr('무게', 'Mass'), value: row.massKg, unit: 'kg' },
        { label: tr('스킨·버전', 'Skins and editions'), value: row.variants, unit: tr('종', '') }
      ], lang));
      blocks.push(note('limit', tr('게임 파일 값이며 게임 안에서 잰 값이 아닙니다.', 'Game-file values, not measured in game.')));
    }
    if (blueprint && args.focus !== 'attachments') {
      blocks.push(note('info', tr(`${label}은(는) 제작 청사진이 있습니다. 재료와 얻는 방법은 제작 화면에서 볼 수 있습니다.`, `The ${label} has a crafting blueprint. The crafting screen shows its materials and how to get it.`)));
      links.push({ label: tr('제작 화면에서 청사진 보기', 'Open the blueprint'), hash: buildHash('fabricator', { bp: blueprint.id }) });
    }
    return {
      status, blocks, sources, freshness, links,
      facts: {
        name, en: row.en, damage: row.damage ?? null, rpm: row.rpm ?? null, modes: row.modes ?? null, mag: row.mag ?? null, range: row.range ?? null, speed: row.speed ?? null, massKg: row.massKg ?? null,
        cut: row.cut ?? null, temp: row.temp ?? null, rad: row.rad ?? null, storeMicroScu: row.storeMicroScu ?? null, variants: row.variants ?? null,
        shops: shops.map((shop) => [shop.shop, shop.place, shop.price, shop.reported]), ...extraFacts
      },
      suggestions: (kind === 'weapon' ? [
        args.focus !== 'attachments' ? tr(`${label}에 달 수 있는 조준경 뭐 있어?`, `Which scopes fit the ${label}?`) : tr(`${label} 스펙 알려줘`, `Show the stats of the ${label}`),
        args.focus !== 'buy' ? tr(`${label} 어디서 팔아?`, `Where is the ${label} sold?`) : tr(`${label} 스펙 알려줘`, `Show the stats of the ${label}`)
      ] : [
        args.focus !== 'buy' ? tr(`${label} 어디서 팔아?`, `Where is the ${label} sold?`) : tr(`${label} 스펙 알려줘`, `Show the stats of the ${label}`)
      ]),
      entities: [{ kind, id: row.id }]
    };
  }
});
