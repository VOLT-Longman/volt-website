// VOLT AI tool — places that have a facility (hospital, clinic, refinery, shops, ship dealer or
// rental), in one system or nearest to a place.
//
// Data: /data/ai/places.json (see places-data.js). The facility is the amenity tag the star map
// carries in the game files: a label on the map, not proof that a desk is open. Places the in-game
// map hides and places without a name are left out. "Nearest" is the straight-line distance between
// the fixed positions in the game files, inside one system only.
// When nothing has a hospital tag the answer says so and lists clinics instead (and the other way
// round), because members use the two words for the same need.

import { defineTool } from './registry.js';
import { table, note, buildHash } from '../blocks.js';
import { loadPlaces, placeSources, snapshotNote, AMENITY_CODES, hasAmenity, amenityOf } from './places-data.js';
import { placeTargets } from './place-info.js';
import { previousPlace } from './trade-data.js';

const NEAR = /근처|가까운|가까이|주변|\bnear\b|closest|nearest|nearby/i;
const ASK = /어디|있어|있나|있음|있는|찾|목록|\bwhere\b|\bwhich\b|\bany\b|is there|are there|list|find/i;
const RELATED = { hosp: 'clin', clin: 'hosp' };
const SYSTEMS = ['stanton', 'pyro', 'nyx'];
const ROWS = 10;

