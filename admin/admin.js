const state = {
  dirty: false,
  tab: 'notices',
  items: [],
  editing: null,
  galleryImageUrls: [],
  galleryFiles: [],
  shipOverrides: new Map(),
  shipOverridesLoaded: false,
  shipQuery: '',
  shipFilter: 'all',
  shipSort: 'default',
  listQuery: '',
  listStatus: '',
  listPage: 1,
  listLoading: false,
  listError: '',
  pagination: null,
  saving: false,
  pendingUploads: 0,
  formRevision: 0,
  sessionExpired: false,
  unsavedUploads: new Map()
};
const CANONICAL_SHIP_OVERRIDE_KEYS = new Set(['name', 'nameKo', 'hidden']);

const NOTICE_TAGS = ['공지', '중요', '업데이트', '이벤트', '작전', '시스템', '모집'];
const EVENT_TYPES = ['정기작전', '합동작전', '이벤트', '회의', '훈련', '점검', '기타'];
const EVENT_STATUSES = ['예정', '진행중', '완료', '취소', '연기'];
const GALLERY_CATEGORIES = ['작전', '함선', '풍경', '이벤트', '기타'];
const PARTNER_REGIONS = ['한국', '아시아', '글로벌', '북미', '유럽', '기타'];
const PARTNER_GAMES = ['Star Citizen', '기타'];
const GALLERY_MAX_SIZE = 10 * 1024 * 1024;
const SHIP_SEARCH_DELAY_MS = 200;
const NARROW_LAYOUT_PX = 860;

let shipSearchTimer = null;
let loadItemsRevision = 0;
let shipBaseCache = null;
let galleryFileNumbers = new WeakMap();
let galleryBatchSize = 0;
let shipScriptsPromise = null;
let lastBusyNotice = 0;
const adminAssetVersion = new URL(document.currentScript?.src || location.href).searchParams.get('v');

const CONFIG = {
  notices: { title: '공지', endpoint: '/api/admin/notices', fields: ['title', 'content', 'tag', 'titleEn', 'contentEn', 'tagEn', 'date', 'pinned', 'published'] },
  events: { title: '일정', endpoint: '/api/admin/events', fields: ['title', 'description', 'type', 'status', 'dateLabel', 'eventDate', 'startTime', 'published', 'titleEn', 'descriptionEn', 'typeEn', 'statusEn', 'dateLabelEn'] },
  gallery: { title: '갤러리', endpoint: '/api/admin/gallery', fields: ['title', 'description', 'category', 'date', 'sortOrder', 'published', 'titleEn', 'descriptionEn', 'categoryEn'] },
  'partner-fleets': { title: '협력함대', endpoint: '/api/admin/partner-fleets', fields: ['name', 'region', 'game', 'focus', 'description', 'memberCount', 'discordUrl', 'websiteUrl', 'photoUrl', 'logoUrl', 'established', 'sortOrder', 'published', 'nameEn', 'regionEn', 'gameEn', 'focusEn', 'descriptionEn', 'establishedEn'] },
  leadership: { title: '운영진', endpoint: '/api/admin/leadership', fields: ['name', 'role', 'discord', 'description', 'duties', 'avatarUrl', 'avatar', 'avatarGradient', 'sortOrder', 'published', 'nameEn', 'roleEn', 'descriptionEn', 'dutiesEn', 'detailsEn', 'competenciesEn'] },
  timeline: { title: '연혁', endpoint: '/api/admin/timeline', fields: ['dateLabel', 'title', 'description', 'sortOrder', 'published', 'titleEn', 'descriptionEn', 'dateLabelEn'] },
  ships: { title: '함선DB', endpoint: '/api/admin/ships', fields: [] }
};

const FIELD_OPTIONS = {
  notices: { tag: NOTICE_TAGS },
  events: { type: EVENT_TYPES, status: EVENT_STATUSES },
  gallery: { category: GALLERY_CATEGORIES },
  'partner-fleets': { region: PARTNER_REGIONS, game: PARTNER_GAMES }
};

// 업로드 위젯으로 그릴 이미지 URL 필드. 업로드와 URL 직접 입력을 모두 지원한다.
const IMAGE_FIELDS = {
  'partner-fleets': ['photoUrl', 'logoUrl'],
  leadership: ['avatarUrl']
};

const LABELS = {
  nameEn: "영어 이름",
  descriptionEn: "영어 설명",
  typeEn: "영어 유형",
  statusEn: "영어 상태",
  dateLabelEn: "영어 표시 날짜",
  categoryEn: "영어 분류",
  regionEn: "영어 지역",
  gameEn: "영어 게임",
  focusEn: "영어 주 역할",
  establishedEn: "영어 창설",
  roleEn: "영어 역할",
  dutiesEn: "영어 주요 업무",
  detailsEn: "영어 상세 항목",
  competenciesEn: "영어 핵심 역량",
  title: '제목',
  content: '내용',
  tag: '태그',
  titleEn: '영어 제목 (EN)',
  contentEn: '영어 본문 (EN)',
  tagEn: '영어 태그 (EN)',
  date: '날짜',
  pinned: '고정',
  published: '게시',
  description: '설명',
  type: '유형',
  status: '상태',
  dateLabel: '표시 날짜',
  eventDate: '실제 날짜',
  startTime: '시작 시간',
  category: '카테고리',
  memberCount: '멤버 수',
  discordUrl: 'Discord 초대 주소',
  websiteUrl: '웹사이트 주소',
  photoUrl: '사진',
  logoUrl: '로고',
  established: '창설',
  sortOrder: '정렬 순서',
  manufacturer: '제조사',
  role: '역할',
  focus: '주 역할',
  size: '크기',
  crew: '승무원',
  cargo: '화물량',
  priceUsd: '가격(USD)',
  implemented: '구현 여부',
  plannerEligible: '무역플래너 노출',
  tags: '태그',
  name: '이름',
  shipNameEn: '영문 함선명 (EN)',
  shipNameKo: '한글 함선명 (KO)',
  region: '지역',
  game: '게임',
  discord: 'Discord',
  duties: '주요 업무',
  avatarUrl: '프로필 사진',
  avatar: '사진 대신 보일 글자',
  avatarGradient: '사진 없을 때 배경색'
};

// 스위치(체크박스) 옆에 보이는 글. 무엇이 켜지는지 문장으로 적는다.
const CHECK_LABELS = { published: '홈페이지에 게시', pinned: '맨 위에 고정' };

// 화면을 묶음으로 나눠 그린다. 배열 안의 배열은 두 칸으로 나란히 놓는다.
const FORM_GROUPS = {
  events: [['일정 내용', ['title', 'description', ['type', 'status']]], ['날짜와 시간', [['eventDate', 'startTime'], 'dateLabel']], ['게시 설정', ['published']]],
  gallery: [['사진 설명', ['title', 'description', ['category', 'date']]], ['게시 설정', ['sortOrder', 'published']]],
  'partner-fleets': [['함대 정보', ['name', ['region', 'game'], 'focus', 'description', ['memberCount', 'established']]], ['연결 주소', ['discordUrl', 'websiteUrl']], ['사진과 로고', ['photoUrl', 'logoUrl']], ['게시 설정', ['sortOrder', 'published']]],
  leadership: [['운영진 정보', ['name', 'role', 'discord', 'description', 'duties']], ['프로필 사진', ['avatarUrl', ['avatar', 'avatarGradient']]], ['게시 설정', ['sortOrder', 'published']]],
  timeline: [['연혁 내용', ['dateLabel', 'title', 'description']], ['게시 설정', ['sortOrder', 'published']]]
};

// 서버가 받는 최대 글자 수(functions/_shared/cms.js, cms-localization.js 와 같은 값).
const FIELD_LIMITS = {
  notices: { title: 200, content: 20000, tag: 20, titleEn: 200, contentEn: 20000, tagEn: 20 },
  events: { title: 200, description: 20000, dateLabel: 80, titleEn: 200, descriptionEn: 20000, typeEn: 20, statusEn: 20, dateLabelEn: 80 },
  gallery: { title: 200, description: 20000, titleEn: 200, descriptionEn: 20000, categoryEn: 40 },
  'partner-fleets': { name: 200, focus: 120, description: 20000, established: 80, nameEn: 200, regionEn: 80, gameEn: 80, focusEn: 120, descriptionEn: 20000, establishedEn: 80 },
  leadership: { name: 80, role: 160, discord: 80, description: 4000, duties: 2000, avatar: 8, avatarGradient: 200, nameEn: 80, roleEn: 160, descriptionEn: 4000, dutiesEn: 2000 },
  timeline: { dateLabel: 40, title: 200, description: 4000, titleEn: 200, descriptionEn: 4000, dateLabelEn: 40 },
  ships: { name: 200, nameKo: 200 }
};

const REQUIRED_MESSAGES = {
  notices: { title: '한국어 제목은 필수입니다.', content: '한국어 본문은 필수입니다.' },
  events: { title: '일정 제목은 필수입니다.' },
  gallery: { title: '갤러리 제목은 필수입니다.' },
  'partner-fleets': { name: '함대 이름은 필수입니다.' },
  leadership: { name: '이름은 필수입니다.' },
  timeline: { title: '제목은 필수입니다.', dateLabel: '표시 날짜는 필수입니다.' }
};

// 입력칸 아래 도움말. '탭.필드'가 있으면 그것을 먼저 쓴다.
const FIELD_HELP = {
  'notices.date': '비워 두면 오늘 날짜로 저장됩니다.',
  'gallery.date': '비워 두면 오늘 날짜로 저장됩니다.',
  'events.dateLabel': '화면에 보이는 날짜 글자입니다. 비워 두면 실제 날짜가 그대로 보입니다.',
  'timeline.dateLabel': '실제 연도로 적어 주세요 (예: 2026.05)',
  eventDate: '달력에서 고르면 날짜순으로 정리됩니다.',
  startTime: '한국 시간 기준입니다. 비워 두면 날짜만 보입니다. 실제 날짜도 함께 골라 주세요.',
  sortOrder: '숫자가 작을수록 앞에 나옵니다.',
  memberCount: '숫자만 넣어 주세요. 모르면 비워 두세요.',
  discordUrl: 'https:// 로 시작하는 주소를 넣어 주세요.',
  websiteUrl: 'https:// 로 시작하는 주소를 넣어 주세요.',
  avatar: '사진이 없을 때 보이는 글자입니다. 비워 두면 이름 첫 글자가 쓰입니다.',
  avatarGradient: '비워 두면 기본 색이 쓰입니다. 담당자가 알려 준 값이 있을 때만 넣어 주세요.'
};

const TEXTAREA_FIELDS = new Set(['content', 'contentEn', 'description', 'duties', 'descriptionEn', 'dutiesEn']);
const URL_FIELDS = ['discordUrl', 'websiteUrl', 'photoUrl', 'logoUrl', 'avatarUrl'];
const NUMBER_FIELDS = ['sortOrder', 'memberCount'];
// 운영진 영어 상세 항목·핵심 역량: 줄 단위 입력칸으로 그리고, 서버에는 예전과 같은 배열 글자로 보낸다.
const REPEAT_FIELDS = { detailsEn: 'details', competenciesEn: 'competencies' };
const PUBLIC_LINKS = { notices: '/#notices', events: '/#schedule', gallery: '/#gallery', 'partner-fleets': '/#partner-fleets', leadership: '/#leadership', timeline: '/#timeline', ships: '/#ships' };
const DUPLICATE_TABS = new Set(['notices', 'events', 'partner-fleets', 'leadership', 'timeline']);
const SESSION_EXPIRED_MESSAGE = '로그인이 만료됐습니다. 다시 로그인하면 작성 중인 내용을 이어서 저장할 수 있습니다.';
const AUTH_PATHS = new Set(['/api/admin/session', '/api/admin/login', '/api/admin/discord-login', '/api/admin/logout']);

