// 배포 뒤 라이브 점검(비로그인 · 읽기 전용): check-deploy-sync.mjs 는 "어느 버전이 나갔는가"만 본다.
// 이 스크립트는 그 버전이 실제로 답하는지 — 첫 화면, 로그인 상태 API, VOLT AI 상태 API,
// 함대원 전용 자료의 잠금, 보안 헤더 — 를 GET 여섯 번으로 확인한다.
//
// 지키는 것:
//   - GET 만 보낸다. 로그인하지 않는다. 쿠키 · 토큰 · 비밀값을 쓰지 않는다. 아무것도 바꾸지 않는다.
//   - 요청은 6번(10번 미만)이다. 되풀이해서 돌리지 않는다(배포 뒤 한 번).
//   - CI 에 묶지 않는다: Cloudflare 봇 차단 때문에 CI 에서는 라이브를 못 읽는다(check-deploy-sync.mjs 와 같은 사정).
//
// 사용법:
//   node scripts/check-live-smoke.mjs                       # https://www.volt-fleet.com
//   node scripts/check-live-smoke.mjs https://<미리보기 주소>
//
// 종료 코드: 모두 통과 0 / 하나라도 어긋남 1 / 확인 불가(네트워크 · 봇 차단) 2.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_ORIGIN } from '../functions/_shared/site-address.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readRepoVersion() {
  const sw = readFileSync(path.join(root, 'sw.js'), 'utf8');
  const match = sw.match(/const CACHE_VERSION = '([^']+)';/);
  if (!match) throw new Error('sw.js에서 CACHE_VERSION을 찾지 못했습니다.');
  return match[1];
}

class Unavailable extends Error {}

const looksLikeBotChallenge = (response, body) => response.headers.get('cf-mitigated') === 'challenge'
  || /Just a moment|challenges\.cloudflare\.com/i.test(body.slice(0, 4000));

