import { adminDb } from '../../../_shared/admin-db.js';
import { adminList } from '../../../_shared/admin-collections.js';
import { requireAdmin } from '../../../_shared/auth.js';
import { error, json, methodNotAllowed, readJson } from '../../../_shared/http.js';
import { insertOrConflict, mapEvent, eventInput, eventsHaveStartTime } from '../../../_shared/cms.js';

export async function onRequest({ request, env }) {
  const unauthorized = await requireAdmin(request, env);
  if (unauthorized) return unauthorized;
  if (request.method === 'GET') return listItems(request, env);
  if (request.method === 'POST') return createItem(request, env);
  return methodNotAllowed();
}

async function listItems(request, env) {
  return json(await adminList(adminDb(request, env), request, 'events', mapEvent));
}

async function createItem(request, env) {
  let item; try { item = eventInput((await readJson(request)) || {}); } catch (err) { return error(err.message || 'Invalid input', 422); }
  if (!item.title) return error('Missing required fields', 422);
  const db = adminDb(request, env);
  // start_time 컬럼(0019)이 아직 없으면 시각만 빼고 저장한다. 저장 자체는 실패하지 않는다.
  const withStartTime = await eventsHaveStartTime(db);
  if (!withStartTime) item.start_time = null;
  const columns = ['id', 'title', 'description', 'type', 'status', 'date_label', 'event_date', 'published', 'created_at', 'updated_at', 'translations_json', ...(withStartTime ? ['start_time'] : [])];
  const conflict = await insertOrConflict(() => db.prepare(`INSERT INTO events (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).bind(...columns.map((column) => item[column])).run());
  if (conflict) return conflict;
  return json({ item: mapEvent(item), startTimeSupported: withStartTime }, { status: 201 });
}