// 서버가 영어로 돌려주는 오류를 쉬운 한국어로 바꾼다. 한국어 메시지는 그대로 보여 준다.
const SERVER_ERRORS = [
  [/^Missing required fields$/, '꼭 넣어야 하는 칸이 비어 있습니다. 제목(이름)을 확인해 주세요.'],
  [/^Invalid event date/, '실제 날짜가 올바르지 않습니다. 달력에서 다시 골라 주세요.'],
  [/^Invalid start time/, '시작 시간이 올바르지 않습니다. 예: 21:00'],
  [/^Invalid URL( scheme)?$/, '주소가 올바르지 않습니다. https:// 로 시작하는 주소를 넣어 주세요.'],
  [/^Invalid number$/, '숫자 칸에 숫자가 아닌 값이 들어 있습니다.'],
  [/^Input is too long \(max (\d+) characters\)$/, (match) => `글이 너무 깁니다. ${match[1]}자 안으로 줄여 주세요.`],
  [/^Invalid localized field: (\w+)$/, (match) => `${plainLabel(match[1]) || '영어 입력'} 칸의 글이 너무 길거나 형식이 맞지 않습니다.`],
  [/^(\w+): JSON array required$/, (match) => `${plainLabel(match[1]) || '영어 입력'} 칸의 형식이 맞지 않습니다. 항목을 다시 입력해 주세요.`],
  [/^Invalid localized field type$/, '영어 칸의 형식이 맞지 않습니다. 다시 입력해 주세요.'],
  [/^Invalid input$/, '입력한 내용을 저장할 수 없습니다. 다시 확인해 주세요.'],
  [/^Canonical ShipDB does not accept/, '함선 화면에서는 이름과 숨김만 바꿀 수 있습니다.'],
  [/^Missing ship id$/, '목록에서 함선을 먼저 골라 주세요.'],
  [/^Not found$/, '이미 삭제됐거나 찾을 수 없는 항목입니다. 목록을 새로 고쳐 주세요.'],
  [/^History not found$/, '이력을 찾을 수 없습니다. 이력을 다시 조회해 주세요.'],
  [/^Unauthorized$/, SESSION_EXPIRED_MESSAGE],
  [/^Invalid credentials$/, '비밀번호가 올바르지 않습니다.'],
  [/^Forbidden$/, '이 작업을 할 권한이 없습니다.'],
  [/^Method not allowed$/, '지원하지 않는 요청입니다. 화면을 새로 고친 뒤 다시 시도해 주세요.'],
  [/^File is too large$/, '사진이 너무 큽니다. 10MB 이하로 줄여 주세요.'],
  [/^Image is too large$/, '원본 사진이 너무 커서 처리할 수 없습니다.'],
  [/^Unsupported or invalid image type$/, 'JPG, PNG, WEBP 사진만 올릴 수 있습니다.'],
  [/^File is required$/, '올릴 사진을 골라 주세요.'],
  [/^Image not found$/, '원본 사진을 찾을 수 없습니다.'],
  [/^Invalid upload keys?$/, '삭제할 수 없는 파일입니다. 목록을 다시 확인해 주세요.'],
  [/^Missing R2 binding/, '사진 저장소가 연결되어 있지 않습니다. 관리 담당자에게 알려 주세요.'],
  [/^Invalid (maintenance action|collection|restore request)$/, '요청을 처리할 수 없습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.'],
  [/^Current version is required$/, '최신 내용을 확인할 수 없습니다. 이력을 다시 조회해 주세요.'],
  [/0015 마이그레이션/, '변경 이력 기능이 아직 준비되지 않았습니다. 관리 담당자에게 알려 주세요.']
];

const $ = (selector) => document.querySelector(selector);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[char]));
}

function plainLabel(field) {
  return String(LABELS[field] || '').replace(/\s*\((EN|KO)\)$/, '');
}

function translateServerError(message, status) {
  const text = String(message || '').trim();
  for (const [pattern, replacement] of SERVER_ERRORS) {
    const match = text.match(pattern);
    if (match) return typeof replacement === 'function' ? replacement(match) : replacement;
  }
  if (/[가-힣]/.test(text)) return text;
  if (status === 401) return SESSION_EXPIRED_MESSAGE;
  return status >= 500 ? '서버 오류가 발생했습니다. 잠시 후 다시 시도하세요.' : '요청을 처리하지 못했습니다. 다시 시도해 주세요.';
}

// 잠깐 떴다 사라지는 알림. 입력을 이어 가도 지워지지 않는다.
function showToast(message, tone = 'success', duration = 4500) {
  const region = $('#toast-region');
  if (!region || !message) return;
  const node = el('div', 'toast', message);
  node.dataset.tone = tone;
  region.append(node);
  while (region.children.length > 3) region.firstElementChild.remove();
  setTimeout(() => {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 300);
  }, tone === 'error' ? Math.max(duration, 7000) : duration);
}

// 저장·업로드 중이라 누른 것이 무시될 때 이유를 알려 준다.
function notifyBusy() {
  const now = Date.now();
  if (now - lastBusyNotice < 2500) return;
  lastBusyNotice = now;
  showToast(state.pendingUploads && !state.saving
    ? '사진을 올리는 중입니다. 끝난 뒤에 다시 눌러 주세요.'
    : '처리하는 중입니다. 끝난 뒤에 다시 눌러 주세요.', 'info', 3000);
}

function isBusy() {
  if (!state.saving && !state.pendingUploads) return false;
  notifyBusy();
  return true;
}

async function api(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('요청 시간이 초과됐습니다. 다시 시도해 주세요.');
    throw new Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
  } finally {
    clearTimeout(timeout);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(translateServerError(data.error, response.status));
    err.status = response.status;
    err.serverMessage = String(data.error || '');
    if (response.status === 401 && !AUTH_PATHS.has(path.split('?')[0])) handleSessionExpired();
    throw err;
  }
  return data;
}

// 로그인이 풀리면 대시보드를 숨기기만 한다(지우지 않는다). 다시 로그인하면 쓰던 내용이 그대로 보인다.
function handleSessionExpired() {
  if (state.sessionExpired || $('#dashboard').hidden) return;
  state.sessionExpired = true;
  $('#dashboard').hidden = true;
  $('#login-panel').hidden = false;
  $('#login-message').textContent = SESSION_EXPIRED_MESSAGE;
  const target = $('#discord-login-button').hidden ? $('#login-password') : $('#discord-login-button');
  target.focus();
}

async function checkSession() {
  const session = await api('/api/admin/session');
  $('#preview-environment').hidden = session.environment !== 'preview';
  $('#login-panel').hidden = session.authenticated;
  $('#dashboard').hidden = !session.authenticated;
  $('#discord-login-button').hidden = !session.discordLoginEnabled;
  $('#discord-login-note').hidden = !session.discordLoginEnabled;
  $('#discord-switch-button').hidden = !session.authenticated || !session.discordLoginEnabled || session.identity?.method === 'discord';
  $('#admin-identity').textContent = session.identity?.method === 'discord'
    ? `${session.identity.displayName} · ${session.identity.roles.join(', ')} · Discord 로그인`
    : session.authenticated ? '공통 관리자 비밀번호 로그인' : '';
  if (!session.authenticated) return;
  if (state.sessionExpired) {
    // 만료 뒤 다시 로그인: 편집 중이던 폼은 건드리지 않고 목록만 새로 받는다.
    state.sessionExpired = false;
    await loadItems(false).catch(() => {});
    setFormMessage('다시 로그인했습니다. 작성 중인 내용이 그대로 있습니다. 저장을 다시 눌러 주세요.');
    showToast('다시 로그인했습니다. 작성 중인 내용이 그대로 있습니다.');
    return;
  }
  // 목록 조회 실패는 목록 칸 안에 '다시 시도'와 함께 표시된다.
  renderForm(null);
  await loadItems(false).catch(() => {});
}

async function loginWithDiscord({ redirect = true } = {}) {
  if (state.saving || state.pendingUploads) return;
  if (!state.sessionExpired && !confirmDiscard()) return;
  $('#discord-login-button').disabled = true;
  $('#discord-switch-button').disabled = true;
  try {
    await api('/api/admin/discord-login', { method: 'POST' });
    $('#login-message').textContent = '';
    await checkSession();
  } catch (error) {
    if (error.status === 401 && redirect) {
      if (state.sessionExpired && state.dirty && !confirm('Discord 로그인 화면으로 이동하면 작성 중인 내용이 사라집니다. 이동할까요?')) return;
      state.dirty = false;
      await cleanupAbandonedUploads();
      window.location.assign('/auth/discord/login?returnTo=%2Fadmin%2F');
      return;
    }
    $('#login-message').textContent = error.message;
    if (!$('#dashboard').hidden) setFormMessage(error.message, 'error');
  } finally {
    $('#discord-login-button').disabled = false;
    $('#discord-switch-button').disabled = false;
  }
}

async function login(event) {
  event.preventDefault();
  const button = $('#login-form button[type="submit"]');
  if (button) button.disabled = true;
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: $('#login-password').value })
    });
    $('#login-password').value = '';
    $('#login-message').textContent = '';
    await checkSession();
  } catch (error) {
    $('#login-message').textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
}

async function logout() {
  if (isBusy() || !confirmDiscard()) return;
  const button = $('#logout-button');
  button.disabled = true;
  try {
    await cleanupAbandonedUploads();
    await api('/api/admin/logout', { method: 'POST' });
  } catch (error) {
    // 이미 로그인이 풀린 경우(401)는 로그아웃된 것과 같다. 그 밖의 실패는 알리고 화면을 유지한다.
    if (error.status !== 401) {
      const message = `로그아웃하지 못했습니다. ${error.message}`;
      setFormMessage(message, 'error');
      showToast(message, 'error');
      button.disabled = false;
      return;
    }
  }
  button.disabled = false;
  state.items = [];
  state.editing = null;
  state.dirty = false;
  state.sessionExpired = false;
  try {
    await checkSession();
  } catch (error) {
    $('#dashboard').hidden = true;
    $('#login-panel').hidden = false;
    $('#login-message').textContent = error.message;
  }
}

function confirmDiscard() {
  if (!state.dirty) return true;
  return confirm('저장하지 않은 변경 사항이 있습니다. 이동하면 사라집니다. 계속할까요?');
}

function isNarrowLayout() {
  return window.innerWidth <= NARROW_LAYOUT_PX;
}

// 휴대전화: 목록과 편집기를 한 번에 하나만 보여 준다(CSS는 860px 이하에서만 반응한다).
function setPane(pane) {
  const workspace = $('#content-workspace');
  if (!workspace) return;
  if (pane) workspace.dataset.pane = pane;
  else delete workspace.dataset.pane;
}

function openEditorPane() {
  if (!isNarrowLayout()) return;
  setPane('editor');
  $('.admin-form-card').scrollIntoView({ block: 'start' });
}

function focusFormHeading() {
  $('#form-title').focus({ preventScroll: !isNarrowLayout() });
}

