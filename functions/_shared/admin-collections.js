export const ADMIN_COLLECTIONS = {
  notices: { table: 'notices', search: ['title', 'content', 'tag', 'title_en', 'content_en'], order: "date(replace(date, '.', '-')) DESC, updated_at DESC, created_at DESC, id ASC" },
  events: { table: 'events', search: ['title', 'description', 'type', 'status', 'translations_json'], order: 'COALESCE(event_date, created_at) DESC, id ASC' },
  gallery: { table: 'gallery_items', search: ['title', 'description', 'category', 'translations_json'], order: 'sort_order ASC, date DESC, created_at DESC, id ASC' },
  'partner-fleets': { table: 'partner_fleets', search: ['name', 'region', 'game', 'focus', 'translations_json'], order: 'sort_order ASC, created_at DESC, id ASC' },
  leadership: { table: 'leadership_members', search: ['name', 'role', 'description', 'translations_json'], order: 'sort_order ASC, created_at ASC, id ASC' },
  timeline: { table: 'timeline_entries', search: ['title', 'description', 'date_label', 'translations_json'], order: 'sort_order ASC, created_at ASC, id ASC' },
  ships: { table: 'ship_overrides', key: 'ship_id' }
};

// Pagination is opt-in: existing complete-list clients keep their contract.
export async function adminList(db, request, collection, mapper) {
  const config = ADMIN_COLLECTIONS[collection];
  const params = new URL(request.url).searchParams;
  if (!params.has('page')) {
    const rows = await db.prepare(`SELECT * FROM ${config.table} ORDER BY ${config.order}`).all();
    return { items: (rows.results || []).map(mapper) };
  }
  const query = (params.get('q') || '').trim().slice(0, 200);
  const requestedPage = Math.max(1, Math.min(1000000, Number.parseInt(params.get('page'), 10) || 1));
  const pageSize = 20;
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  // 게시/초안 필터(status=published|draft)는 페이지 방식에서만 받는다(전체 목록 계약은 그대로).
  // 그 밖의 값은 무시한다. published가 NULL인 옛 행은 공개 API와 같게 게시로 본다.
  const status = params.get('status');
  const clauses = [];
  if (query) clauses.push(`(${config.search.map((field) => `${field} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
  if (status === 'published') clauses.push('COALESCE(published, 1) != 0');
  if (status === 'draft') clauses.push('COALESCE(published, 1) = 0');
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const bindings = query ? config.search.map(() => pattern) : [];
  const count = await db.prepare(`SELECT COUNT(*) AS total FROM ${config.table}${where}`).bind(...bindings).first();
  const total = Number(count?.total || 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pages);
  const rows = await db.prepare(`SELECT * FROM ${config.table}${where} ORDER BY ${config.order} LIMIT ? OFFSET ?`).bind(...bindings, pageSize, (page - 1) * pageSize).all();
  return { items: (rows.results || []).map(mapper), pagination: { page, pageSize, total, pages } };
}
