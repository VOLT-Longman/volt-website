// VOLT AI reference tool — one ship: what it is, its numbers, where to buy or rent it.
//
// Data: /data/ai/ships.json (built by scripts/ai/build-ai-indexes.mjs from the game-file ship data;
// one small parse, kept per isolate). If that file is missing the tool reads the ship database file
// itself (/data/canonical/ships-canonical.json), so it keeps working.
// A value the game files do not hold is shown as "게임 자료에 없음", never as 0 or "?".
// Current purchase and rental prices come from individual dated UEX reports. Older offers and
// historical ship records have a separate, date-labelled reference table.
//
// This is the worked example for tool authors: resolver ids in; blocks, facts, sources, freshness,
// links, suggestions and entities out.

import { shopName } from './shop-names.js';
import { vehicleQuotes, priceWindowNote } from './vehicle-quotes.js';
import { defineTool } from './registry.js';
import { facts, table, note, missing, buildHash } from '../blocks.js';
import { loadJsonAsset, tryJsonAsset } from '../assets.js';
import { getEntity, entityName } from '../resolver.js';
import { isExcludedShip } from '../../ship-catalog-policy.js';
import { CARGO_AMOUNT, FUEL_WORD } from './words.js';
import { shipVariantNote } from './catalog.js';

const INDEX_PATH = '/data/ai/ships.json';
const CANONICAL_PATH = '/data/canonical/ships-canonical.json';
const views = new WeakMap(); // parsed file -> { get(id), meta }

function offers(rows) {
  return rows.filter((row) => typeof row.price === 'number' && row.price > 0).sort((left, right) => left.price - right.price);
}

function indexView(file) {
  const col = Object.fromEntries(file.cols.map((name, position) => [name, position]));
  const byId = new Map(file.rows.map((row) => [row[col.id], row]));
  const shop = (entry) => ({ shop: file.shops?.[entry[0]]?.[0] || '', location: file.shops?.[entry[0]]?.[1] || '', price: entry[1] });
  return {
    meta: { gameVersion: file.gameVersion || null, builtAt: file.builtAt || null, priceCheckedAt: file.priceCheckedAt || null },
    get(id) {
      const row = byId.get(id);
      if (!row || isExcludedShip({ id, name: row[col.en] })) return null;
      const drive = file.drives?.[row[col.qd]];
      return {
        id, gameRef: row[col.gameRef], ko: row[col.ko], en: row[col.en], maker: row[col.maker], role: row[col.role], roleKo: row[col.roleKo],
        crew: row[col.crew], scu: row[col.scu], hullHp: row[col.hullHp], massKg: row[col.massKg],
        scm: row[col.scm], navMax: row[col.navMax], length: row[col.length], beam: row[col.beam], height: row[col.height],
        hydrogenScu: row[col.hydrogenScu], quantumScu: row[col.quantumScu], maxBoxScu: row[col.maxBoxScu],
        flightReady: row[col.flightReady] !== 0, drive: drive ? { ko: drive[0], en: drive[1], size: drive[2], grade: drive[3], speed: drive[4], spool: drive[5], cool: drive[6], fuel: drive[7] } : null,
        buy: offers((row[col.buy] || []).map(shop)), rent: offers((row[col.rent] || []).map(shop))
      };
    }
  };
}

function canonicalView(file) {
  const byId = new Map((file.ships || []).filter((ship) => !isExcludedShip(ship)).map((ship) => [ship.id, ship]));
  const list = (rows) => offers((Array.isArray(rows) ? rows : []).map((row) => ({ shop: row.shop || '', location: row.location || '', price: row.price })));
  return {
    meta: { gameVersion: file.gameVersion || null, builtAt: null, priceCheckedAt: file.checkedAt || null },
    get(id) {
      const ship = byId.get(id);
      if (!ship) return null;
      return {
        id, gameRef: ship.gameRef, ko: ship.nameKo || '', en: '', maker: ship.manufacturer, role: ship.role, roleKo: null,
        crew: ship.crewSize, scu: ship.cargoScu, hullHp: ship.hp, massKg: ship.massKg,
        scm: ship.speeds?.scm, navMax: ship.speeds?.navMax, length: ship.dimensions?.length, beam: ship.dimensions?.beam, height: ship.dimensions?.height,
        hydrogenScu: ship.fuel?.hydrogenScu, quantumScu: ship.fuel?.quantumScu, maxBoxScu: undefined,
        flightReady: ship.implemented !== false, drive: null,
        buy: list(ship.market?.purchase), rent: list(ship.market?.rentals)
      };
    }
  };
}