function setTab(tab) {
  if (isBusy()) return;
  if (!confirmDiscard()) return;
  clearTimeout(shipSearchTimer);
  loadItemsRevision += 1;
  state.tab = tab;
  state.listQuery = '';
  state.listStatus = '';
  state.listPage = 1;
  state.pagination = null;
  state.listError = '';
  $('#cms-search').value = '';
  $('#cms-search-label').hidden = tab === 'ships';
  $('#new-button').hidden = tab === 'ships';
  document.dispatchEvent(new Event('cms-tab-change'));
  state.items = [];
  state.editing = null;
  state.galleryImageUrls = [];
  state.galleryFiles = [];
  if (tab === 'ships') state.shipOverridesLoaded = false;
  document.querySelectorAll('[data-tab]').forEach((button) => {
    const active = button.dataset.tab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if ($('#content-workspace').dataset.pane) setPane('list');
  renderForm(null);
  // The empty form was rendered above. A late list response must not replace
  // an image input while the administrator is selecting a file.
  loadItems(false).catch(showFormError);
}

async function loadItems(clearForm = true) {
  const tab = state.tab;
  const requestRevision = ++loadItemsRevision;
  const formRevision = state.formRevision;
  const config = CONFIG[tab];
  $('#list-title').textContent = `${config.title} 목록${tab === 'notices' ? ' · 최신순' : ''}`;
  const hadError = Boolean(state.listError);
  state.listLoading = true;
  state.listError = '';
  // 이미 보이는 행은 그대로 두고(검색 중 깜빡임 방지), 비어 있을 때만 '불러오는 중'을 그린다.
  if (hadError || !state.items.length) renderList();
  else $('#item-list').setAttribute('aria-busy', 'true');
  let items;
  try {
    if (tab === 'ships') {
      items = await loadShipItems(requestRevision);
    } else {
      const params = { page: state.listPage, q: state.listQuery };
      if (state.listStatus) params.status = state.listStatus;
      const data = await api(config.endpoint + '?' + new URLSearchParams(params));
      if (requestRevision !== loadItemsRevision || tab !== state.tab) return;
      items = data.items || [];
      state.pagination = data.pagination || { page: 1, pages: 1, total: items.length };
      state.listPage = state.pagination.page;
    }
  } catch (error) {
    if (requestRevision !== loadItemsRevision || tab !== state.tab) return;
    state.items = [];
    state.listLoading = false;
    state.listError = error.message || '알 수 없는 오류';
    if (tab !== 'ships') state.pagination = { page: 1, pages: 1, total: 0 };
    renderList();
    throw error;
  }
  if (requestRevision !== loadItemsRevision || tab !== state.tab) return;
  state.listLoading = false;
  state.items = sortItemsForTab(items);
  renderList();
  // 휴대전화 첫 화면: 항목이 있으면 목록만 먼저 보여 준다(목록 안 스크롤·떠 있는 저장 줄 없이).
  if (isNarrowLayout() && state.items.length && !state.editing && !state.dirty && !$('#content-workspace').dataset.pane) setPane('list');
  if (clearForm && formRevision === state.formRevision) renderForm(null);
}

function sortItemsForTab(items) {
  if (state.tab !== 'notices') return items;
  return [...items].sort(compareNoticesByLatest);
}

function compareNoticesByLatest(left, right) {
  for (const field of ['date', 'updatedAt']) {
    const difference = getNoticeSortTime(right[field]) - getNoticeSortTime(left[field]);
    if (difference !== 0) return difference;
  }
  return String(right.id || '').localeCompare(String(left.id || ''));
}

function getNoticeSortTime(value) {
  const normalized = String(value || '').trim().replace(/\./g, '-');
  const time = Date.parse(normalized);
  return Number.isNaN(time) ? 0 : time;
}

async function loadShipItems(requestRevision) {
  const source = await loadCanonicalShipSource();
  if (requestRevision !== loadItemsRevision || state.tab !== 'ships') return [];
  if (shipBaseCache?.source !== source) {
    // 표시 이름은 공개 사이트와 같은 자료(presentation)에서 가져온다. 예전 자료(VOLT_DATA.ships)는 없을 수 있다.
    const legacyById = new Map([...(window.VOLT_DATA?.ships || []), ...(source.presentation?.records || [])].map((ship) => [ship.id, ship]));
    const operationalById = new Map((source.operational.records || []).map((record) => [record.id, record]));
    shipBaseCache = {
      source,
      items: source.canonical.ships.map((canonical) => {
        const legacy = legacyById.get(canonical.id) || { id: canonical.id, name: canonical.id };
        return adminShipBase(legacy, canonical, operationalById.get(canonical.id));
      })
    };
  }

  if (!state.shipOverridesLoaded) {
    const payload = await api(CONFIG.ships.endpoint);
    if (requestRevision !== loadItemsRevision || state.tab !== 'ships') return [];
    state.shipOverrides = new Map((payload.items || []).map((item) => [item.shipId, item]));
    state.shipOverridesLoaded = true;
  }

  const items = shipBaseCache.items
    .map((base) => mergeShipItem(base, state.shipOverrides.get(base.id)))
    .filter(matchShipQuery)
    .filter(matchShipFilter);
  return sortShipItems(items);
}

async function loadCanonicalShipSource() {
  await ensureShipScripts();
  const source = window.VOLT_SHIPDB_CANONICAL;
  if (!source) {
    throw new Error('함선 자료를 읽는 기능을 사용할 수 없습니다. 화면을 새로 고쳐 주세요.');
  }
  await source.load({ source: 'admin' });
  const data = source.data;
  if (!Array.isArray(data.canonical?.ships) || !Array.isArray(data.operational?.records)) {
    throw new Error('함선 자료의 형식이 올바르지 않습니다. 관리 담당자에게 알려 주세요.');
  }
  return data;
}

function ensureShipScripts() {
  if (shipScriptsPromise) return shipScriptsPromise;
  shipScriptsPromise = (async () => {
    for (const src of [
      '../data/volt-data.js',
      '../data/volt-localization.js',
      '../js/shipdb-canonical.js'
    ]) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${src}${adminAssetVersion ? `?v=${encodeURIComponent(adminAssetVersion)}` : ''}`;
        script.onload = resolve;
        script.onerror = () => reject(new Error('함선 자료를 불러오지 못했습니다. 다시 시도해 주세요.'));
        document.head.append(script);
      });
    }
  })().catch((error) => {
    shipScriptsPromise = null;
    throw error;
  });
  return shipScriptsPromise;
}

function adminShipBase(legacy, canonical, operational) {
  return {
    id: canonical.id,
    name: legacy?.name || canonical.id,
    nameKo: canonical.nameKo || '',
    manufacturer: canonical.manufacturer || '',
    role: canonical.role || '',
    size: canonical.size || '',
    cargo: canonical.cargoScu === null || canonical.cargoScu === undefined ? '' : `${canonical.cargoScu.toLocaleString('en-US')} SCU`,
    implemented: operational?.implemented ?? null
  };
}

function mergeShipItem(base, override) {
  const merged = { ...base };
  if (override) {
    Object.entries(override).forEach(([key, value]) => {
      if (['id', 'shipId', 'updatedAt'].includes(key)) return;
      if (!CANONICAL_SHIP_OVERRIDE_KEYS.has(key)) return;
      if (value !== null && value !== undefined && value !== '') merged[key] = value;
    });
  }
  return { id: base.id, title: base.name, base, override: override || null, merged };
}

function matchShipQuery(item) {
  if (!state.shipQuery) return true;
  const ship = item.merged;
  return [ship.name, ship.nameKo, ship.manufacturer, ship.role, ship.size]
    .join(' ')
    .toLowerCase()
    .includes(state.shipQuery);
}

function matchShipFilter(item) {
  if (state.shipFilter === 'renamed') return Boolean(item.override?.name || item.override?.nameKo);
  if (state.shipFilter === 'hidden') return item.override?.hidden === true;
  return true;
}

function sortShipItems(items) {
  if (state.shipSort === 'default') return items;
  const byName = (left, right) => String(left.merged.name).localeCompare(String(right.merged.name), 'en');
  return [...items].sort(state.shipSort === 'maker'
    ? (left, right) => String(left.merged.manufacturer).localeCompare(String(right.merged.manufacturer), 'en') || byName(left, right)
    : byName);
}

// ===== 목록 =====

function isPublished(item) {
  return item.published !== false && item.published !== 0;
}

function itemDisplayName(item) {
  return item?.merged?.name || item?.title || item?.name || item?.id || '';
}

function formatListDate(value) {
  const text = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text.replace(/-/g, '.') : text;
}

function formatDateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderList() {
  const list = $('#item-list');
  if (state.tab === 'ships') {
    const pages = Math.max(1, Math.ceil(state.items.length / 20));
    state.listPage = Math.min(state.listPage, pages);
    state.pagination = { page: state.listPage, pages, total: state.items.length };
  }
  updateListPagination();
  list.setAttribute('aria-busy', String(state.listLoading));
  if (state.tab === 'ships') {
    // 검색 input을 다시 그리면 타이핑 중 포커스·한글 IME 조합이 끊긴다(커서 풀림 버그).
    // input이 이미 있으면 결과 영역만 교체해 포커스를 보존한다.
    let results = document.getElementById('ship-admin-results');
    if (!results || !document.getElementById('ship-admin-search')) {
      results = el('div');
      results.id = 'ship-admin-results';
      list.replaceChildren(...buildShipTools(), results);
    }
    results.replaceChildren(...buildShipRows());
    return;
  }
  list.replaceChildren(...buildStandardRows());
}

function updateListPagination() {
  const pagination = state.pagination || { page: 1, pages: 1, total: 0 };
  $('#list-prev').disabled = state.saving || pagination.page <= 1;
  $('#list-next').disabled = state.saving || pagination.page >= pagination.pages;
  $('#list-page').textContent = `${pagination.page} / ${pagination.pages} 페이지 · ${pagination.total}건`;
}

function buildListState(kind, title, detail, actionLabel, action) {
  const box = el('div', 'list-state');
  box.dataset.state = kind;
  box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  if (kind === 'loading') {
    box.textContent = title;
    return box;
  }
  box.append(el('p', 'list-state-title', title));
  if (detail) box.append(el('p', '', detail));
  if (actionLabel) {
    const button = el('button', 'is-sm', actionLabel);
    button.type = 'button';
    button.dataset.listAction = action;
    box.append(button);
  }
  return box;
}

function buildStandardRows() {
  if (state.listError) {
    return [buildListState('error', '목록을 불러오지 못했습니다.', state.listError, '다시 시도', 'retry')];
  }
  if (state.listLoading && !state.items.length) return [buildListState('loading', '목록을 불러오는 중…')];
  if (!state.items.length) {
    return state.listQuery || state.listStatus
      ? [buildListState('empty', '조건에 맞는 항목이 없습니다.', '검색어나 게시 상태를 바꿔 보세요.', '검색·필터 초기화', 'clear-filter')]
      : [buildListState('empty', '아직 등록된 항목이 없습니다.', '‘새로 작성’을 눌러 첫 항목을 만들어 보세요.')];
  }
  return state.items.map(buildStandardRow);
}

function badge(text, tone) {
  return el('span', tone ? `badge badge-${tone}` : 'badge', text);
}

function rowMeta(item) {
  const meta = el('span', 'list-row-meta');
  const tab = state.tab;
  meta.append(isPublished(item) ? badge('게시', 'ok') : badge('초안', 'warn'));
  const text = (value) => { if (value) meta.append(el('span', '', String(value))); };
  if (tab === 'notices') {
    if (item.pinned) meta.append(badge('고정', 'info'));
    if (item.tag) meta.append(badge(item.tag, 'muted'));
    if (!item.titleEn || !item.contentEn) meta.append(badge('영어 없음'));
    text(formatListDate(item.date));
  } else if (tab === 'events') {
    if (item.status) meta.append(badge(item.status, item.status === '취소' ? 'danger' : 'info'));
    if (!item.eventDate) meta.append(badge('날짜 없음'));
    if (!item.titleEn) meta.append(badge('영어 없음'));
    text(item.eventDate ? `${formatListDate(item.eventDate)}${item.startTime ? ` ${item.startTime}` : ''}` : item.dateLabel);
    text(item.type);
  } else if (tab === 'gallery') {
    if (!item.titleEn) meta.append(badge('영어 없음'));
    text(item.category || '기타');
    text(formatListDate(item.date));
  } else if (tab === 'partner-fleets') {
    if (!item.nameEn) meta.append(badge('영어 없음'));
    text(item.region);
    text(item.game);
    text(item.focus);
  } else if (tab === 'leadership') {
    if (!item.nameEn) meta.append(badge('영어 없음'));
    text(item.role);
  } else if (tab === 'timeline') {
    if (!item.titleEn) meta.append(badge('영어 없음'));
    text(item.dateLabel);
  }
  return meta;
}

function buildStandardRow(item) {
  const tab = state.tab;
  const selected = state.editing?.id === item.id;
  const name = item.title || item.name || (tab === 'leadership' ? '운영진' : tab === 'partner-fleets' ? '협력함대' : '(제목 없음)');
  const button = el('button', `item-button${selected ? ' active' : ''}`);
  button.type = 'button';
  button.dataset.id = item.id;
  if (selected) button.setAttribute('aria-current', 'true');
  const saved = formatDateTime(item.updatedAt);
  if (saved) button.title = `마지막 저장 ${saved}`;
  const title = el('strong', 'list-row-title', name);
  if (tab === 'gallery') {
    button.classList.add('has-thumb');
    const thumb = el('span', 'list-row-thumb');
    const src = item.thumb || item.src || item.imageUrl || '';
    if (src) {
      const image = document.createElement('img');
      image.src = src;
      image.alt = '';
      image.loading = 'lazy';
      thumb.append(image);
    } else {
      thumb.append(el('span', '', '이미지 없음'));
    }
    const body = el('span', 'list-row-body');
    body.append(title, rowMeta(item));
    button.append(thumb, body);
  } else {
    button.append(title, rowMeta(item));
  }
  const row = el('div', 'list-row');
  const actions = el('div', 'row-actions');
  const published = isPublished(item);
  const toggle = el('button', 'row-action', published ? '내리기' : '게시');
  toggle.type = 'button';
  toggle.dataset.rowAction = 'toggle-publish';
  toggle.dataset.rowId = item.id;
  toggle.setAttribute('aria-label', published ? `${name} 홈페이지에서 내리기` : `${name} 홈페이지에 게시`);
  toggle.title = published ? '홈페이지에서 내리고 초안으로 둡니다' : '홈페이지에 바로 게시합니다';
  actions.append(toggle);
  row.append(button, actions);
  return row;
}

function buildShipTools() {
  const label = el('label', 'admin-search-label', '함선 검색');
  const search = document.createElement('input');
  search.id = 'ship-admin-search';
  search.type = 'search';
  search.value = state.shipQuery;
  search.placeholder = '함선명, 제조사, 역할, 크기 검색';
  label.append(search);

  const row = el('div', 'filter-row');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', '함선 목록 필터와 정렬');
  const seg = el('div', 'seg');
  for (const [value, text] of [['all', '전체'], ['renamed', '이름 변경'], ['hidden', '숨김']]) {
    const button = el('button', '', text);
    button.type = 'button';
    button.dataset.shipFilter = value;
    button.setAttribute('aria-pressed', String(state.shipFilter === value));
    seg.append(button);
  }
  const sortLabel = el('label', 'ship-sort-label', '정렬');
  const sort = document.createElement('select');
  sort.id = 'ship-admin-sort';
  for (const [value, text] of [['default', '기본 순서'], ['name', '이름순'], ['maker', '제조사순']]) {
    const option = el('option', '', text);
    option.value = value;
    option.selected = state.shipSort === value;
    sort.append(option);
  }
  sortLabel.append(sort);
  row.append(seg, sortLabel);
  return [label, row];
}

function buildShipRows() {
  if (state.listError) {
    return [buildListState('error', '함선DB를 열 수 없습니다.', state.listError, '다시 시도', 'retry')];
  }
  if (state.listLoading && !state.items.length) return [buildListState('loading', '함선 목록을 불러오는 중…')];
  if (!state.items.length) {
    return [buildListState('empty', '검색 결과가 없습니다.', '검색어나 필터 조건을 바꿔 보세요.', '검색·필터 초기화', 'clear-filter')];
  }
  return state.items.slice((state.listPage - 1) * 20, state.listPage * 20).map((item) => {
    const ship = item.merged;
    const selected = state.editing?.id === item.id;
    const button = el('button', `item-button ship-admin-item${selected ? ' active' : ''}`);
    button.type = 'button';
    button.dataset.id = item.id;
    if (selected) button.setAttribute('aria-current', 'true');
    const meta = el('span', 'list-row-meta');
    if (item.override?.hidden === true) meta.append(el('span', 'badge badge-danger ship-hidden-badge', '숨김'));
    if (item.override?.name || item.override?.nameKo) meta.append(badge('이름 변경', 'info'));
    if (!item.override) meta.append(badge('기본값', 'muted'));
    for (const value of [ship.manufacturer, ship.role, ship.cargo || '0 SCU']) {
      if (value) meta.append(el('span', '', value));
    }
    button.append(el('strong', 'list-row-title', ship.nameKo ? `${ship.name} · ${ship.nameKo}` : ship.name), meta);
    return button;
  });
}

// 게시 상태 거르기(전체/게시/초안) 버튼은 admin-tools.js 가 만든다. 여기서는 state.listStatus
// ('' = 전체, 'published', 'draft')를 목록 요청에 실어 보내고, 지울 때 버튼 표시를 맞춘다.
function refreshStatusFilter() {
  if (typeof syncStatusFilter === 'function') syncStatusFilter();
}

function clearListFilters() {
  if (state.tab === 'ships') {
    state.shipQuery = '';
    state.shipFilter = 'all';
    const search = $('#ship-admin-search');
    if (search) search.value = '';
    syncShipFilter();
  } else {
    state.listQuery = '';
    state.listStatus = '';
    $('#cms-search').value = '';
    refreshStatusFilter();
  }
  state.listPage = 1;
  loadItems(false).catch(showFormError);
}

function syncShipFilter() {
  document.querySelectorAll('#item-list [data-ship-filter]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.shipFilter === state.shipFilter));
  });
}

// ===== 편집기 =====

function renderForm(item, draft = null) {
  void cleanupAbandonedUploads();
  revokeLocalPreviews();
  state.formRevision += 1;
  state.editing = item;
  state.dirty = Boolean(draft);
  if (state.tab === 'gallery') {
    state.galleryImageUrls = item ? [item.src || item.imageUrl || ''].filter(Boolean) : [];
    state.galleryFiles = [];
  }
  const config = CONFIG[state.tab];
  const source = draft || item;
  const ships = state.tab === 'ships';
  $('#form-title').textContent = ships && !item ? config.title : `${config.title} ${item ? '수정' : '작성'}`;
  $('#editing-item-title').textContent = item
    ? itemDisplayName(item)
    : ships ? '목록에서 고칠 함선을 선택하세요.' : draft ? '복사한 내용으로 새 항목을 작성합니다.' : '새 항목을 작성합니다.';
  $('#delete-button').hidden = !item || ships;
  $('#delete-button').textContent = '삭제';
  $('#cms-form').innerHTML = ships
    ? renderShipForm(item)
    : renderCollectionForm(config, source);
  enhanceForm(source);
  setConflictActions(false);
  setFormMessage('');
  if (state.tab === 'notices') updateNoticePreview();
  renderEditorTools();
  renderList();
}

function renderCollectionForm(config, item) {
  if (state.tab === 'notices') return renderNoticeForm(item);
  const koreanFields = config.fields.filter((field) => !field.endsWith('En'));
  const grouped = new Set();
  const groups = (FORM_GROUPS[state.tab] || []).map(([legend, entries]) => {
    const body = entries.map((entry) => {
      const names = (Array.isArray(entry) ? entry : [entry]).filter((field) => koreanFields.includes(field));
      names.forEach((field) => { grouped.add(field); });
      const html = names.map((field) => renderField(field, item)).join('');
      return Array.isArray(entry) && names.length > 1 ? `<div class="field-pair">${html}</div>` : html;
    }).join('');
    return `<fieldset class="admin-fieldset"><legend>${escapeHtml(legend)}</legend>${body}</fieldset>`;
  }).join('');
  const rest = koreanFields.filter((field) => !grouped.has(field)).map((field) => renderField(field, item)).join('');
  const english = '<details class="admin-disclosure"><summary>영어 콘텐츠 (EN)</summary><p class="admin-field-hint">영어 화면에서 보이는 글입니다. 비워두면 한국어 원문이 대신 보입니다.</p>'
    + config.fields.filter((field) => field.endsWith('En')).map((field) => renderField(field, item)).join('') + '</details>';
  const fields = groups + rest + english;
  return state.tab === 'gallery' ? renderGalleryUpload(item) + fields : fields;
}

// 공지 폼: 기본 정보 / 한국어(필수) / 영어(선택) 그룹으로 나누고 저장 전 미리보기를 제공한다.
// 입력 name은 기존과 동일(getFormPayload/서버 계약 무변경). EN 필드는 명시적 label·aria로 연결한다.
const NOTICE_EN_HINT_ID = 'notice-en-hint';
function renderNoticeForm(item) {
  const group = (legend, fields, hint, className = '') => `<fieldset class="admin-fieldset ${className}">
      <legend>${escapeHtml(legend)}</legend>
      ${hint || ''}
      ${fields.map((field) => renderField(field, item)).join('')}
    </fieldset>`;
  const enHint = `<p class="admin-field-hint" id="${NOTICE_EN_HINT_ID}">비워두면 한국어 공지가 그대로 표시됩니다.</p>`;
  return [
    group('기본 정보', ['date', 'pinned', 'published'], '', 'notice-settings'),
    group('한국어 공지 (필수)', ['title', 'content', 'tag']),
    `<details class="admin-disclosure" id="notice-en-section"${item && (item.titleEn || item.contentEn || item.tagEn) ? ' open' : ''}>
      <summary>영어 공지 <span>선택 입력</span></summary>
      <fieldset class="admin-fieldset">
      <legend>영어 공지 (선택 입력)</legend>
      ${enHint}
      ${renderNoticeEnFields(item)}
      </fieldset>
    </details>`,
    renderNoticePreview(),
  ].join('');
}

// EN 입력 필드: 명시적 id·label·aria-describedby로 안내 문구와 연결(접근성).
function renderNoticeEnFields(item) {
  const val = (field) => escapeHtml(getItemValue(item, field) || '');
  const desc = `aria-describedby="${NOTICE_EN_HINT_ID}"`;
  return `<label for="notice-title-en">${LABELS.titleEn}
      <input type="text" id="notice-title-en" name="titleEn" value="${val('titleEn')}" ${desc}>${fieldFoot('titleEn')}</label>
    <label for="notice-content-en">${LABELS.contentEn}
      <textarea id="notice-content-en" name="contentEn" ${desc}>${val('contentEn')}</textarea>${fieldFoot('contentEn')}</label>
    <label for="notice-tag-en">${LABELS.tagEn}
      <input type="text" id="notice-tag-en" name="tagEn" value="${val('tagEn')}" ${desc}>${fieldFoot('tagEn')}</label>`;
}

function renderNoticePreview() {
  return `<details class="admin-disclosure" id="notice-preview-section">
    <summary>미리보기 <span>저장 전 확인</span></summary>
    <fieldset class="admin-fieldset notice-preview-group">
      <legend>미리보기</legend>
      <p class="admin-field-hint">저장 전 공지 카드가 어떻게 보일지 확인합니다.</p>
      <div class="notice-preview-grid">
        <div class="notice-preview-col">
          <span class="notice-preview-lang">한국어</span>
          <div class="notice-preview-card" id="notice-preview-ko" aria-live="polite"></div>
        </div>
        <div class="notice-preview-col">
          <span class="notice-preview-lang">English <span class="notice-preview-fallback" id="notice-preview-en-fallback" hidden>한국어로 대신 표시</span></span>
          <div class="notice-preview-card" id="notice-preview-en" aria-live="polite"></div>
        </div>
      </div>
    </fieldset></details>`;
}

// 폼 입력값으로 KO/EN 미리보기 카드를 즉시 갱신한다. EN이 비면 한국어로 대신 보여 주고 배지를 단다.
function updateNoticePreview() {
  if (state.tab !== 'notices') return;
  const form = $('#cms-form');
  const koCard = $('#notice-preview-ko');
  const enCard = $('#notice-preview-en');
  if (!form || !koCard || !enCard) return;
  const val = (name) => (form.elements[name]?.value || '').trim();
  const pinned = Boolean(form.elements.pinned?.checked);
  const date = val('date');
  const title = val('title');
  const content = val('content');
  const tag = val('tag') || '공지';
  const titleEn = val('titleEn');
  const contentEn = val('contentEn');
  const tagEn = val('tagEn');
  koCard.innerHTML = noticePreviewCard({ title, content, tag, date, pinned });
  enCard.innerHTML = noticePreviewCard({
    title: titleEn || title, content: contentEn || content, tag: tagEn || tag, date, pinned
  });
  const fallback = $('#notice-preview-en-fallback');
  // 세 EN 필드가 모두 채워졌을 때만 배지를 숨긴다(하나라도 비면 한국어가 대신 보인다).
  if (fallback) fallback.hidden = Boolean(titleEn && contentEn && tagEn);
}

function noticePreviewCard({ title, content, tag, date, pinned }) {
  const excerpt = content ? content.slice(0, 120) : '(본문을 입력하세요)';
  const dateHtml = date ? `<span class="notice-preview-date">${escapeHtml(formatPreviewDate(date))}</span>` : '';
  return `<div class="notice-preview-meta">
      ${pinned ? '<span class="notice-preview-pin">고정</span>' : ''}
      <span class="notice-preview-tag">${escapeHtml(tag)}</span>
      ${dateHtml}
    </div>
    <strong class="notice-preview-title">${escapeHtml(title || '(제목을 입력하세요)')}</strong>
    <p class="notice-preview-excerpt">${escapeHtml(excerpt)}</p>`;
}

function formatPreviewDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.replace(/-/g, '.') : value;
}

function isRequiredField(field) {
  return Boolean(REQUIRED_MESSAGES[state.tab]?.[field]);
}

function fieldHelp(field) {
  return FIELD_HELP[`${state.tab}.${field}`] || FIELD_HELP[field] || '';
}

function fieldLabelHtml(field) {
  const required = isRequiredField(field) ? '<span class="req" aria-hidden="true">필수</span>' : '';
  return `<span class="field-label">${escapeHtml(LABELS[field])}${required}</span>`;
}

// 입력칸 아래 한 줄: 왼쪽 오류, 오른쪽 글자 수.
function fieldFoot(field) {
  const limit = FIELD_LIMITS[state.tab]?.[field];
  const error = `<span class="field-error" id="field-error-${field}"></span>`;
  // 글자 수 제한이 없는 칸은 오류 문장만 둔다(비어 있으면 자리를 차지하지 않는다).
  if (!limit) return error;
  return `<span class="field-foot">${error}<span class="field-count" data-count-for="${field}" data-limit="${limit}"></span></span>`;
}

function fieldHelpHtml(field) {
  const help = fieldHelp(field);
  return help ? `<span class="field-help" id="field-help-${field}">${escapeHtml(help)}</span>` : '';
}

function fieldAttributes(field) {
  const described = [`field-error-${field}`];
  if (fieldHelp(field)) described.push(`field-help-${field}`);
  return ` aria-describedby="${described.join(' ')}"${isRequiredField(field) ? ' aria-required="true"' : ''}`;
}

function inputType(field) {
  if (field === 'eventDate' || field === 'date') return 'date';
  if (field === 'startTime') return 'time';
  if (NUMBER_FIELDS.includes(field)) return 'number';
  if (URL_FIELDS.includes(field)) return 'url';
  return 'text';
}

function renderField(field, item) {
  if (field === 'published' || field === 'pinned') return renderCheckbox(field, item);
  const original = getItemValue(item, field);
  if (REPEAT_FIELDS[field]) return renderRepeatField(field, original);
  const value = original ?? '';
  if (isImageField(field)) return renderImageField(field, value);
  if (getFieldOptions(field)) return renderSelectField(field, value);
  const attributes = fieldAttributes(field);
  const control = TEXTAREA_FIELDS.has(field)
    ? `<textarea name="${field}"${attributes}>${escapeHtml(value)}</textarea>`
    : `<input type="${inputType(field)}" name="${field}" value="${escapeHtml(value)}"${field === 'memberCount' ? ' min="0"' : ''}${field === 'discordUrl' || field === 'websiteUrl' ? ' placeholder="https://"' : ''}${attributes}>`;
  return `<label>${fieldLabelHtml(field)}${control}${fieldFoot(field)}${fieldHelpHtml(field)}</label>`;
}

function isImageField(field) {
  return (IMAGE_FIELDS[state.tab] || []).includes(field);
}

function renderImageField(field, value) {
  const url = String(value ?? '');
  return `<div class="image-field" data-image-field="${field}">
    <span class="image-field-title">${LABELS[field]}</span>
    <div class="image-field-preview" data-image-preview="${field}">${renderImagePreview(url)}</div>
    <div class="image-field-controls">
      <label class="image-upload-button">이미지 업로드<input type="file" accept="image/jpeg,image/png,image/webp" data-image-upload="${field}"></label>
      <input type="url" name="${field}" value="${escapeHtml(url)}" placeholder="업로드하거나 이미지 주소를 붙여넣으세요" aria-label="${LABELS[field]} 주소" aria-describedby="field-error-${field}" data-image-url="${field}">
      <button type="button" class="quiet is-sm" data-image-clear="${field}"${url ? '' : ' hidden'}>이미지 제거</button>
    </div>
    <span class="field-error" id="field-error-${field}"></span>
    <span class="image-field-status" data-image-status="${field}" aria-live="polite"></span>
  </div>`;
}

function renderImagePreview(url) {
  return url
    ? `<img src="${escapeHtml(url)}" alt="이미지 미리보기">`
    : '<div class="image-placeholder">이미지 없음</div>';
}

function getFieldOptions(field) {
  return FIELD_OPTIONS[state.tab]?.[field] || null;
}

function renderSelectField(field, value) {
  const options = getFieldOptions(field);
  const normalized = value || options[0];
  const extra = value && !options.includes(value)
    ? `<option value="${escapeHtml(value)}" selected>기존값: ${escapeHtml(value)}</option>`
    : '';
  return `<label>${fieldLabelHtml(field)}<select name="${field}">${extra}${options.map((option) => `<option value="${escapeHtml(option)}" ${option === normalized ? 'selected' : ''}>${escapeHtml(option)}</option>`).join('')}</select></label>`;
}

function getItemValue(item, field) {
  if (item?.[field] !== undefined && item?.[field] !== null) return item[field];
  if (state.tab === 'gallery' && field === 'date') return todayDate();
  if (state.tab === 'gallery' && field === 'category') return '기타';
  if (state.tab === 'notices' && field === 'tag') return '공지';
  if (state.tab === 'events' && field === 'type') return '정기작전';
  if (state.tab === 'events' && field === 'status') return '예정';
  if (state.tab === 'partner-fleets' && field === 'region') return '한국';
  if (state.tab === 'partner-fleets' && field === 'game') return 'Star Citizen';
  if (field === 'sortOrder' && ['gallery', 'partner-fleets', 'leadership', 'timeline'].includes(state.tab)) return '0';
  return '';
}

function renderCheckbox(field, item) {
  const checked = item ? item[field] !== false && item[field] !== 0 && (field === 'published' || Boolean(item[field])) : field === 'published';
  return `<label class="check-row"><input type="checkbox" name="${field}" ${checked ? 'checked' : ''}> ${CHECK_LABELS[field] || LABELS[field]}</label>`;
}

// 운영진 영어 상세 항목·핵심 역량: 줄은 enhanceForm 이 DOM으로 채운다. 서버로 가는 값은 숨은 입력칸 하나다.
function renderRepeatField(field, original) {
  const values = Array.isArray(original) ? original : [];
  const value = values.length ? JSON.stringify(values) : '';
  const help = field === 'detailsEn'
    ? '한국어 상세 항목과 같은 순서로 영어 제목과 내용을 적어 주세요. 비워 두면 한국어가 대신 보입니다.'
    : '한국어 핵심 역량과 같은 순서로 한 줄씩 적어 주세요. 비워 두면 한국어가 대신 보입니다.';
  return `<div class="repeat-field" data-repeat="${field}">
    <span class="field-label">${escapeHtml(LABELS[field])}</span>
    <p class="field-help">${help}</p>
    <input type="hidden" name="${field}" value="${escapeHtml(value)}">
    <div class="repeat-rows"></div>
    <span class="field-error" id="field-error-${field}"></span>
    <div><button type="button" class="is-sm" data-repeat-add="${field}">줄 추가</button></div>
  </div>`;
}

function buildRepeatRow(field, value, korean, index) {
  const row = el('div', 'repeat-row');
  const label = plainLabel(field);
  const fields = el('div', 'repeat-row-fields');
  if (field === 'detailsEn') {
    if (korean) row.append(el('p', 'field-help', `한국어 원문: ${korean.title || ''}${korean.content ? ` — ${String(korean.content).slice(0, 80)}` : ''}`));
    const title = document.createElement('input');
    title.type = 'text';
    title.value = value?.title || '';
    title.placeholder = '영어 제목';
    title.dataset.repeatPart = 'title';
    title.setAttribute('aria-label', `${label} ${index + 1} 제목`);
    const content = document.createElement('textarea');
    content.value = value?.content || '';
    content.placeholder = '영어 내용';
    content.dataset.repeatPart = 'content';
    content.setAttribute('aria-label', `${label} ${index + 1} 내용`);
    fields.append(title, content);
  } else {
    if (korean) row.append(el('p', 'field-help', `한국어 원문: ${korean}`));
    const text = document.createElement('input');
    text.type = 'text';
    text.value = typeof value === 'string' ? value : '';
    text.placeholder = '영어로 한 줄';
    text.dataset.repeatPart = 'text';
    text.setAttribute('aria-label', `${label} ${index + 1}`);
    fields.append(text);
  }
  const remove = el('button', 'quiet is-sm', '줄 삭제');
  remove.type = 'button';
  remove.dataset.repeatRemove = field;
  remove.setAttribute('aria-label', `${label} ${index + 1} 줄 삭제`);
  row.append(fields, remove);
  return row;
}

function syncRepeatField(container) {
  const field = container.dataset.repeat;
  const rows = Array.from(container.querySelectorAll('.repeat-row'), (row) => {
    const part = (name) => (row.querySelector(`[data-repeat-part="${name}"]`)?.value || '').trim();
    return field === 'detailsEn' ? { title: part('title'), content: part('content') } : part('text');
  });
  const empty = (value) => (typeof value === 'string' ? !value : !value.title && !value.content);
  // 한국어 항목과 순서를 맞춰야 하므로 중간의 빈 줄은 남기고 끝의 빈 줄만 버린다.
  while (rows.length && empty(rows.at(-1))) rows.pop();
  container.querySelector('input[type="hidden"]').value = rows.length ? JSON.stringify(rows) : '';
}

function enhanceForm(source) {
  const form = $('#cms-form');
  form.querySelectorAll('[data-repeat]').forEach((container) => {
    const field = container.dataset.repeat;
    const koreanList = Array.isArray(source?.[REPEAT_FIELDS[field]]) ? source[REPEAT_FIELDS[field]] : [];
    const values = Array.isArray(source?.[field]) ? source[field] : [];
    const rows = container.querySelector('.repeat-rows');
    const count = Math.max(values.length, koreanList.length);
    for (let index = 0; index < count; index += 1) rows.append(buildRepeatRow(field, values[index], koreanList[index], index));
    if (!count) rows.append(el('p', 'field-help', '아직 입력한 줄이 없습니다. ‘줄 추가’를 눌러 시작하세요.'));
  });
  if (state.tab === 'leadership' && form.querySelector('[data-repeat]')) {
    const note = el('p', 'admin-field-hint', '한국어 상세 항목과 핵심 역량은 이 화면에서 고칠 수 없습니다. 바꾸려면 관리 담당자에게 알려 주세요.');
    form.querySelector('[data-repeat]').before(note);
  }
  form.querySelectorAll('[data-count-for]').forEach((counter) => { updateFieldCounter(counter); });
}

function updateFieldCounter(counter) {
  const input = $('#cms-form').elements[counter.dataset.countFor];
  if (!input) return;
  const limit = Number(counter.dataset.limit);
  const length = input.value.trim().length;
  counter.textContent = `${length.toLocaleString('ko-KR')} / ${limit.toLocaleString('ko-KR')}`;
  counter.classList.toggle('is-near', length >= limit * 0.9 && length <= limit);
  counter.classList.toggle('is-over', length > limit);
}

function findFieldControl(field) {
  if (field === 'imageUrl') return $('#upload-file');
  const control = $('#cms-form').elements[field];
  if (!control) return null;
  if (control.type === 'hidden') return control.closest('[data-repeat]')?.querySelector('.repeat-row input, [data-repeat-add]') || null;
  return control;
}

// 오류를 해당 입력칸에 붙인다: 빨간 테두리, 칸 아래 문장, 접힌 묶음이면 펼치고 그 칸으로 이동.
function markFieldInvalid(field, message) {
  const control = findFieldControl(field);
  if (!control) return;
  for (let parent = control.closest('details'); parent; parent = parent.parentElement?.closest('details')) parent.open = true;
  const error = document.getElementById(`field-error-${field}`);
  if (error) {
    error.textContent = message;
    control.setAttribute('aria-errormessage', error.id);
  }
  control.setAttribute('aria-invalid', 'true');
  control.focus();
}

function clearFieldErrors(scope = $('#cms-form')) {
  scope.querySelectorAll('[aria-invalid="true"]').forEach((control) => {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-errormessage');
  });
  scope.querySelectorAll('.field-error').forEach((node) => { node.textContent = ''; });
}

function renderGalleryUpload(item) {
  if (!state.galleryImageUrls.length && item) {
    state.galleryImageUrls = [item.src || item.imageUrl || ''].filter(Boolean);
  }
  const previews = state.galleryImageUrls.length
    ? state.galleryImageUrls.map((url) => `<img src="${escapeHtml(url)}" alt="갤러리 이미지 미리보기">`).join('')
    : '<div class="image-placeholder">이미지 없음</div>';
  const fileNames = state.galleryFiles.length
    ? state.galleryFiles.map((file) => escapeHtml(file.name)).join(', ')
    : '선택한 파일 없음';
  return `<section class="gallery-upload-panel"><h3>이미지 업로드 <span class="req" aria-hidden="true">필수</span></h3><p>JPG, PNG, WEBP · 권장 비율 16:9 · 권장 해상도 1920×1080 이상 · 파일당 10MB 이하 · 올릴 때 긴 쪽 2000px 이하 WebP로 줄여 저장합니다</p><p class="upload-multi-hint" hidden>여러 파일을 선택하면 제목에 번호가 자동으로 붙습니다. (예: 제목 1, 제목 2)</p><div class="gallery-preview" id="gallery-preview">${previews}</div><label>이미지 선택<input id="upload-file" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-describedby="field-error-imageUrl"></label><span class="field-error" id="field-error-imageUrl"></span><div class="upload-actions"><span id="upload-file-name">${fileNames}</span></div><div class="upload-progress" id="upload-progress" aria-live="polite"></div></section>`;
}

function renderShipForm(item) {
  if (!item) return renderShipFormEmpty();
  const ship = item.merged;
  const override = item.override || {};
  const base = item.base || {};
  const baseKo = getBaseShipKoreanName(base);
  const hidden = override.hidden === true;
  const nameField = (name, label, value, placeholder) => `<label><span class="field-label">${label}</span><input name="${name}" value="${escapeHtml(value ?? '')}" placeholder="${escapeHtml(placeholder ?? '')}" aria-describedby="field-error-${name}">${fieldFoot(name)}</label>`;
  const nameFields = nameField('nameKo', LABELS.shipNameKo, override.nameKo, baseKo)
    + nameField('name', LABELS.shipNameEn, override.name, base.name)
    + '<p class="admin-field-hint">비워 두면 흐리게 보이는 기본 이름이 그대로 쓰입니다.</p>';
  const hiddenToggle = `<label class="ship-hidden-toggle"><input type="checkbox" name="hidden" ${hidden ? 'checked' : ''}> 홈페이지에서 숨기기</label><p class="admin-field-hint">숨기면 함선 목록·검색·무역 플래너에서 빠집니다. 언제든 다시 보이게 할 수 있습니다. 저장을 눌러야 적용됩니다.</p>`;
  const buttons = '<div class="ship-form-buttons">'
    + '<button type="button" class="secondary" id="reset-ship-button">원래대로 되돌리기</button>'
    + '</div>';
  const source = `<div class="ship-canonical-note"><strong>게임 자료 기준 (자동)</strong><span>${escapeHtml(ship.manufacturer || '-')} · ${escapeHtml(ship.role || '-')} · ${escapeHtml(ship.cargo || '-')}</span><p>제조사·역할·화물량 같은 정보는 게임 자료에서 자동으로 들어옵니다. 이 화면에서는 홈페이지에 보이는 이름과 숨김 여부만 바꿀 수 있습니다.</p></div>`;
  return `<div class="ship-readonly"><strong>${escapeHtml(ship.name)}</strong></div>`
    + source + nameFields + hiddenToggle + buttons;
}

function renderShipFormEmpty() {
  return '<p class="admin-message">목록에서 고칠 함선을 선택하세요.</p>';
}

// 정적 volt-localization 별칭에서 현재 한글명(placeholder용)을 찾는다.
function getBaseShipKoreanName(base) {
  const aliases = window.VOLT_LOCALIZATION?.ships?.[base?.name];
  if (!Array.isArray(aliases)) return base?.nameKo || '';
  return aliases.find((alias) => /[가-힣]/.test(alias)) || '';
}

// 편집기 머리말 아래 보조 줄: 복제, 사이트에서 보기, 마지막 저장 시각.
function ensureEditorTools() {
  let tools = $('#editor-tools') || $('.admin-form-card .editor-tools');
  if (!tools) {
    tools = el('div', 'editor-tools');
    $('#editing-item-title').after(tools);
  }
  if (!tools.id) tools.id = 'editor-tools';
  if (!$('#duplicate-button')) {
    const duplicate = el('button', 'is-sm', '복제해서 새로 쓰기');
    duplicate.type = 'button';
    duplicate.id = 'duplicate-button';
    duplicate.addEventListener('click', duplicateEditing);
    const link = el('a', 'text-link', '사이트에서 보기');
    link.id = 'view-on-site';
    link.target = '_blank';
    link.rel = 'noopener';
    const saved = el('span', 'editor-saved-at');
    saved.id = 'editor-saved-at';
    duplicate.hidden = true;
    link.hidden = true;
    saved.hidden = true;
    tools.prepend(duplicate, link, saved);
  }
  return tools;
}

function renderEditorTools() {
  const tools = ensureEditorTools();
  const item = state.editing;
  const tab = state.tab;
  $('#duplicate-button').hidden = !item || !DUPLICATE_TABS.has(tab);
  const link = $('#view-on-site');
  const visibleOnSite = item && (tab === 'ships' ? item.override?.hidden !== true : isPublished(item));
  link.hidden = !visibleOnSite;
  if (visibleOnSite) link.href = tab === 'notices' ? `/?notice=${encodeURIComponent(item.id)}#notices` : PUBLIC_LINKS[tab];
  const saved = $('#editor-saved-at');
  const savedAt = item ? formatDateTime(tab === 'ships' ? item.override?.updatedAt : item.updatedAt) : '';
  saved.textContent = savedAt ? `마지막 저장 ${savedAt}` : item && tab !== 'ships' && !isPublished(item) ? '초안이라 홈페이지에는 보이지 않습니다.' : '';
  saved.hidden = !saved.textContent;
  // admin-tools.js 가 같은 줄에 넣는 '이 항목의 변경 이력' 버튼도 이 신호로 상태를 맞춘다.
  document.dispatchEvent(new Event('cms-form-render'));
  tools.hidden = Array.from(tools.children).every((child) => child.hidden);
}

function duplicateEditing() {
  const source = state.editing;
  if (!source || !DUPLICATE_TABS.has(state.tab) || isBusy() || !confirmDiscard()) return;
  const nameKey = state.tab === 'partner-fleets' || state.tab === 'leadership' ? 'name' : 'title';
  const draft = { ...source, published: false, [nameKey]: `${source[nameKey] || ''} (복사)` };
  delete draft.id;
  delete draft.updatedAt;
  if (state.tab === 'notices') {
    draft.date = todayDate();
    draft.pinned = false;
  }
  if (state.tab === 'leadership') {
    // 한국어 상세 항목·핵심 역량은 복사본에 따라오지 않는다(서버가 새 항목에는 넣지 않는다).
    // 짝이 없는 영어 줄만 남지 않게 함께 비운다.
    delete draft.details;
    delete draft.competencies;
    draft.detailsEn = [];
    draft.competenciesEn = [];
  }
  renderForm(null, draft);
  updateEditorStatus();
  openEditorPane();
  focusFormHeading();
  showToast('복사본을 만들었습니다. 내용을 고친 뒤 저장하면 새 항목으로 등록됩니다.', 'info');
}

// 충돌(다른 관리자가 먼저 저장) 때 메시지 옆에 '최신 내용 불러오기'를 보여 준다.
function setConflictActions(visible) {
  let box = $('#conflict-actions');
  if (!box) {
    if (!visible) return;
    box = el('div', 'note-actions');
    box.id = 'conflict-actions';
    const button = el('button', 'is-sm', '최신 내용 불러오기');
    button.type = 'button';
    button.id = 'load-latest-button';
    button.addEventListener('click', () => { loadLatestVersion().catch(showFormError); });
    box.append(button);
    $('#form-message').after(box);
  }
  box.hidden = !visible;
}

async function loadLatestVersion() {
  if (!state.editing || isBusy()) return;
  if (!confirm('최신 내용을 불러오면 지금 쓴 내용은 사라집니다. 필요한 부분은 먼저 복사해 두세요. 계속할까요?')) return;
  const id = state.editing.id;
  const tab = state.tab;
  setSaveBusy(true);
  try {
    if (tab === 'ships') state.shipOverridesLoaded = false;
    await loadItems(false);
    if (tab !== state.tab) return;
    let latest = state.items.find((item) => item.id === id);
    if (!latest && tab !== 'ships') {
      // 현재 목록 쪽에 없으면(다른 쪽·검색 중) 전체 목록에서 찾는다.
      const all = await api(CONFIG[tab].endpoint);
      if (tab !== state.tab) return;
      latest = (all.items || []).find((item) => item.id === id);
    }
    renderForm(latest || null);
    if (latest) setFormMessage('최신 내용을 불러왔습니다.');
    else setFormMessage('이 항목은 이미 삭제됐습니다.', 'error');
  } finally {
    setSaveBusy(false);
  }
}

// 낙관적 잠금: 수정 시작 시점의 updatedAt을 서버에 에코해 동시 저장 충돌(409)을 감지한다.
function getExpectedUpdatedAt() {
  if (!state.editing) return undefined;
  if (state.tab === 'ships') return state.editing.override?.updatedAt ?? '';
  return state.editing.updatedAt ?? '';
}

function getFormPayload() {
  if (state.tab === 'ships') return getShipPayload();
  const payload = {};
  CONFIG[state.tab].fields.forEach((field) => {
    const input = $('#cms-form').elements[field];
    if (input) payload[field] = input.type === 'checkbox' ? input.checked : input.value.trim();
  });
  if (state.tab === 'gallery') applyGalleryPayloadDefaults(payload);
  if (state.tab === 'partner-fleets') normalizePartnerFleetPayload(payload);
  if (state.tab === 'leadership' || state.tab === 'timeline') {
    payload.sortOrder = payload.sortOrder === '' ? 0 : Number(payload.sortOrder);
  }
  return payload;
}

function normalizePartnerFleetPayload(payload) {
  payload.memberCount = payload.memberCount === '' ? '' : Number(payload.memberCount);
  payload.sortOrder = payload.sortOrder === '' ? 0 : Number(payload.sortOrder);
}

function applyGalleryPayloadDefaults(payload) {
  payload.category = payload.category || '기타';
  payload.date = payload.date || todayDate();
  payload.imageUrl = state.galleryImageUrls[0] || state.editing?.src || state.editing?.imageUrl || '';
  payload.thumbUrl = state.editing?.thumb || payload.imageUrl;
  payload.sortOrder = payload.sortOrder === '' || payload.sortOrder === undefined ? (state.editing?.sortOrder ?? 0) : Number(payload.sortOrder);
}

function getShipPayload() {
  const form = $('#cms-form');
  return {
    name: (form.elements.name?.value || '').trim() || null,
    nameKo: (form.elements.nameKo?.value || '').trim() || null,
    hidden: Boolean(form.elements.hidden?.checked)
  };
}

function fieldError(field, message) {
  const error = new Error(message);
  error.field = field;
  return error;
}

function isHttpUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function validatePayload(payload) {
  const tab = state.tab;
  if (tab === 'ships' && !state.editing) throw new Error('목록에서 함선을 먼저 골라 주세요.');
  // 필수 항목(서버 정책과 동일). 영어는 선택 — 여기서 필수화하지 않는다.
  for (const [field, message] of Object.entries(REQUIRED_MESSAGES[tab] || {})) {
    if (!payload[field]) throw fieldError(field, message);
  }
  if (tab === 'gallery' && !payload.imageUrl) throw fieldError('imageUrl', '갤러리 이미지를 업로드하거나 기존 이미지를 선택해야 합니다.');
  for (const [field, limit] of Object.entries(FIELD_LIMITS[tab] || {})) {
    const value = payload[field];
    if (typeof value === 'string' && value.length > limit) {
      const label = tab === 'ships' ? (field === 'nameKo' ? '한글 함선명' : '영문 함선명') : plainLabel(field);
      throw fieldError(field, `${label} 칸이 ${limit.toLocaleString('ko-KR')}자를 넘었습니다. (지금 ${value.length.toLocaleString('ko-KR')}자)`);
    }
  }
  if (tab === 'ships') return;
  for (const field of URL_FIELDS) {
    if (payload[field] && !isHttpUrl(payload[field])) throw fieldError(field, `${plainLabel(field)} 칸의 주소가 올바르지 않습니다. https:// 로 시작하는 주소를 넣어 주세요.`);
  }
  for (const field of NUMBER_FIELDS) {
    if (field in payload && payload[field] !== '' && !Number.isFinite(Number(payload[field]))) throw fieldError(field, `${plainLabel(field)} 칸에는 숫자만 넣어 주세요.`);
  }
  if (tab === 'events' && payload.startTime) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(payload.startTime)) throw fieldError('startTime', '시작 시간은 21:00 처럼 시와 분으로 넣어 주세요.');
    if (!payload.eventDate) throw fieldError('eventDate', '시작 시간을 넣으려면 실제 날짜도 골라 주세요.');
  }
}

// 서버가 돌려준 검증 오류가 어느 칸 이야기인지 찾는다(서버는 칸 이름을 따로 알려 주지 않는다).
function serverErrorField(raw, payload, tab) {
  const text = String(raw || '');
  let match = text.match(/^Invalid localized field: (\w+)$/) || text.match(/^(\w+): JSON array required$/);
  if (match) return match[1];
  if (/^Invalid event date/.test(text)) return 'eventDate';
  if (/^Invalid start time/.test(text)) return 'startTime';
  match = text.match(/^Input is too long \(max (\d+) characters\)$/);
  if (match) return Object.keys(payload).find((key) => typeof payload[key] === 'string' && payload[key].length > Number(match[1])) || '';
  if (/^Invalid URL/.test(text)) return URL_FIELDS.find((field) => payload[field] && !isHttpUrl(payload[field])) || '';
  if (/^Invalid number$/.test(text)) return NUMBER_FIELDS.find((field) => field in payload && payload[field] !== '' && !Number.isFinite(Number(payload[field]))) || '';
  if (/^Missing required fields$/.test(text)) {
    const required = Object.keys(REQUIRED_MESSAGES[tab] || {});
    return required.find((field) => !payload[field]) || required[0] || '';
  }
  return '';
}

function setSaveBusy(busy) {
  state.saving = busy;
  updateEditorStatus();
  const button = document.querySelector('button[type="submit"][form="cms-form"]');
  if (button) {
    button.disabled = busy;
    button.textContent = busy ? '저장 중…' : '저장';
    if (busy) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }
  $('.admin-form-card')?.setAttribute('aria-busy', String(busy));
  document.querySelectorAll('#cms-form input, #cms-form textarea, #cms-form select, #cms-form button, [data-tab], #new-button, #cancel-button, #delete-button, #logout-button, #discord-switch-button, #cms-search, #list-prev, #list-next, #status-filter button, .editor-tools button, #back-to-list, #conflict-actions button, .admin-tools button, .workspace-switch button').forEach((control) => {
    control.disabled = busy;
  });
  $('#item-list').inert = busy;
  if (!busy) updateListPagination();
}

async function saveItem(event) {
  event.preventDefault();
  if (state.saving) {
    notifyBusy();
    return;
  }
  if (state.pendingUploads) {
    setFormMessage('이미지 업로드가 끝난 뒤 저장해 주세요.', 'error');
    return;
  }
  const tab = state.tab;
  const focused = document.activeElement;
  let payload = null;
  let invalid = null;
  clearFieldErrors();
  setSaveBusy(true);
  try {
    if (tab === 'gallery' && state.galleryFiles.length) {
      await saveGalleryWithUploads();
      return;
    }
    payload = getFormPayload();
    validatePayload(payload);
    const expectedUpdatedAt = getExpectedUpdatedAt();
    if (expectedUpdatedAt !== undefined) payload.expectedUpdatedAt = expectedUpdatedAt;
    const previousEditingId = state.editing?.id;
    const result = await savePayload(payload);
    releaseSavedUploads(payload);
    if (tab === 'ships') state.shipOverridesLoaded = false;
    // 저장은 끝났다. 목록 새로고침이 실패해도 저장 결과(result.item)로 편집 상태를 맞춘다.
    await loadItems(false).catch(() => {});
    if (tab !== state.tab) return;
    const saved = resolveSavedItem(result?.item, previousEditingId);
    if (saved) renderForm(saved);
    const draftSaved = tab !== 'ships' && payload.published === false;
    if (tab === 'events' && payload.startTime && result?.startTimeSupported === false) {
      setFormMessage('일정은 저장했지만 시작 시간은 아직 저장할 수 없습니다. 관리 담당자에게 알려 주세요.');
      showToast('일정은 저장했지만 시작 시간은 저장되지 않았습니다.', 'warn', 7000);
    } else {
      setFormMessage(draftSaved ? '저장했습니다. 초안이라 홈페이지에는 아직 보이지 않습니다.' : '저장했습니다.');
      showToast(draftSaved ? '초안으로 저장했습니다. 홈페이지에는 아직 보이지 않습니다.' : '저장했습니다.');
    }
    state.dirty = false;
    updateEditorStatus();
  } catch (error) {
    if (error.status === 409) {
      // 동시 저장 충돌: 작성 내용은 폼에 그대로 유지된다. 안내와 '최신 내용 불러오기'만 표시.
      setFormMessage(error.message, 'error');
      setConflictActions(Boolean(state.editing));
    } else {
      showFormError(error);
      const field = error.field || (payload && error.serverMessage ? serverErrorField(error.serverMessage, payload, tab) : '');
      if (field) invalid = { field, message: error.message };
    }
  } finally {
    setSaveBusy(false);
    if (!$('#dashboard').hidden) {
      if (invalid) markFieldInvalid(invalid.field, invalid.message);
      else if (focused?.isConnected && focused !== document.body) focused.focus({ preventScroll: true });
    }
  }
}

// 저장 응답의 item 으로 편집 상태를 맞춘다. 저장한 항목이 지금 보이는 목록 쪽에 없어도
// (날짜·순서가 바뀌었거나 검색 중) 다음 저장이 가짜 충돌이나 중복 등록이 되지 않는다.
function resolveSavedItem(savedItem, previousEditingId) {
  const savedId = savedItem?.id || savedItem?.shipId || previousEditingId;
  if (!savedId) return null;
  const listed = state.items.find((item) => item.id === savedId || item.shipId === savedId);
  if (state.tab === 'ships') {
    if (listed) return listed;
    const base = shipBaseCache?.items.find((item) => item.id === savedId);
    if (!base) return null;
    const override = savedItem?.shipId ? savedItem : state.shipOverrides.get(savedId);
    if (savedItem?.shipId) state.shipOverrides.set(savedId, savedItem);
    return mergeShipItem(base, override);
  }
  if (savedItem?.id) return listed ? { ...listed, ...savedItem } : savedItem;
  return listed || null;
}

async function savePayload(payload, tab = state.tab, editing = state.editing) {
  const config = CONFIG[tab];
  const method = editing ? 'PUT' : 'POST';
  const url = editing ? `${config.endpoint}/${encodeURIComponent(editing.id)}` : config.endpoint;
  return await api(url, { method, body: JSON.stringify(payload) });
}

async function saveGalleryWithUploads() {
  const basePayload = getFormPayload();
  if (!basePayload.title) throw fieldError('title', '갤러리 제목은 필수입니다.');
  const editing = state.editing;
  const files = [...state.galleryFiles];
  if (editing && files.length > 1) throw new Error('기존 갤러리 항목을 수정할 때는 이미지 한 장만 선택해 주세요.');
  const progress = $('#upload-progress');
  const results = [];
  // 올리기 전에 줄인 용량(원본 합계 → 올린 합계). 저장 결과 글에 함께 보여 준다.
  let sizeBefore = 0;
  let sizeAfter = 0;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const uploaded = [];
    try {
      progress.textContent = `${index + 1}/${files.length} 업로드 중: ${file.name}`;
      validateImageFile(file);
      const prepared = await prepareImageForUpload(file, 'photo');
      const original = await uploadAsset(prepared.file);
      uploaded.push(original);
      let thumbnail = original;
      const thumbnailFile = await makeGalleryThumbnail(file);
      if (thumbnailFile) {
        thumbnail = await uploadAsset(thumbnailFile);
        uploaded.push(thumbnail);
      }
      const payload = buildGalleryPayloadForFile(basePayload, original.imageUrl, thumbnail.imageUrl, file, editing);
      if (editing) payload.expectedUpdatedAt = editing.updatedAt ?? '';
      const saved = await savePayload(payload, 'gallery', editing);
      results.push({ file, ok: true, item: saved.item });
      sizeBefore += prepared.originalSize;
      sizeAfter += prepared.size;
    } catch (error) {
      const cleanupErrors = await cleanupUploadedAssets(uploaded);
      results.push({ file, ok: false, error: error.message, cleanupErrors });
    }
  }
  const success = results.filter((item) => item.ok).length;
  const failures = results.filter((item) => !item.ok);
  setGalleryFiles(failures.map((item) => item.file));
  if (success) {
    await loadItems(false).catch(() => {});
    if (!failures.length) {
      const savedItem = editing ? results.find((item) => item.ok)?.item : null;
      const listed = editing && state.items.find((item) => item.id === editing.id);
      const saved = listed ? { ...listed, ...(savedItem?.id ? savedItem : {}) } : savedItem?.id ? savedItem : null;
      renderForm(saved || null);
    }
  }
  state.dirty = failures.length > 0;
  const failureDetails = failures.map((item) => `${item.file.name}: ${item.error}`).join(' / ');
  const cleanupFailed = failures.some((item) => item.cleanupErrors.length);
  const sizeNote = sizeAfter < sizeBefore ? ` 사진 용량: ${window.VOLT_IMAGE_RESIZE.formatBytes(sizeBefore)} → ${window.VOLT_IMAGE_RESIZE.formatBytes(sizeAfter)}(올리기 전에 줄였습니다).` : '';
  setFormMessage(`업로드 결과: 성공 ${success}건, 실패 ${failures.length}건.${sizeNote}${failures.length ? ` 실패한 파일은 선택 상태로 남아 있습니다. ${failureDetails}` : ''}${cleanupFailed ? ' 실패한 항목의 이미지 정리에도 실패했습니다. 관리자에게 문의해 주세요.' : ''}`, failures.length ? 'error' : 'success');
  if (success && !failures.length) showToast(`사진 ${success}장을 저장했습니다.`);
  if (progress) progress.textContent = '';
}

function buildGalleryPayloadForFile(basePayload, imageUrl, thumbUrl, file, editing) {
  const title = !editing && galleryBatchSize > 1 ? `${basePayload.title} ${galleryFileNumbers.get(file)}` : basePayload.title;
  return { ...basePayload, title, imageUrl, thumbUrl };
}

async function cleanupUploadedAssets(assets) {
  const failures = [];
  for (const asset of assets) {
    try {
      await api('/api/admin/upload', { method: 'DELETE', body: JSON.stringify({ key: asset.key }) });
    } catch (error) {
      failures.push(error);
    }
  }
  return failures;
}

function releaseSavedUploads(payload) {
  const savedUrls = new Set(Object.values(payload));
  for (const [key, url] of state.unsavedUploads) {
    if (savedUrls.has(url)) state.unsavedUploads.delete(key);
  }
}

async function cleanupAbandonedUploads() {
  const pending = [...state.unsavedUploads.keys()];
  for (const key of pending) {
    try {
      await api('/api/admin/upload', { method: 'DELETE', body: JSON.stringify({ key }) });
      state.unsavedUploads.delete(key);
    } catch {
      // 연결 오류가 나면 키를 보존해 다음 이동·로그아웃 시 다시 정리한다.
    }
  }
}

// 올리기 전에 브라우저에서 사진을 줄이고 WebP 로 다시 만든다(서버는 받은 파일을 그대로 저장한다).
// use: 'avatar'(운영진 사진 · 협력함대 로고, 긴 쪽 512px) | 'photo'(갤러리, 긴 쪽 2000px). 작은 사진은 키우지 않는다.
// 브라우저가 WebP 를 못 만들거나, 다시 만든 파일이 더 크거나, 움직이는 WebP · PNG 이거나,
// 줄일 필요가 없는 작은 파일이거나, canvas 가 그림을 제대로 돌려주지 않는 브라우저면 원본을 그대로 돌려준다.
let canvasProbe = null;

// canvas 읽기를 막는 브라우저(지문 방지 설정 · 확장 프로그램)는 오류 없이 빈 그림을 돌려준다.
// 시험 색을 칠해 WebP 로 만들고 다시 읽어, 칠한 색이 돌아오는지 한 번만 확인한다.
function canvasReadsBackFaithfully() {
  if (canvasProbe) return canvasProbe;
  canvasProbe = (async () => {
    let decoded;
    try {
      const resize = window.VOLT_IMAGE_RESIZE;
      const [red, green, blue] = resize.PROBE_COLOR;
      const source = document.createElement('canvas');
      source.width = 16;
      source.height = 16;
      const sourceContext = source.getContext('2d');
      sourceContext.fillStyle = `rgb(${red}, ${green}, ${blue})`;
      sourceContext.fillRect(0, 0, 16, 16);
      const blob = await new Promise((resolve) => source.toBlob(resolve, 'image/webp', resize.WEBP_QUALITY));
      if (!blob || blob.type !== 'image/webp') return false;
      decoded = await createImageBitmap(blob);
      if (decoded.width !== 16 || decoded.height !== 16) return false;
      const check = document.createElement('canvas');
      check.width = 16;
      check.height = 16;
      const checkContext = check.getContext('2d');
      checkContext.drawImage(decoded, 0, 0);
      return resize.probeMatches(checkContext.getImageData(0, 0, 16, 16).data);
    } catch {
      return false;
    } finally {
      decoded?.close();
    }
  })();
  return canvasProbe;
}

async function prepareImageForUpload(file, use) {
  const resize = window.VOLT_IMAGE_RESIZE;
  const original = { file, changed: false, originalSize: file.size, size: file.size };
  if (!resize || typeof createImageBitmap !== 'function') return original;
  let image;
  try {
    if (file.type === 'image/webp' && resize.isAnimatedWebp(new Uint8Array(await file.slice(0, 32).arrayBuffer()))) return original;
    if (file.type === 'image/png' && resize.isAnimatedPng(new Uint8Array(await file.slice(0, 262144).arrayBuffer()))) return original;
    // Decode the file directly: blob: image URLs are blocked by our CSP.
    image = await createImageBitmap(file);
    const target = resize.fitWithin(image.width, image.height, resize.maxEdgeFor(use));
    if (!target || resize.isAlreadySmall(target, file.size)) return original;
    if (!(await canvasReadsBackFaithfully())) return original;
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, target.width, target.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', resize.WEBP_QUALITY));
    if (resize.shouldKeepOriginal(file.size, blob)) return original;
    return {
      file: new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.webp`, { type: 'image/webp' }),
      changed: true,
      originalSize: file.size,
      size: blob.size,
      originalWidth: image.width,
      originalHeight: image.height,
      width: target.width,
      height: target.height
    };
  } catch {
    return original;
  } finally {
    image?.close();
  }
}

async function makeGalleryThumbnail(file, { strict = false } = {}) {
  let image;
  try {
    // Decode the file directly: blob: image URLs are blocked by our CSP.
    image = await createImageBitmap(file);
    const scale = Math.min(1, 640 / image.width, 640 / image.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.78));
    if (!blob || blob.type !== 'image/webp') throw new Error('WebP conversion failed');
    if (blob.size >= file.size) return null;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}-thumb.webp`, { type: 'image/webp' });
  } catch {
    if (strict) throw new Error('이미지를 썸네일로 변환하지 못했습니다. 원본은 그대로 보존했습니다.');
    return null;
  } finally {
    image?.close();
  }
}

// 목록 행의 '게시/내리기': 목록에 있는 값 그대로 다시 저장하되 게시 여부만 바꾼다.
function itemToPayload(item, tab) {
  const payload = {};
  for (const field of CONFIG[tab].fields) {
    // 영어 값은 공지에서만 함께 보낸다(다른 메뉴는 보내지 않으면 서버가 기존 영어 값을 지킨다).
    if (field.endsWith('En') && tab !== 'notices') continue;
    if (item[field] !== undefined && item[field] !== null) payload[field] = item[field];
  }
  if (tab === 'gallery') {
    payload.imageUrl = item.src || item.imageUrl || '';
    payload.thumbUrl = item.thumb || payload.imageUrl;
  }
  if (tab === 'partner-fleets' && payload.memberCount === undefined) payload.memberCount = '';
  return payload;
}

async function toggleItemPublished(id) {
  if (isBusy()) return;
  const tab = state.tab;
  const item = state.items.find((entry) => entry.id === id);
  if (!item || tab === 'ships') return;
  const editingThis = state.editing?.id === id;
  if (editingThis && state.dirty) {
    showToast('지금 고치고 있는 항목입니다. 먼저 저장하거나 취소해 주세요.', 'warn');
    return;
  }
  const publish = !isPublished(item);
  setSaveBusy(true);
  try {
    const result = await api(`${CONFIG[tab].endpoint}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ ...itemToPayload(item, tab), published: publish, expectedUpdatedAt: item.updatedAt ?? '' })
    });
    const index = state.items.findIndex((entry) => entry.id === id);
    if (index >= 0) state.items[index] = { ...item, published: publish, ...(result?.item?.id ? result.item : {}) };
    renderList();
    await loadItems(false).catch(() => {});
    if (tab !== state.tab) return;
    if (editingThis && state.editing?.id === id && !state.dirty) {
      const fresh = state.items.find((entry) => entry.id === id) || (result?.item?.id ? result.item : null);
      if (fresh) renderForm(fresh);
    }
    showToast(publish ? `‘${itemDisplayName(item)}’을(를) 홈페이지에 게시했습니다.` : `‘${itemDisplayName(item)}’을(를) 홈페이지에서 내렸습니다. 초안으로 남아 있습니다.`);
  } catch (error) {
    showToast(error.message || '게시 상태를 바꾸지 못했습니다.', 'error');
    if (error.status === 409) await loadItems(false).catch(() => {});
  } finally {
    setSaveBusy(false);
  }
}

async function deleteItem() {
  if (isBusy()) return;
  const editing = state.editing;
  if (!editing) return;
  const tab = state.tab;
  const name = itemDisplayName(editing);
  const consequence = tab === 'events'
    ? '홈페이지에서 사라지고, 이 일정의 참가 기록도 함께 삭제됩니다. 참가 기록은 되살릴 수 없습니다.'
    : '홈페이지에서 사라집니다. 잘못 지웠다면 ‘변경 이력과 복구’에서 되살릴 수 있습니다.';
  if (!confirm(`${CONFIG[tab].title} 항목 ‘${name}’을(를) 삭제할까요?\n${consequence}`)) return;
  setSaveBusy(true);
  try {
    await api(`${CONFIG[tab].endpoint}/${encodeURIComponent(editing.id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ expectedUpdatedAt: editing.updatedAt ?? '' })
    });
    // 목록 새로고침이 실패해도 지운 항목이 편집기에 남아 새 항목으로 다시 저장되는 일이 없게 먼저 비운다.
    state.dirty = false;
    renderForm(null);
    await loadItems(false).catch(() => {});
    if (state.editing === null && tab === state.tab) {
      if ($('#content-workspace').dataset.pane) setPane('list');
      setFormMessage('삭제했습니다.');
    }
    showToast(`‘${name}’을(를) 삭제했습니다.`);
  } catch (error) {
    showFormError(error);
    if (error.status === 409) setConflictActions(true);
  } finally {
    setSaveBusy(false);
  }
}

