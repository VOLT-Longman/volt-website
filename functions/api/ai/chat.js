import { reserveAiUsage } from '../../_shared/security-store.js';
import { json, error, readJson } from '../../_shared/http.js';
import { requireFleetMember } from '../../_shared/rbac.js';
import { checkRateLimit } from '../../_shared/rate-limit.js';
import { validateAiContext } from '../../_shared/ai-loadout.js';
import { validateJourneyContext } from '../../_shared/ai-journey.js';
import { readAiConfig, dateKeys, reserveUserDaily, createNeuronBudget } from '../../_shared/ai/budget.js';
import { runPipeline, AdmissionDenied } from '../../_shared/ai/pipeline.js';
import { registry } from '../../_shared/ai/tools/index.js';

// VOLT AI 챗 엔드포인트 — 어시스턴트의 단일 관문 (계약 v2, docs/volt-ai.md).
// 원칙: 숫자는 조회 도구만 만든다. 답은 서버가 도구 결과로 조립한 블록이고, 모델은 조회 계획과
// 짧은 설명만 맡는다. 출처와 자료 시각은 서버가 붙인다. 대화 원문은 저장하지도 기록하지도 않는다
// (도구 종류와 결과 유형만 익명으로 센다). 프런트는 모델에 직접 닿지 않는다.

const MAX_HISTORY = 3;
const MAX_STATE_CHARS = 2400;

// 공개 상태 조회 — 프런트가 배지/게이트를 그릴 최소 정보만 노출한다.
export async function onRequestGet({ env }) {
  const config = readAiConfig(env);
  return json({ enabled: config.enabled, memberOnly: true, mode: config.generative ? 'assisted' : 'data', dailyLimit: config.dailyLimit, v: 2 }, { cacheControl: 'no-store' });
}

// KV is best-effort telemetry only. D1 reservations enforce the budgets.
// Counted: requests, estimated cost, which tool answered and how the answer was reached. Never text, never a user id.
// Three KV writes per answer, as before the upgrade (the KV Free plan allows 1,000 a day): how the
// answer was reached (outcome, mode) is counted inside the day's value instead of in keys of its own.
function commitUsage(env, waitUntil, keys, usage, meta, estCost, failed) {
  if (!env.RATE_LIMIT_KV) return;
  const bump = async (key) => {
    const current = Number(await env.RATE_LIMIT_KV.get(key)) || 0;
    await env.RATE_LIMIT_KV.put(key, String(current + 1), { expirationTtl: 60 * 60 * 24 * 40 });
  };
  const dayKey = `ai_usage:d:${keys.day}`;
  const writeDay = async () => {
    const tally = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
    let before = null;
    try { before = await env.RATE_LIMIT_KV.get(dayKey, { type: 'json' }); } catch (_error) { before = null; }
    const outcome = tally(before?.outcome);
    const mode = tally(before?.mode);
    if (!failed) {
      const how = String(meta.outcome).replace(/[^a-z:_-]/gi, '').slice(0, 40) || 'unknown';
      outcome[how] = (Number(outcome[how]) || 0) + 1;
      mode[meta.mode] = (Number(mode[meta.mode]) || 0) + 1;
    }
    await env.RATE_LIMIT_KV.put(dayKey, JSON.stringify({ count: usage.day.count + 1, cost: usage.day.cost + estCost, outcome, mode }), { expirationTtl: 60 * 60 * 48 });
  };
  const writes = [
    writeDay(),
    env.RATE_LIMIT_KV.put(`ai_usage:m:${keys.month}`,
      JSON.stringify({ cost: usage.month.cost + estCost }), { expirationTtl: 60 * 60 * 24 * 40 }),
    bump(failed ? `ai_stats:err:${keys.month}` : `ai_stats:tool:${meta.intent}:${keys.month}`)
  ];
  waitUntil(Promise.all(writes).catch(() => {}));
}

