// VOLT AI — shared reading of /data/ai/mining.json for the mining tools (not a tool itself).
//
// Shares and contents are game-file values, not in-game measurements. `sharePct` is the weight of a
// rock among the rocks of the same mining mode at that location, not the share a player will see.
// One mineral can have two lines for the same rock (a small pure part and a large part): both
// content ranges are kept and shown side by side, never merged into one number.
// A rock also holds small amounts of other minerals, so a mineral can be listed under another mineral's rock.

import { columns, once, pickName, loadTopic } from './game-data.js';

export const MODE_LABELS = { ship: ['함선 채광', 'ship mining'], vehicle: ['지상 차량 채광', 'ground vehicle mining'], hand: ['손 채광', 'hand mining'], harvest: ['채집', 'harvesting'], salvage: ['샐비지', 'salvage'] };
export const MODE_ORDER = ['ship', 'vehicle', 'hand'];
export const modeLabel = (mode, lang) => pickName(lang, ...(MODE_LABELS[mode] || [mode, mode]));
export const loadMining = (env, ctx) => loadTopic(env, ctx, 'mining.json');

export function miningView(file) {
  return once(file, 'view', () => {
    const mineral = columns(file.mineralCols);
    const where = columns(file.whereCols);
    const location = columns(file.locationCols);
    const rock = columns(file.rockCols);
    const mineralById = new Map(file.minerals.map((row) => [row[mineral.id], row]));
    const locationNumber = new Map(file.locations.map((row, number) => [row[location.id], number]));
    // location number -> rocks found there: [{ mode, rock (row of file.rocks), sharePct, parts: [{ mineral row, ranges }] }]
    // A rock holds its main mineral and often small amounts of others; each part keeps its own content ranges.
    const byLocation = new Map();
    for (const row of file.minerals) {
      for (const line of row[mineral.where] || []) {
        const at = line[where.location];
        if (!byLocation.has(at)) byLocation.set(at, []);
        const list = byLocation.get(at);
        let entry = list.find((item) => item.mode === line[where.mode] && item.rockNumber === line[where.rock]);
        if (!entry) { entry = { mode: line[where.mode], rockNumber: line[where.rock], rock: file.rocks?.[line[where.rock]] || null, sharePct: line[where.sharePct], parts: [] }; list.push(entry); }
        let part = entry.parts.find((item) => item.mineral === row);
        if (!part) { part = { mineral: row, ranges: [] }; entry.parts.push(part); }
        part.ranges.push([line[where.minPct], line[where.maxPct]]);
      }
    }
    return { mineral, where, location, rock, mineralById, locationNumber, byLocation };
  });
}

// "5.7~11.7%, 28.3~78.3%" — every content range the game files list, side by side.
export function rangesText(ranges, missingLabel) {
  const seen = new Set();
  const parts = [];
  for (const [min, max] of ranges) {
    const text = typeof min === 'number' && typeof max === 'number' ? (min === max ? `${min}%` : `${min}~${max}%`) : missingLabel;
    if (!seen.has(text)) { seen.add(text); parts.push(text); }
  }
  return parts.join(', ');
}
