// VOLT AI tool — how many runs of which missions it takes to climb a reputation ladder.
//
// Same rules as the "등급 올리는 길" tab of the mission screen (js/missions.js, pathOutHtml):
//   - only contracts that pay this faction + reputation type on completion, with a number in the game files
//   - event-only contracts and contracts not meant for release are left out
//   - a contract whose rank requirement is on this same ladder counts only while the rank is inside
//     its window; any other contract counts as always open
//   - per rank step: runs = ceil(points still needed / best repeatable reward), reputation carries over
//   - once-only contracts are listed but not counted; if no repeatable contract pays at a rank, the
//     calculation stops there and says so
// It is a plain calculation from reputation values: places, cooldowns and prerequisites are not considered.
//
// Data: /data/ai/missions.json (one small parse). The index keeps one reputation reward per contract
// (its main one); contracts that also pay a second reputation are counted for the main one only.
// The start value is 0 unless the member gives their current reputation.

import { defineTool } from './registry.js';
import { facts, steps, note, buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTopic, columns, pickName, SYSTEM_IDS, systemLabel, gameSource, gameFreshness, candidates } from './game-data.js';
import { rankParts, rankLabel } from './reputation-ranks.js';

const RUNS_WORDS = /몇\s*(번|회|판|바퀴)|얼마나\s*(해야|돌|반복)|올리는\s*(법|길|방법)|올리려면|빨리\s*올|어떤\s*(임무|미션)|무슨\s*(임무|미션)|\b(how many (runs|missions|times|contracts)|which missions|fastest way|grind|rank up|level up)\b/i;
const REP_WORDS = /평판|등급|랭크|\b(reputation|rep|standing|ranks?)\b/i;
const SECONDARY_SCOPE = 'ReputationScope_Affinity';
// "평판 3000인데", "지금 5,000", "I have 30000 now" — the reputation the member has (not "몇 번").
const NOW = /(?:지금|현재|평판(?:이|은|는)?|current(?:ly)?|now|i have|i'm at|at)\D{0,12}(\d[\d,]{0,9})(?!\s*(번|회|판))/i;

export const rankPath = defineTool({
  name: 'rank_path',
  intent: 'reputation',
  description: {
    ko: '평판 등급을 올리는 길: 한 세력의 평판을 목표 등급까지 올리려면 어떤 임무를 몇 번 반복해야 하는지 등급 단계별로 계산한다 (임무 화면의 ‘등급 올리는 길’과 같은 규칙).',
    en: 'Rank progression: how many runs of which repeatable missions are needed to raise one faction\'s reputation to a target rank, step by step (same rules as the site\'s rank progression screen). Use for "how many missions to reach <rank>", "how do I rank up with <faction>".'
  },
  kinds: ['rank', 'faction', 'scope'],
  keywords: [RUNS_WORDS, REP_WORDS],
  examples: { ko: ['바운티헌터 길드 길드원 되려면 임무 몇 번 해야 해?'], en: ['How many missions to reach Guild Member with the Bounty Hunters Guild?'] },
  gate: 'fleet',
  args: {
    faction: { type: 'id', kind: 'faction' },
    scope: { type: 'id', kind: 'scope', description: 'reputation type' },
    rank: { type: 'id', kind: 'rank', description: 'target rank (default: the top rank)' },
    current: { type: 'number', min: -100000, max: 10000000, description: 'reputation the member has now (default 0)' },
    system: { type: 'id', kind: 'system', description: 'only missions offered in this system' }
  },
  fast(q) {
    if (!RUNS_WORDS.test(q.restText)) return null;
    const faction = q.of('faction')[0] || (q.prev?.entities || []).find((entity) => entity.kind === 'faction');
    const scope = q.of('scope')[0];
    const ranks = candidates(q, 'rank');
    if (!faction && !scope && !ranks.length) return null;
    if (!ranks.length && !REP_WORDS.test(q.restText)) return null;
    const args = {};
    if (faction) args.faction = faction.id;
    if (scope) args.scope = scope.id;
    if (ranks.length) args.rank = (scope && ranks.find((id) => rankParts(id)?.scope === scope.id)) || ranks[0];
    const system = q.of('system')[0];
    if (system) args.system = system.id;
    const now = NOW.exec(q.text);
    if (now) args.current = Number(now[1].replace(/,/g, ''));
    return { args, score: 0.92 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const number = (value) => value.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR');
    const file = await loadTopic(env, ctx, 'missions.json');
    const col = columns(file.cols);
    const sources = [gameSource(file, lang, { ko: '임무 찾기 · 등급 올리는 길', en: 'Mission Finder · rank progression' }, 'missions', { tab: 'path' })];
    const freshness = gameFreshness(file, lang);
    const factionName = (id) => { const entity = getEntity(ctx.index, 'faction', id); return entity ? entityName(entity, lang) : id; };
    const target = rankParts(args.rank);
    const usable = (row) => !(row[col.flags] & (file.flagBits.event | file.flagBits.oddTemplate)) && typeof row[col.repGain] === 'number' && row[col.repGain] > 0 && row[col.repScope] >= 0 && row[col.faction] >= 0;

    // Which faction + reputation type.
    let scopeId = target?.scope || args.scope || null;
    let factionId = args.faction || null;
    const pairs = new Map(); // "faction.scope" -> contracts that pay it
    for (const row of file.rows) {
      if (!usable(row)) continue;
      const key = `${file.factions[row[col.faction]][0]}.${file.scopes[row[col.repScope]][0]}`;
      pairs.set(key, (pairs.get(key) || 0) + 1);
    }
    const options = [...pairs.entries()].map(([key, count]) => { const at = key.indexOf('.'); return { faction: key.slice(0, at), scope: key.slice(at + 1), count }; })
      .filter((pair) => (!scopeId || pair.scope === scopeId) && (!factionId || pair.faction === factionId))
      .sort((left, right) => Number(left.scope === SECONDARY_SCOPE) - Number(right.scope === SECONDARY_SCOPE) || right.count - left.count);
    const pathLink = { label: tr('등급 올리는 길 화면 열기', 'Open rank progression'), hash: buildHash('missions', { tab: 'path' }) };
    if (!options.length) {
      const who = [factionId ? factionName(factionId) : '', scopeId ? pickName(lang, ...(file.scopes.find((row) => row[0] === scopeId) || []).slice(1), scopeId) : ''].filter(Boolean).join(' · ');
      return {
        status: 'empty', sources, freshness, facts: {}, links: [pathLink],
        blocks: [note('missing', tr(`${who || '이 평판'}: 끝냈을 때 이 평판을 주는 반복 임무가 게임 자료에 없음. 계산할 수 없습니다.`, `${who || 'This reputation'}: no contract in the game data pays it on completion, so nothing can be calculated.`))],
        suggestions: [tr('바운티헌터 길드 평판 등급 알려줘', 'Show the Bounty Hunters Guild ranks')]
      };
    }
    if (!factionId && options.length > 1 && options[0].scope === options[1].scope) {
      // One ladder shared by several factions (standing): each faction has its own progress, so ask which.
      return {
        status: 'empty', sources, freshness, facts: { factions: options.length }, links: [pathLink],
        blocks: [
          note('info', tr('이 평판은 세력마다 따로 쌓입니다. 어느 세력인지 알려 주세요.', 'This reputation is tracked per faction. Tell me which faction you mean.')),
          facts(tr('이 평판을 주는 세력 (평판을 주는 계약 수)', 'Factions that give it (paying contracts)'), options.slice(0, 8).map((pair) => ({ label: factionName(pair.faction), value: pair.count, unit: tr('개', '') })), lang)
        ],
        suggestions: options.slice(0, 3).map((pair) => tr(`${factionName(pair.faction)} 평판 올리려면 임무 몇 번 해야 해?`, `How many missions to rank up with ${factionName(pair.faction)}?`))
      };
    }
    factionId = options[0].faction;
    scopeId = options[0].scope;
    if (scopeId === SECONDARY_SCOPE) {
      // Affinity is paid next to a contract's main reputation, and the lookup file keeps the main one only.
      return {
        status: 'empty', sources, freshness, facts: {},
        links: [{ label: tr('등급 올리는 길 화면에서 계산하기', 'Calculate it in rank progression'), hash: buildHash('missions', { tab: 'path', pp: `${factionId}.${scopeId}` }) }],
        blocks: [note('info', tr(`${factionName(factionId)} 우호도는 임무가 주 평판과 함께 덤으로 주는 값이라 여기서는 계산하지 않습니다. 임무 화면의 ‘등급 올리는 길’에서 계산할 수 있습니다.`,
          `${factionName(factionId)} affinity is paid alongside a contract's main reputation and is not calculated here. The rank progression screen can calculate it.`))],
        suggestions: [tr(`${factionName(factionId)} 평판 등급 알려줘`, `Show the ${factionName(factionId)} reputation ranks`)]
      };
    }
    const factionNumber = file.factions.findIndex((row) => row[0] === factionId);
    const scopeNumber = file.scopes.findIndex((row) => row[0] === scopeId);
    const ladder = file.ranks[scopeId] || [];
    const scopeName = pickName(lang, file.scopes[scopeNumber][1], file.scopes[scopeNumber][2], scopeId);
    const heading = `${factionName(factionId)} · ${scopeName}`;
    const rankAt = (reputation) => { let at = 0; ladder.forEach((rank, position) => { if (rank[2] <= reputation) at = position; }); return at;};
    let reputation = typeof args.current === 'number' ? args.current : 0;
    const startRep = reputation;
    const start = rankAt(reputation);
    const goal = Math.min(ladder.length - 1, target && target.scope === scopeId && Number.isInteger(target.number) ? target.number : ladder.length - 1);
    const bit = args.system ? file.systemBits[SYSTEM_IDS[args.system]] || 0 : 0;
    const hash = buildHash('missions', { tab: 'path', pp: `${factionId}.${scopeId}`, pto: goal, prep: typeof args.current === 'number' ? args.current : '', psys: args.system ? SYSTEM_IDS[args.system] : '' });
    const links = [{ label: tr('등급 올리는 길 화면에서 열기', 'Open in rank progression'), hash }];
    const entities = [{ kind: 'faction', id: factionId }, { kind: 'scope', id: scopeId }].filter((entity) => getEntity(ctx.index, entity.kind, entity.id));
    const summary = [
      { label: tr('지금 평판', 'Reputation now'), value: startRep, unit: tr('점', 'points'), note: typeof args.current === 'number' ? '' : tr('알려 주지 않아 0으로 계산', 'not given, so 0 is used') },
      { label: tr('지금 등급', 'Rank now'), value: rankLabel(ladder, start, lang) },
      { label: tr('목표 등급', 'Target rank'), value: `${rankLabel(ladder, goal, lang)} · ${number(ladder[goal]?.[2] ?? 0)}` },
      ...(args.system ? [{ label: tr('성계', 'System'), value: systemLabel(ctx, args.system) }] : [])
    ];
    if (goal <= start) {
      return {
        status: 'ok', sources, freshness, links, entities, facts: { start: startRep, goal: ladder[goal]?.[2] ?? null },
        blocks: [facts(tr(`${heading} 등급 올리는 길`, `${heading}: rank progression`), summary, lang), note('info', tr('이미 목표 등급입니다.', 'You are already at the target rank.'))],
        suggestions: [tr(`${factionName(factionId)} 평판 등급 알려줘`, `Show the ${factionName(factionId)} reputation ranks`)]
      };
    }

    const paying = file.rows.filter((row) => usable(row) && row[col.faction] === factionNumber && row[col.repScope] === scopeNumber && (!bit || (row[col.sys] & bit)));
    const ownLadder = (row) => row[col.scope] === scopeNumber;
    const openAt = (row, rank) => !ownLadder(row) || ((row[col.minRank] ?? 0) <= rank && (row[col.maxRank] ?? Infinity) >= rank);
    const isOnce = (row) => Boolean(row[col.flags] & file.flagBits.once);
    const titleOf = (row) => pickName(lang, file.titles[row[col.title]]?.[0], file.titles[row[col.title]]?.[1], tr('이름 없는 임무', 'Untitled contract'));
    const listed = new Set();
    const items = [];
    const perStep = [];
    let total = 0;
    let stopped = null;
    let firstMission = null;
    for (let rank = start; rank < goal && stopped === null; rank += 1) {
      const need = ladder[rank + 1][2] - reputation;
      const open = paying.filter((row) => openAt(row, rank));
      const repeat = open.filter((row) => !isOnce(row));
      const best = repeat.reduce((max, row) => Math.max(max, row[col.repGain]), 0);
      const onceNow = open.filter((row) => isOnce(row) && !listed.has(row));
      for (const row of onceNow) listed.add(row);
      const stepTitle = `${rankLabel(ladder, rank, lang)} → ${rankLabel(ladder, rank + 1, lang)}`;
      const onceText = onceNow.length ? tr(` · 한 번만 할 수 있는 임무 ${onceNow.length}개 (하면 그만큼 횟수가 줄어듦)`, ` · ${onceNow.length} once-only missions (each lowers the count)`) : '';
      if (need <= 0) {
        items.push({ title: stepTitle, detail: tr('이미 도달함', 'already reached') + onceText });
      } else if (!best) {
        items.push({ title: stepTitle, detail: tr(`평판 ${number(need)} 더 필요 · 이 등급에서 평판을 주는 반복 임무가 게임 자료에 없음. 여기서부터는 계산할 수 없습니다.`, `${number(need)} more needed · no repeatable mission pays this reputation at this rank in the game data. Nothing can be calculated from here.`) + onceText });
        stopped = rank;
      } else {
        const runs = Math.ceil(need / best);
        total += runs;
        reputation += runs * best;
        const top = repeat.filter((row) => row[col.repGain] === best);
        const names = [...new Set(top.map(titleOf))];
        if (!firstMission) firstMission = top[0];
        perStep.push([need, best, runs]);
        items.push({
          title: `${stepTitle}: ${tr(`${number(runs)}회 반복`, `repeat ${number(runs)} times`)}`,
          detail: tr(`평판 ${number(need)} 더 필요 · 한 번에 +${number(best)} · 반복하기 좋은 임무: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` 외 ${names.length - 2}종` : ''}`,
            `${number(need)} more needed · +${number(best)} each · good to repeat: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}`) + onceText
        });
      }
    }
    const blocks = [
      facts(tr(`${heading} 등급 올리는 길`, `${heading}: rank progression`), [...summary,
        { label: tr('반복 임무 합계', 'Repeatable runs in total'), value: total, unit: tr('회', 'runs'), ...(stopped !== null ? { note: tr(`${rankLabel(ladder, stopped, lang)} 등급까지만 계산됨`, `calculated only up to ${rankLabel(ladder, stopped, lang)}`) } : {}) }], lang),
      steps(tr('등급 단계별', 'Step by step'), items),
      note('limit', tr('평판 값만으로 만든 단순한 계산입니다. 임무 장소, 다시 받기 대기 시간, 먼저 해야 하는 임무는 따지지 않았고, 이벤트 때만 나오는 임무는 뺐습니다. 값은 게임 파일 값이며 게임 안에서 잰 값이 아닙니다.',
        'A simple calculation from reputation values only. Locations, cooldowns and prerequisite missions are not considered, and event-only missions are left out. Values are from the game files, not measured in game.'))
    ];
    if (firstMission) links.push({ label: tr('반복하기 좋은 임무 열기', 'Open the mission to repeat'), hash: buildHash('missions', { m: firstMission[col.id] }) });
    return {
      status: 'ok', blocks, sources, freshness, links, entities,
      facts: { start: startRep, goal: ladder[goal][2], total, steps: perStep, ladder: ladder.slice(start, goal + 1).map((rank) => rank[2]) },
      suggestions: [
        tr(`${factionName(factionId)} 평판 등급 알려줘`, `Show the ${factionName(factionId)} reputation ranks`),
        tr(`${factionName(factionId)} 미션 뭐뭐 있음`, `What missions does ${factionName(factionId)} give?`)
      ]
    };
  }
});
