import { reserveAiUsage } from '../../_shared/security-store.js';
import { json, error, readJson } from '../../_shared/http.js';
import { requireMember } from '../../_shared/rbac.js';
import { checkRateLimit } from '../../_shared/rate-limit.js';
import { validateAiContext } from '../../_shared/ai-loadout.js';
import { validateJourneyContext } from '../../_shared/ai-journey.js';
import { readAiConfig, dateKeys, reserveUserDaily, createNeuronBudget } from '../../_shared/ai/budget.js';
import { runPipeline } from '../../_shared/ai/pipeline.js';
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

// Same-origin event stream (allowed by connect-src 'self'). Events: status, blocks, done, error.
// Model text is never streamed token by token: it is checked as a whole first.
function eventStream(run) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, data) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try { send('done', await run(send)); }
      catch (_error) { send('error', { error: '요청 처리 중 문제가 발생했습니다. 잠시 후 다시 시도하세요.' }); }
      controller.close();
    }
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const config = readAiConfig(env);
  if (!config.enabled) return error('VOLT AI가 비활성화되어 있습니다.', 503);

  const session = await requireMember(request, env);
  if (session instanceof Response) return session;

  // 사용자별 분당 제한 — 실패 여부와 무관하게 소비한다(남용 억제).
  const gate = await checkRateLimit(env, `ai_rl:${session.sub}`, { limit: config.perUserPerMinute, windowSeconds: 60 });
  if (gate.limited) return error('요청이 너무 잦습니다. 잠시 후 다시 시도하세요.', 429);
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
  // 사용자별 하루 한도 → 사이트 전체 하루 한도·추정 비용 예산. 둘 다 작업 전에 D1에서 원자적으로 잡는다.
  const personal = await reserveUserDaily(env, session.sub, keys.day, config.userDailyLimit);
  if (personal.limited) return error('오늘 사용할 수 있는 질문 수를 모두 썼습니다. 내일 다시 이용해 주세요.', 429);
  const reserved = await reserveAiUsage(env, keys, config);
  if (!reserved) {
    await personal.release(); // the site-wide limit turned this away: it must not use up one of the member's own questions
    return error('AI 사용 한도에 도달했습니다. 나중에 다시 이용해 주세요.', 429);
  }
  const usage = { day: { count: reserved.day_count - 1, cost: reserved.day_cost - config.estCostPerReq },
    month: { cost: reserved.month_cost - config.estCostPerReq } };
  const usageOut = { dayCount: usage.day.count + 1, dayLimit: config.dailyLimit, userDayLimit: config.userDailyLimit };

  const budget = createNeuronBudget(env, config, keys.day);
  const run = async (emit) => {
    try {
      const { body: answer, meta } = await runPipeline({
        env, request, session, config, registry, budget, message, lang, history,
        stateToken: body.state || null, selectedContext, waitUntil
      }, (event, data) => emit(event, event === 'blocks' ? { ...data, usage: usageOut } : data));
      commitUsage(env, waitUntil, keys, usage, meta, config.estCostPerReq, false);
      return { ...answer, usage: { ...usageOut, modelCalls: meta.model.calls, modelInvocations: meta.model.invocations } };
    } catch (caught) {
      commitUsage(env, waitUntil, keys, usage, { intent: 'unknown' }, config.estCostPerReq, true);
      console.error('VOLT AI chat failed', caught?.message || caught); // never the question text
      throw caught;
    }
  };

  if (body.stream === true) return eventStream(run);
  try {
    return json(await run(() => {}));
  } catch (_error) {
    return error('요청 처리 중 문제가 발생했습니다. 잠시 후 다시 시도하세요.', 500);
  }
}
