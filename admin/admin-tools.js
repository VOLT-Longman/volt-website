/* global state, $, el, api, CONFIG, confirmDiscard, loadItems, renderList,
 renderForm, setSaveBusy, showFormError, makeGalleryThumbnail,
 uploadAsset, cleanupUploadedAssets, LABELS, setFormMessage */

// ===== 공통 도우미 (화면은 전부 el()/createElement 로만 만든다) =====

// 서버가 영어로 돌려주는 오류를 쉬운 한국어로 바꾼다. 이미 한국어인 문장은 그대로 둔다.
const TOOLS_ERROR_TEXT = [
  [/0015 마이그레이션/, '변경 이력 기능이 아직 켜져 있지 않습니다. 관리 담당자에게 알려 주세요.'],
  [/^Invalid collection$/, '이 메뉴는 변경 이력을 볼 수 없습니다.'],
  [/^History not found$/, '이 이력을 찾을 수 없습니다. 이력을 다시 불러와 주세요.'],
  [/^(Invalid restore request|Current version is required)$/, '복구 요청이 올바르지 않습니다. 이력을 다시 불러온 뒤 시도해 주세요.'],
  [/^Unauthorized$/, '로그인이 풀렸습니다. 페이지를 새로 고쳐 다시 로그인해 주세요.'],
  [/^Missing R2 binding/, '사진 저장소가 연결되어 있지 않습니다. 관리 담당자에게 알려 주세요.'],
  [/^Invalid upload keys$/, '선택한 파일 목록이 올바르지 않습니다. 정리 후보를 다시 확인해 주세요.'],
  [/^Invalid maintenance action$/, '할 수 없는 작업입니다. 페이지를 새로 고친 뒤 다시 시도해 주세요.'],
  [/^Image not found$/, '원본 사진을 저장소에서 찾지 못했습니다.'],
  [/^Image is too large$/, '원본 사진이 너무 커서 작은 사진을 만들 수 없습니다.'],
  [/^Not found$/, '이미 삭제됐거나 찾을 수 없는 항목입니다.'],
  [/^(Failed to fetch|NetworkError|Load failed)/, '서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'],
  [/aborted|AbortError/i, '시간이 너무 오래 걸려 중단했습니다. 잠시 후 다시 시도해 주세요.']
];

function toolsErrorText(error) {
  const message = String(error?.message || '').trim();
  if (!message) return '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
  const match = TOOLS_ERROR_TEXT.find(([pattern]) => pattern.test(message));
  return match ? match[1] : message;
}

// 빈 상태 / 불러오는 중 / 오류 상자 (.list-state)
function toolsState(kind, title, detail, actionLabel, onAction) {
  const box = el('div', 'list-state');
  box.dataset.state = kind;
  box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  if (kind === 'loading') {
    box.append(document.createTextNode(title));
    return box;
  }
  box.append(el('p', 'list-state-title', title));
  if (detail) box.append(el('p', '', detail));
  if (actionLabel) {
    const button = el('button', 'is-sm', actionLabel);
    button.type = 'button';
    button.addEventListener('click', onAction);
    box.append(button);
  }
  return box;
}

// 잠깐 떴다 사라지는 알림. 같은 문장이 이미 떠 있으면 다시 띄우지 않는다.
function toolsToast(message, tone = 'success') {
  const region = $('#toast-region');
  if (!region || !message) return;
  if (Array.from(region.children).some((node) => node.textContent.startsWith(message))) return;
  const toast = el('div', 'toast');
  toast.dataset.tone = tone;
  toast.append(document.createTextNode(message));
  const remove = () => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 250);
  };
  if (tone === 'error') {
    const close = el('button', '', '닫기');
    close.type = 'button';
    close.addEventListener('click', remove);
    toast.append(close);
  }
  region.append(toast);
  setTimeout(remove, tone === 'error' ? 8000 : 4000);
}

// ===== 작업 영역 전환 =====
// 작성 중인 내용은 지우지 않고 그대로 둔 채 화면만 바꾼다(확인 창으로 막지 않는다).
// 대신 정리 화면에 "저장하지 않은 내용이 남아 있다"는 안내와 돌아가기 버튼을 보여 준다.
let unsavedNote = null;

