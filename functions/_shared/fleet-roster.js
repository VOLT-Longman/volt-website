// wave2b:roster
// 함대 보유 함선(/api/me/ships · /api/fleet/roster)과 일정별 작전 배치(/api/events/:id/ships).
// - 쓰기와 "내 함선" 조회는 requireCommunityMember(로그인 + 함대 Discord 커뮤니티 멤버 역할)만 쓴다. 소유자는 세션에서만 정한다.
// - 공개(손님·커뮤니티 역할 없는 계정) 응답에는 멤버 이름을 넣지 않는다. 이름은 커뮤니티 멤버에게만, 본인이 공개를 고른 멤버만 보인다.
//   운영진(ADMIN_DISCORD_ROLES 역할)은 작전 배치를 짜기 위해 그 일정의 배치 이름을 모두 본다.
// - 테이블은 migrations/0021_fleet_roster.sql이 만든다. 운영 D1에 아직 적용하지 않았으면 조회는 200 + available:false,
//   쓰기는 503 + code로 답한다(화면은 조용히 숨긴다).
// - 역할 잃은 회원(member-lapses.js)의 함선·작전 배치는 함대 집계·보유 멤버·작전 배치에서 빠진다(내 함선에는 그대로). 자료는 지우지 않는다.
import { readUserSession } from './discord-auth.js';
import { getAdminDiscordRoles } from './auth.js';
import { requireCommunityMember } from './rbac.js';
import { error, isJsonRequest, json, nowIso, requireDb } from './http.js';
import { enforceRateLimit } from './rate-limit.js';
import { lapseFilter } from './member-lapses.js';

export const ROSTER_SHIP_LIMIT = 100;
export const MAX_UNITS = 99;
export const MAX_NOTE_LENGTH = 60;
export const MAX_ROLE_LENGTH = 30;
export const EVENT_SHIP_LIMIT = 5;
export const MAX_NAMES_PER_SHIP = 20;
// 함선 한 척의 보유 멤버 조회(/api/fleet/roster?ship=)가 돌려주는 공개 이름 상한.
export const MAX_LOOKUP_NAMES = 50;
const MAX_DISPLAY_NAME = 64;
const MAX_LIST_BODY = 16000;
const MAX_SMALL_BODY = 2000;
const WRITE_RATE_LIMIT = { limit: 30, windowSeconds: 60 };
const SHIP_ID = /^[a-z0-9][a-z0-9_-]{0,79}$/u;
const EVENT_ID = /^[^\s/\\]{1,120}$/u;
export const UNAVAILABLE_CODE = 'fleet_roster_unavailable';
const hasControl = (text) => [...text].some((character) => { const code = character.charCodeAt(0); return code < 32 || code === 127; });

export function isMissingTable(caught) {
  return /no such table:?\s*(?:member_ships|event_ship_assignments)/iu.test(String(caught?.message || caught || ''));
}

function unavailable() {
  return json({ error: '함대 보유 함선 기능을 아직 사용할 수 없습니다.', code: UNAVAILABLE_CODE, available: false }, { status: 503 });
}

class InputError extends Error {
  constructor(message, status = 422, code = '') { super(message); this.status = status; this.code = code; }
}

function inputFailure(caught) {
  if (caught instanceof InputError) return json({ error: caught.message, ...(caught.code ? { code: caught.code } : {}) }, { status: caught.status });
  throw caught;
}

// 본문 크기를 먼저 확인한 뒤에만 JSON으로 읽는다.
async function readLimitedJson(request, maxLength) {
  if (!isJsonRequest(request)) throw new InputError('Content-Type must be application/json', 415);
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxLength) throw new InputError('Request body is too large', 413);
  const textBody = await request.text();
  if (textBody.length > maxLength) throw new InputError('Request body is too large', 413);
  try {
    const body = JSON.parse(textBody);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return body;
  } catch (_error) { throw new InputError('Invalid JSON body', 400); }
}

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function cleanShipId(value) {
  const ship = String(value ?? '').trim().toLowerCase();
  if (!SHIP_ID.test(ship)) throw new InputError('ship is invalid');
  return ship;
}

