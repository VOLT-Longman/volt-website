// VOLT AI — settings and budgets.
//
// What already existed and is kept: the two kill switches, the site-wide daily request limit with
// the estimated-cost caps (D1 reservation in security-store.js) and the per-user 8-per-minute limit.
// Added here: a per-user daily cap, and a daily budget counted in Workers AI neurons.
//
// Neurons: the Free plan gives the whole account 10,000 a day, shared with everything else on the
// account. The assistant keeps to its own ceiling (default 6,000). Up to 60 % of it the larger model
// is used, up to 90 % the smaller one, after that answers are data-only until 00:00 UTC.

import { checkRateLimit } from '../rate-limit.js';
import { securityDb } from '../security-store.js';

export const DEFAULTS = Object.freeze({
  DAILY_REQUEST_LIMIT: 200,
  USER_DAILY_LIMIT: 40,
  MAX_INPUT_CHARS: 500,
  MAX_OUTPUT_TOKENS: 600,
  COST_CAP_DAY_KRW: 3000,
  COST_CAP_MONTH_KRW: 30000,
  EST_COST_PER_REQ_KRW: 3,
  PER_USER_PER_MINUTE: 8,
  DAILY_NEURON_BUDGET: 6000,
  PRIMARY_BUDGET_PERCENT: 60,
  FALLBACK_BUDGET_PERCENT: 90,
  MODEL_TIMEOUT_MS: 8000,
  MODEL_PRIMARY: '@cf/openai/gpt-oss-120b',
  MODEL_FALLBACK: '@cf/openai/gpt-oss-20b'
});

function positiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

function modelId(value, fallback) {
  const text = String(value ?? '').trim();
  return /^@[a-z0-9][a-z0-9._/-]{3,120}$/i.test(text) ? text : fallback;
}

export function readAiConfig(env = {}) {
  const generative = env.VOLT_AI_GENERATIVE_ENABLED === 'true';
  const explain = ['always', 'planned', 'off'].includes(env.VOLT_AI_EXPLAIN) ? env.VOLT_AI_EXPLAIN : 'always';
  const effort = env.VOLT_AI_REASONING_EFFORT === undefined ? 'low' : String(env.VOLT_AI_REASONING_EFFORT).trim().toLowerCase();
  const primaryPercent = positiveInt(env.VOLT_AI_PRIMARY_BUDGET_PERCENT, DEFAULTS.PRIMARY_BUDGET_PERCENT, 100);
  return {
    enabled: env.VOLT_AI_ENABLED === 'true',
    generative,
    dailyLimit: positiveInt(env.VOLT_AI_DAILY_REQUEST_LIMIT, DEFAULTS.DAILY_REQUEST_LIMIT),
    // VOLT_AI_PER_USER_DAILY_LIMIT is the name the first assistant used; a value set under it still counts.
    userDailyLimit: positiveInt(env.VOLT_AI_USER_DAILY_LIMIT, positiveInt(env.VOLT_AI_PER_USER_DAILY_LIMIT, DEFAULTS.USER_DAILY_LIMIT)),
    maxInputChars: positiveInt(env.VOLT_AI_MAX_INPUT_CHARS, DEFAULTS.MAX_INPUT_CHARS, 2000),
    maxOutputTokens: positiveInt(env.VOLT_AI_MAX_OUTPUT_TOKENS, DEFAULTS.MAX_OUTPUT_TOKENS, 1200),
    costCapDay: positiveInt(env.VOLT_AI_COST_CAP, DEFAULTS.COST_CAP_DAY_KRW),
    costCapMonth: positiveInt(env.VOLT_AI_COST_CAP_MONTHLY, DEFAULTS.COST_CAP_MONTH_KRW),
    estCostPerReq: generative ? positiveInt(env.VOLT_AI_EST_COST_PER_REQ_KRW, DEFAULTS.EST_COST_PER_REQ_KRW) : 0,
    perUserPerMinute: DEFAULTS.PER_USER_PER_MINUTE,
    provider: 'workers-ai', // the only provider today; provider.js keeps the interface neutral
    modelPrimary: modelId(env.VOLT_AI_MODEL, DEFAULTS.MODEL_PRIMARY),
    modelFallback: modelId(env.VOLT_AI_MODEL_FALLBACK, DEFAULTS.MODEL_FALLBACK),
    neuronBudget: positiveInt(env.VOLT_AI_DAILY_NEURON_BUDGET, DEFAULTS.DAILY_NEURON_BUDGET, 1000000),
    primaryPercent,
    fallbackPercent: Math.max(primaryPercent, positiveInt(env.VOLT_AI_FALLBACK_BUDGET_PERCENT, DEFAULTS.FALLBACK_BUDGET_PERCENT, 100)),
    modelTimeoutMs: positiveInt(env.VOLT_AI_MODEL_TIMEOUT_MS, DEFAULTS.MODEL_TIMEOUT_MS, 20000),
    explain,
    reasoningEffort: ['low', 'medium', 'high'].includes(effort) ? effort : ''
  };
}

