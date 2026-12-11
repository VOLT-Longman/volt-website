/**
 * VOLT 랜딩(홈 하이라이트) 계층 — 인터랙티브 랜딩 요소를 담당한다.
 *
 * D-①: 최신 공지 티저 렌더(DOM API — innerHTML 미사용) + 동적 수치(함선/멤버).
 * 원칙: 기존 깔끔한 톤 유지 — 절제된 모션, prefers-reduced-motion 존중, transform/opacity만.
 * 로드 순서: schedule.js 다음, main.js 이전.
 */
(function () {
    'use strict';

    // main.js가 주입하는 의존성 (랜딩 리빌은 D-⑧부터 전용 관찰자를 쓴다)
    let getAnnouncements, getShipsCount, getMemberLabel, currentLang, openNotice;

    function init(deps) {
        ({
            getAnnouncements, getShipsCount, getMemberLabel, currentLang, openNotice,
        } = deps || {});
    }

    function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // 공지 KO/EN 필드 선택 (notices.js와 동일 규약 — `${field}En` 우선)
    function noticeField(announcement, field) {
        if (!announcement) return '';
        const en = announcement[`${field}En`];
        return currentLang() === 'en' && en ? en : (announcement[field] || '');
    }

    // 영어 화면인데 영어 제목이 없는 공지는 한국어 제목을 그대로 보여 준다. 그때는 한국어라고 표시해 화면 낭독기가 한국어로 읽게 한다.
    function titleNode(tag, className, item) {
        const node = el(tag, className, noticeField(item, 'title'));
        if (currentLang() === 'en' && !item.titleEn) node.lang = 'ko';
        return node;
    }

    function formatTeaserDate(value) {
        const raw = String(value || '').trim();
        return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10).replace(/-/g, '.') : raw;
    }

    // 날짜 정렬은 포맷에 의존하지 않는다. 저장 포맷은 YYYY-MM-DD로 통일했지만(0012),
    // 점 포맷 과거 행이 섞여도 순서가 뒤집히지 않도록 파싱해서 비교한다(js/notices.js와 동일 규칙).
    function noticeSortTime(value) {
        const time = Date.parse(String(value || '').trim().replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3'));
        return Number.isNaN(time) ? 0 : time;
    }

    function newestFirst(a, b) {
        return (noticeSortTime(b.date) - noticeSortTime(a.date))
            || (noticeSortTime(b.updatedAt) - noticeSortTime(a.updatedAt));
    }

    function noticeLink(item, className) {
        const link = el('a', className);
        link.href = `?notice=${encodeURIComponent(item.id)}#notices`;
        link.dataset.landingNoticeId = item.id;
        return link;
    }

    const HERO_STALE_MS = 45 * 24 * 60 * 60 * 1000;

    // 최신 공지 3건 티저 (고정 공지 우선, 날짜 내림차순)
    function renderNoticeTeaser() {
        const container = document.getElementById('landing-notices-list');
        const source = getAnnouncements();
        const published = Array.isArray(source) ? source.filter(item => item.published !== false) : [];
        // 첫 화면에는 함대 공지만 보여 준다. 사이트 업데이트 기록(태그 시스템·업데이트)은 함대 공지가 하나도 없을 때만 대신 보여 준다.
        const isSiteUpdate = window.VOLT_NOTICES?.isSiteUpdate;
        const fleet = typeof isSiteUpdate === 'function' ? published.filter(item => !isSiteUpdate(item)) : published;
        const announcements = fleet.length ? fleet : published;
        if (!container) return;
        // 다시 그리는 동안 초점이 공지 줄에 있었으면, 그린 뒤 같은 공지의 새 줄로 돌려준다.
        const focusedLink = document.activeElement?.dataset?.landingNoticeId ? document.activeElement : null;
        const focusedId = focusedLink?.dataset.landingNoticeId;
        const focusedClass = focusedLink?.classList.contains('hero-notice-link') ? '.hero-notice-link' : '.landing-notice-row';
        container.replaceChildren();
        const spotlight = document.getElementById('hero-notice');
        const news = document.getElementById('hero-news');
        spotlight?.replaceChildren();
        if (news) news.hidden = announcements.length === 0;
        if (announcements.length === 0) return;
        if (spotlight) {
            // 맨 위 한 줄은 함대 공지가 먼저다. 다만 가장 새 함대 공지가 가장 새 사이트 업데이트보다 45일 넘게 오래됐으면
            // 그 사이트 업데이트를 대신 보여 준다(무슨 글인지 '사이트 업데이트'라고 적는다). 첫 화면이 몇 달 전 날짜로 멈춰 보이지 않게 한다.
            const newestFleet = [...announcements].sort(newestFirst)[0];
            const newestAny = [...published].sort(newestFirst)[0];
            const useSiteUpdate = newestAny !== newestFleet && typeof isSiteUpdate === 'function' && isSiteUpdate(newestAny)
                && noticeSortTime(newestAny.date) - noticeSortTime(newestFleet.date) > HERO_STALE_MS;
            const latest = useSiteUpdate ? newestAny : newestFleet;
            const link = noticeLink(latest, 'hero-notice-link');
            const meta = el('span', 'hero-notice-meta');
            // 함대 공지의 태그는 이 줄에서 숨긴다(css .hero-notice-meta). 대신 들어온 사이트 업데이트만 종류를 보여 준다.
            const kind = useSiteUpdate
                ? el('span', 'hero-notice-kind', window.VOLT_I18N?.t?.('notices.groupSite') || '사이트 업데이트')
                : el('span', '', noticeField(latest, 'tag'));
            meta.append(kind, el('span', '', formatTeaserDate(latest.date)));
            link.append(meta, titleNode('strong', 'hero-notice-title', latest));
            spotlight.append(link);
        }
        const items = [...announcements]
            .sort((a, b) => (Boolean(b.pinned) - Boolean(a.pinned))
                || newestFirst(a, b))
            .slice(0, 3);
        for (const item of items) {
            const row = noticeLink(item, 'landing-notice-row');
            const meta = el('div', 'landing-notice-meta');
            meta.append(el('span', 'landing-notice-tag', noticeField(item, 'tag')));
            meta.append(el('span', 'landing-notice-date', formatTeaserDate(item.date)));
            row.append(meta, titleNode('span', 'landing-notice-title', item));
            container.append(row);
        }
        if (focusedId && !focusedLink.isConnected) {
            const again = [...document.querySelectorAll(focusedClass)].find((node) => node.dataset.landingNoticeId === focusedId);
            again?.focus({ preventScroll: true });
        }
    }

    // 하이라이트 카드의 동적 수치 채움
    function renderCounts() {
        const ships = document.querySelector('[data-landing-count="ships"]');
        if (ships && typeof getShipsCount() === 'number') ships.textContent = String(getShipsCount());
        const members = document.querySelector('[data-landing-count="members"]');
        const memberLabel = getMemberLabel();
        if (members && memberLabel) members.textContent = memberLabel;
    }

    function render() {
        renderNoticeTeaser();
        renderCounts();
    }

    // 히어로 진입 모션 — 스플래시가 걷히는 시점에 main.js가 호출한다.
    function startHeroEntrance() {
        document.getElementById('home')?.classList.add('hero-enter');
        window.VOLT_CINEMATIC?.start?.();
    }

    // ===== 마이크로 인터랙션 (D-③) =====
    const fineMotionOk = () => !prefersReducedMotion() && window.matchMedia('(pointer: fine)').matches;

    // 스탯 카운트업: 뷰포트 진입 시 1회, "1,230+" 같은 콤마/접미사 표기 유지
    function setupCountup() {
        const targets = document.querySelectorAll('[data-countup]');
        if (!targets.length || !('IntersectionObserver' in window)) return;
        const animate = (element) => {
            const raw = element.textContent.trim();
            const match = raw.match(/^([\d,]+)(.*)$/);
            if (!match) return;
            const finalValue = Number(match[1].replace(/,/g, ''));
            const suffix = match[2] || '';
            const useComma = match[1].includes(',');
            if (!Number.isFinite(finalValue) || finalValue <= 0) return;
            if (prefersReducedMotion()) return; // 즉시 최종값 유지
            const start = performance.now();
            const DURATION = 900;
            let lastWritten = raw;
            (function tick(now) {
                // 외부 갱신 감지(예: 라이브 멤버 수) → 카운트업 중단하고 외부 값을 존중한다
                if (element.textContent !== lastWritten) return;
                if (prefersReducedMotion()) { element.textContent = raw; return; }
                const progress = Math.min(1, (now - start) / DURATION);
                const eased = 1 - (1 - progress) ** 3; // easeOutCubic
                const value = Math.round(finalValue * eased);
                lastWritten = (useComma ? value.toLocaleString('en-US') : String(value)) + suffix;
                element.textContent = lastWritten;
                if (progress < 1) window.requestAnimationFrame(tick);
            })(start);
        };
        const seen = new WeakSet();
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting || seen.has(entry.target)) continue;
                seen.add(entry.target);
                observer.unobserve(entry.target);
                animate(entry.target);
            }
        }, { threshold: 0.4 });
        targets.forEach((element) => { observer.observe(element); });
    }

    // 카드 틸트: 커서 위치 따라 미세 기울임(최대 4도). 터치/모션 최소화 환경에선 비활성.
    // 같은 좌표로 스포트라이트 글로우 위치(--spot-*)도 갱신한다 (D-⑦).
    function setupTilt() {
        if (!fineMotionOk()) return;
        document.querySelectorAll('[data-tilt]').forEach((card) => {
            card.addEventListener('pointermove', (event) => {
                if (!fineMotionOk()) { card.style.transform = ''; card.classList.remove('is-tilting'); return; }
                const rect = card.getBoundingClientRect();
                const px = (event.clientX - rect.left) / rect.width;
                const py = (event.clientY - rect.top) / rect.height;
                const rx = (py - 0.5) * -4;
                const ry = (px - 0.5) * 4;
                card.classList.add('is-tilting');
                card.style.transform = `perspective(800px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
                card.style.setProperty('--spot-x', `${(px * 100).toFixed(1)}%`);
                card.style.setProperty('--spot-y', `${(py * 100).toFixed(1)}%`);
            });
            card.addEventListener('pointerleave', () => {
                card.classList.remove('is-tilting');
                card.style.transform = '';
            });
        });
    }

    // 랜딩 리빌 전용 관찰자 (D-⑧): 전역 관찰자는 요소가 1픽셀만 걸쳐도 즉시 리빌해
    // 큰 화면에선 로드 직후 하이라이트가 미리 밝혀진다. 여기서는 요소가 뷰포트 하단
    // 20% 위로 올라와야 리빌 — 스크롤/아래 버튼으로 진입해야 등장 모션이 보인다.
    function setupLandingReveals() {
        const highlights = document.getElementById('home-highlights');
        if (!highlights) return;
        const targets = highlights.querySelectorAll('.reveal:not(.revealed)');
        if (!targets.length) return;
        // 관찰자 미지원 환경은 즉시 전부 표시 (영구 숨김 방지)
        if (!('IntersectionObserver' in window)) {
            targets.forEach((target) => { target.classList.add('revealed'); });
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            entries.filter((entry) => entry.isIntersecting).forEach((entry, index) => {
                if (window.VOLT_MOTION) window.VOLT_MOTION.reveal(entry.target, index);
                else entry.target.classList.add('revealed');
                observer.unobserve(entry.target);
            });
        }, { rootMargin: '0px 0px -20% 0px' });
        targets.forEach((target) => {
            window.VOLT_MOTION?.prepare(target);
            observer.observe(target);
        });
    }

    function setup() {
        document.getElementById('home')?.addEventListener('click', (event) => {
            const link = event.target.closest('[data-landing-notice-id]');
            if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            const notice = getAnnouncements()?.find(item => String(item.id) === link.dataset.landingNoticeId && item.published !== false);
            if (!notice || typeof openNotice !== 'function') return;
            event.preventDefault();
            openNotice(notice);
        });
        setupLandingReveals();
        setupCountup();
        setupTilt();
    }

    window.VOLT_LANDING = {
        init,
        setup,
        render,
        renderNoticeTeaser,
        renderCounts,
        startHeroEntrance,
    };
})();