export const findPlaces = defineTool({
  name: 'find_places',
  intent: 'place',
  description: {
    ko: '병원·치료소·정제소·상점·함선 판매점·대여점이 있는 장소를 항성계 안에서 찾거나, 한 장소에서 가까운 순으로 찾는다.',
    en: 'Places with a facility (hosp hospital, clin clinic, ref refinery, armor/wpn/shipitm shops, vbuy ship dealer, vrent ship rental) in one system, or nearest to a given place.'
  },
  kinds: ['place', 'system'],
  keywords: [NEAR, /병원|치료소|진료소|정제소|상점|판매점|대여점|hospital|clinic|refiner|shop|dealer|rental/i],
  examples: { ko: ['파이로에 병원 있는 정거장 어디야?', '옐라 근처에 정제소 있어?'], en: ['Nearest refinery to Yela'] },
  gate: 'fleet',
  args: {
    amenity: { type: 'enum', values: AMENITY_CODES, required: true },
    system: { type: 'enum', values: SYSTEMS },
    near: { type: 'id', kind: 'place', description: 'sort by distance from this place' }
  },
  fast(q) {
    const amenity = amenityOf(q);
    const before = q.prevCall('find_places');
    const { places, systems, others } = placeTargets(q);
    if (!amenity) {
      // "그럼 스탠턴은?" / "그럼 정제소는?" after a facility search is handled when a system is named.
      if (before && systems.length === 1 && !places.length && !others.length && q.followUp) return { args: { amenity: before.amenity, system: systems[0].id }, score: 0.9 };
      return null;
    }
    if (others.length || places.length > 1) return null;
    if (places.length === 1) {
      // One place: "near" it when the question says so; otherwise place_info answers about the place itself.
      return q.test(NEAR) ? { args: { amenity, near: places[0].id }, score: 0.9 } : null;
    }
    if (systems.length === 1) return { args: { amenity, system: systems[0].id }, score: 0.9 };
    if (before && q.followUp) return { args: { ...before, amenity }, score: 0.86 };
    // "근처에 병원 있어?" / "거기 정제소 있는 곳" after an answer about a place or a system.
    const earlier = previousPlace(q);
    if (earlier?.kind === 'place' && q.test(NEAR)) return { args: { amenity, near: earlier.id }, score: 0.86 };
    if (earlier?.kind === 'system' && q.followUp) return { args: { amenity, system: earlier.id }, score: 0.86 };
    return q.test(ASK) ? { args: { amenity }, score: 0.8 } : { args: { amenity }, score: 0.55 };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const view = await loadPlaces(env, ctx);
    const { col, file } = view;
    const stamp = placeSources(view, lang);
    const origin = args.near ? view.row(view.index(args.near)) : null;
    const systemNumber = origin ? origin[col.sys] : args.system ? file.systems.findIndex((system) => system[0] === args.system) : -1;
    const systemName = systemNumber >= 0 ? (lang === 'en' ? file.systems[systemNumber][2] : file.systems[systemNumber][1] || file.systems[systemNumber][2]) : tr('모든 항성계', 'all systems');
    const search = (code) => file.rows.filter((row) => view.listed(row) && (systemNumber < 0 || row[col.sys] === systemNumber) && hasAmenity(view.amenityCodes(row), code));
    let code = args.amenity;
    let hits = search(code);
    const blocks = [];
    if (!hits.length && RELATED[code]) {
      const other = search(RELATED[code]);
      if (other.length) {
        blocks.push(note('info', tr(
          `${systemName}에는 "${view.amenityName(code, lang)}" 표시가 있는 곳이 없습니다. 대신 "${view.amenityName(RELATED[code], lang)}" 표시가 있는 곳을 보여 드립니다.`,
          `Nothing in ${systemName} is tagged "${view.amenityName(code, lang)}". Places tagged "${view.amenityName(RELATED[code], lang)}" are shown instead.`)));
        code = RELATED[code];
        hits = other;
      }
    }
    const label = view.amenityName(code, lang);
    const originName = origin ? view.name(origin, lang) : null;
    if (!hits.length) {
      return {
        status: 'empty', ...stamp, facts: { count: 0 },
        blocks: [note('info', tr(`${systemName}: "${label}" 표시가 있는 곳이 지도 자료에 없습니다.`, `${systemName}: the map data has no place tagged "${label}".`))],
        links: [{ label: tr('성계지도 열기', 'Open the star map'), hash: buildHash('starmap', systemNumber >= 0 ? { sys: file.systems[systemNumber][0] } : null) }]
      };
    }
    const described = hits.map((row) => {
      const chain = view.chain(row);
      return {
        id: row[col.id], name: view.name(row, lang), where: chain.length ? view.name(chain[0], lang) : view.systemName(row, lang),
        system: view.systemName(row, lang), kind: view.kindName(row, lang), km: origin ? view.distanceKm(origin, row) : null, placed: Boolean(row[col.pos])
      };
    });
    // Nearest first when a start is given; otherwise places the game files position come first.
    // (Array sort is stable, so the file order is kept inside each group.)
    if (origin) described.sort((left, right) => (left.km ?? Infinity) - (right.km ?? Infinity));
    else described.sort((left, right) => Number(right.placed) - Number(left.placed));
    const shown = described.filter((item) => item.id !== args.near).slice(0, ROWS);
    const total = described.filter((item) => item.id !== args.near).length;
    const self = origin && described.some((item) => item.id === args.near);
    if (self) blocks.push(note('info', tr(`${originName}에도 "${label}" 표시가 있습니다.`, `${originName} itself is tagged "${label}".`)));
    blocks.push(table(
      origin ? tr(`${originName}에서 가까운 ${label} (${systemName})`, `${label} nearest to ${originName} (${systemName})`) : tr(`${label} 표시가 있는 곳 · ${systemName}`, `Places tagged ${label} · ${systemName}`),
      [
        { key: 'name', label: tr('장소', 'Place') }, { key: 'where', label: tr('있는 곳', 'Located at') },
        ...(systemNumber < 0 ? [{ key: 'system', label: tr('항성계', 'System') }] : []), { key: 'kind', label: tr('종류', 'Kind') },
        ...(origin ? [{ key: 'km', label: tr('직선 거리', 'Distance'), unit: 'km', digits: 0, align: 'right' }] : [])
      ], shown, { lang, total }));
    blocks.push(note('info', `${tr('이 표시는 지도에 붙은 표지라서, 창구가 실제로 열려 있는지는 게임 자료만으로는 알 수 없습니다.', 'The tag is a map label; whether the desk is actually open cannot be told from the game data alone.')}${origin ? ` ${snapshotNote(lang)}` : ''}`));
    const first = shown[0];
    return {
      status: 'ok', blocks, ...stamp,
      facts: { amenity: label, count: total, places: shown.map(({ name, where, kind, km }) => ({ name, where, kind, km })) },
      links: [
        { label: tr('지도에서 보기', 'Show on the map'), hash: buildHash('starmap', { mark: shown.slice(0, 8).map((item) => item.id), ...(systemNumber >= 0 ? { sys: file.systems[systemNumber][0] } : {}) }) },
        ...(code === 'ref' ? [{ label: tr('정제소 찾기 화면 열기', 'Open the refinery finder'), hash: buildHash('mining', { tab: 'ref' }) }] : [])
      ],
      suggestions: [
        ...(first ? [tr(`${first.name} 어디 있어?`, `Where is ${first.name}?`)] : []),
        ...(origin && first ? [tr(`${originName}에서 ${first.name}까지 거리`, `Distance from ${originName} to ${first.name}`)] : []),
        ...(!origin && systemNumber >= 0 ? SYSTEMS.filter((id) => id !== file.systems[systemNumber][0]).slice(0, 1).map((id) => { const system = file.systems.find((item) => item[0] === id); return tr(`그럼 ${system[1]}에서는?`, `What about ${system[2]}?`); }) : [])
      ].slice(0, 3),
      entities: [...shown.slice(0, 4).map((item) => ({ kind: 'place', id: item.id })), ...(args.near ? [{ kind: 'place', id: args.near }] : [])]
    };
  }
});