export function dateKeys(now = new Date()) {
  const iso = now.toISOString();
  return { day: iso.slice(0, 10).replace(/-/g, ''), month: iso.slice(0, 7).replace(/-/g, '') };
}

// Per-user daily cap. Reserved before any work; the key holds the Discord user id and a date, no text.
export async function reserveUserDaily(env, userId, day, limit) {
  const gate = await checkRateLimit(env, `ai_user_day:${day}:${userId}`, { limit, windowSeconds: 86400 });
  // release(): gives the reservation back when the request is turned away before any work is done.
  return { limited: gate.limited, release: () => gate.release().catch(() => {}) };
}

// 'primary' | 'fallback' | 'none' for a given amount already used today.
export function chooseTier(config, usedNeurons) {
  if (!config.generative) return 'none';
  if (usedNeurons < config.neuronBudget * config.primaryPercent / 100) return 'primary';
  if (usedNeurons < config.neuronBudget * config.fallbackPercent / 100) return 'fallback';
  return 'none';
}

export function tierCeiling(config, tier) {
  return config.neuronBudget * (tier === 'primary' ? config.primaryPercent : config.fallbackPercent) / 100;
}

const toMilli = (neurons) => Math.max(0, Math.ceil(Number(neurons) * 1000) || 0);

// Daily neuron ledger in D1 (table security_ai_neurons, one row per UTC day; counts only).
export function createNeuronBudget(env, config, day = dateKeys().day) {
  const state = { used: 0, loaded: false, spent: 0, calls: 0 };
  return {
    get used() { return state.used; },
    get spent() { return state.spent; },
    get calls() { return state.calls; },
    async load() {
      if (state.loaded) return state.used;
      try {
        const db = await securityDb(env);
        const row = await db.prepare('SELECT milli FROM security_ai_neurons WHERE day = ?').bind(day).first();
        state.used = (Number(row?.milli) || 0) / 1000;
      } catch (_error) {
        state.used = Infinity; // cannot read the ledger: stay data-only rather than spend blind
      }
      state.loaded = true;
      return state.used;
    },
    tier() { return chooseTier(config, state.used); },
    // Reserve an estimate before the call. One conditional write: it either fits under the ceiling or nothing changes.
    async reserve(estimate, ceiling) {
      try {
        const db = await securityDb(env);
        const milli = toMilli(estimate);
        const row = await db.prepare(`INSERT INTO security_ai_neurons (day, milli, calls) SELECT ?, ?, 1 WHERE ? <= ?
          ON CONFLICT(day) DO UPDATE SET milli = milli + excluded.milli, calls = calls + 1
          WHERE milli + excluded.milli <= ? RETURNING milli`)
          .bind(day, milli, milli, toMilli(ceiling), toMilli(ceiling)).first();
        if (!row) return false;
        state.used = Number(row.milli) / 1000;
        state.calls += 1;
        return true;
      } catch (_error) {
        return false;
      }
    },
    // After the call: replace the estimate with what the provider reported. A failed call keeps its estimate.
    async settle(estimate, actual) {
      state.spent += actual;
      const delta = toMilli(actual) - toMilli(estimate);
      if (!delta) return;
      try {
        const db = await securityDb(env);
        const row = await db.prepare('UPDATE security_ai_neurons SET milli = max(0, milli + ?) WHERE day = ? RETURNING milli').bind(delta, day).first();
        if (row) state.used = Number(row.milli) / 1000;
      } catch (_error) { /* the reserved estimate stays in place */ }
    }
  };
}