function updateUnsavedNote() {
  const workspace = $('#tools-workspace');
  if (!workspace) return;
  const show = !workspace.hidden && Boolean(state.dirty);
  if (!unsavedNote) {
    if (!show) return;
    unsavedNote = el('div', 'inline-note tools-unsaved-note');
    unsavedNote.id = 'tools-unsaved-note';
    unsavedNote.dataset.tone = 'warn';
    unsavedNote.setAttribute('role', 'status');
    unsavedNote.append(el('p', '', '콘텐츠 편집 화면에 저장하지 않은 내용이 남아 있습니다. 지워지지 않았으니 돌아가서 ‘저장’을 눌러 주세요.'));
    const back = el('button', 'is-sm', '콘텐츠 편집으로 돌아가기');
    back.type = 'button';
    back.id = 'tools-unsaved-back';
    back.addEventListener('click', () => switchWorkspace(false));
    const actions = el('div', 'note-actions');
    actions.append(back);
    unsavedNote.append(actions);
    const heading = workspace.querySelector('.tools-heading');
    if (heading) heading.after(unsavedNote);
    else workspace.prepend(unsavedNote);
  }
  unsavedNote.hidden = !show;
}

function switchWorkspace(tools) {
  if (state.saving || state.pendingUploads) return;
  $('#content-workspace').hidden = tools;
  $('#tools-workspace').hidden = !tools;
  $('#workspace-content')?.setAttribute('aria-pressed', String(!tools));
  $('#workspace-tools')?.setAttribute('aria-pressed', String(tools));
  updateUnsavedNote();
}
$('#workspace-content')?.addEventListener('click', () => switchWorkspace(false));
$('#workspace-tools')?.addEventListener('click', () => switchWorkspace(true));

// ===== 목록 검색 · 페이지 이동 · 게시 상태 거르기 =====
let cmsSearchTimer;
let historyRevision = 0;
let historyCursor = null;
let historyScope = null; // { collection, id, title } 이면 그 항목의 이력만 본다.
let maintenanceCursor = null;

$('#cms-search').addEventListener('input', (event) => {
  clearTimeout(cmsSearchTimer);
  state.listQuery = event.target.value.trim();
  state.listPage = 1;
  cmsSearchTimer = setTimeout(() => loadItems(false).catch(showFormError), 200);
});
for (const [id, delta] of [['list-prev', -1], ['list-next', 1]]) {
  $( '#' + id).addEventListener('click', () => {
    if (state.saving) return;
    state.listPage += delta;
    if (state.tab === 'ships') renderList();
    else loadItems(false).catch(showFormError);
  });
}

// 게시 상태 거르기(전체/게시/초안). admin.js 가 state.listStatus 를 선언하고 목록 요청에
// status 값을 실어 보낼 때만 버튼을 만든다(그 전에는 눌러도 달라지는 것이 없으므로 숨긴다).
const STATUS_FILTERS = [['', '전체'], ['published', '게시'], ['draft', '초안']];
let statusFilterRow = null;

function syncStatusFilter() {
  if (!Object.hasOwn(state, 'listStatus')) return;
  if (!statusFilterRow) {
    const anchor = $('#cms-search-label');
    // 다른 쪽에서 이미 같은 거르기 버튼을 만들었다면 겹쳐 만들지 않는다.
    if (!anchor || document.querySelector('.admin-list-card [data-status]')) return;
    statusFilterRow = el('div', 'filter-row');
    statusFilterRow.id = 'status-filter';
    statusFilterRow.setAttribute('role', 'group');
    statusFilterRow.setAttribute('aria-label', '게시 상태로 목록 거르기');
    const seg = el('div', 'seg');
    for (const [value, label] of STATUS_FILTERS) {
      const button = el('button', '', label);
      button.type = 'button';
      button.dataset.status = value || 'all';
      button.addEventListener('click', () => {
        if (state.saving || (state.listStatus || '') === value) return;
        clearTimeout(cmsSearchTimer);
        state.listStatus = value;
        state.listPage = 1;
        syncStatusFilter();
        loadItems(false).catch(showFormError);
      });
      seg.append(button);
    }
    statusFilterRow.append(seg);
    anchor.after(statusFilterRow);
  }
  statusFilterRow.hidden = state.tab === 'ships';
  for (const button of statusFilterRow.querySelectorAll('[data-status]')) {
    button.setAttribute('aria-pressed', String(button.dataset.status === (state.listStatus || 'all')));
  }
}

