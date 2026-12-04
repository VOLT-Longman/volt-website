// wave2b:builds
// 빌드 모음(/api/builds)과 임원진 추천(/api/admin/builds).
// - 목록·상세는 누구나 본다. 숨겨진 빌드(hidden)는 공개 목록·상세에서 빠지고 작성자 본인에게만 보인다.
// - 공개·수정·삭제는 커뮤니티 멤버(requireCommunityMember)가 자기 빌드에만 한다. 소유자는 세션에서만 정한다.
// - 임원진 추천·숨김은 관리자(requireAdmin: 관리자 비밀번호 또는 ADMIN_DISCORD_ROLES 역할의 Discord 계정)만 바꾼다. 라우트가 먼저 확인한다.
// - 작성자 이름: 작성자가 "이름 표시"를 고른 빌드만 저장하고, 로그인한 커뮤니티 멤버에게만 내보낸다. 손님 응답에는 이름이 없다.
// - 구성(payload) 검사는 계정 로드아웃과 같은 함수(cleanPayload)를 쓴다.
// 테이블(shared_builds)은 migrations/0022_shared_builds.sql이 만든다. 운영 D1에 아직 없으면 조회는 available:false,
// 쓰기는 503 + code로 답하고 화면은 조용히 숨긴다.
import { readUserSession } from './discord-auth.js';
import { requireCommunityMember } from './rbac.js';
import { createId, error, json, nowIso, requireDb } from './http.js';
import { enforceRateLimit } from './rate-limit.js';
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
const BUILD_ID = /^build-[0-9a-f-]{36}$/u;
const LOADOUT_ID = /^loadout-[0-9a-f-]{36}$/u;
const SHIP_ID = /^[a-z0-9_]{1,80}$/u;
const GAME_BUILD = /^\d{1,4}\.\d{1,4}\.\d{1,6}\.\d{1,12}$/u;
const WRITE_RATE_LIMIT = { limit: 20, windowSeconds: 60 };
const PUBLISH_RATE_LIMIT = { limit: 10, windowSeconds: 600 };
const UNAVAILABLE_CODE = 'shared_builds_unavailable';
// 손님 응답에는 이름·내 빌드 표시가 없으므로 브라우저가 잠깐(30초) 다시 쓰게 한다. 로그인한 멤버 응답은 저장하지 않는다.
const GUEST_CACHE = 'private, max-age=30';
const COLUMNS = 'id, user_sub, author_name, ship_id, title, description, purpose, changed_count, game_build, staff_pick, pick_note, hidden, created_at, updated_at';

export function isMissingTable(caught) {
  return /no such table:?\s*shared_builds/iu.test(String(caught?.message || caught || ''));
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
function authorSnapshot(session) {
  const name = [...String(session.display_name || session.username || '')].filter((character) => !hasControl(character)).join('').trim().slice(0, MAX_AUTHOR_LENGTH);
  return name || null;
}

// 손님·커뮤니티 멤버가 아닌 계정은 null. 세션을 읽지 못해도 목록은 손님으로 보여 준다.
async function readViewer(request, env) {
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

// GET /api/builds?ship=&purpose=&pick=1&page=  ·  ?mine=1 (내 빌드, 숨겨진 것 포함 — 커뮤니티 멤버만)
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
  if (mine) { where.push('user_sub = ?'); binds.push(viewer.sub); } else where.push('hidden = 0');
  const ship = String(params.get('ship') || '').toLowerCase();
  if (SHIP_ID.test(ship)) { where.push('ship_id = ?'); binds.push(ship); }
  const purpose = String(params.get('purpose') || '');
  if (PURPOSES.includes(purpose)) { where.push('purpose = ?'); binds.push(purpose); }
  if (params.get('pick') === '1') where.push('staff_pick = 1');
  const page = pageOf(params);
  const db = requireDb(env);
  let rows; let ships = null; let count = null;
  try {
    rows = (await db.prepare(`SELECT ${COLUMNS} FROM shared_builds WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
      .bind(...binds, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE).all()).results || [];
    if (mine) count = Number((await db.prepare('SELECT count(*) AS n FROM shared_builds WHERE user_sub = ?').bind(viewer.sub).first())?.n) || 0;
    else ships = ((await db.prepare('SELECT ship_id, count(*) AS n FROM shared_builds WHERE hidden = 0 GROUP BY ship_id ORDER BY ship_id LIMIT ?').bind(MAX_SHIP_FACETS).all()).results || [])
      .map((row) => ({ ship: row.ship_id, count: Number(row.n) || 0 }));
  } catch (caught) {
    // 화면이 처음 묻는 요청이다. 오류 상태로 답하면 브라우저 콘솔에 실패가 남으므로 200 + available:false로 알린다.
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, items: [] }, { cacheControl: viewer ? 'no-store' : GUEST_CACHE });
    throw caught;
  }
  const body = { available: true, member: Boolean(viewer), page, pageSize: PAGE_SIZE, hasMore: rows.length > PAGE_SIZE, items: rows.slice(0, PAGE_SIZE).map((row) => itemOf(row, viewer)) };
  if (ships) body.ships = ships;
  if (mine) Object.assign(body, { count, limit: SHARED_BUILD_LIMIT });
  return json(body, { cacheControl: viewer ? 'no-store' : GUEST_CACHE });
}

// GET /api/builds/<id> — 구성(payload)까지. 숨겨진 빌드는 작성자 본인 말고는 없는 것과 같다(404).
export async function getBuild(request, env, id) {
  if (!BUILD_ID.test(String(id || ''))) return error('Not found', 404);
  const viewer = await readViewer(request, env);
  let row;
  try {
    row = await requireDb(env).prepare(`SELECT ${COLUMNS}, payload_json FROM shared_builds WHERE id = ?`).bind(id).first();
  } catch (caught) {
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE }, { cacheControl: 'no-store' });
    throw caught;
  }
  if (!row || (Number(row.hidden) === 1 && row.user_sub !== viewer?.sub)) return error('Not found', 404);
  return json({ available: true, item: itemOf(row, viewer, { payload: true }) }, { cacheControl: viewer ? 'no-store' : GUEST_CACHE });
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

// PUT /api/builds/<id> — 작성자 본인만. 구성을 바꾸면 임원진 추천은 풀린다(추천은 그때의 구성에 대한 것이므로).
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
    // 추천을 풀면 추천 한마디도 지운다.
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
