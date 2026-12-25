import { localizationInput, mapLocalization } from './cms-localization.js';
import { createId, error, limitText, sanitizeText, toBooleanInt } from './http.js';
import { currentPictureUrl } from './upload-cleanup.js';

export const DUPLICATE_ID_MESSAGE = '같은 ID의 항목이 이미 있습니다. 다른 ID를 입력하거나 기존 항목을 수정해 주세요.';

// 관리자가 이미 있는 id로 새 항목을 만들면 D1의 UNIQUE 제약 오류가 처리되지 않은 500이 됐다.
// 그 경우만 409로 바꾸고, 다른 오류는 그대로 던진다.
export async function insertOrConflict(insert) {
  try {
    await insert();
    return null;
  } catch (caught) {
    if (/UNIQUE constraint failed|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(String(caught?.message ?? caught))) return error(DUPLICATE_ID_MESSAGE, 409);
    throw caught;
  }
}

// 낙관적 잠금: 클라이언트가 수정 시작 시점의 updatedAt(expectedUpdatedAt)을 보내면
// 현재 행의 updated_at과 비교한다. 다르면 다른 관리자가 먼저 저장한 것 → 409.
// 라우트의 UPDATE도 읽은 버전을 조건으로 검사한다. 구버전 클라이언트도 동시 저장 시 409를 받는다.
export function nextUpdatedAt(existing = {}) {
  return new Date(Math.max(Date.now(), (Date.parse(existing.updated_at) || 0) + 1)).toISOString();
}

export const CONFLICT_MESSAGE = '다른 관리자가 먼저 저장했습니다. 목록을 새로고침해 최신 내용을 확인한 뒤 다시 수정해 주세요.';

export function hasUpdateConflict(body, existing) {
  const expected = body?.expectedUpdatedAt;
  if (expected === undefined || expected === null) return false;
  return String(expected) !== String(existing?.updated_at ?? '');
}

export function mapNotice(row) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    tag: row.tag || '공지',
    // EN 다국어 필드(비어 있으면 프론트가 KO로 fallback). 없으면 빈 문자열.
    titleEn: row.title_en || '',
    contentEn: row.content_en || '',
    tagEn: row.tag_en || '',
    pinned: Boolean(row.pinned),
    published: Boolean(row.published),
    date: row.date || row.created_at || '',
    updatedAt: row.updated_at || ''
  };
}

export function noticeInput(body, existing = {}) {
  const timestamp = nextUpdatedAt(existing);
  return {
    id: existing.id || sanitizeText(body.id) || createId('notice'),
    title: limitText(body.title, 200),
    content: limitText(body.content, 20000),
    tag: limitText(body.tag, 20, '공지'),
    // EN 필드는 optional. 빈 값/미제공은 null로 통일, 문자열 아니면 명확히 거부.
    title_en: localizedTextInput(body.titleEn ?? body.title_en, 200),
    content_en: localizedTextInput(body.contentEn ?? body.content_en, 20000),
    tag_en: localizedTextInput(body.tagEn ?? body.tag_en, 20),
    pinned: toBooleanInt(body.pinned),
    published: body.published === undefined ? 1 : toBooleanInt(body.published),
    date: normalizeNoticeDate(limitText(blankAsUnset(body.date), 40, koreanDate(timestamp))),
    created_at: existing.created_at || timestamp,
    updated_at: timestamp
  };
}

// limitText는 빈 문자열을 "값 있음"으로 보고 기본값을 건너뛴다. 관리자 화면에서 날짜를 지우고
// 저장하면 빈 날짜가 그대로 들어가고(운영 ann-006이 그 사례), 그 공지는 정렬에서 맨 아래로 밀린다.
// 빈 문자열·공백은 미입력으로 되돌려 기본값(오늘)이 적용되게 한다.
function blankAsUnset(value) {
  return typeof value === 'string' && value.trim() === '' ? undefined : value;
}

