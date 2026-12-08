// VOLT AI tool — one mission (contract) in detail: giver, where it is offered, pay, rank requirement,
// reputation reward, cargo, blueprint rewards, cooldown.
//
// Data: /data/ai/missions.json (search index) and, when the two-parse budget of the question allows
// it, the one shard /data/ai/missions/dNN.json that holds the full record (cooldown, blueprint
// names, mission places). On a cold start the names index and the search index already used both
// parses: the answer then shows what the search index has and links to the mission screen.
// Missions are found by the words of their title; the title text typed by a member is only used to
// search and is never printed as a fact.

import { defineTool } from './registry.js';
import { facts, list, note, buildHash, missingText } from '../blocks.js';
import { loadTopic, columns, pickName, SYSTEM_IDS, systemLabel, gameSource, gameFreshness } from './game-data.js';
import { searchTerms, titleTexts, payCell, MISSION_WORDS } from './find-missions.js';

const DETAIL_WORDS = /상세|자세|조건|쿨다운|대기\s*시간|보상|보수|평판|요구|필요|\b(details?|requirements?|cooldown|rewards?|pays?|payout|about)\b/i;
const QUOTED = /["“”'‘’「」『』]([^"“”'‘’「」『』]{3,60})["“”'‘’「」『』]/;

function minutesText(value, lang) {
  if (typeof value !== 'number') return null;
  return lang === 'en' ? `${value.toLocaleString('en-US')} (game-file value, read as minutes)` : `${value.toLocaleString('ko-KR')} (게임 파일 값, 분으로 읽음)`;
}

