// VOLT AI tool — what can be mined at one place (a planet, moon, belt or asteroid field), by mining mode.
//
// Data: /data/ai/mining.json. Shares are rock weights within one mining mode at that place
// (game-file values), not what a player will see on arrival.

import { defineTool } from './registry.js';
import { facts, table, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { pickName, systemLabel, gameSource, gameFreshness, subject } from './game-data.js';
import { loadMining, miningView, modeLabel, rangesText, MODE_ORDER } from './mining-data.js';

const WHAT_WORDS = /뭐\s*(가|를|을)?\s*(나와|나옴|나오|나요|캐|캘|캠|있)|뭘\s*(캐|캘)|뭐가\s*나|무슨\s*(광물|돌|광석|자원)|어떤\s*(광물|돌|광석|자원)|광물|채광|캘\s*수|\b(what (can|do|could|to)[^?]{0,16}(mine|find|get)|what (ores?|minerals?|rocks?|resources?)|(ores?|minerals?) (at|on|in)|mining (at|on|in))\b/i;
const MODE_WORDS = [['hand', /손\s*채광|손으로|도보|\b(hand|fps|on foot)\b/i], ['vehicle', /차량|로크|\b(roc|vehicle|ground)\b/i], ['ship', /함선\s*채광|함선으로|\bship\b/i]];

export const miningLocation = defineTool({
  name: 'mining_location',
  intent: 'mining',
  description: {
    ko: '한 장소(행성·위성·소행성대)에서 캘 수 있는 광물과 채광 방식별 암석 스폰 비중, 함량.',
    en: 'What can be mined at one place (planet, moon, belt, asteroid field): minerals by mining mode with rock share and content. Use for "what can I mine on <place>".'
  },
  kinds: ['region'],
  keywords: [WHAT_WORDS],
  examples: { ko: ['아론 헤일로에서 뭐 나와?', '데이마르에서 뭐 캘 수 있어?'], en: ['What can I mine on Daymar?'] },
  gate: 'fleet',
  args: {
    location: { type: 'id', kinds: ['region', 'place'], required: true },
    mode: { type: 'enum', values: ['ship', 'vehicle', 'hand'] }
  },
  fast(q) {
    if (q.of('mineral').length || !WHAT_WORDS.test(q.restText)) return null;
    const about = subject(q, 'region') || subject(q, 'place');
    if (!about) return null;
    const kind = about.entity.kind;
    const mode = MODE_WORDS.find(([, pattern]) => pattern.test(q.lower))?.[0];
    // A region is always a mining area; a place needs a mining word, not only "뭐 있어".
    const sure = kind === 'region' || /캐|캘|캠|광물|광석|채광|돌|나와|나옴|나오|\b(mine|mining|ores?|minerals?|rocks?)\b/i.test(q.restText);
    if (!sure) return null;
    return { args: { location: { kind, id: about.id }, ...(mode ? { mode } : {}) }, score: about.fresh ? 0.89 : 0.82 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadMining(env, ctx);
    const view = miningView(file);
    const { mineral: m, location: l } = view;
    const sources = [gameSource(file, lang, { ko: '채광', en: 'Mining' }, 'mining', { tab: 'location' })];
    const freshness = gameFreshness(file, lang);
    const asked = args.location;
    const entity = getEntity(ctx.index, asked.kind, asked.id);
    const askedName = entity ? entityName(entity, lang) : asked.id;
    const number = view.locationNumber.get(asked.id);
    if (number === undefined) {
      // Not a mining location itself: maybe its moons are.
      const children = file.locations.filter((row) => row[l.parent] === asked.id);
      return {
        status: 'not-found', sources, freshness, facts: { children: children.length },
        blocks: [note('info', children.length
          ? tr(`${askedName}: 이곳 자체는 채광 자료에 없습니다. 딸린 곳 가운데 채광 자료가 있는 곳: ${children.slice(0, 8).map((row) => pickName(lang, row[l.ko], row[l.en], row[l.id])).join(', ')}`,
            `${askedName} itself is not in the mining data. Mining locations around it: ${children.slice(0, 8).map((row) => pickName(lang, row[l.ko], row[l.en], row[l.id])).join(', ')}`)
          : tr(`${askedName}: 채광 자료에 없는 장소입니다 (${missingText(lang)}).`, `${askedName}: not a location in the mining data (${missingText(lang).toLowerCase()}).`))],
        links: [{ label: tr('채광 화면의 장소별 보기 열기', 'Open Mining by location'), hash: buildHash('mining', { tab: 'location' }) }],
        suggestions: children.slice(0, 2).map((row) => tr(`${pickName(lang, row[l.ko], row[l.en])}에서 뭐 캘 수 있어?`, `What can I mine on ${pickName(lang, row[l.ko], row[l.en])}?`))
      };
    }
    const place = file.locations[number];
    const name = pickName(lang, place[l.ko], place[l.en], place[l.id]);
    const rocks = (view.byLocation.get(number) || []).filter((entry) => !args.mode || entry.mode === args.mode);
    const mineralIds = new Set(rocks.flatMap((entry) => entry.parts.map((part) => part.mineral[m.id])));
    const modesHere = (place[l.modes] || []).map((mode) => modeLabel(mode, lang));
    const blocks = [facts(name, [
      { label: tr('성계', 'System'), value: systemLabel(ctx, String(place[l.system]).toLowerCase()) },
      { label: tr('여기서 할 수 있는 일', 'What can be done here'), value: modesHere.length ? modesHere.join(', ') : null },
      { label: tr('암석 종류', 'Rock types'), value: rocks.length, unit: tr('종', '') },
      { label: tr('광물 종류', 'Minerals'), value: mineralIds.size, unit: tr('종', '') }
    ], lang)];
    const numbers = { rocks: rocks.length, minerals: mineralIds.size, shares: [], contents: [] };
    const biggest = (part) => Math.max(...part.ranges.map((range) => (typeof range[1] === 'number' ? range[1] : -1)));
    const modes = MODE_ORDER.filter((mode) => rocks.some((entry) => entry.mode === mode));
    for (const mode of modes) {
      const rows = rocks.filter((entry) => entry.mode === mode).sort((left, right) => (right.sharePct ?? -1) - (left.sharePct ?? -1)).map((entry) => {
        const parts = [...entry.parts].sort((left, right) => biggest(right) - biggest(left));
        for (const part of parts) for (const range of part.ranges) numbers.contents.push(range);
        return {
          rock: entry.rock ? pickName(lang, entry.rock[view.rock.ko], entry.rock[view.rock.en], entry.rock[view.rock.id]) : pickName(lang, parts[0].mineral[m.ko], parts[0].mineral[m.en]),
          share: entry.sharePct,
          content: parts.slice(0, 4).map((part) => `${pickName(lang, part.mineral[m.ko], part.mineral[m.en], part.mineral[m.id])} ${rangesText(part.ranges, missingText(lang))}`).join(' · ') + (parts.length > 4 ? tr(` 외 ${parts.length - 4}종`, ` and ${parts.length - 4} more`) : '')
        };
      });
      blocks.push(table(`${name} · ${modeLabel(mode, lang)}`, [
        { key: 'rock', label: tr('암석', 'Rock') }, { key: 'share', label: tr('암석 스폰 비중', 'Rock share'), unit: '%', align: 'right' }, { key: 'content', label: tr('들어 있는 광물과 함량', 'Minerals inside and content') }
      ], rows, { lang }));
      numbers.shares.push(rows.map((row) => row.share));
    }
    if (!rocks.length) blocks.push(note('missing', tr(`${name}에서 나오는 광물${args.mode ? ` (${modeLabel(args.mode, lang)})` : ''}: ${missingText(lang)}.`, `Minerals at ${name}${args.mode ? ` (${modeLabel(args.mode, lang)})` : ''}: ${missingText(lang).toLowerCase()}.`)));
    else blocks.push(note('info', tr('비중은 같은 채광 방식의 암석들 가운데 그 암석이 뽑힐 가중치이며, 가서 보게 될 비율이 아닙니다. 암석 하나에는 주 광물 말고 다른 광물도 조금 들어 있습니다. 게임 파일 값입니다.', 'Share is the weight of a rock within the same mining mode, not what you will see there. A rock also holds small amounts of other minerals. Game-file values.')));
    const entries = rocks.map((entry) => ({ entry, main: [...entry.parts].sort((left, right) => biggest(right) - biggest(left))[0].mineral })).filter((item) => item.main[m.listed]);
    const top = [...entries].sort((left, right) => (right.entry.sharePct ?? -1) - (left.entry.sharePct ?? -1))[0];
    const topName = top ? pickName(lang, top.main[m.ko], top.main[m.en]) : '';
    return {
      status: rocks.length ? 'ok' : 'empty', blocks, sources, freshness, facts: numbers,
      links: [
        { label: tr('채광 화면에서 이 장소 열기', 'Open this place in Mining'), hash: buildHash('mining', { loc: place[l.id] }) },
        place[l.onMap] ? { label: tr('성계지도에서 보기', 'Show on the star map'), hash: buildHash('starmap', { focus: place[l.id] }) } : { label: tr('성계지도에서 보기', 'Show on the star map'), hash: buildHash('starmap', { area: place[l.id] }) }
      ],
      suggestions: [
        topName ? tr(`${topName} 어디서 캐?`, `Where can I mine ${topName}?`) : '',
        topName ? tr(`${topName} 불안정성이랑 저항 알려줘`, `Instability and resistance of ${topName}`) : ''
      ].filter(Boolean),
      entities: [{ kind: asked.kind, id: asked.id }, ...[...new Set(entries.map((item) => item.main[m.id]))].filter((id) => getEntity(ctx.index, 'mineral', id)).slice(0, 3).map((id) => ({ kind: 'mineral', id }))]
    };
  }
});
