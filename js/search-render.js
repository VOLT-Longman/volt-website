// Keep the browser's native editing session (IME, caret, half-typed number) alive when results change.
(() => {
    'use strict';
    // 상세 패널(장비 · 채광 · 제작 · 임무)의 등장 모션(css/motion.css volt-detail-in)은 그 항목을 처음 열 때만 재생한다.
    // 같은 항목을 다시 그릴 때(가격 도착 · 필터 · 언어)는 표시를 달지 않으므로 깜빡이지 않는다.
    const DETAIL = '.gear-detail, .mining-detail, .fab-detail, .missions-detail';
    const shownDetail = new WeakMap(); // 화면(.section) → 지금 열려 있는 상세의 이름
    function markDetail(root) {
        const host = root.closest?.('.section');
        if (!host) return;
        const detail = host.querySelector(DETAIL);
        const key = detail ? `${detail.classList[0]}|${detail.getAttribute('data-ms-detail') || detail.querySelector('h3')?.textContent || ''}` : '';
        if (detail && shownDetail.get(host) !== key) detail.classList.add('is-entering');
        shownDetail.set(host, key);
    }
    window.VOLT_SEARCH_RENDER = (root, html) => {
        if (!root) return;
        render(root, html);
        markDetail(root);
    };
    // Callers supply escaped markup. Keep the native input attached across updates.
    function render(root, html) {
        const field = document.activeElement;
        const editing = root.contains(field) && field?.matches('input[type="search"][id], input[type="number"][id]');
        const sanitizer = window.DOMPurify;
        if (!sanitizer?.isSupported) {
            // Do not parse caller markup without the reviewed sanitizer.
            root.replaceChildren(document.createTextNode('화면을 불러올 수 없습니다. 새로고침해 주세요.'));
            return;
        }
        const fragment = sanitizer.sanitize(html, {
            RETURN_DOM_FRAGMENT: true,
            USE_PROFILES: { html: true, svg: true, svgFilters: true },
            ADD_ATTR: ['target'],
            FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'style', 'meta', 'link', 'base', 'foreignObject'],
            FORBID_ATTR: ['srcdoc']
        });
        if (!editing) { root.replaceChildren(fragment); return; }
        const replacement = fragment.querySelector('#' + CSS.escape(field.id));
        if (!replacement || field.value !== replacement.value) {
            root.replaceChildren(fragment);
            return;
        }
        const path = [];
        let current = field;
        let next = replacement;
        while (current !== root && next !== fragment && current.tagName === next.tagName) {
            path.push([current, next]);
            current = current.parentNode;
            next = next.parentNode;
        }
        if (current !== root || next !== fragment) {
            root.replaceChildren(fragment);
            return;
        }
        // Patch around the focused field. Removing and reinserting that field,
        // even with the same value and caret, cancels a Korean IME session.
        for (const [live, fresh] of path.reverse()) {
            while (live.previousSibling) live.previousSibling.remove();
            while (live.nextSibling) live.nextSibling.remove();
            while (fresh.previousSibling) live.before(fresh.parentNode.firstChild);
            while (fresh.nextSibling) live.after(fresh.parentNode.lastChild);
            for (const attr of [...live.attributes]) {
                if (!fresh.hasAttribute(attr.name)) live.removeAttribute(attr.name);
            }
            for (const attr of fresh.attributes) {
                if (attr.name !== 'value' && live.getAttribute(attr.name) !== attr.value) live.setAttribute(attr.name, attr.value);
            }
        }
    }
})();
