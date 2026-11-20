// VOLT AI — shared reading of /data/ai/places.json for the place tools (place_info, place_route,
// find_places). Not a tool itself.
//
// places.json holds the star map objects of the game files: kind, parent, position in km with the
// system's star at 0,0,0 (a static snapshot: bodies do not orbit in this data), distance from the
// star and from the parent, jurisdiction, amenity codes, and flags that join a place to the trade,
// mining and mission data. A null position means the game files do not place the object.

import { loadJsonAsset } from '../assets.js';
import { buildHash } from '../blocks.js';

export const PLACES_FILE = '/data/ai/places.json';
const views = new WeakMap();

export async function loadPlaces(env, ctx) {
  const file = await loadJsonAsset(env, PLACES_FILE, { meter: ctx.meter });
  if (!views.has(file)) {
    const col = Object.fromEntries(file.cols.map((name, position) => [name, position]));
    const byId = new Map(file.rows.map((row, position) => [row[col.id], position]));
    const flag = file.flagBits || {};
    let children = null; // parent row number -> child row numbers, built on first use
    const view = {
      file, col, flag,
      index: (id) => (byId.has(id) ? byId.get(id) : -1),
      row: (position) => (position >= 0 ? file.rows[position] : null),
      has: (row, name) => Boolean(row && (row[col.flags] & (flag[name] || 0))),
      // Places the in-game map hides, or that have no name at all, are not listed in answers.
      listed: (row) => Boolean(row) && !(row[col.flags] & ((flag.hidden || 0) | (flag.noName || 0))) && Boolean(row[col.ko] || row[col.en]),
      name: (row, lang) => (row ? (lang === 'en' ? row[col.en] || row[col.ko] : row[col.ko] || row[col.en]) || row[col.id] : ''),
      kind: (row) => file.kinds[row[col.kind]],
      kindName: (row, lang) => { const pair = file.kindNames?.[file.kinds[row[col.kind]]]; return pair ? (lang === 'en' ? pair[1] : pair[0] || pair[1]) : file.kinds[row[col.kind]]; },
      system: (row) => file.systems[row[col.sys]] || null, // [id, ko, en, star id]
      systemName: (row, lang) => { const system = file.systems[row[col.sys]]; return system ? (lang === 'en' ? system[2] : system[1] || system[2]) : ''; },
      law: (row, lang) => { const id = file.laws?.[row[col.law]]; const pair = id ? file.lawNames?.[id] : null; return pair ? (lang === 'en' ? pair[1] : pair[0] || pair[1]) : null; },
      amenityCodes: (row) => String(row[col.amenities] || '').split(' ').filter(Boolean),
      amenityName: (code, lang) => { const pair = file.amenities?.[code]; return pair ? (lang === 'en' ? pair[1] : pair[0] || pair[1]) : code; },
      children(position) {
        if (!children) {
          children = new Map();
          for (const [number, row] of file.rows.entries()) {
            const parent = row[col.parent];
            if (parent < 0) continue;
            if (!children.has(parent)) children.set(parent, []);
            children.get(parent).push(number);
          }
        }
        return children.get(position) || [];
      },
      // Straight-line distance in km; null when the systems differ or a position is missing.
      distanceKm(left, right) {
        if (!left || !right || left[col.sys] !== right[col.sys] || !left[col.pos] || !right[col.pos]) return null;
        const a = left[col.pos]; const b = right[col.pos];
        return Math.round(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      },
      // "옐라 (크루세이더의 위성)" style chain: parent, then its parent, up to the star (not included).
      chain(row) {
        const out = [];
        let current = row;
        for (let depth = 0; depth < 5 && current; depth += 1) {
          const parent = current[col.parent] >= 0 ? file.rows[current[col.parent]] : null;
          if (!parent || file.kinds[parent[col.kind]] === 'star') break;
          out.push(parent);
          current = parent;
        }
        return out;
      },
      jumps: (file.jumps || []).map((jump) => Object.fromEntries((file.jumpCols || []).map((name, position) => [name, jump[position]])))
    };
    views.set(file, view);
  }
  return views.get(file);
}

export function placeSources(view, lang) {
  const file = view.file;
  return {
    sources: [{
      label: lang === 'en' ? 'Star map · game files' : '성계지도 · 게임 파일',
      detail: file.gameVersion ? (lang === 'en' ? `Game version ${file.gameVersion}` : `게임 버전 ${file.gameVersion}`) : '',
      url: buildHash('starmap'), at: file.builtAt
    }],
    freshness: { label: lang === 'en' ? 'Game data as of' : '게임 자료 기준', at: file.builtAt }
  };
}

export const snapshotNote = (lang) => (lang === 'en'
  ? 'Positions are a fixed snapshot from the game files. In game, planets and moons move, so the real distance changes over time.'
  : '위치는 게임 파일에 있는 고정된 값입니다. 게임 안에서는 행성과 위성이 움직이기 때문에 실제 거리는 그때그때 달라집니다.');

// Amenity codes the names index knows as words ("병원", "정제소", ...). A shop that both sells and
// rents vehicles carries the code vboth.
export const AMENITY_CODES = ['hosp', 'clin', 'ref', 'armor', 'wpn', 'shipitm', 'vbuy', 'vrent'];
export function hasAmenity(codes, code) {
  if (codes.includes(code)) return true;
  return (code === 'vbuy' || code === 'vrent') && codes.includes('vboth');
}
export const amenityOf = (q) => q.of('term').map((entity) => /^amenity\.(.+)$/.exec(entity.id)?.[1]).find((code) => AMENITY_CODES.includes(code));