async function get(fetchImpl, targetBase, pathname, accept) {
  let response;
  let body;
  try {
    response = await fetchImpl(`${targetBase}${pathname}`, {
      method: 'GET',
      headers: { Accept: accept, 'User-Agent': 'volt-live-smoke-check' },
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    body = await response.text();
  } catch (error) {
    throw new Unavailable(`${pathname}: 라이브에 접근하지 못했습니다 (${error.message})`);
  }
  if (looksLikeBotChallenge(response, body)) throw new Unavailable(`${pathname}: Cloudflare 봇 차단 응답(status ${response.status})`);
  let json = null;
  try { json = JSON.parse(body); } catch (_error) { json = null; }
  return { status: response.status, headers: response.headers, body, json };
}

const noStore = (headers) => /no-store/i.test(headers.get('cache-control') || '');

// 점검 하나 = [이름, 통과 여부, 어긋났을 때 보여 줄 실제 값]
function homeChecks(home, repoVersion) {
  const versions = new Set([...home.body.matchAll(/(?:src|href)="[^"]+\?v=([\w.-]+)"/g)].map((match) => match[1]));
  const csp = home.headers.get('content-security-policy') || '';
  const scriptSrc = csp.split(';').map((part) => part.trim()).find((part) => part.startsWith('script-src ')) || '';
  return [
    ['첫 화면 200', home.status === 200, `status ${home.status}`],
    [`첫 화면의 모든 ?v= 가 저장소 캐시 버전(${repoVersion})`, versions.size === 1 && versions.has(repoVersion), `라이브 ?v=: ${[...versions].sort().join(', ') || '없음'}`],
    ['첫 화면은 저장하지 않는다(no-store)', noStore(home.headers), `cache-control: ${home.headers.get('cache-control')}`],
    ['CSP 헤더가 있고 script-src 에 unsafe-inline · unsafe-eval 이 없다', Boolean(scriptSrc) && !/unsafe-inline|unsafe-eval/.test(scriptSrc), `script-src: ${scriptSrc || '없음'}`],
    ['CSP frame-ancestors none · object-src none', /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp), `csp: ${csp.slice(0, 200) || '없음'}`],
    ['X-Content-Type-Options: nosniff', (home.headers.get('x-content-type-options') || '').toLowerCase() === 'nosniff', `값: ${home.headers.get('x-content-type-options')}`],
    ['X-Frame-Options: DENY', (home.headers.get('x-frame-options') || '').toUpperCase() === 'DENY', `값: ${home.headers.get('x-frame-options')}`],
    ['Strict-Transport-Security 가 있다', /max-age=\d+/.test(home.headers.get('strict-transport-security') || ''), `값: ${home.headers.get('strict-transport-security')}`],
    ['Referrer-Policy 가 있다', Boolean(home.headers.get('referrer-policy')), `값: ${home.headers.get('referrer-policy')}`],
  ];
}

function swChecks(sw, repoVersion) {
  const live = sw.body.match(/const CACHE_VERSION = '([^']+)';/)?.[1] || '';
  return [
    ['sw.js 200', sw.status === 200, `status ${sw.status}`],
    [`sw.js 의 CACHE_VERSION 이 저장소와 같다(${repoVersion})`, live === repoVersion, `라이브: ${live || '없음'}`],
  ];
}

function authChecks(me) {
  const features = me.json?.features;
  const flags = ['communityTools', 'helperTools', 'starmap'];
  return [
    ['/auth/me 200 JSON', me.status === 200 && me.json !== null, `status ${me.status}`],
    ['/auth/me 비로그인은 logged_in:false 이고 사용자 정보가 없다', me.json?.logged_in === false && !('user' in (me.json || {})), `logged_in: ${me.json?.logged_in}`],
    ['/auth/me features 의 공개 스위치가 참/거짓 값이다', Boolean(features) && flags.every((flag) => typeof features[flag] === 'boolean'), `features: ${JSON.stringify(features)}`],
    ['/auth/me 비로그인에게 fleetMember 를 주지 않는다', Boolean(features) && features.fleetMember !== true, `fleetMember: ${features?.fleetMember}`],
    ['/auth/me 는 저장하지 않는다(no-store)', noStore(me.headers), `cache-control: ${me.headers.get('cache-control')}`],
  ];
}

function aiChecks(ai) {
  const data = ai.json || {};
  return [
    ['/api/ai/chat GET 200 JSON', ai.status === 200 && ai.json !== null, `status ${ai.status}`],
    ['/api/ai/chat 상태 모양: enabled(참/거짓) · memberOnly:true · dailyLimit(숫자)', typeof data.enabled === 'boolean' && data.memberOnly === true && Number.isFinite(data.dailyLimit), `받은 값: ${JSON.stringify(data).slice(0, 200)}`],
    ['/api/ai/chat 상태 응답에 그 밖의 값이 없다', Object.keys(data).every((key) => ['enabled', 'memberOnly', 'mode', 'dailyLimit', 'v'].includes(key)), `키: ${Object.keys(data).join(', ')}`],
    ['/api/ai/chat 는 저장하지 않는다(no-store)', noStore(ai.headers), `cache-control: ${ai.headers.get('cache-control')}`],
  ];
}

function gateChecks(gated) {
  return [
    ['/data/ai/manifest.json 은 비로그인에게 401 (함대원 전용)', gated.status === 401, `status ${gated.status}`],
    ['/data/ai/ 거절 응답에 자료가 실려 있지 않다', gated.body.length < 2000 && !/"files"|"gameVersion"/.test(gated.body), `본문 ${gated.body.length}자`],
    ['/data/ai/ 거절 응답은 저장하지 않는다(no-store)', noStore(gated.headers), `cache-control: ${gated.headers.get('cache-control')}`],
  ];
}

function noticeChecks(notices) {
  return [
    ['/api/notices?fields=summary 200 이고 items 배열을 준다(D1 응답)', notices.status === 200 && Array.isArray(notices.json?.items), `status ${notices.status}`],
  ];
}

export async function checkLiveSmoke({ targetBase = SITE_ORIGIN, fetchImpl = fetch, log = console.log } = {}) {
  const repoVersion = readRepoVersion();
  log(`라이브 대상: ${targetBase}/  (저장소 캐시 버전 ${repoVersion})`);
  let results;
  let guestFlags = null;
  try {
    // 차례로 보낸다(한꺼번에 몰아 보내지 않는다). 모두 6번.
    const home = await get(fetchImpl, targetBase, '/', 'text/html');
    const sw = await get(fetchImpl, targetBase, '/sw.js', 'text/javascript');
    const me = await get(fetchImpl, targetBase, '/auth/me', 'application/json');
    const ai = await get(fetchImpl, targetBase, '/api/ai/chat', 'application/json');
    const gated = await get(fetchImpl, targetBase, '/data/ai/manifest.json', 'application/json');
    const notices = await get(fetchImpl, targetBase, '/api/notices?fields=summary', 'application/json');
    results = [...homeChecks(home, repoVersion), ...swChecks(sw, repoVersion), ...authChecks(me), ...aiChecks(ai), ...gateChecks(gated), ...noticeChecks(notices)];
    guestFlags = me.json?.features || null;
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    log(`\n확인 불가: ${error.message}`);
    log('라이브에 접근할 수 있는 네트워크(운영자 PC)에서 다시 실행하세요.');
    return 2;
  }
  const failed = results.filter(([, ok]) => !ok);
  for (const [name, ok, actual] of results) log(`${ok ? '통과' : '실패'}  ${name}${ok ? '' : `  ← ${actual}`}`);
  // 참고용(통과/실패와 무관): 지금 비로그인에게 열려 있는 도구. 자동 시험의 기본 모의값과 다를 수 있다(런북 2절).
  if (guestFlags) log(`참고: 비로그인 공개 스위치 communityTools=${guestFlags.communityTools} helperTools=${guestFlags.helperTools} starmap=${guestFlags.starmap}`);
  log(failed.length ? `\n${failed.length}개 어긋남 (모두 ${results.length}개 점검).` : `\n모두 통과 (${results.length}개 점검, 요청 6번).`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await checkLiveSmoke({ targetBase: process.argv[2]?.replace(/\/+$/, '') });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