// An answer that needed neither a lookup nor a model (the guide, a fixed refusal, a greeting) is free:
// it is not counted against the member's or the site's daily limit, so nothing but the per-minute
// limit bounds how many there are. Their KV writes therefore have a ceiling of their own: at most
// FREE_TALLY_WRITES_PER_DAY a day for the whole site (one atomic D1 counter decides; past it nothing
// is read from or written to KV). Worst case a day: 200 counted answers x 3 writes + 100 = 700, under
// the 1,000 writes of the KV Free plan. The tally lives in a key of its own so that it can never put
// back an old request count or cost into the day's value that commitUsage writes.
// Only how the answer was reached is tallied. Never text, never a user id. Best effort: when the sum
// in the key equals the ceiling, later free answers of that day were not counted.
export const FREE_TALLY_WRITES_PER_DAY = 100;
function commitFreeAnswer(env, waitUntil, keys, meta) {
  if (!env.RATE_LIMIT_KV) return;
  const write = async () => {
    const gate = await checkRateLimit(env, `ai_free_tally:${keys.day}`, { limit: FREE_TALLY_WRITES_PER_DAY, windowSeconds: 86400 });
    if (gate.limited) return;
    const freeKey = `ai_usage:free:${keys.day}`;
    let before = null;
    try { before = await env.RATE_LIMIT_KV.get(freeKey, { type: 'json' }); } catch (_error) { before = null; }
    const outcome = before?.outcome && typeof before.outcome === 'object' && !Array.isArray(before.outcome) ? before.outcome : {};
    const how = String(meta.outcome).replace(/[^a-z:_-]/gi, '').slice(0, 40) || 'unknown';
    outcome[how] = (Number(outcome[how]) || 0) + 1;
    await env.RATE_LIMIT_KV.put(freeKey, JSON.stringify({ outcome }), { expirationTtl: 60 * 60 * 48 });
  };
  waitUntil(write().catch(() => {}));
}

// Same-origin event stream (allowed by connect-src 'self'). Events: status, blocks, done, error.
// Model text is never streamed token by token: it is checked as a whole first.
// `events` holds what was emitted before the stream opened; `outcome` settles to { value } or { error }.
function eventStream(events, attach, outcome) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, data) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      for (const [event, data] of events.splice(0)) send(event, data);
      attach(send);
      const settled = await outcome;
      if (settled.error) send('error', { error: '요청 처리 중 문제가 발생했습니다. 잠시 후 다시 시도하세요.' });
      else send('done', settled.value);
      controller.close();
    }
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

