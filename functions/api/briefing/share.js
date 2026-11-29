import { requireMember } from '../../_shared/rbac.js';
import { error, json, readJson, limitText, timeoutSignal } from '../../_shared/http.js';
import { checkRateLimit } from '../../_shared/rate-limit.js';

const RATE_LIMIT_SECONDS = 30;
const WEBHOOK_TIMEOUT_MS = 8000;

function getWebhookUrl(env) {
  const url = String(env.DISCORD_OPERATION_WEBHOOK_URL || '').trim();
  if (!url) throw new Error('Server misconfigured: DISCORD_OPERATION_WEBHOOK_URL');
  return url;
}

// 본문은 코드 블록 안에만 넣는다 — 굵은 글씨·가짜 머리글·[문구](링크)·멘션이 렌더되지 않아
// 다른 사람(임원) 명의의 브리핑이나 피싱 링크를 꾸밀 수 없다. 코드 블록을 닫는 ``` 는 끊어 둔다.
export function briefingPayload(session, text) {
  const sender = String(session.display_name || session.username || 'VOLT 멤버').replace(/[\r\n]+/g, ' ').slice(0, 80);
  const body = text.replace(/`{3,}/g, (ticks) => ticks.split('').join('\u200b'));
  return {
    // 발신자는 사용자가 바꿀 수 없는 Discord ID와 함께 별도 필드(author)에 둔다.
    allowed_mentions: { parse: [] },
    embeds: [{
      title: '무역 브리핑',
      author: { name: `${sender} · Discord ID ${String(session.sub || '').slice(0, 32)}` },
      description: '```\n' + body + '\n```'
    }]
  };
}

export async function onRequestPost({ request, env }) {
  const session = await requireMember(request, env);
  if (session instanceof Response) return session;

  const body = (await readJson(request)) || {};
  let text;
  try {
    text = limitText(body.text, 1800);
  } catch (_error) {
    return error('Briefing text is too long', 422);
  }
  if (!text) return error('Missing briefing text', 422);

  // Reserve before the webhook, release only a known rejected request.
  const gate = await checkRateLimit(env, `briefing_share:${session.sub}`, { limit: 1, windowSeconds: RATE_LIMIT_SECONDS });
  if (gate.limited) return error('Too many requests', 429);

  const webhookUrl = getWebhookUrl(env);
  let response;
  try {
    response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(briefingPayload(session, text)),
      signal: timeoutSignal(WEBHOOK_TIMEOUT_MS)
    });
  } catch (_error) {
    response = null;
  }
  if (!response?.ok) { await gate.release(); return error('Discord webhook failed', 502); }

  await gate.commit();
  return json({ ok: true });
}
