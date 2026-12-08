// VOLT AI tool — which blueprints use a crafting material ("하다나이트로 뭐 만들 수 있음?").
//
// Data: /data/ai/blueprints.json, the reverse index materials[n].uses.
// The count is of blueprints, by kind; only a few examples are listed and the rest is behind the
// link #fabricator?mat=<material id>.

import { defineTool } from './registry.js';
import { facts, list, note, buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTopic, columns, pickName, gameSource, gameFreshness, tally, subject, unitLabel } from './game-data.js';
import { KIND_LABELS } from './blueprint-info.js';

const USE_WORDS = /뭐\s*(를|을)?\s*만들|뭘\s*만들|만들\s*수|만드는\s*데\s*(쓰|써)|어디(에|다)\s*(쓰|써)|쓰는\s*(설계도|청사진|곳|데)|쓰임|용도|들어가는|\b(what can i (make|craft|build)|used (for|in)|uses? of|which blueprints|what uses)\b/i;

export const materialUses = defineTool({
  name: 'material_uses',
  intent: 'crafting',
  description: {
    ko: '재료(광물) 하나로 만들 수 있는 것: 그 재료를 쓰는 청사진 수와 분류별 수, 예시.',
    en: 'What a crafting material (mineral) is used for: how many blueprints use it, split by kind, with examples. Use for "what can I make with X", "which blueprints need X".'
  },
  kinds: ['material'],
  keywords: [USE_WORDS],
  examples: { ko: ['하다나이트로 뭐 만들 수 있음?'], en: ['What can I craft with Hadanite?'] },
  gate: 'fleet',
  args: {
    material: { type: 'id', kinds: ['material', 'mineral', 'commodity'], required: true }
  },
  fast(q) {
    if (!USE_WORDS.test(q.restText) || q.of('blueprint').length) return null;
    for (const kind of ['material', 'mineral', 'commodity']) {
      const about = subject(q, kind);
      if (about) return { args: { material: { kind, id: about.id } }, score: about.fresh ? 0.9 : 0.82 };
    }
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'blueprints.json');
    const col = columns(file.cols);
    const sources = [gameSource(file, lang, { ko: '제작 청사진', en: 'Crafting blueprints' }, 'fabricator', { tab: 'mats' })];
    const freshness = gameFreshness(file, lang);
    const asked = args.material;
    const material = file.materials.find((row) => (asked.kind === 'mineral' ? row[3] === asked.id : row[0] === asked.id))
      || (asked.kind === 'mineral' ? file.materials.find((row) => row[0] === asked.id) : null);
    const askedEntity = getEntity(ctx.index, asked.kind, asked.id);
    if (!material) {
      const label = askedEntity ? entityName(askedEntity, lang) : asked.id;
      return {
        status: 'empty', sources, freshness, facts: { blueprints: 0 },
        blocks: [note('info', tr(`${label}: 이 재료를 쓰는 청사진은 게임 자료에 없습니다 (제작 재료가 아닙니다).`, `${label}: no blueprint in the game data uses it (it is not a crafting material).`))],
        links: [{ label: tr('제작 화면의 재료 목록 열기', 'Open the material list in Crafting'), hash: buildHash('fabricator', { tab: 'mats' }) }],
        suggestions: [tr('하다나이트로 뭐 만들 수 있음?', 'What can I craft with Hadanite?')]
      };
    }
    const name = pickName(lang, material[1], material[2], material[0]);
    const uses = material[5] || [];
    const byBlueprint = new Map();
    for (const use of uses) if (!byBlueprint.has(use[0])) byBlueprint.set(use[0], use);
    const rows = [...byBlueprint.values()].map((use) => ({ row: file.rows[use[0]], amount: use[1], unit: use[2] })).filter((entry) => entry.row);
    const byKind = tally(rows.map((entry) => entry.row[col.kind])).map(([kind, count]) => [pickName(lang, ...(KIND_LABELS[kind] || [kind, kind])), count]);
    const blocks = [facts(tr(`${name}를(을) 쓰는 청사진`, `Blueprints that use ${name}`), [
      { label: tr('청사진 수', 'Blueprints'), value: rows.length, unit: tr('개', '') },
      ...byKind.map(([label, count]) => ({ label, value: count, unit: tr('개', '') }))
    ], lang)];
    const smallest = [...rows].sort((left, right) => (left.row[col.size] ?? 99) - (right.row[col.size] ?? 99) || (left.amount ?? 0) - (right.amount ?? 0));
    const examples = [];
    for (const [kind] of tally(rows.map((entry) => entry.row[col.kind]))) {
      for (const entry of smallest.filter((item) => item.row[col.kind] === kind).slice(0, 4)) if (examples.length < 8) examples.push(entry);
    }
    if (examples.length) {
      blocks.push(list(tr('예시', 'Examples'), examples.map((entry) => ({
        title: pickName(lang, entry.row[col.ko], entry.row[col.en], entry.row[col.id]),
        detail: typeof entry.amount === 'number' ? `${name} ${entry.amount.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 3 })} ${unitLabel(lang, entry.unit)}` : '',
        hash: buildHash('fabricator', { bp: entry.row[col.id] })
      }))));
    }
    if (rows.length > examples.length) blocks.push(note('info', tr(`나머지 ${rows.length - examples.length}개는 제작 화면에서 볼 수 있습니다.`, `The other ${rows.length - examples.length} are on the Crafting screen.`)));
    if (material[4]) blocks.push(note('warning', tr(`${name}는(은) 아이템을 분해해도 돌려받지 못하는 재료입니다.`, `${name} is not returned when an item is dismantled.`)));
    const mineral = material[3] && getEntity(ctx.index, 'mineral', material[3]) ? material[3] : '';
    return {
      status: rows.length ? 'ok' : 'empty', blocks, sources, freshness,
      facts: { blueprints: rows.length, byKind, examples: examples.map((entry) => entry.amount), rest: rows.length - examples.length },
      links: [
        { label: tr(`제작 화면에서 ${name} 쓰는 청사진 보기`, `See blueprints using ${name} in Crafting`), hash: buildHash('fabricator', { mat: material[0] }) },
        ...(mineral ? [{ label: tr(`${name} 캐는 곳`, `Where to mine ${name}`), hash: buildHash('mining', { m: mineral }) }] : [])
      ],
      suggestions: [
        mineral ? tr(`${name} 어디서 캐?`, `Where can I mine ${name}?`) : '',
        examples[0] ? tr(`${pickName(lang, examples[0].row[col.ko], examples[0].row[col.en])} 만들려면 재료 뭐 필요해?`, `What materials do I need to craft the ${pickName(lang, examples[0].row[col.ko], examples[0].row[col.en])}?`) : ''
      ].filter(Boolean),
      entities: [
        ...(getEntity(ctx.index, 'material', material[0]) ? [{ kind: 'material', id: material[0] }] : []),
        ...(mineral ? [{ kind: 'mineral', id: mineral }] : [])
      ]
    };
  }
});
