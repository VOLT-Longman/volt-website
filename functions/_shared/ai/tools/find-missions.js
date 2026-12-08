// VOLT AI tool — search the mission (contract) list: how many, split by giver / type / system, and the
// ones that stand out (highest fixed pay, most reputation).
//
// Data: /data/ai/missions.json (2,259 contracts, one row each; one small parse).
// Pay kind "calc" means the reward amount is not in the game files: it is shown as "게임 자료에 없음"
// and never estimated. `sys` is where a contract is OFFERED, not where it takes place.
// A question about what hauling pays ("운송 임무 보상 얼마") is answered here, not by the hauling
// contract list: the fixed amounts are written on the hauling missions of this file (group = hauling),
// and only those literal amounts are shown.

import { defineTool } from './registry.js';
import { facts, list, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTopic, columns, once, pickName, SYSTEM_IDS, systemLabel, gameSource, gameFreshness, tally } from './game-data.js';

export const MISSION_WORDS = /임무|미션|의뢰|계약|퀘스트|\b(missions?|contracts?|jobs?|quests?)\b/i;
const HAULING_WORDS = /운송|화물\s*계약|\bhaul(ing)?\b/i;
// What a contract pays. "얼마" counts only as the whole question ("얼마야", "얼마 줘"), not inside "얼마나 있어".
export const PAY_WORDS = /보수|보상|수익|수입|돈|벌[어이수고려]|얼마\s*(야|임|에요|예요|줘|주|받|벌|\?|$)|\b(pay(s|out|outs|ing)?|paid|rewards?|earn(s|ings)?|money|credits?|auec|how much)\b/i;
const HAULING_TYPE = /^Hauling(_|$)/; // the mission types "운송", "운송 - 지역내 / 행성내 / 행성간 / 행성계간"
export const HAULERS = new Set(['Lawful_CovalexShipping', 'Lawful_RedWindLinehaul', 'Lawful_LingFamilyHauling', 'Unlawful_DeadSaints']);
const ILLEGAL = /불법|범죄|\b(illegal|unlawful|criminal)\b/i;
const LEGAL = /합법|\b(legal|lawful)\b/i;
const SHIP_REWARD = /(배|함선|우주선|탑승\s*장비|탈것)\s*(를|을)?\s*(주는|주나|줌|줘|받는|보상)|\b(reward|award|give|get)s?\b[^.?!]{0,24}\b(ships?|vehicles?)\b|\b(ships?|vehicles?)\b[^.?!]{0,16}\b(rewards?|as a reward)\b/i;
const BLUEPRINT_REWARD = /(설계도|청사진|도면)\s*(를|을)?\s*(주는|주나|줌|보상)|\bblueprints?\b[^.?!]{0,16}\b(rewards?)\b|\b(reward|award|give|drop)s?\b[^.?!]{0,16}\bblueprints?\b/i;
const TOP_PAY = /(제일|가장|최고|최대|많이)[^.?!]{0,14}(보수|보상금|돈|벌|수익)|(보수|보상금|돈)[^.?!]{0,10}(제일|가장|많이|높은|최고)|\b(highest|most|best|top|biggest)\b[^.?!]{0,20}\b(pay|paying|paid|payout|reward|fixed-pay)\b/i;
const TOP_REP = /(제일|가장|최고|많이)[^.?!]{0,14}평판|평판[^.?!]{0,10}(제일|가장|많이|높은)|\b(most|highest|best)\b[^.?!]{0,16}\b(rep|reputation|standing)\b/i;
// Mission types members name without the full wording of the Korean patch ("현상금" for "현상금 사냥").
const TYPE_HINTS = [
  ['BountyHunter', /현상금|바운티|\bbount(y|ies)\b/i], ['Mercenary', /용병|\bmercenar(y|ies)\b/i], ['Courier', /배달|\bcourier\b/i], ['Delivery', /배송|\bdeliver(y|ies)\b/i],
  ['Salvage', /샐비지|\bsalvage\b/i], ['Investigation', /조사|\binvestigations?\b/i], ['Refueling', /급유|\brefuel(ing)?\b/i], ['Maintenance', /정비|\bmaintenance\b/i],
  ['Collection', /수집|\bcollection\b/i], ['PVPMission', /\bpvp\b/i]
];
const WORK_WORDS = /일거리|일감|의뢰처|\b(gigs?|work)\b/i;
const SYSTEM_WORDS = /스탠턴|파이로|닉스|\b(stanton|pyro|nyx)\b/i;
const OFFER_WORDS = /뭐\s*(줘|주|있|해)|\b(offers?|gives?|ha(s|ve) for me)\b/i;
const STOP = new Set(['임무', '미션', '의뢰', '계약', '퀘스트', 'mission', 'missions', 'contract', 'contracts', 'the', 'a', 'of', 'for', '있어', '있음', '뭐', '뭐뭐', '몇개', '몇', '개', '알려줘', '찾아줘', 'find', 'show', 'list']);

