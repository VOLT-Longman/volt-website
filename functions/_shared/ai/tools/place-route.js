// VOLT AI tool — distance between two places, and how to get from one system to another.
//
// Data: /data/ai/places.json (see places-data.js).
//   Same system: the straight-line distance between the two positions in the game files, in km.
//   The positions are a static snapshot (bodies do not orbit in the data), and the answer says so.
//   Different systems: there is no straight line. The answer gives the legs: place -> gateway
//   station of the jump point, the jump, gateway station -> place, using the usable jump points of
//   the game files (at most one system in between). Tunnel length and transit time are not in the
//   game files and are shown as "게임 자료에 없음".
// Travel time is not given: it depends on the ship's quantum drive, and the site's time model is an
// unvalidated estimate that the Trade Routes screen shows with its assumptions.

import { defineTool } from './registry.js';
import { facts, steps, note, missing, buildHash } from '../blocks.js';
import { loadPlaces, placeSources, snapshotNote } from './places-data.js';
import { placeTargets } from './place-info.js';
import { previousPlace } from './trade-data.js';

const DISTANCE = /거리|얼마나\s*(멀|걸|됨|돼|되)|몇\s*km|멀어|\bfar\b|distance|how (do|can) i get|가는\s*(법|길|방법)|어떻게\s*가|어디로\s*가|넘어가|가려면|가야|건너|까지|way to|get (to|from)/i;
const TRADE = /사서|팔|시세|차익|루트|무역|\b(buy|sell|trade|profit|route)\b/i;

function gm(km) { return Math.round(km / 100000) / 10; }

