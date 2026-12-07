// 내 자료 정리(/api/me/data). 로그인한 계정이면 역할이 없어도 쓴다(역할을 잃은 뒤에도 자기 자료는 지울 수 있게).
// - GET: 종류별로 내가 남긴 자료 수와, 지금 다른 사람에게 가려져 있는지(hidden, member-lapses.js)를 돌려준다.
// - DELETE ?kind=ships|builds|loadouts|comments|rsvps: 그 종류의 내 자료를 모두 지운다. 소유자는 세션에서만 정한다.
//   ships는 보유 함선과 작전 배치를 함께, builds는 내 공유 빌드(그 빌드의 추천·댓글은 0023·0024 트리거가 함께 지운다)를 지운다.
// - 표가 아직 없는 종류는 0개로 보고, 지우기도 0개로 끝난다.
import { requireUser } from './rbac.js';
import { error, json, requireDb } from './http.js';
import { enforceRateLimit } from './rate-limit.js';
import { isLapsed } from './member-lapses.js';

const DELETE_RATE_LIMIT = { limit: 10, windowSeconds: 60 };

// 열 이름·표 이름은 여기서만 정한다(요청 값은 SQL에 넣지 않는다).
export const MEMBER_DATA_KINDS = Object.freeze({
  ships: { count: ['member_ships'], remove: ['event_ship_assignments', 'member_ships'] },
  builds: { count: ['shared_builds'], remove: ['shared_builds'] },
  loadouts: { count: ['member_loadouts'], remove: ['member_loadouts'] },
  comments: { count: ['build_comments'], remove: ['build_comments'] },
  rsvps: { count: ['event_rsvps'], remove: ['event_rsvps'] }
});

function isMissing(caught, table) {
  return new RegExp(`no such table:?\\s*${table}\\b`, 'iu').test(String(caught?.message || caught || ''));
}

async function countOf(db, table, sub) {
  try {
    return Number((await db.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_sub = ?`).bind(sub).first())?.n) || 0;
  } catch (caught) {
    if (isMissing(caught, table)) return 0;
    throw caught;
  }
}

async function summary(db, sub) {
  const kinds = {};
  for (const [kind, spec] of Object.entries(MEMBER_DATA_KINDS)) kinds[kind] = await countOf(db, spec.count[0], sub);
  return { kinds, hidden: await isLapsed(db, sub) };
}

export async function memberData(request, env) {
  const session = await requireUser(request, env);
  if (session instanceof Response) return session;
  const db = requireDb(env);
  if (request.method === 'GET') return json(await summary(db, session.sub), { cacheControl: 'no-store' });
  if (request.method !== 'DELETE') return error('Method not allowed', 405);
  const kind = new URL(request.url).searchParams.get('kind');
  if (!Object.hasOwn(MEMBER_DATA_KINDS, kind || '')) return error('kind must be one of ships, builds, loadouts, comments, rsvps', 422);
  const limited = await enforceRateLimit(env, `member-data:${session.sub}`, DELETE_RATE_LIMIT);
  if (limited) return limited;
  let removed = 0;
  for (const table of MEMBER_DATA_KINDS[kind].remove) {
    try {
      const result = await db.prepare(`DELETE FROM ${table} WHERE user_sub = ?`).bind(session.sub).run();
      if (table === MEMBER_DATA_KINDS[kind].count[0]) removed = Number(result?.meta?.changes) || 0;
    } catch (caught) {
      if (!isMissing(caught, table)) throw caught;
    }
  }
  return json({ kind, removed, ...(await summary(db, session.sub)) }, { cacheControl: 'no-store' });
}