export const missionDetails = defineTool({
  name: 'mission_details',
  intent: 'missions',
  description: {
    ko: '임무 하나의 상세: 의뢰 세력, 나오는 성계, 보수, 필요 등급, 평판 보상, 화물, 설계도 보상, 다시 받기 대기 시간. 임무 이름의 낱말로 찾는다.',
    en: 'Details of ONE mission found by words of its title (query): giver, systems, pay, rank requirement, reputation reward, cargo, blueprint rewards, cooldown. Use when the member names a specific mission.'
  },
  keywords: [MISSION_WORDS, DETAIL_WORDS],
  examples: { ko: ['"전술 타격대 필요" 임무 조건 알려줘'], en: ['Details of the "Tactical Strike Group Needed" mission'] },
  gate: 'fleet',
  args: {
    query: { type: 'text', maxLength: 60, required: true, description: 'words of the mission title' },
    faction: { type: 'id', kind: 'faction' },
    system: { type: 'id', kind: 'system' }
  },
  fast(q) {
    // Mission titles are not in the names index, so only a quoted title is sure enough to skip the planner.
    const quoted = QUOTED.exec(q.text);
    if (!quoted || !(MISSION_WORDS.test(q.restText) || DETAIL_WORDS.test(q.restText))) return null;
    const args = { query: quoted[1] };
    if (q.of('faction')[0]) args.faction = q.of('faction')[0].id;
    if (q.of('system')[0]) args.system = q.of('system')[0].id;
    return { args, score: 0.85 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'missions.json');
    const col = columns(file.cols);
    const sources = [gameSource(file, lang, { ko: '임무 찾기', en: 'Mission Finder' }, 'missions')];
    const freshness = gameFreshness(file, lang);
    const terms = searchTerms(args.query);
    const titles = titleTexts(file);
    const factionNumber = args.faction ? file.factions.findIndex((row) => row[0] === args.faction) : -1;
    const bit = args.system ? file.systemBits[SYSTEM_IDS[args.system]] || 0 : 0;
    const wanted = terms.join(' ');
    const hits = [];
    if (terms.length) {
      file.rows.forEach((row, number) => {
        const text = titles[row[col.title]];
        if (!terms.every((term) => text.includes(term))) return;
        let score = text.length ? wanted.length / text.length : 0;
        if (factionNumber >= 0 && row[col.faction] === factionNumber) score += 1;
        if (bit && (row[col.sys] & bit)) score += 0.5;
        hits.push({ row, number, score });
      });
    }
    if (!hits.length) {
      return {
        status: 'not-found', sources, freshness, facts: {},
        blocks: [note('info', tr('그 이름의 임무를 게임 자료에서 찾지 못했습니다. 임무 이름의 낱말을 그대로 적어 주세요.', 'No contract with that title was found in the game data. Try the exact words of the mission title.'))],
        links: [{ label: tr('임무 찾기 열기', 'Open Mission Finder'), hash: buildHash('missions') }],
        suggestions: [tr('폭스웰 미션 뭐뭐 있음', 'What missions does Foxwell give?')]
      };
    }
    hits.sort((left, right) => right.score - left.score || left.number - right.number);
    const best = hits[0];
    const row = best.row;
    const sameTitle = hits.filter((hit) => hit.row[col.title] === row[col.title]);
    const otherTitles = [...new Set(hits.filter((hit) => hit.row[col.title] !== row[col.title]).map((hit) => hit.row[col.title]))];
    const pair = file.titles[row[col.title]] || ['', ''];
    const title = pickName(lang, pair[0], pair[1], tr('이름 없는 임무', 'Untitled contract'));

    // Full record, only when this question still has a parse to spend.
    let full = null;
    let shard = null;
    if (!ctx.meter || ctx.meter.parses < 2) {
      try {
        shard = await loadTopic(env, ctx, `missions/d${String(Math.floor(best.number / (file.shardSize || 64))).padStart(2, '0')}.json`);
        const record = shard?.contracts?.[best.number - shard.from];
        if (record && record.id === row[col.id]) full = record;
      } catch (_error) { full = null; }
    }

    const scope = row[col.scope] >= 0 ? file.scopes[row[col.scope]] : null;
    const ladder = scope ? file.ranks[scope[0]] || [] : [];
    const rankName = (number) => (ladder[number] ? pickName(lang, ladder[number][0], ladder[number][1], tr(`${number}단계`, `Rank ${number}`)) : null);
    const systems = Object.entries(file.systemBits).filter(([, mask]) => row[col.sys] & mask).map(([id]) => systemLabel(ctx, id.toLowerCase()));
    const pay = payCell(row, col, lang);
    const repScope = row[col.repScope] >= 0 ? file.scopes[row[col.repScope]] : null;
    const rep = row[col.repGain];
    const pools = row[col.blueprints] || [];
    const blueprintCount = pools.reduce((sum, entry) => sum + (file.poolSizes[entry[0]] || 0), 0);
    const flags = row[col.flags] || 0;
    const items = [
      { label: tr('의뢰 세력', 'Giver'), value: row[col.faction] >= 0 ? pickName(lang, file.factions[row[col.faction]][1], file.factions[row[col.faction]][2]) : null },
      { label: tr('종류', 'Type'), value: row[col.type] >= 0 ? pickName(lang, file.types[row[col.type]][1], file.types[row[col.type]][2]) : null },
      { label: tr('임무가 나오는 성계', 'Offered in'), value: systems.length ? systems.join(', ') : null, note: tr('임무를 받는 곳이며, 하는 곳과 다를 수 있음', 'where it is offered, not always where it takes place') },
      { label: tr('불법 여부', 'Illegal'), value: row[col.illegal] === 1 ? tr('불법', 'yes') : row[col.illegal] === 0 ? tr('합법', 'no') : null },
      { label: tr('보수', 'Pay'), value: pay, ...(pay === null ? { note: tr('게임 안에서 계산되는 금액', 'calculated in game') } : {}) },
      { label: tr('필요 등급', 'Rank needed'), value: scope && Number.isInteger(row[col.minRank]) ? `${rankName(row[col.minRank])}${Number.isInteger(row[col.maxRank]) ? ` ~ ${rankName(row[col.maxRank])}` : tr(' 이상', ' or higher')}` : tr('등급 조건 없음', 'none'),
        ...(typeof row[col.minRep] === 'number' && scope ? { note: tr(`${pickName(lang, scope[1], scope[2], scope[0])} 평판 ${row[col.minRep].toLocaleString('ko-KR')} 이상`, `${pickName(lang, scope[1], scope[2], scope[0])} reputation ${row[col.minRep].toLocaleString('en-US')} or more`) } : {}) },
      { label: tr('끝냈을 때 평판', 'Reputation on completion'), value: typeof rep === 'number' ? `+${rep.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR')}` : null,
        ...(repScope && typeof rep === 'number' ? { note: pickName(lang, repScope[1], repScope[2], repScope[0]) } : rep === 'calc' ? { note: tr('게임 안에서 계산되는 값', 'calculated in game') } : {}) },
      ...(flags & file.flagBits.cargo ? [{ label: tr('화물', 'Cargo'), value: typeof row[col.scuMin] === 'number' ? (row[col.scuMax] && row[col.scuMax] !== row[col.scuMin] ? `${row[col.scuMin]} ~ ${row[col.scuMax]} SCU` : `${row[col.scuMin]} SCU`) : null,
        ...(typeof row[col.maxBoxScu] === 'number' ? { note: tr(`가장 큰 상자 ${row[col.maxBoxScu]} SCU`, `largest box ${row[col.maxBoxScu]} SCU`) } : {}) }] : []),
      { label: tr('설계도 보상', 'Blueprint reward'), value: pools.length ? tr(`묶음 ${pools.length}개 (설계도 ${blueprintCount}종)`, `${pools.length} pool(s), ${blueprintCount} blueprints`) : tr('없음', 'none') },
      ...(flags & file.flagBits.once ? [{ label: tr('반복', 'Repeatable'), value: tr('한 번만 할 수 있음', 'once only') }] : []),
      ...(flags & file.flagBits.event ? [{ label: tr('이벤트', 'Event'), value: tr('이벤트 때만 나오는 임무', 'event-only contract') }] : [])
    ];
    const blocks = [facts(title, items, lang)];
    const numbers = { pay: row[col.pay] === 1 ? [row[col.payAmount], row[col.payMax]] : null, minRep: row[col.minRep], repGain: typeof rep === 'number' ? rep : null,
      scu: [row[col.scuMin], row[col.scuMax], row[col.maxBoxScu]], pools: pools.length, blueprints: blueprintCount, sameTitle: sameTitle.length };

    if (full) {
      const extra = [];
      if (full.cooldown) {
        extra.push({ label: tr('끝낸 뒤 다시 받기까지', 'Cooldown after completion'), value: minutesText(full.cooldown.afterDone, lang) });
        if (typeof full.cooldown.afterAbandon === 'number') extra.push({ label: tr('포기한 뒤 다시 받기까지', 'Cooldown after abandoning'), value: minutesText(full.cooldown.afterAbandon, lang) });
        numbers.cooldown = [full.cooldown.afterDone, full.cooldown.afterAbandon];
      }
      if (full.share === 1 || full.share === 0) extra.push({ label: tr('공유', 'Shareable'), value: full.share === 1 });
      const sites = (full.sites || []).flatMap((site) => site.names || []).filter(Boolean);
      if (sites.length) extra.push({ label: tr('임무 장소 후보', 'Possible locations'), value: sites.slice(0, 4).join(', ') + (sites.length > 4 ? tr(` 외 ${sites.length - 4}곳`, ` and ${sites.length - 4} more`) : '') });
      if (extra.length) blocks.push(facts(tr('더 자세히 (게임 파일 값)', 'More (game-file values)'), extra, lang));
      const awarded = (full.blueprints || []).flatMap((entry) => (shard.pools?.[entry.pool] || []).map((blueprint) => ({ id: blueprint[0], name: pickName(lang, blueprint[1], blueprint[2], blueprint[0]) })));
      if (awarded.length) {
        blocks.push(list(tr(`보상 설계도 묶음 (${awarded.length}종)`, `Blueprint reward pool (${awarded.length})`), awarded.slice(0, 6).map((blueprint) => ({ title: blueprint.name, hash: buildHash('fabricator', { bp: blueprint.id }) }))));
        blocks.push(note('limit', tr('한 번 끝낼 때 묶음에서 하나가 나오는지 전부 주는지는 게임 자료에 없음.', 'Whether one blueprint or the whole pool is granted per completion is not in the game data.')));
        numbers.awarded = awarded.length;
      }
    } else {
      blocks.push(note('info', tr('다시 받기 대기 시간, 임무 장소, 보상 설계도 이름은 임무 화면에서 확인할 수 있습니다.', 'Cooldown, locations and the names of reward blueprints are on the mission screen.')));
    }
    if (sameTitle.length > 1) blocks.push(note('info', tr(`같은 이름의 계약이 ${sameTitle.length}개 있습니다 (등급·성계·난이도가 다름). 위는 그중 하나입니다.`, `${sameTitle.length} contracts share this title (different rank, system or difficulty). The one above is one of them.`)));
    if (otherTitles.length) {
      blocks.push(list(tr('비슷한 이름의 다른 임무', 'Other missions with similar titles'), otherTitles.slice(0, 4).map((number) => {
        const sample = hits.find((hit) => hit.row[col.title] === number);
        return { title: pickName(lang, file.titles[number][0], file.titles[number][1]), hash: buildHash('missions', { m: sample.row[col.id] }) };
      })));
    }
    if (pay === null && row[col.pay] === 0) blocks.push(note('missing', tr(`보수 금액: ${missingText(lang)} (게임 안에서 계산됩니다. 추정하지 않습니다.)`, `Pay amount: ${missingText(lang)} (calculated in game; not estimated).`)));

    return {
      status: 'ok', blocks, sources, freshness, facts: numbers,
      links: [
        { label: tr('임무 화면에서 열기', 'Open on the mission screen'), hash: buildHash('missions', { m: row[col.id] }) },
        ...(typeof rep === 'number' && rep > 0 ? [{ label: tr('이 임무로 등급 계산', 'Rank calculator for this mission'), hash: buildHash('missions', { tab: 'rank', m: row[col.id] }) }] : [])
      ],
      suggestions: [
        row[col.faction] >= 0 ? tr(`${pickName(lang, file.factions[row[col.faction]][1], file.factions[row[col.faction]][2])} 평판 등급 알려줘`, `Show the ${pickName(lang, file.factions[row[col.faction]][1], file.factions[row[col.faction]][2])} reputation ranks`) : '',
        row[col.faction] >= 0 ? tr(`${pickName(lang, file.factions[row[col.faction]][1], file.factions[row[col.faction]][2])} 미션 뭐뭐 있음`, `What missions does ${pickName(lang, file.factions[row[col.faction]][1], file.factions[row[col.faction]][2])} give?`) : ''
      ].filter(Boolean),
      entities: row[col.faction] >= 0 ? [{ kind: 'faction', id: file.factions[row[col.faction]][0] }] : []
    };
  }
});
