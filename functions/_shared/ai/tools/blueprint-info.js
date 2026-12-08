// VOLT AI tool — one crafting blueprint: the materials it needs and how the blueprint is obtained
// (owned from the start, mission reward pools, events, Wikelo trades).
//
// Data: /data/ai/blueprints.json (1,634 blueprints; one parse of about 1.5 ms on the build PC).
// Rules of the data: SCU and pieces are different units and are never mixed; a slot with several
// options means "pick one", never a sum; a blueprint that is in no pool and is not default-owned
// has no source in the game files ("게임 자료에 없음"); whether a pool gives one blueprint or all
// of them per completion is not in the game files either.

import { defineTool } from './registry.js';
import { facts, list, note, missing, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTopic, columns, once, pickName, systemLabel, gameSource, gameFreshness, subject, unitLabel } from './game-data.js';

export const MATERIAL_WORDS = /재료|만들려면|만드는\s*(법|데|방법)|만들\s*때|제작|들어가|\b(materials?|ingredients?|craft(ing)?|recipe|make|build)\b/i;
export const BLUEPRINT_WORDS = /설계도|청사진|도면|\b(blueprints?|bp)\b/i;
const OBTAIN_WORDS = /어디서|어디에서|얻(는|어|을|으)|구하|구함|구해|주는|주나|드랍|드롭|획득|보상|\b(obtain|get|unlock|drops?|awards?|rewards?|find|where|how do i)\b/i;
const QUANTITY = /(\d+)\s*(개|정|자루|벌|대|세트|x\b)|\bx\s*(\d+)\b/i;
export const KIND_LABELS = {
  shipWeapon: ['함선 무기', 'ship weapons'], fpsWeapon: ['개인 무기', 'personal weapons'], shipComponent: ['함선 부품', 'ship components'],
  armor: ['방어구', 'armour'], missionItem: ['임무 아이템', 'mission items'], other: ['기타', 'other']
};

export function blueprintLookup(file) {
  return once(file, 'lookup', () => {
    const col = columns(file.cols);
    const byId = new Map();
    const byOutput = new Map();
    file.rows.forEach((row, number) => {
      byId.set(row[col.id], number);
      if (row[col.output] && !byOutput.has(row[col.output])) byOutput.set(row[col.output], number);
    });
    return { col, byId, byOutput };
  });
}

// The slots of a recipe: [{ slot, options: [{ material, id, mine, unit, amount, minQuality }] }]
export function recipeSlots(file, recipeNumber, lang) {
  const recipe = file.recipes?.[recipeNumber];
  if (!recipe) return null;
  return {
    seconds: recipe[0],
    slots: (recipe[1] || []).map(([slotNumber, options]) => ({
      slot: pickName(lang, file.slotNames[slotNumber]?.[0], file.slotNames[slotNumber]?.[1], lang === 'en' ? 'Part' : '부품'),
      options: (options || []).map(([materialNumber, unit, amount, minQuality]) => {
        const material = file.materials[materialNumber] || [];
        return { number: materialNumber, id: material[0], name: pickName(lang, material[1], material[2], material[0]), mine: material[3] || '', unit, amount, minQuality };
      })
    }))
  };
}

export const amountText = (option, lang) => (typeof option.amount === 'number'
  ? `${option.name} ${option.amount.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 3 })} ${unitLabel(lang, option.unit)}`
  : `${option.name} (${missingText(lang)})`);