export const placeRoute = defineTool({
  name: 'place_route',
  intent: 'place',
  description: {
    ko: '두 장소 사이의 실제 거리(같은 항성계), 또는 다른 항성계로 가는 길(어느 게이트웨이 정거장과 점프 포인트를 지나는지).',
    en: 'Real distance between two places in one system, or the way between two systems (which gateway station and jump point to take). Takes exactly two places or systems, in travel order.'
  },
  // No entity kinds: a place or a system name alone must not put this tool on the planner's shortlist
  // (six places, and many tools take places). Its keywords and its fast rule do.
  kinds: [],
  keywords: [DISTANCE, /점프|jump|게이트웨이|gateway/i],
  examples: { ko: ['로어빌에서 에어리어 18까지 거리', '스탠턴에서 닉스 어떻게 가?'], en: ['How far is Lorville from Area18?'] },
  gate: 'fleet',
  args: {
    places: { type: 'id', kinds: ['place', 'system'], list: 2, required: true, description: 'start, then destination' }
  },
  fast(q) {
    if (q.test(TRADE)) return null;
    const { targets, others } = placeTargets(q);
    // "스탠턴에서 파이로 어떻게 가?": the resolver drops a lone "가" and "까지" as Korean endings, so the
    // remaining words are just "어떻게". With two places named, the whole sentence is read instead.
    if (!q.test(DISTANCE) && !(targets.length >= 2 && DISTANCE.test(q.text))) return null;
    if (others.length) return null;
    if (targets.length >= 2) {
      // Travel order: the place followed by "에서" (or after "from") is where the trip starts.
      const pair = targets.slice(0, 2);
      const startsAt = ({ entity: target }) => typeof target.to === 'number' && (/^\s?에서/.test(q.lower.slice(target.to, target.to + 3)) || /\bfrom\s+(the\s+)?$/.test(q.lower.slice(0, target.from)));
      if (!startsAt(pair[0]) && startsAt(pair[1])) pair.reverse();
      return { args: { places: pair.map(({ kind, id }) => ({ kind, id })) }, score: 0.9 };
    }
    // "거기서 에어리어 18까지는?" — the start is the place of the previous answer.
    const before = previousPlace(q);
    if (targets.length === 1 && before && before.id !== targets[0].id && q.followUp) {
      return { args: { places: [before, { kind: targets[0].kind, id: targets[0].id }] }, score: 0.9 }; // above the generic follow-up (0.88)
    }
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const view = await loadPlaces(env, ctx);
    const { col, file } = view;
    const stamp = placeSources(view, lang);
    const mapLink = { label: tr('성계지도 열기', 'Open the star map'), hash: buildHash('starmap') };
    if (!Array.isArray(args.places) || args.places.length < 2) {
      return { status: 'empty', blocks: [note('info', tr('거리를 재려면 장소 두 곳을 알려 주세요. 예: 로어빌에서 에어리어 18까지 거리', 'Name two places to measure. Example: distance from Lorville to Area18'))], facts: {}, ...stamp, links: [mapLink] };
    }
    // Each end: a place row, or a whole system (no single position).
    const ends = args.places.slice(0, 2).map((item) => {
      if (item.kind === 'system') {
        const number = file.systems.findIndex((system) => system[0] === item.id);
        const system = file.systems[number];
        return system ? { system: number, row: null, name: lang === 'en' ? system[2] : system[1] || system[2], id: item.id, kind: 'system' } : null;
      }
      const row = view.row(view.index(item.id));
      return row ? { system: row[col.sys], row, name: view.name(row, lang), id: item.id, kind: 'place' } : null;
    });
    if (ends.some((end) => !end)) {
      return { status: 'not-found', blocks: [note('missing', tr('두 장소 중 하나를 성계지도 자료에서 찾지 못했습니다.', 'One of the two places is not in the star map data.'))], facts: {}, ...stamp, links: [mapLink] };
    }
    const [from, to] = ends;
    const entities = ends.map((end) => ({ kind: end.kind, id: end.id }));
    const title = tr(`${from.name} → ${to.name}`, `${from.name} → ${to.name}`);
    const systemName = (number) => { const system = file.systems[number]; return lang === 'en' ? system[2] : system[1] || system[2]; };

    // ---- same system ----
    if (from.system === to.system) {
      if (!from.row || !to.row) {
        return { status: 'empty', blocks: [note('info', tr(`${systemName(from.system)} 항성계 안에서 거리를 재려면 장소 두 곳의 이름이 필요합니다.`, `Two place names are needed to measure a distance inside ${systemName(from.system)}.`))], facts: {}, ...stamp, links: [mapLink], entities };
      }
      const km = view.distanceKm(from.row, to.row);
      const routeLink = { label: tr('지도에서 이 경로 보기', 'Show this route on the map'), hash: buildHash('starmap', { route: [from.id, to.id] }) };
      if (km === null) {
        const lost = [from, to].filter((end) => !end.row[col.pos]);
        return {
          status: 'ok', ...stamp, links: [routeLink], entities, facts: { from: from.name, to: to.name, km: null },
          blocks: [missing(tr(`${title} 거리`, `Distance ${title}`), tr(`${lost.map((end) => end.name).join(', ')}의 좌표가 게임 파일에 없음`, `the game files give no coordinates for ${lost.map((end) => end.name).join(', ')}`), lang)]
        };
      }
      return {
        status: 'ok', ...stamp, links: [routeLink], entities,
        blocks: [
          facts(title, [
            { label: tr('직선 거리', 'Straight-line distance'), value: km, unit: 'km', digits: 0 },
            { label: tr('같은 거리를 Gm으로', 'The same in Gm'), value: gm(km), unit: 'Gm', digits: 1 },
            { label: tr('항성계', 'System'), value: systemName(from.system) }
          ], lang),
          note('info', `${snapshotNote(lang)} ${tr('가는 데 걸리는 시간은 함선의 퀀텀 드라이브에 따라 달라서 여기서는 계산하지 않습니다.', 'Travel time depends on the ship\'s quantum drive and is not worked out here.')}`)
        ],
        facts: { from: from.name, to: to.name, km, gm: gm(km) },
        suggestions: [tr(`${to.name} 어디 있어?`, `Where is ${to.name}?`), tr(`${from.name}에서 사서 ${to.name}에 팔 만한 거`, `What can I buy at ${from.name} and sell at ${to.name}?`)]
      };
    }

    // ---- different systems: the legs through the jump points ----
    const usable = view.jumps.filter((jump) => jump.usable === 1 && jump.toSys >= 0);
    const direct = usable.find((jump) => jump.sys === from.system && jump.toSys === to.system);
    let hops = direct ? [direct] : null;
    if (!hops) {
      for (const first of usable.filter((jump) => jump.sys === from.system)) {
        const second = usable.find((jump) => jump.sys === first.toSys && jump.toSys === to.system);
        if (second) { hops = [first, second]; break; }
      }
    }
    if (!hops) {
      return { status: 'ok', ...stamp, links: [mapLink], entities, facts: { from: from.name, to: to.name }, blocks: [missing(title, tr('두 항성계를 잇는, 지금 쓸 수 있는 점프 포인트가 게임 자료에 없음', 'the game data has no usable jump point connecting the two systems'), lang)] };
    }
    const items = [];
    const legs = [];
    const routeIds = [];
    let here = from.row; // where the traveller is; null = "anywhere in the system"
    if (from.row) routeIds.push(from.id);
    for (const hop of hops) {
      const gateway = view.row(view.index(hop.station));
      const peer = usable.find((jump) => jump.id === hop.peer);
      const arrival = peer ? view.row(view.index(peer.station)) : null;
      const gatewayName = gateway ? view.name(gateway, lang) : tr('게이트웨이 정거장 (이름이 게임 자료에 없음)', 'the gateway station (name not in the game data)');
      const km = here && gateway ? view.distanceKm(here, gateway) : null;
      items.push({
        title: tr(`${systemName(hop.sys)}에서 ${gatewayName}(으)로 갑니다`, `In ${systemName(hop.sys)}, fly to ${gatewayName}`),
        detail: here ? (km !== null ? tr(`${view.name(here, lang)}에서 ${km.toLocaleString('ko-KR')} km`, `${km.toLocaleString('en-US')} km from ${view.name(here, lang)}`) : tr('이 구간 거리는 게임 자료에 없음', 'distance for this leg is not in the game data')) : ''
      });
      if (km !== null) legs.push(km);
      if (gateway) routeIds.push(hop.station);
      items.push({
        title: tr(`${systemName(hop.sys)} – ${systemName(hop.toSys)} 점프 포인트를 지나갑니다`, `Take the ${systemName(hop.sys)} – ${systemName(hop.toSys)} jump point`),
        detail: tr(`터널 길이와 통과 시간: 게임 자료에 없음.${arrival ? ` 나오면 ${view.name(arrival, lang)} 근처입니다.` : ''}`, `Tunnel length and transit time: not in the game data.${arrival ? ` You come out near ${view.name(arrival, lang)}.` : ''}`)
      });
      here = arrival;
      if (arrival && peer) routeIds.push(peer.station);
    }
    if (to.row) {
      const km = here ? view.distanceKm(here, to.row) : null;
      items.push({
        title: tr(`${to.name}(으)로 갑니다`, `Fly to ${to.name}`),
        detail: here ? (km !== null ? tr(`${view.name(here, lang)}에서 ${km.toLocaleString('ko-KR')} km`, `${km.toLocaleString('en-US')} km from ${view.name(here, lang)}`) : tr('이 구간 거리는 게임 자료에 없음', 'distance for this leg is not in the game data')) : ''
      });
      if (km !== null) legs.push(km);
      routeIds.push(to.id);
    }
    return {
      status: 'ok', ...stamp, entities,
      blocks: [
        steps(tr(`${title} 가는 길`, `The way ${title}`), items),
        note('info', tr('항성계가 다르면 직선 거리는 없습니다. 구간 거리는 게임 파일의 고정된 위치로 잰 값이고, 게임 안에서는 천체가 움직여 달라집니다.', 'There is no straight line between systems. Leg distances use the fixed positions in the game files; in game the bodies move.'))
      ],
      facts: { from: from.name, to: to.name, legsKm: legs, jumps: hops.length },
      links: [routeIds.length >= 2 ? { label: tr('지도에서 이 경로 보기', 'Show this route on the map'), hash: buildHash('starmap', { route: routeIds }) } : mapLink],
      suggestions: [tr(`${systemName(to.system)} 알려줘`, `Tell me about ${systemName(to.system)}`)]
    };
  }
});
