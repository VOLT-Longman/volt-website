/**
 * VOLT 공지 UI 계층 — main.js에서 분리.
 *
 * 공지 필터 칩/카드 목록/더보기/상세 모달/링크 복사 렌더와 컨트롤을 담당한다.
 * 데이터 접근(getAnnouncements)과 공용 유틸은 main.js에서 init(deps)로 주입한다.
 * 로드 순서: navigation.js 다음, main.js 이전.
 */
(function () {
    'use strict';

    // main.js가 주입하는 의존성 (이름 동일 → 이동 코드 무수정)
    let getAnnouncements, escapeHtml, i18nT, currentLang, formatMultilineText,
        observeNewReveals, openModal, showToast, closeModal, showSection, isConfirmed, dropNoticeQuery, loadNoticeBodies;

    function init(deps) {
        ({
            getAnnouncements, escapeHtml, i18nT, currentLang, formatMultilineText,
            observeNewReveals, openModal, showToast, closeModal, showSection, isConfirmed, dropNoticeQuery, loadNoticeBodies,
        } = deps || {});
        restoreNoticeState();
        syncGroupFromHash();
    }

    const PAGE_SIZE = 10;
    const noticeState = { group: 'fleet', groupChosen: false, tag: 'all', query: '', pinnedOnly: false, visibleCount: PAGE_SIZE };

    // 공지는 두 묶음으로 나눠 보여 준다: 함대 공지 / 사이트 업데이트.
    // 태그가 '시스템'·'업데이트'(영어로 적었으면 System · Update)인 글이 사이트 업데이트이고, 나머지는 모두 함대 공지다.
    const GROUPS = ['fleet', 'site'];
    const SITE_UPDATE_TAGS = new Set(['시스템', '업데이트', 'system', 'update', 'updates', 'site update', 'site updates']);
    const isSiteUpdate = (notice) => SITE_UPDATE_TAGS.has(String(notice?.tag || notice?.tagEn || '').trim().normalize('NFKC').toLocaleLowerCase());
    const groupOf = (notice) => (isSiteUpdate(notice) ? 'site' : 'fleet');
    const inGroup = (group) => (getAnnouncements() || []).filter((item) => groupOf(item) === group);
    // 탭을 직접 고르지 않았는데 함대 공지가 하나도 없으면 사이트 업데이트를 보여 준다(첫 화면이 비지 않게).
    const groupNow = () => (noticeState.group === 'fleet' && !noticeState.groupChosen && !inGroup('fleet').length && inGroup('site').length
        ? 'site' : noticeState.group);
    const groupItems = () => inGroup(groupNow());

    // 탭은 주소에 적는다: #notices (함대 공지) · #notices?tab=site (사이트 업데이트). 다른 화면의 #화면?값 형식과 같다.
    const groupHash = (group) => (group === 'site' ? '#notices?tab=site' : '#notices');
    function syncGroupFromHash() {
        const match = window.location.hash.match(/^#notices(?:\?(.*))?$/);
        if (!match) return false;
        const tab = new URLSearchParams(match[1] || '').get('tab');
        const before = groupNow();
        noticeState.groupChosen = GROUPS.includes(tab);
        noticeState.group = tab === 'site' ? 'site' : 'fleet';
        return groupNow() !== before;
    }
    // 열어 둔 공지도 주소에 적는다: #notices?notice=<번호> (사이트 업데이트 글은 &tab=site). 함선 상세(#ships?ship=)와 같은 방식이다.
    // 그 주소는 새로고침해도 같은 공지를 열고, 뒤로 · 앞으로 가기로 닫히고 다시 열리며, 주소창에서 그대로 복사해 보낼 수 있다.
    // 예전 링크(?notice=<번호>#notices)로 들어온 경우는 그 주소를 그대로 두고 해시에는 적지 않는다.
    let openNoticeId = '';
    const noticeHashParams = () => {
        const match = window.location.hash.match(/^#notices(?:\?(.*))?$/);
        return match ? new URLSearchParams(match[1] || '') : null;
    };
    const noticeIdInHash = () => noticeHashParams()?.get('notice') || '';
    function writeGroupHash() {
        if (!noticeHashParams()) return; // 공지 화면의 주소가 아니면 건드리지 않는다
        const open = openNoticeId ? findAnnouncement(openNoticeId) : null;
        const hash = open
            ? `#notices?${new URLSearchParams({ notice: openNoticeId, ...(groupOf(open) === 'site' ? { tab: 'site' } : {}) })}`
            : groupHash(noticeState.group);
        if (window.location.hash === hash) return;
        try {
            history.replaceState(history.state, '', window.location.pathname + window.location.search + hash);
        } catch (_error) { /* 주소를 못 고쳐도 탭은 바뀐다 */ }
    }
    function setGroup(group) {
        if (!GROUPS.includes(group)) return;
        const changed = group !== groupNow();
        noticeState.group = group;
        noticeState.groupChosen = true;
        if (changed) {
            noticeState.tag = 'all';
            noticeState.visibleCount = PAGE_SIZE;
        }
        writeGroupHash();
        renderNoticeFilters();
        renderAnnouncements();
    }
    function renderNoticeGroups() {
        const active = groupNow();
        for (const group of GROUPS) {
            const tab = document.getElementById(`notice-tab-${group}`);
            if (!tab) continue;
            tab.classList.toggle('is-active', group === active);
            tab.setAttribute('aria-selected', String(group === active));
            tab.tabIndex = group === active ? 0 : -1;
            const count = tab.querySelector('.notice-group-count');
            if (count) count.textContent = String(inGroup(group).length);
        }
        document.getElementById('notices-list')?.setAttribute('aria-labelledby', `notice-tab-${active}`);
    }

    // 검색어·태그·고정 보기는 탭 안에서 기억한다: 새로고침하거나 다른 화면에 다녀와도 그대로다.
    const STATE_KEY = 'volt-notice-filter';
    function restoreNoticeState() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null');
            if (!saved) return;
            if (typeof saved.tag === 'string') noticeState.tag = saved.tag;
            if (typeof saved.query === 'string') noticeState.query = saved.query.slice(0, 200);
            noticeState.pinnedOnly = saved.pinnedOnly === true;
        } catch (_error) { /* 저장소를 못 써도 공지는 보인다 */ }
    }
    function saveNoticeState() {
        try {
            const { tag, query, pinnedOnly } = noticeState;
            if (tag === 'all' && !query && !pinnedOnly) sessionStorage.removeItem(STATE_KEY);
            else sessionStorage.setItem(STATE_KEY, JSON.stringify({ tag, query, pinnedOnly }));
        } catch (_error) { /* 저장소를 못 써도 공지는 보인다 */ }
    }

    // 공지 CMS 다국어: EN 모드이고 `${field}En` 값이 있으면 사용, 없으면 KO fallback.
    function noticeField(announcement, field) {
        if (!announcement) return '';
        const en = announcement[`${field}En`];
        return currentLang() === 'en' && en ? en : (announcement[field] || '');
    }

    // 목록 카드용 미리보기. 본문은 '■ 내용' 같은 소제목과 구분선으로 시작하는 경우가 많아
    // 앞부분을 그대로 자르면 "■ 내용…"만 보인다. 소제목·구분선·빈 줄을 건너뛰고
    // 실제 문장을 이어 붙여 보여준다(줄 수 제한은 CSS line-clamp가 담당).
    const EXCERPT_MAX_LENGTH = 220;
    function noticeExcerpt(content) {
        const lines = String(content || '').split(/\r?\n/).map((line) => line.trim()).filter((line) => (
            line && !/^[■□◆◇●○▶▷※#]/u.test(line) && !/^[\s⸻─━—–=_*·.-]+$/u.test(line)
        ));
        const text = lines.join(' ').replace(/\s+/g, ' ');
        return text.length > EXCERPT_MAX_LENGTH ? `${text.slice(0, EXCERPT_MAX_LENGTH).trimEnd()}…` : text;
    }
    // 본문이 아직 없는 가벼운 목록(홈에서 받은 ?fields=summary)에는 서버가 같은 규칙으로 만든 미리보기(excerpt · excerptEn)가 들어 있다.
    // 그것을 그대로 쓰면 본문이 든 목록이 도착해도 카드의 글과 높이가 바뀌지 않는다(functions/api/notices.js).
    function cardExcerpt(announcement) {
        if (typeof announcement?.content === 'string') return noticeExcerpt(noticeField(announcement, 'content'));
        const en = announcement?.excerptEn;
        return currentLang() === 'en' && typeof en === 'string' ? en : String(announcement?.excerpt || '');
    }

    function getNoticeTags() {
        return [...new Set(groupItems().map((announcement) => announcement.tag).filter(Boolean))];
    }

    function renderNoticeFilters() {
        const container = document.getElementById('notice-filters');
        if (!container) return;
        // 고정 공지가 하나도 없으면 '고정 공지만' 단추는 숨긴다: 누르면 언제나 빈 화면이기 때문이다.
        const pinned = document.getElementById('notice-pinned-toggle');
        if (pinned) {
            pinned.hidden = !hasPinnedNotice();
            pinned.setAttribute('aria-pressed', String(pinnedOnlyNow()));
        }
        renderNoticeGroups();
        // 태그 단추는 지금 탭에 있는 공지의 태그만 보여 준다. 태그가 한 가지뿐이면 고를 것이 없으므로 줄을 숨긴다.
        const tags = getNoticeTags();
        container.hidden = tags.length < 2;
        const buttons = ['all', ...tags].map((tag) => {
            const example = groupItems().find((item) => item.tag === tag);
            const label = tag === 'all' ? i18nT('notices.filterAll', '전체') : noticeField(example, 'tag');
            const count = groupItems().filter((item) => tag === 'all' || item.tag === tag).length;
            const active = tag === tagNow() ? ' active' : '';
            return `<button class="notice-filter-btn${active}" type="button" data-tag="${escapeHtml(tag)}" aria-pressed="${tag === tagNow()}" aria-controls="notices-list"><span class="notice-filter-label">${escapeHtml(label)}</span><span class="notice-filter-count" aria-hidden="true">${count}</span></button>`;
        });
        // 단추 줄을 통째로 다시 그리므로(누를 때 · 공지 목록이 늦게 도착할 때 · 언어를 바꿀 때) 초점이 줄 안에 있었으면
        // 같은 태그의 새 단추로 돌려준다. 그 태그가 없어졌으면 '전체'로 간다(문서로 빠지지 않게).
        const focusedTag = container.contains(document.activeElement) ? document.activeElement.closest('[data-tag]')?.getAttribute('data-tag') : null;
        container.innerHTML = buttons.join('');
        if (focusedTag !== null && focusedTag !== undefined) {
            const chips = [...container.querySelectorAll('[data-tag]')];
            (chips.find((node) => node.getAttribute('data-tag') === focusedTag) || chips[0])?.focus({ preventScroll: true });
        }
    }

    // 기억해 둔 태그·고정 보기는 지금 목록에 해당 공지가 있을 때만 쓴다(없으면 전체를 보여 준다).
    const hasPinnedNotice = () => groupItems().some((item) => item.pinned);
    const pinnedOnlyNow = () => noticeState.pinnedOnly && hasPinnedNotice();
    const tagNow = () => (getNoticeTags().includes(noticeState.tag) ? noticeState.tag : 'all');

    function getFilteredAnnouncements() {
        return groupItems()
            .filter((announcement) => tagNow() === 'all' || announcement.tag === tagNow())
            .filter((announcement) => !pinnedOnlyNow() || Boolean(announcement.pinned))
            .filter((announcement) => {
                // 화면에 보이는 날짜(2026.11.20)로도 찾을 수 있게 날짜를 함께 넣는다.
                const text = [...['title', 'content', 'tag', 'titleEn', 'contentEn', 'tagEn'].map((field) => announcement[field] || ''),
                    formatDisplayDate(announcement.date), String(announcement.date || '')]
                    .join(' ').normalize('NFKC').toLocaleLowerCase();
                const words = noticeState.query.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/);
                return words.every((word) => text.includes(word));
            })
            .sort(compareAnnouncements);
    }

    function compareAnnouncements(left, right) {
        if (Boolean(left.pinned) !== Boolean(right.pinned)) return left.pinned ? -1 : 1;
        const leftTime = getDateSortTime(left.date);
        const rightTime = getDateSortTime(right.date);
        if (leftTime !== rightTime) return rightTime - leftTime;
        return String(right.date || '').localeCompare(String(left.date || ''));
    }

    function getDateSortTime(value) {
        const raw = String(value || '').trim().replace(/\./g, '-');
        const time = Date.parse(raw);
        return Number.isNaN(time) ? 0 : time;
    }

    function formatDisplayDate(value) {
        const raw = String(value || '').trim();
        if (!raw) return '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.replace(/-/g, '.');
        const time = Date.parse(raw);
        if (!Number.isNaN(time) && raw.includes('T')) {
            return new Date(time).toLocaleDateString('ko-KR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).replace(/\.\s/g, '.').replace(/\.$/, '');
        }
        return raw;
    }

    function renderAnnouncements() {
        const container = document.getElementById('notices-list');
        const loadMore = document.getElementById('notice-load-more');
        if (!container || !loadMore) return;
        saveNoticeState();
        const items = getFilteredAnnouncements();
        const visibleItems = items.slice(0, noticeState.visibleCount);
        // 강조(featured)는 최신 고정 공지 1개만. 나머지 고정은 배지만 유지.
        const featuredId = (visibleItems.find((item) => item.pinned) || {}).id || null;
        const results = document.getElementById('notice-results');
        if (results) results.textContent = i18nT('notices.results', '{shown} / {total}개 공지')
            .replace('{shown}', visibleItems.length).replace('{total}', items.length);
        const reset = document.getElementById('notice-reset');
        if (reset) reset.hidden = tagNow() === 'all' && !noticeState.query && !pinnedOnlyNow();
        container.innerHTML = visibleItems.map((announcement) => `
            <button class="notice-card${announcement.id === featuredId ? ' is-featured' : ''} reveal" type="button" data-notice-id="${escapeHtml(announcement.id)}">
                <div class="notice-meta">
                    ${announcement.pinned ? `<span class="notice-pin">${escapeHtml(i18nT('notices.pinned', '고정'))}</span>` : ''}
                    <span class="notice-tag">${escapeHtml(noticeField(announcement, 'tag'))}</span>
                    <span class="notice-date">${escapeHtml(formatDisplayDate(announcement.date))}</span>
                </div>
                <h3 class="notice-title">${escapeHtml(noticeField(announcement, 'title'))}</h3>
                <p class="notice-content notice-excerpt">${escapeHtml(cardExcerpt(announcement))}</p>
                <span class="notice-more" aria-hidden="true">${escapeHtml(i18nT('notices.readMore', '자세히 보기 →'))}</span>
            </button>`).join('') || `<div class="notice-empty"><span class="notice-empty-mark" aria-hidden="true">↗</span>
                <h3>${escapeHtml(i18nT('notices.emptyTitle', '표시할 공지가 없습니다.'))}</h3>
                <p>${escapeHtml(i18nT('notices.emptyHint', '다른 검색어를 입력하거나 필터를 초기화해 보세요.'))}</p></div>`;
        loadMore.hidden = visibleItems.length >= items.length;
        loadMore.textContent = i18nT('notices.loadMore', '더 보기 ({count}개 남음)')
            .replace('{count}', items.length - visibleItems.length);
        observeNewReveals(container);
    }

    let openedQueryNoticeId = null;
    function openNoticeFromQuery() {
        // 공지 화면이 열릴 때마다(메뉴 · 주소 · 뒤로 가기) 불린다: 주소의 탭 값부터 맞춘다.
        if (syncGroupFromHash()) {
            noticeState.tag = 'all';
            noticeState.visibleCount = PAGE_SIZE;
            renderNoticeFilters();
            renderAnnouncements();
        }
        // 주소의 #notices?notice=<번호>: 그 공지를 연다(새로고침 · 앞으로 가기 · 받은 주소). 이미 열려 있으면 그대로 둔다.
        const hashId = noticeIdInHash();
        if (hashId) {
            const linked = findAnnouncement(hashId);
            if (linked && !readerOpenFor(hashId)) {
                setGroup(groupOf(linked));
                openNoticeModal(linked);
            } else if (!linked && isConfirmed?.()) {
                openNoticeId = '';
                writeGroupHash();
                showToast(i18nT('notices.missing', '삭제되었거나 없는 공지입니다.'));
            }
            return;
        }
        const noticeId = new URLSearchParams(window.location.search).get('notice');
        if (!noticeId) return;
        const notice = findAnnouncement(noticeId);
        if (notice && openedQueryNoticeId !== noticeId) {
            openedQueryNoticeId = noticeId;
            // 공유받은 공지가 들어 있는 탭을 연다: 창을 닫으면 그 공지가 목록에 보인다.
            if (window.location.hash.startsWith('#notices')) setGroup(groupOf(notice));
            openNoticeModal(notice);
        } else if (!notice && isConfirmed?.()) {
            // 서버에서 받은 공지 목록에 없는 번호다(지워졌거나 잘못된 링크). 주소를 정리하고 알린다.
            dropNoticeQuery?.();
            showToast(i18nT('notices.missing', '삭제되었거나 없는 공지입니다.'));
        }
    }

    function setupNoticeControls() {
        const filters = document.getElementById('notice-filters');
        const loadMore = document.getElementById('notice-load-more');
        const list = document.getElementById('notices-list');
        if (!filters || !loadMore || !list) return;
        const groups = document.getElementById('notice-groups');
        if (groups) {
            groups.addEventListener('click', (event) => {
                const tab = event.target.closest('[data-group]');
                if (tab) setGroup(tab.getAttribute('data-group'));
            });
            // 탭 줄: 화살표 · Home · End 로 옮긴다(탭 하나만 Tab 순서에 든다).
            groups.addEventListener('keydown', (event) => {
                const at = GROUPS.indexOf(event.target.closest?.('[data-group]')?.getAttribute('data-group'));
                const next = { ArrowRight: (at + 1) % GROUPS.length, ArrowLeft: (at + GROUPS.length - 1) % GROUPS.length, Home: 0, End: GROUPS.length - 1 }[event.key];
                if (at < 0 || next === undefined) return;
                event.preventDefault();
                setGroup(GROUPS[next]);
                document.getElementById(`notice-tab-${GROUPS[next]}`)?.focus();
            });
        }
        const search = document.getElementById('notice-search');
        const pinned = document.getElementById('notice-pinned-toggle');
        const reset = document.getElementById('notice-reset');
        if (search) search.value = noticeState.query;
        // 한글 조합 중(자모만 있는 상태)에는 목록을 다시 거르지 않는다: "표시할 공지가 없습니다"가 깜빡이지 않게.
        // 조합이 끝나면(compositionend) 그 값으로 거른다. js/gear.js 와 같은 방식이다.
        let composing = false;
        const applySearch = () => {
            noticeState.query = search.value;
            noticeState.visibleCount = PAGE_SIZE;
            renderAnnouncements();
        };
        if (search) {
            search.addEventListener('compositionstart', () => { composing = true; });
            search.addEventListener('compositionend', () => { composing = false; applySearch(); });
            search.addEventListener('input', (event) => { if (!composing && !event.isComposing) applySearch(); });
        }
        if (pinned) pinned.addEventListener('click', () => {
            noticeState.pinnedOnly = !noticeState.pinnedOnly;
            pinned.setAttribute('aria-pressed', String(noticeState.pinnedOnly));
            noticeState.visibleCount = PAGE_SIZE;
            renderAnnouncements();
        });
        if (reset) reset.addEventListener('click', () => {
            noticeState.tag = 'all';
            noticeState.query = '';
            noticeState.pinnedOnly = false;
            noticeState.visibleCount = PAGE_SIZE;
            if (search) search.value = '';
            if (pinned) pinned.setAttribute('aria-pressed', 'false');
            renderNoticeFilters();
            renderAnnouncements();
            if (search) search.focus();
        });
        filters.addEventListener('click', (event) => {
            const button = event.target.closest('[data-tag]');
            if (!button) return;
            noticeState.tag = button.getAttribute('data-tag');
            noticeState.visibleCount = PAGE_SIZE;
            renderNoticeFilters();
            renderAnnouncements();
        });
        loadMore.addEventListener('click', () => {
            noticeState.visibleCount += PAGE_SIZE;
            renderAnnouncements();
        });
        // 공지 본문 안의 화면 링크: 창을 닫고 그 화면으로 간다.
        document.addEventListener('click', (event) => {
            const link = event.target.closest?.('[data-notice-section]');
            if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            closeModal();
            showSection(link.getAttribute('data-notice-section'));
        });
        list.addEventListener('click', (event) => {
            const card = event.target.closest('[data-notice-id]');
            if (!card) return;
            const notice = findAnnouncement(card.getAttribute('data-notice-id'));
            if (notice) openNoticeModal(notice);
        });
    }

    function findAnnouncement(id) {
        return (getAnnouncements() || []).find((announcement) => announcement.id === id);
    }

    // 공지 본문 안의 사이트 화면 링크.
    //  · "[무역 경로](#routes)" 처럼 적으면 그 화면으로 가는 링크가 된다(사이트 안 화면만).
    //  · "2. 무역 경로"처럼 번호가 붙은 작은 제목이 메뉴의 화면 이름과 같으면 그 화면으로 가는 링크를 붙인다.
    const sectionExists = (id) => Boolean(document.getElementById(id)?.classList.contains('section'));
    const sectionLink = (id, label) => `<a class="notice-section-link" href="#${escapeHtml(id)}" data-notice-section="${escapeHtml(id)}">${label}</a>`;
    function sectionByLabel(label) {
        const wanted = label.trim().normalize('NFKC').toLocaleLowerCase();
        const link = [...document.querySelectorAll('.nav-links a[data-section]')]
            .find((node) => node.textContent.trim().normalize('NFKC').toLocaleLowerCase() === wanted);
        const id = link?.getAttribute('data-section');
        return id && sectionExists(id) ? id : null;
    }
    function formatNoticeText(text) {
        return formatMultilineText(text).replace(/\[([^\]<>]+)\]\(#([a-z0-9-]+)\)/g,
            (whole, label, id) => (sectionExists(id) ? sectionLink(id, label) : whole));
    }
    function formatNoticeParagraph(lines) {
        // 번호 줄이 이어지는 묶음("1. … / 2. … / 3. …")은 목록이다: 첫 줄만 제목처럼 굵게 만들지 않는다.
        const isList = lines.slice(1).some((line) => /^\d+\.\s/.test(line.trim()));
        const step = lines.length > 1 && !isList ? lines[0].trim().match(/^(\d+)\.\s+(\S.{0,38})$/) : null;
        if (!step) return `<p>${formatNoticeText(lines.join('\n'))}</p>`;
        const id = sectionByLabel(step[2]);
        const open = id ? ` ${sectionLink(id, escapeHtml(i18nT('notices.openSection', '이 화면 열기 →')))}` : '';
        return `<p><strong class="notice-step">${escapeHtml(lines[0].trim())}</strong>${open}<br>${formatNoticeText(lines.slice(1).join('\n'))}</p>`;
    }

    function renderNoticeArticle(content) {
        const blocks = [];
        let paragraph = [];
        const flush = () => {
            if (paragraph.length) blocks.push(formatNoticeParagraph(paragraph));
            paragraph = [];
        };
        for (const line of String(content || '').replace(/\r\n?/g, '\n').split('\n')) {
            const trimmed = line.trim();
            if (!trimmed || /^⸻+$/.test(trimmed)) {
                flush();
                if (trimmed) blocks.push('<hr>');
            } else if (/^■\s*\S/.test(trimmed)) {
                flush();
                blocks.push(`<h3>${escapeHtml(trimmed.replace(/^■\s*/, ''))}</h3>`);
            } else paragraph.push(line);
        }
        flush();
        return blocks.join('');
    }

    // 홈은 본문을 뺀 가벼운 목록만 받는다(main.js loadNoticeBodies). 그 목록의 공지에는 content 값이 아예 없다.
    const hasBody = (announcement) => typeof announcement?.content === 'string';
    const readerOpenFor = (id) => document.querySelector('#global-modal.active [data-notice-reader-id]')?.dataset.noticeReaderId === String(id);
    const bodyFailed = new Set(); // 본문을 받지 못한 공지 번호: 창을 다시 그릴 때 같은 안내를 유지한다

    function openNoticeModal(announcement, refresh = false) {
        // 본문이 아직 없으면 제목부터 보여 주고 본문을 받아 채운다. 받지 못하면 그렇게 알린다(빈 본문으로 두지 않는다).
        const waiting = !hasBody(announcement);
        if (!refresh) bodyFailed.delete(announcement.id); // 새로 열 때마다 한 번 더 받아 본다
        const failed = waiting && (bodyFailed.has(announcement.id) || typeof loadNoticeBodies !== 'function');
        if (waiting && !failed) {
            const id = announcement.id;
            Promise.resolve().then(() => loadNoticeBodies()).catch(() => {}).then(() => {
                const loaded = findAnnouncement(id);
                if (!hasBody(loaded)) bodyFailed.add(id);
                else bodyFailed.delete(id);
                if (readerOpenFor(id)) openNoticeModal(loaded || announcement, true);
            });
        }
        const article = waiting
            ? `<p class="notice-body-status" role="status">${escapeHtml(failed
                ? i18nT('notices.bodyFailed', '본문을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.')
                : i18nT('notices.bodyLoading', '본문을 불러오는 중입니다…'))}</p>`
            : renderNoticeArticle(noticeField(announcement, 'content'));
        openModal(`<div class="modal-header notice-reader-header" data-notice-reader-id="${escapeHtml(announcement.id)}">
                <div>
                    <div class="reader-eyebrow">VOLT · ${escapeHtml(noticeField(announcement, 'tag'))}</div>
                    ${announcement.pinned ? `<span class="notice-pin">${escapeHtml(i18nT('notices.pinned', '고정'))}</span>` : ''}
                    <h2 class="modal-title">${escapeHtml(noticeField(announcement, 'title'))}</h2>
                </div>
                <button class="modal-close" type="button" aria-label="${escapeHtml(i18nT('notices.modalClose', '모달 닫기'))}">×</button>
            </div>
            <div class="modal-body notice-modal-body notice-reader-layout">
                <aside class="notice-reader-sidebar">
                  <div class="notice-meta">
                    <span class="notice-tag">${escapeHtml(noticeField(announcement, 'tag'))}</span>
                    <span class="notice-date">${escapeHtml(formatDisplayDate(announcement.date))}</span>
                  </div>
                <button class="btn btn-secondary notice-copy-link" type="button" data-copy-notice-id="${escapeHtml(announcement.id)}">${escapeHtml(i18nT('notices.copyLink', '공지 링크 복사'))}</button>
                </aside>
                <article class="notice-reader-article">${article}</article>
            </div>`, true, { refresh });
        // 공지 화면에서 열었으면 창이 쌓은 뒤로 가기 칸의 주소에 이 공지를 적는다(아래 칸의 목록 주소는 그대로).
        if (!refresh) {
            const inSection = Boolean(noticeHashParams()) && !new URLSearchParams(window.location.search).has('notice');
            openNoticeId = inSection ? String(announcement.id) : '';
            if (openNoticeId) writeGroupHash();
        }
    }

    // 공지 창이 닫혔다(main.js closeModal 이 알려 준다): 주소에서 공지를 지운다.
    // keepAddress: 닫기 단추 · Esc 로 닫아 기록을 한 칸 물러나는 중이다 — 지금 칸의 notice= 는 남겨 두어 브라우저 '앞으로'가
    // 같은 공지를 다시 열게 하고, 물러난 뒤의 주소는 main.js 가 syncNoticeAddress 로 맞춘다.
    function onNoticeModalClosed(keepAddress = false) {
        if (!openNoticeId) return;
        openNoticeId = '';
        if (keepAddress) return;
        writeGroupHash();
        // 뒤로 가기로 닫힐 때는 겹침 창 처리가 끝난 뒤의 주소에도 한 번 더 적는다(js/ships.js 의 함선 상세와 같다).
        window.setTimeout(() => { if (!openNoticeId) writeGroupHash(); }, 0);
    }

    function onLanguageChange() {
        const reader = document.querySelector('#global-modal.active [data-notice-reader-id]');
        if (!reader) return;
        const announcement = findAnnouncement(reader.dataset.noticeReaderId);
        if (announcement) openNoticeModal(announcement, true);
    }

    async function copyNoticeLink(id) {
        const url = new URL(window.location.href);
        url.searchParams.set('notice', id);
        url.hash = groupHash(groupOf(findAnnouncement(id))).slice(1);
        try {
            await navigator.clipboard.writeText(url.toString());
            showToast(i18nT('notices.copyOk', '공지 링크를 복사했습니다.'));
        } catch (_error) {
            showToast(i18nT('notices.copyFail', '공지 링크 복사에 실패했습니다.'));
        }
    }

    window.VOLT_NOTICES = {
        init,
        renderNoticeFilters,
        renderAnnouncements,
        setupNoticeControls,
        openNoticeFromQuery,
        findAnnouncement,
        openNoticeModal,
        onNoticeModalClosed,
        noticeInAddress: () => Boolean(openNoticeId) && noticeIdInHash() === openNoticeId,
        syncNoticeAddress: () => { if (!openNoticeId) writeGroupHash(); },
        onLanguageChange,
        copyNoticeLink,
        isSiteUpdate,
    };
})();
