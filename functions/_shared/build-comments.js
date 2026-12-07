// wave5:build-comments
// 빌드 모음 댓글(/api/builds/<id>/comments). 테이블은 migrations/0024_build_comments.sql이 만든다.
// - 읽기: 누구나, 보이는(숨기지 않은) 빌드의 댓글만. 숨긴 빌드는 빌드 작성자와 운영진 말고는 없는 것과 같다(404).
//   오래된 것부터 최대 100개(가장 최근 100개). 숨긴 댓글은 운영진에게만 hidden:true로 보이고 다른 사람에게는 빠진다.
// - 쓴 사람 이름은 빌드 작성자 이름과 같은 규칙: 쓴 사람이 showName:true 로 고른 경우에만 저장하고(기본은 저장 안 함),
//   로그인한 커뮤니티 멤버(와 운영진)에게만 내보낸다. 손님 응답에는 이름이 없다.
//   누가 썼는지(user_sub)는 어떤 응답에도 싣지 않는다. 내 댓글에만 mine:true
//   (커뮤니티 역할을 잃은 로그인 계정도 자기 댓글에 mine:true 를 받아 지울 수 있다).
// - 쓰기: 커뮤니티 멤버만, JSON 본문 { body, showName? }, 앞뒤 공백을 뺀 1~500자 평문, 분당 10개. 없거나 숨긴 빌드에는 404.
//   글 모양을 몰래 바꾸는 보이지 않는 글자(방향 덮어쓰기, 폭 없는 글자, C1 제어 문자)는 받지 않는다(422).
// - 삭제: 쓴 사람은 자기 댓글을 지운다. 운영진(빌드 추천·숨김과 같은 requireAdmin 기준: 관리자 세션)은 숨김·숨김 해제·삭제를 한다.
// - build_comments가 아직 없으면(0024 미적용) 읽기는 { comments: [], commenting: false }, 쓰기·삭제는 503 + code.
//   목록·상세(shared-builds.js)도 그때는 commentCount를 싣지 않으므로 화면은 지금과 똑같다.
import { getAdminIdentity } from './auth.js';
import { error, isJsonRequest, json, nowIso, requireDb } from './http.js';
import { enforceRateLimit } from './rate-limit.js';
import { readUserSession } from './discord-auth.js';
import { requireCommunityMember, requireUser } from './rbac.js';
import { InputError, hasControl, readLimitedJson } from './member-loadouts.js';
import { BUILD_ID, GUEST_CACHE, authorSnapshot, isMissingComments, isMissingTable } from './shared-builds.js';
import { isLapsed, lapseFilter, lapsesReady, notLapsedSql } from './member-lapses.js';

