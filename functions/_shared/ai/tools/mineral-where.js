// VOLT AI tool — one mineral: where it is mined (places, mining mode, rock share, content) and its
// mining traits (instability, resistance, optimal window, explosion value).
//
// Data: /data/ai/mining.json (one small parse). Game-file values, not in-game measurements.
// The quality numbers are shown as the files give them (min, max, mean, stddev); how the game draws
// a value from them is not in the files, so no range is computed.

import { defineTool } from './registry.js';
import { facts, table, note, buildHash, missingText } from '../blocks.js';
import { getEntity, entityName } from '../resolver.js';
import { pickName, systemLabel, gameSource, gameFreshness, subject } from './game-data.js';
import { loadMining, miningView, modeLabel, rangesText } from './mining-data.js';

export const WHERE_WORDS = /어디서\s*(캐|캠|캘|캡|나와|나옴|나오|나요|얻|채광)|어디(에|에서)?\s*(있|나와|나옴|나오)|캐는\s*(곳|데|장소|위치)|나오는\s*(곳|데|장소)|채광\s*(지|위치|장소)|\b(where (can|do|could|should)[^?]{0,20}(mine|find|get)|where to (mine|find)|where is|mining (spots?|locations?))\b/i;
const LOOSE_WHERE = /어디서\s*(구|찾)|어디\s*가야|\bwhere\b/i;
export const TRAIT_WORDS = /불안정|저항|최적\s*구간|폭발|특성|수치|품질|\b(instability|resistance|optimal window|explosi\w+|traits?|stats?|quality)\b/i;
const HERE_WORDS = /있어|있음|있나|있냐|나와|나옴|나오|캘\s*수|\b(is there|are there|any|can i (mine|find|get)|does)\b/i;
const REFINE_WORDS = /정제|\brefin\w*/i;
const DIG_WORDS = /어디서\s*(캐|캠|캘|캡)|캐는\s*(곳|데)|\bwhere (can|do|to)[^?]{0,12}mine\b/i;
const ABOUT_WORDS = /알려|정보|뭐야|뭔가요|설명|관련|\b(tell me|about|info|what is|describe)\b/i;
const HOW_WORDS = /뭘로|뭐로|무엇으로|어떻게\s*(캐|캠|채광)|캐는\s*(법|방법)|\bhow (do|can|to)\b/i;

