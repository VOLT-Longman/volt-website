// VOLT AI tool — the cargo hold of one ship: total SCU, the cargo grids, which box sizes go in, and
// how many boxes of one size fit ("C2에 32 SCU 상자 몇 개 들어가?").
//
// Data: /data/ai/ships.json (grids from the game files: cells X × Y × Z, how many of that grid, the
// largest and smallest box it takes; box shapes in cells).
// The box count is a CALCULATED value: boxes of one size are stacked into each grid the same way the
// site's trade tools do it (js/trade-engine.js packGrid: first free cell, first shape that fits).
// It is labelled as calculated in the answer and is never guessed: without grids there is no count.

import { defineTool } from './registry.js';
import { facts, table, note, missing, buildHash } from '../blocks.js';
import { loadShips, shipSources, shortShipName, nameOf, wording, shipVariantNote } from './catalog.js';
import { BOX_SIZES, readBoxSize, CARGO_AMOUNT, FUEL_WORD, CARGO_WORD } from './words.js';

const ORIENTATIONS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const MAX_CELLS = 20000; // a grid larger than this is not stacked here (none is today)

// How many boxes of `cells` fit into one grid of X × Y × Z cells. Port of packGrid for one box size.
export function countBoxes(dims, cells) {
  const [X, Y, Z] = dims;
  if (!(X > 0 && Y > 0 && Z > 0) || X * Y * Z > MAX_CELLS) return null;
  const shapes = [];
  for (const order of ORIENTATIONS) {
    const shape = [cells[order[0]], cells[order[1]], cells[order[2]]];
    if (shape[0] <= X && shape[1] <= Y && shape[2] <= Z && !shapes.some((other) => other[0] === shape[0] && other[1] === shape[1] && other[2] === shape[2])) shapes.push(shape);
  }
  if (!shapes.length) return 0;
  const used = new Uint8Array(X * Y * Z);
  const free = (x, y, z, a, b, c) => {
    if (x + a > X || y + b > Y || z + c > Z) return false;
    for (let k = z; k < z + c; k += 1) for (let j = y; j < y + b; j += 1) for (let i = x; i < x + a; i += 1) if (used[i + X * (j + Y * k)]) return false;
    return true;
  };
  let placed = 0;
  for (let z = 0; z < Z; z += 1) for (let y = 0; y < Y; y += 1) for (let x = 0; x < X; x += 1) {
    if (used[x + X * (y + Y * z)]) continue;
    for (const shape of shapes) {
      if (!free(x, y, z, shape[0], shape[1], shape[2])) continue;
      for (let k = z; k < z + shape[2]; k += 1) for (let j = y; j < y + shape[1]; j += 1) for (let i = x; i < x + shape[0]; i += 1) used[i + X * (j + Y * k)] = 1;
      placed += 1;
      break;
    }
  }
  return placed;
}

// Boxes of one size over all grids of a ship. null when a grid lacks its count or the box shape is unknown.
function countForShip(ship, box) {
  let total = 0;
  for (const grid of ship.grids) {
    if (typeof grid.count !== 'number') return null;
    if (box.scu > grid.maxBox || (typeof grid.minBox === 'number' && box.scu < grid.minBox)) continue;
    const perGrid = countBoxes([grid.x, grid.y, grid.z], box.cells);
    if (perGrid === null) return null;
    total += perGrid * grid.count;
  }
  return total;
}

const CARGO_WORDS = /상자|박스|컨테이너|그리드|화물칸|화물\s*(칸|공간)|적재\s*(칸|공간)|\b(box|boxes|crate|crates|container|containers|cargo grid|grids?|hold)\b/i;

