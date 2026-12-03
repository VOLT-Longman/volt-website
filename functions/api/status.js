import { json, timeoutSignal } from '../_shared/http.js';

// GET /api/status — RSI 공식 상태 페이지의 요약만 돌려준다 (누구나 볼 수 있다).
//
// 원본: https://status.robertsspaceindustries.com/index.json (cState 가 만드는 공개 JSON, 약 1.5 KB).
// 여기서 꺼내는 것은 전체 상태 하나와, 아직 풀리지 않은 공지가 있으면 그 제목·시각·주소뿐이다.
// 본문·설명은 읽지도 넘기지도 않는다.
//
// RSI 에 부담을 주지 않도록 엣지 캐시에 5분 동안 둔다. 원본을 못 받으면 하루 안에 받아 둔 사본을
// stale: true 로 돌려주고, 사본도 없으면 state: 'unknown' 을 돌려준다(화면은 "확인 못 함" + 공식 주소).
// 실패한 뒤 1분 동안은 원본에 다시 묻지 않는다.
export const STATUS_PAGE = 'https://status.robertsspaceindustries.com/';
const FEED_URL = `${STATUS_PAGE}index.json`;
const FRESH_SECONDS = 300;
const STALE_SECONDS = 86400;
const FAIL_SECONDS = 60;
const MAX_FEED_BYTES = 200000;
const MAX_TITLE = 120;

// cState 의 상태 낱말 → 이 사이트의 상태 이름.
const STATE_BY_FEED = Object.freeze({ operational: 'operational', ok: 'operational', disrupted: 'partial', down: 'major', notice: 'maintenance' });
const RANK = Object.freeze({ operational: 0, maintenance: 1, partial: 2, major: 3 });

function feedState(value) {
  return STATE_BY_FEED[String(value ?? '').trim().toLowerCase()] || null;
}

function isoTime(value) {
  const ms = Date.parse(String(value ?? ''));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function officialLink(value) {
  const link = String(value ?? '');
  return link.startsWith(STATUS_PAGE) && link.length <= 300 && !/[\s<>"']/.test(link) ? link : STATUS_PAGE;
}

function latestIncident(systems) {
  let latest = null;
  for (const system of systems) {
    const issues = Array.isArray(system?.unresolvedIssues) ? system.unresolvedIssues : [];
    for (const issue of issues) {
      if (!issue || typeof issue !== 'object') continue;
      const title = String(issue.title ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
      if (!title) continue;
      const time = isoTime(issue.createdAt ?? issue.date ?? issue.lastMod);
      if (!latest || (time && (!latest.time || time > latest.time))) latest = { title, time, link: officialLink(issue.permalink) };
    }
  }
  return latest;
}

// 원본 글(JSON 문자열) → { state, incident }. 모양이 다르면 던진다.
export function parseStatusFeed(text) {
  if (typeof text !== 'string' || !text || text.length > MAX_FEED_BYTES) throw new Error('Status feed size');
  const feed = JSON.parse(text);
  if (!feed || typeof feed !== 'object' || Array.isArray(feed)) throw new Error('Status feed shape');
  const systems = Array.isArray(feed.systems) ? feed.systems.slice(0, 50) : [];
  let state = feedState(feed.summaryStatus);
  if (!state) {
    // 요약 값이 없으면 서비스별 상태 중 가장 나쁜 것을 쓴다. 하나도 못 읽으면 모르는 것이다.
    for (const system of systems) {
      const one = feedState(system?.status);
      if (one && (!state || RANK[one] > RANK[state])) state = one;
    }
  }
  if (!state) throw new Error('Status feed has no known state');
  return { state, incident: latestIncident(systems) };
}

function cacheKey(request, copy) {
  const url = new URL('/api/status', request.url);
  url.searchParams.set('copy', copy);
  return new Request(url.toString(), { method: 'GET' });
}

function answer(body, seconds) {
  return json(body, { cacheControl: `public, max-age=${seconds}` });
}

async function fetchFeed() {
  const response = await fetch(FEED_URL, { headers: { Accept: 'application/json' }, signal: timeoutSignal(5000) });
  if (!response.ok) throw new Error(`Status feed failed: ${response.status}`);
  if (Number(response.headers.get('Content-Length') || 0) > MAX_FEED_BYTES) throw new Error('Status feed size');
  return parseStatusFeed(await response.text());
}

async function staleAnswer(cache, request) {
  const kept = await cache.match(cacheKey(request, 'stale'));
  if (kept) {
    try {
      const body = await kept.json();
      if (body && typeof body.state === 'string') return answer({ ...body, stale: true }, FAIL_SECONDS);
    } catch (_error) { /* a broken copy is the same as no copy */ }
  }
  return answer({ state: 'unknown', incident: null, checkedAt: new Date().toISOString(), stale: false, source: STATUS_PAGE }, FAIL_SECONDS);
}

export async function onRequestGet(context) {
  const { request } = context;
  const cache = caches.default;
  try {
    const fresh = await cache.match(cacheKey(request, 'fresh'));
    if (fresh) return fresh;
    // 방금 실패했으면 원본에 다시 묻지 않는다.
    if (await cache.match(cacheKey(request, 'fail'))) return await staleAnswer(cache, request);
  } catch (error) {
    console.warn('Status cache read failed', error);
  }

  try {
    const parsed = await fetchFeed();
    const body = { state: parsed.state, incident: parsed.incident, checkedAt: new Date().toISOString(), stale: false, source: STATUS_PAGE };
    const response = answer(body, FRESH_SECONDS);
    context.waitUntil(Promise.all([
      cache.put(cacheKey(request, 'fresh'), response.clone()),
      cache.put(cacheKey(request, 'stale'), answer(body, STALE_SECONDS)),
    ]).catch((error) => console.warn('Status cache write failed', error)));
    return response;
  } catch (error) {
    console.warn('Status feed fallback', error);
    try {
      context.waitUntil(cache.put(cacheKey(request, 'fail'), answer({ failed: true }, FAIL_SECONDS)).catch(() => {}));
      return await staleAnswer(cache, request);
    } catch (_error) {
      return answer({ state: 'unknown', incident: null, checkedAt: new Date().toISOString(), stale: false, source: STATUS_PAGE }, FAIL_SECONDS);
    }
  }
}