export const mineralWhere = defineTool({
  name: 'mineral_where',
  intent: 'mining',
  description: {
    ko: '광물 하나를 어디서 캐는지(장소, 채광 방식, 암석 스폰 비중, 함량)와 채광 특성(불안정성·저항·최적 구간·폭발 값)을 보여 준다.',
    en: 'One mineral: where it is mined (locations, mining mode, rock spawn share, content) and its mining traits (instability, resistance, optimal window, explosion). focus=traits for the traits only; `at` checks one place.'
  },
  kinds: ['mineral'],
  keywords: [WHERE_WORDS, TRAIT_WORDS, /채광|캐|\bmin(e|ing)\b/i],
  examples: { ko: ['퀀터늄 어디서 캐?', '퀀터늄 불안정성이랑 저항 알려줘'], en: ['Where can I find Hadanite?'] },
  gate: 'fleet',
  args: {
    mineral: { type: 'id', kind: 'mineral', required: true },
    focus: { type: 'enum', values: ['where', 'traits', 'all'], default: 'where' },
    system: { type: 'id', kind: 'system' },
    at: { type: 'id', kinds: ['place', 'region'], description: 'only this place' }
  },
  fast(q) {
    if (HOW_WORDS.test(q.restText)) return null; // mining_method
    // "어디서 캐고 어디서 정제해?" is answered by this tool and best_refinery together (same score).
    if (REFINE_WORDS.test(q.lower) && !DIG_WORDS.test(q.restText)) return null;
    const about = subject(q, 'mineral');
    if (!about) return null;
    const args = { mineral: about.id };
    const system = q.of('system')[0];
    if (system) args.system = system.id;
    const place = q.of('region')[0] || (system ? null : q.of('place')[0]);
    const score = about.fresh ? 0.9 : 0.84;
    if (TRAIT_WORDS.test(q.restText)) return { args: { ...args, focus: 'traits' }, score };
    if (place && about.fresh && (HERE_WORDS.test(q.restText) || WHERE_WORDS.test(q.restText))) return { args: { ...args, at: { kind: place.kind, id: place.id } }, score };
    if (WHERE_WORDS.test(q.restText) || /\b(can i mine|mine .+ in)\b/i.test(q.text)) return { args, score };
    if (about.fresh && LOOSE_WHERE.test(q.restText)) return { args, score: 0.7 };
    // "하다나이트 관련해서 알려줘": where it is mined plus its traits. A bare name is left to the price lookup.
    if (about.fresh && q.rest.length >= 1 && q.rest.length <= 5 && ABOUT_WORDS.test(q.restText) && !/시세|가격|얼마|\b(price|cost|sell|buy)\b/i.test(q.lower)) return { args: { ...args, focus: 'all' }, score: 0.8 };
    return about.fresh ? { args, score: 0.3 } : null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const file = await loadMining(env, ctx);
    const view = miningView(file);
    const { mineral: m, where: w, location: l } = view;
    const sources = [gameSource(file, lang, { ko: '채광', en: 'Mining' }, 'mining')];
    const freshness = gameFreshness(file, lang);
    const row = view.mineralById.get(args.mineral);
    const entity = getEntity(ctx.index, 'mineral', args.mineral);
    if (!row) {
      return {
        status: 'not-found', sources, freshness, facts: {},
        blocks: [note('missing', tr(`${entity ? entityName(entity, lang) : args.mineral}: 채광 자료에 없는 광물입니다 (${missingText(lang)}).`, `${entity ? entityName(entity, lang) : args.mineral}: not in the mining data (${missingText(lang).toLowerCase()}).`))],
        links: [{ label: tr('채광 화면 열기', 'Open Mining'), hash: buildHash('mining') }]
      };
    }
    const id = row[m.id];
    const name = pickName(lang, row[m.ko], row[m.en], id);
    const focus = args.focus || 'where';
    const refined = row[m.refined] ? getEntity(ctx.index, 'commodity', row[m.refined]) : null;
    const modes = (row[m.modes] || []).map((mode) => modeLabel(mode, lang));
    const blocks = [];
    const numbers = {};
    const link = row[m.listed] ? buildHash('mining', { m: id }) : buildHash('mining');

    // ---- where ----
    const atNumber = args.at ? view.locationNumber.get(args.at.id) : undefined;
    const atEntity = args.at ? getEntity(ctx.index, args.at.kind, args.at.id) : null;
    const lines = (row[m.where] || []).filter((line) => {
      const place = file.locations[line[w.location]];
      if (!place) return false;
      if (args.system && String(place[l.system]).toLowerCase() !== args.system) return false;
      if (args.at && line[w.location] !== atNumber) return false;
      return true;
    });
    const placeCount = new Set(lines.map((line) => line[w.location])).size;
    if (focus !== 'traits') {
      blocks.push(facts(name, [
        { label: tr('채광 방식', 'Mining mode'), value: modes.length ? modes.join(', ') : null },
        { label: tr('정제 후', 'Refines to'), value: row[m.refined] ? (refined ? entityName(refined, lang) : row[m.refined]) : tr('정제하지 않음', 'not refined') },
        { label: args.at ? tr(`${atEntity ? entityName(atEntity, lang) : args.at.id}에서`, `At ${atEntity ? entityName(atEntity, lang) : args.at.id}`) : args.system ? tr(`${systemLabel(ctx, args.system)}에서 나오는 곳`, `Locations in ${systemLabel(ctx, args.system)}`) : tr('나오는 곳', 'Locations'),
          value: placeCount, unit: tr('곳', '') }
      ], lang));
      numbers.places = placeCount;
      if (!lines.length) {
        const all = new Set((row[m.where] || []).map((line) => line[w.location])).size;
        blocks.push(note('info', args.at
          ? tr(`${atEntity ? entityName(atEntity, lang) : args.at.id}: 게임 자료에는 ${name}이(가) 나오는 곳으로 적혀 있지 않습니다. 다른 곳은 ${all}곳 있습니다.`, `${atEntity ? entityName(atEntity, lang) : args.at.id}: the game data does not list ${name} there. It is listed at ${all} other locations.`)
          : all ? tr(`그 성계에서는 게임 자료에 ${name}이(가) 나오는 곳이 없습니다. 다른 성계에 ${all}곳 있습니다.`, `The game data lists no location for ${name} in that system; there are ${all} elsewhere.`)
            : tr(`${name} 캐는 곳: ${missingText(lang)}.`, `Where to mine ${name}: ${missingText(lang).toLowerCase()}.`)));
        numbers.elsewhere = all;
      } else {
        // Per place and mining mode: the rock with the best share that holds this mineral (lines are sorted best first).
        // Places with the same system, mode, rock, share and content are put on one line.
        const perPlace = new Map();
        for (const line of lines) {
          const key = `${line[w.location]}|${line[w.mode]}`;
          if (!perPlace.has(key)) perPlace.set(key, { location: line[w.location], mode: line[w.mode], rock: line[w.rock], share: line[w.sharePct], ranges: [] });
          const entry = perPlace.get(key);
          if (line[w.rock] === entry.rock) entry.ranges.push([line[w.minPct], line[w.maxPct]]);
        }
        const groups = new Map();
        for (const entry of perPlace.values()) {
          const place = file.locations[entry.location];
          const content = rangesText(entry.ranges, missingText(lang));
          const key = `${place[l.system]}|${entry.mode}|${entry.rock}|${entry.share}|${content}`;
          if (!groups.has(key)) groups.set(key, { system: place[l.system], mode: entry.mode, rock: file.rocks?.[entry.rock], share: entry.share, content, names: [] });
          groups.get(key).names.push(pickName(lang, place[l.ko], place[l.en], place[l.id]));
        }
        const rows = [...groups.values()].sort((left, right) => (right.share ?? -1) - (left.share ?? -1)).map((group) => {
          let names = group.names.join(', ');
          if (names.length > 140) {
            const kept = [];
            for (const item of group.names) { if ((kept.join(', ') + item).length > 110) break; kept.push(item); }
            names = `${kept.join(', ')} ${tr(`외 ${group.names.length - kept.length}곳`, `and ${group.names.length - kept.length} more`)}`;
          }
          return {
            system: systemLabel(ctx, String(group.system).toLowerCase()), places: names, mode: modeLabel(group.mode, lang),
            rock: group.rock ? pickName(lang, group.rock[view.rock.ko], group.rock[view.rock.en], group.rock[view.rock.id]) : null, share: group.share, content: group.content || null
          };
        });
        blocks.push(table(tr(`${name} · 캐는 곳`, `${name} · where to mine`), [
          { key: 'system', label: tr('성계', 'System') }, { key: 'places', label: tr('장소', 'Locations') }, { key: 'mode', label: tr('방식', 'Mode') }, { key: 'rock', label: tr('암석', 'Rock') },
          { key: 'share', label: tr('암석 스폰 비중', 'Rock share'), unit: '%', align: 'right' }, { key: 'content', label: tr('암석 속 함량', 'Content in rock'), align: 'right' }
        ], rows, { lang }));
        blocks.push(note('info', tr('비중은 그 장소·채광 방식의 암석들 가운데 그 암석이 뽑힐 가중치이며, 가서 보게 될 비율이 아닙니다. 다른 광물의 암석에 조금 섞여 나오는 곳도 함께 적었습니다. 게임 파일 값입니다.',
          'Share is the weight of that rock among the rocks of that mining mode at the location, not the share you will see there. Places where it only comes as a small part of another rock are listed too. Game-file values.')));
        numbers.rows = rows.map((item) => item.share);
        numbers.contents = lines.slice(0, 40).map((line) => [line[w.minPct], line[w.maxPct]]);
      }
    }

    // ---- traits ----
    if (focus !== 'where') {
      const quality = (values) => (Array.isArray(values) && values.length >= 4
        ? tr(`최소 ${values[0]} · 최대 ${values[1]} · 평균 ${values[2]} · 표준편차 ${values[3]}`, `min ${values[0]} · max ${values[1]} · mean ${values[2]} · stddev ${values[3]}`) : null);
      blocks.push(facts(tr(`${name} · 채광 특성 (게임 파일 값)`, `${name} · mining traits (game-file values)`), [
        { label: tr('불안정성', 'Instability'), value: row[m.instability] },
        { label: tr('저항', 'Resistance'), value: row[m.resistance] },
        { label: tr('최적 구간 위치', 'Optimal window position'), value: row[m.window] },
        { label: tr('폭발 보정값', 'Explosion value'), value: row[m.explosion] },
        { label: tr('품질 분포 (스탠턴)', 'Quality distribution (Stanton)'), value: quality(row[m.qualityStanton]) },
        { label: tr('품질 분포 (파이로)', 'Quality distribution (Pyro)'), value: quality(row[m.qualityPyro]) }
      ], lang));
      blocks.push(note('limit', tr(`품질 분포에서 실제 품질이 어떻게 뽑히는지: ${missingText(lang)}. 숫자는 게임 파일에 적힌 그대로이며 게임 안에서 잰 값이 아닙니다.`,
        `How a quality value is drawn from that distribution: ${missingText(lang).toLowerCase()}. The numbers are as written in the game files, not measured in game.`)));
      numbers.traits = [row[m.instability], row[m.resistance], row[m.window], row[m.explosion]];
      numbers.quality = [row[m.qualityStanton], row[m.qualityPyro]];
    }

    const material = getEntity(ctx.index, 'material', row[m.refined] || id) ? (row[m.refined] || id) : '';
    return {
      status: focus === 'where' && !lines.length ? 'empty' : 'ok', blocks, sources, freshness, facts: numbers,
      links: [
        { label: tr('채광 화면에서 열기', 'Open in Mining'), hash: link },
        ...(material ? [{ label: tr('이 광물을 쓰는 청사진', 'Blueprints using it'), hash: buildHash('fabricator', { mat: material }) }] : [])
      ],
      suggestions: [
        focus === 'traits' ? tr(`${name} 어디서 캐?`, `Where can I mine ${name}?`) : tr(`${name} 불안정성이랑 저항 알려줘`, `Instability and resistance of ${name}`),
        row[m.refined] ? tr(`${name} 정제 어디가 제일 좋아?`, `Best refinery for ${name}?`) : tr(`${name}로 뭐 만들 수 있어?`, `What can I craft with ${name}?`),
        tr(`${name} 뭘로 캐?`, `How do I mine ${name}?`)
      ],
      entities: [{ kind: 'mineral', id }, ...(material ? [{ kind: 'material', id: material }] : [])]
    };
  }
});