// HTTP 429 with the reason as a code the page reads (docs/volt-ai.md): rate = too many in a minute,
// user-daily = the member's own daily limit, daily = the site-wide daily limit or cost budget.
function limited(message, code) {
  return json({ error: message, code }, { status: 429 });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const config = readAiConfig(env);
  // code 'off' 는 화면이 "꺼져 있음"과 "잠시 응답 불가"(그 밖의 503)를 문구 대신 이 값으로 구분하게 한다.
  if (!config.enabled) return json({ error: 'VOLT AI가 비활성화되어 있습니다.', code: 'off' }, { status: 503 });

  // 함대원 역할이 있어야 한다(로그인만으로도, 다른 Discord 역할로도 안 된다). /data/ai/* 파일과 같은 기준이다:
  // 401 로그인 안 함, 403 함대원 역할 없음(역할을 잃은 회원 포함), 503 함대원 역할 연결이 설정되지 않음.
  // 도구는 env.ASSETS 로 파일을 읽어 사이트 미들웨어를 거치지 않으므로, 이 한 줄이 그 자료의 관문이다.
  const session = await requireFleetMember(request, env);
  if (session instanceof Response) return session;

  // 사용자별 분당 제한 — 실패 여부와 무관하게 소비한다(남용 억제).
  const gate = await checkRateLimit(env, `ai_rl:${session.sub}`, { limit: config.perUserPerMinute, windowSeconds: 60 });
  if (gate.limited) return limited('요청이 너무 잦습니다. 잠시 후 다시 시도하세요.', 'rate');
  await gate.commit();

  const body = await readJson(request);
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) return error('메시지가 비어 있습니다.', 400);
  if (message.length > config.maxInputChars) return error(`메시지가 너무 깁니다 (최대 ${config.maxInputChars}자).`, 400);

  const lang = body.lang === 'en' ? 'en' : 'ko';
  const history = body.history ?? [];
  if (!Array.isArray(history) || history.length > MAX_HISTORY || history.some((item) => typeof item !== 'string' || item.length > config.maxInputChars)) return error('Invalid conversation context.', 400);
  if (body.state != null && (typeof body.state !== 'string' || body.state.length > MAX_STATE_CHARS)) return error('Invalid conversation context.', 400);
  let selectedContext;
  try { selectedContext = body.context?.kind === 'journey' ? validateJourneyContext(body.context) : validateAiContext(body.context); }
  catch (_error) { return error('Invalid selected tool context.', 400); }

  const keys = dateKeys();
  // 사용자별 하루 한도 → 사이트 전체 하루 한도·추정 비용 예산. 둘 다 D1에서 원자적으로 잡는다.
  // 잡는 시점은 "실제 조회나 모델 호출 직전"이다(pipeline 의 admit). 조회도 모델도 쓰지 않는 답
  // (이용 안내, 정해진 거절 문구, 인사)은 개인 한도도 공용 한도도 쓰지 않는다 — 처음 어시스턴트와 같다.
  let usage = null;
  let usageOut = { dayCount: null, dayLimit: config.dailyLimit, userDayLimit: config.userDailyLimit };
  let settleAdmission;
  const admission = new Promise((resolve) => { settleAdmission = resolve; }); // null = go on, or the refusal { text, code }
  const admit = async () => {
    const personal = await reserveUserDaily(env, session.sub, keys.day, config.userDailyLimit);
    let denied = personal.limited ? { text: '오늘 사용할 수 있는 질문 수를 모두 썼습니다. 내일 다시 이용해 주세요.', code: 'user-daily' } : null;
    if (!denied) {
      const reserved = await reserveAiUsage(env, keys, config);
      if (!reserved) {
        await personal.release(); // the site-wide limit turned this away: it must not use up one of the member's own questions
        denied = { text: 'AI 사용 한도에 도달했습니다. 나중에 다시 이용해 주세요.', code: 'daily' };
      } else {
        usage = { day: { count: reserved.day_count - 1, cost: reserved.day_cost - config.estCostPerReq },
          month: { cost: reserved.month_cost - config.estCostPerReq } };
        usageOut = { ...usageOut, dayCount: usage.day.count + 1 };
      }
    }
    settleAdmission(denied);
    return denied;
  };

  // Progress events are kept until the response is a stream (it is opened only after admission is known).
  const early = [];
  let sink = (event, data) => early.push([event, data]);
  const emit = (event, data) => sink(event, event === 'blocks' ? { ...data, usage: usageOut } : data);

  const budget = createNeuronBudget(env, config, keys.day);
  const run = async () => {
    try {
      const { body: answer, meta } = await runPipeline({
        env, request, session, config, registry, budget, message, lang, history,
        stateToken: body.state || null, selectedContext, waitUntil, admit
      }, emit);
      if (usage) commitUsage(env, waitUntil, keys, usage, meta, config.estCostPerReq, false);
      else commitFreeAnswer(env, waitUntil, keys, meta);
      return { ...answer, usage: { ...usageOut, modelCalls: meta.model.calls, modelInvocations: meta.model.invocations } };
    } catch (caught) {
      if (caught instanceof AdmissionDenied) throw caught;
      if (usage) commitUsage(env, waitUntil, keys, usage, { intent: 'unknown' }, config.estCostPerReq, true);
      console.error('VOLT AI chat failed', caught?.message || caught); // never the question text
      throw caught;
    }
  };

  const outcome = run().then((value) => ({ value }), (caught) => ({ error: caught }));
  outcome.then(() => settleAdmission(null)); // an answer that never asked for admission
  // A daily limit is still answered with HTTP 429, for the stream too: nothing is sent before this point.
  const denied = await admission;
  if (denied) return limited(denied.text, denied.code);

  if (body.stream === true) return eventStream(early, (send) => { sink = send; }, outcome);
  const settled = await outcome;
  if (settled.error) return error('요청 처리 중 문제가 발생했습니다. 잠시 후 다시 시도하세요.', 500);
  return json(settled.value);
}
