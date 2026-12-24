// VOLT AI — one question, start to finish. A bounded pipeline, not an agent loop.
//
//   0. refuse what must be refused (fixed text), answer thanks / greetings with one fixed line, or
//      review a selection handed over from another screen
//   1. resolve names against the names index; read the conversation state (ids only)
//   2. fast-path rules pick the lookups; if none is sure and a model is available, ONE "plan" call
//   3. run at most 3 lookups in-process, with checked arguments and per-tool access gates
//   4. build the answer as blocks from the results; attach sources, data age, links, suggestions
//   5. optionally ONE "explain" call; its text is shown only if it passes every check in explain.js
//
// When nothing can be looked up the answer is still specific: a name the data does not hold gets
// "not in the site data", a plainly unrelated subject gets a one-line redirect, a recognised name
// gets its own card, and only the rest gets the guide with examples that fit the question's words.
//
// Hard caps per answer: 2 model calls (3 provider invocations when the larger model fails once),
// 3 tools. With no model the same path still answers with blocks.
// No message text is stored or logged anywhere in this file.

import { findGone, loadIndex, resolve } from './resolver.js';
import { readState, createState } from './state.js';
import { detectRefusal, detectSmallTalk, looksOffTopic, refusalAnswer } from './safety.js';
import { buildQuery, fastCandidates, shortlistTools, topicTools, buildPlanPrompt, parsePlan, candidateIds, hydratePrevious, FAST_DIRECT, FAST_FALLBACK, MAX_CALLS } from './planner.js';
import { buildExplainPrompt, collectAllowed, validateProse } from './explain.js';
import { callModel } from './provider.js';
import { gateAllows, normalizeResult, gatedResult, failedResult, validateArgs, memoryArgs } from './tools/registry.js';
import { blocksToText, buildHash, links, listedCounts, note, sanitizeBlocks } from './blocks.js';
import { normalizeKey } from './text.js';
import { wantsLoadoutReview } from '../ai-loadout.js';
import { wantsJourneyReview } from '../ai-journey.js';
import { isCompareAlias } from './tools/compare-combat.js';

const TOTAL_MODEL_WINDOW_MS = 22000; // the page gives up after 30 s
const MAX_BLOCKS = 12;

// True when what was typed is plainly part of the official name ("c2" in "C2 Hercules").
function looksLike(typed, entity) {
  const key = normalizeKey(typed);
  return !key || normalizeKey(entity.ko).includes(key) || normalizeKey(entity.en).includes(key) || normalizeKey(entity.id).includes(key);
}

function unique(items, key) {
  const seen = new Set();
  return items.filter((item) => { const id = key(item); if (seen.has(id)) return false; seen.add(id); return true; });
}

function toolExamples(tools, lang) {
  const out = [];
  for (const tool of tools) for (const example of (lang === 'en' ? tool.examples?.en : tool.examples?.ko) || []) out.push(example);
  return unique(out, (item) => item);
}

// When the browser sent no usable state token: rebuild the previous turn from the last few user
// messages with the fast rules only (no model, no lookups run).
function replayHistory(index, tools, history, lang) {
  let previous = null;
  for (const text of history) {
    if (detectRefusal(text)) continue;
    const resolved = resolve(index, text, { lang });
    const q = buildQuery({ message: text, lang, resolved, previous });
    const fast = fastCandidates(tools, q, index);
    const entities = resolved.entities.filter((entity) => !entity.hint).slice(0, 8);
    if (fast[0] && fast[0].score >= FAST_FALLBACK) previous = { entities: entities.length ? entities : previous?.entities || [], calls: [{ tool: fast[0].tool, args: fast[0].args }] };
    else if (entities.length) previous = { entities, calls: previous?.calls || [] };
  }
  return previous;
}

function pickFast(fast) {
  const top = fast[0].score;
  return unique(fast.filter((item) => item.score === top), (item) => `${item.tool}:${JSON.stringify(item.args)}`).slice(0, MAX_CALLS).map((item) => ({ tool: item.tool, args: item.args }));
}

// ---- questions a fast rule should not answer by itself ---------------------------------------------

const PARTNER_IGNORE = /^(나|저|너|우리|친구|친구들|혼자|둘|셋|같이|함대원|동료|길드원|사람|형|누나|애들|friends?|me|you|us)$/i;
const COMPARABLE = new Set(['ship', 'part', 'weapon', 'armor', 'attachment', 'commodity', 'mineral', 'place', 'system', 'blueprint']);