document.addEventListener('cms-tab-change', () => {
  clearTimeout(cmsSearchTimer);
  historyRevision += 1;
  historyCursor = null;
  historyScope = null;
  $('#history-result').replaceChildren();
  $('#history-more').hidden = true;
  updateHistoryScopeNote();
  if (Object.hasOwn(state, 'listStatus')) state.listStatus = '';
  syncStatusFilter();
});

// ===== 변경 이력 =====
const HISTORY_ACTIONS = {
  baseline: ['처음 기록', 'badge badge-muted'],
  create: ['새로 작성', 'badge badge-ok'],
  update: ['수정', 'badge badge-info'],
  delete: ['삭제', 'badge badge-danger']
};
const HISTORY_FIELDS = { image_url: '원본 이미지', thumb_url: '썸네일', title_en: '영어 제목', content_en: '영어 내용', tag_en: '영어 태그', name_ko: '한글 이름', hidden: '숨김', event_date: '실제 날짜', start_time: '시작 시간', date_label: '표시 날짜', member_count: '멤버 수', photo_url: '사진', logo_url: '로고', avatar_url: '프로필 사진', discord_url: 'Discord 링크', website_url: '웹사이트', sort_order: '정렬 순서', avatar_gradient: '아바타 색상', avatar_style: '아바타 모양', extras: '상세 정보', translations_json: '영어 내용' };

function historyLabel(field) {
  return HISTORY_FIELDS[field] || LABELS[field] || '';
}

function historyValueText(field, value) {
  if (['published', 'pinned', 'hidden'].includes(field)) return value ? '예' : '아니요';
  if (field === 'translations_json') {
    // 영어 내용은 한 덩어리로 저장돼 있어, 항목별로 한 줄씩 풀어서 보여 준다.
    try {
      const parsed = JSON.parse(value || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return Object.entries(parsed)
          .filter(([, text]) => text !== '' && text !== null && !(Array.isArray(text) && !text.length))
          .map(([key, text]) => `${LABELS[key + 'En'] || LABELS[key] || key}: ${typeof text === 'string' ? text : JSON.stringify(text)}`)
          .join('\n');
      }
    } catch { /* 풀 수 없으면 저장된 글자 그대로 보여 준다. */ }
  }
  return String(value ?? '');
}

// 변경 전·후를 견주어 화면에 보이는 값이 달라진 항목 이름을 돌려준다.
function historyChangedFields(before, after) {
  if (!before || !after) return [];
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Array.from(fields).filter((field) => historyLabel(field) && historyValueText(field, before[field]) !== historyValueText(field, after[field]));
}

function historyPreview(snapshot, changed = []) {
  const preview = el('dl', 'history-preview');
  const marked = new Set(changed);
  // 바뀐 항목을 맨 위에 모아 보여 준다.
  const fields = [...changed.filter((field) => Object.hasOwn(snapshot, field)), ...Object.keys(snapshot).filter((field) => !marked.has(field))];
  for (const field of fields) {
    const label = historyLabel(field);
    if (!label) continue;
    const term = el('dt', '', label);
    const value = el('dd', '', historyValueText(field, snapshot[field]));
    if (marked.has(field)) {
      term.className = 'is-changed';
      value.className = 'is-changed';
      term.append(el('span', 'diff-mark', '변경'));
    }
    preview.append(term, value);
  }
  return preview;
}

function historyItemTitle(item) {
  const snapshot = item.after || item.before || {};
  return String(snapshot.title || snapshot.name || snapshot.name_ko || item.itemId || '');
}

