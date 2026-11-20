// VOLT AI — reviews of a selection handed over from another screen (ShipDB, Loadout, planner,
// mining, crafting). These are the existing loadout and journey reviews, unchanged; the registry
// only gives them the same envelope as every other tool. They are never offered to the planner
// (the selection comes with the request, not from the question) and never sent to the explain
// call: a free-form verdict on a build is exactly what the computed checks are there to avoid.

import { defineTool } from './registry.js';
import { toolReviewLoadout } from '../../ai-loadout.js';
import { toolReviewJourney } from '../../ai-journey.js';

function envelope(result) {
  return {
    status: result.data?.status === 'unavailable' ? 'unavailable' : 'ok',
    answer: result.answer || null,
    blocks: [],
    facts: {},
    sources: result.sources || [],
    freshness: result.freshness || null,
    links: [],
    ...(result.review ? { review: result.review, actions: result.actions } : {})
  };
}

export const reviewLoadout = defineTool({
  name: 'review_loadout',
  intent: 'loadout',
  description: { ko: '다른 화면에서 가져온 함선 장착 구성을 게임 파일로 다시 계산해 검토한다.', en: 'Recalculates and reviews a ship build handed over from another screen.' },
  planner: false,
  explain: false,
  args: {},
  async run(env, _request, _args, ctx) {
    return envelope(await toolReviewLoadout(env, ctx.selectedContext, ctx.lang));
  }
});

export const reviewJourney = defineTool({
  name: 'review_journey',
  intent: 'journey',
  description: { ko: '다른 화면에서 가져온 운송·채광·제작 계획을 게임 파일과 시세로 다시 확인해 검토한다.', en: 'Rechecks and reviews a trade, mining or crafting plan handed over from another screen.' },
  planner: false,
  explain: false,
  args: {},
  async run(env, request, _args, ctx) {
    return envelope(await toolReviewJourney(env, request, ctx.selectedContext, ctx.lang));
  }
});
