// wave2b:builds
// 빌드 모음(/api/builds)과 운영진 추천(/api/admin/builds).
// - 목록·상세는 누구나 본다. 숨겨진 빌드(hidden)는 공개 목록·상세에서 빠지고 작성자 본인에게만 보인다.
// - 공개·수정·삭제는 커뮤니티 멤버(requireCommunityMember)가 자기 빌드에만 한다. 소유자는 세션에서만 정한다.
// - 운영진 추천·숨김은 관리자(requireAdmin: 관리자 비밀번호 또는 ADMIN_DISCORD_ROLES 역할의 Discord 계정)만 바꾼다. 라우트가 먼저 확인한다.
// - 작성자 이름: 작성자가 "이름 표시"를 고른 빌드만 저장하고, 로그인한 커뮤니티 멤버에게만 내보낸다. 손님 응답에는 이름이 없다.
// - 구성(payload) 검사는 계정 로드아웃과 같은 함수(cleanPayload)를 쓴다.
// 테이블(shared_builds)은 migrations/0022_shared_builds.sql이 만든다. 운영 D1에 아직 없으면 조회는 available:false,
// 쓰기는 503 + code로 답하고 화면은 조용히 숨긴다.
// wave4:build-votes — 멤버 추천(build_votes, migrations/0023_build_votes.sql).
// - 추천·추천 취소는 커뮤니티 멤버만, 자기 빌드·숨겨진 빌드는 안 된다. 같은 요청을 다시 보내도 결과는 같다.
// - 목록·상세는 추천 수(votes)와, 로그인한 멤버에게는 내가 추천했는지(voted)를 싣는다. 누가 추천했는지는 내보내지 않는다.
// - build_votes가 아직 없으면(0023 미적용) 목록·상세는 추천 없이 예전과 똑같이 답하고 추천 쓰기는 503 + code.
// wave5:build-comments — 멤버 댓글(build_comments, migrations/0024_build_comments.sql). 댓글 읽기·쓰기 규칙은 build-comments.js.
// - 목록·상세는 댓글 테이블이 있을 때만 commenting:true와 빌드별 commentCount(숨긴 댓글 제외)를 싣는다.
// 역할 잃은 회원(member-lapses.js)의 빌드는 숨겨진 빌드처럼 다른 사람의 목록·상세·추천에서 빠진다. 자료는 지우지 않는다.
import { readUserSession } from './discord-auth.js';
import { requireCommunityMember } from './rbac.js';
import { createId, error, isJsonRequest, json, nowIso, requireDb } from './http.js';
import { enforceRateLimit } from './rate-limit.js';
import { isLapsed, lapseFilter } from './member-lapses.js';
import { InputError, cleanPayload, cleanShip, hasControl, isMissingTable as isMissingLoadoutTable, readLimitedJson } from './member-loadouts.js';

export const SHARED_BUILD_LIMIT = 20;
export const PAGE_SIZE = 24;
export const PURPOSES = Object.freeze(['combat', 'cargo', 'mining', 'exploration', 'rescue', 'racing', 'other']);
export const MAX_TITLE_LENGTH = 60;
export const MAX_DESCRIPTION_LENGTH = 300;
export const MAX_PICK_NOTE_LENGTH = 200;
const MAX_AUTHOR_LENGTH = 40;
const MAX_PAGE = 100;
const MAX_BODY_LENGTH = 20000;
const MAX_SHIP_FACETS = 400;
export const BUILD_ID = /^build-[0-9a-f-]{36}$/u;
const LOADOUT_ID = /^loadout-[0-9a-f-]{36}$/u;
const SHIP_ID = /^[a-z0-9_]{1,80}$/u;
const GAME_BUILD = /^\d{1,4}\.\d{1,4}\.\d{1,6}\.\d{1,12}$/u;
const WRITE_RATE_LIMIT = { limit: 20, windowSeconds: 60 };
const PUBLISH_RATE_LIMIT = { limit: 10, windowSeconds: 600 };
const UNAVAILABLE_CODE = 'shared_builds_unavailable';
const VOTES_UNAVAILABLE_CODE = 'build_votes_unavailable';
const VOTE_RATE_LIMIT = { limit: 30, windowSeconds: 60 };
export const POPULAR_LIMIT = 3;
const SORTS = Object.freeze(['new', 'votes']);
// 손님 응답에는 이름·내 빌드 표시가 없으므로 브라우저가 잠깐(30초) 다시 쓰게 한다. 로그인한 멤버 응답은 저장하지 않는다.
export const GUEST_CACHE = 'private, max-age=30';
const COLUMNS = 'id, user_sub, author_name, ship_id, title, description, purpose, changed_count, game_build, staff_pick, pick_note, hidden, created_at, updated_at';

