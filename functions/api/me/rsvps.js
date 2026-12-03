import { requireMember } from '../../_shared/rbac.js';
import { json, requireDb } from '../../_shared/http.js';
import { mapLocalization } from '../../_shared/cms-localization.js';
import { eventsHaveStartTime } from '../../_shared/cms.js';

export async function onRequestGet({ request, env }) {
  const session = await requireMember(request, env);
  if (session instanceof Response) return session;
  const db = requireDb(env);
  // 시작 시각 컬럼(0019)이 아직 없는 DB에서도 목록은 그대로 나와야 한다.
  const withStartTime = await eventsHaveStartTime(db);
  const result = await db.prepare(`
    SELECT r.*, e.title, e.date_label, e.event_date, e.status AS event_status, e.translations_json${withStartTime ? ', e.start_time' : ''}
    FROM event_rsvps r
    JOIN events e ON e.id = r.event_id
    WHERE r.user_sub = ? AND e.published = 1
    ORDER BY r.updated_at DESC
  `).bind(session.sub).all();
  return json({ items: (result.results || []).map(mapMyRsvp) });
}

function mapMyRsvp(row) {
  // 공개 일정 API와 같은 영문 필드(titleEn, dateLabelEn …)를 함께 내려 화면이 언어에 맞게 고른다.
  const { titleEn, dateLabelEn, statusEn } = mapLocalization('events', row);
  return { titleEn, dateLabelEn, eventStatusEn: statusEn, eventId: row.event_id, title: row.title || row.event_id, dateLabel: row.date_label || row.event_date || '', eventDate: row.event_date || '', startTime: row.event_date && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(row.start_time || '')) ? row.start_time : '', eventStatus: row.event_status || '', status: row.status, updatedAt: row.updated_at || '' };
}