export const MAX_COMMENT_LENGTH = 500;
export const COMMENT_LIST_LIMIT = 100;
// 15자리까지만(Number.MAX_SAFE_INTEGER 안쪽) 받아 Number(cid)가 다른 id로 반올림되지 않게 한다.
const COMMENT_ID = /^[1-9]\d{0,14}$/u;
// 보이지 않게 글 모양을 바꾸는 글자: C1 제어, 폭 없는 글자·LRM/RLM, 방향 덮어쓰기·격리, BOM.
const INVISIBLE = /[\u0080-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u;
const MAX_BODY_BYTES = 4000;
const POST_RATE_LIMIT = { limit: 10, windowSeconds: 60 };
const DELETE_RATE_LIMIT = { limit: 30, windowSeconds: 60 };
const UNAVAILABLE_CODE = 'build_comments_unavailable';
const COLUMNS = 'id, user_sub, author_name, body, created_at, hidden';

function commentsUnavailable() {
  return json({ error: '빌드 댓글을 아직 사용할 수 없습니다.', code: UNAVAILABLE_CODE, commenting: false }, { status: 503 });
}

function buildsUnavailable() {
  return json({ error: '빌드 모음을 아직 사용할 수 없습니다.', code: 'shared_builds_unavailable', available: false }, { status: 503 });
}

// 관리자 화면에서 빌드 추천·숨김을 바꿀 수 있는 사람(requireAdmin과 같은 확인). 확인할 수 없으면 운영진이 아닌 것으로 본다.
async function readStaff(request, env) {
  try { return (await getAdminIdentity(request, env)) || null; } catch (_error) { return null; }
}

// 평문만: 줄바꿈은 \n 하나로 맞추고 세 줄 넘게 빈 줄은 줄인다. 탭은 띄어쓰기로, 다른 제어 문자는 받지 않는다.
export function cleanCommentBody(value) {
  if (typeof value !== 'string') throw new InputError('body is required');
  const text = value.replace(/\r\n?/gu, '\n').replace(/\t/gu, ' ').replace(/\n{3,}/gu, '\n\n').trim();
  if (!text) throw new InputError('body is required');
  if (text.length > MAX_COMMENT_LENGTH) throw new InputError(`body is too long (max ${MAX_COMMENT_LENGTH} characters)`);
  if (hasControl(text.replace(/\n/gu, '')) || INVISIBLE.test(text)) throw new InputError('body has invalid characters');
  return text;
}

// mineSub: 로그인한 계정의 sub(커뮤니티 역할이 없어도). 내 댓글 표시에만 쓰고 이름 공개와는 상관없다.
function commentOf(row, viewer, staff, mineSub = viewer?.sub) {
  const item = {
    id: String(row.id),
    body: row.body || '',
    // 이름: 로그인한 커뮤니티 멤버와 운영진에게만(빌드 작성자 이름과 같은 규칙). 역할 잃은 회원의 이름은 운영진에게만.
    author: (viewer || staff) && row.author_name && (staff || Number(row.author_lapsed) !== 1) ? row.author_name : null,
    createdAt: row.created_at || '',
  };
  if (mineSub && row.user_sub === mineSub) item.mine = true;
  if (staff) item.hidden = Number(row.hidden) === 1;
  return item;
}

async function visibleCount(db, id) {
  return Number((await db.prepare('SELECT count(*) AS n FROM build_comments WHERE build_id = ? AND hidden = 0').bind(id).first())?.n) || 0;
}

// GET /api/builds/<id>/comments
export async function listComments(request, env, id) {
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  // 세션은 한 번만 읽는다. 이름은 커뮤니티 멤버(viewer)에게만, mine 은 로그인한 계정(user)이면 누구나.
  // 세션을 읽지 못하면 손님으로 본다(readViewer 와 같음).
  const [user, staff] = await Promise.all([readUserSession(request, env).catch(() => null), readStaff(request, env)]);
  const viewer = user?.communityAccess?.allowed === true ? user : null;
  const cacheControl = user || staff ? 'no-store' : GUEST_CACHE;
  const off = () => json({ comments: [], commenting: false }, { cacheControl });
  const db = requireDb(env);
  let rows;
  try {
    const build = await db.prepare('SELECT user_sub, hidden FROM shared_builds WHERE id = ?').bind(id).first();
    if (!build || (Number(build.hidden) === 1 && !staff && build.user_sub !== viewer?.sub)) return error('Not found', 404);
    // 역할 잃은 회원의 빌드는 숨겨진 빌드처럼 본인·운영진 말고는 없는 것과 같다.
    if (!staff && build.user_sub !== user?.sub && await isLapsed(db, build.user_sub)) return error('Not found', 404);
    const lapsedColumn = (await lapsesReady(db)) ? `, NOT ${notLapsedSql('build_comments.user_sub')} AS author_lapsed` : '';
    // 가장 최근 100개를 (build_id, hidden, created_at) 인덱스로 고른 뒤 오래된 것부터 놓는다(운영진은 build_id 앞부분만 쓴다).
    rows = (await db.prepare(`SELECT ${COLUMNS}${lapsedColumn} FROM build_comments WHERE build_id = ?${staff ? '' : ' AND hidden = 0'}
      ORDER BY created_at DESC, id DESC LIMIT ?`).bind(id, COMMENT_LIST_LIMIT).all()).results || [];
  } catch (caught) {
    if (isMissingTable(caught) || isMissingComments(caught)) return off();
    throw caught;
  }
  rows.reverse();
  const shown = rows.filter((row) => Number(row.hidden) !== 1).length;
  const count = rows.length < COMMENT_LIST_LIMIT ? shown : await visibleCount(db, id);
  return json({
    commenting: true, member: Boolean(viewer), staff: Boolean(staff), count, limit: COMMENT_LIST_LIMIT, maxLength: MAX_COMMENT_LENGTH,
    comments: rows.map((row) => commentOf(row, viewer, staff, user?.sub)),
  }, { cacheControl });
}

// POST /api/builds/<id>/comments { body, showName? } — 커뮤니티 멤버만. 이름은 showName:true 일 때만 저장. 답: 201 { comment, count }
export async function postComment(request, env, id) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  if (!isJsonRequest(request)) return error('Content-Type must be application/json', 415);
  const limited = await enforceRateLimit(env, `build-comments:${session.sub}`, POST_RATE_LIMIT);
  if (limited) return limited;
  let text; let author = null;
  try {
    const body = await readLimitedJson(request, MAX_BODY_BYTES);
    text = cleanCommentBody(body.body);
    if (body.showName !== undefined && typeof body.showName !== 'boolean') throw new InputError('showName must be true or false');
    if (body.showName === true) author = authorSnapshot(session);
  } catch (caught) {
    if (caught instanceof InputError) return error(caught.message, caught.status);
    throw caught;
  }
  const db = requireDb(env);
  let row; let count;
  try {
    // 빌드가 있고 숨겨지지 않았을 때만 넣는다(확인과 쓰기를 한 문장으로).
    row = await db.prepare(`INSERT INTO build_comments (build_id, user_sub, author_name, body, created_at)
      SELECT id, ?, ?, ?, ? FROM shared_builds WHERE id = ? AND hidden = 0 AND ${await lapseFilter(db, 'shared_builds.user_sub')}
      RETURNING ${COLUMNS}`).bind(session.sub, author, text, nowIso(), id).first();
    if (row) count = await visibleCount(db, id);
  } catch (caught) {
    if (isMissingTable(caught)) return buildsUnavailable();
    if (isMissingComments(caught)) return commentsUnavailable();
    throw caught;
  }
  if (!row) return error('Not found', 404);
  return json({ comment: commentOf(row, session, null), count }, { status: 201 });
}