// "몰이랑 프로스펙터 차이": a word tied to a recognised name by 이랑/랑/하고/vs that is itself not a
// known name. The answer would silently be about one of the two things only.
function unresolvedPartner(q) {
  const spans = q.entities.map((entity) => [entity.from, entity.to, entity]);
  const inside = (from, to) => spans.some(([start, end]) => from < end && to > start);
  const startsName = (position) => spans.some(([start, , entity]) => !entity.hint && COMPARABLE.has(entity.kind) && Math.abs(start - position) <= 1);
  const endsName = (position) => spans.some(([, end, entity]) => !entity.hint && COMPARABLE.has(entity.kind) && Math.abs(end - position) <= 1);
  const text = q.lower;
  for (const match of text.matchAll(/([a-z0-9가-힣-]{1,24}?)(이랑|랑|하고)\s+/g)) {
    const from = match.index;
    const to = from + match[1].length;
    if (inside(from, to) || PARTNER_IGNORE.test(match[1]) || isCompareAlias(match[1])) continue;
    if (startsName(match.index + match[0].length)) return match[1];
  }
  for (const match of text.matchAll(/(\S+)\s+(vs\.?|versus)\s+(\S+)/g)) {
    const leftFrom = match.index;
    const leftTo = leftFrom + match[1].length;
    const rightFrom = match.index + match[0].length - match[3].length;
    const rightTo = match.index + match[0].length;
    if (!inside(leftFrom, leftTo) && inside(rightFrom, rightTo)) { if (isCompareAlias(match[1])) continue; return match[1]; }
    if (inside(leftFrom, leftTo) && !inside(rightFrom, rightTo) && endsName(leftTo)) { if (isCompareAlias(match[3])) continue; return match[3]; }
  }
  return null;
}

// "A 알려주고 B도", "A 그리고 B": two questions in one message.
const TWO_PART = /그리고|알려주고|하고\s+또|이고\s+또|,\s*또\s|및\s|\band (also|then|what|where|how|which)\b|\bas well as\b|\bplus\b/i;

// ---- nothing to look up ----------------------------------------------------------------------------

// The question asks for facts about a named thing (specs, price, whether it is out) but no name in it is known.
const ASKS_ABOUT_A_NAME = /제원|스펙|사양|성능|\bspecs?\b|\bstats?\b|flyable|탈\s*수\s*있|출시|나왔|나오는|나올|\breleased?\b|신규\s*(함선|배|기체)|새\s*(함선|배|기체)|new ships?|다음\s*패치|next patch|콘셉트|컨셉|concept|어디서\s*(사|삼|살|팔)|where (can|do) i (buy|get)|얼마야|얼마임|how much is/i;

// The lookup that shows "what this is" for a recognised name when no rule knew what was asked about it.
const KIND_CARD = {
  ship: ['find_ship', 'ship'], commodity: ['commodity_price', 'commodity'], mineral: ['mineral_where', 'mineral'], place: ['place_info', 'place'],
  system: ['place_info', 'place'], part: ['part_info', 'parts'], weapon: ['gear_item', 'items'], armor: ['gear_item', 'items'], attachment: ['gear_item', 'items'],
  blueprint: ['blueprint_info', 'item'], faction: ['find_missions', 'faction'], material: ['material_uses', 'material'], rank: ['reputation_ranks', 'rank'],
  scope: ['reputation_ranks', 'scope'], region: ['mining_location', 'location'], site: ['site_help', 'about']
};

function cardCall(entity, tools, index) {
  const [name, key] = KIND_CARD[entity.kind] || [];
  const tool = tools.find((item) => item.name === name);
  if (!tool) return null;
  const value = { kind: entity.kind, id: entity.id };
  const checked = validateArgs(tool, { [key]: tool.args[key]?.list ? [value] : value }, index);
  return checked.ok ? { tool: tool.name, args: checked.args } : null;
}

async function runTool(tool, call, shared) {
  const { env, request, session, lang } = shared;
  if (!gateAllows(tool, env, session)) return gatedResult(tool, lang);
  try {
    return normalizeResult(tool, await tool.run(env, request, call.args, shared.ctx), lang);
  } catch (caught) {
    console.error('VOLT AI tool failed', tool.name, caught?.message || caught); // tool name and error only, never the question
    return failedResult(tool, lang);
  }
}

