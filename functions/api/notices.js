import { json, requireDb } from '../_shared/http.js';
import { mapNotice } from '../_shared/cms.js';

// ?fields=summary: 같은 목록에서 긴 본문(content·contentEn)만 뺀다 — 티저·목록용 경량 응답.
// 그 밖의 값이나 쿼리 없음은 기존 전체 응답 그대로다.
function summary({ content: _content, contentEn: _contentEn, ...rest }) {
  return rest;
}

export async function onRequestGet({ request, env }) {
  const summaryOnly = request ? new URL(request.url).searchParams.get('fields') === 'summary' : false;
  try {
    const result = await requireDb(env)
      // date는 저장 시 YYYY-MM-DD로 정규화되지만, 과거 행·자유 텍스트가 섞여도 순서가 뒤집히지
      // 않도록 정렬에서도 포맷을 정규화한다(0012 참조).
      .prepare("SELECT * FROM notices WHERE published = 1 ORDER BY pinned DESC, date(replace(date, '.', '-')) DESC, created_at DESC")
      .all();
    const items = (result.results || []).map(mapNotice);
    return json({ items: summaryOnly ? items.map(summary) : items },{ cacheControl: 'public, max-age=60' });
  } catch (error) {
    console.error('Public notices API unavailable', error);
    return json({ items: [], warning: 'notices unavailable' }, { status: 503, cacheControl: 'no-store' });
  }
}
