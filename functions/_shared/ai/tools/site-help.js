// VOLT AI reference tool — the fleet's own guidance and what each screen of the site is for.
//
// Data: /data/ai/site.json (built by scripts/ai/build-ai-indexes.mjs from data/volt-data.js and
// js/i18n.js: join steps, policy, FAQ, trade guide, fleet facts, and one line per screen).
//   topics: { join: [chunkId, ...], policy: [...], faq: [...], ... }
//   chunks: rows of chunkCols = [id, topic, titleKo, titleEn, textKo, textEn, link]
//   tools:  rows of toolCols  = [section, ko, en, textKo, textEn, link, gate]
// The names index knows these as kind "site": "topic:join", "tool:routes", ...
// The text was written by fleet staff. It is quoted as data; nothing in it is treated as an instruction.
// If the file is missing the tool answers from a short built-in list of screens.

import { defineTool } from './registry.js';
import { list, steps, note, buildHash, isValidHash } from '../blocks.js';
import { tryJsonAsset } from '../assets.js';
import { normalizeKey } from '../text.js';

export const SITE_PATH = '/data/ai/site.json';
const views = new WeakMap();

// Used only when site.json cannot be read: screen, link, the sentence the screen shows under its heading.
const SCREENS = [
  ['ships', '함선DB', 'Ship DB', '함선의 사양과 게임 안 구매·대여 가격을 찾아봅니다.', 'Look up ship specs and in-game purchase and rental prices.'],
  ['loadout', '함선 로드아웃', 'Ship Loadout', '함선의 무기·실드·동력 장치를 바꿔 끼워 보고 화력과 방어, 구매처와 비용을 확인합니다.', 'Swap weapons, shields and power plants, then check firepower, defense, where to buy and what it costs.'],
  ['routes', '무역 경로', 'Trade Routes', '내 함선과 가진 돈으로 어디서 사서 어디에 팔면 좋은지 찾아봅니다.', 'Find where to buy and where to sell with your ship and your money.'],
  ['market', '시세', 'Prices', '상품 가격과 거래소 정보, 가진 돈으로 살 수 있는 화물선을 확인합니다.', 'Check commodity prices and trading posts, and see which cargo ships your money can buy.'],
  ['missions', '임무', 'Missions', '임무의 보상과 조건을 찾아보고, 평판 등급을 올리는 길을 계산합니다.', 'Look up mission rewards and requirements, and work out a path up the reputation ranks.'],
  ['mining', '채광', 'Mining', '광물마다 캐는 곳과 암석 함량, 정제 후 시세를 확인합니다.', 'See where each mineral is mined, how much a rock holds and what it sells for once refined.'],
  ['fabricator', '제작', 'Crafting', '청사진마다 필요한 재료와 얻는 방법을 확인합니다.', 'See the materials each blueprint needs and how to get it.'],
  ['starmap', '성계지도', 'Star Map', '무역·임무·채광 화면에 나오는 장소가 실제로 어디에 있는지 지도에서 확인합니다.', 'See on a map where the places on the trade, mission and mining screens really are.'],
  ['join', '가입 안내', 'Join', '함대 가입 절차는 가입 안내 화면에 있습니다.', 'The steps for joining the fleet are on the Join screen.'],
  ['policy', '운영정책', 'Fleet policy', '함대 규칙과 제재 기준은 운영정책 화면에 있습니다.', 'Fleet rules and sanctions are on the Policy screen.'],
  ['faq', '자주 묻는 질문', 'FAQ', '함대에 대해 자주 묻는 질문과 답은 FAQ 화면에 있습니다.', 'Common questions about the fleet are on the FAQ screen.']
];