function assemble(results, lang) {
  const blocks = [];
  for (const result of results) for (const block of result.blocks) if (blocks.length < MAX_BLOCKS) blocks.push(block);
  const answer = results.map((result) => result.answer || blocksToText(result.blocks, { lang })).filter(Boolean).join('\n\n');
  const sources = unique(results.flatMap((result) => result.sources), (source) => `${source.label}|${source.detail || ''}`).slice(0, 6);
  const freshness = results.map((result) => result.freshness).find(Boolean) || null;
  const links = unique(results.flatMap((result) => result.links), (item) => item.hash).slice(0, 4);
  const suggestions = unique(results.flatMap((result) => result.suggestions), (item) => item).slice(0, 3);
  const review = results.find((result) => result.review);
  // The ShipDB comparison window: which ships to open it with, and the variants to choose from first.
  const compared = results.find((result) => result.compareIds);
  return {
    blocks, answer, sources, freshness, links, suggestions,
    ...(review ? { review: review.review, actions: review.actions } : {}),
    ...(compared ? { compareIds: compared.compareIds, ...(compared.compareChoices ? { compareChoices: compared.compareChoices } : {}) } : {})
  };
}

// Thrown when the caller's admit() turned the question away (a daily limit). Nothing was looked up.
export class AdmissionDenied extends Error {
  constructor(denied) { super('VOLT AI admission denied'); this.name = 'AdmissionDenied'; this.denied = denied; }
}