export function isMissingTable(caught) {
  return /no such table:?\s*shared_builds/iu.test(String(caught?.message || caught || ''));
}

export function isMissingVotes(caught) {
  return /no such table:?\s*build_votes/iu.test(String(caught?.message || caught || ''));
}

export function isMissingComments(caught) {
  return /no such table:?\s*build_comments/iu.test(String(caught?.message || caught || ''));
}

// 보이는 댓글(숨김 제외) 수를 빌드 묶음에 한 번에 센다(GROUP BY 한 번, 빌드마다 따로 묻지 않는다).
// build_comments가 아직 없으면(0024 미적용) null → 응답에 싣지 않고 예전과 똑같이 답한다.
async function commentCounts(db, ids) {
  const unique = [...new Set(ids)];
  try {
    if (!unique.length) {
      // 빈 목록이어도 테이블이 있는지는 알아야 화면이 댓글을 켤 수 있다(주 키로 한 행만 본다).
      await db.prepare('SELECT 1 FROM build_comments LIMIT 1').all();
      return new Map();
    }
    const rows = (await db.prepare(`SELECT build_id, count(*) AS n FROM build_comments WHERE build_id IN (${unique.map(() => '?').join(', ')}) AND hidden = 0 GROUP BY build_id`)
      .bind(...unique).all()).results || [];
    return new Map(rows.map((row) => [row.build_id, Number(row.n) || 0]));
  } catch (caught) {
    if (isMissingComments(caught)) return null;
    throw caught;
  }
}

function withCommentCount(item, counts) {
  if (counts) item.commentCount = counts.get(item.id) || 0;
  return item;
}

// 추천 수와 (로그인한 멤버면) 내가 추천했는지를 함께 고르는 열. 기본 키(build_id, user_sub)로 센다.
function voteColumns(viewer) {
  const votes = ', (SELECT count(*) FROM build_votes v WHERE v.build_id = shared_builds.id) AS votes';
  if (!viewer) return { sql: votes, binds: [] };
  return { sql: `${votes}, EXISTS (SELECT 1 FROM build_votes v WHERE v.build_id = shared_builds.id AND v.user_sub = ?) AS voted`, binds: [viewer.sub] };
}

// 추천 열을 붙여 먼저 묻고, build_votes가 아직 없으면 추천 없이 다시 묻는다(0023 미적용 운영 D1에서도 지금처럼 동작).
async function withVotes(run) {
  try {
    return { voting: true, value: await run(true) };
  } catch (caught) {
    if (!isMissingVotes(caught)) throw caught;
    return { voting: false, value: await run(false) };
  }
}

function votesUnavailable() {
  return json({ error: '빌드 추천을 아직 사용할 수 없습니다.', code: VOTES_UNAVAILABLE_CODE, available: false }, { status: 503 });
}

function unavailable() {
  return json({ error: '빌드 모음을 아직 사용할 수 없습니다.', code: UNAVAILABLE_CODE, available: false }, { status: 503 });
}

function inputFailure(caught) {
  if (caught instanceof InputError) return error(caught.message, caught.status);
  throw caught;
}

function cleanText(value, label, max, { required = false, multiline = false } = {}) {
  let text = String(value ?? '').trim();
  if (multiline) text = text.replace(/\r\n?/gu, '\n').replace(/\n{3,}/gu, '\n\n');
  if (required && !text) throw new InputError(`${label} is required`);
  if (text.length > max) throw new InputError(`${label} is too long (max ${max} characters)`);
  if (hasControl(multiline ? text.replace(/\n/gu, '') : text)) throw new InputError(`${label} has invalid characters`);
  return text;
}