function historyTimeText(value) {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return '시각 기록 없음';
  return time.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
}

function historyEntry(collection, item) {
  let actor = '기록 없음';
  try { actor = JSON.parse(item.actor).name || actor; } catch { /* 예전 기록에는 작성자가 없다. */ }
  const [actionLabel, actionClass] = HISTORY_ACTIONS[item.action] || [String(item.action || ''), 'badge'];
  const changed = historyChangedFields(item.before, item.after);
  const changedNames = changed.map(historyLabel);
  const card = el('details', 'history-entry');
  const summary = el('summary');
  summary.append(
    el('span', 'history-entry-title', historyItemTitle(item)),
    el('span', actionClass, actionLabel),
    el('span', 'history-entry-meta', `${historyTimeText(item.createdAt)} · ${actor}`)
  );
  if (changedNames.length) {
    summary.append(el('span', 'history-entry-meta', `바뀐 곳: ${changedNames.slice(0, 3).join(', ')}${changedNames.length > 3 ? ` 외 ${changedNames.length - 3}곳` : ''}`));
  }
  card.append(summary);
  if (item.before && item.after) {
    card.append(el('p', 'history-changes', changedNames.length
      ? `바뀐 항목: ${changedNames.join(', ')}`
      : '화면에 보이는 내용은 바뀌지 않았습니다.'));
  }
  for (const version of ['before', 'after']) {
    if (!item[version]) continue;
    const title = version === 'before' ? '변경 전' : '변경 후';
    card.append(el('h3', '', title), historyPreview(item[version], changed));
    const button = el('button', 'secondary', `${title} 내용으로 복구`);
    button.type = 'button';
    button.addEventListener('click', () => restoreHistory(collection, item, version));
    card.append(button);
  }
  return card;
}

// "지금 한 항목의 이력만 보고 있다"는 안내 줄. #history-result 바로 위에 둔다.
let historyScopeNote = null;

function updateHistoryScopeNote() {
  if (!historyScopeNote) {
    if (!historyScope) return;
    historyScopeNote = el('div', 'inline-note');
    historyScopeNote.id = 'history-scope';
    historyScopeNote.dataset.tone = 'info';
    const all = el('button', 'is-sm', '이 메뉴의 전체 이력 보기');
    all.type = 'button';
    all.id = 'history-scope-clear';
    all.addEventListener('click', () => {
      historyScope = null;
      loadHistory();
    });
    const actions = el('div', 'note-actions');
    actions.append(all);
    historyScopeNote.append(el('p', ''), actions);
    $('#history-result').before(historyScopeNote);
  }
  historyScopeNote.hidden = !historyScope;
  if (historyScope) historyScopeNote.querySelector('p').textContent = `‘${historyScope.title}’ 항목의 변경 이력만 보고 있습니다.`;
}

async function loadHistory(more = false) {
  const revision = ++historyRevision;
  const collection = state.tab;
  if (historyScope && historyScope.collection !== collection) historyScope = null;
  const scope = historyScope;
  const params = new URLSearchParams({ collection });
  if (scope) params.set('itemId', scope.id);
  if (more && historyCursor) params.set('before', historyCursor);
  const result = $('#history-result');
  const moreButton = $('#history-more');
  updateHistoryScopeNote();
  if (more) moreButton.setAttribute('aria-busy', 'true');
  else {
    moreButton.hidden = true;
    result.replaceChildren(toolsState('loading', '이력을 불러오는 중…'));
  }
  try {
    const data = await api('/api/admin/history?' + params);
    if (revision !== historyRevision || collection !== state.tab) return;
    const items = data.items || [];
    if (!more) result.replaceChildren();
    historyCursor = data.next || null;
    moreButton.hidden = !historyCursor;
    if (!items.length && !more) {
      result.append(scope
        ? toolsState('empty', '이 항목은 아직 기록된 변경이 없습니다.', '저장하거나 고치면 여기에 기록이 쌓입니다.')
        : toolsState('empty', '기록된 이력이 없습니다.', '이 메뉴에서 글을 쓰거나 고치면 여기에 기록이 쌓입니다.'));
    }
    for (const item of items) result.append(historyEntry(collection, item));
  } catch (caught) {
    if (revision !== historyRevision) return;
    const text = toolsErrorText(caught);
    // 더 보기만 실패했으면 이미 불러온 이력은 그대로 두고 알림만 띄운다.
    if (more) toolsToast(`이전 이력을 불러오지 못했습니다. ${text}`, 'error');
    else result.replaceChildren(toolsState('error', '이력을 불러오지 못했습니다.', text, '다시 시도', () => loadHistory()));
  } finally {
    moreButton.removeAttribute('aria-busy');
  }
}

