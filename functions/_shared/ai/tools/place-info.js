// VOLT AI tool — where a place is and what is there.
//
// Data: /data/ai/places.json (star map objects from the game files; see places-data.js).
// Answers: kind, system, the bodies it belongs to, jurisdiction, real distance from the star and
// from its parent body (static snapshot), amenities, what orbits or sits on it (moons, stations,
// cities, outposts), and for a system its planets and usable jump points. A place the game files do
// not position is said to be so ("게임 자료에 없음"), with the object it most likely sits at as 추정.
// An amenity question ("정제소 있어?") is answered from the map's amenity tag and says that a tag is
// a label, not proof of an open desk.

import { defineTool } from './registry.js';
import { facts, note, missing, buildHash } from '../blocks.js';
import { loadPlaces, placeSources, snapshotNote, AMENITY_CODES, hasAmenity, amenityOf } from './places-data.js';
import { sameSpan, leansOnPrevious, previousPlace } from './trade-data.js';

const WHERE = /어디|위치|어느\s*(행성|위성|성계|항성계|쪽)|\bwhere\b|located|location|which (planet|moon|system)/i;
const CHILD = /위성|달이|달은|\bmoons?\b|정거장\s*(뭐|어떤|목록|있)|stations? (around|of|orbit|in)|뭐가\s*있|뭐\s*있|what is (there|at|on|in)|what's (there|at|on|in)/i;
const NEAR = /근처|가까운|가까이|주변|\bnear\b|closest|nearest|nearby/i;
const ABOUT = /알려|정보|어때|뭐야|뭔가요|소개|설명|tell me|about|info|what is|describe/i;
const OTHER_TOPIC = /시세|가격|팔|어디서\s*(사|삼|살|구)|구매|임무|미션|캐|채광|\b(price|sell|buy|mission|mine|mining)\b|거리|까지|\bfar\b|distance/i;
const FOLLOW_WORDS = /^(어디|위치|위성|정거장|행성|병원|치료소|진료소|정제소|상점|where|located|moons?|stations?|refinery|hospital|clinic|shop)/i;
const GROUPS = ['planet', 'moon', 'station', 'city', 'outpost', 'lagrange'];
const GROUP_LABEL = { planet: ['행성', 'Planets'], moon: ['위성', 'Moons'], station: ['정거장·인공구조물', 'Stations'], city: ['도시·정착지', 'Cities and settlements'], outpost: ['전초기지', 'Outposts'], lagrange: ['라그랑주 점', 'Lagrange points'] };

// The thing a question is about: a system, or a place that is not just the same word as that system.
export function placeTargets(q) {
  const systems = q.of('system');
  const places = q.of('place').filter((place) => !systems.some((system) => sameSpan(system, place)));
  const targets = [...places.map((entity) => ({ kind: 'place', id: entity.id, from: entity.from, entity })), ...systems.map((entity) => ({ kind: 'system', id: entity.id, from: entity.from, entity }))];
  targets.sort((left, right) => left.from - right.from);
  const others = q.entities.filter((entity) => !entity.hint && entity.kind !== 'place' && entity.kind !== 'system' && !targets.some((target) => sameSpan(target.entity, entity)));
  return { targets, places, systems, others };
}

function joinNames(view, rows, lang, max = 8) {
  const names = rows.slice(0, max).map((row) => view.name(row, lang));
  const more = rows.length - names.length;
  return names.join(' · ') + (more > 0 ? (lang === 'en' ? ` and ${more} more` : ` 외 ${more}곳`) : '');
}

