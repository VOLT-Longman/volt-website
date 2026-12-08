// VOLT AI tool — hauling contracts by contractor, hauling rank and system: how many, which kinds,
// which open at a rank, and the largest single cargo order.
//
// Data: /data/ai/hauling.json (290 contracts; one small parse).
// Rules of the source data, repeated in every answer that needs them:
//   - the orders of one contract are listed separately and are NOT added up (the game files do not)
//   - a locality is where a contract is OFFERED, not its route
//   - payouts are not in these 290 contract definitions. Fixed pay amounts do exist in the mission list
//     (missions.json, hauling mission types): a question about hauling pay goes to find_missions, and
//     every answer here says where the amounts are instead of a bare "게임 자료에 없음"
//   - a cargo named in the question filters the contracts by their listed orders; 53 contracts list no
//     cargo at all, so "no contract lists it" is said as that, not as "it is never hauled"
//   - an order without an upper limit (scuMax null) is shown as "at least"

import { defineTool } from './registry.js';
import { facts, table, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTopic, columns, pickName, systemLabel, gameSource, gameFreshness, tally, candidates } from './game-data.js';
import { HAULERS, PAY_WORDS } from './find-missions.js';
import { rankParts } from './reputation-ranks.js';

const HAUL_WORDS = /운송|화물\s*계약|\bhaul(ing|s)?\b/i;
const CONTRACT_WORDS = /계약|임무|미션|\b(contracts?|missions?|jobs?)\b/i;
const NEW_WORDS = /새로|열리|풀리|추가로|\b(unlock(s|ed)?|new|opens?)\b/i;
const BIGGEST = /(제일|가장)\s*(큰|많)|최대|몇\s*scu|\b(biggest|largest|most cargo|max(imum)?)\b/i;
const COUNT_WORDS = /몇\s*개|몇\s*건|뭐\s*있|어떤|목록|나뉨|나눠|\b(how many|which|what|list)\b/i;
// Questions about climbing the ladder belong to rank_path / reputation_ranks.
const RUNS_WORDS = /몇\s*(번|회|판)|올리는\s*(법|길)|올리려면|되려면|찍으려면|\b(how many (runs|times)|rank up|to (reach|get to|become|hit))\b/i;
const KIND_LABELS = {
  local: ['지역 내', 'Local'], planetary: ['행성권', 'Planetary'], solar: ['성계 내', 'In-system'],
  interstellar: ['성계 간', 'Interstellar'], recover: ['화물 회수', 'Cargo recovery'], other: ['입문·기타', 'Intro & other']
};
const HAULING_SCOPE = 'ReputationScope_Hauling';
const FIRST_RANK = `${HAULING_SCOPE}#1`; // 교육생 / Trainee
const BEGINNER = /초보|입문|뉴비|처음|시작|beginner|starter|new player|just started|first/i;

// Systems a locality id belongs to ("RegionA" is a Pyro region; "StantonAndPyro" is both).
function localitySystems(id) {
  const out = [];
  if (/Stanton/i.test(id)) out.push('stanton');
  if (/Pyro|^Region[A-Z]$/i.test(id)) out.push('pyro');
  if (/Nyx/i.test(id)) out.push('nyx');
  return out;
}

