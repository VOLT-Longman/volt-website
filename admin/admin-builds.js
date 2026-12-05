/* global $, el, api, state, setSaveBusy, toolsToast, toolsErrorText */

// wave2b:builds — 빌드 모음 관리(운영진 추천 · 숨김). 서버: /api/admin/builds (functions/_shared/shared-builds.js).
// 화면은 el()/createElement 로만 만든다(HTML 문자열을 넣지 않는다). 공개 목록과 같은 규칙: 작성자 이름은 작성자가 표시를 고른 경우에만 있다.

const BUILDS_PURPOSES = { combat: '전투', cargo: '화물', mining: '채광', exploration: '탐사', rescue: '구조', racing: '레이싱', other: '기타' };
let buildsPage = 1;

// 함선 이름: 공개 빌드 모음(js/builds.js shipName)과 같은 자료와 규칙을 쓴다.
// data/loadout/index.json(영어 이름 · 옛 id 별칭) + data/loadout/ko.json(한국어 이름). 못 받으면 내부 id 를 그대로 보여 준다.
let buildShipNames = null;
let buildShipNamesRequest = null;
function loadBuildShipNames() {
  if (buildShipNames) return Promise.resolve(buildShipNames);
  buildShipNamesRequest ??= Promise.all([
    fetch('/data/loadout/index.json', { credentials: 'same-origin' }).then((response) => (response.ok ? response.json() : null)),
    fetch('/data/loadout/ko.json', { credentials: 'same-origin' }).then((response) => (response.ok ? response.json() : null)).catch(() => null)
  ]).then(([index, ko]) => {
    const names = {};
    for (const ship of Array.isArray(index?.ships) ? index.ships : []) names[ship.cls] = { en: ship.name, ko: ko?.ships?.[ship.cls] || '' };
    buildShipNames = { names, aliases: index?.aliases || {} };
    return buildShipNames;
  }).catch(() => {
    buildShipNamesRequest = null;
    return null;
  });
  return buildShipNamesRequest;
}
function buildShipName(id) {
  const cls = buildShipNames?.aliases?.[id] || id;
  const entry = buildShipNames?.names?.[cls];
  if (!entry) return id;
  const english = document.documentElement.lang === 'en';
  return (!english && entry.ko) || entry.en || id;
}

function setBuildsResult(message, tone = '') {
  const node = $('#builds-result');
  node.textContent = message;
  if (tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

function buildRow(item) {
  const row = el('article', 'build-admin-row');
  row.dataset.buildId = item.id;
  const head = el('div', 'build-admin-head');
  if (item.staffPick) head.append(el('span', 'badge badge-info', '운영진 추천'));
  if (item.hidden) head.append(el('span', 'badge badge-danger', '숨김'));
  head.append(el('strong', '', item.title));
  const meta = [BUILDS_PURPOSES[item.purpose] || item.purpose, item.author || '이름 표시 안 함', item.gameBuild ? `게임 빌드 ${item.gameBuild}` : '게임 빌드 기록 없음', `${String(item.createdAt || '').slice(0, 10)} 공개`];
  const shipLine = el('p', 'build-admin-ship');
  const shipLabel = buildShipName(item.ship);
  shipLine.append(el('span', 'build-admin-ship-name', shipLabel));
  if (shipLabel !== item.ship) {
    // 내부 id 는 운영진이 찾아볼 때만 필요하니 작게 덧붙인다.
    shipLine.title = item.ship;
    shipLine.append(el('span', 'build-admin-ship-id', item.ship));
  }
  row.append(head, shipLine, el('p', 'build-admin-meta', meta.join(' · ')));
  if (item.description) row.append(el('p', 'build-admin-desc', item.description));

  const noteLabel = el('label', 'build-admin-note', '추천 메모 (200자까지, 공개 목록에 보입니다)');
  const note = document.createElement('input');
  note.type = 'text';
  note.maxLength = 200;
  note.value = item.pickNote || '';
  noteLabel.append(note);
  const actions = el('div', 'tool-actions');
  const pick = el('button', item.staffPick ? 'quiet' : 'primary', item.staffPick ? '추천 해제' : '운영진 추천으로 고르기');
  pick.type = 'button';
  pick.addEventListener('click', () => updateBuild(item, { staffPick: !item.staffPick, ...(item.staffPick ? {} : { pickNote: note.value }) }, row));
  const saveNote = el('button', 'quiet', '메모 저장');
  saveNote.type = 'button';
  saveNote.hidden = !item.staffPick;
  saveNote.addEventListener('click', () => updateBuild(item, { pickNote: note.value }, row));
  const hide = el('button', item.hidden ? 'quiet' : 'danger', item.hidden ? '다시 보이기' : '숨기기');
  hide.type = 'button';
  hide.addEventListener('click', () => {
    if (!item.hidden && !confirm(`「${item.title}」을(를) 공개 목록에서 숨길까요? 작성자에게는 계속 보이고, 다시 보이게 할 수 있습니다.`)) return;
    updateBuild(item, { hidden: !item.hidden }, row);
  });
  actions.append(pick, saveNote, hide);
  row.append(noteLabel, actions);
  return row;
}

async function updateBuild(item, change, row) {
  if (state.saving || state.pendingUploads) return;
  setSaveBusy(true);
  try {
    const data = await api(`/api/admin/builds/${encodeURIComponent(item.id)}`, { method: 'PUT', body: JSON.stringify(change) });
    if (data.item) row.replaceWith(buildRow(data.item));
    const message = change.hidden === true ? '숨겼습니다.' : change.hidden === false ? '다시 보이게 했습니다.' : change.staffPick === true ? '운영진 추천으로 골랐습니다.' : change.staffPick === false ? '추천을 해제했습니다.' : '추천 메모를 저장했습니다.';
    setBuildsResult(`「${item.title}」 ${message}`, 'success');
    toolsToast(message);
  } catch (caught) {
    setBuildsResult(`바꾸지 못했습니다. ${toolsErrorText(caught)}`, 'error');
  } finally { setSaveBusy(false); }
}

async function loadBuilds(more = false) {
  if (state.saving || state.pendingUploads) return;
  buildsPage = more ? buildsPage + 1 : 1;
  setSaveBusy(true);
  setBuildsResult('빌드 모음을 불러오는 중…', 'busy');
  try {
    const params = new URLSearchParams({ filter: $('#builds-filter').value, page: String(buildsPage) });
    const [data] = await Promise.all([api(`/api/admin/builds?${params}`), loadBuildShipNames()]);
    const list = $('#builds-list');
    if (!more) list.replaceChildren();
    if (data.available === false) {
      setBuildsResult('빌드 모음 테이블이 아직 운영 데이터베이스에 없습니다(0022 마이그레이션 적용 전). 적용한 뒤에 쓸 수 있습니다.', 'warn');
      $('#builds-more').hidden = true;
      return;
    }
    for (const item of data.items || []) list.append(buildRow(item));
    $('#builds-more').hidden = !data.hasMore;
    const total = list.children.length;
    setBuildsResult(total ? `빌드 ${total}개를 불러왔습니다.${data.hasMore ? ' 더 있습니다.' : ''}` : '해당하는 빌드가 없습니다.', total ? '' : 'success');
  } catch (caught) {
    setBuildsResult(`불러오지 못했습니다. ${toolsErrorText(caught)}`, 'error');
  } finally { setSaveBusy(false); }
}

$('#builds-load')?.addEventListener('click', () => loadBuilds());
$('#builds-more')?.addEventListener('click', () => loadBuilds(true));
$('#builds-filter')?.addEventListener('change', () => loadBuilds());
