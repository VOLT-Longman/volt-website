// VOLT AI tool — what a mining scanner number can mean.
//
// Data: /data/ai/mining.json `signals` (base RS signature per rock type).
// Candidates are "base signature × rock count" for 1..signalMaxCount rocks. THAT RULE IS NOT IN THE
// GAME FILES (unknowns.scanner): every answer repeats it. Hand-mining rocks all share one base value
// and ground-vehicle rocks another, so the number alone cannot tell them apart.

import { defineTool } from './registry.js';
import { table, note, buildHash, missingText } from '../blocks.js';
import { getEntity } from '../resolver.js';
import { columns, pickName, gameSource, gameFreshness } from './game-data.js';
import { loadMining, modeLabel } from './mining-data.js';

const SIGNAL_WORDS = /스캐너|스캔|신호|시그니처|시그\b|무슨\s*(돌|광물|암석)|뭔\s*(돌|광물)|어떤\s*(돌|광물|암석)|\b(scanner|scan|signal|signature|rs|ping)\b/i;
// A number standing alone ("3170", "8,540"), not part of a name such as "400i" or of a decimal.
const NUMBER = /(?<![\w.,])(\d{1,3}(?:,\d{3})+|\d{3,6})(?![\w]|[.,]\d)/;
const TIER_LABELS = { common: ['흔함', 'common'], uncommon: ['보통', 'uncommon'], rare: ['드묾', 'rare'], epic: ['매우 드묾', 'epic'], legendary: ['전설', 'legendary'] };