function cleanUnits(value) {
  if (value === undefined || value === null || value === '') return 1;
  const units = Number(value);
  if (!Number.isInteger(units) || units < 1 || units > MAX_UNITS) throw new InputError(`units must be 1-${MAX_UNITS}`);
  return units;
}

function cleanShortText(value, maxLength, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new InputError(`${label} must be text`);
  const text = value.trim();
  if (!text) return null;
  if (text.length > maxLength) throw new InputError(`${label} is too long (max ${maxLength} characters)`);
  if (hasControl(text)) throw new InputError(`${label} has invalid characters`);
  return text;
}

function cleanFlag(value, label) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new InputError(`${label} must be true or false`);
  return value;
}

function displayNameOf(session) {
  const name = String(session?.display_name || session?.global_name || session?.username || '').trim();
  return name ? [...name].filter((character) => { const code = character.charCodeAt(0); return code >= 32 && code !== 127; }).join('').slice(0, MAX_DISPLAY_NAME) : null;
}

export function isStaff(session, env) {
  const allowed = getAdminDiscordRoles(env);
  return Boolean(session) && allowed.length > 0 && Array.isArray(session.roles) && session.roles.some((role) => allowed.includes(role));
}

// 공개 조회용: 로그인하지 않았거나 로그인 확인이 실패하면 손님으로 본다(이름을 주지 않는 쪽으로 닫힌다).
async function optionalSession(request, env) {
  try { return await readUserSession(request, env); } catch (_error) { return null; }
}

function viewerOf(session) {
  if (!session) return 'guest';
  return session.communityAccess?.configured && session.communityAccess?.allowed ? 'member' : 'nonmember';
}

// ── 내 보유 함선 (/api/me/ships) ─────────────────────────────────────────

function cleanRosterItem(raw) {
  if (!isPlainObject(raw)) throw new InputError('item must be an object');
  return { ship: cleanShipId(raw.ship), units: cleanUnits(raw.units), note: cleanShortText(raw.note, MAX_NOTE_LENGTH, 'note') };
}

async function myRows(db, sub) {
  const result = await db.prepare('SELECT ship_id, units, note, show_name, updated_at FROM member_ships WHERE user_sub = ? ORDER BY ship_id LIMIT ?')
    .bind(sub, ROSTER_SHIP_LIMIT).all();
  return result.results || [];
}

function myListBody(sub, rows, extra = {}) {
  return {
    available: true, account: sub, limit: ROSTER_SHIP_LIMIT,
    // 공개 선택은 멤버 단위다. 저장한 함선이 없으면 숨김(false)으로 본다.
    showName: rows.length > 0 && rows.every((row) => Number(row.show_name) === 1),
    items: rows.map((row) => ({ ship: row.ship_id, units: Number(row.units) || 1, note: row.note || '', updatedAt: row.updated_at || '' })),
    ...extra
  };
}

async function respondWithList(db, sub, extra) {
  return json(myListBody(sub, await myRows(db, sub), extra));
}

export async function listMyShips(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  try {
    return await respondWithList(requireDb(env), session.sub);
  } catch (caught) {
    // 화면이 처음 묻는 요청이다. 오류 상태 대신 200 + available:false로 알려 콘솔에 실패가 남지 않게 한다.
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, account: session.sub, items: [] });
    throw caught;
  }
}