export const haulingContracts = defineTool({
  name: 'hauling_contracts',
  intent: 'hauling',
  description: {
    ko: '운송 계약: 의뢰처(코발렉스·레드 윈드·링 가문·데드 세인츠), 운송 평판 등급, 성계별로 계약 수와 종류, 그 등급에서 받을 수 있는 계약·새로 열리는 계약, 가장 큰 화물 주문을 보여 준다.',
    en: 'Hauling contracts by contractor (Covalex, Red Wind, Ling Family, Dead Saints), hauling rank and system: counts by rank and kind, contracts open at a rank (only=new: those that open at that rank), the largest single cargo order (focus=biggest).'
  },
  kinds: ['rank'],
  keywords: [HAUL_WORDS, CONTRACT_WORDS, BIGGEST],
  examples: { ko: ['레드윈드 계약 몇 개 있고 등급별로 어떻게 나뉘어?', '코발렉스 운송 계약 제일 큰 게 몇 SCU야?'], en: ['What hauling contracts can I take as a Rookie in Pyro?'] },
  gate: 'fleet',
  args: {
    contractor: { type: 'id', kind: 'faction', description: 'hauling contractor' },
    rank: { type: 'id', kind: 'rank', description: 'hauling reputation rank of the member' },
    system: { type: 'id', kind: 'system', description: 'system where the contract is offered' },
    cargo: { type: 'id', kinds: ['commodity', 'mineral'], description: 'cargo the contract orders (only contracts that list it)' },
    kind: { type: 'enum', values: Object.keys(KIND_LABELS) },
    only: { type: 'enum', values: ['new'], description: 'new = only contracts that first open at that rank' },
    focus: { type: 'enum', values: ['list', 'biggest'], default: 'list' }
  },
  fast(q) {
    if (RUNS_WORDS.test(q.restText)) return null;
    const faction = q.of('faction')[0];
    const hauler = faction && HAULERS.has(faction.id) ? faction : null;
    const ranks = candidates(q, 'rank').filter((id) => rankParts(id)?.scope === HAULING_SCOPE);
    const system = q.of('system')[0];
    const haulWord = HAUL_WORDS.test(q.lower);
    const contractWord = CONTRACT_WORDS.test(q.restText);
    // "운송 임무 보상 얼마": the pay amounts are in the mission list, not in these contract definitions.
    if (!ranks.length && PAY_WORDS.test(q.restText) && !BIGGEST.test(q.lower)) return null;
    // "금 운송 계약": only the contracts that list that cargo.
    const cargo = q.of('commodity')[0] || q.of('mineral')[0] || null;
    const args = {};
    if (hauler) args.contractor = hauler.id;
    if (ranks.length) args.rank = ranks[0];
    if (system) args.system = system.id;
    if (cargo) args.cargo = { kind: cargo.kind, id: cargo.id };
    if (BIGGEST.test(q.lower)) args.focus = 'biggest';
    if (ranks.length && NEW_WORDS.test(q.restText)) args.only = 'new';
    if (ranks.length && contractWord) return { args, score: 0.92 };
    // A beginner asking what to haul: the contracts open at the first hauling rank.
    if (haulWord && contractWord && BEGINNER.test(q.lower)) return { args: { ...args, rank: FIRST_RANK }, score: 0.92 };
    if (haulWord && contractWord && /추천|할\s*만한|할만한|recommend|suggest|good/i.test(q.lower)) return { args, score: 0.9 };
    if (haulWord && contractWord && (hauler || system || cargo || args.focus || COUNT_WORDS.test(q.restText))) return { args, score: cargo ? 0.93 : 0.92 };
    if (hauler && /계약|\bcontracts?\b/i.test(q.restText) && !/임무|미션|\bmissions?\b/i.test(q.restText)) return { args, score: 0.92 };
    // 0.92: above the trade route rule (0.9), which also reacts to the word "hauling".
    // "그럼 파이로에서는?" style follow-ups are handled by the generic follow-up rule (system and rank are ids).
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadTopic(env, ctx, 'hauling.json');
    const col = columns(file.cols);
    const sources = [gameSource(file, lang, { ko: '운송 계약', en: 'Hauling Contracts' }, 'hauling')];
    const freshness = gameFreshness(file, lang);
    const links = [{ label: tr('운송 계약 화면에서 열기', 'Open Hauling Contracts'), hash: buildHash('hauling') }];
    const rankName = (number) => pickName(lang, file.ranks[number]?.[1], file.ranks[number]?.[2], tr(`${number}단계`, `Rank ${number}`));
    const contractorId = args.contractor ? `FactionReputation_${args.contractor}` : null;
    const contractorName = (id) => pickName(lang, file.contractors[id]?.[0], file.contractors[id]?.[1], id);
    const factionEntity = args.contractor ? getEntity(ctx.index, 'faction', args.contractor) : null;

    if (contractorId && !file.contractors[contractorId]) {
      return {
        status: 'not-found', sources, freshness, links, facts: {},
        blocks: [note('info', tr(`${factionEntity ? entityName(factionEntity, lang) : args.contractor}: 운송 계약 자료에 없는 의뢰처입니다. 운송 계약 의뢰처는 ${Object.keys(file.contractors).map(contractorName).join(', ')}입니다.`,
          `${factionEntity ? entityName(factionEntity, lang) : args.contractor} is not a contractor in the hauling contract data. The contractors are ${Object.keys(file.contractors).map(contractorName).join(', ')}.`))],
        suggestions: [tr('레드윈드 계약 몇 개 있고 등급별로 어떻게 나뉘어?', 'How many Red Wind contracts are there, by rank?')]
      };
    }

    // The member's rank: the reputation ladder has one step ("자격 없음") below the hauling contract ranks, so match by name.
    let rank = null;
    if (args.rank) {
      const parts = rankParts(args.rank);
      const entity = getEntity(ctx.index, 'rank', args.rank);
      if (parts?.scope === HAULING_SCOPE) {
        const byName = entity ? file.ranks.findIndex((row) => (row[1] && row[1] === entity.ko) || (row[2] && row[2] === entity.en)) : -1;
        rank = byName >= 0 ? byName : (parts.number - 1 >= 0 && parts.number - 1 < file.ranks.length ? parts.number - 1 : null);
      }
      if (rank === null) {
        return {
          status: 'not-found', sources, freshness, links, facts: {},
          blocks: [note('info', tr(`그 등급은 운송 평판 등급이 아닙니다. 운송 등급은 ${file.ranks.map((_row, number) => rankName(number)).join(' → ')} 순서입니다.`,
            `That is not a hauling rank. The hauling ranks are ${file.ranks.map((_row, number) => rankName(number)).join(' → ')}.`))],
          suggestions: [tr('운송 평판 등급 알려줘', 'Show the hauling reputation ranks')]
        };
      }
    }

    // The cargo asked about, by the resource ids of the contract orders (the same ids as the goods).
    const cargoId = args.cargo ? args.cargo.id : null;
    const cargoEntity = args.cargo ? getEntity(ctx.index, args.cargo.kind, args.cargo.id) : null;
    const cargoName = cargoId ? pickName(lang, file.resources[cargoId]?.[0], file.resources[cargoId]?.[1], cargoEntity ? entityName(cargoEntity, lang) : cargoId) : '';
    const listsCargo = (row) => (row[col.cargo] || []).some((order) => order[0] === cargoId);
    const base = file.rows.filter((row) => {
      if (contractorId && row[col.contractor] !== contractorId) return false;
      if (cargoId && !listsCargo(row)) return false;
      if (args.kind && row[col.kind] !== args.kind) return false;
      if (args.system && !row[col.localities].some((id) => localitySystems(id).includes(args.system))) return false;
      return true;
    });
    const openAt = (row) => row[col.minRank] <= rank && (row[col.maxRank] ?? Infinity) >= rank;
    const rows = rank === null ? base : args.only === 'new' ? base.filter((row) => row[col.minRank] === rank) : base.filter(openAt);

    const conditions = [contractorId ? contractorName(contractorId) : '', args.system ? systemLabel(ctx, args.system) : '', cargoId ? tr(`${cargoName} 주문이 있는`, `with a ${cargoName} order`) : '', args.kind ? pickName(lang, ...KIND_LABELS[args.kind]) : '',
      rank !== null ? (args.only === 'new' ? tr(`${rankName(rank)} 등급에서 새로 열리는`, `opening at ${rankName(rank)}`) : tr(`${rankName(rank)} 등급에서 받을 수 있는`, `open at ${rankName(rank)}`)) : ''].filter(Boolean);
    const title = tr(`${conditions.join(' · ')}${conditions.length ? ' ' : ''}운송 계약`, `Hauling contracts${conditions.length ? `: ${conditions.join(' · ')}` : ''}`);
    const numbers = { count: rows.length, total: file.rows.length };
    const summary = [{ label: tr('계약 수', 'Contracts'), value: rows.length, unit: tr('개', ''), note: tr(`운송 계약 전체 ${file.rows.length}개 중`, `of ${file.rows.length} hauling contracts`) }];
    if (rank !== null && args.only !== 'new') {
      const fresh = base.filter((row) => row[col.minRank] === rank).length;
      const upTo = base.filter((row) => row[col.minRank] <= rank).length;
      summary.push({ label: tr(`${rankName(rank)} 등급에서 새로 열리는 계약`, `First open at ${rankName(rank)}`), value: fresh, unit: tr('개', '') });
      if (upTo !== rows.length) {
        summary.push({ label: tr(`필요 등급이 ${rankName(rank)} 이하인 계약`, `Need ${rankName(rank)} or lower`), value: upTo, unit: tr('개', ''),
          note: tr(`낮은 등급에서만 받을 수 있는 계약 ${upTo - rows.length}개 포함`, `includes ${upTo - rows.length} that are only offered at lower ranks`) });
      }
      numbers.newAtRank = fresh; numbers.upToRank = upTo; numbers.lowerOnly = upTo - rows.length;
    }
    const blocks = [facts(title, summary, lang)];
    const remembered = [...(args.contractor ? [{ kind: 'faction', id: args.contractor }] : []), ...(args.rank ? [{ kind: 'rank', id: args.rank }] : []), ...(args.system ? [{ kind: 'system', id: args.system }] : []),
      ...(args.cargo ? [{ kind: args.cargo.kind, id: args.cargo.id }] : [])];
    // Contracts whose definition lists no cargo at all: a cargo filter can say nothing about them.
    const noCargoListed = cargoId ? file.rows.filter((row) => !(row[col.cargo] || []).length).length : 0;
    const cargoCaveat = cargoId && noCargoListed ? tr(`운송 계약 ${file.rows.length}개 중 ${noCargoListed}개는 화물 내역이 적혀 있지 않아, 그 계약들이 ${cargoName}을(를) 나르는지는 게임 자료에 없음.`,
      `${noCargoListed} of the ${file.rows.length} hauling contracts list no cargo at all, so whether those carry ${cargoName} is ${missingText(lang).toLowerCase()}.`) : '';
    if (cargoId) numbers.noCargoListed = noCargoListed;
    if (!rows.length) {
      blocks.push(note('info', cargoId
        ? tr(`화물 내역에 ${cargoName}이(가) 적힌 운송 계약은 게임 자료에 없습니다${conditions.length > 1 ? ' (위 조건 기준)' : ''}.`, `No hauling contract in the game data lists ${cargoName} as cargo${conditions.length > 1 ? ' (with the conditions above)' : ''}.`)
        : tr('조건에 맞는 운송 계약이 게임 자료에 없습니다.', 'No hauling contract in the game data matches.')));
      if (cargoCaveat) blocks.push(note('limit', cargoCaveat));
      return { status: 'empty', blocks, sources, freshness, links, facts: numbers, suggestions: [tr('운송 평판 등급 알려줘', 'Show the hauling reputation ranks'), ...(cargoId ? [tr(`${cargoName} 시세`, `${cargoName} prices`)] : [])], entities: remembered };
    }

    const byRank = file.ranks.map((_row, number) => [rankName(number), rows.filter((entry) => entry[col.minRank] === number).length]).filter((pair) => pair[1] > 0);
    const byKind = tally(rows.map((row) => row[col.kind])).map(([kind, count]) => [pickName(lang, ...(KIND_LABELS[kind] || [kind, kind])), count]);
    const byContractor = tally(rows.map((row) => row[col.contractor])).map(([id, count]) => [contractorName(id), count]);
    if (byRank.length > 1) blocks.push(facts(tr('필요 등급별', 'By rank needed'), byRank.map(([label, count]) => ({ label, value: count, unit: tr('개', '') })), lang));
    if (!contractorId && byContractor.length > 1) blocks.push(facts(tr('의뢰처별', 'By contractor'), byContractor.map(([label, count]) => ({ label, value: count, unit: tr('개', '') })), lang));
    if (!args.kind && byKind.length > 1) blocks.push(facts(tr('종류별', 'By kind'), byKind.map(([label, count]) => ({ label, value: count, unit: tr('개', '') })), lang));
    numbers.byRank = byRank; numbers.byKind = byKind; numbers.byContractor = byContractor;

    // Largest single orders (never a sum over a contract's orders).
    const orders = [];
    for (const row of rows) {
      for (const order of row[col.cargo] || []) {
        if (cargoId && order[0] !== cargoId) continue; // a cargo was asked about: only its orders
        const size = typeof order[2] === 'number' ? order[2] : order[1];
        if (typeof size === 'number') orders.push({ row, resource: order[0], size, open: typeof order[2] !== 'number', box: order[3] });
      }
    }
    orders.sort((left, right) => right.size - left.size);
    const distinct = [];
    for (const order of orders) {
      if (distinct.some((known) => known.resource === order.resource && known.size === order.size && known.row[col.minRank] === order.row[col.minRank] && known.row[col.contractor] === order.row[col.contractor])) continue;
      distinct.push(order);
      if (distinct.length >= (args.focus === 'biggest' ? 5 : 3)) break;
    }
    if (distinct.length) {
      blocks.push(table(cargoId ? tr(`가장 큰 ${cargoName} 주문`, `Largest ${cargoName} orders`) : tr('가장 큰 단일 화물 주문', 'Largest single cargo orders'), [
        { key: 'resource', label: tr('화물', 'Cargo') }, { key: 'size', label: tr('주문량', 'Order') }, { key: 'box', label: tr('상자', 'Box'), unit: 'SCU', align: 'right' },
        { key: 'rank', label: tr('필요 등급', 'Rank needed') }, { key: 'kind', label: tr('종류', 'Kind') }, ...(contractorId ? [] : [{ key: 'contractor', label: tr('의뢰처', 'Contractor') }])
      ], distinct.map((order) => ({
        resource: pickName(lang, file.resources[order.resource]?.[0], file.resources[order.resource]?.[1], order.resource),
        size: order.open ? tr(`최소 ${order.size} SCU (상한 ${missingText(lang)})`, `at least ${order.size} SCU (upper limit ${missingText(lang).toLowerCase()})`) : `${order.size} SCU`,
        box: order.box, rank: rankName(order.row[col.minRank]), kind: pickName(lang, ...(KIND_LABELS[order.row[col.kind]] || [order.row[col.kind], order.row[col.kind]])),
        contractor: contractorName(order.row[col.contractor])
      })), { lang }));
      numbers.orders = distinct.map((order) => [order.size, order.box]);
    } else blocks.push(note('missing', tr(`화물 주문 내역: ${missingText(lang)} (이 계약들에는 화물 내역이 적혀 있지 않습니다. 화물이 없다는 뜻은 아닙니다.)`, `Cargo orders: ${missingText(lang)} (these contracts list no cargo; that does not mean there is none).`)));
    if (cargoCaveat) blocks.push(note('limit', cargoCaveat));
    blocks.push(note('limit', tr(
      '주문량은 주문 하나의 값입니다. 한 계약의 주문을 합친 총량은 게임 자료에 없어 계산하지 않습니다. 성계·지역은 계약이 나오는 곳이며 실제 출발·도착 경로가 아닙니다. 이 계약 목록에는 보수 금액이 적혀 있지 않습니다. 금액이 게임 자료에 적힌 운송 임무는 "운송 임무 보수 얼마"로 물어보면 임무 목록에서 따로 보여 드립니다.',
      'Order sizes are per single order; the total of a contract\'s orders is not in the game data and is not added up. Systems and regions are where a contract is offered, not its route. This contract list holds no pay amounts. Hauling missions whose amount is written in the game data are in the mission list: ask "how much do hauling missions pay".')));

    const next = rank !== null && rank + 1 < file.ranks.length ? rankName(rank + 1) : null;
    return {
      status: 'ok', blocks, sources, freshness, links, facts: numbers,
      suggestions: [
        next ? tr(`${next} 되면 새로 받을 수 있는 운송 계약`, `Hauling contracts that open at ${next}`) : '',
        contractorId ? tr(`${contractorName(contractorId)} 운송 임무 보수 얼마`, `How much do ${contractorName(contractorId)} hauling missions pay?`) : tr('운송 임무 보수 얼마', 'How much do hauling missions pay?'),
        contractorId && args.focus !== 'biggest' ? tr(`${contractorName(contractorId)} 운송 계약 제일 큰 게 몇 SCU야?`, `What is the largest ${contractorName(contractorId)} hauling order?`) : tr('운송 평판 등급 알려줘', 'Show the hauling reputation ranks')
      ].filter(Boolean),
      entities: remembered
    };
  }
});