export function searchTerms(text) {
  return String(text || '').toLowerCase().split(/[^a-z0-9가-힣]+/).filter((word) => word.length >= 2 && !STOP.has(word)).slice(0, 6);
}

// Lower-cased "ko en" text of every title, made once per parsed file.
export function titleTexts(file) {
  return once(file, 'titleTexts', () => file.titles.map((title) => `${title[0] || ''} ${title[1] || ''}`.toLowerCase()));
}

export function payCell(row, col, lang) {
  if (row[col.pay] === 1) {
    const amount = row[col.payAmount];
    const max = row[col.payMax];
    const unit = row[col.payCurrency] || 'aUEC';
    const number = (value) => value.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR');
    if (typeof amount !== 'number') return null;
    return typeof max === 'number' && max !== amount ? `${number(amount)} ~ ${number(max)} ${unit}` : `${number(amount)} ${unit}`;
  }
  if (row[col.pay] === 2) return lang === 'en' ? 'no money reward' : '돈 보상 없음';
  return null; // calculated in game: the amount is not in the game data
}

export function rankCell(file, row, col, lang) {
  const scope = row[col.scope] >= 0 ? file.scopes[row[col.scope]] : null;
  const ladder = scope ? file.ranks[scope[0]] || [] : [];
  const name = (number) => (ladder[number] ? pickName(lang, ladder[number][0], ladder[number][1], lang === 'en' ? `Rank ${number}` : `${number}단계`) : null);
  const min = Number.isInteger(row[col.minRank]) ? name(row[col.minRank]) : null;
  if (!scope || !min) return lang === 'en' ? 'no rank requirement' : '등급 조건 없음';
  return lang === 'en' ? `${min} or higher` : `${min} 이상`;
}