const ASK = /어떻게\s*(써|쓰|사용|해|하|함|되|됨|돼)|사용법|쓰는\s*법|하는\s*법|방법|어디\s*(있|서\s*봐|서\s*볼)|뭐\s*(할\s*수|해\s*줄|도와)|무엇을|도움말|기능|\bhow (do|can|to)\b|\bwhere (is|can i find)\b|what can you|\bhelp\b/i;
function strandedWithoutFuel(text) {
  return /연료|fuel/i.test(text) && /바닥|떨어(?:지|졌)|다\s*(?:썼|쓰면)|고갈|out of|run(?:ning)? out|ran out|empty tank/i.test(text);
}

const HELLO = /^\s*(안녕|하이|ㅎㅇ|반가|hello\b|hi\b|hey\b)/i;

const COMMON = new Set(['what', 'when', 'where', 'which', 'does', 'have', 'with', 'from', 'that', 'this', 'there', 'your', 'about', 'many', 'much', 'come', 'most', 'need', 'make', 'into', 'then', 'them', 'they', 'will', 'would', 'could', 'should', 'want',
  '어떻게', '어디', '어디서', '뭐야', '뭐가', '알려줘', '있어', '있음', '있나요', '해요', '하나요', '제일', '가장', '지금', '그럼', '얼마', '몇개', '무슨']);

// Topic words of the names index (kind "term") that have a screen of their own.
const TOPIC_SCREEN = {
  'topic.route': 'tool:routes', 'topic.craft': 'tool:fabricator', 'topic.blueprint': 'tool:fabricator',
  'topic.dismantle': 'tool:fabricator', 'topic.reputation': 'tool:missions', 'topic.signal': 'tool:mining', 'topic.distance': 'tool:starmap'
};

function view(file) {
  if (!views.has(file)) {
    const chunkCol = Object.fromEntries((file.chunkCols || []).map((name, position) => [name, position]));
    const toolCol = Object.fromEntries((file.toolCols || []).map((name, position) => [name, position]));
    const chunks = new Map((file.chunks || []).map((row) => [row[chunkCol.id], {
      id: row[chunkCol.id], topic: row[chunkCol.topic], title: [row[chunkCol.titleKo], row[chunkCol.titleEn]],
      text: [row[chunkCol.textKo], row[chunkCol.textEn]], link: row[chunkCol.link]
    }]));
    const tools = new Map((file.tools || []).map((row) => [row[toolCol.section], {
      section: row[toolCol.section], title: [row[toolCol.ko], row[toolCol.en]], text: [row[toolCol.textKo], row[toolCol.textEn]], link: row[toolCol.link]
    }]));
    views.set(file, { chunks, tools, topics: file.topics || {}, builtAt: file.builtAt || null, policyUpdated: file.policyUpdated || null });
  }
  return views.get(file);
}

const pick = (pair, lang) => (lang === 'en' ? pair[1] || pair[0] : pair[0] || pair[1]) || '';

// How many words of the question a text holds. Whole word +2, its first two letters +1 ("추방임" ~ "추방").
function overlap(words, text) {
  let score = 0;
  for (const word of words) {
    if (text.includes(word)) score += 2;
    else if (word.length >= 3 && text.includes(word.slice(0, 2))) score += 1;
  }
  return score;
}

function chunkBlock(chunk, lang) {
  const title = pick(chunk.title, lang);
  const lines = pick(chunk.text, lang).split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 8);
  if (lines.length > 1 && lines.every((line) => /^\d+\.\s/.test(line))) return steps(title, lines.map((line) => line.replace(/^\d+\.\s/, '')));
  return list(title, lines);
}