// PUT: items가 있으면 목록 전체를 바꾸고, showName이 있으면 이름 공개 선택을 바꾼다(둘 중 하나는 있어야 한다).
export async function replaceMyShips(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(env, `fleet-roster:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  let items = null; let showName;
  try {
    const body = await readLimitedJson(request, MAX_LIST_BODY);
    showName = cleanFlag(body.showName, 'showName');
    if (body.items !== undefined) {
      if (!Array.isArray(body.items)) throw new InputError('items must be an array');
      if (body.items.length > ROSTER_SHIP_LIMIT) throw new InputError(`Save at most ${ROSTER_SHIP_LIMIT} ships`, 413, 'limit');
      const byShip = new Map();
      for (const raw of body.items) { const item = cleanRosterItem(raw); byShip.set(item.ship, item); }
      items = [...byShip.values()];
    }
    if (items === null && showName === undefined) throw new InputError('Nothing to update');
  } catch (caught) { return inputFailure(caught); }
  const db = requireDb(env);
  const timestamp = nowIso();
  try {
    if (items !== null) {
      // 이름 공개 선택은 보내지 않았으면 지금 값을 이어 쓴다.
      const keep = showName === undefined ? myListBody(session.sub, await myRows(db, session.sub)).showName : showName;
      const flag = keep ? 1 : 0;
      const name = keep ? displayNameOf(session) : null;
      await db.batch([
        db.prepare('DELETE FROM member_ships WHERE user_sub = ?').bind(session.sub),
        ...items.map((item) => db.prepare('INSERT INTO member_ships (user_sub, ship_id, units, note, show_name, display_name, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(session.sub, item.ship, item.units, item.note, flag, name, timestamp)),
        // 목록에서 빠진 함선으로 잡아 둔 작전 배치도 뺀다(DELETE ?ship= 와 같은 규칙).
        db.prepare('DELETE FROM event_ship_assignments WHERE user_sub = ? AND ship_id NOT IN (SELECT ship_id FROM member_ships WHERE user_sub = ?)').bind(session.sub, session.sub)
      ]);
    } else {
      await setShowName(db, session, showName, timestamp);
    }
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  return respondWithList(db, session.sub);
}

async function setShowName(db, session, showName, timestamp) {
  await db.prepare('UPDATE member_ships SET show_name = ?, display_name = ?, updated_at = ? WHERE user_sub = ?')
    .bind(showName ? 1 : 0, showName ? displayNameOf(session) : null, timestamp, session.sub).run();
}

// 같은 함선이면 수량·메모를 바꾼다. 새 함선은 상한(100종) 안에서만 더한다.
const UPSERT_SQL = `INSERT INTO member_ships (user_sub, ship_id, units, note, show_name, display_name, updated_at)
  SELECT ?, ?, ?, ?, COALESCE((SELECT max(show_name) FROM member_ships WHERE user_sub = ?), 0),
    CASE WHEN COALESCE((SELECT max(show_name) FROM member_ships WHERE user_sub = ?), 0) = 1 THEN ? ELSE NULL END, ?
  WHERE (SELECT count(*) FROM member_ships WHERE user_sub = ?) < ?
     OR EXISTS (SELECT 1 FROM member_ships WHERE user_sub = ? AND ship_id = ?)
  ON CONFLICT(user_sub, ship_id) DO UPDATE SET units = excluded.units, note = excluded.note, updated_at = excluded.updated_at
  RETURNING ship_id`;

export async function addMyShip(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(env, `fleet-roster:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  let item; let showName;
  try {
    const body = await readLimitedJson(request, MAX_SMALL_BODY);
    item = cleanRosterItem(body);
    showName = cleanFlag(body.showName, 'showName');
  } catch (caught) { return inputFailure(caught); }
  const db = requireDb(env);
  const timestamp = nowIso();
  let row;
  try {
    const name = displayNameOf(session);
    row = await db.prepare(UPSERT_SQL)
      .bind(session.sub, item.ship, item.units, item.note, session.sub, session.sub, name, timestamp, session.sub, ROSTER_SHIP_LIMIT, session.sub, item.ship).first();
    if (row && showName !== undefined) await setShowName(db, session, showName, timestamp);
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  if (!row) return json({ error: `보유 함선은 ${ROSTER_SHIP_LIMIT}종까지 저장할 수 있습니다.`, code: 'limit', limit: ROSTER_SHIP_LIMIT }, { status: 409 });
  return respondWithList(db, session.sub);
}

// DELETE ?ship=<id>: 함선 하나를 뺀다. ship 없이 부르면 내 보유 함선과 내 작전 배치를 모두 지운다.
export async function deleteMyShips(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(env, `fleet-roster:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  const raw = new URL(request.url).searchParams.get('ship');
  let ship = null;
  if (raw !== null) {
    try { ship = cleanShipId(raw); } catch (caught) { return inputFailure(caught); }
  }
  const db = requireDb(env);
  try {
    if (ship) {
      // 그 함선으로 잡아 둔 작전 배치도 함께 뺀다(보유하지 않은 함선으로 배치가 남지 않게).
      await db.batch([
        db.prepare('DELETE FROM member_ships WHERE user_sub = ? AND ship_id = ?').bind(session.sub, ship),
        db.prepare('DELETE FROM event_ship_assignments WHERE user_sub = ? AND ship_id = ?').bind(session.sub, ship)
      ]);
    } else {
      await db.batch([
        db.prepare('DELETE FROM member_ships WHERE user_sub = ?').bind(session.sub),
        db.prepare('DELETE FROM event_ship_assignments WHERE user_sub = ?').bind(session.sub)
      ]);
    }
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  return respondWithList(db, session.sub, ship ? {} : { cleared: true });
}

// ── 함대 집계 (/api/fleet/roster) ────────────────────────────────────────

export async function fleetRoster(request, env) {
  const rawShip = new URL(request.url).searchParams.get('ship');
  if (rawShip !== null) return fleetShipOwners(request, env, rawShip);
  const session = await optionalSession(request, env);
  const viewer = viewerOf(session);
  const db = requireDb(env);
  let rows; let totals; let named = [];
  try {
    const visible = await lapseFilter(db, 'member_ships.user_sub');
    rows = (await db.prepare(`SELECT ship_id, count(*) AS owners, sum(units) AS units FROM member_ships WHERE ${visible} GROUP BY ship_id ORDER BY units DESC, ship_id LIMIT 1000`).all()).results || [];
    totals = await db.prepare(`SELECT count(DISTINCT user_sub) AS members, COALESCE(sum(units), 0) AS units, count(DISTINCT ship_id) AS types FROM member_ships WHERE ${visible}`).first();
    if (viewer === 'member') {
      // 함선마다 앞의 MAX_NAMES_PER_SHIP명만 받는다(전체 LIMIT으로 자르면 뒤쪽 함선의 이름이 빠진다).
      named = (await db.prepare(`SELECT ship_id, display_name FROM (
          SELECT ship_id, display_name, row_number() OVER (PARTITION BY ship_id ORDER BY display_name COLLATE NOCASE) AS rank FROM member_ships
          WHERE show_name = 1 AND display_name IS NOT NULL AND display_name <> '' AND ${visible})
        WHERE rank <= ? ORDER BY ship_id, rank LIMIT 20000`).bind(MAX_NAMES_PER_SHIP).all()).results || [];
    }
  } catch (caught) {
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, viewer, items: [] });
    throw caught;
  }
  const names = new Map();
  for (const row of named) {
    const list = names.get(row.ship_id) || [];
    if (list.length < MAX_NAMES_PER_SHIP) list.push(row.display_name);
    names.set(row.ship_id, list);
  }
  return json({
    available: true,
    viewer,
    totals: { members: Number(totals?.members) || 0, units: Number(totals?.units) || 0, types: Number(totals?.types) || rows.length },
    items: rows.map((row) => ({
      ship: row.ship_id, owners: Number(row.owners) || 0, units: Number(row.units) || 0,
      ...(viewer === 'member' ? { names: names.get(row.ship_id) || [] } : {})
    }))
  });
}

// ── 함선 한 척의 보유 멤버 (/api/fleet/roster?ship=<id>) ─────────────────
// 손님·커뮤니티 역할 없는 계정에는 수만 준다. 커뮤니티 멤버에게는 이름 공개를 고른 멤버 이름(이름순 앞 MAX_LOOKUP_NAMES명)과
// 이름을 숨긴 멤버 수를 준다. 수는 SQL 한 번으로 모으고(idx_member_ships_ship), 이름은 공개를 고른 행만 읽는다.
const SHIP_OWNERS_SQL = (visible) => `SELECT count(*) AS owners, COALESCE(sum(units), 0) AS units,
    COALESCE(sum(CASE WHEN show_name = 1 AND display_name IS NOT NULL AND display_name <> '' THEN 1 ELSE 0 END), 0) AS named
  FROM member_ships WHERE ship_id = ? AND ${visible}`;
const SHIP_NAMES_SQL = (visible) => `SELECT display_name FROM member_ships
  WHERE ship_id = ? AND show_name = 1 AND display_name IS NOT NULL AND display_name <> '' AND ${visible}
  ORDER BY display_name COLLATE NOCASE LIMIT ?`;

export async function fleetShipOwners(request, env, rawShip) {
  let ship;
  try { ship = cleanShipId(rawShip); } catch (caught) { return inputFailure(caught); }
  const session = await optionalSession(request, env);
  const viewer = viewerOf(session);
  const db = requireDb(env);
  let counts; let named = [];
  try {
    const visible = await lapseFilter(db, 'member_ships.user_sub');
    counts = await db.prepare(SHIP_OWNERS_SQL(visible)).bind(ship).first();
    if (viewer === 'member' && Number(counts?.named) > 0) {
      named = (await db.prepare(SHIP_NAMES_SQL(visible)).bind(ship, MAX_LOOKUP_NAMES).all()).results || [];
    }
  } catch (caught) {
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, viewer, ship, owners: 0, units: 0 });
    throw caught;
  }
  const owners = Number(counts?.owners) || 0;
  const body = { available: true, viewer, ship, owners, units: Number(counts?.units) || 0 };
  if (viewer === 'member') {
    const namedCount = Math.min(owners, Number(counts?.named) || 0);
    body.names = named.map((row) => row.display_name);
    body.namedCount = namedCount;
    body.hiddenCount = owners - namedCount;
    body.namesLimit = MAX_LOOKUP_NAMES;
  }
  return json(body);
}

// ── 작전 배치 (/api/events/:id/ships) ────────────────────────────────────

function cleanEventId(value) {
  const id = String(value ?? '');
  return EVENT_ID.test(id) && !hasControl(id) ? id : null;
}

async function publishedEvent(db, eventId) {
  return db.prepare('SELECT id FROM events WHERE id = ? AND published = 1').bind(eventId).first();
}

export async function eventShips(request, env, rawEventId) {
  const eventId = cleanEventId(rawEventId);
  if (!eventId) return error('Event not found', 404);
  const session = await optionalSession(request, env);
  const viewer = viewerOf(session);
  const staff = isStaff(session, env);
  const db = requireDb(env);
  let rows;
  try {
    // 일정 화면이 묻는 요청이다. CMS에 없는 일정(정적 예비 일정)은 404 대신 found:false로 답해 콘솔에 실패가 남지 않게 한다.
    if (!(await publishedEvent(db, eventId))) return json({ available: true, found: false, viewer, totals: { members: 0, ships: 0 } });
    rows = (await db.prepare(`SELECT user_sub, ship_id, role, show_name, display_name, updated_at FROM event_ship_assignments
      WHERE event_id = ? AND ${await lapseFilter(db, 'event_ship_assignments.user_sub')} ORDER BY ship_id, updated_at LIMIT 2000`).bind(eventId).all()).results || [];
  } catch (caught) {
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, viewer, totals: { members: 0, ships: 0 } });
    throw caught;
  }
  const body = { available: true, found: true, viewer, totals: { members: new Set(rows.map((row) => row.user_sub)).size, ships: rows.length } };
  if (viewer === 'member' || staff) {
    const byShip = new Map();
    for (const row of rows) {
      const entry = byShip.get(row.ship_id) || { ship: row.ship_id, units: 0, roles: new Map(), names: [] };
      entry.units += 1;
      const role = row.role || '';
      entry.roles.set(role, (entry.roles.get(role) || 0) + 1);
      if (Number(row.show_name) === 1 && row.display_name && entry.names.length < MAX_NAMES_PER_SHIP) entry.names.push(row.display_name);
      byShip.set(row.ship_id, entry);
    }
    body.byShip = [...byShip.values()].sort((a, b) => b.units - a.units || a.ship.localeCompare(b.ship))
      .map((entry) => ({ ship: entry.ship, units: entry.units, roles: [...entry.roles].map(([role, count]) => ({ role, count })), names: entry.names }));
  }
  if (viewer === 'member') {
    const own = rows.filter((row) => row.user_sub === session.sub);
    body.mine = own.map((row) => ({ ship: row.ship_id, role: row.role || '' }));
    body.mineShowName = own.length > 0 && own.every((row) => Number(row.show_name) === 1);
    body.limit = EVENT_SHIP_LIMIT;
  }
  if (staff) {
    body.staff = true;
    body.assignments = rows.map((row) => ({ ship: row.ship_id, role: row.role || '', displayName: row.display_name || '', updatedAt: row.updated_at || '' }));
  }
  return json(body);
}

function cleanAssignment(raw) {
  if (!isPlainObject(raw)) throw new InputError('item must be an object');
  return { ship: cleanShipId(raw.ship), role: cleanShortText(raw.role, MAX_ROLE_LENGTH, 'role') };
}

// PUT: 이 일정에 가져갈 내 함선 목록을 통째로 바꾼다(빈 목록이면 모두 뺀다). 함선은 내 보유 함선에 있어야 한다.
export async function saveEventShips(request, env, rawEventId) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const eventId = cleanEventId(rawEventId);
  if (!eventId) return error('Event not found', 404);
  const limited = await enforceRateLimit(env, `fleet-roster:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  let items; let showName;
  try {
    const body = await readLimitedJson(request, MAX_SMALL_BODY);
    if (!Array.isArray(body.items)) throw new InputError('items must be an array');
    if (body.items.length > EVENT_SHIP_LIMIT) throw new InputError(`Bring at most ${EVENT_SHIP_LIMIT} ships per event`, 413, 'limit');
    const byShip = new Map();
    for (const raw of body.items) { const item = cleanAssignment(raw); byShip.set(item.ship, item); }
    items = [...byShip.values()];
    showName = cleanFlag(body.showName, 'showName') === true;
  } catch (caught) { return inputFailure(caught); }
  const db = requireDb(env);
  const timestamp = nowIso();
  try {
    if (!(await publishedEvent(db, eventId))) return error('Event not found', 404);
    if (items.length) {
      const owned = new Set(((await db.prepare(`SELECT ship_id FROM member_ships WHERE user_sub = ? AND ship_id IN (${items.map(() => '?').join(',')})`)
        .bind(session.sub, ...items.map((item) => item.ship)).all()).results || []).map((row) => row.ship_id));
      const missing = items.filter((item) => !owned.has(item.ship)).map((item) => item.ship);
      if (missing.length) return json({ error: '내 보유 함선에 있는 함선만 배치할 수 있습니다.', code: 'not_in_roster', ships: missing }, { status: 422 });
    }
    // 운영진이 배치를 짤 수 있도록 표시 이름 사본은 남긴다. 다른 멤버에게는 showName일 때만 보인다.
    const name = displayNameOf(session);
    await db.batch([
      db.prepare('DELETE FROM event_ship_assignments WHERE event_id = ? AND user_sub = ?').bind(eventId, session.sub),
      ...items.map((item) => db.prepare('INSERT INTO event_ship_assignments (event_id, user_sub, ship_id, role, show_name, display_name, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(eventId, session.sub, item.ship, item.role, showName ? 1 : 0, name, timestamp))
    ]);
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  return eventShips(request, env, eventId);
}

export async function clearEventShips(request, env, rawEventId) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const eventId = cleanEventId(rawEventId);
  if (!eventId) return error('Event not found', 404);
  const limited = await enforceRateLimit(env, `fleet-roster:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  try {
    await requireDb(env).prepare('DELETE FROM event_ship_assignments WHERE event_id = ? AND user_sub = ?').bind(eventId, session.sub).run();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  return eventShips(request, env, eventId);
}
