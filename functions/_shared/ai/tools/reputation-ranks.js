// VOLT AI tool — a reputation ladder: its ranks, the points each rank needs, who gives that reputation.
//
// Data: /data/ai/reputation.json (9 ladders; a 6 KB file).
// "gated" is a flag in the game files; what opens the gate is not in the data, and the answer says so.

import { defineTool } from './registry.js';
import { facts, table, note, buildHash } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTopic, pickName, gameSource, gameFreshness, subject, candidates } from './game-data.js';

const REP_WORDS = /평판|등급|랭크|계급|단계|점수|몇\s*점|\b(reputation|rep|standing|ranks?|ladder|tiers?)\b/i;
const NEED_WORDS = /몇\s*점|얼마나|되려면|찍으려면|올리려면|필요|\b(how much|how many points|need|required?|reach|get to|become)\b/i;
const RUNS_WORDS = /몇\s*(번|회|판|바퀴)|얼마나\s*(해야|돌|반복)|올리는\s*(법|길|방법)|빨리\s*올|어떤\s*(임무|미션)|무슨\s*(임무|미션)|\b(how many (runs|missions|times|contracts)|which missions|fastest way|grind)\b/i;

export const rankParts = (id) => { const at = String(id || '').lastIndexOf('#'); return at > 0 ? { scope: id.slice(0, at), number: Number(id.slice(at + 1)) } : null; };

export function rankLabel(ladder, number, lang) {
  const rank = ladder?.[number];
  return rank ? pickName(lang, rank[0], rank[1], lang === 'en' ? `Rank ${number}` : `${number}단계`) : '';
}

// The ladder a faction's contracts mostly pay into.
function scopeOfFaction(file, faction) {
  let best = null;
  for (const [id, scope] of Object.entries(file.scopes)) {
    const entry = (scope.factions || []).find((row) => row[0] === faction);
    // Affinity is a side reward: a faction's own ladder comes first when it has one.
    const count = id === 'ReputationScope_Affinity' ? entry?.[1] / 1000 : entry?.[1];
    if (entry && (!best || count > best.count)) best = { id, count };
  }
  // A faction whose own contracts pay nothing may still have a rank pay bonus on a ladder (the planet security forces).
  return best?.id || (file.payBonus || []).find((entry) => entry.faction === faction)?.scope || null;
}