function cleanPurpose(value) {
  const purpose = String(value ?? '').trim();
  if (!PURPOSES.includes(purpose)) throw new InputError('purpose is invalid');
  return purpose;
}

function cleanGameBuild(value) {
  if (value === undefined || value === null || value === '') return null;
  const build = String(value).trim();
  if (!GAME_BUILD.test(build)) throw new InputError('gameBuild is invalid');
  return build;
}

// 이름 표시를 고른 경우에만 세션의 Discord 표시 이름을 잘라 저장한다(제어 문자는 뺀다).
export function authorSnapshot(session) {
  const name = [...String(session.display_name || session.username || '')].filter((character) => !hasControl(character)).join('').trim().slice(0, MAX_AUTHOR_LENGTH);
  return name || null;
}

// 손님·커뮤니티 멤버가 아닌 계정은 null. 세션을 읽지 못해도 목록은 손님으로 보여 준다.
export async function readViewer(request, env) {
  try {
    const session = await readUserSession(request, env);
    return session?.communityAccess?.allowed === true ? session : null;
  } catch (_error) { return null; }
}

function itemOf(row, viewer, { payload = false, staff = false } = {}) {
  const item = {
    id: row.id, ship: row.ship_id, title: row.title, description: row.description || '', purpose: row.purpose,
    gameBuild: row.game_build || null, changed: Number(row.changed_count) || 0,
    staffPick: Number(row.staff_pick) === 1, pickNote: Number(row.staff_pick) === 1 ? row.pick_note || '' : '',
    // 이름은 작성자가 고른 경우에만 있고, 로그인한 커뮤니티 멤버(또는 관리자 화면)에게만 보낸다.
    author: (viewer || staff) && row.author_name ? row.author_name : null,
    createdAt: row.created_at || '', updatedAt: row.updated_at || '',
  };
  // 추천 열이 있을 때만(0023 적용 후) 싣는다. 누가 추천했는지는 싣지 않는다.
  if (row.votes !== undefined && row.votes !== null) item.votes = Number(row.votes) || 0;
  if (viewer && row.voted !== undefined && row.voted !== null) item.voted = Number(row.voted) === 1;
  if (viewer && row.user_sub === viewer.sub) Object.assign(item, { mine: true, hidden: Number(row.hidden) === 1, showName: Boolean(row.author_name) });
  if (staff) item.hidden = Number(row.hidden) === 1;
  if (payload) {
    try { item.payload = JSON.parse(row.payload_json); } catch (_error) { item.payload = { overrides: {}, off: {}, operation: {} }; }
  }
  return item;
}