async function restoreHistory(collection, item, version) {
  if (state.saving || state.pendingUploads || !confirmDiscard()) return;
  const which = version === 'before' ? '변경 전' : '변경 후';
  const question = `‘${historyItemTitle(item)}’을(를) ${which} 내용으로 되돌릴까요? 지금 내용도 이력에 남아 다시 되돌릴 수 있습니다.`
    + (collection === 'events' ? ' 삭제된 일정의 참가 기록은 되살아나지 않습니다.' : '');
  if (!confirm(question)) return;
  setSaveBusy(true);
  try {
    await api('/api/admin/history', { method: 'POST', body: JSON.stringify({ collection, historyId: item.id, version, expectedUpdatedAt: item.currentUpdatedAt }) });
    renderForm(null);
    await loadItems(false);
    await loadHistory();
    setFormMessage('선택한 내용으로 복구했습니다.');
    toolsToast('선택한 내용으로 복구했습니다.');
  } catch (caught) {
    const text = toolsErrorText(caught);
    if (caught instanceof Error && text !== caught.message) caught.message = text;
    showFormError(caught);
    toolsToast(text, 'error');
  }
  finally { setSaveBusy(false); }
}

// ----- 편집기의 "이 항목의 변경 이력" 버튼 -----
// admin.js 가 편집기를 다시 그릴 때마다(제목 줄이 바뀔 때) 버튼 상태를 맞춘다.
const itemHistoryButton = el('button', 'is-sm', '이 항목의 변경 이력');
itemHistoryButton.type = 'button';
itemHistoryButton.id = 'item-history-button';
itemHistoryButton.addEventListener('click', showItemHistory);
let ownEditorTools = null;

function syncItemHistoryButton() {
  const anchor = $('#editing-item-title');
  if (!anchor?.parentElement) return;
  // 다른 쪽에서 만든 보조 실행 줄(.editor-tools)이 있으면 거기에 함께 넣는다.
  const shared = Array.from(anchor.parentElement.querySelectorAll('.editor-tools')).find((node) => node !== ownEditorTools);
  if (shared) {
    if (itemHistoryButton.parentElement !== shared) shared.append(itemHistoryButton);
    ownEditorTools?.remove();
    ownEditorTools = null;
  } else {
    if (!ownEditorTools) ownEditorTools = el('div', 'editor-tools');
    if (!ownEditorTools.isConnected) anchor.after(ownEditorTools);
    if (itemHistoryButton.parentElement !== ownEditorTools) ownEditorTools.append(itemHistoryButton);
  }
  const hide = !state.editing?.id;
  if (itemHistoryButton.hidden !== hide) itemHistoryButton.hidden = hide;
  if (ownEditorTools && ownEditorTools.hidden !== hide) ownEditorTools.hidden = hide;
}

function showItemHistory() {
  const item = state.editing;
  if (!item?.id || state.saving || state.pendingUploads) return;
  historyScope = { collection: state.tab, id: String(item.id), title: String(item.merged?.name || item.title || item.name || item.id) };
  const panel = $('#history-panel');
  panel.open = true;
  loadHistory();
  panel.querySelector('summary')?.focus({ preventScroll: true });
  panel.scrollIntoView({ block: 'start' });
}

