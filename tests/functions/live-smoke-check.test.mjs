import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLiveSmoke } from '../../scripts/check-live-smoke.mjs';

// 배포 뒤 라이브 점검 스크립트: 실제 라이브를 부르지 않고 가짜 응답으로 판정만 시험한다.
const version = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8').match(/const CACHE_VERSION = '([^']+)'/)[1];
const base = 'https://live.test';
const secure = {
  'content-security-policy': "default-src 'self'; frame-ancestors 'none'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
  'referrer-policy': 'strict-origin-when-cross-origin',
};
const jsonHeaders = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };

function healthy() {
  return {
    '/': () => new Response(`<link href="css/styles.css?v=${version}"><script src="js/main.js?v=${version}"></script>`, { headers: { ...secure, 'cache-control': 'no-cache, no-store, must-revalidate' } }),
    '/sw.js': () => new Response(`const CACHE_VERSION = '${version}';`),
    '/auth/me': () => new Response(JSON.stringify({ logged_in: false, features: { communityTools: true, helperTools: true, starmap: true, fleetConfigured: true } }), { headers: jsonHeaders }),
    '/api/ai/chat': () => new Response(JSON.stringify({ enabled: true, memberOnly: true, mode: 'data', dailyLimit: 200, v: 2 }), { headers: jsonHeaders }),
    '/data/ai/manifest.json': () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: jsonHeaders }),
    '/api/notices?fields=summary': () => new Response(JSON.stringify({ items: [] }), { headers: jsonHeaders }),
  };
}

async function run(routes) {
  const calls = [];
  const lines = [];
  const code = await checkLiveSmoke({
    targetBase: base,
    log: (line) => lines.push(line),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const handler = routes[url.slice(base.length)];
      assert.ok(handler, `예상하지 않은 요청: ${url}`);
      return handler();
    },
  });
  return { code, calls, text: lines.join('\n') };
}

test('정상 라이브: 모두 통과하고, GET 여섯 번만 보내며 쿠키 · 인증 헤더를 싣지 않는다', async () => {
  const { code, calls, text } = await run(healthy());
  assert.equal(code, 0, text);
  assert.equal(calls.length, 6);
  for (const { options } of calls) {
    assert.equal(options.method, 'GET');
    assert.equal(options.body, undefined);
    assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'User-Agent']);
  }
  assert.match(text, /모두 통과/);
  assert.match(text, /communityTools=true helperTools=true starmap=true/);
});

test('어긋난 곳을 하나씩 잡아낸다 (종료 코드 1)', async (t) => {
  const cases = {
    '이전 캐시 버전이 섞인 첫 화면': ['/', () => new Response(`<link href="a.css?v=${version}"><script src="b.js?v=old-1"></script>`, { headers: { ...secure, 'cache-control': 'no-store' } }), /\?v= 가 저장소 캐시 버전/],
    'CSP 에 unsafe-inline': ['/', () => new Response(`<link href="a.css?v=${version}">`, { headers: { ...secure, 'cache-control': 'no-store', 'content-security-policy': "script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'" } }), /unsafe-inline/],
    '보안 헤더가 빠진 첫 화면': ['/', () => new Response(`<link href="a.css?v=${version}">`, { headers: { 'cache-control': 'no-store' } }), /X-Content-Type-Options/],
    '서비스 워커가 이전 버전': ['/sw.js', () => new Response("const CACHE_VERSION = 'old-1';"), /sw\.js 의 CACHE_VERSION/],
    '/auth/me 가 오류': ['/auth/me', () => new Response('error', { status: 500 }), /\/auth\/me 200 JSON/],
    '/auth/me 가 비로그인에게 함대원 표시': ['/auth/me', () => new Response(JSON.stringify({ logged_in: false, features: { communityTools: true, helperTools: true, starmap: true, fleetMember: true } }), { headers: jsonHeaders }), /fleetMember/],
    'AI 상태에서 memberOnly 가 빠짐': ['/api/ai/chat', () => new Response(JSON.stringify({ enabled: true, dailyLimit: 200 }), { headers: jsonHeaders }), /memberOnly:true/],
    'AI 자료가 비로그인에게 열림': ['/data/ai/manifest.json', () => new Response(JSON.stringify({ files: {}, gameVersion: '1' }), { headers: jsonHeaders }), /비로그인에게 401/],
    '공지 API 가 죽음': ['/api/notices?fields=summary', () => new Response('{}', { status: 500, headers: jsonHeaders }), /api\/notices/],
  };
  for (const [name, [route, handler, expected]] of Object.entries(cases)) {
    await t.test(name, async () => {
      const { code, text } = await run({ ...healthy(), [route]: handler });
      assert.equal(code, 1, text);
      const failedLines = text.split('\n').filter((line) => line.startsWith('실패'));
      assert.ok(failedLines.some((line) => expected.test(line)), text);
    });
  }
});

test('네트워크 오류 · 봇 차단은 실패가 아니라 확인 불가(종료 코드 2)', async () => {
  const blocked = await run({ ...healthy(), '/': () => new Response('Just a moment...', { status: 403, headers: { 'cf-mitigated': 'challenge' } }) });
  assert.equal(blocked.code, 2);
  assert.equal(blocked.calls.length, 1);
  const down = await run({ ...healthy(), '/': () => { throw new Error('getaddrinfo ENOTFOUND'); } });
  assert.equal(down.code, 2);
  assert.match(down.text, /확인 불가/);
});