function pageOf(params) {
  const page = Number.parseInt(params.get('page') || '1', 10);
  return Number.isSafeInteger(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1;
}

// GET /api/builds?ship=&purpose=&pick=1&sort=new|votes&page=  ·  ?mine=1 (내 빌드, 숨겨진 것 포함 — 커뮤니티 멤버만)
// 함선을 고르면 첫 쪽에 그 함선의 인기 빌드(추천 1개 이상, 많은 순 최대 3개)를 popular로 함께 싣는다.
export async function listBuilds(request, env) {
  const params = new URL(request.url).searchParams;
  const mine = params.get('mine') === '1';
  let viewer;
  if (mine) {
    viewer = await requireCommunityMember(request, env);
    if (viewer instanceof Response) return viewer;
  } else viewer = await readViewer(request, env);
  const where = [];
  const binds = [];
  const db = requireDb(env);
  // 역할 잃은 회원의 빌드는 다른 사람의 목록·인기·함선 칸에서 뺀다(내 빌드 목록에는 그대로).
  const visible = mine ? null : await lapseFilter(db, 'shared_builds.user_sub');
  if (mine) { where.push('user_sub = ?'); binds.push(viewer.sub); } else where.push('hidden = 0', visible);
  const ship = String(params.get('ship') || '').toLowerCase();
  if (SHIP_ID.test(ship)) { where.push('ship_id = ?'); binds.push(ship); }
  const purpose = String(params.get('purpose') || '');
  if (PURPOSES.includes(purpose)) { where.push('purpose = ?'); binds.push(purpose); }
  if (params.get('pick') === '1') where.push('staff_pick = 1');
  const sort = SORTS.includes(params.get('sort')) ? params.get('sort') : 'new';
  const page = pageOf(params);
  let rows; let ships = null; let count = null; let popular = null; let voting = false;
  try {
    ({ voting, value: { rows, popular } } = await withVotes(async (votes) => {
      const extra = votes ? voteColumns(viewer) : { sql: '', binds: [] };
      // 추천 열이 없으면(0023 미적용) 추천 순 정렬은 최신순으로 돌아간다.
      const order = votes && sort === 'votes' ? 'votes DESC, created_at DESC, id' : 'created_at DESC, id';
      const listed = (await db.prepare(`SELECT ${COLUMNS}${extra.sql} FROM shared_builds WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`)
        .bind(...extra.binds, ...binds, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE).all()).results || [];
      let top = null;
      if (votes && !mine && page === 1 && SHIP_ID.test(ship)) {
        // 아래 목록과 같은 조건(숨김 제외 · 함선 · 목적 · 운영진 추천만)을 그대로 쓴다. 목록에 없는 빌드가 인기 칸에 나오지 않게.
        top = (await db.prepare(`SELECT * FROM (SELECT ${COLUMNS}${extra.sql} FROM shared_builds WHERE ${where.join(' AND ')})
          WHERE votes > 0 ORDER BY votes DESC, created_at DESC, id LIMIT ?`).bind(...extra.binds, ...binds, POPULAR_LIMIT).all()).results || [];
      }
      return { rows: listed, popular: top };
    }));
    if (mine) count = Number((await db.prepare('SELECT count(*) AS n FROM shared_builds WHERE user_sub = ?').bind(viewer.sub).first())?.n) || 0;
    else ships = ((await db.prepare(`SELECT ship_id, count(*) AS n FROM shared_builds WHERE hidden = 0 AND ${visible} GROUP BY ship_id ORDER BY ship_id LIMIT ?`).bind(MAX_SHIP_FACETS).all()).results || [])
      .map((row) => ({ ship: row.ship_id, count: Number(row.n) || 0 }));
  } catch (caught) {
    // 화면이 처음 묻는 요청이다. 오류 상태로 답하면 브라우저 콘솔에 실패가 남으므로 200 + available:false로 알린다.
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, items: [] }, { cacheControl: viewer ? 'no-store' : GUEST_CACHE });
    throw caught;
  }
  const shown = rows.slice(0, PAGE_SIZE);
  const counts = await commentCounts(db, [...shown, ...(popular || [])].map((row) => row.id));
  const body = { available: true, member: Boolean(viewer), page, pageSize: PAGE_SIZE, hasMore: rows.length > PAGE_SIZE, items: shown.map((row) => withCommentCount(itemOf(row, viewer), counts)) };
  if (voting) Object.assign(body, { voting: true, sort });
  if (counts) body.commenting = true;
  if (popular) body.popular = popular.map((row) => withCommentCount(itemOf(row, viewer), counts));
  if (ships) body.ships = ships;
  if (mine) Object.assign(body, { count, limit: SHARED_BUILD_LIMIT });
  return json(body, { cacheControl: viewer ? 'no-store' : GUEST_CACHE });
}

// GET /api/builds/<id> — 구성(payload)까지. 숨겨진 빌드는 작성자 본인 말고는 없는 것과 같다(404).
export async function getBuild(request, env, id) {
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  // 세션은 한 번만 읽는다. 이름·추천은 커뮤니티 멤버(viewer)에게만, 역할 잃은 회원 가리기의 본인 예외는 로그인한 계정(session)이면 누구나.
  let session = null;
  try { session = await readUserSession(request, env); } catch (_error) { session = null; }
  const viewer = session?.communityAccess?.allowed === true ? session : null;
  let row; let voting = false;
  const db = requireDb(env);
  try {
    ({ voting, value: row } = await withVotes((votes) => {
      const extra = votes ? voteColumns(viewer) : { sql: '', binds: [] };
      return db.prepare(`SELECT ${COLUMNS}, payload_json${extra.sql} FROM shared_builds WHERE id = ?`).bind(...extra.binds, id).first();
    }));
  } catch (caught) {
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE }, { cacheControl: 'no-store' });
    throw caught;
  }
  if (!row || (Number(row.hidden) === 1 && row.user_sub !== viewer?.sub)) return error('Not found', 404);
  if (row.user_sub !== session?.sub && await isLapsed(db, row.user_sub)) return error('Not found', 404);
  const counts = await commentCounts(db, [row.id]);
  const body = { available: true, item: withCommentCount(itemOf(row, viewer, { payload: true }), counts) };
  if (voting) body.voting = true;
  if (counts) body.commenting = true;
  return json(body, { cacheControl: viewer ? 'no-store' : GUEST_CACHE });
}