if (typeof MutationObserver === 'function') {
  const observer = new MutationObserver(syncItemHistoryButton);
  for (const selector of ['#editing-item-title', '#form-title']) {
    const node = $(selector);
    if (node) observer.observe(node, { childList: true, characterData: true, subtree: true });
  }
  const card = $('#editing-item-title')?.parentElement;
  if (card) observer.observe(card, { childList: true });
}
// admin.js 가 편집기를 그린 뒤 이 이벤트를 보내 주면 더 확실하게 맞출 수 있다(없어도 동작한다).
document.addEventListener('cms-form-render', syncItemHistoryButton);

// ===== 데이터와 이미지 정리 =====
function setMaintenanceResult(message, tone = '') {
  const node = $('#maintenance-result');
  node.textContent = message;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

function candidateInputs() {
  return Array.from(document.querySelectorAll('#upload-candidates input[type="checkbox"]'));
}

// "전체 선택" 줄은 #upload-candidates 밖(바로 위)에 둔다: 안에는 후보마다 체크 상자 하나씩만 있어야 한다.
let candidateToolbar = null;

function updateCandidateToolbar() {
  const inputs = candidateInputs();
  const checked = inputs.filter((input) => input.checked).length;
  if (!candidateToolbar && inputs.length) {
    candidateToolbar = el('div', 'candidate-toolbar');
    candidateToolbar.id = 'upload-select-bar';
    const label = el('label', 'candidate-select-all');
    const all = document.createElement('input');
    all.type = 'checkbox';
    all.id = 'upload-select-all';
    all.addEventListener('change', () => {
      for (const input of candidateInputs()) input.checked = all.checked;
      updateCandidateToolbar();
    });
    label.append(all, document.createTextNode('전체 선택'));
    const count = el('span', 'candidate-count');
    count.id = 'upload-selected-count';
    candidateToolbar.append(label, count);
    $('#upload-candidates').before(candidateToolbar);
  }
  if (candidateToolbar) {
    candidateToolbar.hidden = !inputs.length;
    const all = candidateToolbar.querySelector('#upload-select-all');
    all.checked = inputs.length > 0 && checked === inputs.length;
    all.indeterminate = checked > 0 && checked < inputs.length;
    candidateToolbar.querySelector('#upload-selected-count').textContent = `후보 ${inputs.length}개 중 ${checked}개 선택`;
  }
  const remove = $('#maintenance-delete');
  remove.hidden = !inputs.length;
  remove.textContent = checked ? `선택한 사진 ${checked}개 영구 삭제` : '선택한 사진 영구 삭제';
}

function candidateTile(candidate) {
  const key = String(candidate.key);
  const label = el('label', 'thumb-tile');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.value = key;
  const empty = (text) => el('span', 'thumb-empty', text);
  let picture;
  // 사진 주소는 서버가 알려 준 https 주소만 쓴다. 없으면 파일 이름만 보여 준다.
  if (/^https:\/\//.test(candidate.url || '')) {
    picture = document.createElement('img');
    picture.alt = '';
    picture.loading = 'lazy';
    picture.decoding = 'async';
    picture.addEventListener('error', () => picture.replaceWith(empty('사진을 불러올 수 없음')), { once: true });
    picture.src = candidate.url;
  } else picture = empty('미리보기 없음');
  const size = Number(candidate.size) || 0;
  const uploaded = candidate.uploaded ? new Date(candidate.uploaded) : null;
  const meta = [size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${(size / 1024).toFixed(1)} KB`];
  if (uploaded && !Number.isNaN(uploaded.getTime())) meta.push(`올린 날 ${uploaded.toLocaleDateString('ko-KR')}`);
  label.append(checkbox, picture, el('span', 'thumb-tile-name', key.replace(/^gallery\//, '')), el('span', 'thumb-tile-meta', meta.join(' · ')));
  return label;
}

async function scanMaintenance(more = false) {
  if (state.saving || state.pendingUploads) return;
  setSaveBusy(true);
  setMaintenanceResult(more ? '다음 파일을 확인하는 중…' : '정리할 것이 있는지 확인하는 중…', 'busy');
  try {
    const params = new URLSearchParams();
    if (more && maintenanceCursor) params.set('cursor', maintenanceCursor);
    const data = await api('/api/admin/maintenance?' + params);
    maintenanceCursor = data.cursor || null;
    $('#maintenance-more').hidden = !maintenanceCursor;
    $('#rsvp-cleanup').hidden = !data.orphanRsvps;
    const list = $('#upload-candidates');
    list.classList.add('thumb-grid');
    if (!more) list.replaceChildren();
    const known = new Set(candidateInputs().map((input) => input.value));
    for (const candidate of data.candidates || []) {
      if (known.has(String(candidate.key))) continue;
      known.add(String(candidate.key));
      list.append(candidateTile(candidate));
    }
    updateCandidateToolbar();
    const total = list.children.length;
    const orphans = Number(data.orphanRsvps) || 0;
    const parts = [];
    if (data.storageAvailable === false) parts.push('사진 저장소가 연결되어 있지 않아 사진은 확인하지 못했습니다.');
    else if (total) parts.push(`쓰이지 않는 사진 후보 ${total}개를 찾았습니다. 사진을 보고 지울 것만 골라 주세요.`);
    else parts.push('쓰이지 않는 사진이 없습니다.');
    parts.push(orphans ? `삭제된 일정에 남아 있는 참가 기록이 ${orphans}건 있습니다.` : '정리할 참가 기록은 없습니다.');
    if (maintenanceCursor) parts.push('아직 확인하지 않은 파일이 더 있습니다. ‘다음 파일 확인’을 눌러 주세요.');
    setMaintenanceResult(parts.join(' '), data.storageAvailable === false ? 'warn' : total || orphans || maintenanceCursor ? '' : 'success');
  } catch (caught) { setMaintenanceResult(`확인하지 못했습니다. ${toolsErrorText(caught)}`, 'error'); }
  finally { setSaveBusy(false); updateUnsavedNote(); }
}

async function runMaintenance(action) {
  if (state.saving || state.pendingUploads) return;
  const selected = candidateInputs().filter((input) => input.checked).map((input) => input.value);
  const keys = selected.slice(0, 100);
  if (action === 'delete-uploads' && !keys.length) {
    setMaintenanceResult('지울 사진을 먼저 골라 주세요. 사진을 누르면 선택됩니다.', 'warn');
    return;
  }
  const question = action === 'cleanup-rsvps'
    ? '삭제된 일정에 남아 있는 참가 기록을 정리할까요? 정리하기 전에 기록을 따로 보관해 둡니다.'
    : `선택한 사진 ${keys.length}개를 영구 삭제할까요? 삭제하면 되돌릴 수 없습니다. 지우기 직전에 쓰이는 곳이 있는지 한 번 더 확인합니다.`
      + (selected.length > keys.length ? ` 한 번에 100개까지만 지울 수 있어, 고른 ${selected.length}개 중 먼저 100개만 지웁니다.` : '');
  if (!confirm(question)) return;
  setSaveBusy(true);
  setMaintenanceResult(action === 'cleanup-rsvps' ? '참가 기록을 정리하는 중…' : '선택한 사진을 지우는 중…', 'busy');
  try {
    const data = await api('/api/admin/maintenance', { method: 'POST', body: JSON.stringify({ action, keys }) });
    let message;
    if (action === 'cleanup-rsvps') {
      message = `참가 기록 ${data.deleted}건을 따로 보관한 뒤 정리했습니다.`;
      $('#rsvp-cleanup').hidden = true;
    } else {
      const results = data.results || [];
      const deleted = results.filter((item) => item.deleted).length;
      const kept = results.length - deleted;
      message = `파일 ${deleted}개를 삭제했습니다.` + (kept ? ` ${kept}개는 쓰이고 있거나 올린 지 하루가 지나지 않아 그대로 두었습니다.` : '');
      const inputs = candidateInputs();
      for (const result of results) {
        const input = inputs.find((node) => node.value === result.key);
        if (!input) continue;
        if (result.deleted) input.parentElement.remove();
        else input.checked = false;
      }
      updateCandidateToolbar();
    }
    setMaintenanceResult(message, 'success');
    toolsToast(message);
  } catch (caught) { setMaintenanceResult(`정리하지 못했습니다. ${toolsErrorText(caught)}`, 'error'); }
  finally { setSaveBusy(false); updateUnsavedNote(); }
}

async function optimizeGallery() {
  if (state.saving || state.pendingUploads || !confirmDiscard()) return;
  if (!confirm('갤러리 사진 가운데 작은 미리보기 사진(썸네일)이 없는 것에 새로 만들어 붙일까요? 원본 사진은 그대로 둡니다.')) return;
  setSaveBusy(true);
  setMaintenanceResult('갤러리 사진을 확인하는 중…', 'busy');
  let saved = 0;
  let skipped = 0;
  let bytesSaved = 0;
  const failures = [];
  try {
    const data = await api(CONFIG.gallery.endpoint);
    const candidates = (data.items || []).filter((item) => !item.thumb || item.thumb === item.src);
    for (const [index, item] of candidates.entries()) {
      setMaintenanceResult(`썸네일 최적화 ${index + 1} / ${candidates.length}`, 'busy');
      const name = item.title || '제목 없는 사진';
      let asset;
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 60000);
        let blob;
        try {
          const response = await fetch('/api/admin/image-source?' + new URLSearchParams({ src: item.src }), { signal: controller.signal });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || '원본 사진을 가져오지 못했습니다.');
          blob = await response.blob();
        } finally { clearTimeout(timeout); }
        const thumbnail = await makeGalleryThumbnail(new File([blob], 'original', { type: blob.type }), { strict: true });
        if (!thumbnail) { skipped += 1; continue; }
        asset = await uploadAsset(thumbnail);
        await api(`${CONFIG.gallery.endpoint}/${encodeURIComponent(item.id)}`, { method: 'PUT', body: JSON.stringify({ ...item, imageUrl: item.src, thumbUrl: asset.imageUrl, expectedUpdatedAt: item.updatedAt }) });
        saved += 1;
        bytesSaved += blob.size - thumbnail.size;
      } catch (caught) {
        if (asset) {
          const errors = await cleanupUploadedAssets([asset]);
          if (errors.length) failures.push(`${name}: 올려 둔 작은 사진을 지우지 못했습니다`);
        }
        failures.push(`${name}: ${toolsErrorText(caught)}`);
      }
    }
    if (state.tab === 'gallery') { renderForm(null); await loadItems(false); }
    if (!candidates.length) {
      setMaintenanceResult('모든 갤러리 사진에 이미 작은 미리보기 사진이 있습니다. 할 일이 없습니다.', 'success');
    } else {
      setMaintenanceResult(`최적화 ${saved}건, 크기 유지 ${skipped}건, 오류 ${failures.length}건. 미리보기 사진 용량을 모두 ${(bytesSaved / 1024 / 1024).toFixed(2)} MB 줄였습니다.${failures.length ? ' ' + failures.join(' / ') : ''}`, failures.length ? 'warn' : 'success');
      toolsToast(`썸네일 최적화를 마쳤습니다. 최적화 ${saved}건, 오류 ${failures.length}건.`, failures.length ? 'warn' : 'success');
    }
  } catch (caught) { setMaintenanceResult(`최적화를 마치지 못했습니다. ${toolsErrorText(caught)}`, 'error'); }
  finally { setSaveBusy(false); updateUnsavedNote(); }
}

$('#history-load').addEventListener('click', () => {
  historyScope = null;
  loadHistory();
});
$('#history-more').addEventListener('click', () => loadHistory(true));
$('#maintenance-scan').addEventListener('click', () => scanMaintenance());
$('#maintenance-more').addEventListener('click', () => scanMaintenance(true));
$('#rsvp-cleanup').addEventListener('click', () => runMaintenance('cleanup-rsvps'));
$('#maintenance-delete').addEventListener('click', () => runMaintenance('delete-uploads'));
$('#gallery-optimize').addEventListener('click', optimizeGallery);
$('#upload-candidates').addEventListener('change', updateCandidateToolbar);

syncStatusFilter();
syncItemHistoryButton();