export const reputationRanks = defineTool({
  name: 'reputation_ranks',
  intent: 'reputation',
  description: {
    ko: '평판 등급표: 한 세력·평판 종류의 등급 이름과 등급마다 필요한 평판 점수, 그 평판을 주는 세력. 특정 등급이 되려면 몇 점인지 답한다.',
    en: 'A reputation ladder: rank names and the points each rank needs for a faction or reputation type (bounty, hauling, standing...), and who gives it. Use for "how much standing for <rank>", "what are the ranks of <faction>".'
  },
  kinds: ['rank', 'scope', 'faction'],
  keywords: [REP_WORDS, NEED_WORDS],
  examples: { ko: ['바운티헌터 길드 길드원 되려면 몇 점?', '운송 평판 등급 알려줘'], en: ['How much standing do I need for Head Contractor?'] },
  gate: 'fleet',
  args: {
    rank: { type: 'id', kind: 'rank', description: 'the rank asked about' },
    scope: { type: 'id', kind: 'scope', description: 'reputation type' },
    faction: { type: 'id', kind: 'faction' }
  },
  fast(q) {
    if (RUNS_WORDS.test(q.restText)) return null; // rank_path
    const faction = q.of('faction')[0];
    const scope = q.of('scope')[0];
    const ranks = candidates(q, 'rank');
    const about = REP_WORDS.test(q.restText) || NEED_WORDS.test(q.restText);
    if (ranks.length && about) {
      // "주니어" exists on several ladders: prefer the one of the named reputation type.
      const fits = scope ? ranks.find((id) => rankParts(id)?.scope === scope.id) : null;
      if (/계약|\bcontracts?\b/i.test(q.restText) && !REP_WORDS.test(q.restText)) return null; // "정직원 되면 받을 수 있는 계약" is the hauling list
      return { args: { rank: fits || ranks[0], ...(faction ? { faction: faction.id } : {}) }, score: 0.9 };
    }
    if ((faction || scope) && REP_WORDS.test(q.restText)) return { args: { ...(scope ? { scope: scope.id } : {}), ...(faction ? { faction: faction.id } : {}) }, score: 0.86 };
    // "거기 평판 등급은?" after a mission or faction answer.
    const before = subject(q, 'faction');
    if (before && !before.fresh && REP_WORDS.test(q.restText)) return { args: { faction: before.id }, score: 0.8 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'reputation.json');
    const sources = [gameSource(file, lang, { ko: '임무 찾기 · 평판 등급', en: 'Mission Finder · reputation ranks' }, 'missions', { tab: 'path' })];
    const freshness = gameFreshness(file, lang);
    const target = rankParts(args.rank);
    const scopeId = target?.scope || args.scope || (args.faction ? scopeOfFaction(file, args.faction) : null);
    const scope = scopeId ? file.scopes[scopeId] : null;
    const factionEntity = args.faction ? getEntity(ctx.index, 'faction', args.faction) : null;
    const factionName = (id) => { const entity = getEntity(ctx.index, 'faction', id); return entity ? entityName(entity, lang) : id; };

    if (!scope) {
      // No ladder named (or the faction gives no reputation in the game files): list the ladders.
      const rows = Object.entries(file.scopes).filter(([, entry]) => entry.ranks?.length && (entry.factions || []).length).map(([id, entry]) => ({
        name: `${pickName(lang, entry.ko, entry.en, id)}${entry.factions.length === 1 ? ` (${factionName(entry.factions[0][0])})` : ''}`,
        ranks: entry.ranks.length, top: `${rankLabel(entry.ranks, entry.ranks.length - 1, lang)}`, need: entry.ranks[entry.ranks.length - 1][2]
      }));
      return {
        status: args.faction ? 'not-found' : 'ok', sources, freshness, facts: { ladders: rows.length, rows: rows.map((row) => [row.ranks, row.need]) },
        blocks: [
          ...(args.faction ? [note('missing', tr(`${factionName(args.faction)}: 이 세력의 임무가 주는 평판은 게임 자료에 없음.`, `${factionName(args.faction)}: the game data lists no reputation given by this faction's contracts.`))] : []),
          table(tr('평판 종류', 'Reputation ladders'), [{ key: 'name', label: tr('평판', 'Reputation') }, { key: 'ranks', label: tr('등급 수', 'Ranks'), align: 'right' }, { key: 'top', label: tr('가장 높은 등급', 'Top rank') }, { key: 'need', label: tr('필요 평판', 'Points needed'), align: 'right' }], rows, { lang })
        ],
        links: [{ label: tr('등급 올리는 길 열기', 'Open rank progression'), hash: buildHash('missions', { tab: 'path' }) }],
        suggestions: [tr('바운티헌터 길드 평판 등급 알려줘', 'Show the Bounty Hunters Guild ranks'), tr('운송 평판 등급 알려줘', 'Show the hauling reputation ranks')]
      };
    }

    const ladder = scope.ranks || [];
    const scopeName = pickName(lang, scope.ko, scope.en, scopeId);
    const givers = [...(scope.factions || [])].sort((left, right) => right[1] - left[1]);
    const owner = factionEntity ? entityName(factionEntity, lang) : givers.length === 1 ? factionName(givers[0][0]) : '';
    const heading = [owner, scopeName].filter(Boolean).join(' · ');
    const blocks = [];
    const numbers = { ranks: ladder.map((rank) => rank[2]), ceiling: scope.ceiling ?? null, givers: givers.map((row) => row[1]) };

    if (target && ladder[target.number]) {
      const rank = ladder[target.number];
      const below = ladder[target.number - 1];
      const above = ladder[target.number + 1];
      blocks.push(facts(tr(`${rankLabel(ladder, target.number, lang)} 등급 (${heading})`, `${rankLabel(ladder, target.number, lang)} (${heading})`), [
        { label: tr('필요한 평판', 'Reputation needed'), value: rank[2], unit: tr('점', 'points') },
        ...(below ? [{ label: tr('바로 아래 등급', 'Rank below'), value: `${rankLabel(ladder, target.number - 1, lang)} · ${below[2].toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR')}` },
          { label: tr('아래 등급에서 더 필요한 평판', 'More needed from the rank below'), value: rank[2] - below[2], unit: tr('점', 'points') }] : []),
        ...(above ? [{ label: tr('다음 등급', 'Next rank'), value: `${rankLabel(ladder, target.number + 1, lang)} · ${above[2].toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR')}` }] : [{ label: tr('다음 등급', 'Next rank'), value: tr('없음 (가장 높은 등급)', 'none (top rank)') }]),
        ...(rank[3] ? [{ label: tr('관문 표시', 'Gate flag'), value: tr('있음', 'yes'), note: tr('뜻은 게임 자료에 없음', 'its meaning is not in the game data') }] : [])
      ], lang));
      numbers.target = rank[2];
      if (below) numbers.step = rank[2] - below[2];
    }

    // Ladders with unnamed steps (affinity has 41) show the named ranks only.
    const named = ladder.map((rank, number) => ({ rank, number })).filter((entry) => ladder.length <= 12 || entry.rank[0] || entry.rank[1]);
    const rows = named.map(({ rank, number }) => ({
      name: rankLabel(ladder, number, lang), need: rank[2],
      flag: rank[3] ? tr('관문 표시', 'gate flag') : (target && number === target.number ? tr('← 물어본 등급', '← asked') : '')
    }));
    blocks.push(table(tr(`${heading} 등급표`, `${heading} ranks`), [{ key: 'name', label: tr('등급', 'Rank') }, { key: 'need', label: tr('필요 평판', 'Points needed'), align: 'right' }, { key: 'flag', label: tr('표시', 'Note') }],
      rows.map((row) => ({ ...row, flag: row.flag || '—' })), { lang, total: ladder.length > rows.length ? ladder.length : rows.length }));
    if (givers.length) {
      blocks.push(facts(tr('이 평판을 주는 세력 (끝내면 평판을 주는 계약 수)', 'Who gives this reputation (contracts that pay it)'),
        givers.slice(0, 6).map((row) => ({ label: factionName(row[0]), value: row[1], unit: tr('개', '') })), lang));
    } else blocks.push(note('missing', tr('이 평판을 주는 임무: 게임 자료에 없음.', 'Contracts that give this reputation: not in the game data.')));
    const bonus = (file.payBonus || []).find((entry) => entry.scope === scopeId && (!args.faction || entry.faction === args.faction));
    if (bonus && args.faction) {
      blocks.push(facts(tr('등급에 따른 보수 추가 (게임 파일 값)', 'Extra pay by rank (game-file value)'),
        bonus.ranks.map((entry) => ({ label: rankLabel(ladder, entry[0], lang), value: `+${Math.round(entry[1] * 1000) / 10}%` })), lang));
      numbers.bonus = bonus.ranks.map((entry) => Math.round(entry[1] * 1000) / 10);
    }
    if (ladder.some((rank) => rank[3])) blocks.push(note('info', tr('‘관문 표시’는 게임 파일에 있는 표시이며, 관문이 어떻게 열리는지는 게임 자료에 없음.', '"Gate flag" is a marker in the game files; how the gate opens is not in the game data.')));

    const pairFaction = args.faction || (givers.length === 1 ? givers[0][0] : '');
    const hauling = scopeId === 'ReputationScope_Hauling';
    const pathOwner = pairFaction ? factionName(pairFaction) : givers.length ? factionName(givers[0][0]) : '';
    const targetName = target ? rankLabel(ladder, target.number, lang) : rankLabel(ladder, ladder.length - 1, lang);
    return {
      status: 'ok', blocks, sources, freshness, facts: numbers,
      links: [
        { label: tr('등급 올리는 길 화면에서 열기', 'Open rank progression'), hash: buildHash('missions', { tab: 'path', pp: pairFaction ? `${pairFaction}.${scopeId}` : '', pto: target ? target.number : '' }) },
        ...(hauling ? [{ label: tr('운송 계약 화면 열기', 'Open Hauling Contracts'), hash: buildHash('hauling') }] : [])
      ],
      suggestions: [
        // A ladder shared by several factions is tracked per faction: name the one with the most paying contracts.
        pathOwner ? tr(`${pathOwner} ${targetName} 되려면 임무 몇 번 해야 해?`, `How many missions to reach ${targetName} with ${pathOwner}?`) : '',
        hauling ? tr(`${targetName} 되면 새로 받을 수 있는 운송 계약`, `Hauling contracts that open at ${targetName}`) : (pairFaction ? tr(`${factionName(pairFaction)} 미션 뭐뭐 있음`, `What missions does ${factionName(pairFaction)} give?`) : '')
      ].filter(Boolean),
      entities: [{ kind: 'scope', id: scopeId }, ...(pairFaction ? [{ kind: 'faction', id: pairFaction }] : []), ...(args.rank ? [{ kind: 'rank', id: args.rank }] : [])]
        .filter((entity) => getEntity(ctx.index, entity.kind, entity.id))
    };
  }
});