export const findMissions = defineTool({
  name: 'find_missions',
  intent: 'missions',
  description: {
    ko: '임무(계약) 목록을 의뢰 세력·종류·성계·불법 여부·보상으로 걸러 개수와 종류별·세력별·성계별 수, 눈에 띄는 임무를 보여 준다. 고정 보수가 가장 큰 임무도 찾는다.',
    en: 'Search missions/contracts by giver faction, mission type, system, legality or reward: returns the count, a split by type/faction/system and example missions. sort=pay finds the highest fixed-pay contracts. Use for "how many", "which missions does X give", "missions that reward ships/blueprints".'
  },
  kinds: ['faction', 'mtype'],
  keywords: [MISSION_WORDS, ILLEGAL, TOP_PAY, WORK_WORDS, SYSTEM_WORDS],
  examples: { ko: ['폭스웰 미션 뭐뭐 있음', '파이로에 불법 임무 몇 개야?'], en: ["What's the highest fixed-pay contract?"] },
  gate: 'fleet',
  args: {
    faction: { type: 'id', kind: 'faction', description: 'mission giver' },
    type: { type: 'id', kind: 'mtype', description: 'mission type' },
    system: { type: 'id', kind: 'system', description: 'system where the contract is offered' },
    place: { type: 'id', kind: 'place', description: 'place the contract is tied to' },
    legal: { type: 'enum', values: ['illegal', 'legal'] },
    reward: { type: 'enum', values: ['blueprint', 'ship'], description: 'only contracts that award blueprints / a ship' },
    group: { type: 'enum', values: ['hauling'], description: 'hauling = every hauling mission type (local, planetary, in-system, interstellar)' },
    sort: { type: 'enum', values: ['pay', 'rep'], description: 'pay = highest fixed pay first, rep = most reputation first' },
    query: { type: 'text', maxLength: 60, description: 'words of the mission title' }
  },
  fast(q) {
    // "운송 보수 얼마", "how much does hauling pay": what hauling missions pay, with or without the word "mission".
    const haulingPay = HAULING_WORDS.test(q.lower) && PAY_WORDS.test(q.restText) && !/(제일|가장)\s*(큰|많)|몇\s*scu|\b(biggest|largest)\b/i.test(q.lower);
    // "What does Red Wind offer in Nyx?" names a mission giver without the word "mission".
    if (!MISSION_WORDS.test(q.restText) && !haulingPay && !(q.of('faction').length && OFFER_WORDS.test(q.restText))) return null;
    if (q.of('blueprint').length || q.of('rank').length) return null; // blueprint_info / reputation / hauling answer those
    const faction = q.of('faction')[0];
    const type = q.of('mtype')[0];
    const system = q.of('system')[0];
    const place = system ? null : q.of('place')[0];
    const args = {};
    if (faction) args.faction = faction.id;
    if (type) args.type = type.id;
    else { const hint = TYPE_HINTS.find(([, pattern]) => pattern.test(q.restText)); if (hint) args.type = hint[0]; }
    if (system) args.system = system.id;
    if (place) args.place = place.id;
    if (ILLEGAL.test(q.lower)) args.legal = 'illegal';
    else if (LEGAL.test(q.lower)) args.legal = 'legal';
    if (SHIP_REWARD.test(q.lower)) args.reward = 'ship';
    else if (BLUEPRINT_REWARD.test(q.lower)) args.reward = 'blueprint';
    if (TOP_PAY.test(q.lower)) args.sort = 'pay';
    else if (TOP_REP.test(q.lower)) args.sort = 'rep';
    if (haulingPay && args.sort !== 'rep') {
      // The plain word "운송" is also the name of one mission type; a pay question means every hauling type.
      if (args.type === 'Hauling') delete args.type;
      if (!args.type) args.group = 'hauling';
      args.sort = 'pay';
      return { args, score: 0.93 };
    }
    if (!Object.keys(args).length) return { args, score: 0.4 }; // "미션 추천" alone: left to the planner, but on its shortlist
    // "레드윈드 운송 계약" belongs to the hauling contract list.
    const hauling = HAULING_WORDS.test(q.lower) || (faction && HAULERS.has(faction.id) && !/임무|미션|\bmissions?\b/i.test(q.restText));
    if (hauling && !args.sort && !args.legal && !args.reward) return { args, score: 0.6 };
    if (place && Object.keys(args).length === 1) return { args, score: 0.7 }; // a place alone: the places tool may know better
    return { args, score: 0.88 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'missions.json');
    const col = columns(file.cols);
    const name = (kind, id) => { const entity = getEntity(ctx.index, kind, id); return entity ? entityName(entity, lang) : id; };

    const factionNumber = args.faction ? file.factions.findIndex((row) => row[0] === args.faction) : -1;
    const wantedType = args.reward === 'ship' ? 'WIkelo_Ships' : args.type;
    const typeNumber = wantedType ? file.types.findIndex((row) => row[0] === wantedType) : -1;
    const bit = args.system ? file.systemBits[SYSTEM_IDS[args.system]] || 0 : 0;
    const placeNumber = args.place ? file.places.indexOf(args.place) : -1;
    const terms = searchTerms(args.query);
    const titles = terms.length ? titleTexts(file) : null;
    const unknownFilter = (args.faction && factionNumber < 0) || (wantedType && typeNumber < 0) || (args.place && placeNumber < 0);

    const haulingTypes = args.group === 'hauling' ? new Set(file.types.map((row, number) => (HAULING_TYPE.test(row[0]) ? number : -1)).filter((number) => number >= 0)) : null;
    const rows = unknownFilter ? [] : file.rows.filter((row) => {
      if (factionNumber >= 0 && row[col.faction] !== factionNumber) return false;
      if (haulingTypes && !haulingTypes.has(row[col.type])) return false;
      if (typeNumber >= 0 && row[col.type] !== typeNumber) return false;
      if (bit && !(row[col.sys] & bit)) return false;
      if (placeNumber >= 0 && !row[col.places].includes(placeNumber)) return false;
      if (args.legal === 'illegal' && row[col.illegal] !== 1) return false;
      if (args.legal === 'legal' && row[col.illegal] !== 0) return false;
      if (args.reward === 'blueprint' && !row[col.blueprints].length) return false;
      if (titles && !terms.every((term) => titles[row[col.title]].includes(term))) return false;
      return true;
    });

    const conditions = [
      args.faction ? name('faction', args.faction) : '',
      args.system ? systemLabel(ctx, args.system) : '',
      args.place ? name('place', args.place) : '',
      args.legal === 'illegal' ? tr('불법', 'illegal') : args.legal === 'legal' ? tr('합법', 'legal') : '',
      wantedType ? pickName(lang, file.types[typeNumber]?.[1], file.types[typeNumber]?.[2], wantedType) : '',
      haulingTypes ? tr('운송', 'hauling') : '',
      args.reward === 'blueprint' ? tr('청사진 보상', 'blueprint reward') : ''
    ].filter(Boolean);
    const title = conditions.length ? tr(`${conditions.join(' · ')} 임무`, `Missions: ${conditions.join(' · ')}`) : tr('임무', 'Missions');
    const chips = {
      org: args.faction, sys: args.system ? SYSTEM_IDS[args.system] : '', type: wantedType,
      flag: [args.legal === 'illegal' ? 'illegal' : args.legal === 'legal' ? '-illegal' : '', args.reward === 'blueprint' ? 'bp' : ''].filter(Boolean).join(','),
      place: args.place, sort: args.sort === 'pay' ? '-pay' : args.sort === 'rep' ? '-rep' : ''
    };
    const screen = buildHash('missions', chips);
    const sources = [gameSource(file, lang, { ko: '임무 찾기', en: 'Mission Finder' }, 'missions')];
    const freshness = gameFreshness(file, lang);
    const links = [{ label: tr('임무 찾기에서 이 조건으로 열기', 'Open this search in Mission Finder'), hash: screen }];

    if (!rows.length) {
      return {
        status: 'empty', sources, freshness, links, facts: { count: 0 },
        blocks: [note('info', tr(`${title}: 게임 자료에서 조건에 맞는 임무를 찾지 못했습니다.`, `${title}: no contract in the game data matches.`))],
        suggestions: [tr('폭스웰 미션 뭐뭐 있음', 'What missions does Foxwell give?'), tr('파이로에 불법 임무 몇 개야?', 'How many illegal missions are in Pyro?')],
        entities: args.faction ? [{ kind: 'faction', id: args.faction }] : []
      };
    }

    const fixed = rows.filter((row) => row[col.pay] === 1 && typeof row[col.payAmount] === 'number');
    const withBlueprint = rows.filter((row) => row[col.blueprints].length).length;
    const illegal = rows.filter((row) => row[col.illegal] === 1).length;
    const summary = [
      { label: tr('조건에 맞는 임무', 'Matching contracts'), value: rows.length, unit: tr('개', ''), note: tr(`전체 ${file.rows.length.toLocaleString('ko-KR')}개 중`, `of ${file.rows.length.toLocaleString('en-US')} in the game files`) },
      ...(args.legal ? [] : [{ label: tr('그중 불법', 'Illegal among them'), value: illegal, unit: tr('개', '') }]),
      ...(args.reward === 'blueprint' ? [] : [{ label: tr('청사진을 주는 임무', 'Award blueprints'), value: withBlueprint, unit: tr('개', '') }]),
      { label: tr('보수 금액이 게임 자료에 있는 임무', 'Pay amount is in the game data'), value: fixed.length, unit: tr('개', ''), note: tr('나머지는 게임 안에서 계산됨', 'the rest is calculated in game') }
    ];
    const blocks = [facts(title, summary, lang)];
    const split = (label, pairs, max = 6) => {
      if (pairs.length < 2 && pairs[0]?.[1] === rows.length) return;
      const shown = pairs.slice(0, max);
      const rest = pairs.slice(max).reduce((sum, pair) => sum + pair[1], 0);
      blocks.push(facts(label, [...shown.map(([key, count]) => ({ label: key, value: count, unit: tr('개', '') })), ...(rest ? [{ label: tr('그 밖', 'Others'), value: rest, unit: tr('개', '') }] : [])], lang));
    };
    const byFaction = tally(rows.map((row) => row[col.faction])).map(([number, count]) => [number >= 0 ? pickName(lang, file.factions[number][1], file.factions[number][2], file.factions[number][0]) : tr('세력 표시 없음', 'No faction listed'), count]);
    const byType = tally(rows.map((row) => row[col.type])).map(([number, count]) => [number >= 0 ? pickName(lang, file.types[number][1], file.types[number][2], file.types[number][0]) : tr('미분류', 'Unsorted'), count]);
    const bySystem = Object.entries(file.systemBits).map(([id, mask]) => [systemLabel(ctx, id.toLowerCase()), rows.filter((row) => row[col.sys] & mask).length]).filter((pair) => pair[1] > 0).sort((left, right) => right[1] - left[1]);
    // A "highest pay / most reputation" question wants the ranking, not the splits.
    if (!args.sort && !args.faction) split(tr('의뢰 세력별', 'By giver'), byFaction);
    if (!args.sort && typeNumber < 0) split(tr('종류별', 'By type'), byType);
    if (!args.sort && !args.system && bySystem.length) blocks.push(facts(tr('임무가 나오는 성계별 (여러 성계에 나오면 각각 셈)', 'By system where offered (counted in each)'), bySystem.map(([key, count]) => ({ label: key, value: count, unit: tr('개', '') })), lang));

    // Examples: one line per distinct title, in the order asked for.
    const amount = (row) => (typeof row[col.payMax] === 'number' ? row[col.payMax] : row[col.payAmount]);
    const ordered = args.sort === 'pay' ? [...fixed].sort((left, right) => amount(right) - amount(left))
      : args.sort === 'rep' ? rows.filter((row) => typeof row[col.repGain] === 'number').sort((left, right) => right[col.repGain] - left[col.repGain])
        : rows;
    const seen = new Map();
    for (const row of ordered) {
      const key = args.sort ? `${row[col.title]}|${args.sort === 'pay' ? amount(row) : row[col.repGain]}` : row[col.title];
      if (!seen.has(key)) seen.set(key, { row, count: 0 });
      seen.get(key).count += 1;
    }
    const groups = [...seen.values()];
    if (!args.sort) groups.sort((left, right) => right.count - left.count);
    const shown = groups.slice(0, args.sort ? 5 : 6);
    const items = shown.map(({ row, count }) => {
      const pair = file.titles[row[col.title]] || ['', ''];
      const faction = row[col.faction] >= 0 ? pickName(lang, file.factions[row[col.faction]][1], file.factions[row[col.faction]][2]) : '';
      const type = row[col.type] >= 0 ? pickName(lang, file.types[row[col.type]][1], file.types[row[col.type]][2]) : '';
      const systems = Object.entries(file.systemBits).filter(([, mask]) => row[col.sys] & mask).map(([id]) => systemLabel(ctx, id.toLowerCase())).join('/');
      const pay = payCell(row, col, lang);
      const rep = typeof row[col.repGain] === 'number' ? tr(`평판 +${row[col.repGain].toLocaleString('ko-KR')}`, `reputation +${row[col.repGain].toLocaleString('en-US')}`) : '';
      return {
        title: pickName(lang, pair[0], pair[1], tr('이름 없는 임무', 'Untitled contract')),
        detail: [faction, type, systems, row[col.pay] === 2 ? pay : tr(`보수 ${pay ?? missingText(lang)}`, `pay ${pay ?? missingText(lang).toLowerCase()}`), rep, rankCell(file, row, col, lang),
          count > 1 ? tr(`같은 이름 ${count}개`, `${count} with this title`) : ''].filter(Boolean).join(' · '),
        hash: buildHash('missions', { m: row[col.id] })
      };
    });
    const listTitle = args.sort === 'pay' ? tr('고정 보수가 큰 순서', 'Highest fixed pay first')
      : args.sort === 'rep' ? tr('평판을 많이 주는 순서', 'Most reputation first') : tr('이름별로 많은 순서 (예시)', 'Most common titles (examples)');
    // The smallest and the largest amount written in the game data (two literal values, nothing worked out).
    if (args.sort === 'pay' && fixed.length) {
      const units = new Set(fixed.map((row) => row[col.payCurrency] || 'aUEC'));
      const low = fixed.reduce((best, row) => (row[col.payAmount] < best[col.payAmount] ? row : best));
      const high = fixed.reduce((best, row) => (amount(row) > amount(best) ? row : best));
      const titleOf = (row) => pickName(lang, file.titles[row[col.title]]?.[0], file.titles[row[col.title]]?.[1], tr('이름 없는 임무', 'Untitled contract'));
      if (units.size === 1) {
        blocks.push(facts(tr('게임 자료에 적힌 고정 보수', 'Fixed pay written in the game data'), [
          { label: tr('금액이 적힌 임무', 'Contracts with an amount'), value: fixed.length, unit: tr('개', ''), note: tr(`조건에 맞는 ${rows.length.toLocaleString('ko-KR')}개 중`, `of ${rows.length.toLocaleString('en-US')} matching`) },
          { label: tr('가장 작은 금액', 'Smallest amount'), value: low[col.payAmount], unit: [...units][0], note: titleOf(low) },
          { label: tr('가장 큰 금액', 'Largest amount'), value: amount(high), unit: [...units][0], note: titleOf(high) }
        ], lang));
      }
    }
    if (items.length) blocks.push(list(listTitle, items));
    if (args.sort === 'pay') {
      blocks.push(note('limit', tr(
        `보수 금액이 게임 자료에 적힌 임무는 ${fixed.length.toLocaleString('ko-KR')}개뿐입니다. 나머지 ${(rows.length - fixed.length).toLocaleString('ko-KR')}개의 금액은 게임 자료에 없음(게임 안에서 계산)이라 순위에 넣지 않았습니다.`,
        `Only ${fixed.length.toLocaleString('en-US')} of these contracts have an amount in the game files. The other ${(rows.length - fixed.length).toLocaleString('en-US')} are calculated in game (not in the game data) and are not ranked.`)));
    }
    if (args.reward === 'ship') blocks.push(note('info', tr('함선·탈것을 주는 계약은 위켈로의 ‘탑승장비’ 교환 계약을 센 것입니다.', 'Contracts that give a ship or vehicle are counted from Wikelo\'s "Vehicles" trade contracts.')));

    const first = shown[0]?.row;
    const top = first ? { title: pickName(lang, file.titles[first[col.title]]?.[0], file.titles[first[col.title]]?.[1]), pay: first[col.pay] === 1 ? first[col.payAmount] : null, payMax: first[col.payMax], rep: typeof first[col.repGain] === 'number' ? first[col.repGain] : null } : null;
    const factionName = args.faction ? name('faction', args.faction) : '';
    return {
      status: 'ok', blocks, sources, freshness, links,
      facts: {
        count: rows.length, total: file.rows.length, illegal, withBlueprint, fixedPay: fixed.length, calculatedPay: rows.length - fixed.length,
        ...(args.sort === 'pay' && fixed.length ? { payRange: [Math.min(...fixed.map((row) => row[col.payAmount])), Math.max(...fixed.map((row) => amount(row)))] } : {}),
        byFaction: byFaction.slice(0, 8), byType: byType.slice(0, 8), bySystem, top,
        examples: shown.map(({ row, count }) => [amount(row) ?? null, row[col.repGain], row[col.minRep], count])
      },
      suggestions: [
        factionName ? tr(`${factionName} 평판 등급 알려줘`, `Show the ${factionName} reputation ranks`) : tr('폭스웰 미션 뭐뭐 있음', 'What missions does Foxwell give?'),
        args.sort === 'pay' ? tr('파이로에 불법 임무 몇 개야?', 'How many illegal missions are in Pyro?') : tr('고정 보수가 제일 큰 임무는?', "What's the highest fixed-pay contract?"),
        factionName && !args.system ? tr(`${factionName} 파이로 임무만`, `${factionName} missions in Pyro only`) : ''
      ].filter(Boolean),
      entities: [...(args.faction ? [{ kind: 'faction', id: args.faction }] : []), ...(args.system ? [{ kind: 'system', id: args.system }] : [])]
    };
  }
});
