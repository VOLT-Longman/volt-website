import { adminDb } from '../../../_shared/admin-db.js';
import { adminList } from '../../../_shared/admin-collections.js';
import { requireAdmin } from '../../../_shared/auth.js';
import { error, json, methodNotAllowed, readJson } from '../../../_shared/http.js';
import { insertOrConflict, mapNotice, noticeInput } from '../../../_shared/cms.js';
import { ensureNoticesEnColumns } from '../../../_shared/notices.js';

export async function onRequest({ request, env }) {
  const unauthorized = await requireAdmin(request, env);
  if (unauthorized) return unauthorized;
  if (request.method === 'GET') return listItems(request, env);
  if (request.method === 'POST') return createItem(request, env);
  return methodNotAllowed();
}

async function listItems(request, env) {
  return json(await adminList(adminDb(request, env), request, 'notices', mapNotice));
}

async function createItem(request, env) {
  let item; try { item = noticeInput((await readJson(request)) || {}); } catch (err) { return error(err.message || 'Invalid input', 422); }
  if (!item.title) return error('Missing required fields', 422);
  const db = adminDb(request, env);
  await ensureNoticesEnColumns(db);
  const conflict = await insertOrConflict(() => db.prepare('INSERT INTO notices (id, title, content, tag, title_en, content_en, tag_en, pinned, published, date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(item.id, item.title, item.content, item.tag, item.title_en, item.content_en, item.tag_en, item.pinned, item.published, item.date, item.created_at, item.updated_at).run());
  if (conflict) return conflict;
  return json({ item: mapNotice(item) }, { status: 201 });
}
