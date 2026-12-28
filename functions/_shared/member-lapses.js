// 역할 잃은 회원 가리기(member_role_lapses, migrations/0025_member_role_lapses.sql).
// - 로그인하거나 역할을 다시 확인할 때(discord-auth.js) 커뮤니티 역할과 함대원 역할이 모두 없으면 줄을 넣고, 하나라도 있으면 지운다.
//   Discord에 묻지 못한 경우(오류·토큰 만료)에는 아무것도 바꾸지 않는다. 역할 연결이 하나도 설정되지 않았으면 기록하지 않는다.
// - 읽는 쪽은 lapseFilter로 "가려진 계정이 아닌 행"만 고른다. 본인 자료(내 빌드·내 함선)에는 쓰지 않는다.
// - 자료는 지우지 않는다. 역할을 다시 받으면 줄이 지워지고 모두 그대로 보인다.
// - 표가 없으면(0025 미적용) 필터는 빈 조건이 되어 예전과 똑같이 동작한다. 확인에 실패해도 예전처럼 보여 준다.
import { communityAccess } from './community-access.js';
import { fleetAccess } from './fleet-access.js';
import { nowIso } from './http.js';

const TABLE_RECHECK_MS = 60 * 1000;
const tableState = new WeakMap();

// 표가 있는지. 있으면 그 DB 객체에 대해 다시 묻지 않고, 없으면 1분마다 다시 확인한다(적용 직후 바로 켜지게).
export async function lapsesReady(db) {
  const known = tableState.get(db);
  if (known?.ready) return true;
  if (known && Date.now() - known.at < TABLE_RECHECK_MS) return false;
  let ready = false;
  try {
    ready = Boolean(await db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'member_role_lapses'").first());
  } catch (_error) { ready = false; }
  tableState.set(db, { ready, at: Date.now() });
  return ready;
}

// column: 자료 행의 소유자 열(예: 'shared_builds.user_sub'). 코드에서 정한 열 이름만 넘긴다(요청 값은 넘기지 않는다).
export function notLapsedSql(column) {
  return `NOT EXISTS (SELECT 1 FROM member_role_lapses lapse WHERE lapse.user_sub = ${column})`;
}

export async function lapseFilter(db, column) {
  return (await lapsesReady(db)) ? notLapsedSql(column) : '1 = 1';
}

export async function isLapsed(db, userSub) {
  if (!userSub || !(await lapsesReady(db))) return false;
  try {
    return Boolean(await db.prepare('SELECT 1 AS found FROM member_role_lapses WHERE user_sub = ?').bind(userSub).first());
  } catch (_error) { return false; }
}

// Discord가 확인해 준 역할 ID 목록으로 기록을 맞춘다. 실패해도 로그인·역할 확인을 막지 않는다.
// sid·checkedAt: 이 확인을 한 로그인과 확인을 시작한 시각(ms). 같은 계정의 다른 로그인이 더 늦게 확인했으면
// 그쪽 결과가 새것이므로 바꾸지 않는다(느린 응답이 방금 역할을 되찾은 회원을 다시 가리지 않게).
export async function recordMembership(db, env, userSub, roleIds, { sid = '', checkedAt = Date.now(), provisioned = false } = {}) {
  if (!userSub || !Array.isArray(roleIds)) return;
  const community = communityAccess(roleIds, env);
  const fleet = fleetAccess(roleIds, env);
  if (!community.configured && !fleet.configured) return;
  try {
    if (!provisioned && !(await lapsesReady(db))) return;
    const newer = 'NOT EXISTS (SELECT 1 FROM security_sessions WHERE user_sub = ? AND id <> ? AND checked_at > ?)';
    if (community.allowed || fleet.allowed) {
      await db.prepare(`DELETE FROM member_role_lapses WHERE user_sub = ? AND ${newer}`).bind(userSub, userSub, sid, checkedAt).run();
    } else {
      await db.prepare(`INSERT OR IGNORE INTO member_role_lapses (user_sub, lapsed_at) SELECT ?, ? WHERE ${newer}`)
        .bind(userSub, nowIso(), userSub, sid, checkedAt).run();
    }
  } catch (caught) {
    console.warn('Member role lapse record failed', { message: String(caught?.message || caught).slice(0, 120) });
  }
}