// 계정 로드아웃에서 공개: 그 멤버의 저장본만 읽고 같은 검사를 다시 거친다.
async function payloadFromAccount(db, session, loadoutId) {
  if (!LOADOUT_ID.test(String(loadoutId || ''))) throw new InputError('fromLoadout is invalid');
  let row;
  try {
    row = await db.prepare('SELECT ship_id, payload_json FROM member_loadouts WHERE id = ? AND user_sub = ?').bind(loadoutId, session.sub).first();
  } catch (caught) {
    if (isMissingLoadoutTable(caught)) row = null;
    else throw caught;
  }
  if (!row) throw new InputError('Saved loadout not found', 404);
  let stored;
  try { stored = JSON.parse(row.payload_json); } catch (_error) { stored = {}; }
  return { ship: cleanShip(row.ship_id), ...cleanPayload(stored && typeof stored === 'object' ? stored : {}) };
}

const INSERT_SQL = `INSERT INTO shared_builds (id, user_sub, author_name, ship_id, title, description, purpose, payload_json, changed_count, game_build, created_at, updated_at)
  SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
  WHERE (SELECT count(*) FROM shared_builds WHERE user_sub = ?) < ?
  RETURNING ${COLUMNS}`;

// POST /api/builds — 지금 구성(ship · overrides · off · operation) 또는 계정 로드아웃(fromLoadout)을 공개한다.
export async function publishBuild(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(env, `shared-builds:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  const db = requireDb(env);
  let fields;
  try {
    const body = await readLimitedJson(request, MAX_BODY_LENGTH);
    fields = {
      title: cleanText(body.title, 'title', MAX_TITLE_LENGTH, { required: true }),
      description: cleanText(body.description, 'description', MAX_DESCRIPTION_LENGTH, { multiline: true }),
      purpose: cleanPurpose(body.purpose),
      gameBuild: cleanGameBuild(body.gameBuild),
      author: body.showName === true ? authorSnapshot(session) : null,
    };
    Object.assign(fields, body.fromLoadout !== undefined ? await payloadFromAccount(db, session, body.fromLoadout) : { ship: cleanShip(body.ship), ...cleanPayload(body) });
  } catch (caught) { return inputFailure(caught); }
  // 공개 횟수 제한은 검사를 통과한 요청만 센다(입력을 고쳐 다시 보내는 것은 위의 분당 제한만 받는다).
  const publishLimited = await enforceRateLimit(env, `shared-builds-publish:${session.sub}`, PUBLISH_RATE_LIMIT);
  if (publishLimited) return publishLimited;
  const timestamp = nowIso();
  let row;
  try {
    row = await db.prepare(INSERT_SQL).bind(createId('build'), session.sub, fields.author, fields.ship, fields.title, fields.description, fields.purpose,
      fields.payloadJson, Object.keys(fields.payload.overrides).length, fields.gameBuild, timestamp, timestamp, session.sub, SHARED_BUILD_LIMIT).first();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  if (!row) return json({ error: `빌드 모음에는 한 사람이 ${SHARED_BUILD_LIMIT}개까지 공개할 수 있습니다.`, code: 'limit', limit: SHARED_BUILD_LIMIT }, { status: 409 });
  return json({ item: itemOf(row, session) }, { status: 201 });
}

// PUT /api/builds/<id> — 작성자 본인만. 구성을 바꾸면 운영진 추천은 풀린다(추천은 그때의 구성에 대한 것이므로).
export async function updateBuild(request, env, id) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  const limited = await enforceRateLimit(env, `shared-builds:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  const change = { title: null, description: null, purpose: null, showName: -1, author: null, payloadJson: null, changed: null, gameBuild: null };
  try {
    const body = await readLimitedJson(request, MAX_BODY_LENGTH);
    if (body.title !== undefined) change.title = cleanText(body.title, 'title', MAX_TITLE_LENGTH, { required: true });
    if (body.description !== undefined) change.description = cleanText(body.description, 'description', MAX_DESCRIPTION_LENGTH, { multiline: true });
    if (body.purpose !== undefined) change.purpose = cleanPurpose(body.purpose);
    if (body.showName !== undefined) { change.showName = body.showName === true ? 1 : 0; change.author = body.showName === true ? authorSnapshot(session) : null; }
    if (body.overrides !== undefined || body.off !== undefined || body.operation !== undefined) {
      const { payload, payloadJson } = cleanPayload(body);
      change.payloadJson = payloadJson;
      change.changed = Object.keys(payload.overrides).length;
      change.gameBuild = cleanGameBuild(body.gameBuild);
    }
    if (Object.entries(change).every(([key, value]) => (key === 'showName' ? value === -1 : value === null))) throw new InputError('Nothing to update');
  } catch (caught) { return inputFailure(caught); }
  let row;
  try {
    row = await requireDb(env).prepare(`UPDATE shared_builds SET
        title = COALESCE(?, title), description = COALESCE(?, description), purpose = COALESCE(?, purpose),
        author_name = CASE ? WHEN 1 THEN ? WHEN 0 THEN NULL ELSE author_name END,
        payload_json = COALESCE(?, payload_json), changed_count = COALESCE(?, changed_count),
        game_build = CASE WHEN ? IS NULL THEN game_build ELSE ? END,
        staff_pick = CASE WHEN ? IS NULL THEN staff_pick ELSE 0 END,
        pick_note = CASE WHEN ? IS NULL THEN pick_note ELSE '' END,
        updated_at = ?
      WHERE id = ? AND user_sub = ? RETURNING ${COLUMNS}`)
      .bind(change.title, change.description, change.purpose, change.showName, change.author, change.payloadJson, change.changed,
        change.payloadJson, change.gameBuild, change.payloadJson, change.payloadJson, nowIso(), id, session.sub).first();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  // 다른 멤버의 빌드는 없는 것과 똑같이 404.
  if (!row) return error('Not found', 404);
  return json({ item: itemOf(row, session) });
}

// DELETE /api/builds/<id> — 작성자 본인만.
export async function deleteBuild(request, env, id) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  const limited = await enforceRateLimit(env, `shared-builds:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  let result;
  try {
    result = await requireDb(env).prepare('DELETE FROM shared_builds WHERE id = ? AND user_sub = ?').bind(id, session.sub).run();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  if (!Number(result?.meta?.changes)) return error('Not found', 404);
  return json({ deleted: id });
}

// POST /api/builds/<id>/vote (추천) · DELETE (추천 취소) — 커뮤니티 멤버만. 몇 번을 보내도 결과는 같다.
// 자기 빌드는 403, 없거나 숨겨진 빌드는 404. 답: { id, voted, votes }
export async function voteBuild(request, env, id, add) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  // 다른 쓰기와 같이 JSON 요청만 받는다(다른 사이트의 단순 폼 요청을 막는 한 겹 더).
  if (!isJsonRequest(request)) return error('Content-Type must be application/json', 415);
  const limited = await enforceRateLimit(env, `build-votes:${session.sub}`, VOTE_RATE_LIMIT);
  if (limited) return limited;
  const db = requireDb(env);
  try {
    const build = await db.prepare('SELECT user_sub, hidden FROM shared_builds WHERE id = ?').bind(id).first();
    if (!build) return error('Not found', 404);
    // 역할 잃은 회원의 빌드도 숨겨진 빌드와 같이 다룬다.
    const hidden = Number(build.hidden) === 1 || await isLapsed(db, build.user_sub);
    // 숨겨진 빌드: 추천은 404. 취소는 이미 추천한 멤버만 할 수 있게 하고(지운 행이 없으면 404),
    // 그래서 추천한 적 없는 멤버에게는 숨겨진 빌드가 있다는 것이 드러나지 않는다.
    if (hidden && add) return error('Not found', 404);
    if (build.user_sub === session.sub) return json({ error: '자신이 공개한 빌드는 추천할 수 없습니다.', code: 'own_build' }, { status: 403 });
    if (hidden) {
      const removed = await db.prepare('DELETE FROM build_votes WHERE build_id = ? AND user_sub = ?').bind(id, session.sub).run();
      if (!Number(removed?.meta?.changes)) return error('Not found', 404);
    } else if (add) {
      // 조건을 INSERT에도 다시 건다(확인과 쓰기 사이에 숨겨져도 추천되지 않게). 이미 추천했으면 그대로 둔다.
      await db.prepare(`INSERT OR IGNORE INTO build_votes (build_id, user_sub, created_at)
        SELECT id, ?, ? FROM shared_builds WHERE id = ? AND hidden = 0 AND user_sub <> ? AND ${await lapseFilter(db, 'shared_builds.user_sub')}`).bind(session.sub, nowIso(), id, session.sub).run();
    } else {
      await db.prepare('DELETE FROM build_votes WHERE build_id = ? AND user_sub = ?').bind(id, session.sub).run();
    }
    const row = await db.prepare(`SELECT count(*) AS n, EXISTS (SELECT 1 FROM build_votes WHERE build_id = ? AND user_sub = ?) AS mine
      FROM build_votes WHERE build_id = ?`).bind(id, session.sub, id).first();
    return json({ id, voted: Number(row?.mine) === 1, votes: Number(row?.n) || 0 });
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    if (isMissingVotes(caught)) return votesUnavailable();
    throw caught;
  }
}

// ── 관리자(CMS) ── 라우트가 requireAdmin을 먼저 통과시킨다.

// GET /api/admin/builds?filter=all|picks|hidden&page=
export async function adminListBuilds(request, env) {
  const params = new URL(request.url).searchParams;
  const filter = String(params.get('filter') || 'all');
  const where = filter === 'picks' ? 'WHERE staff_pick = 1' : filter === 'hidden' ? 'WHERE hidden = 1' : '';
  const page = pageOf(params);
  let rows;
  try {
    rows = (await requireDb(env).prepare(`SELECT ${COLUMNS} FROM shared_builds ${where} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
      .bind(PAGE_SIZE + 1, (page - 1) * PAGE_SIZE).all()).results || [];
  } catch (caught) {
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, items: [] });
    throw caught;
  }
  return json({ available: true, page, pageSize: PAGE_SIZE, hasMore: rows.length > PAGE_SIZE, items: rows.slice(0, PAGE_SIZE).map((row) => itemOf(row, null, { staff: true })) });
}

