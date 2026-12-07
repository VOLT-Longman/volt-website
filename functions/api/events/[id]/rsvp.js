import { requireMember } from '../../../_shared/rbac.js';
import { error, json, methodNotAllowed, readJson, requireDb, nowIso, createId, limitText } from '../../../_shared/http.js';
import { enforceRateLimit } from '../../../_shared/rate-limit.js';
import { lapseFilter } from '../../../_shared/member-lapses.js';

const VALID_STATUSES = ['참가', '대기', '불참'];
// 정상 사용(참가↔불참 몇 번 전환)에는 걸리지 않고, 자동화된 남용만 막는 수준.
const RSVP_RATE_LIMIT = { limit: 10, windowSeconds: 60 };

export async function onRequest({ request, env, params }) {
  if (request.method === 'GET') return listRsvps(request, env, params.id);
  if (request.method === 'POST') return saveRsvp(request, env, params.id);
  return methodNotAllowed();
}

async function requireExistingEvent(db, eventId) {
  const row = await db.prepare('SELECT id FROM events WHERE id = ? AND published = 1').bind(eventId).first();
  return row ? null : error('Event not found', 404);
}

async function listRsvps(request, env, eventId) {
  const session = await requireMember(request, env);
  if (session instanceof Response) return session;
  const db = requireDb(env);
  const missingEvent = await requireExistingEvent(db, eventId);
  if (missingEvent) return missingEvent;
  // 역할 잃은 회원의 참가 표시는 수에서 뺀다(본인 행은 그대로 읽는다).
  const visible = await lapseFilter(db, 'event_rsvps.user_sub');
  const result = await db.prepare(`SELECT * FROM event_rsvps WHERE event_id = ? AND (user_sub = ? OR ${visible}) ORDER BY updated_at DESC`).bind(eventId, session.sub).all();
  const items = result.results || [];
  const counts = countRsvps(items);
  // mine: 요청한 본인의 선택(없으면 null). 화면을 다시 열어도 눌렀던 버튼을 표시하기 위해 내려준다.
  const own = items.filter((item) => item.user_sub === session.sub);
  const mine = own[0]?.status || null;
  // 화면은 집계(counts)와 본인 선택(mine)만 쓴다. 다른 참가자의 Discord 이름·시각은 내려주지 않고,
  // items에는 본인 행만 남겨 응답 형태를 유지한다.
  return json({ items: own.map(mapRsvp), counts, mine: VALID_STATUSES.includes(mine) ? mine : null });
}

function countRsvps(items) {
  const counts = Object.fromEntries(VALID_STATUSES.map((status) => [status, 0]));
  for (const item of items) {
    if (Object.hasOwn(counts, item.status)) counts[item.status] += 1;
  }
  return counts;
}

async function saveRsvp(request, env, eventId) {
  const session = await requireMember(request, env);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(env, `rsvp:${session.sub}`, RSVP_RATE_LIMIT);
  if (limited) return limited;
  const db = requireDb(env);
  const missingEvent = await requireExistingEvent(db, eventId);
  if (missingEvent) return missingEvent;

  const body = (await readJson(request)) || {};
  let status;
  try {
    status = limitText(body.status, 10);
  } catch (_error) {
    return error('Invalid RSVP status', 422);
  }
  if (!VALID_STATUSES.includes(status)) return error('Invalid RSVP status', 422);

  const timestamp = nowIso();
  await db.prepare(`
    INSERT INTO event_rsvps (id, event_id, user_sub, display_name, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(event_id, user_sub) DO UPDATE SET display_name = excluded.display_name, status = excluded.status, updated_at = excluded.updated_at
  `).bind(createId('rsvp'), eventId, session.sub, session.display_name || session.username || '', status, timestamp, timestamp).run();
  return listRsvps(request, env, eventId);
}

function mapRsvp(row) {
  return {
    id: row.id,
    eventId: row.event_id,
    displayName: row.display_name || 'VOLT 사용자',
    status: row.status,
    updatedAt: row.updated_at || ''
  };
}
