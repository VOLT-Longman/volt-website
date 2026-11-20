// VOLT AI tool — one ship part: its numbers and where it is sold ("fr-76 쉴드 어디서 팔아?"),
// or two or three parts side by side.
//
// Numbers: /data/ai/parts.json (game files; gun alpha / dps / range are calculated like the loadout screen).
// Shops and prices: UEX item prices, asked in-process and joined by the part's game record id. Every
// row carries the day it was reported; reports older than 3 days are kept apart and labelled.
// Whether a blueprint exists is read from the names index (blueprint id = BP_CRAFT_<part class>).

import { defineTool } from './registry.js';
import { facts, table, comparison, note, missing, buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadParts, gameSource, itemOffers, pairName, wording, PRICE_WINDOW_DAYS } from './catalog.js';
import { PART_STATS } from './find-parts.js';

const BUY = /어디서\s*(사|삼|살|구매|구입|팔|파)|파는\s*(곳|데)|판매|얼마|가격|구매|구입|살\s*수|사려|\b(price|cost|buy|purchase|sold|sell|sells|how much|where (can|do) i (buy|get|find))\b/i;
const SPECS = /스펙|사양|제원|성능|수치|스탯|hp|dps|데미지|피해|사거리|속도|재생|전력|등급|크기|사이즈|\b(specs?|stats?|damage|range|speed|regen|power|grade|size)\b/i;
const ABOUT = /알려|정보|어때|뭐야|뭔가요|소개|설명|tell me|about|info|what is|describe/i;
const COMPARE = /비교|차이|vs\b|compare|versus|더 나|better/i;
const OTHER_TOPIC = /설계도|제작|재료|만들|분해|임무|미션|blueprint|craft|recipe|material|dismantle|mission/i;
const COMMON = ['hp', 'powerUse', 'em', 'ir'];
const SKIP = new Set(['guid', 'ko', 'en', 'maker', 'size', 'grade', 'class', 'cls', 'type', 'gunType', 'damageType', 'tracking', ...COMMON]);

export function offerBlocks(offers, lang, { what, screen }) {
  const tr = wording(lang);
  const columns = [{ key: 'shop', label: tr('상점', 'Shop') }, { key: 'place', label: tr('위치', 'Location') }, { key: 'price', label: tr('가격', 'Price'), unit: 'aUEC', align: 'right' }, { key: 'reported', label: tr('보고된 날', 'Reported') }];
  if (offers.status === 'pending') {
    // The price table is being built after this answer (see itemOffers): say so instead of guessing.
    return { status: 'unavailable', blocks: [note('info', tr(`UEX 가격표를 받아 오는 중입니다. 잠시 뒤 같은 질문을 다시 하시거나 ${screen}에서 확인해 주세요.`, `The UEX price list is being fetched. Ask again in a moment, or check the ${screen}.`))], rows: [] };
  }
  if (offers.status !== 'ok') {
    return { status: 'unavailable', blocks: [note('warning', tr(`UEX 판매처·가격을 지금 불러올 수 없습니다. ${screen}에서 확인해 주세요.`, `UEX shops and prices cannot be loaded right now. Check the ${screen}.`))], rows: [] };
  }
  if (offers.fresh.length) {
    const blocks = [table(tr(`${what} · 판매처 (${PRICE_WINDOW_DAYS}일 안 보고, 싼 순)`, `${what} · shops (reported within ${PRICE_WINDOW_DAYS} days, cheapest first)`), columns, offers.fresh, { lang })];
    if (offers.old.length) blocks.push(note('limit', tr(`${PRICE_WINDOW_DAYS}일이 넘은 보고 ${offers.old.length}곳은 뺐습니다. ${screen}에서 모두 볼 수 있습니다.`, `${offers.old.length} reports older than ${PRICE_WINDOW_DAYS} days are left out. The ${screen} shows all of them.`)));
    return { status: 'ok', blocks, rows: offers.fresh.slice(0, 12) };
  }
  if (offers.old.length) {
    return {
      status: 'stale', rows: offers.old.slice(0, 12),
      blocks: [
        note('warning', tr(`${PRICE_WINDOW_DAYS}일 안에 보고된 가격이 없습니다. 아래는 더 오래된 UEX 보고이니 보고된 날을 꼭 확인하세요.`, `No price was reported within ${PRICE_WINDOW_DAYS} days. The rows below are older UEX reports: check the report day.`)),
        table(tr(`${what} · 오래된 보고 (참고용, 싼 순)`, `${what} · older reports (for reference, cheapest first)`), columns, offers.old, { lang })
      ]
    };
  }
  return { status: 'empty', rows: [], blocks: [note('missing', tr(`${what}: UEX에 판매 기록이 없습니다. 상점에서 팔지 않거나 아직 보고가 없는 품목입니다.`, `${what}: UEX has no seller record. It is not sold in shops, or nobody has reported it yet.`))] };
}