// PUT /api/admin/builds/<id> { staffPick?, pickNote?, hidden? }
export async function adminUpdateBuild(request, env, id) {
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  let staffPick = null; let pickNote = null; let hidden = null;
  try {
    const body = await readLimitedJson(request, 4000);
    if (body.staffPick !== undefined) { if (typeof body.staffPick !== 'boolean') throw new InputError('staffPick must be true or false'); staffPick = body.staffPick ? 1 : 0; }
    if (body.hidden !== undefined) { if (typeof body.hidden !== 'boolean') throw new InputError('hidden must be true or false'); hidden = body.hidden ? 1 : 0; }
    if (body.pickNote !== undefined) pickNote = cleanText(body.pickNote, 'pickNote', MAX_PICK_NOTE_LENGTH);
    // 추천을 풀면 추천 메모도 지운다.
    if (staffPick === 0) pickNote = '';
    if (staffPick === null && pickNote === null && hidden === null) throw new InputError('Nothing to update');
  } catch (caught) { return inputFailure(caught); }
  let row;
  try {
    row = await requireDb(env).prepare(`UPDATE shared_builds SET staff_pick = COALESCE(?, staff_pick), pick_note = COALESCE(?, pick_note), hidden = COALESCE(?, hidden)
      WHERE id = ? RETURNING ${COLUMNS}`).bind(staffPick, pickNote, hidden, id).first();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  if (!row) return error('Not found', 404);
  return json({ item: itemOf(row, null, { staff: true }) });
}