export const shipCargo = defineTool({
  name: 'ship_cargo',
  intent: 'ship',
  description: {
    ko: '함선 한 척의 화물칸: 전체 SCU, 화물 그리드 크기, 들어가는 상자 크기, 특정 크기 상자가 몇 개 들어가는지(계산값).',
    en: 'Cargo hold of one ship: total SCU, cargo grid sizes, which box sizes fit, and how many boxes of one size fit (calculated). Use for box / grid questions.'
  },
  kinds: ['ship'],
  keywords: [CARGO_WORDS],
  examples: { ko: ['C2에 32 SCU 상자 몇 개 들어가?'], en: ['How many 32 SCU boxes fit in a C2 Hercules?'] },
  gate: 'community',
  args: {
    ship: { type: 'id', kind: 'ship', required: true },
    box: { type: 'number', min: 1, max: 32, integer: true, description: 'box size in SCU: 1, 2, 4, 8, 16, 24 or 32' }
  },
  fast(q) {
    const ships = q.of('ship');
    if (ships.length > 1) return null;
    const box = readBoxSize(q.text);
    // "수소 연료 얼마나 들어가", "how much fuel does the C2 hold": the fuel tanks, not this hold (find_ship, focus fuel).
    if (FUEL_WORD.test(q.text) && !CARGO_WORD.test(q.text)) return null;
    const asks = q.test(CARGO_WORDS) || CARGO_AMOUNT.test(q.text);
    if (ships.length === 1 && asks) return { args: { ship: ships[0].id, ...(box ? { box } : {}) }, score: 0.92 };
    // "그럼 16 SCU 상자는?" right after a ship answer.
    const before = [...new Set((q.prev?.entities || []).filter((entity) => entity.kind === 'ship').map((entity) => entity.id))];
    if (!ships.length && before.length === 1 && asks && !q.entities.some((entity) => !entity.hint) && (q.followUp || q.text.length <= 30)) return { args: { ship: before[0], ...(box ? { box } : {}) }, score: 0.84 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = wording(lang);
    const view = await loadShips(env, ctx);
    const ship = view?.get(args.ship) || null;
    const name = nameOf(ctx, 'ship', args.ship, ship?.ko || ship?.en);
    if (!view || !ship) {
      return {
        status: view ? 'not-found' : 'unavailable', facts: {}, ...(view ? shipSources(view, lang) : {}),
        blocks: [view ? missing(name, tr('함선DB에 등록되지 않은 함선', 'this ship is not in Ship DB'), lang) : note('warning', tr('지금은 함선 화물칸 자료를 불러올 수 없습니다.', 'The cargo hold data cannot be loaded right now.'))],
        links: [{ label: tr('함선DB에서 보기', 'Open Ship DB'), hash: buildHash('ships') }]
      };
    }
    const short = shortShipName(ship, lang);
    const boxes = view.boxes;
    const asked = BOX_SIZES.includes(args.box) ? boxes.find((box) => box.scu === args.box) || null : null;
    const blocks = [];
    // "허큘리스 화물": three ships answer to that name. Say which one this is and name the others.
    const variant = shipVariantNote(ctx, ship.id, name);
    if (variant) blocks.push(variant.note);
    const minBox = ship.grids.length ? Math.min(...ship.grids.map((grid) => (typeof grid.minBox === 'number' ? grid.minBox : 1))) : null;
    blocks.push(facts(tr(`${name} · 화물칸`, `${name} · cargo hold`), [
      { label: tr('전체 화물', 'Total cargo'), value: ship.scu, unit: 'SCU' },
      { label: tr('실을 수 있는 가장 큰 상자', 'Largest box that fits'), value: ship.hasGrids ? ship.maxBoxScu : null, unit: 'SCU' },
      ...(ship.hasGrids && minBox > 1 ? [{ label: tr('실을 수 있는 가장 작은 상자', 'Smallest box that fits'), value: minBox, unit: 'SCU' }] : [])
    ], lang));
    const counts = [];
    if (ship.hasGrids && ship.grids.length) {
      blocks.push(table(tr('화물 그리드 (1칸 = 1 SCU)', 'Cargo grids (1 cell = 1 SCU)'), [
        { key: 'size', label: tr('크기 (칸)', 'Size (cells)') }, { key: 'count', label: tr('개수', 'Count'), align: 'right' },
        { key: 'scu', label: tr('그리드 하나', 'One grid'), unit: 'SCU', align: 'right' }, { key: 'maxBox', label: tr('가장 큰 상자', 'Largest box'), unit: 'SCU', align: 'right' }
      ], ship.grids.map((grid) => ({ size: `${grid.x} × ${grid.y} × ${grid.z}`, count: grid.count, scu: grid.x * grid.y * grid.z, maxBox: grid.maxBox })), { lang }));
      const sizes = asked ? [asked] : boxes.filter((box) => box.scu <= ship.maxBoxScu && box.scu >= (minBox || 1));
      for (const box of sizes) counts.push({ box: box.scu, count: countForShip(ship, box) });
      if (asked && counts[0].count !== null) {
        const total = counts[0].count;
        blocks.push(facts(tr('상자 개수 (계산값)', 'Box count (calculated)'), [
          { label: tr(`${asked.scu} SCU 상자`, `${asked.scu} SCU boxes`), value: total, unit: tr('개', ''), note: tr(`상자 합계 ${(total * asked.scu).toLocaleString('ko-KR')} SCU`, `${(total * asked.scu).toLocaleString('en-US')} SCU in boxes`) }
        ], lang));
        if (total === 0) blocks.push(note('info', tr(`${asked.scu} SCU 상자는 이 함선 화물칸에 들어가지 않습니다.`, `A ${asked.scu} SCU box does not fit this hold.`)));
      } else if (counts.some((row) => row.count !== null)) {
        blocks.push(table(tr('한 가지 크기만 실을 때 상자 개수 (계산값)', 'Boxes when loading one size only (calculated)'), [
          { key: 'box', label: tr('상자', 'Box'), unit: 'SCU', align: 'right' }, { key: 'count', label: tr('개수', 'Count'), align: 'right' }, { key: 'scu', label: tr('합계', 'Total'), unit: 'SCU', align: 'right' }
        ], counts.map((row) => ({ box: row.box, count: row.count, scu: row.count === null ? null : row.count * row.box })), { lang }));
      }
      if (counts.some((row) => row.count === null)) blocks.push(missing(tr('상자 개수', 'Box count'), tr('그리드 개수가 자료에 없어 계산하지 않음', 'not calculated: the number of grids is not in the data'), lang));
      else blocks.push(note('limit', tr('상자 개수는 게임 파일의 그리드 크기에 상자를 차례로 쌓아 본 계산값입니다 (무역 도구와 같은 방식). 게임 안에서 직접 쌓으면 달라질 수 있습니다.',
        'Box counts are calculated by stacking boxes into the grid sizes from the game files (the same way as the trade tools). Stacking by hand in game can differ.')));
    } else if (ship.scu === 0) {
      blocks.push(note('info', tr('이 함선에는 화물 그리드가 없습니다.', 'This ship has no cargo grid.')));
    } else {
      blocks.push(missing(tr('화물 그리드', 'Cargo grids'), tr('그리드 크기가 추출되지 않은 함선', 'grid sizes were not extracted for this ship'), lang));
    }
    // Another box size this hold takes, for the next question.
    const other = ship.hasGrids ? [32, 16, 8, 4].find((size) => size !== asked?.scu && size <= ship.maxBoxScu && size >= (minBox || 1)) : null;
    return {
      status: 'ok', blocks,
      facts: { name, id: ship.id, scu: ship.scu, maxBoxScu: ship.maxBoxScu, minBoxScu: minBox, grids: ship.grids.map((grid) => [grid.x, grid.y, grid.z, grid.count, grid.x * grid.y * grid.z, grid.maxBox]), counts: counts.map((row) => [row.box, row.count, row.count === null ? null : row.count * row.box]) },
      ...shipSources(view, lang),
      links: [{ label: tr('화물선 고르기 화면에서 보기', 'Open the freighter picker'), hash: buildHash('market', { tab: 'ships' }) }, { label: tr('함선DB에서 보기', 'Open Ship DB'), hash: buildHash('ships', { ship: args.ship }) }],
      suggestions: [
        other ? tr(`${short}에 ${other} SCU 상자 몇 개 들어가?`, `How many ${other} SCU boxes fit in the ${short}?`) : null,
        tr(`${short} 어디서 사?`, `Where can I buy the ${short}?`)
      ].filter(Boolean),
      entities: [{ kind: 'ship', id: ship.id }]
    };
  }
});
