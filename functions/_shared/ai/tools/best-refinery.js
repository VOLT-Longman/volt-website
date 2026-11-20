// VOLT AI tool — the best refinery for one mineral.
//
// Refinery yield numbers are NOT in the game files. The only numbers are the yield bonuses (%) that
// UEX players report; they are read in-process through loadUexDerived (the same cache the mining
// screen's /api/uex/refineries and /api/uex/terminals use; this tool never fetches the site's own
// API). Every row carries the day UEX says the report was last changed, and the answer says when the
// table was fetched. Yield reports change rarely, so reports older than the 3-day window used for
// prices are still listed, each marked as an old report, instead of leaving the table empty.
// When UEX cannot be read the answer says "게임 자료에 없음" for the yield and lists the places
// that carry the game's refinery tag (/data/ai/mining.json `refineries`) without any number.
// That tag is a star-map label; it does not prove a refinery desk is open (unknowns.refineries).

import { defineTool } from './registry.js';
import { facts, table, list, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadUexDerived } from '../../uex-proxy.js';
import { buildRefineries } from '../../../api/uex/refineries.js';
import { buildTerminals } from '../../../api/uex/terminals.js';
import { columns, pickName, systemLabel, gameSource, subject } from './game-data.js';
import { loadMining, miningView } from './mining-data.js';

const DAY = 24 * 60 * 60;
const FRESH_SECONDS = 3 * DAY;
const YIELDS_SOURCE = { cacheName: 'refineries/v1', upstreamPaths: ['refineries_yields', 'refineries_methods'], ttlSeconds: DAY, build: buildRefineries, isUsable: (data) => data.yields.length > 0 && data.methods.length > 0 };
const TERMINALS_SOURCE = { cacheName: 'terminals/v1', upstreamPaths: ['terminals'], ttlSeconds: DAY / 2, build: buildTerminals, isUsable: (data) => data.length > 0 };
// Names that differ between the game files and UEX (same table as js/mining.js).
const UEX_ALIASES = { Raw_Ice: 'Ice (Raw)', RawSilicon: 'Silicon (Raw)', RawOuratite: 'Ouratite (Raw)' };
const REFINE_WORDS = /정제|\brefin\w*/i;
const ASK_WORDS = /어디|어느|좋|수율|추천|보너스|최고|제일|\b(best|where|which|yield|bonus|good|recommend\w*)\b/i;
const norm = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const stationKey = (value) => norm(String(value || '').replace(/\([^)]*\)/g, ' ').replace(/^refinement (processing|center)\s*-\s*/i, '').replace(/\bstation\b/ig, ' '));

async function readUex(ctx) {
  try {
    if (!ctx?.context?.request) return null;
    const [yields, terminals] = await Promise.all([loadUexDerived(ctx.context, YIELDS_SOURCE), loadUexDerived(ctx.context, TERMINALS_SOURCE)]);
    if (yields?.error || !yields?.payload?.data) return null;
    return {
      data: yields.payload.data, fetchedAt: yields.payload.meta?.fetchedAt || null, stale: Boolean(yields.stale),
      terminals: terminals?.payload?.data && !terminals.error ? terminals.payload.data.filter((row) => row && row.type === 'refinery') : []
    };
  } catch (_error) {
    return null; // no cache, no network: handled as "UEX unavailable"
  }
}

