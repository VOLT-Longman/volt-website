// VOLT AI — model provider.
//
// One neutral interface so another provider can be added later without touching the pipeline:
//
//   adapter = { id, available(): boolean,
//               async complete({ model, system, user, maxTokens, temperature, reasoningEffort }) ->
//                 { text, usage: { inputTokens, outputTokens, neurons | null } } (throws on failure) }
//
// Only Workers AI (env.AI) exists today. callModel() adds what every provider needs: the daily
// neuron budget with its tiers, an input size cap, a timeout, and at most ONE fallback attempt.
// Nothing here logs or stores prompt or answer text.

import { chooseTier, tierCeiling } from './budget.js';
import { byteLength } from './text.js';

// Neurons per million tokens (Cloudflare price list, 2026-11-18). Used only to reserve an estimate
// before a call and when a response carries no usage.neurons.
const NEURON_PRICES = {
  '@cf/openai/gpt-oss-120b': { input: 31818, output: 68182 },
  '@cf/openai/gpt-oss-20b': { input: 18182, output: 27273 }
};
const UNKNOWN_PRICE = { input: 31818, output: 204805 }; // dearest row on the list: never under-reserve
export const MAX_INPUT_BYTES = 12000;

export function estimateNeurons(model, inputBytes, outputTokens) {
  const price = NEURON_PRICES[model] || UNKNOWN_PRICE;
  const inputTokens = Math.ceil(inputBytes / 2.5); // Korean text: roughly one token per 2-3 bytes
  return (inputTokens * price.input + outputTokens * price.output) / 1e6;
}

function readText(output) {
  if (typeof output === 'string') return output;
  const message = output?.choices?.[0]?.message;
  if (message && typeof message.content === 'string') return message.content;
  if (Array.isArray(message?.content)) return message.content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('');
  if (typeof output?.response === 'string') return output.response;
  if (typeof output?.output_text === 'string') return output.output_text;
  return '';
}

function readUsage(output) {
  const usage = output?.usage || {};
  const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);
  return {
    inputTokens: number(usage.prompt_tokens ?? usage.input_tokens),
    outputTokens: number(usage.completion_tokens ?? usage.output_tokens),
    neurons: number(usage.neurons)
  };
}

export function workersAiAdapter(env) {
  return {
    id: 'workers-ai',
    available: () => Boolean(env?.AI && typeof env.AI.run === 'function'),
    async complete({ model, system, user, maxTokens, temperature = 0.2, reasoningEffort = '' }) {
      const input = { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: maxTokens, temperature };
      if (reasoningEffort) input.reasoning_effort = reasoningEffort;
      const output = await env.AI.run(model, input);
      return { text: readText(output).trim(), usage: readUsage(output) };
    }
  };
}

export function getAdapter(env, config) {
  // config.provider is 'workers-ai' today. A new provider gets its own adapter function and a case here.
  return config.provider === 'workers-ai' ? workersAiAdapter(env) : null;
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new DOMException('Model timeout', 'AbortError')), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// One model answer, or { ok: false, reason }. `budget` is createNeuronBudget(); `deadline` (epoch ms,
// optional) stops a fallback attempt from starting too late.
// `answer` is shared by the calls of one answer: { invocations, primaryFailed }. The larger model is
// retried on the smaller one at most ONCE per answer; after that failure every later call of the same
// answer goes straight to the smaller model, with no retry. Two calls can therefore never cost more
// than three provider invocations, and `answer.invocations` is the real count.
export async function callModel({ env, config, budget, system, user, maxTokens, deadline = null, adapter = null, answer = null }) {
  const provider = adapter || getAdapter(env, config);
  if (!config.generative) return { ok: false, reason: 'disabled' };
  if (!provider || !provider.available()) return { ok: false, reason: 'no-binding' };
  const inputBytes = byteLength(system) + byteLength(user);
  if (inputBytes > MAX_INPUT_BYTES) return { ok: false, reason: 'input-limit' };
  const outputTokens = Math.max(16, Math.min(config.maxOutputTokens, Math.floor(maxTokens) || config.maxOutputTokens));
  await budget.load();

  const shared = answer || { invocations: 0, primaryFailed: false };
  let tier = chooseTier(config, budget.used);
  if (tier === 'none') return { ok: false, reason: 'budget' };
  const canFallBack = config.modelFallback !== config.modelPrimary;
  let attempts = 2;
  if (shared.primaryFailed && tier === 'primary') {
    if (!canFallBack) return { ok: false, reason: 'error' };
    tier = 'fallback'; // the larger model already failed in this answer: do not pay for it again
    attempts = 1;
  }
  let reason = 'error';
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const model = tier === 'primary' ? config.modelPrimary : config.modelFallback;
    const estimate = estimateNeurons(model, inputBytes, outputTokens);
    // Reserve before inference. A failed or timed-out call keeps its reservation and is never repeated.
    if (!(await budget.reserve(estimate, tierCeiling(config, tier)))) {
      if (tier === 'primary') { tier = 'fallback'; continue; } // the larger model no longer fits: try the smaller one
      return { ok: false, reason: 'budget' };
    }
    shared.invocations += 1;
    try {
      const result = await withTimeout(provider.complete({ model, system, user, maxTokens: outputTokens, reasoningEffort: config.reasoningEffort }), config.modelTimeoutMs);
      if (!result.text) throw new Error('empty');
      const neurons = result.usage.neurons ?? (result.usage.inputTokens !== null && result.usage.outputTokens !== null
        ? ((NEURON_PRICES[model] || UNKNOWN_PRICE).input * result.usage.inputTokens + (NEURON_PRICES[model] || UNKNOWN_PRICE).output * result.usage.outputTokens) / 1e6
        : estimate);
      await budget.settle(estimate, neurons);
      return { ok: true, text: result.text, model, tier, neurons, usage: result.usage, fallbackUsed: attempt > 0 };
    } catch (caught) {
      reason = caught?.name === 'AbortError' ? 'timeout' : caught?.message === 'empty' ? 'empty' : 'error';
      await budget.settle(estimate, estimate);
    }
    // One fallback at most, only from the larger to the smaller model, and only if there is still time.
    if (tier !== 'primary') break;
    shared.primaryFailed = true;
    if (!canFallBack) break;
    if (deadline && Date.now() + 1500 > deadline) break;
    tier = 'fallback';
  }
  return { ok: false, reason };
}
