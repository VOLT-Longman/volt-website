import { clientKey } from '../../_shared/client-key.js';
import { createDeviceCookie, createSessionCookie, readDeviceId, validateLoginToken } from '../../_shared/auth.js';
import { error, json, readJson } from '../../_shared/http.js';
import { checkRateLimit } from '../../_shared/rate-limit.js';

// Reserve per-IP attempts before password verification.
const MAX_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 60 * 15;
// Rotating addresses (an IPv6 /64 holds 2^64 of them, or many proxies) must not grant
// unlimited guesses, so failures from browsers that have never logged in share one ceiling.
// An outsider can fill that ceiling on purpose. To keep staff from being locked out with
// everyone else, a browser that already logged in with the password carries a signed marker
// (auth.js createDeviceCookie) and is counted on its own allowance instead of the shared one.
// The marker grants nothing by itself: the password and the per-address limit still apply.
// A first login from a new browser can still meet the shared ceiling; Discord role login
// (/api/admin/discord-login) is unaffected.
const GLOBAL_MAX_FAILURES = 30;
const GLOBAL_KEY = 'login_fail_global';

// One IPv6 subscriber usually controls a whole /64, so count it as one client.
export { clientKey };

function getClientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

function failKey(ip) {
  return `login_fail:${clientKey(ip)}`;
}

const LOCKED_MESSAGE = '너무 많은 시도입니다. 15분 후 다시 시도하세요.';

export async function onRequestPost({ request, env }) {
  const ip = getClientIp(request);
  const gate = await checkRateLimit(env, failKey(ip), { limit: MAX_ATTEMPTS, windowSeconds: LOCKOUT_SECONDS });

  if (gate.limited) {
    return error(LOCKED_MESSAGE, 429);
  }

  const deviceId = await readDeviceId(request, env);
  const globalGate = deviceId
    ? await checkRateLimit(env, `login_fail_device:${deviceId}`, { limit: MAX_ATTEMPTS, windowSeconds: LOCKOUT_SECONDS })
    : await checkRateLimit(env, GLOBAL_KEY, { limit: GLOBAL_MAX_FAILURES, windowSeconds: LOCKOUT_SECONDS });
  if (globalGate.limited) {
    await gate.release();
    return error(LOCKED_MESSAGE, 429);
  }

  const body = await readJson(request);
  if (!(await validateLoginToken(body?.password || body?.token, env))) {
    await gate.commit();
    await globalGate.commit();
    return error('Invalid credentials', 401);
  }

  await gate.release();
  await globalGate.release();
  // The session cookie stays first; the marker lets this browser's next login skip the shared ceiling.
  const response = json({ ok: true }, { headers: { 'Set-Cookie': await createSessionCookie(env) } });
  response.headers.append('Set-Cookie', await createDeviceCookie(env));
  return response;
}