export const scanSignal = defineTool({
  name: 'scan_signal',
  intent: 'mining',
  description: {
    ko: '채광 스캐너에 뜬 숫자가 어떤 암석 몇 개일 수 있는지 후보를 보여 준다.',
    en: 'Mining scanner number -> candidate rock types and rock counts (base signature x count). Use when the member gives a scanner / RS signal value.'
  },
  keywords: [SIGNAL_WORDS],
  examples: { ko: ['스캐너에 3170 뜨는데 이거 무슨 돌이야?'], en: ['My scanner shows 8540, what rock is that?'] },
  gate: 'fleet',
  args: {
    value: { type: 'number', min: 100, max: 500000, integer: true, required: true, description: 'the number on the scanner' }
  },
  fast(q) {
    const found = NUMBER.exec(q.text); // the whole message: the word list drops the comma of "8,540"
    if (!found || !SIGNAL_WORDS.test(q.lower)) return null;
    if (/^\s*(scu|auec|uec|만|억|천|원|km|%)/i.test(q.text.slice(found.index + found[0].length))) return null; // "3000 SCU", "500만"
    return { args: { value: Number(found[1].replace(/,/g, '')) }, score: 0.9 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadMining(env, ctx);
    const col = columns(file.signalCols);
    const value = args.value;
    const maxCount = file.signalMaxCount || 30;
    const sources = [gameSource(file, lang, { ko: '채광 · 신호값으로 찾기', en: 'Mining · find by signal' }, 'mining', { tab: 'sig' })];
    const freshness = gameFreshness(file, lang);
    const links = [{ label: tr('채광 화면의 신호값 찾기에서 열기', 'Open in Mining signal finder'), hash: buildHash('mining', { tab: 'sig', sv: value }) }];
    const rule = note('limit', tr(
      `스캐너 숫자가 ‘암석 하나의 기본 신호 값 × 무리의 암석 수’로 나온다는 규칙은 게임 자료에 없음(게임 안 확인 필요). 아래는 그 규칙으로 맞춰 본 후보입니다.`,
      `The rule "scanner number = base signature of one rock × number of rocks" is not in the game data (it needs checking in game). The candidates below assume that rule.`));

    const exact = [];
    let nearest = null;
    for (const signal of file.signals || []) {
      const base = signal[col.sig];
      if (typeof base !== 'number' || base <= 0) continue;
      for (let count = 1; count <= maxCount; count += 1) {
        const total = base * count;
        const listed = (signal[col.listedCounts] || []).includes(count);
        if (total === value) exact.push({ signal, count, listed });
        else if (listed && (!nearest || Math.abs(total - value) < Math.abs(nearest.total - value))) nearest = { signal, count, total, listed };
      }
    }
    const rowOf = ({ signal, count, listed, total }) => ({
      rock: pickName(lang, signal[col.ko], signal[col.en]), mode: modeLabel(signal[col.lane], lang),
      math: `${signal[col.sig].toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR')} × ${count}${total ? ` = ${total.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR')}` : ''}`,
      tier: signal[col.tier] ? pickName(lang, ...(TIER_LABELS[signal[col.tier]] || [signal[col.tier], signal[col.tier]])) : '—',
      listed: listed ? tr('자료에 있는 무리 크기', 'cluster size listed in the files') : tr('자료에 없는 무리 크기', 'cluster size not listed')
    });
    const columnsOut = [
      { key: 'rock', label: tr('암석', 'Rock') }, { key: 'mode', label: tr('방식', 'Mode') }, { key: 'math', label: tr('기본 신호 × 개수', 'Base signal × count') },
      { key: 'tier', label: tr('희귀도', 'Rarity') }, { key: 'listed', label: tr('무리 크기', 'Cluster size') }
    ];
    if (!exact.length) {
      const blocks = [note('info', tr(`${value.toLocaleString('ko-KR')}에 딱 맞는 암석 조합을 게임 자료에서 찾지 못했습니다.`, `No rock type and count in the game data gives exactly ${value.toLocaleString('en-US')}.`))];
      if (nearest) blocks.push(table(tr('가장 가까운 값', 'Closest value'), columnsOut, [rowOf(nearest)], { lang }));
      blocks.push(rule);
      return {
        status: 'empty', blocks, sources, freshness, links, facts: { value, nearest: nearest ? [nearest.signal[col.sig], nearest.count, nearest.total] : null },
        suggestions: [tr('스캐너에 3170 뜨는데 이거 무슨 돌이야?', 'My scanner shows 3170, what rock is that?')]
      };
    }
    exact.sort((left, right) => Number(right.listed) - Number(left.listed) || left.count - right.count);
    const lanes = new Set(exact.map((item) => item.signal[col.lane]));
    const blocks = [table(tr(`스캐너 값 ${value.toLocaleString('ko-KR')} · 후보`, `Scanner value ${value.toLocaleString('en-US')} · candidates`), columnsOut, exact.map(rowOf), { lang }), rule];
    if (lanes.has('hand') || lanes.has('vehicle')) {
      blocks.push(note('info', tr('손 채광 암석끼리, 지상 차량 채광 암석끼리는 기본 신호 값이 같아서 숫자만으로는 어떤 광물인지 가릴 수 없습니다.',
        'Hand-mining rocks share one base value and ground-vehicle rocks share another, so the number alone cannot tell which mineral it is.')));
    }
    const best = exact[0];
    const mineral = best.signal[col.mineral] && getEntity(ctx.index, 'mineral', best.signal[col.mineral]) ? best.signal[col.mineral] : '';
    const bestName = pickName(lang, best.signal[col.ko], best.signal[col.en]);
    if (mineral) links.push({ label: tr(`${bestName} 캐는 곳`, `Where to mine ${bestName}`), hash: buildHash('mining', { m: mineral }) });
    if (!exact.some((item) => item.listed)) blocks.push(note('warning', tr(`맞는 후보의 무리 크기가 게임 파일에 적힌 크기가 아닙니다 (${missingText(lang)}). 다른 값일 수 있습니다.`, `None of the matching cluster sizes is listed in the game files (${missingText(lang).toLowerCase()}); it may be something else.`)));
    return {
      status: 'ok', blocks, sources, freshness, links,
      facts: { value, candidates: exact.map((item) => [item.signal[col.sig], item.count]), count: exact.length },
      suggestions: mineral ? [tr(`${bestName} 어디서 캐?`, `Where can I mine ${bestName}?`), tr(`${bestName} 불안정성이랑 저항 알려줘`, `Instability and resistance of ${bestName}`), tr(`${bestName} 정제 어디가 제일 좋아?`, `Best refinery for ${bestName}?`)] : [],
      entities: mineral ? [{ kind: 'mineral', id: mineral }] : []
    };
  }
});
