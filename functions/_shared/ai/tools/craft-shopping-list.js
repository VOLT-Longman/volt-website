// VOLT AI tool — the materials to gather for several blueprints at once (a shopping list).
//
// Data: /data/ai/blueprints.json.
// Amounts of the same material are added up per unit: SCU and pieces stay on separate lines.
// When a slot offers several materials ("pick one") the first option in the game files is used and
// the answer says so; nothing is summed across options.

import { defineTool } from './registry.js';
import { facts, table, note, buildHash } from '../blocks.js';
import { getEntity } from '../resolver.js';
import { loadTopic, pickName, gameSource, gameFreshness, unitLabel } from './game-data.js';
import { blueprintLookup, recipeSlots, MATERIAL_WORDS } from './blueprint-info.js';

const LIST_WORDS = /합쳐|합치|다\s*합|전부|모두|총|모을|쇼핑|장보기|한꺼번에|\b(total|altogether|shopping list|all of|combined|sum)\b/i;
const QUANTITY = /(\d{1,2})\s*(개|정|자루|벌|대|세트)|\bx\s*(\d{1,2})\b|(\d{1,2})\s*x\b/i;

export const craftShoppingList = defineTool({
  name: 'craft_shopping_list',
  intent: 'crafting',
  description: {
    ko: '여러 설계도(또는 같은 것 여러 개)를 만들 때 모아야 할 재료를 재료별로 합친 목록.',
    en: 'Shopping list: total materials to gather for several blueprints, or for several copies of one (quantity applies to every item). Use when two or more craftable items are named, or a count is given.'
  },
  kinds: ['blueprint'],
  keywords: [LIST_WORDS, MATERIAL_WORDS],
  examples: { ko: ['옴니스키 III 캐논이랑 스칼펠 만들 재료 다 합쳐줘'], en: ['Total materials for an Omnisky III Cannon and a Scalpel'] },
  gate: 'fleet',
  args: {
    items: { type: 'id', kind: 'blueprint', list: 6, required: true },
    quantity: { type: 'number', min: 1, max: 99, integer: true, description: 'copies of each item (default 1)' }
  },
  fast(q) {
    const named = q.of('blueprint');
    const wants = MATERIAL_WORDS.test(q.restText) || LIST_WORDS.test(q.restText);
    if (!named.length || !wants) return null;
    const count = QUANTITY.exec(q.restText);
    const quantity = count ? Number(count[1] || count[3] || count[4]) : 0;
    if (named.length < 2 && !(quantity > 1)) return null;
    return { args: { items: named.map((entity) => entity.id), ...(quantity > 1 ? { quantity } : {}) }, score: 0.91 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'blueprints.json');
    const { col, byId } = blueprintLookup(file);
    const sources = [gameSource(file, lang, { ko: '제작 설계도', en: 'Crafting blueprints' }, 'fabricator', { tab: 'cart' })];
    const freshness = gameFreshness(file, lang);
    const quantity = args.quantity || 1;
    const totals = new Map(); // "material|unit" -> { name, unit, amount, mine, used: Set }
    const made = [];
    const skipped = [];
    let seconds = 0;
    let choices = 0;
    for (const id of args.items) {
      const row = file.rows[byId.get(id)];
      const recipe = row ? recipeSlots(file, row[col.recipe], lang) : null;
      const name = row ? pickName(lang, row[col.ko], row[col.en], id) : id;
      if (!recipe) { skipped.push(name); continue; }
      made.push({ id, name });
      if (typeof recipe.seconds === 'number') seconds += recipe.seconds * quantity;
      for (const slot of recipe.slots) {
        const option = slot.options[0];
        if (!option || typeof option.amount !== 'number') continue;
        if (slot.options.length > 1) choices += 1;
        const key = `${option.id}|${option.unit}`;
        if (!totals.has(key)) totals.set(key, { name: option.name, unit: option.unit, amount: 0, mine: option.mine, used: new Set() });
        const entry = totals.get(key);
        entry.amount += option.amount * quantity;
        entry.used.add(name);
      }
    }
    if (!made.length) {
      return {
        status: 'not-found', sources, freshness, facts: {},
        blocks: [note('missing', tr(`${skipped.join(', ')}: 제작 재료가 게임 자료에 없음.`, `${skipped.join(', ')}: crafting materials are not in the game data.`))],
        links: [{ label: tr('제작 화면 열기', 'Open Crafting'), hash: buildHash('fabricator') }]
      };
    }
    const round = (value) => Math.round(value * 1000) / 1000;
    const rows = [...totals.values()].map((entry) => ({ name: entry.name, amount: `${round(entry.amount).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 3 })} ${unitLabel(lang, entry.unit)}`, used: [...entry.used].join(', '), raw: round(entry.amount), mine: entry.mine }))
      .sort((left, right) => left.name.localeCompare(right.name, lang === 'en' ? 'en' : 'ko'));
    const blocks = [
      facts(tr('모을 재료 목록', 'Materials to gather'), [
        { label: tr('만들 것', 'Items'), value: made.map((item) => item.name).join(', ') },
        { label: tr('각각 만드는 수', 'Copies of each'), value: quantity, unit: tr('개', '') },
        { label: tr('제작 시간 합계', 'Total craft time'), value: seconds, unit: tr('초', 's') }
      ], lang),
      table(tr('재료별 합계', 'Totals by material'), [{ key: 'name', label: tr('재료', 'Material') }, { key: 'amount', label: tr('필요한 양', 'Amount'), align: 'right' }, { key: 'used', label: tr('쓰는 곳', 'Used by') }], rows, { lang }),
      note('info', tr('SCU와 개(낱개)는 다른 단위라 따로 적었습니다. 양은 게임 파일 값입니다.', 'SCU and pieces are different units and are listed separately. Amounts are game-file values.'))
    ];
    if (choices) blocks.push(note('limit', tr(`재료를 고를 수 있는 칸이 ${choices}곳 있어, 게임 파일에 먼저 적힌 재료로 계산했습니다. 다른 재료는 제작 화면에서 바꿔 볼 수 있습니다.`, `${choices} part(s) allow a choice of material; the first one in the game files was used. Other choices can be tried on the Crafting screen.`)));
    if (skipped.length) blocks.push(note('missing', tr(`${skipped.join(', ')}: 제작 재료가 게임 자료에 없음 (합계에서 뺐습니다).`, `${skipped.join(', ')}: materials are not in the game data (left out of the totals).`)));
    const mineable = rows.find((row) => row.mine && getEntity(ctx.index, 'mineral', row.mine));
    return {
      status: 'ok', blocks, sources, freshness,
      facts: { items: made.length, quantity, seconds, totals: rows.map((row) => row.raw), choices },
      links: [
        { label: tr('제작 화면의 모을 재료 목록으로 열기', 'Open as a material list in Crafting'), hash: buildHash('fabricator', { tab: 'cart', list: made.map((item) => `${item.id}.${quantity}`).join(',') }) },
        ...(mineable ? [{ label: tr(`${mineable.name} 캐는 곳`, `Where to mine ${mineable.name}`), hash: buildHash('mining', { m: mineable.mine }) }] : [])
      ],
      suggestions: [
        mineable ? tr(`${mineable.name} 어디서 캐?`, `Where can I mine ${mineable.name}?`) : '',
        tr(`${made[0].name} 설계도 어디서 얻어?`, `Where do I get the ${made[0].name} blueprint?`)
      ].filter(Boolean),
      entities: [...made.map((item) => ({ kind: 'blueprint', id: item.id })), ...rows.filter((row) => row.mine && getEntity(ctx.index, 'mineral', row.mine)).slice(0, 3).map((row) => ({ kind: 'mineral', id: row.mine }))]
    };
  }
});
