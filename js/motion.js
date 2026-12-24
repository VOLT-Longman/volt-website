/** VOLT motion: optional enhancement; final content never depends on animation. */
(function () {
    'use strict';
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const running = new Set();
    const snapshots = new WeakMap();
    const toggledByUser = new WeakSet();
    const ease = 'cubic-bezier(.22, 1, .36, 1)';

    function animate(element, frames, options = {}) {
        if (!element || !element.isConnected || preference.matches || document.hidden || !element.animate) return;
        const animation = element.animate(frames, { duration: 240, easing: ease, ...options });
        running.add(animation);
        const clean = () => running.delete(animation);
        animation.addEventListener('finish', clean, { once: true });
        animation.addEventListener('cancel', clean, { once: true });
    }
    function stop() { for (const animation of running) animation.cancel(); running.clear(); }
    preference.addEventListener('change', () => { if (preference.matches) stop(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', stop);

    // 스크롤하지 않고 보는 화면(전체 화면 캡처 · 미리보기 도구)에서도 본문이 비어 보이지 않게 한다.
    // 등장을 기다리는 요소(.motion-ready, 아직 화면 아래)는 잠깐 조작이 없으면 그냥 보여 준다(.motion-rest).
    // 스크롤을 시작하면 아직 화면 아래에 있는 것만 다시 숨겨 두므로, 올라올 때의 등장 모션은 그대로 나온다.
    // 이미 눈에 보이던 요소는 다시 숨기지 않는다(깜빡임 방지, css/motion.css .motion-rest).
    const REST_DELAY = 1500;
    let restTimer = 0;
    let resting = false;
    function rest() {
        restTimer = 0;
        for (const element of document.querySelectorAll('.reveal.motion-ready:not(.revealed)')) {
            if (!element.getClientRects().length) continue; // 숨은 화면의 요소는 어차피 보이지 않는다
            element.classList.replace('motion-ready', 'motion-rest');
            resting = true;
        }
    }
    function scheduleRest() {
        window.clearTimeout(restTimer);
        restTimer = window.setTimeout(rest, REST_DELAY);
    }
    function rearm() {
        if (resting) {
            resting = false;
            for (const element of document.querySelectorAll('.reveal.motion-rest:not(.revealed)')) {
                if (element.getBoundingClientRect().top >= window.innerHeight) element.classList.replace('motion-rest', 'motion-ready');
            }
        }
        scheduleRest();
    }
    window.addEventListener('scroll', rearm, { passive: true });
    // 화면을 바꾸면(메뉴 · 주소) 새로 보이게 된 요소도 같은 기준으로 다시 잰다.
    for (const type of ['click', 'hashchange', 'popstate']) window.addEventListener(type, scheduleRest, { passive: true, capture: true });

    // 이 스크립트가 돌기 전에 이미 화면 안에 그려져 있던 등장 요소(첫 화면의 정적 HTML).
    // 나중에 켜지는 화면이나 새로 그린 목록은 아직 그려진 적이 없으므로 여기에 들지 않고, 전처럼 등장 모션을 쓴다.
    const inView = (element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0;
    };
    const paintedEarly = new WeakSet();
    for (const element of document.querySelectorAll('.reveal')) if (inView(element)) paintedEarly.add(element);

    function prepare(element) {
        // 스크립트보다 먼저 화면에 그려져 있던 요소는 숨기지 않는다(보였다가 사라지는 깜빡임 방지).
        // .motion-rest 는 '등장 모션 없이 그대로 보인다'는 뜻이라, 감시자가 나중에 .revealed 를 붙여도 다시 움직이지 않는다.
        // 그 뒤 스크롤로 화면 아래로 내려가면 rearm() 이 다른 요소와 같은 기준으로 다시 숨겨 둔다.
        if (paintedEarly.has(element) && inView(element)) {
            element.classList.add('motion-rest');
            resting = true;
        } else {
            element.classList.add('motion-ready');
        }
        if (!restTimer) scheduleRest();
    }
    function reveal(element, index = 0) {
        element.style.setProperty('--motion-delay', `${Math.min(index, 4) * 60}ms`);
        element.classList.add('revealed');
    }
    // A component may rebuild its DOM while typing. Animate logical changes only,
    // not every render. Never tween live numeric values through invented numbers.
    function update(scope, { view = '', dialog = '', panel = '', identity = '', browsing = false } = {}) {
        const previous = snapshots.get(scope);
        const values = new Map();
        const equipment = new Map();
        const metrics = [...scope.querySelectorAll('.loadout-kpi')];
        const slots = [...scope.querySelectorAll('[data-loadout-slot]')];
        for (const metric of metrics) values.set(metric.querySelector('span')?.textContent, metric.querySelector('strong')?.textContent);
        for (const slot of slots) equipment.set(slot.dataset.loadoutSlot, `${slot.querySelector('.loadout-item-name')?.textContent}|${slot.classList.contains('is-off')}`);
        snapshots.set(scope, { view, dialog, panel, identity, browsing, values, equipment });
        // Release animations attached to DOM replaced by a redraw immediately.
        for (const animation of running) if (!animation.effect?.target?.isConnected) animation.cancel();
        if (browsing && !previous?.browsing) {
            // Only the first visible cards enter; a search/filter redraw is immediate.
            [...scope.querySelectorAll('.loadout-shipcard')].slice(0, 8).forEach((card, index) => {
                animate(card, [{ translate: '0 8px' }, { translate: '0 0' }],
                    { duration: 260, delay: index * 16, fill: 'backwards' });
            });
        }
        if (dialog && previous?.dialog !== dialog) {
            const touchLayout = window.matchMedia('(max-width: 720px)').matches;
            animate(scope.querySelector('.loadout-picker'), [
                { opacity: 0, translate: touchLayout ? '0 64px' : '56px 0' },
                { opacity: 1, translate: '0 0' }
            ], { duration: 560 });
        } else if (panel && previous?.panel !== panel) {
            animate(scope.querySelector('.loadout-detail-content'), [{ opacity: 0, translate: '0 18px' }, { opacity: 1, translate: '0 0' }], { duration: 400 });
        }
        if (previous && view !== previous.view && !dialog) {
            animate(scope.querySelector('.loadout-slots'), [{ opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }], { duration: 460 });
        }
        if (identity && previous?.identity !== identity) {
            animate(scope.querySelector('.loadout-shiphead'), [{ opacity: 0, translate: '0 28px' }, { opacity: 1, translate: '0 0' }], { duration: 650 });
            metrics.forEach((metric, index) => {
                animate(metric, [{ opacity: 0, translate: '0 16px' }, { opacity: 1, translate: '0 0' }], { duration: 520, delay: index * 45, fill: 'backwards' });
            });
        }
        if (!previous || previous.identity !== identity) return;
        for (const metric of metrics) {
            const label = metric.querySelector('span')?.textContent;
            if (previous.values.has(label) && previous.values.get(label) !== values.get(label)) {
                animate(metric, [{ backgroundColor: 'rgba(232, 72, 47, .28)' }, { backgroundColor: 'transparent' }], { duration: 1000 });
                // Transform only: preserve warning/benefit colors and exact numeric values.
                animate(metric.querySelector('strong'), [{ scale: '1.12', translate: '0 -4px' }, { scale: '1', translate: '0 0' }], { duration: 700 });
            }
        }
        for (const slot of slots) {
            const key = slot.dataset.loadoutSlot;
            if (previous.equipment.has(key) && previous.equipment.get(key) !== equipment.get(key)) {
                animate(slot, [
                    { backgroundColor: 'rgba(232, 72, 47, .24)', boxShadow: 'inset 4px 0 0 #e8482f' },
                    { backgroundColor: 'transparent', boxShadow: 'inset 0 0 0 transparent' }
                ], { duration: 1100 });
                animate(slot.querySelector('.loadout-item-name'), [{ opacity: .25, translate: '12px 0' }, { opacity: 1, translate: '0 0' }], { duration: 520 });
            }
        }
    }
    // Native details keep their instant semantic state; opening content gets a
    // brief fade. No delayed clicks, height measurements or focus changes.
    document.addEventListener('click', (event) => {
        const summary = event.target instanceof Element ? event.target.closest('summary') : null;
        if (summary?.parentElement instanceof HTMLDetailsElement) toggledByUser.add(summary.parentElement);
    }, true);
    document.addEventListener('toggle', (event) => {
        const details = event.target;
        // Inserting an already-open details also emits toggle. Only an explicit
        // summary activation should animate, never a loadout search/redraw.
        if (!(details instanceof HTMLDetailsElement) || !toggledByUser.has(details)) return;
        toggledByUser.delete(details);
        if (!details.open || details.closest('.loadout-detail')) return;
        [...details.children].filter((child) => child.tagName !== 'SUMMARY').slice(0, 8).forEach((child) => {
            animate(child, [{ opacity: 0, translate: '0 -12px' }, { opacity: 1, translate: '0 0' }], { duration: 360 });
        });
    }, true);
    window.VOLT_MOTION = { prepare, reveal, update };
})();