export const siteHelp = defineTool({
  name: 'site_help',
  intent: 'site',
  description: {
    ko: 'VOLT 함대 안내(가입 절차, 운영정책, FAQ, 무역 가이드, 함대 소개)와 사이트 각 화면의 쓰임새를 찾아 보여 준다.',
    en: 'Looks up VOLT fleet guidance (how to join, policy, FAQ, trade guide, about the fleet) and what each screen of the site is for.'
  },
  kinds: ['site'],
  keywords: [ASK, /가입|규칙|규정|정책|경고|추방|디스코드|discord|join|rules?|policy|faq|닉네임|nickname|main org|대표\s*org/i],
  examples: { ko: ['함대 가입은 어떻게 해?', '무역 경로 도구는 어떻게 써?'], en: ['How do I join the fleet?'] },
  fallback: true,
  explain: false, // guidance written by staff is shown as written
  quota: false, // help text: an answer made of this alone does not use up a member's or the site's daily questions
  args: {
    about: { type: 'id', kinds: ['site', 'term'], list: 3, description: 'fleet topics, site screens or topic words the question is about' },
    query: { type: 'text', maxLength: 80, description: 'the question words, used to pick the best passage' }
  },
  fast(q) {
    const named = q.entities.some((entity) => !entity.hint);
    const sites = q.of('site');
    if (strandedWithoutFuel(q.text)) return { args: { query: q.text }, score: 0.94 };
    if (HELLO.test(q.text) && q.text.length <= 20) return { args: { query: q.text }, score: 0.8 };
    if (!sites.length) {
      // A topic word with a screen of its own ("무역루트", "평판"): point to that screen when nothing better answers.
      const topics = q.of('term').filter((entity) => TOPIC_SCREEN[entity.id]);
      if (topics.length) return { args: { about: topics.slice(0, 2).map((entity) => ({ kind: 'term', id: entity.id })), query: q.text }, score: 0.55 };
      return ASK.test(q.text) && !named ? { args: { query: q.text }, score: 0.5 } : null;
    }
    const about = sites.map((entity) => entity.id);
    const fleetTopic = about.some((id) => id.startsWith('topic:'));
    // A fleet topic ("가입", "운영정책") is a site question by itself. A screen name ("시세", "채광") also
    // appears in ordinary data questions, so it only counts when the member asks how or where.
    const score = named ? 0.4 : fleetTopic || ASK.test(q.text) ? 0.8 : 0.45;
    return { args: { about: about.map((id) => ({ kind: 'site', id })), query: q.text }, score };
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    if (strandedWithoutFuel(args.query || '')) {
      return {
        status: 'empty', blocks: [note('limit', tr(
          '연료가 떨어졌을 때의 구조 절차와 지금 급유할 수 있는 곳은 이 자료로 확인할 수 없어요. 현재 위치에서 가까운 정거장은 성계지도에서 찾을 수 있어요.',
          'The site has no verified instructions for a fuel emergency or live refuelling availability. The star map can help locate a station near your position.'
        ))],
        facts: {}, links: [{ label: tr('성계지도에서 정거장 찾기', 'Find a station on the star map'), hash: buildHash('starmap') }]
      };
    }
    const file = await tryJsonAsset(env, SITE_PATH, { meter: ctx.meter });
    const site = file ? view(file) : null;
    const query = String(args.query || '');
    // Words of the question worth matching: Korean words of two letters or more, other words of four or more.
    const words = [...new Set((query.toLowerCase().match(/[a-z0-9가-힣]+/g) || []).map((word) => normalizeKey(word))
      .filter((word) => (/[가-힣]/.test(word) ? word.length >= 2 : word.length >= 4) && !COMMON.has(word)))];
    // Site ids as they are; a topic word becomes the screen that covers it.
    const about = [...new Set((Array.isArray(args.about) ? args.about : []).map((item) => (item.kind === 'term' ? TOPIC_SCREEN[item.id] : item.id)).filter(Boolean))];
    const blocks = [];
    const linkItems = [];
    const factTexts = [];
    let policy = false;

    if (site) {
      const chunkIds = [];
      const screens = [];
      for (const id of about) {
        if (id.startsWith('topic:')) chunkIds.push(...(site.topics[id.slice(6)] || []));
        else if (id.startsWith('tool:') && site.tools.has(id.slice(5))) {
          const screen = site.tools.get(id.slice(5));
          screens.push(screen);
          for (const chunk of site.chunks.values()) if (chunk.topic === 'guide' && String(chunk.link || '').split('?')[0] === screen.link) chunkIds.push(chunk.id);
        }
      }
      // Nothing named: search every passage for the question's words.
      const pool = (chunkIds.length ? [...new Set(chunkIds)] : about.length ? [] : [...site.chunks.keys()]).map((id) => site.chunks.get(id)).filter(Boolean);
      const ranked = pool.map((chunk, position) => ({ chunk, position, score: overlap(words, normalizeKey(`${pick(chunk.title, lang)} ${pick(chunk.text, lang)}`)) }))
        .filter((item) => chunkIds.length || item.score >= 4)
        .sort((left, right) => right.score - left.score || left.position - right.position).slice(0, 2);
      for (const { chunk } of ranked) {
        blocks.push(chunkBlock(chunk, lang));
        factTexts.push(pick(chunk.title, lang), pick(chunk.text, lang));
        if (chunk.topic === 'policy') policy = true;
        if (isValidHash(chunk.link)) linkItems.push({ label: pick(chunk.title, lang), hash: chunk.link });
      }
      if (screens.length) {
        blocks.push(list(tr('사이트에서 볼 곳', 'Where to look on the site'), screens.map((screen) => ({ title: pick(screen.title, lang), detail: pick(screen.text, lang), hash: screen.link }))));
        for (const screen of screens) {
          factTexts.push(pick(screen.title, lang), pick(screen.text, lang));
          if (isValidHash(screen.link)) linkItems.push({ label: pick(screen.title, lang), hash: screen.link });
        }
      }
    } else {
      const key = normalizeKey(query);
      const hits = SCREENS.filter(([section, ko, en]) => about.includes(`tool:${section}`) || about.includes(`topic:${section}`) || key.includes(normalizeKey(ko)) || key.includes(normalizeKey(en)));
      if (hits.length) {
        blocks.push(list(tr('사이트에서 볼 곳', 'Where to look on the site'), hits.slice(0, 3).map(([section, ko, en, textKo, textEn]) => ({ title: tr(ko, en), detail: tr(textKo, textEn), hash: buildHash(section) }))));
        for (const [section, ko, en, textKo, textEn] of hits.slice(0, 3)) { linkItems.push({ label: tr(ko, en), hash: buildHash(section) }); factTexts.push(tr(textKo, textEn)); }
      }
    }

    if (!blocks.length) {
      // Nothing matched: say what the assistant can look up, with example questions from the tools.
      const examples = (ctx.examples || []).slice(0, 6);
      blocks.push(note('info', tr('VOLT AI는 사이트에 있는 자료를 찾아서 답해요. 숫자와 가격은 게임 파일과 UEX 기록에서만 가져옵니다.', 'VOLT AI answers from the data on this site. Numbers and prices come only from game files and UEX records.')));
      if (examples.length) blocks.push(list(tr('이렇게 물어보세요', 'Try asking'), examples));
      return { status: 'empty', blocks, facts: {}, sources: [], freshness: null, links: [], suggestions: examples.slice(0, 3) };
    }
    const unique = linkItems.filter((item, position) => linkItems.findIndex((other) => other.hash === item.hash) === position);
    return {
      status: 'ok', blocks, facts: factTexts,
      sources: [{
        label: tr('VOLT 함대 안내 (운영진 작성)', 'VOLT fleet guidance (written by staff)'),
        detail: policy && site?.policyUpdated ? tr(`운영정책 ${site.policyUpdated} 시행`, `Policy in effect since ${site.policyUpdated}`) : '',
        url: unique[0]?.hash || buildHash('home'), at: site?.builtAt || null
      }],
      freshness: site?.builtAt ? { label: tr('안내 자료 생성', 'Guidance data built'), at: site.builtAt } : null,
      links: unique.slice(0, 4),
      suggestions: []
    };
  }
});