export function offerSource(offers, lang, section) {
  const tr = wording(lang);
  if (offers.status !== 'ok') return { source: { label: tr('UEX 판매처·가격 (불러오지 못함)', 'UEX shops and prices (not loaded)'), url: buildHash(section) }, freshness: { label: tr('UEX 가격', 'UEX prices'), at: null, status: 'unavailable' } };
  return {
    source: { label: tr('UEX 판매처·가격 (이용자 보고)', 'UEX shops and prices (player reports)'), detail: tr('행마다 보고된 날 표시', 'each row shows its report day'), url: buildHash(section), at: offers.fetchedAt },
    freshness: { label: tr('UEX에서 받아 온 시각', 'Fetched from UEX'), at: offers.fetchedAt, ...(offers.stale || !offers.fresh.length ? { status: 'stale' } : {}), ttlSeconds: 3600 }
  };
}

export const partInfo = defineTool({
  name: 'part_info',
  intent: 'parts',
  description: {
    ko: '함선 부품 하나의 수치(크기·등급·종류별 성능)와 UEX 판매처·가격을 보여 주거나, 부품 2~3개를 나란히 비교한다.',
    en: 'One named ship part: its stats (size, grade, type-specific numbers) and, with focus=buy, the shops that sell it with UEX prices and report dates. With 2-3 parts: a side-by-side comparison.'
  },
  kinds: ['part'],
  keywords: [BUY, SPECS, COMPARE],
  examples: { ko: ['FR-76 실드 어디서 팔아?', 'CF-337 판터 리피터 스펙'], en: ['Where is the FR-76 shield sold?'] },
  gate: 'community',
  args: {
    parts: { type: 'id', kind: 'part', list: 3, required: true },
    focus: { type: 'enum', values: ['overview', 'buy'], default: 'overview', description: 'buy = shops and prices' }
  },
  fast(q) {
    const now = [...new Set(q.of('part').map((entity) => entity.id))];
    const craft = OTHER_TOPIC.test(q.text);
    if (now.length) {
      if (craft) return { args: { parts: now.slice(0, 1) }, score: 0.3 };
      if (q.of('ship').length) return { args: { parts: now.slice(0, 1) }, score: 0.4 };
      if (now.length >= 2 && (COMPARE.test(q.text) || q.rest.length <= 4)) return { args: { parts: now.slice(0, 3) }, score: 0.9 };
      const focus = q.test(BUY) ? 'buy' : 'overview';
      if (focus === 'buy' || q.test(SPECS)) return { args: { parts: now.slice(0, 1), focus }, score: 0.9 };
      if (q.rest.length <= 2 || (q.rest.length <= 4 && q.test(ABOUT))) return { args: { parts: now.slice(0, 1), focus }, score: 0.8 };
      return { args: { parts: now.slice(0, 1), focus }, score: 0.45 };
    }
    // "그거 어디서 팔아?" right after an answer about a part.
    const last = q.prev?.entities?.filter((entity) => !entity.hint).slice(-1)[0];
    const before = (q.prev?.entities || []).filter((entity) => entity.kind === 'part').map((entity) => entity.id);
    const prevTool = q.prev?.calls?.[0]?.tool;
    if (before.length && !craft && !q.entities.some((entity) => !entity.hint) && (q.followUp || q.text.length <= 30) && (prevTool === 'part_info' || prevTool === 'find_parts' || last?.kind === 'part')) {
      if (q.test(BUY)) return { args: { parts: before.slice(0, 1), focus: 'buy' }, score: 0.82 };
      if (q.test(SPECS)) return { args: { parts: before.slice(0, 1), focus: 'overview' }, score: 0.8 };
    }
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = wording(lang);
    const view = await loadParts(env, ctx);
    const stamp = gameSource(view, lang, tr('함선 부품 · 게임 파일', 'Ship parts · game files'), 'loadout');
    const openLoadout = { label: tr('로드아웃 화면에서 열기', 'Open the loadout editor'), hash: buildHash('loadout') };
    const found = args.parts.map((guid) => view.get(guid)).filter(Boolean);
    if (!found.length) {
      const entity = getEntity(ctx.index, 'part', args.parts[0]);
      return { status: 'not-found', facts: {}, ...stamp, links: [openLoadout],
        blocks: [missing(entity ? entityName(entity, lang) : tr('이 부품', 'This part'), tr('부품 수치가 추출되지 않은 품목', 'no stats were extracted for this part'), lang)] };
    }
    const nameOfPart = (part) => pairName(part.ko, part.en, lang, { both: true });
    const typeName = (part) => tr(view.types[part.type]?.ko || part.type, getEntity(ctx.index, 'term', `part.${part.type}`)?.en || part.type);
    const gunName = (part) => (lang === 'en' ? part.gunType : getEntity(ctx.index, 'term', `gun.${part.gunType}`)?.ko || part.gunType);
    const statLabel = (stat) => tr(PART_STATS[stat]?.[0] || stat, PART_STATS[stat]?.[1] || stat);
    const statsOf = (part) => [...view.types[part.type].cols.filter((name) => !SKIP.has(name)), ...COMMON];
    const blueprintOf = (part) => (part.cls ? getEntity(ctx.index, 'blueprint', `BP_CRAFT_${part.cls}`) : null);

    // ---- two or three parts: side by side ----
    if (found.length >= 2) {
      const stats = [...new Set(found.flatMap(statsOf))].slice(0, 12);
      const blocks = [comparison(tr('부품 비교', 'Part comparison'), found.map(nameOfPart), [
        { label: tr('종류', 'Type'), values: found.map((part) => (part.gunType ? gunName(part) : typeName(part))) },
        { label: tr('크기', 'Size'), values: found.map((part) => `S${part.size}`) },
        { label: tr('등급', 'Grade'), values: found.map((part) => part.grade) },
        ...stats.map((stat) => ({ label: statLabel(stat), unit: PART_STATS[stat]?.[2] || '', values: found.map((part) => (part[stat] === undefined ? null : part[stat])), better: PART_STATS[stat]?.[3] ? 'low' : 'high' }))
      ], lang)];
      return {
        status: 'ok', blocks, ...stamp, links: [openLoadout],
        facts: { parts: found.map((part) => ({ name: nameOfPart(part), size: part.size, grade: part.grade, ...Object.fromEntries(stats.map((stat) => [stat, part[stat] ?? null])) })) },
        suggestions: found.slice(0, 2).map((part) => tr(`${pairName(part.ko, part.en, lang)} 어디서 팔아?`, `Where is the ${pairName(part.ko, part.en, lang)} sold?`)),
        entities: found.map((part) => ({ kind: 'part', id: part.guid }))
      };
    }

    // ---- one part ----
    const part = found[0];
    const name = nameOfPart(part);
    const short = pairName(part.ko, part.en, lang);
    const blueprint = blueprintOf(part);
    const blocks = [];
    const summary = [
      { label: tr('종류', 'Type'), value: part.gunType ? `${typeName(part)} · ${gunName(part)}` : typeName(part) },
      { label: tr('크기', 'Size'), value: `S${part.size}` },
      { label: tr('등급', 'Grade'), value: part.grade },
      ...(part.class ? [{ label: tr('분류', 'Class'), value: part.class }] : []),
      { label: tr('제조사', 'Maker'), value: part.maker }
    ];
    const numbers = statsOf(part).map((stat) => ({ label: statLabel(stat), value: part[stat], unit: PART_STATS[stat]?.[2] || '' }));
    const extra = [
      ...(part.damageType ? [{ label: tr('피해 종류', 'Damage type'), value: part.damageType }] : []),
      ...(part.tracking ? [{ label: tr('추적 방식', 'Tracking'), value: part.tracking }] : [])
    ];
    const sources = [...stamp.sources];
    let freshness = stamp.freshness;
    let status = 'ok';
    let shops = [];
    if (args.focus === 'buy') {
      blocks.push(facts(name, summary, lang));
      const category = view.types[part.type]?.uexCategory;
      if (!category) {
        blocks.push(note('missing', tr(`${typeName(part)} 종류는 UEX 가격 조회 대상에 없어 판매처를 알려 드릴 수 없습니다.`, `${typeName(part)} parts are not covered by the UEX price lookup, so no shop can be listed.`)));
        status = 'empty';
      } else {
        const offers = await itemOffers(ctx, category, [part.guid], { now: ctx.now });
        const result = offerBlocks(offers, lang, { what: short, screen: tr('로드아웃 화면', 'loadout editor') });
        blocks.push(...result.blocks);
        status = result.status;
        shops = result.rows;
        const uex = offerSource(offers, lang, 'loadout');
        sources.push(uex.source);
        freshness = uex.freshness;
      }
    } else {
      blocks.push(facts(name, [...summary, ...numbers, ...extra], lang));
      if (numbers.some((item) => /계산값|calculated/.test(item.label))) {
        blocks.push(note('limit', tr('"계산값"은 게임 파일 수치로 로드아웃 화면과 같은 방식으로 계산한 값입니다.', '"Calculated" values are computed from game-file numbers the same way as the loadout screen.')));
      }
    }
    if (blueprint) blocks.push(note('info', tr(`${short}은(는) 제작 설계도가 있습니다. 재료와 얻는 방법은 제작 화면에서 볼 수 있습니다.`, `The ${short} has a crafting blueprint. The crafting screen shows its materials and how to get it.`)));
    const others = (ctx.alternatives?.part || []).filter((item) => item.id !== part.guid).slice(0, 2);
    return {
      status, blocks, sources, freshness,
      facts: { name, en: part.en, type: part.type, size: part.size, grade: part.grade, ...Object.fromEntries(statsOf(part).map((stat) => [stat, part[stat] ?? null])), shops: shops.map((row) => [row.shop, row.place, row.price, row.reported]) },
      links: [openLoadout, ...(blueprint ? [{ label: tr('제작 화면에서 설계도 보기', 'Open the blueprint'), hash: buildHash('fabricator', { bp: blueprint.id }) }] : [])],
      suggestions: [
        ...others.map((item) => tr(`${item.name} 스펙 알려줘`, `Show the stats of the ${item.name}`)),
        args.focus === 'buy' ? tr(`${short} 스펙 알려줘`, `Show the stats of the ${short}`) : tr(`${short} 어디서 팔아?`, `Where is the ${short} sold?`),
        blueprint ? tr(`${short} 재료 뭐야?`, `What materials does the ${short} need?`) : tr(`S${part.size} ${typeName(part)} 중에 제일 좋은 거`, `Best S${part.size} ${typeName(part).toLowerCase()}`)
      ].slice(0, 3),
      entities: [{ kind: 'part', id: part.guid }]
    };
  }
});

