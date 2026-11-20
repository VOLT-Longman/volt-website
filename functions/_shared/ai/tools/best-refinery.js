// Game-file refinery locations. A station's amenity tag does not verify a yield bonus.
import { defineTool } from './registry.js';
import { list, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { columns, pickName, systemLabel, gameSource, subject } from './game-data.js';
import { loadMining, miningView } from './mining-data.js';

const REFINE_WORDS = /정제|\brefin\w*/i;
const ASK_WORDS = /어디|어느|좋|수율|추천|보너스|최고|제일|\b(best|where|which|yield|bonus|good|recommend\w*)\b/i;
export const bestRefinery = defineTool({
  name: 'best_refinery',
  intent: 'mining',
  description: {
    ko: '게임 자료에 정제소로 표시된 위치와 정제 후 상품이 있는지 안내한다.',
    en: 'Shows the locations tagged as refineries in the game data and whether the mineral has a refined product.'
  },
  kinds: ['mineral'],
  keywords: [REFINE_WORDS, /수율|\byield\b/i],
  examples: { ko: ['퀀터늄 정제 어디가 제일 좋아?'], en: ['Best refinery for Quantainium?'] },
  gate: 'fleet',
  args: {
    mineral: { type: 'id', kind: 'mineral', required: true },
    system: { type: 'id', kind: 'system' }
  },
  fast(q) {
    if (!REFINE_WORDS.test(q.lower)) return null;
    const about = subject(q, 'mineral');
    if (!about) return null;
    if (q.of('place').length && !q.of('mineral').length) return null; // "옐라 근처 정제소" is a place question
    if (!ASK_WORDS.test(q.restText) && about.fresh) return { args: { mineral: about.id }, score: 0.6 };
    const system = q.of('system')[0];
    return { args: { mineral: about.id, ...(system ? { system: system.id } : {}) }, score: about.fresh ? 0.9 : 0.85 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadMining(env, ctx);
    const view = miningView(file);
    const m = view.mineral;
    const r = columns(file.refineryCols);
    const row = view.mineralById.get(args.mineral);
    const entity = getEntity(ctx.index, 'mineral', args.mineral);
    const name = row ? pickName(lang, row[m.ko], row[m.en], args.mineral) : (entity ? entityName(entity, lang) : args.mineral);
    const gameRefineries = (file.refineries || []).filter((place) => !args.system || String(place[r.system]).toLowerCase() === args.system);
    // One line per system, so all of them fit in a short answer.
    const gameList = () => {
      const bySystem = new Map();
      for (const place of gameRefineries) {
        const key = String(place[r.system]).toLowerCase();
        if (!bySystem.has(key)) bySystem.set(key, []);
        const name = pickName(lang, place[r.ko], place[r.en], '');
        bySystem.get(key).push(name && !/^PYAM-FARSTAT-/i.test(name) ? name : null);
      }
      return list(tr(`정제소 표시가 있는 곳 (게임 파일, ${gameRefineries.length}곳)`, `Places with the refinery tag (game files, ${gameRefineries.length})`),
        [...bySystem.entries()].map(([system, names]) => {
          const visible = names.filter(Boolean);
          const unknown = names.length - visible.length;
          if (unknown) visible.push(tr(`이름 미확인 ${unknown}곳`, `${unknown} unnamed`));
          return { title: tr(`${systemLabel(ctx, system)} ${names.length}곳`, `${systemLabel(ctx, system)} (${names.length})`), detail: visible.join(', ') };
        }));
    };
    const tagNote = note('limit', tr('정제소 표시는 성계지도의 편의시설 표시일 뿐, 정제 창구가 실제로 열려 있다는 보장은 아닙니다.', 'The refinery tag is a star-map amenity label; it does not guarantee that a refinery desk is open.'));
    const gameSourceRow = gameSource(file, lang, { ko: '채광 · 정제소 목록', en: 'Mining · refinery list' }, 'mining', { tab: 'ref' });
    const entities = row && entity ? [{ kind: 'mineral', id: args.mineral }] : [];
    const baseLinks = [{ label: tr('채광 화면의 정제소 찾기 열기', 'Open the refinery finder in Mining'), hash: buildHash('mining', { tab: 'ref' }) }];

    if (row && !row[m.refined]) {
      return {
        status: 'empty', sources: [gameSourceRow], freshness: { label: tr('게임 자료 기준', 'Game data built'), at: file.builtAt || null }, links: baseLinks, entities, facts: {},
        blocks: [note('info', tr(`${name}은(는) 게임 자료에 정제 후 상품이 없는 광물입니다 (정제하지 않고 그대로 팝니다).`, `${name} has no refined product in the game data (it is sold as it is, not refined).`))],
        suggestions: [tr(`${name} 어디서 캐?`, `Where can I mine ${name}?`)]
      };
    }

    return {
      status: 'ok', links: baseLinks, entities, sources: [gameSourceRow],
      freshness: { label: tr('게임 자료 기준', 'Game data built'), at: file.builtAt || null },
      facts: { refineries: gameRefineries.length },
      blocks: [note('missing', tr(`${name} 정제소별 수율: ${missingText(lang)}.`,
        `Refinery yield for ${name}: ${missingText(lang)}.`)), ...(gameRefineries.length ? [gameList(), tagNote] : [])],
      suggestions: [tr(`${name} 어디서 캐?`, `Where can I mine ${name}?`)]
    };
  }
});