// CMS editors operate on Korean calendar dates. UTC midnight can otherwise
// assign yesterday to records created between 00:00 and 08:59 in Seoul.
export function koreanDate(timestamp) {
  return new Date(Date.parse(timestamp) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// 공지 날짜 저장 포맷은 YYYY-MM-DD 하나로 고정한다.
// 시드는 점 포맷, 관리자 UI(<input type="date">)와 기본값은 대시라 두 포맷이 섞이면
// 원문 문자열 정렬이 뒤집힌다('.'(0x2E) > '-'(0x2D) → DESC에서 점이 무조건 위).
// 표시 계층이 대시→점으로 변환해 렌더하므로 화면 표기는 바뀌지 않는다.
// 날짜로 해석되지 않는 값(예: '미정')은 사실을 바꾸지 않기 위해 그대로 둔다.
function normalizeNoticeDate(value) {
  const text = String(value ?? '').trim();
  return /^\d{4}\.\d{2}\.\d{2}$/.test(text) ? text.replace(/\./g, '-') : text;
}

// optional 다국어 텍스트: 미제공/빈 값 → null, 문자열 아니면 throw(잘못된 타입), 길이 초과 throw.
function localizedTextInput(value, maxLength) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new Error('Invalid localized field type');
  const text = limitText(value, maxLength);
  return text ? text : null;
}

const EVENT_START_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// 0019 마이그레이션(start_time 컬럼)은 운영 D1에 손으로 적용하므로 코드가 먼저 배포될 수 있다.
// 쓰기 전에 컬럼이 있는지 확인하고, 확인 자체가 실패하면 없는 것으로 보아 저장은 항상 성공하게 한다.
export async function eventsHaveStartTime(db) {
  try {
    const result = await db.prepare('PRAGMA table_info(events)').all();
    return (result.results || []).some((column) => column.name === 'start_time');
  } catch (_error) {
    return false;
  }
}

export function mapEvent(row) {
  return { ...mapLocalization('events', row), id: row.id, title: row.title, description: row.description || '', type: row.type || '작전', status: row.status || '예정', dateLabel: row.date_label || row.event_date || '', eventDate: row.event_date || '', startTime: row.event_date && row.start_time ? row.start_time : '', published: Boolean(row.published), updatedAt: row.updated_at || '' };
}

export function eventInput(body, existing = {}) {
  const timestamp = nextUpdatedAt(existing);
  const dateLabel = limitText(body.dateLabel || body.date_label || body.date, 80);
  const rawDate = body.eventDate || body.event_date || (/^\d{4}[.-]\d{2}[.-]\d{2}$/.test(dateLabel) ? dateLabel.replace(/\./g, '-') : '');
  const eventDate = limitText(rawDate, 10);
  if (eventDate && (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !Number.isFinite(Date.parse(eventDate)) || new Date(eventDate).toISOString().slice(0, 10) !== eventDate)) throw new Error('Invalid event date (YYYY-MM-DD required)');
  // 시작 시각(한국 시간 'HH:MM')은 선택 항목이다. 요청에 아예 없으면(구버전 화면) 기존 값을 지키고,
  // 빈 값이면 지운다. 날짜 없는 일정은 시각만 따로 보여 줄 수 없으므로 null로 저장한다.
  const rawStartTime = body.startTime ?? body.start_time;
  const startTime = rawStartTime === undefined ? (existing.start_time || '') : rawStartTime === null ? '' : String(rawStartTime).trim();
  if (startTime && !EVENT_START_TIME_PATTERN.test(startTime)) throw new Error('Invalid start time (HH:MM required)');
  return {
    translations_json: localizationInput('events', body, existing),
    id: existing.id || sanitizeText(body.id) || createId('event'),
    title: limitText(body.title, 200),
    description: limitText(body.description, 20000),
    type: limitText(body.type, 20, '작전'),
    status: limitText(body.status, 20, '예정'),
    date_label: dateLabel || eventDate,
    event_date: eventDate || null,
    start_time: eventDate && startTime ? startTime : null,
    published: body.published === undefined ? 1 : toBooleanInt(body.published),
    created_at: existing.created_at || timestamp,
    updated_at: timestamp
  };
}

export function mapGallery(row) {
  return { ...mapLocalization('gallery', row), id: row.id, title: row.title, description: row.description || '', category: row.category || '기타', src: currentPictureUrl(row.image_url), thumb: currentPictureUrl(row.thumb_url || row.image_url), date: row.date || '', sortOrder: Number(row.sort_order || 0), published: Boolean(row.published), updatedAt: row.updated_at || '' };
}

export function galleryInput(body, existing = {}) {
  const timestamp = nextUpdatedAt(existing);
  return {
    translations_json: localizationInput('gallery', body, existing),
    id: existing.id || sanitizeText(body.id) || createId('gallery'),
    title: limitText(body.title, 200),
    description: limitText(body.description, 20000),
    category: limitText(body.category, 40, '기타'),
    image_url: pictureInput(body.imageUrl || body.image_url || body.src),
    thumb_url: pictureInput(body.thumbUrl || body.thumb_url || body.thumb || body.imageUrl || body.image_url || body.src),
    // 공지와 같은 이유로 빈 문자열을 미입력으로 되돌린다(blankAsUnset 주석 참조).
    date: limitText(blankAsUnset(body.date), 40, koreanDate(timestamp)),
    sort_order: finiteNumberOr(body.sortOrder ?? body.sort_order, 0),
    published: body.published === undefined ? 1 : toBooleanInt(body.published),
    created_at: existing.created_at || timestamp,
    updated_at: timestamp
  };
}



export function mapPartnerFleet(row) {
  return { ...mapLocalization('partners', row),
    id: row.id,
    name: row.name,
    region: row.region || '',
    game: row.game || '',
    focus: row.focus || '',
    description: row.description || '',
    memberCount: row.member_count === null || row.member_count === undefined ? null : Number(row.member_count),
    discordUrl: row.discord_url || '',
    websiteUrl: row.website_url || '',
    photoUrl: currentPictureUrl(row.photo_url || row.logo_url || ''),
    imageUrl: currentPictureUrl(row.photo_url || row.logo_url || ''),
    logoUrl: currentPictureUrl(row.logo_url || ''),
    established: row.established || '',
    sortOrder: Number(row.sort_order || 0),
    published: Boolean(row.published),
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || ''
  };
}

export function partnerFleetInput(body, existing = {}) {
  const timestamp = nextUpdatedAt(existing);
  return {
    translations_json: localizationInput('partners', body, existing),
    id: existing.id || sanitizeText(body.id) || createId('partner'),
    name: limitText(body.name, 200),
    region: limitText(body.region, 80),
    game: limitText(body.game, 80),
    focus: limitText(body.focus, 120),
    description: limitText(body.description, 20000),
    member_count: nullableNumber(body.memberCount ?? body.member_count),
    discord_url: nullableHttpUrl(body.discordUrl || body.discord_url),
    website_url: nullableHttpUrl(body.websiteUrl || body.website_url),
    photo_url: pictureInput(body.photoUrl || body.photo_url || body.imageUrl || body.image_url || body.logoUrl || body.logo_url),
    logo_url: pictureInput(body.logoUrl || body.logo_url),
    established: limitText(body.established, 80),
    sort_order: finiteNumberOr(body.sortOrder ?? body.sort_order, 0),
    published: body.published === undefined ? 1 : toBooleanInt(body.published),
    created_at: existing.created_at || timestamp,
    updated_at: timestamp
  };
}

export function mapLeader(row) {
  const extras = parseJsonObject(row.extras);
  return { ...mapLocalization('leadership', row),
    id: row.id,
    name: row.name,
    role: row.role || '',
    discord: row.discord || '',
    description: row.description || '',
    duties: row.duties || '',
    avatar: row.avatar || (row.name || '?').charAt(0).toUpperCase(),
    avatarUrl: currentPictureUrl(row.avatar_url || ''),
    photoUrl: currentPictureUrl(row.avatar_url || ''),
    imageUrl: currentPictureUrl(row.avatar_url || ''),
    avatarGradient: row.avatar_gradient || '',
    avatarStyle: row.avatar_style || '',
    details: Array.isArray(extras.details) ? extras.details.map((item, index) => ({ ...item, title_en: mapLocalization('leadership', row).detailsEn[index]?.title || '', content_en: mapLocalization('leadership', row).detailsEn[index]?.content || '' })) : undefined,
    competencies: Array.isArray(extras.competencies) ? extras.competencies : undefined,
    sortOrder: Number(row.sort_order || 0),
    published: row.published === null || row.published === undefined ? true : Boolean(row.published),
    updatedAt: row.updated_at || ''
  };
}

export function leaderInput(body, existing = {}) {
  const timestamp = nextUpdatedAt(existing);
  return {
    translations_json: localizationInput('leadership', body, existing),
    id: existing.id || sanitizeText(body.id) || createId('leader'),
    name: limitText(body.name, 80),
    role: limitText(body.role, 160),
    discord: limitText(body.discord, 80),
    description: limitText(body.description, 4000),
    duties: limitText(body.duties, 2000),
    avatar: limitText(body.avatar, 8),
    avatar_url: pictureInput(body.avatarUrl || body.avatar_url || body.photoUrl || body.photo_url || body.imageUrl || body.image_url),
    avatar_gradient: limitText(body.avatarGradient || body.avatar_gradient, 200),
    // 관리자 화면은 avatarStyle을 보내지 않는다. 요청에 없으면 기존 값을 지킨다(대표 카드 강조 유지).
    avatar_style: limitText(body.avatarStyle ?? body.avatar_style ?? existing.avatar_style ?? '', 20),
    // 상세 항목(details/competencies)은 관리자 UI 미노출 — 기존 값을 보존한다.
    extras: existing.extras ?? null,
    sort_order: finiteNumberOr(body.sortOrder ?? body.sort_order, 0),
    published: publishedInput(body, existing),
    created_at: existing.created_at || timestamp,
    updated_at: timestamp
  };
}

export function mapTimelineEntry(row) {
  return { ...mapLocalization('timeline', row),
    id: row.id,
    date: row.date_label || '',
    dateLabel: row.date_label || '',
    title: row.title,
    description: row.description || '',
    sortOrder: Number(row.sort_order || 0),
    published: Boolean(row.published),
    updatedAt: row.updated_at || ''
  };
}

export function timelineInput(body, existing = {}) {
  const timestamp = nextUpdatedAt(existing);
  return {
    translations_json: localizationInput('timeline', body, existing),
    id: existing.id || sanitizeText(body.id) || createId('tl'),
    date_label: limitText(body.dateLabel || body.date_label || body.date, 40),
    title: limitText(body.title, 200),
    description: limitText(body.description, 4000),
    sort_order: finiteNumberOr(body.sortOrder ?? body.sort_order, 0),
    published: body.published === undefined ? 1 : toBooleanInt(body.published),
    created_at: existing.created_at || timestamp,
    updated_at: timestamp
  };
}

function parseJsonObject(value) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_error) {
    return {};
  }
}