export const bestRefinery = defineTool({
  name: 'best_refinery',
  intent: 'mining',
  description: {
    ko: '광물 하나를 정제하기 좋은 정제소: UEX 이용자 보고 수율 보너스(%)가 높은 순서와 보고일. 수율 숫자는 게임 파일에 없다.',
    en: 'Best refinery for one mineral: refineries ranked by the yield bonus (%) reported on UEX, with report dates. Yield numbers are not in the game files. Use for "where should I refine X".'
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
        bySystem.get(key).push(pickName(lang, place[r.ko], place[r.en], place[r.id]));
      }
      return list(tr(`정제소 표시가 있는 곳 (게임 파일, ${gameRefineries.length}곳)`, `Places with the refinery tag (game files, ${gameRefineries.length})`),
        [...bySystem.entries()].map(([system, names]) => ({ title: tr(`${systemLabel(ctx, system)} ${names.length}곳`, `${systemLabel(ctx, system)} (${names.length})`), detail: names.join(', ') })));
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

    const uex = await readUex(ctx);
    const wanted = row ? [UEX_ALIASES[row[m.id]], row[m.en]].filter(Boolean).map(norm) : [];
    const base = row ? norm(String(row[m.en]).split('(')[0]) : '';
    const commodityId = uex ? Number(Object.entries(uex.data.commodities || {}).find(([, label]) => wanted.includes(norm(label)))?.[0]
      ?? Object.entries(uex.data.commodities || {}).find(([, label]) => String(label).includes('(') && norm(String(label).split('(')[0]) === base)?.[0] ?? 0) : 0;
    const reports = uex && commodityId ? uex.data.yields.filter((entry) => entry.c === commodityId) : [];

    if (!uex || !reports.length) {
      const why = !uex ? tr('UEX 정제 보고를 지금 불러올 수 없습니다', 'the UEX refinery reports cannot be loaded right now')
        : tr('UEX에 이 광물의 정제 수율 보고가 없습니다', 'UEX has no refining yield report for this mineral');
      return {
        status: 'unavailable', links: baseLinks, entities,
        sources: [gameSourceRow], freshness: { label: tr('UEX 정제 수율 보고', 'UEX refinery yield reports'), at: uex?.fetchedAt || null, status: 'unavailable' },
        facts: { refineries: gameRefineries.length },
        blocks: [
          note('missing', tr(`${name} 정제소별 수율: ${missingText(lang)} (${why}). 수율 숫자는 게임 파일에 없어 UEX 이용자 보고로만 답할 수 있습니다.`,
            `Refinery yield for ${name}: ${missingText(lang)} (${why}). Yield numbers are not in the game files; only UEX player reports can answer this.`)),
          ...(gameRefineries.length ? [gameList(), tagNote] : [])
        ],
        suggestions: [tr(`${name} 어디서 캐?`, `Where can I mine ${name}?`)]
      };
    }

    const now = Math.floor((ctx.now || Date.now()) / 1000);
    const terminals = new Map(uex.terminals.map((terminal) => [terminal.id, terminal]));
    const gameByKey = new Map((file.refineries || []).map((place) => [stationKey(place[r.en]), place]));
    const rows = reports.map((entry) => {
      const terminal = terminals.get(entry.t);
      const keys = terminal ? [terminal.station, terminal.nick, terminal.city, terminal.name].map(stationKey).filter(Boolean) : [];
      const game = keys.map((key) => gameByKey.get(key)).find(Boolean) || null;
      const system = String(game?.[r.system] || terminal?.system || '').toLowerCase();
      return {
        entry, system,
        name: game ? pickName(lang, game[r.ko], game[r.en]) : (terminal?.station || terminal?.city || terminal?.nick || terminal?.name || tr(`정제소 #${entry.t}`, `Refinery #${entry.t}`)),
        check: game ? tr('게임 파일 · UEX 모두', 'game files and UEX') : tr('UEX에만 있음', 'UEX only')
      };
    }).filter((item) => !args.system || item.system === args.system).sort((left, right) => right.entry.v - left.entry.v);
    const date = (seconds) => (seconds ? new Date(seconds * 1000).toISOString().slice(0, 10) : null);
    const newest = rows.reduce((max, item) => Math.max(max, item.entry.at || 0), 0);
    const old = rows.filter((item) => !item.entry.at || now - item.entry.at > FRESH_SECONDS).length;
    const shown = rows.slice(0, 6);
    const blocks = [];
    if (!rows.length) blocks.push(note('info', tr(`${systemLabel(ctx, args.system)}에는 ${name} 수율 보고가 있는 정제소가 UEX에 없습니다.`, `UEX has no ${name} yield report for a refinery in ${systemLabel(ctx, args.system)}.`)));
    else {
      blocks.push(table(tr(`${name} · 정제 수율 보너스가 높은 정제소 (UEX 이용자 보고)`, `${name} · refineries by yield bonus (UEX player reports)`), [
        { key: 'name', label: tr('정제소', 'Refinery') }, { key: 'system', label: tr('성계', 'System') },
        { key: 'bonus', label: tr('수율 보너스', 'Yield bonus'), align: 'right' }, { key: 'at', label: tr('UEX 보고일', 'UEX report date') }, { key: 'check', label: tr('확인', 'Check') }
      ], shown.map((item) => ({
        name: item.name, system: item.system ? systemLabel(ctx, item.system) : null,
        bonus: `${item.entry.v > 0 ? '+' : ''}${item.entry.v}%`,
        at: item.entry.at ? `${date(item.entry.at)}${now - item.entry.at > FRESH_SECONDS ? tr(' (오래된 보고)', ' (old report)') : ''}` : null, check: item.check
      })), { lang, total: rows.length }));
      const worst = rows[rows.length - 1];
      if (rows.length > shown.length) blocks.push(facts('', [{ label: tr('가장 낮은 곳', 'Lowest'), value: `${worst.name} ${worst.entry.v > 0 ? '+' : ''}${worst.entry.v}%` }], lang));
    }
    blocks.push(note('limit', tr(
      `수율 보너스는 UEX 이용자가 보고한 값(%)이며 게임 파일 값이 아닙니다. 실제 정제 수율과 시간: ${missingText(lang)}.${old ? ` 보고 ${rows.length}건 중 ${old}건은 3일보다 오래된 보고입니다.` : ''}`,
      `Yield bonuses are values (%) reported by UEX players, not game-file values. Actual refining yield and time: ${missingText(lang).toLowerCase()}.${old ? ` ${old} of ${rows.length} reports are older than 3 days.` : ''}`)));
    return {
      status: rows.length ? (uex.stale ? 'stale' : 'ok') : 'empty', blocks, entities,
      sources: [
        { label: tr('UEX 정제 수율 보고 (이용자 보고)', 'UEX refinery yield reports (player reports)'), detail: uex.fetchedAt ? tr(`${uex.fetchedAt.slice(0, 16).replace('T', ' ')} UTC에 받아 옴`, `fetched ${uex.fetchedAt.slice(0, 16).replace('T', ' ')} UTC`) : '', url: buildHash('mining', { tab: 'ref' }), at: newest ? new Date(newest * 1000).toISOString() : undefined },
        gameSourceRow
      ],
      freshness: { label: tr('UEX 정제 수율 보고 (가장 새 보고)', 'UEX refinery yield reports (newest report)'), at: newest ? new Date(newest * 1000).toISOString() : null, ...(uex.stale || (newest && now - newest > FRESH_SECONDS) ? { status: 'stale' } : {}), ttlSeconds: DAY },
      facts: { reports: rows.length, old, bonuses: shown.map((item) => item.entry.v), lowest: rows.length ? rows[rows.length - 1].entry.v : null, dates: shown.map((item) => date(item.entry.at)) },
      links: [{ label: tr('채광 화면의 정제소 찾기에서 열기', 'Open in the refinery finder'), hash: buildHash('mining', { tab: 'ref', ores: commodityId }) }],
      suggestions: [tr(`${name} 어디서 캐?`, `Where can I mine ${name}?`), tr(`${name} 불안정성이랑 저항 알려줘`, `Instability and resistance of ${name}`)]
    };
  }
});