// DELETE /api/builds/<id>/comments/<cid> — 쓴 사람(자기 댓글) 또는 운영진.
// PUT    /api/builds/<id>/comments/<cid> { hidden } — 운영진만(숨김 · 숨김 해제).
export async function changeComment(request, env, id, cid) {
  const staff = await readStaff(request, env);
  let session = null;
  if (!staff) {
    session = await requireUser(request, env);
    if (session instanceof Response) return session;
  }
  if (!BUILD_ID.test(String(id || '')) || !COMMENT_ID.test(String(cid || ''))) return error('Not found', 404);
  if (request.method === 'PUT' && !staff) return error('Forbidden', 403);
  if (!staff) {
    const limited = await enforceRateLimit(env, `build-comments-delete:${session.sub}`, DELETE_RATE_LIMIT);
    if (limited) return limited;
  }
  let hidden = null;
  if (request.method === 'PUT') {
    try {
      const body = await readLimitedJson(request, MAX_BODY_BYTES);
      if (typeof body.hidden !== 'boolean') throw new InputError('hidden must be true or false');
      hidden = body.hidden ? 1 : 0;
    } catch (caught) {
      if (caught instanceof InputError) return error(caught.message, caught.status);
      throw caught;
    }
  }
  const db = requireDb(env);
  try {
    if (hidden !== null) {
      const row = await db.prepare(`UPDATE build_comments SET hidden = ? WHERE id = ? AND build_id = ? RETURNING ${COLUMNS}`).bind(hidden, Number(cid), id).first();
      if (!row) return error('Not found', 404);
      return json({ comment: commentOf(row, null, staff), count: await visibleCount(db, id) });
    }
    // 운영진이 아니면 자기 댓글만 지운다. 남의 댓글은 없는 것과 똑같이 404.
    const result = staff
      ? await db.prepare('DELETE FROM build_comments WHERE id = ? AND build_id = ?').bind(Number(cid), id).run()
      : await db.prepare('DELETE FROM build_comments WHERE id = ? AND build_id = ? AND user_sub = ?').bind(Number(cid), id, session.sub).run();
    if (!Number(result?.meta?.changes)) return error('Not found', 404);
    return json({ deleted: String(cid), count: await visibleCount(db, id) });
  } catch (caught) {
    if (isMissingComments(caught)) return commentsUnavailable();
    throw caught;
  }
}
