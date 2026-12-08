// VOLT AI tool — how a mineral is mined (ship, ground vehicle or by hand) and which mining ships fit.
//
// Data: /data/ai/mining.json (the mining modes of a mineral) and /data/ai/ships.json (ships whose
// role is mining, with crew and platform). A question about a mineral needs both files; when the
// names index was also parsed for this question, the ship table is left out to stay inside the
// two-parse budget and the answer links to the ship database instead.
// Ship prices come from UEX offers reported in the last three days.
// Which mining head or gadget suits a rock is not answered here: only what the files state.

import { loadJsonAsset } from '../assets.js';
import { loadTrade, engine, MAX_AGE_DAYS, terminalLabel, commodityLabel, systemLabel, ageText, unavailableText, uexSources } from './trade-data.js';
import { vehicleQuotes, priceWindowNote } from './vehicle-quotes.js';
import { defineTool } from './registry.js';
import { facts, table, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { loadTopic, columns, pickName, gameSource, gameFreshness, subject } from './game-data.js';
import { loadMining, miningView, modeLabel } from './mining-data.js';

const HOW_WORDS = /뭘로|뭐로|무엇으로|어떻게\s*(캐|캠|채광)|캐는\s*(법|방법)|채광\s*(방법|방식)|무슨\s*(배|함선|장비)|어떤\s*(배|함선|장비)|\b(how (do|can|to|should)[^?]{0,14}(mine|get)|what (do i need|ship|tool|vehicle)|which (ship|vehicle))\b/i;
const MINING_WORDS = /채광|광부|캐는|캘|캐려|\b(mining|miner|mine)\b/i;
const SHIP_WORDS = /함선|우주선|차량|탈것|(^|\s)배(\s|$|[가는를은도로])|\b(ships?|vehicles?)\b/i;
const ASK_WORDS = /추천|뭐|뭘|어떤|무슨|좋|골라|\b(should|best|which|what|recommend\w*|good|suggest)\b/i;
const SOLO_WORDS = /솔로|혼자|1\s*인|혼채|\b(solo|alone|single|by myself|one[- ]man)\b/i;
const MODE_WORDS = [['hand', /손\s*채광|손으로|도보|\b(hand|fps|on foot)\b/i], ['vehicle', /지상|차량|로크|\b(roc|ground)\b/i]];

// Compare like units across minerals documented in hand-mineable rocks in the chosen system.
async function handMiningPrices(env, ctx, system) {
  const lang = ctx.lang;
  const tr = (ko, en) => lang === 'en' ? en : ko;
  const file = await loadJsonAsset(env, '/data/ai/commodities.json', { meter: ctx.meter });
  const ids = system ? file.handMined?.[system] || [] : [...new Set(Object.values(file.handMined || {}).flat())];
  const scope = system ? systemLabel(ctx, system) : tr('전체 항성계', 'All systems');
  const links = [{ label: tr('채광 장소 보기', 'Open Mining'), hash: buildHash('mining') }, { label: tr('시세 보기', 'Open Prices'), hash: buildHash('market') }];
  const source = gameSource(file, lang, { ko: '손 채광 장소', en: 'Hand-mining locations' }, 'mining');
  if (!ids.length) return { status: 'empty', blocks: [note('info', tr(`${scope}에 손으로 캐는 광물의 장소 기록이 없습니다.`, `No hand-mining location is recorded for ${scope}.`))], sources: [source], links };
  const trade = await loadTrade(env, ctx);
  if (!trade.ok) return { status: 'unavailable', blocks: [note('warning', unavailableText(lang))], sources: [source], links };
  const rows = [];
  for (const id of ids) {
    const uex = trade.byGame.get(id);
    if (!uex) continue;
    const detail = engine.commodityDetail(trade.model, { now: ctx.now, maxAgeDays: MAX_AGE_DAYS }, uex, system ? { system } : null);
    const best = detail.sells.find(row => row.ageLevel === 'ok' && row.price > 0 && row.at * 1000 <= ctx.now);
    if (best) rows.push({ name: commodityLabel(ctx, trade.model.commodities.get(uex)), price: best.price, terminal: terminalLabel(trade, ctx, trade.model.terminals.get(best.t)), reported: ageText(best.at, ctx.now, lang), at: best.at });
  }
  rows.sort((a, b) => b.price - a.price || a.name.localeCompare(b.name));
  const title = tr(`${scope} · 손 채광 광물 판매가`, `${scope} · hand-mined mineral sale prices`);
  const blocks = rows.length ? [table(title, [
    { key: 'name', label: tr('광물', 'Mineral') }, { key: 'price', label: tr('최고 판매가', 'Best sell price'), unit: 'aUEC/SCU' },
    { key: 'terminal', label: tr('파는 곳', 'Where to sell') }, { key: 'reported', label: tr('보고', 'Reported') }
  ], rows, { lang }), note('info', tr('한 조각을 팔 때의 금액은 조각의 부피에 따라 달라집니다.', 'The price for one gem depends on its volume.'))]
    : [note('info', tr(`${scope}의 손 채광 광물은 최근 3일 안에 확인된 판매가가 없어 순위를 매길 수 없어요.`, `No sale prices from the last 3 days are available to rank hand-mined minerals in ${scope}.`))];
  const stamp = uexSources(trade, ctx, { newestAt: rows.length ? Math.max(...rows.map(row => row.at)) : null });
  return { status: rows.length ? 'ok' : 'empty', blocks, links, sources: [source, stamp.sources[0]], freshness: stamp.freshness, facts: { minerals: rows.map(({ name, price }) => ({ name, price })) } };
}

export const miningMethod = defineTool({
  name: 'mining_method',
  intent: 'mining',
  description: {
    ko: '광물을 캐는 방식(함선·지상 차량·손)과 그 방식에 맞는 채광 함선·차량(승무원, 구매가).',
    en: 'How a mineral is mined (ship, ground vehicle, by hand) and the mining ships / vehicles that fit, with crew and lowest price. solo=true keeps one-crew ships. Use for "what ship for mining", "how do I mine X".'
  },
  kinds: ['mineral'],
  keywords: [HOW_WORDS, MINING_WORDS],
  examples: { ko: ['퀀터늄 뭘로 캐?', '혼자 채광하려면 무슨 배가 좋아?'], en: ['What ship should I use for solo mining?'] },
  gate: 'fleet',
  args: {
    mineral: { type: 'id', kind: 'mineral' },
    mode: { type: 'enum', values: ['ship', 'vehicle', 'hand'] },
    rankHandPrices: { type: 'boolean', description: 'rank hand-mined minerals by recent UEX sale price per SCU' },
    system: { type: 'enum', values: ['stanton', 'pyro', 'nyx'] },
    solo: { type: 'boolean', description: 'only ships a single player can crew' }
  },
  fast(q) {
    if (/손(으로)?\s*(?:채광|캐|캘)|핸드\s*마이닝|hand[- ]min/i.test(q.text) && /비싼|비싸|고가|시세|가격|제일\s*돈|expensive|worth|valuable|price|pays?/i.test(q.text)) {
      const system = q.of('system')[0]?.id;
      return { args: { rankHandPrices: true, ...(system ? { system } : {}) }, score: 0.94 };
    }
    const solo = SOLO_WORDS.test(q.lower);
    const mode = MODE_WORDS.find(([, pattern]) => pattern.test(q.lower))?.[0];
    const extra = { ...(solo ? { solo: true } : {}), ...(mode ? { mode } : {}) };
    const named = q.of('mineral')[0];
    if (named && HOW_WORDS.test(q.restText)) return { args: { mineral: named.id, ...extra }, score: 0.9 };
    // "프로스펙터로 캘 수 있어?" right after an answer about a mineral: how that mineral is mined, and with which ships.
    const earlier = subject(q, 'mineral');
    if (!named && earlier && !earlier.fresh && q.of('ship').length === 1 && /캘\s*수|캐도|캐져|캐지|채광\s*(돼|되|가능)|\b(can (i|it|you|the)[^?]{0,20}mine|able to mine)\b/i.test(q.lower)) {
      return { args: { mineral: earlier.id, ...extra }, score: 0.86 };
    }
    if (q.of('ship').length) return null;
    // "혼자 채광하려면 무슨 배가 좋아?" — the word "mining" may itself be read as a name, so look at the whole message.
    if (!named && MINING_WORDS.test(q.lower) && SHIP_WORDS.test(q.lower) && ASK_WORDS.test(q.lower)) return { args: extra, score: 0.9 };
    const before = subject(q, 'mineral');
    if (before && !before.fresh && HOW_WORDS.test(q.restText)) return { args: { mineral: before.id, ...extra }, score: 0.84 };
    return null;
  },
  async run(env, _request, args, ctx) {
    if (args.rankHandPrices) return handMiningPrices(env, ctx, args.system);
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const blocks = [];
    const sources = [];
    const numbers = {};
    const entities = [];
    let freshness = null;
    let modes = args.mode ? [args.mode] : null;
    let mineralName = '';
    const links = [];

    if (args.mineral) {
      const file = await loadMining(env, ctx);
      const view = miningView(file);
      const m = view.mineral;
      const row = view.mineralById.get(args.mineral);
      const entity = getEntity(ctx.index, 'mineral', args.mineral);
      sources.push(gameSource(file, lang, { ko: '채광', en: 'Mining' }, 'mining'));
      freshness = gameFreshness(file, lang);
      mineralName = row ? pickName(lang, row[m.ko], row[m.en], args.mineral) : (entity ? entityName(entity, lang) : args.mineral);
      if (!row || !(row[m.modes] || []).length) {
        return {
          status: 'not-found', sources, freshness, facts: {},
          blocks: [note('missing', tr(`${mineralName} 캐는 방식: ${missingText(lang)}.`, `How ${mineralName} is mined: ${missingText(lang).toLowerCase()}.`))],
          links: [{ label: tr('채광 화면 열기', 'Open Mining'), hash: buildHash('mining') }]
        };
      }
      const own = row[m.modes].filter((mode) => mode !== 'harvest');
      modes = args.mode ? own.filter((mode) => mode === args.mode) : own;
      blocks.push(facts(tr(`${mineralName} · 캐는 방식`, `${mineralName} · how it is mined`), [
        { label: tr('채광 방식', 'Mining mode'), value: own.map((mode) => modeLabel(mode, lang)).join(', ') },
        ...(own.includes('ship') ? [{ label: tr('불안정성 / 저항', 'Instability / resistance'), value: [row[m.instability], row[m.resistance]].every((value) => typeof value === 'number') ? `${row[m.instability]} / ${row[m.resistance]}` : null }] : [])
      ], lang));
      numbers.traits = [row[m.instability], row[m.resistance]];
      if (own.includes('hand') && !own.includes('ship') && !own.includes('vehicle')) {
        blocks.push(note('info', tr(`${mineralName}은(는) 손 채광 광물입니다. 걸어 다니며 손으로 캐므로 채광 함선이 필요하지 않습니다.`, `${mineralName} is a hand-mining mineral: it is mined on foot, so no mining ship is needed.`)));
      }
      entities.push({ kind: 'mineral', id: args.mineral });
      links.push({ label: tr(`${mineralName} 캐는 곳 열기`, `Where to mine ${mineralName}`), hash: buildHash('mining', row[m.listed] ? { m: args.mineral } : null) });
    }

    const wantShips = !modes || modes.includes('ship') || modes.includes('vehicle');
    const canParse = !ctx.meter || ctx.meter.parses < 2;
    if (wantShips && canParse) {
      const ships = await loadTopic(env, ctx, 'ships.json');
      const col = columns(ships.cols);
      sources.push({ label: tr('VOLT 함선DB · 게임 파일 사양', 'VOLT Ship DB · specs from game files'), detail: ships.gameVersion ? tr(`게임 버전 ${ships.gameVersion}`, `Game version ${ships.gameVersion}`) : '', url: buildHash('ships'), at: ships.builtAt });
      if (!freshness) freshness = gameFreshness(ships, lang);
      const all = (ships.groups?.mining || []).map((number) => ships.rows[number]).filter(Boolean);
      const fits = (row) => {
        const ground = row[col.platform] === 'ground';
        if (modes && !modes.includes(ground ? 'vehicle' : 'ship')) return false;
        return !args.solo || row[col.crew] === 1;
      };
      const rows = all.filter(fits).sort((left, right) => (left[col.crew] ?? 99) - (right[col.crew] ?? 99) || String(left[col.en]).localeCompare(String(right[col.en])));
      const others = all.filter((row) => !rows.includes(row) && (!modes || modes.includes(row[col.platform] === 'ground' ? 'vehicle' : 'ship')));
      if (rows.length) {
        const quotes = await vehicleQuotes(ctx);
        const price = row => quotes.forShip({ id: row[col.id], en: row[col.en], gameRef: row[col.gameRef] }).price;
        blocks.push(table(args.solo ? tr('혼자 탈 수 있는 채광 함선·차량', 'Mining ships and vehicles for one player') : tr('채광 함선·차량', 'Mining ships and vehicles'), [
          { key: 'name', label: tr('함선', 'Ship') }, { key: 'kind', label: tr('종류', 'Kind') }, { key: 'role', label: tr('역할', 'Role') },
          { key: 'crew', label: tr('승무원', 'Crew'), unit: tr('명', ''), align: 'right' }, { key: 'price', label: tr('최저 구매가', 'Lowest price'), unit: 'aUEC', align: 'right' }
        ], rows.map((row) => ({
          name: pickName(lang, row[col.ko], row[col.en], row[col.id]), kind: row[col.platform] === 'ground' ? tr('지상 차량 (지상 차량 채광)', 'ground vehicle') : tr('우주선 (함선 채광)', 'spaceship'),
          role: lang === 'en' ? row[col.role] : row[col.roleKo] || row[col.role], crew: row[col.crew], price: price(row)
        })), { lang }));
        numbers.ships = rows.map((row) => [row[col.crew], price(row)]);
        for (const row of rows.slice(0, 4)) if (getEntity(ctx.index, 'ship', row[col.id])) entities.push({ kind: 'ship', id: row[col.id] });
        if (args.solo && others.length) {
          blocks.push(note('info', tr(`여럿이 타는 채광 함선: ${others.map((row) => `${pickName(lang, row[col.ko], row[col.en])} (승무원 ${row[col.crew] ?? missingText(lang)}명)`).join(', ')}`,
            `Multi-crew mining ships: ${others.map((row) => `${pickName(lang, row[col.ko], row[col.en])} (crew ${row[col.crew] ?? missingText(lang)})`).join(', ')}`)));
          numbers.others = others.map((row) => row[col.crew]);
        }
        blocks.push(note('limit', priceWindowNote(lang)));
        sources.push({ label: tr('UEX 함선 가격', 'UEX ship prices'), url: buildHash('market', { tab: 'ships' }) });
      } else blocks.push(note('info', tr('조건에 맞는 채광 함선이 함선 자료에 없습니다.', 'No mining ship in the ship data matches.')));
    } else if (wantShips) {
      blocks.push(note('info', tr('채광 함선 목록은 함선DB에서 역할 ‘채광’으로 볼 수 있습니다. “채광 함선 추천해줘”라고 물어보면 표로 보여 드립니다.', 'Mining ships are listed in Ship DB under the mining role. Ask "recommend a mining ship" for a table.')));
    }
    links.push({ label: tr('함선DB 열기', 'Open Ship DB'), hash: buildHash('ships') });
    if (!args.mineral) links.push({ label: tr('채광 화면 열기', 'Open Mining'), hash: buildHash('mining') });
    return {
      status: blocks.length ? 'ok' : 'empty', blocks, sources, freshness, links, facts: numbers, entities,
      suggestions: [
        mineralName ? tr(`${mineralName} 어디서 캐?`, `Where can I mine ${mineralName}?`) : tr('퀀터늄 어디서 캐?', 'Where can I mine Quantainium?'),
        tr('프로스펙터 어디서 사?', 'Where can I buy a Prospector?'),
        mineralName ? '' : (args.solo ? '' : tr('혼자 채광하려면 무슨 배가 좋아?', 'What ship should I use for solo mining?'))
      ].filter(Boolean)
    };
  }
});
