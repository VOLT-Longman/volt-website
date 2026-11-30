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
        observeNewReveals, openModal, showToast;

    function init(deps) {
        ({
            getAnnouncements, escapeHtml, i18nT, currentLang, formatMultilineText,
            observeNewReveals, openModal, showToast,
        } = deps || {});
    }

    const PAGE_SIZE = 4;
    const noticeState = { tag: 'all', query: '', pinnedOnly: false, visibleCount: PAGE_SIZE };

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

    function getNoticeTags() {
        const announcements = getAnnouncements();
        if (!Array.isArray(announcements)) return [];
        return [...new Set(announcements.map((announcement) => announcement.tag).filter(Boolean))];
    }

    function renderNoticeFilters() {
        const container = document.getElementById('notice-filters');
        if (!container) return;
        const buttons = ['all', ...getNoticeTags()].map((tag) => {
            const example = (getAnnouncements() || []).find((item) => item.tag === tag);
            const label = tag === 'all' ? i18nT('notices.filterAll', '전체') : noticeField(example, 'tag');
            const count = (getAnnouncements() || []).filter((item) => tag === 'all' || item.tag === tag).length;
            const active = tag === noticeState.tag ? ' active' : '';
            return `<button class="notice-filter-btn${active}" type="button" data-tag="${escapeHtml(tag)}" aria-pressed="${tag === noticeState.tag}" aria-controls="notices-list"><span class="notice-filter-label">${escapeHtml(label)}</span><span class="notice-filter-count" aria-hidden="true">${count}</span></button>`;
        });
        container.innerHTML = buttons.join('');
    }

    function getFilteredAnnouncements() {
        const announcements = getAnnouncements();
        if (!Array.isArray(announcements)) return [];
        return [...announcements]
            .filter((announcement) => noticeState.tag === 'all' || announcement.tag === noticeState.tag)
            .filter((announcement) => !noticeState.pinnedOnly || Boolean(announcement.pinned))
            .filter((announcement) => {
                const text = ['title', 'content', 'tag', 'titleEn', 'contentEn', 'tagEn']
                    .map((field) => announcement[field] || '').join(' ').normalize('NFKC').toLocaleLowerCase();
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
        const items = getFilteredAnnouncements();
        const visibleItems = items.slice(0, noticeState.visibleCount);
        // 강조(featured)는 최신 고정 공지 1개만. 나머지 고정은 배지만 유지.
        const featuredId = (visibleItems.find((item) => item.pinned) || {}).id || null;
        const results = document.getElementById('notice-results');
        if (results) results.textContent = i18nT('notices.results', '{shown} / {total}개 공지')
            .replace('{shown}', visibleItems.length).replace('{total}', items.length);
        const reset = document.getElementById('notice-reset');
        if (reset) reset.hidden = noticeState.tag === 'all' && !noticeState.query && !noticeState.pinnedOnly;
        container.innerHTML = visibleItems.map((announcement) => `
            <button class="notice-card${announcement.id === featuredId ? ' is-featured' : ''} reveal" type="button" data-notice-id="${escapeHtml(announcement.id)}">
                <div class="notice-meta">
                    ${announcement.pinned ? `<span class="notice-pin">${escapeHtml(i18nT('notices.pinned', '고정'))}</span>` : ''}
                    <span class="notice-tag">${escapeHtml(noticeField(announcement, 'tag'))}</span>
                    <span class="notice-date">${escapeHtml(formatDisplayDate(announcement.date))}</span>
                </div>
                <h3 class="notice-title">${escapeHtml(noticeField(announcement, 'title'))}</h3>
                <p class="notice-content notice-excerpt">${escapeHtml(noticeExcerpt(noticeField(announcement, 'content')))}</p>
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
        const noticeId = new URLSearchParams(window.location.search).get('notice');
        const notice = noticeId ? findAnnouncement(noticeId) : null;
        if (notice && openedQueryNoticeId !== noticeId) {
            openedQueryNoticeId = noticeId;
            openNoticeModal(notice);
        }
    }

    function setupNoticeControls() {
        const filters = document.getElementById('notice-filters');
        const loadMore = document.getElementById('notice-load-more');
        const list = document.getElementById('notices-list');
        if (!filters || !loadMore || !list) return;
        const search = document.getElementById('notice-search');
        const pinned = document.getElementById('notice-pinned-toggle');
        const reset = document.getElementById('notice-reset');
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
            const hadFocus = filters.contains(document.activeElement);
            noticeState.tag = button.getAttribute('data-tag');
            noticeState.visibleCount = PAGE_SIZE;
            renderNoticeFilters();
            renderAnnouncements();
            // 단추 줄을 다시 그리므로 초점을 같은 태그의 새 단추로 돌려준다(문서로 빠지지 않게).
            if (hadFocus) [...filters.querySelectorAll('[data-tag]')].find((node) => node.getAttribute('data-tag') === noticeState.tag)?.focus({ preventScroll: true });
        });
        loadMore.addEventListener('click', () => {
            noticeState.visibleCount += PAGE_SIZE;
            renderAnnouncements();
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

    function renderNoticeArticle(content) {
        const blocks = [];
        let paragraph = [];
        const flush = () => {
            if (paragraph.length) blocks.push(`<p>${formatMultilineText(paragraph.join('\n'))}</p>`);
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

    function openNoticeModal(announcement, refresh = false) {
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
                <article class="notice-reader-article">${renderNoticeArticle(noticeField(announcement, 'content'))}</article>
            </div>`, true, { refresh });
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
        url.hash = 'notices';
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
        onLanguageChange,
        copyNoticeLink,
    };
})();
