// 내 자료 정리(/api/me/data). 로그인한 계정이면 역할이 없어도 쓴다(역할을 잃은 뒤에도 자기 자료는 지울 수 있게).
// - GET: 종류별로 내가 남긴 자료 수와, 지금 다른 사람에게 가려져 있는지(hidden, member-lapses.js)를 돌려준다.
// - DELETE ?kind=ships|builds|loadouts|comments|votes|rsvps|preferences: 그 종류의 내 자료를 모두 지운다. 소유자는 세션에서만 정한다.
//   ships는 보유 함선과 작전 배치를 함께, builds는 내 공유 빌드(그 빌드의 추천·댓글은 0023·0024 트리거가 함께 지운다)를 지운다.
//   votes는 내가 다른 빌드에 누른 추천, preferences는 계정에 저장한 격납고·무역플래너 설정(user_preferences)이다.
//   rsvps는 참가 표시와, 지워진 일정의 참가 표시를 옮겨 둔 보관 사본(event_rsvps_orphan_backup, 0014)을 함께 지운다.
// - DELETE ?kind=all: 위 종류를 모두 지우고, 역할 잃은 회원 기록(member_role_lapses)과 이 계정의 로그인 기록(security_sessions)도
//   모두 지운 뒤 로그인 쿠키를 지운다(모든 기기에서 로그아웃). 계정 표가 따로 없으므로 이것이 이 사이트의 "내 계정 자료 전부 삭제"다.
//   요청 한도 기록(security_limits)은 지우지 않는다(지우면 한도를 되돌리는 길이 된다). 제한 시간이 지나면 정리된다.
// - 표가 아직 없는 종류는 0개로 보고, 지우기도 0개로 끝난다.
import { requireUser } from './rbac.js';
import { error, json, requireDb } from './http.js';
import { enforceRateLimit } from './rate-limit.js';
import { isLapsed } from './member-lapses.js';
import { clearUserSessionCookies } from './discord-auth.js';

const DELETE_RATE_LIMIT = { limit: 10, windowSeconds: 60 };

// 열 이름·표 이름은 여기서만 정한다(요청 값은 SQL에 넣지 않는다).
// count: 수로 세는 표(지운 수도 이 표들에서 센다). remove: 지우는 표(순서대로).
export const MEMBER_DATA_KINDS = Object.freeze({
  ships: { count: ['member_ships'], remove: ['event_ship_assignments', 'member_ships'] },
  builds: { count: ['shared_builds'], remove: ['shared_builds'] },
  loadouts: { count: ['member_loadouts'], remove: ['member_loadouts'] },
  comments: { count: ['build_comments'], remove: ['build_comments'] },
  votes: { count: ['build_votes'], remove: ['build_votes'] },
  rsvps: { count: ['event_rsvps', 'event_rsvps_orphan_backup'], remove: ['event_rsvps', 'event_rsvps_orphan_backup'] },
  preferences: { count: ['user_preferences'], remove: ['user_preferences'] }
});
// kind=all 일 때 종류별 자료 다음에 지우는 계정 기록(이 순서대로, 로그인 기록이 맨 마지막).
const ACCOUNT_TABLES = Object.freeze(['member_role_lapses', 'security_sessions']);
const KIND_NAMES = [...Object.keys(MEMBER_DATA_KINDS), 'all'].join(', ');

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

async function removeFrom(db, table, sub) {
  try {
    return Number((await db.prepare(`DELETE FROM ${table} WHERE user_sub = ?`).bind(sub).run())?.meta?.changes) || 0;
  } catch (caught) {
    if (isMissing(caught, table)) return 0;
    throw caught;
  }
}

async function summary(db, sub) {
  const kinds = {};
  for (const [kind, spec] of Object.entries(MEMBER_DATA_KINDS)) {
    kinds[kind] = 0;
    for (const table of spec.count) kinds[kind] += await countOf(db, table, sub);
  }
  return { kinds, hidden: await isLapsed(db, sub) };
}

async function removeKind(db, kind, sub) {
  const spec = MEMBER_DATA_KINDS[kind];
  let removed = 0;
  for (const table of spec.remove) {
    const changes = await removeFrom(db, table, sub);
    if (spec.count.includes(table)) removed += changes;
  }
  return removed;
}

export async function memberData(request, env) {
  const session = await requireUser(request, env);
  if (session instanceof Response) return session;
  const db = requireDb(env);
  if (request.method === 'GET') return json(await summary(db, session.sub), { cacheControl: 'no-store' });
  if (request.method !== 'DELETE') return error('Method not allowed', 405);
  const kind = new URL(request.url).searchParams.get('kind') || '';
  const everything = kind === 'all';
  if (!everything && !Object.hasOwn(MEMBER_DATA_KINDS, kind)) return error(`kind must be one of ${KIND_NAMES}`, 422);
  const limited = await enforceRateLimit(env, `member-data:${session.sub}`, DELETE_RATE_LIMIT);
  if (limited) return limited;
  if (!everything) {
    const removed = await removeKind(db, kind, session.sub);
    return json({ kind, removed, ...(await summary(db, session.sub)) }, { cacheControl: 'no-store' });
  }
  let removed = 0;
  for (const name of Object.keys(MEMBER_DATA_KINDS)) removed += await removeKind(db, name, session.sub);
  for (const table of ACCOUNT_TABLES) await removeFrom(db, table, session.sub);
  const response = json({ kind, removed, signedOut: true, ...(await summary(db, session.sub)) }, { cacheControl: 'no-store' });
  for (const cookie of clearUserSessionCookies()) response.headers.append('Set-Cookie', cookie);
  return response;
}