// input: { env, request, session, config, registry, budget, message, lang, history, stateToken,
//          selectedContext, waitUntil, admit }
// admit(): optional. Called once, right before the first real work (a lookup or a model call), so the
//   caller can count the question against the daily limits there. It returns null to go on, or a
//   reason to stop (the pipeline then throws AdmissionDenied). Answers that need neither a lookup
//   nor a model (fixed refusals, greetings, the general guide, "not in the data") never call it:
//   they use no quota, as in the first assistant. meta.admitted says which kind an answer was.
// emit(event, data): optional progress for the streaming response ('status', 'blocks').
// Returns { body, meta: { intent, outcome, tools, mode } }; the caller adds request-usage numbers.
export async function runPipeline(input, emit = () => {}) {
  const { env, request, session, config, registry, budget, message, lang, history = [], stateToken = null, selectedContext = null, waitUntil = () => {}, admit = null } = input;
  let admitted = false;
  const admitOnce = async () => {
    if (admitted) return;
    const denied = typeof admit === 'function' ? await admit() : null;
    if (denied) throw new AdmissionDenied(denied);
    admitted = true;
  };
  const started = Date.now();
  const meter = { parses: 0 };
  const model = { calls: 0, plan: null, explain: null };
  const answerCalls = { invocations: 0, primaryFailed: false }; // shared by the plan and explain calls (provider.js)

  const finish = async ({ intent, outcome, parts, prose = null, state, toolNames = [] }) => {
    const blocks = sanitizeBlocks(parts.blocks);
    const body = {
      ok: true, v: 2, intent,
      answer: parts.answer || blocksToText(blocks, { lang }),
      blocks, prose, aiNote: prose, mode: prose ? 'assisted' : 'data',
      suggestions: parts.suggestions || [], links: parts.links || [],
      sources: parts.sources || [], freshness: parts.freshness || null,
      state: state || null,
      ...(parts.review ? { review: parts.review, actions: parts.actions } : {}),
      ...(parts.compareIds ? { compareIds: parts.compareIds } : {}),
      ...(parts.compareChoices ? { compareChoices: parts.compareChoices } : {})
    };
    return {
      body,
      meta: { intent, outcome, tools: toolNames, mode: body.mode, admitted, parses: meter.parses, ms: Date.now() - started,
        model: { calls: model.calls, invocations: answerCalls.invocations, plan: model.plan, explain: model.explain, neurons: Math.round(budget.spent * 100) / 100 } }
    };
  };
  const fixed = (category) => {
    const answer = refusalAnswer(category, lang);
    return { blocks: answer.blocks, answer: answer.text, links: answer.links };
  };

  // 0a. Refusals: decided by code, answered with fixed text. The previous turn's memory is kept as it
  // came (a token that passes the checks is handed back unchanged; nothing new is signed here).
  const refused = detectRefusal(message);
  if (refused) {
    const kept = await readState(env, session.sub, stateToken);
    return finish({ intent: 'refusal', outcome: `refusal:${refusalAnswer(refused, lang).category}`, parts: fixed(refused), state: kept ? stateToken : null });
  }
  // 0b. Thanks, greetings, a bare "?": one friendly line, the memory stays.
  const smallTalk = selectedContext ? null : detectSmallTalk(message);
  if (smallTalk) {
    const kept = await readState(env, session.sub, stateToken);
    return finish({ intent: 'help', outcome: `smalltalk:${smallTalk}`, parts: fixed(smallTalk), state: kept ? stateToken : null });
  }

  const tools = registry.available(env, session);
  const shared = { env, request, session, lang, ctx: null };
  const baseCtx = { lang, session, meter, selectedContext, waitUntil, config, now: started, context: { request, env, waitUntil } };

  // 0c. A selection handed over from another screen, when the question is about it (as before).
  const contextTool = selectedContext?.kind === 'journey' && wantsJourneyReview(message) ? registry.get('review_journey')
    : selectedContext && selectedContext.kind !== 'journey' && wantsLoadoutReview(message) ? registry.get('review_loadout') : null;
  if (contextTool) {
    await admitOnce();
    shared.ctx = { ...baseCtx, index: null, previous: null };
    const result = normalizeResult(contextTool, await contextTool.run(env, request, {}, shared.ctx), lang);
    const parts = assemble([result], lang);
    if (!parts.answer) parts.answer = lang === 'en' ? 'The data source is unavailable. Please try again later.' : '지금은 해당 데이터 원본에 연결할 수 없어 최신 정보를 안내할 수 없습니다. 잠시 후 다시 시도해 주세요.';
    return finish({ intent: contextTool.intent, outcome: 'review', parts, state: null, toolNames: [contextTool.name] });
  }

  // 1. Names and memory.
  emit('status', { step: 'lookup' });
  const index = await loadIndex(env, meter);
  let previous = hydratePrevious(index, registry, await readState(env, session.sub, stateToken), lang);
  const planTools = tools.filter((tool) => tool.planner !== false);
  if (!previous && history.length) previous = replayHistory(index, planTools, history, lang);
  // A catalog ship that left the game files (names.json `gone`): one fixed line. Its name would otherwise be read as the base model
  // ("발리스타 스노우블라인드" -> Ballista) and answered with that ship's numbers.
  const gone = findGone(index, message);
  if (gone) {
    const text = lang === 'en'
      ? `${gone.name} is not in the game files${gone.since ? ` since build ${gone.since}` : ''}, so there are no game values to answer with. Numbers from an older build are not used.`
      : `${gone.name}은(는) ${gone.since ? `빌드 ${gone.since}부터 ` : ''}게임 자료에 없는 함선이라, 게임에서 읽은 수치로 답할 수 없어요. 이전 빌드의 값은 쓰지 않습니다.`;
    const linkItems = [{ label: lang === 'en' ? 'Open in Ship DB' : '함선DB에서 보기', hash: buildHash('ships', { ship: gone.id }) }];
    return finish({ intent: 'help', outcome: 'gone_entity', parts: { blocks: [note('info', text), links(linkItems)], answer: text, links: linkItems }, state: previous ? await createState(env, session.sub, { lang, entities: previous.entities, calls: previous.calls }) : null });
  }
  const resolved = resolve(index, message, { lang });
  const q = buildQuery({ message, lang, resolved, previous });
  const fastTools = index.origin === 'names.json' ? planTools : tools.filter(tool => tool.planner !== false || tool.name === 'market_info');
  const fast = fastCandidates(fastTools, q, index);
  const named = unique(resolved.entities.filter((entity) => !entity.hint), (entity) => `${entity.kind}:${entity.id}`);
  const topical = toolExamples(topicTools(planTools, message), lang);
  const examples = unique([...topical, ...toolExamples(planTools, lang)], (item) => item);
  // Other candidates for an ambiguous name ("글라디우스"), by kind, so a tool can offer them.
  const alternatives = {};
  for (const entity of resolved.entities) if (entity.alternatives.length && !alternatives[entity.kind]) alternatives[entity.kind] = entity.alternatives;
  shared.ctx = { ...baseCtx, index, previous, examples, alternatives };
  const keepState = async () => (previous ? createState(env, session.sub, { lang, entities: previous.entities, calls: previous.calls }) : null);

  // 2. Which lookups.
  let calls = [];
  let outcome = 'help';
  let offTopic = false;
  let unknown = false;
  // A fast rule that is sure of itself still goes to the planner when the question holds a second
  // part, or a name next to "이랑 / vs" that the rule could not read.
  const stray = fast[0] ? unresolvedPartner(q) : null;
  const doubtful = Boolean(stray) || (TWO_PART.test(message) && message.length > 14);
  const canPlan = config.generative && Boolean(env?.AI);
  if (fast[0] && fast[0].score >= FAST_DIRECT && !(doubtful && canPlan)) {
    calls = pickFast(fast);
    outcome = 'fast';
  } else {
    // The planner is asked only when a model call can really happen: a model is bound and today's
    // neuron budget still allows one (the same reading callModel makes, so no extra database read).
    // Otherwise the question goes on exactly as in data-only mode and is not counted here: the guide,
    // "not in the data" and the off-topic line stay free when the budget has run out.
    let planReady = canPlan;
    if (planReady) {
      await budget.load();
      planReady = budget.tier() !== 'none';
      if (!planReady) model.plan = 'budget';
    } else if (config.generative) model.plan = 'no-binding';
    const shortlist = planReady ? shortlistTools(planTools, q, fast) : [];
    if (shortlist.length) {
      const prompt = buildPlanPrompt({ tools: shortlist, q, history });
      await admitOnce(); // a model call is real work: it counts against the daily limits
      model.calls += 1;
      const reply = await callModel({ env, config, budget, system: prompt.system, user: prompt.user, maxTokens: 400, deadline: started + TOTAL_MODEL_WINDOW_MS, answer: answerCalls });
      model.plan = reply.ok ? reply.tier : reply.reason;
      if (reply.ok) {
        const plan = parsePlan(reply.text, { tools: shortlist, index, candidates: candidateIds(q) });
        if (plan.refuse === 'unsafe') {
          return finish({ intent: 'refusal', outcome: 'refusal:model', parts: fixed('unsafe'), state: await keepState() });
        }
        if (plan.refuse === 'offtopic') offTopic = true;
        else if (plan.refuse === 'unknown') unknown = true;
        else if (plan.calls.length) { calls = plan.calls; outcome = 'planned'; }
      }
    }
    // The model found nothing to run (or there is no model): the best rule answers if it is good enough.
    // A rule that matched outranks the model's "off-topic": members ask about the game in loose words.
    if (!calls.length && fast[0] && fast[0].score >= FAST_FALLBACK && !(unknown && !named.length)) {
      calls = pickFast(fast);
      outcome = fast[0].score >= FAST_DIRECT ? 'fast' : 'fallback';
      offTopic = false;
    }
  }

  // Nothing to look up.
  let cardNote = null;
  if (!calls.length) {
    // A subject that is plainly not the game or the fleet: one line.
    if (!named.length && (offTopic || looksOffTopic(message))) {
      return finish({ intent: 'help', outcome: 'offtopic', parts: { ...fixed('offtopic'), suggestions: toolExamples(planTools, lang).slice(0, 3) }, state: await keepState() });
    }
    // Facts asked about a name the data does not hold (a concept ship, unreleased content, a typo).
    if (!named.length && (unknown || ASKS_ABOUT_A_NAME.test(message))) {
      return finish({ intent: 'help', outcome: 'unknown_entity', parts: { ...fixed('unknown'), suggestions: examples.slice(0, 3) }, state: await keepState() });
    }
    // A known name but no rule for what was asked: show that thing rather than the general guide.
    const card = named.map((entity) => cardCall(entity, planTools, index)).find(Boolean);
    if (card) {
      calls = [card];
      outcome = 'entity';
      const subject = named[0].name;
      cardNote = note('info', lang === 'en'
        ? `I could not tell exactly what you want to know about ${subject}, so here is what the data holds on it. Ask in more detail and I will look again.`
        : `${subject}에 대해 무엇이 궁금한지 정확히 알아듣지 못해서, 먼저 기본 자료를 보여 드려요. 조금 더 자세히 물어봐 주시면 다시 찾아볼게요.`);
    }
  }
  if (!calls.length) {
    const help = registry.get('site_help');
    const result = help && gateAllows(help, env, session) ? await runTool(help, { args: {} }, shared) : null;
    const parts = result ? assemble([result], lang) : { ...fixed('offtopic'), suggestions: [] };
    parts.suggestions = unique([...(parts.suggestions || []), ...examples], (item) => item).slice(0, 3);
    return finish({ intent: 'help', outcome: 'help', parts, state: await keepState(), toolNames: result ? ['site_help'] : [] });
  }

  // 3. Run the lookups. Fixed site guidance alone (quota: false) is help, not a counted question.
  if (calls.some((call) => registry.get(call.tool)?.quota !== false)) await admitOnce();
  calls = calls.slice(0, MAX_CALLS);
  const results = await Promise.all(calls.map((call) => runTool(registry.get(call.tool), call, shared)));

  // 4. The answer.
  const parts = assemble(results, lang);
  const lead = [];
  if (cardNote) lead.push(cardNote);
  // Slang or a misspelling that was read as something else: say so, so a wrong guess is visible.
  const usedIds = JSON.stringify(calls.map((call) => call.args));
  const guesses = resolved.entities.filter((entity) => !entity.hint && usedIds.includes(JSON.stringify(entity.id)) && !looksLike(entity.text, entity));
  if (guesses.length) {
    const pairs = unique(guesses, (entity) => entity.id).slice(0, 2).map((entity) => `'${entity.text}' → ${entity.name}`).join(', ');
    lead.push(note('info', lang === 'en' ? `Read as: ${pairs}.` : `이렇게 알아들었어요: ${pairs}`));
  }
  // A name the rule could not read and no model was there to help: say that it was left out.
  if (stray && outcome !== 'planned') {
    lead.push(note('warning', lang === 'en' ? `I could not find '${stray}' in the data, so this answer leaves it out.` : `'${stray}'은(는) 자료에서 찾지 못해서 빼고 답했어요. 정식 이름으로 다시 물어봐 주세요.`));
  }
  parts.blocks = [...lead, ...parts.blocks].slice(0, MAX_BLOCKS);
  if (parts.suggestions.length < 2) parts.suggestions = unique([...parts.suggestions, ...examples], (item) => item).slice(0, 3);

  const first = registry.get(calls[0].tool);
  const remembered = unique([
    ...named,
    ...results.flatMap((result) => result.entities),
    ...(named.length ? [] : previous?.entities || [])
  ].map((entity) => ({ kind: entity.kind, id: entity.id })), (entity) => `${entity.kind}:${entity.id}`).slice(0, 8);
  // Free text never goes into the state token: only ids, enums, numbers.
  const state = await createState(env, session.sub, { lang, entities: remembered, calls: calls.map((call) => ({ tool: call.tool, args: memoryArgs(registry.get(call.tool), call.args) })) });
  const toolNames = calls.map((call) => call.tool);

  // 5. Optional explanation. Not for a guessed card, and not for tools whose result is free text
  // written by people (notices, events, guidance): that text is shown as it is.
  const explainable = results.filter((result, position) => result.status === 'ok' && result.blocks.length && registry.get(calls[position].tool).explain !== false);
  const wantsExplain = config.generative && config.explain !== 'off' && (config.explain === 'always' || outcome === 'planned')
    && outcome !== 'entity' && !stray && !parts.compareChoices && explainable.length > 0 && Date.now() - started < TOTAL_MODEL_WINDOW_MS - 3000;
  let prose = null;
  if (wantsExplain && admitted && budget.tier() !== 'none') { // never a model call for a question that was not counted
    emit('blocks', (await finish({ intent: first.intent, outcome, parts, state, toolNames })).body);
    const prompt = buildExplainPrompt({ question: message, results: explainable, lang });
    model.calls += 1;
    const reply = await callModel({ env, config, budget, system: prompt.system, user: prompt.user, maxTokens: 350, deadline: started + TOTAL_MODEL_WINDOW_MS, answer: answerCalls });
    if (reply.ok) {
      const allowed = collectAllowed({ results: explainable, args: calls.map((call) => call.args), counts: [...listedCounts(explainable.flatMap(result => result.explanationBlocks))] });
      const checked = validateProse(reply.text, allowed, { lang });
      prose = checked.ok ? checked.text : null;
      model.explain = checked.ok ? reply.tier : `dropped:${checked.reason}`;
    } else model.explain = reply.reason;
  }
  return finish({ intent: first.intent, outcome, parts, prose, state, toolNames });
}