async function loadShips(env, ctx) {
  let file = await tryJsonAsset(env, INDEX_PATH, { meter: ctx.meter });
  const indexed = Array.isArray(file?.cols) && Array.isArray(file?.rows);
  if (!indexed) file = await loadJsonAsset(env, CANONICAL_PATH, { meter: ctx.meter });
  if (!views.has(file)) views.set(file, indexed ? indexView(file) : canonicalView(file));
  return views.get(file);
}

const BUY = /어디서\s*(사|삼|살|구매|구입|팔|파)|얼마|가격|구매|구입|파는\s*(곳|데)|판매처|살\s*수|사려|살까|살려|사고\s*싶|사러|\b(price|cost|buy|purchase|how much|where (can|do) i (buy|get))\b/i;
const RENT = /렌트|대여|빌리|빌려|렌탈|\b(rent|rental|rentals|renting)\b/i;
const SPECS = /스펙|사양|제원|성능|속도|빠르|화물|적재|scu|승무원|몇\s*인|인승|내구|체력|hp|크기|길이|연료|무게|질량|상자|박스|\b(specs?|stats?|speed|fast|cargo|crew|hull|size|length|fuel|mass|weight|box|boxes)\b/i;
const DRIVE = /퀀텀\s*드라이브|퀀드|quantum drive|\bqd\b/i;
const ABOUT = /알려|정보|어때|뭐야|뭔가요|소개|설명|tell me|about|info|what is|describe/i;
// "연료 가격", "연료 어디서 사": the fuel as goods, not how much the ship's tanks hold.
// "체력 얼마", "hull hp 얼마", "how fast": an amount of a stat, not a price.
const STAT_AMOUNT = /(체력|내구도?|\bhp|속도|승무원|길이|무게|질량)[^.?!]{0,6}(얼마|몇)|how (much|many) (hull|hp|crew|mass)|how (fast|long|heavy|big|wide|tall)\b/i;
const FUEL_AS_GOODS = /가격|시세|구매|구입|어디서|파는|판매|\b(price|prices|cost|costs|buy|purchase|sell|sold)\b/i;