const CANONICAL_OVERRIDE_FIELDS = ['manufacturer', 'role', 'focus', 'size', 'crew', 'cargo', 'priceUsd', 'implemented', 'plannerEligible', 'tags', 'description'];

// override는 표시 이름과 숨김만 담는다. 사양·분류·설명은 canonical/localization/operational
// 계층이 유일 사실원이므로, D1에 남아 있는 레거시 컬럼 값은 공개 출력에 싣지 않는다
// (오래된 API 캐시나 정지 데이터가 사실값을 덮지 못하게 하는 장치).
export function mapShipOverride(row) {
  return {
    id: row.ship_id,
    shipId: row.ship_id,
    name: row.name,
    nameKo: row.name_ko,
    hidden: row.hidden === null || row.hidden === undefined ? null : Boolean(row.hidden),
    updatedAt: row.updated_at
  };
}

export function shipOverrideInput(shipId, body, existing = {}) {
  const unsupported = CANONICAL_OVERRIDE_FIELDS.filter((field) => Object.hasOwn(body || {}, field));
  if (unsupported.length) throw new Error(`Canonical ShipDB does not accept source overrides: ${unsupported.join(', ')}`);
  return {
    ship_id: limitText(shipId, 120),
    name: nullableText(body.name, 200),
    name_ko: nullableText(body.nameKo ?? body.name_ko, 200),
    hidden: nullableBooleanInt(body.hidden),
    updated_at: nextUpdatedAt(existing)
  };
}