async function resetShipOverride() {
  if (isBusy()) return;
  if (!state.editing || !confirm(`‘${itemDisplayName(state.editing)}’의 이름과 숨김 설정을 지우고 원래대로 되돌릴까요?`)) return;
  setSaveBusy(true);
  try {
    await api(`${CONFIG.ships.endpoint}/${encodeURIComponent(state.editing.id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ expectedUpdatedAt: state.editing.override?.updatedAt ?? '' })
    });
    state.shipOverridesLoaded = false;
    await loadItems();
    setFormMessage('원래대로 되돌렸습니다.');
    showToast('원래대로 되돌렸습니다.');
  } catch (error) {
    showFormError(error);
  } finally {
    setSaveBusy(false);
  }
}

async function uploadAsset(file) {
  validateImageFile(file);
  const body = new FormData();
  body.append('file', file);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  let response;
  try {
    response = await fetch('/api/admin/upload', { method: 'POST', body, signal: controller.signal });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('업로드 시간이 초과됐습니다. 다시 시도해 주세요.');
    throw new Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
  } finally {
    clearTimeout(timeout);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) handleSessionExpired();
    const error = new Error(result.error ? translateServerError(result.error, response.status) : '업로드에 실패했습니다.');
    error.status = response.status;
    throw error;
  }
  if (!result.imageUrl || !result.key) throw new Error('사진을 올렸지만 주소를 받지 못했습니다. 다시 시도해 주세요.');
  return result;
}

function validateImageFile(file) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) throw new Error(`${file.name}: JPG, PNG, WEBP 파일만 업로드할 수 있습니다.`);
  if (file.size > GALLERY_MAX_SIZE) throw new Error(`${file.name}: 10MB 이하 사진만 올릴 수 있습니다.`);
}

function todayDate() {
  // 대한민국은 연중 UTC+9이므로 UTC 자정 근처에서도 현지 날짜를 고른다.
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function showFormError(error) {
  setFormMessage(error.message || '처리 중 오류가 발생했습니다.', 'error');
}

function setFormMessage(message, tone = 'success') {
  const node = $('#form-message');
  node.textContent = message;
  node.dataset.tone = message ? tone : '';
  updateEditorStatus();
}

function updateEditorStatus() {
  const badge = $('#editor-status');
  if (!badge) return;
  const message = $('#form-message');
  const tone = state.saving ? 'busy' : state.pendingUploads ? 'busy' : message?.dataset.tone === 'error' ? 'error' : state.dirty ? 'dirty' : message?.textContent ? 'success' : 'idle';
  badge.dataset.tone = tone;
  badge.textContent = ({ busy: state.pendingUploads ? '이미지 업로드 중' : '처리 중', error: '확인 필요', dirty: '저장하지 않은 변경', success: '작업 완료', idle: state.editing ? '저장됨' : '새 항목' })[tone];
}

function startNewItem() {
  if (isBusy() || !confirmDiscard()) return;
  renderForm(null);
  openEditorPane();
  focusFormHeading();
}

function cancelEditing() {
  if (isBusy() || !confirmDiscard()) return;
  renderForm(null);
  if ($('#content-workspace').dataset.pane) setPane('list');
}

function backToList() {
  if (isBusy() || !confirmDiscard()) return;
  if (state.dirty) renderForm(state.editing);
  setPane('list');
  $('.admin-list-card').scrollIntoView({ block: 'start' });
  ($('#item-list [aria-current="true"]') || $('#new-button')).focus({ preventScroll: true });
}

function handleFormInput(event) {
  const target = event.target;
  state.dirty = true;
  state.formRevision += 1;
  setFormMessage('');
  const repeat = target.closest?.('[data-repeat]');
  if (repeat) syncRepeatField(repeat);
  if (target.name) {
    const counter = $(`#cms-form [data-count-for="${target.name}"]`);
    if (counter) updateFieldCounter(counter);
  }
  if (target.getAttribute?.('aria-invalid') === 'true') {
    target.removeAttribute('aria-invalid');
    const errorId = target.getAttribute('aria-errormessage');
    target.removeAttribute('aria-errormessage');
    const error = errorId && document.getElementById(errorId);
    if (error) error.textContent = '';
  }
  updateNoticePreview();
}

function handleFormClick(event) {
  const add = event.target.closest('[data-repeat-add]');
  const remove = event.target.closest('[data-repeat-remove]');
  const clear = event.target.closest('[data-image-clear]');
  if (add || remove) {
    const container = event.target.closest('[data-repeat]');
    const rows = container.querySelector('.repeat-rows');
    if (add) {
      rows.querySelector(':scope > .field-help')?.remove();
      const row = buildRepeatRow(container.dataset.repeat, null, null, rows.querySelectorAll('.repeat-row').length);
      rows.append(row);
      row.querySelector('input').focus();
    } else {
      remove.closest('.repeat-row').remove();
      container.querySelector('[data-repeat-add]').focus();
    }
    syncRepeatField(container);
    state.dirty = true;
    state.formRevision += 1;
    updateEditorStatus();
  }
  if (clear) {
    const field = clear.dataset.imageClear;
    const input = $(`#cms-form [data-image-url="${field}"]`);
    if (input) input.value = '';
    updateImagePreview(field, '');
    const status = $(`#cms-form [data-image-status="${field}"]`);
    if (status) status.textContent = '이미지를 뺐습니다. 저장하면 반영됩니다.';
    state.dirty = true;
    state.formRevision += 1;
    setFormMessage('');
    input?.focus();
  }
}

// 사진 주소가 깨졌으면 깨진 그림 대신 안내 문장을 보여 준다(error 이벤트는 버블링하지 않아 capture 로 듣는다).
function handleFormImageError(event) {
  const image = event.target;
  if (image?.tagName !== 'IMG') return;
  const preview = image.closest('[data-image-preview], #gallery-preview');
  if (!preview) return;
  image.replaceWith(el('div', 'image-placeholder', '이미지를 불러올 수 없습니다. 주소를 확인해 주세요.'));
}

function handleSaveShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return;
  if ($('#dashboard').hidden || $('#content-workspace').hidden) return;
  event.preventDefault();
  if (state.saving) {
    notifyBusy();
    return;
  }
  $('#cms-form').requestSubmit();
}

