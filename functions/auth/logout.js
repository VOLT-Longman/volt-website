import { clearUserSessionCookies, revokeUserSession } from '../_shared/discord-auth.js';
import { error, json } from '../_shared/http.js';

function clearingSession(response) {
  for (const cookie of clearUserSessionCookies()) response.headers.append('Set-Cookie', cookie);
  return response;
}

// The site signs out with POST. The middleware rejects a state-changing request from
// another site (Origin / Sec-Fetch-Site) before it reaches this handler.
export async function onRequestPost({ request, env }) {
  try {
    await revokeUserSession(request, env);
  } catch {
    return error('로그아웃을 완료하지 못했습니다. 잠시 후 다시 시도하세요.', 503);
  }
  return clearingSession(json({ ok: true }));
}

// Kept for pages cached before the button used POST and for visitors without scripts.
// The middleware answers a cross-site GET with a redirect and does not sign anyone out.
export async function onRequestGet({ request, env }) {
  await revokeUserSession(request, env);
  return clearingSession(new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store' } }));
}