export const findShip = defineTool({
  name: 'find_ship',
  intent: 'ship',
  description: {
    ko: '함선 한 척의 사양(승무원·화물·선체 내구도·속도·연료·크기)과 게임 안 구매처·대여처, 가격을 보여 준다.',
    en: 'One ship: specs (crew, cargo, hull HP, speeds, fuel, size) and where to buy or rent it in game, with prices.'
  },
  kinds: ['ship'],
  keywords: [BUY, RENT, SPECS],
  examples: { ko: ['C2 허큘리스 어디서 사?', '프로스펙터 대여 되나요?'], en: ['Where can I buy a Cutlass Black?'] },
  gate: 'community',
  args: {
    ship: { type: 'id', kind: 'ship', required: true },
    focus: { type: 'enum', values: ['overview', 'buy', 'rent', 'specs', 'drive', 'fuel'], default: 'overview', description: 'what the member asked about; drive = the stock quantum drive and its speed; fuel = how much hydrogen and quantum fuel the tanks hold' }
  },
  fast(q) {
    const now = q.of('ship');
    if (now.length > 1) return null; // several ships: compare_ships
    // "화물 얼마나 실려?" asks for an amount, not a price: the specs (ship_cargo answers the hold itself).
    // "퀀텀 연료 얼마야", "수소 연료 얼마나 들어가": how much fuel the tanks hold. Read from the whole message:
    // "퀀텀 연료" is the name of a good, so the resolver takes it out of the remaining words. "얼마" here is
    // an amount, not a price, and the answer is the fuel tanks, not the cargo hold.
    const fuel = FUEL_WORD.test(q.text) && !FUEL_AS_GOODS.test(q.text);
    const cargo = !fuel && CARGO_AMOUNT.test(q.text);
    const focus = q.test(RENT) ? 'rent' : fuel ? 'fuel' : cargo || q.test(STAT_AMOUNT) ? 'specs' : q.test(BUY) ? 'buy' : q.test(SPECS) ? 'specs' : 'overview';
    // A part type in the question ("순정 쉴드 hp 얼마야") belongs to the loadout and part tools.
    const aboutParts = q.of('term').some((entity) => /^(part|gun)\./.test(entity.id) && entity.id !== 'part.QuantumDrive');
    // The stock quantum drive: its numbers are stored with the ship, so this tool answers it.
    const drive = q.of('term').some((entity) => entity.id === 'part.QuantumDrive') || q.test(DRIVE);
    if (now.length === 1 && drive && !q.test(BUY)) return { args: { ship: now[0].id, focus: 'drive' }, score: 0.92 };
    if (now.length === 1 && focus === 'fuel') return { args: { ship: now[0].id, focus }, score: 0.93 };
    if (now.length === 1) {
      if (aboutParts) return { args: { ship: now[0].id, focus: 'overview' }, score: 0.35 };
      if (focus !== 'overview') return { args: { ship: now[0].id, focus }, score: 0.9 };
      // Only the name, or the name plus "알려줘": an overview. A longer question about something else
      // that merely mentions a ship is left to the planner.
      if (q.rest.length <= 1 || (q.rest.length <= 3 && q.test(ABOUT))) return { args: { ship: now[0].id, focus }, score: 0.8 };
      return { args: { ship: now[0].id, focus }, score: 0.35 };
    }
    // "렌트는 얼마임?" right after a ship answer.
    const before = [...new Set((q.prev?.entities || []).filter((entity) => entity.kind === 'ship').map((entity) => entity.id))];
    if (before.length === 1 && focus !== 'overview' && !q.entities.some((entity) => !entity.hint) && (q.followUp || q.text.length <= 30)) return { args: { ship: before[0], focus }, score: 0.82 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const view = await loadShips(env, ctx);
    const stored = view.get(args.ship);
    const focus = args.focus || 'overview';
    let ship = stored;
    if (stored && ['overview', 'buy', 'rent'].includes(focus)) {
      const quotes = await vehicleQuotes(ctx);
      ship = { ...stored, ...quotes.forShip(stored, focus !== 'overview') };
    }
    const entity = getEntity(ctx.index, 'ship', args.ship);
    const name = entity ? entityName(entity, lang) : (lang === 'en' ? ship?.en || args.ship : ship?.ko || args.ship);
    const sources = [{
      label: tr('VOLT 함선DB · 게임 파일 사양', 'VOLT Ship DB · specs from game files'),
      detail: view.meta.gameVersion ? tr(`게임 버전 ${view.meta.gameVersion}`, `Game version ${view.meta.gameVersion}`) : '',
      url: buildHash('ships'), at: view.meta.builtAt || view.meta.priceCheckedAt
    }];
    const freshness = { label: tr('함선 자료 기준일', 'Ship data as of'), at: view.meta.builtAt || view.meta.priceCheckedAt };
    if (!ship) {
      return {
        status: 'not-found', sources, freshness,
        blocks: [missing(name, tr('함선DB에 등록되지 않은 함선', 'this ship is not in Ship DB'), lang)],
        facts: {}, links: [{ label: tr('함선DB 열기', 'Open Ship DB'), hash: buildHash('ships') }]
      };
    }
    const blocks = [];
    // "호넷 체력": twelve ships answer to that name. Say which one this card is and name the others.
    const variant = shipVariantNote(ctx, ship.id, name);
    if (variant) blocks.push(variant.note);
    const shopColumns = [{ key: 'shop', label: tr('상점', 'Shop') }, { key: 'location', label: tr('위치', 'Location') }, { key: 'price', label: tr('가격', 'Price'), unit: 'aUEC', align: 'right' }];
    const priceDay = view.meta.priceCheckedAt;
    const priceNote = note('limit', priceWindowNote(lang));
    const currentShopCols = [...shopColumns, { key: 'reported', label: tr('보고 시각', 'Reported at') }];
    const dateLabel = row => ({ ...row, reported: `${row.at.slice(0, 16).replace('T', ' ')} UTC` });

    const summary = [
      { label: tr('제조사', 'Maker'), value: ship.maker },
      { label: tr('역할', 'Role'), value: lang === 'en' ? ship.role : ship.roleKo || ship.role },
      { label: tr('승무원', 'Crew'), value: ship.crew, unit: tr('명', '') },
      { label: tr('화물', 'Cargo'), value: ship.scu, unit: 'SCU' }
    ];
    if (focus === 'overview' || focus === 'specs') {
      const detail = focus === 'specs' ? [
        ...(ship.maxBoxScu !== undefined ? [{ label: tr('실을 수 있는 가장 큰 상자', 'Largest box that fits'), value: ship.maxBoxScu, unit: 'SCU' }] : []),
        { label: tr('선체 내구도', 'Hull HP'), value: ship.hullHp, unit: 'HP' },
        { label: tr('일반 비행 속도 (SCM)', 'SCM speed'), value: ship.scm, unit: 'm/s' },
        { label: tr('항행 최고 속도 (NAV)', 'NAV top speed'), value: ship.navMax, unit: 'm/s' },
        { label: tr('수소 연료', 'Hydrogen fuel'), value: ship.hydrogenScu, unit: 'SCU' },
        { label: tr('퀀텀 연료', 'Quantum fuel'), value: ship.quantumScu, unit: 'SCU' },
        ...(ship.drive ? [{ label: tr('기본 퀀텀 드라이브', 'Stock quantum drive'), value: lang === 'en' ? ship.drive.en : ship.drive.ko || ship.drive.en }] : []),
        { label: tr('길이', 'Length'), value: ship.length, unit: 'm' },
        { label: tr('폭', 'Beam'), value: ship.beam, unit: 'm' },
        { label: tr('높이', 'Height'), value: ship.height, unit: 'm' },
        { label: tr('질량', 'Mass'), value: ship.massKg, unit: 'kg', digits: 0 }
      ] : [
        { label: tr('선체 내구도', 'Hull HP'), value: ship.hullHp, unit: 'HP' },
        { label: tr('최저 구매가', 'Lowest price'), value: ship.buy[0]?.price ?? null, unit: 'aUEC', note: ship.buy[0] ? ship.buy[0].shop : tr('UEX 판매 기록 없음', 'no UEX seller record') },
        { label: tr('최저 대여가', 'Lowest rental'), value: ship.rent[0]?.price ?? null, unit: 'aUEC', note: ship.rent[0] ? ship.rent[0].shop : tr('UEX 대여 기록 없음', 'no UEX rental record') }
      ];
      blocks.push(facts(name, [...summary, ...detail], lang));
      if (!ship.flightReady) blocks.push(note('warning', tr('이 함선은 아직 게임에서 탈 수 있는 상태로 표시되어 있지 않습니다.', 'This ship is not marked as flyable in game yet.')));
    }
    if (focus === 'fuel') {
      blocks.push(facts(tr(`${name} · 연료통 용량`, `${name} · fuel tanks`), [
        { label: tr('수소 연료', 'Hydrogen fuel'), value: ship.hydrogenScu, unit: 'SCU' },
        { label: tr('퀀텀 연료', 'Quantum fuel'), value: ship.quantumScu, unit: 'SCU' }
      ], lang));
      blocks.push(note('info', tr('연료통에 들어가는 양입니다(게임 파일 값). 화물칸 크기나 연료 가격이 아닙니다.', 'How much the fuel tanks hold (game-file values). This is not the cargo hold and not a fuel price.')));
    }
    if (focus === 'drive') {
      const drive = ship.drive;
      if (!drive) blocks.push(missing(tr(`${name} 기본 퀀텀 드라이브`, `${name} stock quantum drive`), '', lang));
      else {
        blocks.push(facts(tr(`${name} · 기본 퀀텀 드라이브`, `${name} · stock quantum drive`), [
          { label: tr('이름', 'Name'), value: lang === 'en' ? drive.en || drive.ko : drive.ko && drive.en && drive.ko !== drive.en ? `${drive.ko} (${drive.en})` : drive.ko || drive.en },
          { label: tr('크기', 'Size'), value: typeof drive.size === 'number' ? `S${drive.size}` : null },
          { label: tr('퀀텀 속도', 'Quantum speed'), value: drive.speed, unit: 'm/s', digits: 0 },
          { label: tr('스풀 시간', 'Spool time'), value: drive.spool, unit: tr('초', 's') },
          { label: tr('재사용 대기', 'Cooldown'), value: drive.cool, unit: tr('초', 's') },
          { label: tr('퀀텀 연료통', 'Quantum fuel tank'), value: ship.quantumScu, unit: 'SCU' }
        ], lang));
        blocks.push(note('limit', tr('게임 파일 값입니다. 실제 이동 시간은 거리와 가속에 따라 달라지며 여기서는 계산하지 않습니다.', 'Game-file values. Real travel time depends on distance and acceleration and is not calculated here.')));
      }
    }
    if (focus === 'buy' || focus === 'rent') {
      const current = ship[focus];
      const title = focus === 'buy' ? tr('게임 안 구매처', 'in-game sellers') : tr('대여처 (싼 순)', 'rentals (cheapest first)');
      if (current.length) blocks.push(table(`${name} · ${title}`, currentShopCols, current.map(dateLabel), { lang }), priceNote);
      else {
        blocks.push(note('info', tr(`${name} · ${title}: 최근 3일 안에 보고된 가격을 확인할 수 없어요.`, `${name} · ${title}: no verified price from the last 3 days.`)));
      }
      const history = ship.history?.[focus] || [];
      if (history.length) {
        const ordered = history.sort((a, b) => b.at.localeCompare(a.at));
        blocks.push({ referenceOnly: true, ...table(tr('이전 UEX 가격 · 참고용', 'Earlier UEX prices · reference only'), currentShopCols, ordered.map(dateLabel), { lang }) });
      } else if (!current.length && priceDay && stored[focus].length) {
        const heading = tr(`이전 구매·대여 기록 · 참고용 (수집일 ${priceDay.slice(0, 10)})`, `Earlier ship offers · reference only (collected ${priceDay.slice(0, 10)})`);
        const earlier = stored[focus].map(row => ({ ...row, shop: shopName(ctx, row.shop), location: shopName(ctx, row.location) }));
        blocks.push({ referenceOnly: true, ...table(heading, shopColumns, earlier, { lang }) });
      }
    }
    if (['overview', 'buy', 'rent'].includes(focus)) sources.push({ label: tr('UEX 함선 가격', 'UEX ship prices'), url: buildHash('market', { tab: 'ships' }) });
    const others = (ctx.alternatives?.ship || []).filter((item) => item.id !== ship.id).slice(0, 2);
    // The other ships of a shared name are offered with the same question, not as a bare overview.
    const ask = (item) => (focus === 'buy' ? tr(`${item.name} 어디서 사?`, `Where can I buy the ${item.name}?`)
      : focus === 'rent' ? tr(`${item.name} 대여는 얼마야?`, `How much is it to rent the ${item.name}?`)
        : focus === 'fuel' ? tr(`${item.name} 연료 용량`, `How much fuel does the ${item.name} hold?`)
          : focus === 'specs' ? tr(`${item.name} 사양 알려줘`, `Show the specs of the ${item.name}`)
            : focus === 'drive' ? tr(`${item.name} 퀀텀 드라이브`, `Quantum drive of the ${item.name}`)
              : tr(`${item.name} 알려줘`, `Tell me about the ${item.name}`));

    return {
      status: 'ok', blocks, sources, freshness,
      facts: {
        name, id: ship.id, crew: ship.crew, scu: ship.scu, hullHp: ship.hullHp, massKg: ship.massKg, scm: ship.scm, navMax: ship.navMax,
        size: [ship.length, ship.beam, ship.height], fuel: [ship.hydrogenScu, ship.quantumScu], maxBoxScu: ship.maxBoxScu ?? null,
        buy: ['buy', 'overview'].includes(focus) ? ship.buy : [], rent: ['rent', 'overview'].includes(focus) ? ship.rent : [],
        places: ['buy', 'rent'].includes(focus) ? ship[focus].length : null,
        drive: focus === 'drive' && ship.drive ? [ship.drive.ko, ship.drive.en, ship.drive.size, ship.drive.speed, ship.drive.spool, ship.drive.cool] : null
      },
      links: [
        { label: tr('함선DB 열기', 'Open Ship DB'), hash: buildHash('ships', { ship: ship.id }) },
        { label: tr('함선 가격 보기', 'Ship prices'), hash: buildHash('market', { tab: 'ships' }) }
      ],
      suggestions: [
        ...others.map(ask),
        focus !== 'buy' ? tr(`${name} 어디서 사?`, `Where can I buy the ${name}?`) : tr(`${name} 대여는 얼마야?`, `How much is it to rent the ${name}?`),
        focus !== 'specs' ? tr(`${name} 사양 알려줘`, `Show the specs of the ${name}`) : tr(`${name} 대여는 얼마야?`, `How much is it to rent the ${name}?`)
      ].slice(0, 3),
      entities: [{ kind: 'ship', id: ship.id }]
    };
  }
});