export const placeInfo = defineTool({
  name: 'place_info',
  intent: 'place',
  description: {
    ko: '장소 하나(행성·위성·정거장·도시·전초기지) 또는 항성계: 어디에 있는지, 관할, 별과 상위 천체에서의 거리, 시설, 딸린 위성·정거장, 점프 포인트.',
    en: 'One place (planet, moon, station, city, outpost) or one star system: where it is, jurisdiction, distance from the star and its parent body, amenities, its moons and stations, jump points. amenity = answer whether it has that facility; focus=children lists what orbits or sits on it.'
  },
  kinds: ['place', 'system'],
  keywords: [WHERE, CHILD, /행성|위성|정거장|항성계|성계|planet|moon|station|system/i],
  examples: { ko: ['그림 헥스 어디 있어?', '크루세이더 위성 뭐 있어?'], en: ['Where is Ruin Station?'] },
  gate: 'fleet',
  args: {
    place: { type: 'id', kinds: ['place', 'system'], required: true },
    amenity: { type: 'enum', values: AMENITY_CODES, description: 'hosp hospital, clin clinic, ref refinery, armor/wpn/shipitm shops, vbuy ship dealer, vrent ship rental' },
    focus: { type: 'enum', values: ['overview', 'children'], default: 'overview' }
  },
  fast(q) {
    if (q.test(NEAR)) return null; // "옐라 근처 정제소": find_places
    const { targets, places, systems, others } = placeTargets(q);
    const amenity = amenityOf(q);
    const extra = amenity ? { amenity } : {};
    if (targets.length) {
      if (others.length) return null;
      // A system named together with one place ("파이로 루인 스테이션") is about the place.
      const target = places.length === 1 ? targets.find((item) => item.kind === 'place') : targets.length === 1 ? targets[0] : null;
      if (!target || (places.length === 0 && systems.length > 1)) return null;
      if (target.kind === 'system' && amenity) return null; // "파이로에 병원 있는 정거장": find_places
      if (q.test(OTHER_TOPIC)) return null;
      const args = { place: { kind: target.kind, id: target.id }, ...extra };
      if (amenity) return { args, score: 0.88 };
      if (q.test(CHILD)) return { args: { ...args, focus: 'children' }, score: 0.9 };
      // A short "X 어디야" is a place question. A longer sentence that merely holds "어디" may be about something
      // else ("옐라 쪽에서 광석 녹이려면 어디로 가야 됨"): the planner decides when there is one.
      if (q.test(WHERE)) return { args, score: q.rest.length <= 4 ? 0.9 : 0.55 };
      if (q.rest.length <= 1 || (q.rest.length <= 3 && q.test(ABOUT))) return { args, score: 0.8 };
      return { args, score: 0.35 };
    }
    // "거기 정제소 있어?" / "Does it have a refinery?" after an answer about a place.
    const before = previousPlace(q);
    if (before && !q.entities.some((entity) => !entity.hint) && (amenity || q.test(WHERE) || q.test(CHILD)) && !q.test(OTHER_TOPIC) && leansOnPrevious(q, FOLLOW_WORDS)) {
      if (before.kind === 'system' && amenity) return null; // a facility in a whole system: find_places
      return { args: { place: before, ...extra, ...(q.test(CHILD) && !amenity ? { focus: 'children' } : {}) }, score: 0.85 };
    }
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const view = await loadPlaces(env, ctx);
    const { col, file } = view;
    const stamp = placeSources(view, lang);
    const isSystem = args.place.kind === 'system';
    const system = isSystem ? file.systems.find((item) => item[0] === args.place.id) : null;
    const position = view.index(isSystem ? system?.[3] : args.place.id);
    const row = view.row(position);
    if (!row) {
      return { status: 'not-found', blocks: [note('missing', tr('이 장소는 성계지도 자료에서 찾지 못했습니다.', 'This place is not in the star map data.'))], facts: {}, ...stamp, links: [{ label: tr('성계지도 열기', 'Open the star map'), hash: buildHash('starmap') }] };
    }
    const name = isSystem ? (lang === 'en' ? system[2] : system[1] || system[2]) : view.name(row, lang);
    const kind = view.kind(row);
    const blocks = [];
    const out = { name };
    const kids = view.children(position).map((number) => view.row(number)).filter(view.listed);
    const groups = Object.fromEntries(GROUPS.map((group) => [group, kids.filter((child) => view.kind(child) === group)]));
    const links = [{ label: tr('지도에서 보기', 'Show on the map'), hash: buildHash('starmap', isSystem ? { sys: args.place.id } : { focus: args.place.id }) }];

    if (isSystem) {
      const jumps = view.jumps.filter((jump) => file.systems[jump.sys]?.[0] === args.place.id && jump.usable === 1);
      const jumpText = jumps.map((jump) => {
        const target = file.systems[jump.toSys];
        const station = view.row(view.index(jump.station));
        return `${lang === 'en' ? target?.[2] : target?.[1] || target?.[2]}${station ? ` (${view.name(station, lang)})` : ''}`;
      });
      blocks.push(facts(tr(`${name} 항성계`, `${name} system`), [
        { label: tr('행성', 'Planets'), value: groups.planet.length ? joinNames(view, groups.planet, lang, 10) : null },
        { label: tr('갈 수 있는 점프 포인트 (게이트웨이 정거장)', 'Usable jump points (gateway station)'), value: jumpText.length ? jumpText.join(' · ') : null },
        ...(groups.station.length ? [{ label: tr('별 주위 정거장', 'Stations around the star'), value: joinNames(view, groups.station, lang, 8) }] : [])
      ], lang));
      blocks.push(note('info', tr('점프 터널의 길이와 통과 시간은 게임 자료에 없음.', 'Jump tunnel length and transit time are not in the game data.')));
      out.planets = groups.planet.map((child) => view.name(child, lang)); out.jumps = jumpText;
      return {
        status: 'ok', blocks, facts: out, ...stamp, links,
        suggestions: [groups.planet[0] ? tr(`${view.name(groups.planet[0], lang)} 위성 뭐 있어?`, `Which moons does ${view.name(groups.planet[0], lang)} have?`) : '', tr(`${name}에 정제소 있는 곳`, `Refineries in ${name}`)].filter(Boolean),
        entities: [{ kind: 'system', id: args.place.id }]
      };
    }

    // ---- the amenity that was asked about ----
    const codes = view.amenityCodes(row);
    if (args.amenity) {
      const label = view.amenityName(args.amenity, lang);
      if (kind === 'planet' || kind === 'moon') {
        // A body has no amenities itself: list the places on and around it that have the tag.
        const reach = [...kids, ...kids.flatMap((child) => view.children(view.index(child[col.id])).map((number) => view.row(number)).filter(view.listed))];
        const hits = reach.filter((child) => hasAmenity(view.amenityCodes(child), args.amenity));
        blocks.push(facts(tr(`${name} · ${label}`, `${name} · ${label}`), [{ label: tr(`${label} 표시가 있는 곳`, `Places tagged ${label}`), value: hits.length ? joinNames(view, hits, lang, 8) : tr('없음 (지도 표시 기준)', 'none (by map tags)') }], lang));
        out.amenityPlaces = hits.map((child) => view.name(child, lang));
      } else {
        const has = hasAmenity(codes, args.amenity);
        blocks.push(facts('', [{ label: tr(`${name}에 ${label}`, `${label} at ${name}`), value: has ? tr('있음 (지도에 표시되어 있음)', 'Yes, listed on the map (game files)') : tr('없음 (지도에 표시 없음)', 'No, not listed on the map (game files)') }], lang));
        out.amenity = has;
      }
      if (args.amenity === 'ref') blocks.push(note('info', tr('정제소 표시는 지도에 붙은 표지입니다. 정제 창구가 실제로 열려 있는지는 게임 자료만으로는 알 수 없습니다.', 'The refinery tag is a map label. Whether a refinery desk is actually open cannot be told from the game data alone.')));
    }

    // ---- where it is ----
    const chain = view.chain(row);
    const parent = row[col.parent] >= 0 ? view.row(row[col.parent]) : null;
    const path = [view.systemName(row, lang), ...chain.slice().reverse().map((item) => view.name(item, lang))].join(' › ');
    const guess = row[col.guessAt] !== null && row[col.guessAt] >= 0 ? view.row(row[col.guessAt]) : null;
    const located = Boolean(row[col.pos]);
    const landing = codes.filter((code) => /^[hp](S|M|L|XL)$/.test(code));
    const services = codes.filter((code) => !landing.includes(code));
    const whereBlock = facts(name, [
      { label: tr('종류', 'Kind'), value: view.kindName(row, lang) },
      { label: tr('있는 곳', 'Located in'), value: path },
      { label: tr('관할', 'Jurisdiction'), value: view.law(row, lang) },
      { label: tr('별에서 거리', 'Distance from the star'), value: row[col.starKm], unit: 'km', digits: 0 },
      ...(parent && view.kind(parent) !== 'star' ? [{ label: tr(`${view.name(parent, lang)}에서 거리`, `Distance from ${view.name(parent, lang)}`), value: row[col.parentKm], unit: 'km', digits: 0 }] : []),
      ...(landing.length ? [{ label: tr('격납고·착륙장', 'Hangars and pads'), value: landing.map((code) => view.amenityName(code, lang)).join(' · ') }] : []),
      ...(services.length ? [{ label: tr('시설 (지도 표시)', 'Amenities (map tags)'), value: services.map((code) => view.amenityName(code, lang)).join(' · ') }] : [])
    ], lang);
    blocks.push(whereBlock);
    if (!located) blocks.push(missing(tr(`${name}의 위치`, `Position of ${name}`), guess ? tr(`추정: ${view.name(guess, lang)} 근처`, `best guess: near ${view.name(guess, lang)}`) : tr('게임 파일이 좌표를 두지 않음', 'the game files give no coordinates'), lang));
    else blocks.push(note('info', snapshotNote(lang)));
    Object.assign(out, { kind: view.kindName(row, lang), path, law: view.law(row, lang), starKm: row[col.starKm], parentKm: row[col.parentKm], amenities: codes.map((code) => view.amenityName(code, lang)) });

    // ---- what belongs to it ----
    const showChildren = args.focus === 'children' || kind === 'planet' || kind === 'moon';
    const childItems = showChildren ? GROUPS.filter((group) => groups[group].length).map((group) => ({ label: tr(GROUP_LABEL[group][0], GROUP_LABEL[group][1]), value: joinNames(view, groups[group], lang, group === 'outpost' ? 6 : 10) })) : [];
    if (childItems.length) {
      const childBlock = facts(tr(`${name}에 딸린 곳`, `What belongs to ${name}`), childItems, lang);
      // Asked for the moons or stations: that list goes first.
      if (args.focus === 'children') blocks.splice(blocks.indexOf(whereBlock), 0, childBlock); else blocks.push(childBlock);
      out.children = Object.fromEntries(GROUPS.filter((group) => groups[group].length).map((group) => [group, groups[group].slice(0, 10).map((child) => view.name(child, lang))]));
    } else if (args.focus === 'children') {
      blocks.push(note('info', tr(`${name}에 딸린 위성이나 정거장은 지도 자료에 없습니다.`, `The map data lists no moons or stations belonging to ${name}.`)));
    }

    const terminals = row[col.uexTerminals];
    if (view.has(row, 'trade') && Array.isArray(terminals) && terminals.length) links.push({ label: tr('여기 시세 보기', 'Prices here'), hash: buildHash('market', { t: terminals[0] }) });
    if (view.has(row, 'mine')) links.push({ label: tr('여기서 캐는 광물', 'Minerals here'), hash: buildHash('mining', { loc: args.place.id }) });
    if (view.has(row, 'mission')) links.push({ label: tr('여기 임무 보기', 'Missions here'), hash: buildHash('missions', { place: args.place.id }) });
    const trade = view.has(row, 'trade');
    return {
      status: 'ok', blocks, facts: out, ...stamp, links,
      suggestions: [
        ...(ctx.alternatives?.place || []).filter((item) => item.id !== args.place.id).slice(0, 1).map((item) => tr(`${item.name} 어디 있어?`, `Where is ${item.name}?`)),
        trade ? tr(`${name}에서 뭐 팔아?`, `What can I buy at ${name}?`) : groups.moon[0] ? tr(`${view.name(groups.moon[0], lang)} 어디 있어?`, `Where is ${view.name(groups.moon[0], lang)}?`) : '',
        args.amenity === 'ref' ? '' : tr(`${name} 근처 정제소`, `Refineries near ${name}`),
        args.place.id === 'Stanton3_Area18' || view.system(row)?.[0] !== 'stanton' ? '' : tr(`${name}에서 에어리어 18까지 거리`, `Distance from ${name} to Area18`)
      ].filter(Boolean).slice(0, 3),
      entities: [{ kind: 'place', id: args.place.id }]
    };
  }
});
