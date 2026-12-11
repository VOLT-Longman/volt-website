import { json, requireDb } from '../_shared/http.js';
import { mapNotice } from '../_shared/cms.js';

// ?fields=summary: 같은 목록에서 긴 본문(content·contentEn)만 뺀다 — 티저·목록용 경량 응답.
// 그 밖의 값이나 쿼리 없음은 기존 전체 응답 그대로다.
// 본문 대신 목록 카드에 보이는 짧은 미리보기(excerpt · 영어 본문이 있으면 excerptEn)를 넣는다: 홈에서 받은 가벼운 목록으로
// 공지 화면을 먼저 그려도 카드 높이가 본문이 도착한 뒤와 같다(카드가 밀리지 않는다).
function summary({ content, contentEn, ...rest }) {
  return { ...rest, excerpt: noticeExcerpt(content), ...(contentEn ? { excerptEn: noticeExcerpt(contentEn) } : {}) };
}

// js/notices.js 의 noticeExcerpt 와 같은 규칙이어야 한다(소제목 · 구분선 · 빈 줄을 건너뛰고 220자까지).
// 한쪽을 고치면 다른 쪽도 고친다 — tests/smoke/home-1211.spec.js 가 본문 도착 전후의 카드 글 · 높이가 같은지 본다.
const EXCERPT_MAX_LENGTH = 220;
function noticeExcerpt(content) {
  const lines = String(content || '').split(/\r?\n/).map((line) => line.trim()).filter((line) => (
    line && !/^[■□◆◇●○▶▷※#]/u.test(line) && !/^[\s⸻─━—–=_*·.-]+$/u.test(line)
  ));
  const text = lines.join(' ').replace(/\s+/g, ' ');
  return text.length > EXCERPT_MAX_LENGTH ? `${text.slice(0, EXCERPT_MAX_LENGTH).trimEnd()}…` : text;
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