// 처리 중에는 버튼이 잠겨 눌러도 반응이 없다. 눌렀다는 사실에 답해 준다.
function handleBusyPointer(event) {
  if (!state.saving || event.target.closest?.('#toast-region')) return;
  notifyBusy();
}

function ensureDynamicNodes() {
  $('#cms-form').noValidate = true;
  $('#form-title').tabIndex = -1;
  ensureEditorTools();
  if (!$('#back-to-list')) {
    const back = el('button', 'quiet is-sm back-to-list', '← 목록으로');
    back.type = 'button';
    back.id = 'back-to-list';
    back.addEventListener('click', backToList);
    $('.admin-form-card').prepend(back);
  }
}

function bindEvents() {
  ensureDynamicNodes();
  $('#login-form').addEventListener('submit', login);
  $('#discord-login-button').addEventListener('click', () => loginWithDiscord());
  $('#discord-switch-button').addEventListener('click', () => loginWithDiscord());
  $('#logout-button').addEventListener('click', logout);
  $('#new-button').addEventListener('click', startNewItem);
  $('#cancel-button').addEventListener('click', cancelEditing);
  $('#cms-form').addEventListener('input', handleFormInput);
  $('#cms-form').addEventListener('click', handleFormClick);
  $('#cms-form').addEventListener('error', handleFormImageError, true);
  $('#delete-button').addEventListener('click', deleteItem);
  $('#cms-form').addEventListener('submit', saveItem);
  document.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => setTab(button.dataset.tab));
  });
  $('#item-list').addEventListener('input', handleListInput);
  $('#item-list').addEventListener('click', handleListClick);
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('change', handleDocumentChange);
  document.addEventListener('input', handleDocumentInput);
  document.addEventListener('keydown', handleSaveShortcut);
  document.addEventListener('pointerdown', handleBusyPointer, true);
  // 저장하지 않은 변경이 있으면 새로고침/창 닫기 시 브라우저 기본 경고를 띄운다.
  window.addEventListener('beforeunload', (event) => {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

function handleDocumentInput(event) {
  const urlField = event.target?.dataset?.imageUrl;
  if (!urlField) return;
  updateImagePreview(urlField, event.target.value.trim());
}

async function handleImageFieldUpload(input) {
  const field = input.dataset.imageUpload;
  const file = input.files?.[0];
  if (!file) return;
  const status = document.querySelector(`[data-image-status="${field}"]`);
  const urlInput = document.querySelector(`[data-image-url="${field}"]`);
  state.pendingUploads += 1;
  state.dirty = true;
  updateEditorStatus();
  state.formRevision += 1;
  try {
    if (status) status.textContent = '업로드 중…';
    validateImageFile(file);
    // 이 칸들(운영진 사진 · 협력함대 사진/로고)은 화면에서 작은 칸에만 쓰인다.
    const prepared = await prepareImageForUpload(file, 'avatar');
    const sizeChange = window.VOLT_IMAGE_RESIZE?.describeChange(prepared);
    const asset = await uploadAsset(prepared.file);
    const imageUrl = asset.imageUrl;
    if (urlInput?.isConnected && input.isConnected) {
      state.unsavedUploads.set(asset.key, imageUrl);
      urlInput.value = imageUrl;
      updateImagePreview(field, imageUrl);
      state.formRevision += 1;
    } else {
      await cleanupUploadedAssets([asset]);
    }
    if (status) status.textContent = sizeChange ? `업로드 완료 · 올리기 전에 줄였습니다: ${sizeChange}` : `업로드 완료 · 원본 그대로 올렸습니다(${window.VOLT_IMAGE_RESIZE?.formatBytes(file.size) || ''})`;
  } catch (error) {
    if (status) status.textContent = error.message || '업로드에 실패했습니다.';
  } finally {
    state.pendingUploads -= 1;
    updateEditorStatus();
    input.value = '';
  }
}

function updateImagePreview(field, url) {
  const preview = document.querySelector(`[data-image-preview="${field}"]`);
  if (preview) preview.innerHTML = renderImagePreview(url);
  const clear = document.querySelector(`[data-image-clear="${field}"]`);
  if (clear) clear.hidden = !url;
}

function handleListInput(event) {
  if (event.target?.id === 'ship-admin-sort') {
    state.shipSort = event.target.value;
    state.listPage = 1;
    loadItems(false).catch(showFormError);
    return;
  }
  if (event.target?.id !== 'ship-admin-search') return;
  state.shipQuery = event.target.value.trim().toLowerCase();
  state.listPage = 1;
  clearTimeout(shipSearchTimer);
  shipSearchTimer = setTimeout(() => {
    // 검색 중에는 편집 중인 폼을 유지한다(clearForm=false).
    loadItems(false).catch(showFormError);
  }, SHIP_SEARCH_DELAY_MS);
}

function handleListClick(event) {
  const listAction = event.target.closest('[data-list-action]');
  if (listAction) {
    if (listAction.dataset.listAction === 'clear-filter') clearListFilters();
    else loadItems(false).catch(showFormError);
    return;
  }
  const shipFilter = event.target.closest('[data-ship-filter]');
  if (shipFilter) {
    if (shipFilter.dataset.shipFilter === state.shipFilter) return;
    state.shipFilter = shipFilter.dataset.shipFilter;
    state.listPage = 1;
    syncShipFilter();
    loadItems(false).catch(showFormError);
    return;
  }
  const rowAction = event.target.closest('[data-row-action]');
  if (rowAction) {
    toggleItemPublished(rowAction.dataset.rowId);
    return;
  }
  const button = event.target.closest('[data-id]');
  if (!button) return;
  if (isBusy()) return;
  if (!confirmDiscard()) return;
  renderForm(state.items.find((item) => item.id === button.dataset.id));
  openEditorPane();
  focusFormHeading();
}

async function handleDocumentClick(event) {
  if (event.target?.id === 'reset-ship-button') resetShipOverride().catch(showFormError);
}

function handleDocumentChange(event) {
  if (event.target?.dataset?.imageUpload) {
    handleImageFieldUpload(event.target);
    return;
  }
  if (event.target?.id !== 'upload-file') return;
  const files = Array.from(event.target.files || []);
  galleryFileNumbers = new WeakMap();
  galleryBatchSize = files.length;
  files.forEach((file, index) => { galleryFileNumbers.set(file, index + 1); });
  setGalleryFiles(files);
  state.galleryImageUrls = [];
  state.dirty = true;
  state.formRevision += 1;
  updateEditorStatus();
}

function setGalleryFiles(files) {
  state.galleryFiles = files;
  const input = $('#upload-file');
  if (input) input.value = '';
  const name = $('#upload-file-name');
  if (name) {
    name.textContent = state.galleryFiles.length
      ? state.galleryFiles.map((file) => file.name).join(', ')
      : '선택한 파일 없음';
  }
  const hint = document.querySelector('.upload-multi-hint');
  if (hint) hint.hidden = state.galleryFiles.length < 2;
  renderLocalPreviews(state.galleryFiles);
}

let galleryPreviewGeneration = 0;
function revokeLocalPreviews() {
  // 미리보기는 data: 주소라 해제할 것이 없다. 진행 중인 미리보기 작업만 무효로 만든다.
  galleryPreviewGeneration += 1;
}

async function renderLocalPreviews(files) {
  const preview = $('#gallery-preview');
  if (!preview) return;
  revokeLocalPreviews();
  const generation = galleryPreviewGeneration;
  if (!files.length) {
    preview.replaceChildren(el('div', 'image-placeholder', '이미지 없음'));
    return;
  }
  preview.replaceChildren();
  for (const file of files) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      if (generation !== galleryPreviewGeneration) return;
      const scale = Math.min(1, 640 / bitmap.width, 640 / bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const image = document.createElement('img');
      image.src = canvas.toDataURL('image/webp', 0.78);
      image.alt = file.name;
      image.title = file.name;
      preview.append(image);
    } catch {
      if (generation !== galleryPreviewGeneration) return;
      const unavailable = document.createElement('div');
      unavailable.className = 'image-placeholder';
      unavailable.textContent = `${file.name}: 미리보기를 만들 수 없습니다.`;
      preview.append(unavailable);
    } finally { bitmap?.close(); }
  }
}

bindEvents();
async function initializeAdminSession() {
  const url = new URL(window.location.href);
  if (url.searchParams.get('discord') === '1') {
    url.searchParams.delete('discord');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    await checkSession();
    await loginWithDiscord({ redirect: false });
  } else await checkSession();
}

initializeAdminSession().catch((error) => {
  $('#login-panel').hidden = false;
  $('#login-message').textContent = error.message;
});
