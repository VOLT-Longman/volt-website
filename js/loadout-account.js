/**
 * wave2a:account-save — 로드아웃 계정 저장(멤버 전용).
 *
 * 브라우저 저장(volt-loadout-v1)은 그대로 두고, 로그인한 멤버에게만 계정 저장 목록을 더한다.
 * - 서버: /api/me/loadouts (functions/_shared/member-loadouts.js)
 * - 서버 테이블이 아직 없으면(운영 D1 미적용) 아무것도 표시하지 않고 브라우저 저장만 쓴다.
 * - 브라우저 사본은 어떤 경우에도 자동으로 지우지 않는다.
 * loadout.js가 attach(bridge)로 화면 상태와 그리기 함수를 넘겨준다. 로드 순서: loadout-account.js → loadout.js.
 */
(function () {
    'use strict';

    const API = '/api/me/loadouts';
    const IMPORT_FLAG_KEY = 'volt-loadout-account-import-v1';
    const IMPORT_CHUNK = 10;
    const TIMEOUT_MS = 20000;
    let bridge = null;
    const state = { view: '', status: 'idle', account: '', limit: 50, items: [], busy: false, editing: '', confirmDelete: '' };
    // wave2b:builds — 빌드 모음에 공개(/api/builds). open: '' | 'current' | 계정 로드아웃 id. 입력 값은 다시 그려도 남도록 여기에 둔다.
    const BUILDS_API = '/api/builds';
    const PURPOSES = ['combat', 'cargo', 'mining', 'exploration', 'rescue', 'racing', 'other'];
    const pub = { status: 'idle', count: 0, limit: 20, open: '', title: '', purpose: 'combat', description: '', showName: false };

    const TEXT = {
        ko: {
            section: '계정 저장',
            guestNote: '로그인하면 저장한 로드아웃을 계정에 보관해 다른 기기에서도 불러올 수 있습니다. 지금은 이 브라우저에만 저장됩니다.',
            nonMember: '계정 저장은 VOLT 디스코드에 가입해 커뮤니티 멤버 역할을 받은 계정에서 사용할 수 있습니다. 지금은 이 브라우저에만 저장됩니다.',
            title: '계정에 저장한 로드아웃', count: '{count} / {limit}개',
            hint: '로그인한 계정에 보관되어 다른 기기에서도 불러올 수 있습니다. 이름은 위의 이름 칸을 함께 사용합니다.',
            save: '현재 구성을 계정에 저장', saved: '계정에 저장했습니다.', updated: '계정에 있던 같은 이름의 로드아웃을 현재 구성으로 바꿨습니다.',
            empty: '계정에 저장한 로드아웃이 없습니다.', loading: '계정 로드아웃 확인 중…',
            loadFail: '계정 로드아웃을 불러오지 못했습니다. 브라우저 저장은 그대로 사용할 수 있습니다.', retry: '다시 시도',
            rename: '이름 변경', renameLabel: '새 이름', renameSave: '저장', cancel: '취소', renamed: '이름을 바꿨습니다.',
            nameTaken: '같은 함선에 같은 이름의 로드아웃이 이미 있습니다.', nameEmpty: '이름을 입력해 주세요.',
            remove: '삭제', removeAsk: '계정에서 삭제합니다: {name}', removeConfirm: '삭제 확인', removed: '계정에서 삭제했습니다. 브라우저 저장본에는 영향이 없습니다.',
            importBtn: '이 브라우저의 로드아웃 {count}개를 계정으로 가져오기', importing: '가져오는 중…',
            importNote: '가져와도 이 브라우저의 저장본은 지우지 않습니다. 계정에 같은 함선·같은 이름이 있으면 계정 쪽을 유지합니다.',
            importDone: '가져오기 완료: 새로 저장 {imported}개 · 이미 있음 {duplicates}개', importInvalid: ' · 형식 오류로 제외 {invalid}개', importOver: ' · 저장 한도 초과 {overLimit}개',
            limit: '계정에는 로드아웃을 {limit}개까지 저장할 수 있습니다. 사용하지 않는 항목을 삭제한 뒤 다시 저장해 주세요.',
            unavailable: '계정 저장을 아직 사용할 수 없습니다. 브라우저 저장은 그대로 사용할 수 있습니다.',
            authLost: '로그인 상태를 확인할 수 없습니다. 다시 로그인한 뒤 시도해 주세요.',
            tooMany: '요청이 많습니다. 잠시 뒤 다시 시도해 주세요.', tooLarge: '구성 내용이 너무 커서 계정에 저장할 수 없습니다.',
            failed: '계정에 반영하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', changed: '{count}곳 변경', openLabel: '{name} 불러오기',
            // wave2b:builds — 빌드 모음에 공개
            pubTitle: '빌드 모음에 공개', pubCount: '공개한 빌드 {count} / {limit}개',
            pubHint: '공개한 구성은 누구나 빌드 모음에서 볼 수 있습니다. 공개한 빌드는 빌드 모음에서 언제든 삭제할 수 있습니다.', pubGallery: '빌드 모음 보기',
            pubCurrent: '현재 구성을 빌드 모음에 공개', pubRow: '공개', pubRowLabel: '{name} 빌드 모음에 공개',
            pubFromCurrent: '공개할 구성: 지금 화면의 구성', pubFromSaved: '공개할 구성: 계정에 저장한 「{name}」',
            pubName: '제목', pubPurpose: '목적', pubDesc: '설명 (선택, 300자까지)', pubShowName: 'Discord 이름 표시 (로그인한 커뮤니티 멤버에게만 보입니다)',
            pubSubmit: '공개', pubBusy: '공개하는 중…', pubDone: '빌드 모음에 공개했습니다.', pubTitleEmpty: '제목을 입력해 주세요.',
            pubLimit: '빌드 모음에는 한 사람이 {limit}개까지 공개할 수 있습니다. 빌드 모음에서 쓰지 않는 빌드를 삭제한 뒤 다시 공개해 주세요.',
            pubUnavailable: '빌드 모음을 아직 사용할 수 없습니다.', pubInvalid: '입력한 내용을 확인해 주세요. 제목은 60자, 설명은 300자까지입니다.',
            purpose_combat: '전투', purpose_cargo: '화물', purpose_mining: '채광', purpose_exploration: '탐사', purpose_rescue: '구조', purpose_racing: '레이싱', purpose_other: '기타',
        },
        en: {
            section: 'Account storage',
            guestNote: 'Log in to keep saved loadouts in your account and open them on other devices. For now they are stored in this browser only.',
            nonMember: 'Account saving is available to accounts that joined the VOLT Discord and have the community member role. For now loadouts are stored in this browser only.',
            title: 'Loadouts saved to your account', count: '{count} of {limit}',
            hint: 'Kept in your account so you can open them on other devices. Uses the name field above.',
            save: 'Save current setup to account', saved: 'Saved to your account.', updated: 'Replaced the account loadout with the same name with the current setup.',
            empty: 'No loadouts saved to your account yet.', loading: 'Checking account loadouts…',
            loadFail: 'Could not load account loadouts. Browser saving still works.', retry: 'Retry',
            rename: 'Rename', renameLabel: 'New name', renameSave: 'Save', cancel: 'Cancel', renamed: 'Renamed.',
            nameTaken: 'This ship already has a loadout with that name.', nameEmpty: 'Enter a name.',
            remove: 'Delete', removeAsk: 'Delete from account: {name}', removeConfirm: 'Confirm delete', removed: 'Deleted from your account. Browser copies are not affected.',
            importBtn: 'Import {count} browser loadouts to account', importing: 'Importing…',
            importNote: 'Browser copies are kept. If your account already has the same ship and name, the account copy is kept.',
            importDone: 'Import finished: {imported} saved · {duplicates} already there', importInvalid: ' · {invalid} skipped (invalid)', importOver: ' · {overLimit} over the limit',
            limit: 'An account can hold up to {limit} loadouts. Delete ones you no longer use and try again.',
            unavailable: 'Account saving is not available yet. Browser saving still works.',
            authLost: 'Could not confirm your login. Log in again and retry.',
            tooMany: 'Too many requests. Try again shortly.', tooLarge: 'This setup is too large to save to your account.',
            failed: 'Could not update your account. Try again shortly.', changed: '{count} changed', openLabel: 'Open {name}',
            // wave2b:builds — share to the build gallery
            pubTitle: 'Share to the build gallery', pubCount: '{count} of {limit} shared',
            pubHint: 'Anyone can see a shared setup in the build gallery. You can delete your shared builds there at any time.', pubGallery: 'Open the build gallery',
            pubCurrent: 'Share the current setup', pubRow: 'Share', pubRowLabel: 'Share {name} to the build gallery',
            pubFromCurrent: 'Setup to share: the one on screen now', pubFromSaved: 'Setup to share: "{name}" saved to your account',
            pubName: 'Title', pubPurpose: 'Purpose', pubDesc: 'Description (optional, up to 300 characters)', pubShowName: 'Show my Discord name (visible to logged-in community members only)',
            pubSubmit: 'Share', pubBusy: 'Sharing…', pubDone: 'Shared to the build gallery.', pubTitleEmpty: 'Enter a title.',
            pubLimit: 'Each member can share up to {limit} builds. Delete builds you no longer need in the build gallery and try again.',
            pubUnavailable: 'The build gallery is not available yet.', pubInvalid: 'Check what you entered. Titles can be 60 characters and descriptions 300.',
            purpose_combat: 'Combat', purpose_cargo: 'Cargo', purpose_mining: 'Mining', purpose_exploration: 'Exploration', purpose_rescue: 'Rescue', purpose_racing: 'Racing', purpose_other: 'Other',
        },
    };
    const lang = () => (bridge?.lang?.() === 'en' ? 'en' : 'ko');
    const text = (key, vars) => String(TEXT[lang()][key] ?? TEXT.ko[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => (vars && Object.hasOwn(vars, name) ? String(vars[name]) : ''));
    const esc = (value) => (bridge?.esc ? bridge.esc(value) : String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
    const toast = (message) => bridge?.toast?.(message);
    const redraw = (focus) => {
        bridge?.redraw?.();
        if (focus) document.querySelector(focus)?.focus({ preventScroll: true });
    };

    // 서버 requireCommunityMember와 같은 기준: 로그인했고 함대 Discord 커뮤니티 멤버 역할이 있어야 한다. 확인 전이면 아무것도 그리지 않는다.
    function authView() {
        const auth = window.VOLT_APP?.getAuth?.();
        if (!auth || auth.status !== 'ready') return 'unknown';
        if (!auth.loggedIn) return 'guest';
        return auth.communityMember === true ? 'member' : 'nonmember';
    }
    function syncAuth() {
        const view = authView();
        if (view === state.view) return false;
        Object.assign(state, { view, status: 'idle', account: '', items: [], busy: false, editing: '', confirmDelete: '' });
        Object.assign(pub, { status: 'idle', count: 0, open: '', title: '', description: '', showName: false }); // wave2b:builds
        return true;
    }

    async function call(path, { method = 'GET', body } = {}) {
        const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TIMEOUT_MS) : undefined;
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        const response = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store', headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
        let data = null;
        try { data = await response.json(); } catch (_error) { /* 본문 없는 응답 */ }
        return { ok: response.ok, status: response.status, data };
    }

    function acceptList(data) {
        // 서버가 명시적으로 available:true라고 답할 때만 계정 목록을 연다(테이블 미적용·예상 밖 응답은 브라우저 저장만).
        if (data?.available !== true) { state.status = 'unavailable'; state.items = []; return; }
        state.status = 'ready';
        state.account = String(data?.account || '');
        state.limit = Number(data?.limit) || 50;
        state.items = Array.isArray(data?.items) ? data.items : [];
    }

    async function loadList() {
        state.status = 'loading';
        const view = state.view;
        try {
            const result = await call(API);
            if (view !== state.view) return;
            if (result.ok) acceptList(result.data);
            else if (result.status === 401 || result.status === 403) state.status = 'unavailable';
            else state.status = 'error';
        } catch (error) {
            console.warn('Account loadouts load failed', error);
            if (view !== state.view) return;
            state.status = 'error';
        }
        redraw();
    }

    // 실패 응답을 안내 문구로 바꾼다. 테이블이 아직 없으면 계정 목록을 조용히 숨긴다.
    function explainFailure(result) {
        const code = result.data?.code;
        if (code === 'account_loadouts_unavailable') { state.status = 'unavailable'; return text('unavailable'); }
        if (code === 'limit') return text('limit', { limit: result.data?.limit || state.limit });
        if (code === 'name_taken') return text('nameTaken');
        if (result.status === 401 || result.status === 403) return text('authLost');
        if (result.status === 429) return text('tooMany');
        if (result.status === 413) return text('tooLarge');
        return text('failed');
    }

    async function run(task) {
        if (state.busy) return;
        state.busy = true; redraw();
        // 작업은 끝난 뒤 초점을 둘 요소의 선택자를 돌려준다. 처리 중 표시를 풀면서 한 번만 다시 그린다.
        let focus = '';
        try { focus = (await task()) || ''; }
        catch (error) { console.warn('Account loadouts request failed', error); toast(text('failed')); }
        finally { state.busy = false; redraw(focus); }
    }

    function sortItems() { state.items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))); }

    function saveCurrent() {
        const snapshot = bridge?.snapshot?.();
        if (!snapshot) return;
        const name = ((bridge.nameInput?.()?.value || '').trim() || bridge.defaultName?.() || snapshot.ship).slice(0, 40);
        return run(async () => {
            const result = await call(API, { method: 'POST', body: { name, ...snapshot } });
            if (!result.ok || !result.data?.item) { toast(explainFailure(result)); return '[data-loadout-acct-save]'; }
            const item = result.data.item;
            state.items = [item, ...state.items.filter((entry) => entry.id !== item.id)];
            sortItems();
            toast(text(result.data.created ? 'saved' : 'updated'));
            return '[data-loadout-acct-save]';
        });
    }

    function rename(id) {
        const input = document.getElementById('loadout-acct-rename-input');
        const name = (input?.value || '').trim();
        if (!name) { toast(text('nameEmpty')); input?.focus(); return; }
        return run(async () => {
            const result = await call(`${API}/${encodeURIComponent(id)}`, { method: 'PUT', body: { name: name.slice(0, 40) } });
            if (!result.ok || !result.data?.item) { toast(explainFailure(result)); return '#loadout-acct-rename-input'; }
            state.items = state.items.map((entry) => (entry.id === id ? result.data.item : entry));
            sortItems();
            state.editing = '';
            toast(text('renamed'));
            return `[data-loadout-acct-rename="${CSS.escape(id)}"]`;
        });
    }

    function remove(id) {
        return run(async () => {
            const result = await call(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (!result.ok && result.status !== 404) { toast(explainFailure(result)); return '[data-loadout-acct-delete-confirm]'; }
            state.items = state.items.filter((entry) => entry.id !== id);
            state.confirmDelete = '';
            toast(text('removed'));
            return '[data-loadout-acct-save]';
        });
    }

    function importFlags() {
        try { const flags = JSON.parse(localStorage.getItem(IMPORT_FLAG_KEY) || '{}'); return flags && typeof flags === 'object' && !Array.isArray(flags) ? flags : {}; } catch (_error) { return {}; }
    }
    function markImported() {
        try { localStorage.setItem(IMPORT_FLAG_KEY, JSON.stringify({ ...importFlags(), [state.account]: Date.now() })); } catch (_error) { /* 표시만 다시 보일 뿐 데이터에는 영향 없음 */ }
    }

    // 한 번만 쓰는 가져오기. 브라우저 사본은 읽기만 하고 지우지 않는다.
    function importLocal() {
        const builds = (bridge?.localBuilds?.() || []).filter((build) => build && typeof build === 'object');
        if (!builds.length) return;
        return run(async () => {
            const totals = { imported: 0, duplicates: 0, invalid: 0, overLimit: 0 };
            for (let start = 0; start < builds.length; start += IMPORT_CHUNK) {
                const items = builds.slice(start, start + IMPORT_CHUNK).map((build) => ({ name: build.name, ship: build.ship, overrides: build.overrides || {}, off: build.off || {}, operation: build.operation || {} }));
                const result = await call(`${API}/import`, { method: 'POST', body: { items } });
                if (!result.ok) { toast(explainFailure(result)); return '[data-loadout-acct-save]'; }
                for (const key of Object.keys(totals)) totals[key] += Number(result.data?.[key]) || 0;
                acceptList(result.data);
            }
            markImported();
            toast(text('importDone', totals) + (totals.invalid ? text('importInvalid', totals) : '') + (totals.overLimit ? text('importOver', totals) : ''));
            return '[data-loadout-acct-save]';
        });
    }

    // ── wave2b:builds — 빌드 모음에 공개 ─────────────────────────────────
    // 처음 그릴 때 내 공개 수를 한 번 묻는다. 서버 테이블이 아직 없으면(available:false) 아무것도 그리지 않는다.
    async function loadPub() {
        pub.status = 'loading';
        const view = state.view;
        try {
            const result = await call(`${BUILDS_API}?mine=1`);
            if (view !== state.view) return;
            if (result.ok && result.data?.available === true) Object.assign(pub, { status: 'ready', count: Number(result.data.count) || 0, limit: Number(result.data.limit) || 20 });
            else pub.status = 'unavailable';
        } catch (error) {
            console.warn('Build gallery check failed', error);
            if (view !== state.view) return;
            pub.status = 'unavailable';
        }
        redraw();
    }
    function openPub(source) {
        const saved = source === 'current' ? null : state.items.find((entry) => entry.id === source);
        if (source !== 'current' && !saved) return;
        const snapshot = bridge?.snapshot?.();
        pub.open = source;
        pub.title = (saved?.name || (bridge?.nameInput?.()?.value || '').trim() || bridge?.defaultName?.() || snapshot?.ship || '').slice(0, 60);
        redraw('#loadout-pub-title');
    }
    function publish() {
        const title = pub.title.trim();
        if (!title) { toast(text('pubTitleEmpty')); document.getElementById('loadout-pub-title')?.focus(); return; }
        const source = pub.open;
        const base = { title: title.slice(0, 60), purpose: PURPOSES.includes(pub.purpose) ? pub.purpose : 'other', description: pub.description.trim().slice(0, 300), showName: pub.showName === true, gameBuild: bridge?.gameBuild?.() || undefined };
        let body;
        if (source === 'current') {
            const snapshot = bridge?.snapshot?.();
            if (!snapshot) return;
            body = { ...base, ...snapshot };
        } else body = { ...base, fromLoadout: source };
        return run(async () => {
            const result = await call(BUILDS_API, { method: 'POST', body });
            if (!result.ok || !result.data?.item) {
                const code = result.data?.code;
                if (code === 'shared_builds_unavailable') { pub.status = 'unavailable'; toast(text('pubUnavailable')); return '[data-loadout-acct-save]'; }
                toast(code === 'limit' ? text('pubLimit', { limit: result.data?.limit || pub.limit }) : result.status === 422 ? text('pubInvalid') : explainFailure(result));
                return '[data-loadout-pub-submit]';
            }
            Object.assign(pub, { count: pub.count + 1, open: '', title: '', description: '' });
            toast(text('pubDone'));
            return '[data-loadout-pub-open="current"]';
        });
    }
    function pubHtml() {
        if (state.view !== 'member') return '';
        if (pub.status === 'idle') loadPub();
        if (pub.status !== 'ready') return '';
        const disabled = state.busy ? ' disabled' : '';
        const head = `<div class="loadout-viewhead"><h4>${esc(text('pubTitle'))}</h4><span class="loadout-meta">${esc(text('pubCount', { count: pub.count, limit: pub.limit }))}</span></div>
            <p class="loadout-note">${esc(text('pubHint'))} <a class="loadout-link" href="#builds" data-section="builds">${esc(text('pubGallery'))}</a></p>`;
        if (!pub.open) return `<section class="loadout-publish" aria-label="${esc(text('pubTitle'))}" data-loadout-publish>${head}<button type="button" class="btn btn-secondary" data-loadout-pub-open="current"${disabled}>${esc(text('pubCurrent'))}</button></section>`;
        const saved = pub.open === 'current' ? null : state.items.find((entry) => entry.id === pub.open);
        const options = PURPOSES.map((key) => `<option value="${key}"${pub.purpose === key ? ' selected' : ''}>${esc(text(`purpose_${key}`))}</option>`).join('');
        return `<section class="loadout-publish" aria-label="${esc(text('pubTitle'))}" data-loadout-publish>${head}
            <div class="loadout-publish-form">
                <p class="loadout-note">${esc(saved ? text('pubFromSaved', { name: saved.name }) : text('pubFromCurrent'))}</p>
                <label><span>${esc(text('pubName'))}</span><input type="text" id="loadout-pub-title" maxlength="60" value="${esc(pub.title)}"></label>
                <label><span>${esc(text('pubPurpose'))}</span><select id="loadout-pub-purpose">${options}</select></label>
                <label><span>${esc(text('pubDesc'))}</span><textarea id="loadout-pub-desc" maxlength="300" rows="3">${esc(pub.description)}</textarea></label>
                <label class="loadout-publish-check"><input type="checkbox" id="loadout-pub-name"${pub.showName ? ' checked' : ''}><span>${esc(text('pubShowName'))}</span></label>
                <div class="loadout-buildsave"><button type="button" class="btn btn-primary" data-loadout-pub-submit${disabled}>${esc(state.busy ? text('pubBusy') : text('pubSubmit'))}</button><button type="button" class="loadout-link" data-loadout-pub-cancel>${esc(text('cancel'))}</button></div>
            </div></section>`;
    }
    // 다시 그려도 입력 값이 남도록 고칠 때마다 담아 둔다.
    function rememberPubInput(target) {
        if (target.id === 'loadout-pub-title') pub.title = target.value;
        else if (target.id === 'loadout-pub-desc') pub.description = target.value;
        else if (target.id === 'loadout-pub-purpose') pub.purpose = target.value;
        else if (target.id === 'loadout-pub-name') pub.showName = target.checked === true;
    }
    document.addEventListener('input', (event) => rememberPubInput(event.target));
    document.addEventListener('change', (event) => rememberPubInput(event.target));
    // ── /wave2b:builds ───────────────────────────────────────────────────

    function drawRow(item) {
        const changed = Object.keys(item.payload?.overrides || {}).length;
        const label = bridge?.shipLabel?.(item.ship) || item.ship;
        const disabled = state.busy ? ' disabled' : '';
        if (state.editing === item.id) {
            return `<li class="loadout-account-edit"><input type="text" id="loadout-acct-rename-input" maxlength="40" value="${esc(item.name)}" aria-label="${esc(text('renameLabel'))}"><button type="button" class="btn btn-secondary" data-loadout-acct-rename-save="${esc(item.id)}"${disabled}>${esc(text('renameSave'))}</button><button type="button" class="loadout-link" data-loadout-acct-cancel>${esc(text('cancel'))}</button></li>`;
        }
        if (state.confirmDelete === item.id) {
            return `<li class="loadout-account-edit"><span>${esc(text('removeAsk', { name: item.name }))}</span><button type="button" class="btn btn-secondary" data-loadout-acct-delete-confirm="${esc(item.id)}"${disabled}>${esc(text('removeConfirm'))}</button><button type="button" class="loadout-link" data-loadout-acct-cancel>${esc(text('cancel'))}</button></li>`;
        }
        return `<li><button type="button" class="loadout-buildload" data-loadout-acct-load="${esc(item.id)}" aria-label="${esc(text('openLabel', { name: item.name }))}"><strong>${esc(item.name)}</strong><span class="loadout-meta">${esc(label)} · ${esc(text('changed', { count: changed }))}</span></button><button type="button" class="loadout-link" data-loadout-acct-rename="${esc(item.id)}"${disabled}>${esc(text('rename'))}</button><button type="button" class="loadout-link" data-loadout-acct-delete="${esc(item.id)}"${disabled}>${esc(text('remove'))}</button>${pub.status === 'ready' ? `<button type="button" class="loadout-link" data-loadout-pub-open="${esc(item.id)}" aria-label="${esc(text('pubRowLabel', { name: item.name }))}"${disabled}>${esc(text('pubRow'))}</button>` : ''}</li>`; // wave2b:builds — 공개
    }

    // 저장·불러오기 패널 아래에 붙는 HTML. loadout.js의 drawBuilds가 부른다.
    function html() {
        syncAuth();
        if (state.view === 'guest') return `<p class="loadout-note loadout-account-note" data-loadout-account="guest">${esc(text('guestNote'))}</p>`;
        if (state.view === 'nonmember') return `<p class="loadout-note loadout-account-note" data-loadout-account="nonmember">${esc(text('nonMember'))}</p>`;
        if (state.view !== 'member') return '';
        if (state.status === 'idle') { loadList(); }
        if (state.status === 'idle' || state.status === 'loading') return `<p class="loadout-note loadout-account-note" role="status" data-loadout-account="loading">${esc(text('loading'))}</p>`;
        if (state.status === 'unavailable') return pubHtml(); // wave2b:builds — 계정 저장이 없어도 지금 구성은 공개할 수 있다
        if (state.status === 'error') return `<p class="loadout-note loadout-account-note" data-loadout-account="error">${esc(text('loadFail'))} <button type="button" class="loadout-link" data-loadout-acct-retry>${esc(text('retry'))}</button></p>${pubHtml()}`;
        const disabled = state.busy ? ' disabled' : '';
        const local = bridge?.localBuilds?.() || [];
        const imported = Boolean(importFlags()[state.account]);
        const importBlock = local.length && !imported
            ? `<div class="loadout-account-import"><button type="button" class="btn btn-secondary" data-loadout-acct-import${disabled}>${esc(state.busy ? text('importing') : text('importBtn', { count: local.length }))}</button><p class="loadout-note">${esc(text('importNote'))}</p></div>`
            : '';
        return `<section class="loadout-account" aria-label="${esc(text('section'))}" data-loadout-account="member">
            <div class="loadout-viewhead"><h4>${esc(text('title'))}</h4><span class="loadout-meta">${esc(text('count', { count: state.items.length, limit: state.limit }))}</span></div>
            <p class="loadout-note">${esc(text('hint'))}</p>
            <div class="loadout-buildsave"><button type="button" class="btn btn-primary" data-loadout-acct-save${disabled}>${esc(text('save'))}</button></div>
            ${state.items.length ? `<ul class="loadout-buildlist">${state.items.map(drawRow).join('')}</ul>` : `<p class="loadout-note">${esc(text('empty'))}</p>`}
            ${importBlock}
        </section>${pubHtml()}`; // wave2b:builds
    }

    // loadout.js의 클릭 처리에서 먼저 부른다. 이 모듈의 단추면 true를 돌려준다.
    function handleClick(target) {
        const id = (name) => target.getAttribute(name);
        if (target.hasAttribute('data-loadout-acct-save')) { saveCurrent(); return true; }
        if (target.hasAttribute('data-loadout-acct-retry')) { loadList(); redraw(); return true; }
        if (target.hasAttribute('data-loadout-acct-import')) { importLocal(); return true; }
        if (target.hasAttribute('data-loadout-acct-cancel')) { state.editing = ''; state.confirmDelete = ''; redraw('[data-loadout-acct-save]'); return true; }
        if (id('data-loadout-acct-rename') !== null) { state.editing = id('data-loadout-acct-rename'); state.confirmDelete = ''; redraw('#loadout-acct-rename-input'); return true; }
        if (id('data-loadout-acct-rename-save') !== null) { rename(id('data-loadout-acct-rename-save')); return true; }
        if (id('data-loadout-acct-delete') !== null) { state.confirmDelete = id('data-loadout-acct-delete'); state.editing = ''; redraw('[data-loadout-acct-delete-confirm]'); return true; }
        if (id('data-loadout-acct-delete-confirm') !== null) { remove(id('data-loadout-acct-delete-confirm')); return true; }
        // wave2b:builds — 빌드 모음에 공개
        if (id('data-loadout-pub-open') !== null) { openPub(id('data-loadout-pub-open')); return true; }
        if (target.hasAttribute('data-loadout-pub-submit')) { publish(); return true; }
        if (target.hasAttribute('data-loadout-pub-cancel')) { pub.open = ''; redraw('[data-loadout-pub-open="current"]'); return true; }
        if (id('data-loadout-acct-load') !== null) {
            const item = state.items.find((entry) => entry.id === id('data-loadout-acct-load'));
            if (item) bridge?.open?.({ ship: item.ship, overrides: item.payload?.overrides || {}, off: item.payload?.off || {}, operation: item.payload?.operation });
            return true;
        }
        return false;
    }

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing || event.target?.id !== 'loadout-acct-rename-input') return;
        event.preventDefault();
        if (state.editing) rename(state.editing);
    });

    window.VOLT_LOADOUT_ACCOUNT = {
        attach(value) { bridge = value; },
        html,
        handleClick,
        // 로그인 상태가 바뀌었으면 true(다시 그려야 함).
        authChanged: () => syncAuth(),
    };
})();