// 사진 주소는 어떤 옛 주소나 임시 주소로 들어와도 사이트의 대표 주소 하나로 저장한다.
function pictureInput(value) {
  return currentPictureUrl(nullableHttpUrl(value));
}

function nullableHttpUrl(value, maxLength = 2048) {
  const text = nullableText(value, maxLength);
  if (!text) return null;
  let url;
  try {
    url = new URL(text);
  } catch (_error) {
    throw new Error('Invalid URL');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid URL scheme');
  return text;
}

function nullableText(value, maxLength = 2000) {
  const text = limitText(value, maxLength);
  return text ? text : null;
}


function nullableNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('Invalid number');
  return number;
}

// D-6: sort_order는 bare Number()라 비수치 입력이 NaN으로 조용히 D1에 바인딩될 수 있었다.
// 값이 있으면 finite 검증 후 사용, 없으면 fallback(기존 관례상 0).
function finiteNumberOr(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('Invalid number');
  return number;
}

function nullableBooleanInt(value) {
  if (value === null || value === undefined || value === '') return null;
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
}

function publishedInput(body, existing = {}) {
  if (body.published !== undefined) return toBooleanInt(body.published);
  if (existing.published !== null && existing.published !== undefined) return toBooleanInt(existing.published);
  return 1;
}