export const blueprintInfo = defineTool({
  name: 'blueprint_info',
  intent: 'crafting',
  description: {
    ko: '제작 청사진 하나: 만드는 데 필요한 재료와 양, 제작 시간, 청사진을 얻는 방법(처음부터 보유, 주는 임무, 이벤트, 위켈로 교환).',
    en: 'One crafting blueprint: materials and amounts per part, craft time, and how the blueprint is obtained (default-owned, missions that award it, events, Wikelo trades). focus=materials for "what do I need to craft X", focus=obtain for "where do I get the X blueprint / which mission gives it".'
  },
  kinds: ['blueprint'],
  keywords: [MATERIAL_WORDS, BLUEPRINT_WORDS],
  examples: { ko: ['옴니스키 III 캐논 만들려면 재료 뭐 필요해?', '스칼펠 저격총 청사진 어디서 구해?'], en: ['What materials do I need to craft a Scalpel sniper rifle?'] },
  gate: 'fleet',
  args: {
    item: { type: 'id', kinds: ['blueprint', 'weapon', 'armor'], required: true, description: 'the blueprint (or the weapon / armour it makes)' },
    focus: { type: 'enum', values: ['all', 'materials', 'obtain'], default: 'all' }
  },
  fast(q) {
    const named = q.of('blueprint');
    if (named.length > 1 && MATERIAL_WORDS.test(q.restText)) return null; // craft_shopping_list
    if (QUANTITY.test(q.restText) && MATERIAL_WORDS.test(q.restText)) return null; // craft_shopping_list
    const about = subject(q, 'blueprint');
    const wantsBlueprint = BLUEPRINT_WORDS.test(q.restText);
    const wantsMaterials = MATERIAL_WORDS.test(q.restText);
    const wantsSource = OBTAIN_WORDS.test(q.restText);
    if (!about) {
      // A weapon or armour piece the names index knows, but that has no blueprint name of its own.
      const other = q.of('weapon')[0] || q.of('armor')[0];
      if (other && (wantsBlueprint || (wantsMaterials && /재료|\b(materials?|craft)\b/i.test(q.restText)))) {
        return { args: { item: { kind: other.kind, id: other.id }, focus: wantsBlueprint && wantsSource ? 'obtain' : wantsMaterials ? 'materials' : 'all' }, score: 0.85 };
      }
      return null;
    }
    const item = { kind: 'blueprint', id: about.id };
    if (wantsBlueprint && wantsSource) return { args: { item, focus: 'obtain' }, score: about.fresh ? 0.9 : 0.84 };
    if (wantsMaterials) return { args: { item, focus: 'materials' }, score: about.fresh ? 0.9 : 0.84 };
    if (wantsBlueprint) return { args: { item, focus: 'all' }, score: about.fresh ? 0.86 : 0.8 };
    return about.fresh ? { args: { item, focus: 'all' }, score: 0.3 } : null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'blueprints.json');
    const { col, byId, byOutput } = blueprintLookup(file);
    const sources = [gameSource(file, lang, { ko: '제작 청사진', en: 'Crafting blueprints' }, 'fabricator')];
    const freshness = gameFreshness(file, lang);
    const asked = args.item;
    const number = asked.kind === 'blueprint' ? byId.get(asked.id) : byOutput.get(asked.id);
    const askedEntity = getEntity(ctx.index, asked.kind, asked.id);
    if (number === undefined) {
      const label = askedEntity ? entityName(askedEntity, lang) : asked.id;
      return {
        status: 'not-found', sources, freshness, facts: {},
        blocks: [missing(tr(`${label} 청사진`, `Blueprint for ${label}`), tr('제작 청사진 자료에 이 아이템이 없습니다', 'this item is not in the crafting blueprint data'), lang)],
        links: [{ label: tr('제작 화면 열기', 'Open Crafting'), hash: buildHash('fabricator') }],
        suggestions: [tr('옴니스키 III 캐논 만들려면 재료 뭐 필요해?', 'What do I need to craft an Omnisky III Cannon?')]
      };
    }
    const row = file.rows[number];
    const id = row[col.id];
    const name = pickName(lang, row[col.ko], row[col.en], id);
    const focus = args.focus || 'all';
    const blocks = [];
    const numbers = {};
    const entities = [{ kind: 'blueprint', id }];
    const suggestions = [];
    const links = [{ label: tr('제작 화면에서 이 청사진 열기', 'Open this blueprint in Crafting'), hash: buildHash('fabricator', { bp: id }) }];

    // ---- materials ----
    const recipe = recipeSlots(file, row[col.recipe], lang);
    let mineable = null;
    if (focus !== 'obtain') {
      if (!recipe) blocks.push(missing(tr(`${name} 제작 재료`, `Materials for ${name}`), '', lang));
      else {
        const items = recipe.slots.map((slot) => ({
          label: slot.slot,
          value: slot.options.length ? slot.options.map((option) => amountText(option, lang)).join(tr(' 또는 ', ' or ')) : null,
          ...(slot.options.length > 1 ? { note: tr('이 중 하나를 고름 (합치지 않음)', 'pick one of these (not a sum)') }
            : slot.options[0]?.minQuality > 1 ? { note: tr(`재료 품질 ${slot.options[0].minQuality} 이상`, `material quality ${slot.options[0].minQuality} or higher`) } : {})
        }));
        const minutes = recipe.seconds >= 60 && recipe.seconds % 60 === 0;
        items.push({ label: tr('제작 시간', 'Craft time'), value: minutes ? recipe.seconds / 60 : recipe.seconds, unit: minutes ? tr('분', 'min') : tr('초', 's') });
        blocks.push(facts(tr(`${name} · 제작 재료`, `${name} · materials`), items, lang));
        blocks.push(note('info', tr('SCU와 개(낱개)는 다른 단위입니다. 양은 게임 파일 값입니다.', 'SCU and pieces are different units. Amounts are game-file values.')));
        numbers.seconds = recipe.seconds;
        numbers.materials = recipe.slots.map((slot) => slot.options.map((option) => [option.amount, option.minQuality]));
        const options = recipe.slots.flatMap((slot) => slot.options);
        mineable = options.find((option) => option.mine && getEntity(ctx.index, 'mineral', option.mine)) || null;
        for (const option of options) {
          if (option.mine && getEntity(ctx.index, 'mineral', option.mine) && entities.length < 5 && !entities.some((entity) => entity.id === option.mine)) entities.push({ kind: 'mineral', id: option.mine });
        }
        if (mineable) links.push({ label: tr(`${mineable.name} 캐는 곳`, `Where to mine ${mineable.name}`), hash: buildHash('mining', { m: mineable.mine }) });
      }
    }

    // ---- how the blueprint is obtained ----
    if (focus !== 'materials') {
      const pools = row[col.pools] || [];
      if (row[col.default] === 1) {
        blocks.push(note('info', tr(`${name} 청사진은 처음부터 가지고 있는 기본 청사진입니다. 따로 얻을 필요가 없습니다.`, `The ${name} blueprint is owned from the start (a default blueprint). Nothing has to be earned.`)));
        numbers.default = 1;
      }
      const groups = [];
      const trades = [];
      const events = [];
      for (const pool of pools) {
        for (const mission of file.poolMissions?.[pool] || []) groups.push({ pool, mission });
        const use = file.poolUse?.[pool];
        for (const trade of use?.trades || []) if (file.trades?.[trade] && !trades.includes(trade)) trades.push(trade);
        for (const event of use?.events || []) events.push(event);
      }
      const factionName = (factionId) => { const entity = factionId ? getEntity(ctx.index, 'faction', factionId) : null; return entity ? entityName(entity, lang) : (factionId || ''); };
      const typeName = (typeId) => { const entity = typeId ? getEntity(ctx.index, 'mtype', typeId) : null; return entity ? entityName(entity, lang) : (typeId || ''); };
      const systemsText = (text) => String(text || '').split(/[^A-Za-z]+/).filter(Boolean).map((part) => systemLabel(ctx, part.toLowerCase())).join('/');
      if (groups.length) {
        const contracts = groups.reduce((sum, group) => sum + (group.mission[9] || 0), 0);
        groups.sort((left, right) => (right.mission[9] || 0) - (left.mission[9] || 0));
        blocks.push(list(tr(`${name} 청사진을 주는 임무 (계약 ${contracts}개)`, `Missions that award the ${name} blueprint (${contracts} contracts)`), groups.slice(0, 6).map(({ mission }) => ({
          title: pickName(lang, mission[0], mission[1], tr('이름 없는 임무', 'Untitled contract')),
          detail: [factionName(mission[2]), typeName(mission[3]), systemsText(mission[4]),
            mission[6] ? tr(`필요 등급 ${pickName(lang, mission[6][0], mission[6][1])}`, `needs ${pickName(lang, mission[6][0], mission[6][1])}`) : '',
            mission[9] > 1 ? tr(`계약 ${mission[9]}개`, `${mission[9]} contracts`) : '',
            typeof mission[5] === 'number' && mission[5] !== 1 ? tr(`확률 값 ${mission[5]}`, `chance value ${mission[5]}`) : '',
            mission[8] === 1 ? tr('불법', 'illegal') : '', mission[11] ? tr('이벤트 때만', 'event only') : ''].filter(Boolean).join(' · '),
          hash: mission[10] ? buildHash('missions', { m: mission[10] }) : undefined
        }))));
        if (groups.length > 6) blocks.push(note('info', tr(`임무 묶음이 ${groups.length}가지 있어 계약이 많은 6가지만 보였습니다.`, `${groups.length} mission groups award it; the 6 with the most contracts are shown.`)));
        const givers = [...new Set(groups.map((group) => group.mission[2]).filter(Boolean))];
        for (const giver of givers.slice(0, 2)) if (getEntity(ctx.index, 'faction', giver)) entities.push({ kind: 'faction', id: giver });
        numbers.contracts = contracts; numbers.missionGroups = groups.length;
        if (groups[0].mission[10]) links.push({ label: tr('청사진을 주는 임무 열기', 'Open a mission that awards it'), hash: buildHash('missions', { m: groups[0].mission[10] }) });
      }
      if (trades.length) {
        blocks.push(list(tr('위켈로 교환으로 얻기', 'From Wikelo trades'), trades.slice(0, 4).map((trade) => {
          const entry = file.trades[trade];
          const need = (entry[5] || []).slice(0, 4).map((item) => `${pickName(lang, item[0], item[1])} ${item[2]}${tr('개', '')}`).join(', ');
          return { title: pickName(lang, entry[1], entry[2], tr('이름 없는 교환', 'Untitled trade')), detail: need ? tr(`내는 것: ${need}${entry[5].length > 4 ? ' 등' : ''}`, `give: ${need}${entry[5].length > 4 ? ' and more' : ''}`) : '' };
        })));
        numbers.trades = trades.length;
      }
      if (events.length) {
        blocks.push(facts(tr('이벤트 보상', 'Event rewards'), events.slice(0, 4).map((event) => ({ label: String(event[0]), value: event[1], unit: tr('점 이상', 'points or more') })), lang));
        numbers.events = events.map((event) => event[1]);
      }
      if (!groups.length && !trades.length && !events.length && row[col.default] !== 1) {
        blocks.push(missing(tr(`${name} 청사진 얻는 방법`, `How to get the ${name} blueprint`), tr('보상 묶음에도 없고 기본 청사진도 아닙니다. 상점·전리품은 이 자료에 없습니다', 'it is in no reward pool and is not default-owned; shops and loot are not covered'), lang));
      } else if (groups.length || trades.length) {
        blocks.push(note('limit', tr(`같은 보상 묶음에 청사진이 여러 개 들어 있습니다. 한 번에 하나가 나오는지 전부 주는지: ${missingText(lang)}.`, `A reward pool holds several blueprints. Whether one or all of them are granted per completion: ${missingText(lang).toLowerCase()}.`)));
      }
    }

    const others = (ctx.alternatives?.blueprint || []).filter((item) => item.id !== id).slice(0, 3);
    if (others.length) blocks.push(note('info', tr(`같은 이름으로 시작하는 다른 청사진: ${others.map((item) => item.name).join(', ')}`, `Other blueprints matching that name: ${others.map((item) => item.name).join(', ')}`)));
    if (focus === 'materials') suggestions.push(tr(`${name} 청사진 어디서 얻어?`, `Where do I get the ${name} blueprint?`));
    else suggestions.push(tr(`${name} 만들려면 재료 뭐 필요해?`, `What materials do I need to craft the ${name}?`));
    if (mineable) suggestions.push(tr(`${mineable.name} 어디서 캐?`, `Where can I mine ${mineable.name}?`));
    if (others[0]) suggestions.push(focus === 'obtain' ? tr(`${others[0].name} 청사진 어디서 얻어?`, `Where do I get the ${others[0].name} blueprint?`) : tr(`${others[0].name} 만들려면 재료 뭐 필요해?`, `What materials do I need to craft the ${others[0].name}?`));

    return { status: 'ok', blocks, sources, freshness, links, facts: numbers, suggestions, entities };
  }
});
