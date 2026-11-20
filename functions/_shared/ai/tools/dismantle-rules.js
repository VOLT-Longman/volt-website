// VOLT AI tool — what comes back when an item is dismantled.
//
// Data: /data/ai/blueprints.json, the `dismantle` object (generic game-file values).
// How the efficiency turns into returned amounts (rounding, quality) is not stated in the files:
// the answer gives the value and says that.

import { getEntity, entityName } from '../resolver.js';
import { defineTool } from './registry.js';
import { facts, note, buildHash, missingText } from '../blocks.js';
import { loadTopic, pickName, gameSource, gameFreshness } from './game-data.js';

const DISMANTLE = /분해|해체|\b(dismantl\w*|disassembl\w*|break(ing)? down|scrap(ping)? (an? )?items?)\b/i;
const RETURN = /재료|돌려|회수|환급|반환|얼마|몇\s*(퍼|%|프로)|효율|\b(materials?|return\w*|refund\w*|back|recover\w*|how much|efficiency)\b/i;

export const dismantleRules = defineTool({
  name: 'dismantle_rules',
  intent: 'crafting',
  description: {
    ko: '아이템을 분해하면 재료를 얼마나 돌려받는지: 분해 효율, 걸리는 시간, 돌려받지 못하는 재료.',
    en: 'Dismantling items: the share of materials returned, the time it takes, and the materials that are never returned.'
  },
  keywords: [DISMANTLE],
  examples: { ko: ['아이템 분해하면 재료 얼마나 돌려받아?'], en: ['How much do I get back when I dismantle an item?'] },
  gate: 'fleet',
  args: {},
  fast(q) {
    if (!DISMANTLE.test(q.lower)) return null;
    return { args: {}, score: RETURN.test(q.lower) ? 0.88 : 0.78 };
  },
  async run(env, _request, _args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'blueprints.json');
    const rule = file.dismantle || {};
    const materialName = (id) => { const row = (file.materials || []).find((entry) => entry[0] === id); return row ? pickName(lang, row[1], row[2], id) : id; };
    const itemName = id => {
      const tail = String(id).split('_').pop().replace(/Ore$/, '');
      const row = file.materials?.find(entry => entry[0] === tail);
      if (row) return pickName(lang, row[1], row[2], tail);
      const ore = getEntity(ctx.index, 'mineral', 'Ore_' + tail) || getEntity(ctx.index, 'commodity', 'Ore_' + tail);
      return ore ? entityName(ore, lang) : tr('이름 미확인 광물', 'Unnamed mineral');
    };
    const lost = (rule.noReturn?.resources || []).map(materialName);
    const lostItems = (rule.noReturn?.items || []).map(itemName);
    const percent = typeof rule.efficiency === 'number' ? Math.round(rule.efficiency * 1000) / 10 : null;
    const blocks = [
      facts(tr('아이템 분해 (게임 파일 값)', 'Dismantling items (game-file values)'), [
        { label: tr('돌려받는 비율', 'Share returned'), value: percent === null ? null : `${percent}%`, ...(percent === null ? {} : { note: tr(`분해 효율 ${rule.efficiency}`, `dismantle efficiency ${rule.efficiency}`) }) },
        { label: tr('분해에 걸리는 시간', 'Time to dismantle'), value: rule.seconds, unit: tr('초', 's') },
        { label: tr('돌려받지 못하는 재료', 'Never returned'), value: lost.length ? lost.join(', ') : tr('없음', 'none') },
        ...(lostItems.length ? [{ label: tr('돌려받지 못하는 손 채광물', 'Hand-mined items never returned'), value: lostItems.join(', ') }] : [])
      ], lang),
      note('limit', tr(`이 비율이 재료 품질과 수량에 어떻게 적용되는지(반올림 등): ${missingText(lang)}. 게임 안에서 잰 값이 아니라 게임 파일의 기본 값입니다.`,
        `How this share is applied to quality and amounts (rounding and so on): ${missingText(lang).toLowerCase()}. It is the generic game-file value, not measured in game.`))
    ];
    return {
      status: 'ok', blocks,
      sources: [gameSource(file, lang, { ko: '제작 설계도', en: 'Crafting blueprints' }, 'fabricator')],
      freshness: gameFreshness(file, lang),
      facts: { efficiency: rule.efficiency ?? null, percent, seconds: rule.seconds ?? null, lost: lost.length, lostItems: lostItems.length },
      links: [{ label: tr('제작 화면 열기', 'Open Crafting'), hash: buildHash('fabricator') }],
      suggestions: [tr('하다나이트로 뭐 만들 수 있음?', 'What can I craft with Hadanite?'), tr('옴니스키 III 캐논 만들려면 재료 뭐 필요해?', 'What do I need to craft an Omnisky III Cannon?')]
    };
  }
});
