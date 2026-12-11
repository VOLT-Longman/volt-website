// VOLT AI 화면 (응답 계약 v2, docs/volt-ai.md).
// - 모델·키에 직접 닿지 않는다: 모든 요청은 /api/ai/chat 하나로만 간다.
// - 답은 서버가 만든 블록(사실·표·비교·순서·목록·안내·바로가기)이고, 여기서는 그리기만 한다.
//   숫자·출처·자료 날짜를 화면에서 만들어 내지 않는다.
// - 대화는 저장하지 않는다. 이어 묻기에 쓰는 상태 값(state)은 메모리에만 두고 새 대화에서 버린다.
// - 그리기는 전부 DOM API와 textContent로만 한다 (innerHTML 없음).
// - 이 파일은 AI 화면을 처음 열 때 받는다(js/helper-common.js 의 TABS.ai). index.html 에 script 태그를 두지 않는다.
(function () {
    'use strict';

    const MAX_INPUT = 500;
    const MAX_HISTORY = 3;
    const REQUEST_TIMEOUT_MS = 45000;
    const INPUT_MAX_HEIGHT = 132; // css .volt-ai-input 의 max-height 와 같은 값
    const CONTEXT_KEY = 'volt-ai-selected-context';
    const TOPICS = ['trade', 'missions', 'mining', 'crafting', 'ships', 'gear', 'places', 'fleet'];
    const EXAMPLES_PER_TOPIC = 3;
    const GUEST_TOPICS = 4;
    const HASH_PATTERN = /^#[a-z][a-z0-9-]{0,30}(?:\?[^\s#]{0,600})?$/;
    const SHIP_ID_PATTERN = /^[a-z0-9_-]{1,100}$/;

    // phase: loading | ready | off | loggedOut | nonMember | offline
    const state = {
        phase: 'loading', assisted: false, sending: false,
        history: [], token: null, turns: 0,
        context: null, contextLabel: '', contextVersion: 0,
        abort: null, // 보내는 중인 요청을 끊는 손잡이 (선택이 바뀌면 끊는다)
        returnArmed: false, returnScroll: null
    };

    const english = () => window.VOLT_I18N?.getLang() === 'en';
    const locale = () => english() ? 'en-US' : 'ko-KR';
    function t(key, values) {
        let text = window.VOLT_I18N?.t(key) ?? key;
        if (values) for (const name of Object.keys(values)) text = text.split(`{${name}}`).join(String(values[name]));
        return text;
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }
    function button(className, text, onClick) {
        const node = el('button', className, text);
        node.type = 'button';
        if (onClick) node.addEventListener('click', onClick);
        return node;
    }
    const byId = (id) => document.getElementById(id);
    const log = () => byId('volt-ai-messages');
    const ready = () => state.phase === 'ready';
    const guest = (phase = state.phase) => phase === 'loggedOut' || phase === 'nonMember';
    const strings = (value) => typeof value === 'string' ? value : (value === null || value === undefined ? '' : String(value));

    // AbortSignal.timeout 이 없는 브라우저(iOS 15.0~15.3)에서도 같은 시간 제한을 건다.
    function timeoutSignal(ms) {
        if (window.VOLT_HELPER?.timeoutSignal) return window.VOLT_HELPER.timeoutSignal(ms);
        if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
        const controller = new AbortController();
        window.setTimeout(() => controller.abort(), ms);
        return controller.signal;
    }

    function announce(text) {
        const live = byId('volt-ai-live');
        if (live) live.textContent = strings(text).slice(0, 240);
    }

    // ---------- 다른 화면에서 가져온 선택 (로드아웃·무역·채광·제작) ----------

    function resetConversation() {
        state.history = []; state.token = null; state.turns = 0;
    }
    function clearContext() {
        state.context = null; state.contextLabel = ''; state.contextVersion += 1;
        resetConversation();
        try { sessionStorage.removeItem(CONTEXT_KEY); } catch (_error) { /* optional handoff */ }
        renderContext();
    }
    // 새 선택으로 대화를 처음부터 시작한다: 앞선 질문·상태 값을 버리고 빈 화면과 첫 질문 예시를 놓는다.
    // keepTyped: 답을 기다리는 동안 적어 둔 글이 있으면 덮어쓰지 않는다.
    function startFromContext(keepTyped) {
        resetConversation();
        if (ready()) renderEmpty();
        const input = byId('volt-ai-input');
        if (!input || !state.context || (keepTyped && input.value.trim())) return;
        input.value = t(state.context.kind === 'journey' ? 'ai.ctx.prefill.journey' : 'ai.ctx.prefill.build');
        updateCounter(); fitInput();
    }
    function openContext(context, label) {
        state.context = JSON.parse(JSON.stringify(context));
        state.contextLabel = String(label || '').slice(0, 150);
        state.contextVersion += 1;
        try { sessionStorage.setItem(CONTEXT_KEY, JSON.stringify({ context: state.context, label: state.contextLabel })); } catch (_error) { /* optional handoff */ }
        renderContext();
        // 답을 기다리는 중에 선택이 바뀌면 그 요청을 끊는다. 앞선 대화(질문·상태 값)는 새 선택에 붙지 않게 지금 버리고,
        // 화면은 요청이 끝나는 자리(deliver 의 finally)에서 똑같이 새로 시작한다.
        if (state.sending) { resetConversation(); state.abort?.abort(); return; }
        startFromContext(false);
    }
    function contextDescription(context) {
        if (context.kind === 'journey') {
            const origin = ['trade', 'craft', 'mining'].includes(context.origin) ? context.origin : 'ship';
            return t('ai.ctx.desc.journey', { detail: t(`ai.ctx.desc.journey.${origin}`, { scu: context.cargoScu ?? '—' }) });
        }
        if (context.kind === 'loadout') return t('ai.ctx.desc.loadout', { slot: context.slot });
        if (context.kind === 'trade') return t('ai.ctx.desc.trade', { scu: context.cargoScu });
        return t('ai.ctx.desc.ship');
    }
    function renderContext() {
        let panel = byId('volt-ai-context');
        if (!panel) {
            panel = el('section', 'volt-ai-context'); panel.id = 'volt-ai-context';
            log()?.before(panel);
        }
        panel.replaceChildren(); panel.hidden = !state.context;
        if (!state.context) return;
        const context = state.context;
        const journey = context.kind === 'journey';
        const heading = el('div', 'volt-ai-context-heading');
        heading.append(el('strong', '', state.contextLabel || context.shipId || context.ship), el('span', '', contextDescription(context)));
        // "선택 해제"는 사이트 공통 단추 모양을 쓴다.
        const remove = button('btn btn-secondary', t('ai.ctx.clear'), () => { clearContext(); if (ready()) renderEmpty(); });
        remove.disabled = state.sending;
        heading.append(remove); panel.append(heading);
        panel.append(el('p', '', t(journey ? 'ai.ctx.note.journey' : context.kind === 'loadout' ? 'ai.ctx.note.loadout' : 'ai.ctx.note.ship')));
        if (journey) {
            // 숫자와 단위 사이는 줄이 바뀌지 않는 공백으로 잇고, 숫자는 화면 언어에 맞춰 적는다.
            const summary = [];
            if (context.loadout) summary.push(t('ai.ctx.sum.loadout', { slot: context.loadout.slot }));
            if (context.budget !== null && context.budget !== undefined) summary.push(`${Number(context.budget).toLocaleString(locale())} aUEC`);
            if (context.quantity !== null && context.quantity !== undefined) summary.push(`${Number(context.quantity).toLocaleString(locale())} SCU`);
            if (context.crafts?.length) summary.push(t('ai.ctx.sum.crafts', { n: context.crafts.length }));
            if (summary.length) panel.append(el('p', '', summary.join(' · ')));
        }
        const prompts = el('div', 'volt-ai-context-prompts');
        const keys = journey ? ['ai.ctx.q.journey.1', 'ai.ctx.q.journey.2'] : ['ai.ctx.q.build.1', 'ai.ctx.q.build.2', 'ai.ctx.q.build.3'];
        for (const key of keys) {
            const question = t(key);
            const prompt = button('', question, () => { const input = byId('volt-ai-input'); if (!input) return; input.value = question; updateCounter(); fitInput(); input.focus(); });
            prompt.disabled = state.sending || !ready();
            prompts.append(prompt);
        }
        panel.append(prompts);
    }

    // ---------- 블록 그리기 ----------

    function safeHash(hash) { return typeof hash === 'string' && HASH_PATTERN.test(hash) ? hash : null; }

    // 사이트 화면으로 가는 링크. 누르면 돌아올 자리를 기억해 둔다 (뒤로 가기나 "대화로 돌아가기"로 복귀).
    function siteLink(className, label, hash) {
        const link = el('a', className, label);
        link.href = hash;
        link.addEventListener('click', rememberPlace);
        return link;
    }

    function blockTitle(block) { return block.title ? el('h4', 'volt-ai-block-title', block.title) : null; }

    function factsBlock(block) {
        const section = el('section', 'volt-ai-block volt-ai-facts');
        const title = blockTitle(block); if (title) section.append(title);
        const list = el('dl', 'volt-ai-facts-list');
        for (const item of Array.isArray(block.items) ? block.items : []) {
            const row = el('div', `volt-ai-fact${item.missing ? ' is-missing' : ''}`);
            row.append(el('dt', '', strings(item.label)));
            const value = el('dd', '', strings(item.value));
            if (item.note) value.append(el('small', '', strings(item.note)));
            row.append(value); list.append(row);
        }
        section.append(list);
        return section;
    }

    // 표는 자기 상자 안에서만 옆으로 밀린다. 페이지 전체가 옆으로 밀리지 않게 한다.
    function scrollBox(label) {
        const box = el('div', 'volt-ai-table-scroll');
        box.tabIndex = 0; box.setAttribute('role', 'group'); box.setAttribute('aria-label', label || t('ai.table.label'));
        return box;
    }

    function tableBlock(block) {
        const section = el('section', 'volt-ai-block volt-ai-table-block');
        const title = blockTitle(block); if (title) section.append(title);
        const columns = Array.isArray(block.columns) ? block.columns : [];
        const box = scrollBox(block.title);
        const table = el('table', `volt-ai-table is-cols-${Math.min(7, columns.length)}`);
        const head = el('tr');
        for (const column of columns) {
            const cell = el('th', column.align === 'right' ? 'is-right' : '', strings(column.label));
            cell.scope = 'col'; head.append(cell);
        }
        const thead = el('thead'); thead.append(head);
        const body = el('tbody');
        for (const row of Array.isArray(block.rows) ? block.rows : []) {
            const line = el('tr');
            (Array.isArray(row) ? row : []).forEach((value, position) => {
                const cell = el('td', columns[position]?.align === 'right' ? 'is-right' : '', strings(value));
                cell.dataset.label = strings(columns[position]?.label);
                line.append(cell);
            });
            body.append(line);
        }
        table.append(thead, body); box.append(table); section.append(box);
        if (Number.isFinite(block.total) && Number.isFinite(block.shown) && block.total > block.shown) {
            section.append(el('p', 'volt-ai-block-foot', t('ai.table.more', { total: block.total.toLocaleString(locale()), shown: block.shown.toLocaleString(locale()) })));
        }
        return section;
    }

    function comparisonBlock(block) {
        const section = el('section', 'volt-ai-block volt-ai-comparison');
        const title = blockTitle(block); if (title) section.append(title);
        const subjects = Array.isArray(block.subjects) ? block.subjects : [];
        const box = scrollBox(block.title);
        const table = el('table', `volt-ai-table volt-ai-compare-table is-cols-${Math.min(7, subjects.length + 1)}`);
        const head = el('tr');
        const corner = el('th', '', t('ai.compare.item')); corner.scope = 'col'; head.append(corner);
        for (const subject of subjects) { const cell = el('th', 'is-right', strings(subject)); cell.scope = 'col'; head.append(cell); }
        const thead = el('thead'); thead.append(head);
        const body = el('tbody');
        for (const row of Array.isArray(block.rows) ? block.rows : []) {
            const line = el('tr');
            const label = el('th', '', strings(row.label)); label.scope = 'row'; line.append(label);
            subjects.forEach((subject, position) => {
                const best = row.best === position;
                const cell = el('td', `is-right${best ? ' is-best' : ''}`, strings(row.values?.[position]));
                cell.dataset.label = strings(subject);
                if (best) cell.append(el('span', 'volt-ai-best', t('ai.compare.best')));
                line.append(cell);
            });
            body.append(line);
        }
        table.append(thead, body); box.append(table); section.append(box);
        return section;
    }

    function stepsBlock(block) {
        const section = el('section', 'volt-ai-block volt-ai-steps');
        const title = blockTitle(block); if (title) section.append(title);
        const list = el('ol', 'volt-ai-steps-list');
        for (const item of Array.isArray(block.items) ? block.items : []) {
            const row = el('li');
            row.append(el('strong', '', strings(item.title)));
            if (item.detail) row.append(el('p', '', strings(item.detail)));
            list.append(row);
        }
        section.append(list);
        return section;
    }

    function listBlock(block) {
        const section = el('section', 'volt-ai-block volt-ai-list');
        const title = blockTitle(block); if (title) section.append(title);
        const list = el('ul', 'volt-ai-list-items');
        for (const item of Array.isArray(block.items) ? block.items : []) {
            const row = el('li');
            const hash = safeHash(item.hash);
            row.append(hash ? siteLink('volt-ai-list-link', strings(item.title), hash) : el('strong', '', strings(item.title)));
            if (item.detail) row.append(el('p', '', strings(item.detail)));
            list.append(row);
        }
        section.append(list);
        return section;
    }

    function noteBlock(block) {
        const kind = ['info', 'warning', 'missing', 'limit', 'refusal'].includes(block.kind) ? block.kind : 'info';
        const note = el('p', `volt-ai-block volt-ai-block-note is-${kind}`);
        if (['warning', 'missing', 'limit'].includes(kind)) note.append(el('span', 'volt-ai-block-note-label', t(`ai.note.${kind}`)));
        note.append(el('span', '', strings(block.text)));
        return note;
    }

    function linkButtons(items, seen) {
        const row = el('div', 'volt-ai-links');
        row.setAttribute('role', 'group'); row.setAttribute('aria-label', t('ai.links'));
        for (const item of Array.isArray(items) ? items : []) {
            const hash = safeHash(item?.hash);
            if (!hash || !item.label || seen.has(hash)) continue;
            seen.add(hash);
            row.append(siteLink('btn btn-secondary volt-ai-link-button', strings(item.label), hash));
        }
        return row.childElementCount ? row : null;
    }

    function renderBlocks(blocks, seenLinks) {
        const wrap = el('div', 'volt-ai-blocks');
        for (const block of Array.isArray(blocks) ? blocks : []) {
            if (!block || typeof block !== 'object') continue;
            let node = null;
            if (block.type === 'facts') node = factsBlock(block);
            else if (block.type === 'table') node = tableBlock(block);
            else if (block.type === 'comparison') node = comparisonBlock(block);
            else if (block.type === 'steps') node = stepsBlock(block);
            else if (block.type === 'list') node = listBlock(block);
            else if (block.type === 'note') node = noteBlock(block);
            else if (block.type === 'links') node = linkButtons(block.items, seenLinks);
            if (node) wrap.append(node);
        }
        return wrap;
    }

    // 함선 비교 답: 함선DB 의 비교표(기본 장착 전투 수치 포함)를 고른 함선으로 바로 연다.
    // compareIds 는 비교할 함선, compareChoices 는 하나를 더 골라야 할 때의 후보다(예: F7C 계열).
    function compareOpener(data) {
        if (!Array.isArray(data.compareIds)) return null;
        const valid = (list) => (Array.isArray(list) ? list : []).filter((id) => typeof id === 'string' && SHIP_ID_PATTERN.test(id));
        const ids = valid(data.compareIds).slice(0, 4);
        const choices = valid(data.compareChoices).slice(0, 12);
        const open = (list) => { rememberPlace(); window.VOLT_TOOLS?.open?.('compare-ships', list); };
        const row = el('div', 'volt-ai-compare');
        if (choices.length && ids.length) {
            const select = el('select', 'volt-ai-compare-choice');
            const prompt = t('ai.compare.choose');
            select.setAttribute('aria-label', prompt);
            select.add(new Option(prompt, ''));
            for (const id of choices) select.add(new Option(id.replaceAll('-', ' ').toUpperCase(), id));
            // 고르는 것만으로는 화면을 옮기지 않는다(화살표 키로 후보를 훑을 수 있게). 여는 것은 단추가 한다.
            const go = button('btn btn-secondary volt-ai-compare-open', t('ai.compare.open'), () => { if (select.value) open([...ids, select.value]); });
            go.disabled = true;
            select.addEventListener('change', () => { go.disabled = !select.value; });
            row.append(select, go);
        } else if (ids.length >= 2) {
            row.append(button('btn btn-secondary volt-ai-compare-open', t('ai.compare.open'), () => open(ids)));
        }
        return row.childElementCount ? row : null;
    }

    // 로드아웃·계획 검토 (기존 계약 그대로).
    function appendReview(bubble, review, actions) {
        if (!bubble || !review || !Array.isArray(review.metrics) || !Array.isArray(review.checks)) return;
        const section = el('section', 'volt-ai-review');
        section.append(el('h4', '', review.title));
        const metrics = el('dl', 'volt-ai-review-metrics');
        for (const metric of review.metrics.slice(0, 12)) {
            // Match the loadout cards' display precision; keep raw server values.
            const digits = metric.digits ?? (metric.key === 'power' ? 1 : 0);
            const number = value => Number.isFinite(value) ? value.toLocaleString(locale(), { maximumFractionDigits: digits }) : '—';
            const cell = el('div'); cell.append(el('dt', '', metric.label));
            const value = el('dd', '', `${number(metric.value)} ${metric.unit || ''}`);
            if (review.comparisonLabel) value.append(el('small', '', `${review.comparisonLabel}: ${number(metric.baseline)} ${metric.unit || ''}`));
            if (Number.isFinite(metric.value) && Number.isFinite(metric.baseline) && Math.abs(metric.value - metric.baseline) >= .5 * 10 ** -digits) {
                const diff = metric.value - metric.baseline;
                const favorable = metric.better === 'low' ? diff < 0 : diff > 0;
                value.append(el('span', `loadout-change is-${favorable ? 'good' : 'bad'}`, `${diff > 0 ? '+' : '−'}${number(Math.abs(diff))} · ${t(favorable ? 'ai.review.good' : 'ai.review.bad')}`));
            }
            cell.append(value);
            metrics.append(cell);
        }
        section.append(metrics, el('h4', '', t('ai.review.check')));
        const checks = el('ul', 'volt-ai-review-checks');
        for (const check of review.checks.slice(0, 24)) {
            const li = el('li', check.kind === 'warning' ? 'is-warning' : '');
            li.append(el('strong', '', check.title), el('p', '', check.detail)); checks.append(li);
        }
        section.append(checks);
        const links = el('div', 'volt-tool-links');
        for (const action of (actions || []).slice(0, 4)) {
            if (['trade', 'mining', 'craft'].includes(action.action)) {
                links.append(button('', action.label, () => window.VOLT_JOURNEY?.open?.(action.action === 'trade' ? 'planner' : action.action)));
                continue;
            }
            if (!['loadout', 'ship', 'planner'].includes(action.action) || !SHIP_ID_PATTERN.test(action.shipId || '')) continue;
            links.append(button('', action.label, () => window.VOLT_TOOLS?.open?.(action.action, action.shipId)));
        }
        section.append(links); bubble.append(section);
    }

    // ---------- 출처와 자료 날짜 (서버가 준 값만 쓴다) ----------

    function formatTime(iso) {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return strings(iso);
        return date.toLocaleString(english() ? 'en-GB' : 'ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
    function ageText(iso) {
        const time = new Date(iso).getTime();
        if (Number.isNaN(time)) return '';
        const minutes = Math.floor((Date.now() - time) / 60000);
        if (minutes < 0) return '';
        if (minutes < 1) return t('ai.age.now');
        if (minutes < 60) return t('ai.age.minutes', { n: minutes });
        if (minutes < 60 * 48) return t('ai.age.hours', { n: Math.floor(minutes / 60) });
        return t('ai.age.days', { n: Math.floor(minutes / 1440).toLocaleString(locale()) });
    }
    function asOf(iso) {
        const age = ageText(iso);
        return t('ai.asOf', { time: formatTime(iso) }) + (age ? ` (${age})` : '');
    }

    function sourcesFooter(sources, freshness) {
        const list = Array.isArray(sources) ? sources.filter((source) => source && source.label) : [];
        if (!list.length && !freshness) return null;
        const footer = el('div', 'volt-ai-sources');
        if (list.length) footer.append(el('span', 'volt-ai-sources-title', t('ai.sources')));
        for (const source of list) {
            const linked = typeof source.url === 'string' && /^#[a-z-]+$/.test(source.url);
            const card = linked ? siteLink('volt-ai-source-card', undefined, source.url) : el('span', 'volt-ai-source-card');
            card.append(el('span', 'volt-ai-source-label', strings(source.label)));
            if (source.detail) card.append(el('span', 'volt-ai-source-detail', strings(source.detail)));
            if (source.at) card.append(el('span', 'volt-ai-source-detail', asOf(source.at)));
            footer.append(card);
        }
        if (freshness && freshness.label) {
            const unavailable = freshness.status === 'unavailable';
            const stale = freshness.status === 'stale';
            const parts = [strings(freshness.label), unavailable ? t('ai.fresh.unavailable') : (freshness.at ? asOf(freshness.at) : t('ai.fresh.noTime'))];
            if (stale) parts.push(t('ai.fresh.stale'));
            footer.append(el('span', `volt-ai-freshness${unavailable ? ' is-unavailable' : stale ? ' is-stale' : ''}`, parts.join(' · ')));
        }
        return footer;
    }

    // ---------- 대화 ----------

    function scrollToEnd() { const container = log(); if (container) container.scrollTop = container.scrollHeight; }
    function scrollToTurn(article) {
        const container = log();
        if (!container || !article) return;
        container.scrollTop = Math.max(0, article.offsetTop - 12);
    }

    function message(who, modeTag) {
        const article = el('article', `volt-ai-message${who === 'user' ? ' is-user' : ''}`);
        const meta = el('span', 'volt-ai-message-meta', who === 'user' ? t('ai.you') : 'VOLT AI');
        if (modeTag) meta.append(el('span', `volt-ai-mode-tag is-${modeTag}`, t(`ai.tag.${modeTag}`)));
        article.append(meta, el('div', 'volt-ai-message-bubble'));
        return article;
    }
    const bubbleOf = (article) => article.querySelector('.volt-ai-message-bubble');

    function statusLine(key) {
        const line = el('p', 'volt-ai-status');
        line.append(el('span', '', t(key)), el('span', 'volt-ai-status-dots'));
        line.lastChild.setAttribute('aria-hidden', 'true');
        return line;
    }

    function removeSuggestions() {
        log()?.querySelectorAll('.volt-ai-suggestions').forEach((node) => { node.remove(); });
    }

    const proseOf = (data) => typeof data.prose === 'string' && data.prose ? data.prose : (typeof data.aiNote === 'string' && data.aiNote ? data.aiNote : '');
    function proseNote(prose) {
        const note = el('div', 'volt-ai-note');
        note.append(el('span', 'volt-ai-note-label', t('ai.proseLabel')), el('p', 'volt-ai-note-text', prose));
        return note;
    }
    function modeTag(data, prose) {
        if (data.intent === 'refusal') return null;
        const kind = prose ? 'assisted' : 'data';
        return el('span', `volt-ai-mode-tag is-${kind}`, t(`ai.tag.${kind}`));
    }
    function suggestionChips(data) {
        if (!Array.isArray(data.suggestions) || !data.suggestions.length) return null;
        const chips = el('div', 'volt-ai-suggestions');
        chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', t('ai.suggest'));
        chips.append(el('span', 'volt-ai-suggestions-title', t('ai.suggest')));
        for (const suggestion of data.suggestions.slice(0, 3)) {
            if (typeof suggestion !== 'string' || !suggestion.trim()) continue;
            chips.append(button('btn btn-secondary volt-ai-chip', suggestion, () => ask(suggestion, true)));
        }
        return chips.childElementCount > 1 ? chips : null;
    }

    // 스트림의 blocks 단계에서 이미 그린 답. 최종 답이 같은 자료면 다시 그리지 않고 설명만 끼워 넣는다.
    const drawn = new WeakMap();
    const BODY_FIELDS = ['intent', 'answer', 'blocks', 'links', 'sources', 'freshness', 'compareIds', 'compareChoices', 'review', 'actions'];
    const bodyKey = (data) => JSON.stringify(BODY_FIELDS.map((field) => data[field] ?? null));

    // 이미 그려 둔 답을 그대로 두고 끝맺는다: 진행 문구 자리에 설명을 놓고(없으면 지우고) 꼬리표와 이어 묻기를 붙인다.
    // 읽던 자리, 표를 옆으로 민 정도, 자판 초점이 그대로 남는다.
    function settleAnswer(article, data, missedProse) {
        const prose = proseOf(data);
        const pending = article.querySelector('.volt-ai-status');
        const replacement = prose ? proseNote(prose) : (missedProse ? el('p', 'volt-ai-block-foot volt-ai-prose-missed', t('ai.proseMissed')) : null);
        if (pending && replacement) pending.replaceWith(replacement);
        else if (pending) pending.remove();
        const meta = article.querySelector('.volt-ai-message-meta');
        const tag = modeTag(data, prose);
        if (meta && tag && !meta.querySelector('.volt-ai-mode-tag')) meta.append(tag);
        const chips = suggestionChips(data);
        if (chips) article.append(chips);
        drawn.delete(article);
    }

    // 새 질문이 이어지면 앞선 오류의 '다시 시도'는 치운다(오류 글은 남는다). 지난 질문을 뒤늦게 다시 보내면
    // 지금의 이어 묻기 상태로 풀려서 엉뚱한 답이 되고, 대화 순서도 어긋난다.
    function removeStaleRetries() {
        log()?.querySelectorAll('.volt-ai-retry').forEach((node) => {
            const actions = node.parentElement;
            node.remove();
            if (actions?.classList.contains('volt-ai-error-actions') && !actions.childElementCount) actions.remove();
        });
    }

    // 답 하나를 그린다. final 이 아니면(스트림의 blocks 단계) 설명이 올 자리에 진행 문구를 둔다.
    // missedProse: blocks 까지만 받고 연결이 끊긴 답이다. 받은 자료는 그대로 두고 설명만 빠졌다고 알린다.
    function renderAnswer(article, data, final, missedProse) {
        if (final && drawn.get(article) === bodyKey(data)) { settleAnswer(article, data, missedProse); return; }
        const prose = proseOf(data);
        const fresh = message('ai');
        const tag = final ? modeTag(data, prose) : null;
        if (tag) fresh.querySelector('.volt-ai-message-meta').append(tag);
        const bubble = bubbleOf(fresh);
        const seenLinks = new Set();
        if (prose) bubble.append(proseNote(prose));
        else if (!final) bubble.append(statusLine('ai.status.explain'));
        const blocks = renderBlocks(data.blocks, seenLinks);
        if (blocks.childElementCount) bubble.append(blocks);
        else if (data.answer) bubble.append(el('p', 'volt-ai-plain', strings(data.answer)));
        const compare = compareOpener(data);
        if (compare) bubble.append(compare);
        appendReview(bubble, data.review, data.actions);
        const links = linkButtons(data.links, seenLinks);
        if (links) bubble.append(links);
        const sources = sourcesFooter(data.sources, data.freshness);
        if (sources) fresh.append(sources);
        const chips = final ? suggestionChips(data) : null;
        if (chips) fresh.append(chips);
        article.className = fresh.className;
        article.replaceChildren(...fresh.childNodes);
        if (final) drawn.delete(article); else drawn.set(article, bodyKey(data));
    }

    function errorKind(status, data) {
        // 503 은 두 가지다: 운영진이 꺼 둔 것(code: off)과, 로그인·역할을 잠시 확인하지 못한 것. 뒤쪽은 다시 시도하면 된다.
        if (status === 503) return strings(data?.code) === 'off' || /비활성/.test(strings(data?.error)) ? '503' : '503.busy';
        if (status !== 429) return String(status);
        const code = strings(data?.code);
        const text = strings(data?.error);
        if (code === 'rate' || /잦|too many|frequent/i.test(text)) return '429.rate';
        if (code === 'daily') return '429'; // 사이트 전체 한도: 본인 질문 수를 다 쓴 것이 아니다
        if (code === 'user-daily' || /오늘|내일|today|tomorrow/i.test(text)) return '429.daily';
        return '429';
    }

    function loginLink(className, key) {
        const login = el('a', className, t(key));
        login.href = '/auth/discord/login';
        return login;
    }

    function renderError(article, kind, retry) {
        const known = ['400', '401', '403', '429', '429.rate', '429.daily', '500', '503', '503.busy', 'network'];
        const key = known.includes(kind) ? kind : '500';
        article.className = 'volt-ai-message is-error';
        const bubble = el('div', 'volt-ai-message-bubble');
        bubble.setAttribute('role', 'alert');
        const text = t(`ai.error.${key}`);
        bubble.append(el('p', 'volt-ai-plain', text));
        const actions = el('div', 'volt-ai-error-actions');
        if (['500', 'network', '429.rate', '503.busy'].includes(key) && retry) actions.append(button('btn btn-secondary volt-ai-retry', t('ai.retry'), retry));
        if (key === '401') actions.append(loginLink('btn btn-primary volt-ai-login-link', 'ai.login'));
        if (key === '403') actions.append(siteLink('btn btn-secondary volt-ai-join-link', t('ai.join'), '#join'));
        if (key === '503') actions.append(siteLink('btn btn-secondary volt-ai-notices-link', t('ai.notices'), '#notices'));
        if (actions.childElementCount) bubble.append(actions);
        article.replaceChildren(el('span', 'volt-ai-message-meta', 'VOLT AI'), bubble);
        announce(text);
    }

    // 같은 POST 응답을 이벤트 스트림으로 읽는다 (connect-src 'self'). 서버가 JSON으로 답하면 그대로 쓴다.
    async function readEvents(body, onEvent) {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const flush = (chunk) => {
            let name = 'message'; const lines = [];
            for (const line of chunk.split('\n')) {
                if (line.startsWith('event:')) name = line.slice(6).trim();
                else if (line.startsWith('data:')) lines.push(line.slice(5).trimStart());
            }
            if (!lines.length) return;
            let data;
            try { data = JSON.parse(lines.join('\n')); } catch (_error) { return; }
            onEvent(name, data);
        };
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
            let cut = buffer.indexOf('\n\n');
            while (cut !== -1) {
                flush(buffer.slice(0, cut));
                buffer = buffer.slice(cut + 2);
                cut = buffer.indexOf('\n\n');
            }
        }
        if (buffer.trim()) flush(buffer);
    }

    async function requestAnswer(payload, onProgress, signal) {
        const response = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(payload),
            signal
        });
        const type = response.headers.get('content-type') || '';
        if (!type.includes('text/event-stream') || !response.body) {
            const data = await response.json().catch(() => ({}));
            return { status: response.status, ok: response.ok && data?.ok !== false, data: data || {} };
        }
        let final = null; let failure = null;
        await readEvents(response.body, (name, data) => {
            if (name === 'done') final = data;
            else if (name === 'error') failure = data;
            else onProgress(name, data);
        });
        if (final) return { status: 200, ok: true, data: final };
        if (failure) return { status: 500, ok: false, data: failure };
        throw new Error('stream ended early');
    }

    async function fetchJson(url) {
        const response = await fetch(url, { credentials: 'same-origin', signal: timeoutSignal(15000) });
        const data = await response.json().catch(() => ({}));
        return { status: response.status, ok: response.ok, data: data || {} };
    }

    function setBusy(busy) {
        state.sending = busy;
        const container = log();
        if (container) container.setAttribute('aria-busy', busy ? 'true' : 'false');
        updateControls();
        renderContext();
    }

    async function deliver(text, answer) {
        const contextVersion = state.contextVersion;
        const current = () => state.contextVersion === contextVersion; // 기다리는 동안 선택이 바뀌지 않았다
        // 시간 제한과 "선택이 바뀌면 끊기"를 한 손잡이로 건다 (AbortSignal.timeout · any 가 없는 브라우저에서도 같다).
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        state.abort = controller;
        setBusy(true);
        removeSuggestions();
        drawn.delete(answer);
        answer.className = 'volt-ai-message is-pending';
        answer.replaceChildren(el('span', 'volt-ai-message-meta', 'VOLT AI'), el('div', 'volt-ai-message-bubble'));
        bubbleOf(answer).append(statusLine('ai.status.reading'));
        scrollToEnd();
        announce(t('ai.live.sent'));
        const question = answer.previousElementSibling?.classList.contains('is-user') ? answer.previousElementSibling : answer;
        // 다시 시도는 그 오류가 대화의 마지막일 때만 한다. 뒤에 다른 질문이 이어졌으면 순서와 이어 묻기 상태가 어긋난다.
        const retry = () => { if (!state.sending && ready() && answer === log()?.lastElementChild) deliver(text, answer); };
        let partial = null; // blocks 단계에서 이미 화면에 그린 자료 답
        const finish = (data, missedProse) => {
            if (current()) {
                state.history = [...state.history, text].slice(-MAX_HISTORY);
                state.token = typeof data.state === 'string' && data.state ? data.state : null;
            }
            renderAnswer(answer, data, true, missedProse);
            announce(t('ai.live.answer', { text: strings(data.prose || data.answer).replace(/\s+/g, ' ').slice(0, 160) }));
        };
        try {
            const result = await requestAnswer({
                message: text, lang: english() ? 'en' : 'ko', history: state.history, stream: true,
                ...(state.token ? { state: state.token } : {}),
                ...(state.context ? { context: state.context } : {})
            }, (name, data) => {
                if (name === 'status' && answer.classList.contains('is-pending')) {
                    const key = `ai.status.${strings(data?.step)}`;
                    bubbleOf(answer)?.replaceChildren(statusLine(t(key) === key ? 'ai.status.lookup' : key));
                } else if (name === 'blocks' && data && typeof data === 'object') {
                    // 자료 답이 처음 보일 때 한 번만 질문 자리로 맞춘다. 그 뒤로는 읽는 사람이 스크롤한 자리를 건드리지 않는다.
                    const first = !partial;
                    partial = data;
                    renderAnswer(answer, data, false);
                    if (first) scrollToTurn(question);
                }
            }, controller.signal);
            if (!current()) return; // 선택이 바뀌었다: finally 에서 새로 시작한다
            if (!result.ok) {
                // 자료 답을 이미 보여 줬으면 지우지 않는다. 빠진 것은 설명뿐이고, 다시 보내면 하루 질문 수를 한 번 더 쓴다.
                if (partial && result.status !== 401 && result.status !== 403) { finish(partial, true); return; }
                renderError(answer, errorKind(result.status, result.data), retry);
                if (result.status === 401) applyPhase('loggedOut', true);
                else if (result.status === 403) applyPhase('nonMember', true);
                return;
            }
            finish(result.data, false);
        } catch (_error) {
            if (!current()) return;
            if (partial) finish(partial, true); else renderError(answer, 'network', retry);
        } finally {
            window.clearTimeout(timer);
            if (state.abort === controller) state.abort = null;
            setBusy(false);
            if (!current()) startFromContext(true);
            else if (!partial) scrollToTurn(question);
        }
    }

    // 질문 하나를 보낸다. fromChip: 예시나 이어 묻기 단추에서 온 경우(입력창을 건드리지 않는다).
    function ask(text, fromChip) {
        const question = strings(text).trim().slice(0, MAX_INPUT);
        if (!question || !ready() || state.sending) return false;
        const container = log();
        if (!container) return false;
        if (!state.turns) container.replaceChildren();
        removeSuggestions();
        removeStaleRetries();
        state.turns += 1;
        const user = message('user');
        bubbleOf(user).textContent = question;
        const answer = message('ai');
        container.append(user, answer);
        if (fromChip) {
            // 누른 단추가 사라지므로 초점을 옮긴다. 손가락으로 쓰는 기기에서는 자판이 올라오지 않게 대화 영역에 둔다.
            const coarse = window.matchMedia?.('(pointer: coarse)').matches;
            (coarse ? container : byId('volt-ai-input'))?.focus({ preventScroll: true });
        }
        deliver(question, answer);
        return true;
    }

    // ---------- 빈 화면 (주제별 예시) ----------

    function renderEmpty() {
        const container = log();
        if (!container) return;
        const empty = el('div', 'volt-ai-empty');
        empty.append(el('h4', 'volt-ai-empty-title', t('ai.empty.title')));
        empty.append(el('p', 'volt-ai-empty-lead', t('ai.empty.lead')));
        empty.append(el('p', 'volt-ai-empty-privacy', t(state.assisted ? 'ai.empty.privacy.assisted' : 'ai.empty.privacy.data')));
        const heading = el('p', 'volt-ai-empty-examples');
        heading.append(el('strong', '', t('ai.empty.examples')), el('span', '', t('ai.empty.examplesHint')));
        empty.append(heading);
        const grid = el('div', 'volt-ai-topics');
        for (const topic of TOPICS) {
            const card = el('section', 'volt-ai-topic');
            const title = el('h5', 'volt-ai-topic-title', t(`ai.topic.${topic}`));
            title.id = `volt-ai-topic-${topic}`;
            card.setAttribute('aria-labelledby', title.id);
            card.append(title);
            for (let position = 1; position <= EXAMPLES_PER_TOPIC; position += 1) {
                const question = t(`ai.ex.${topic}.${position}`);
                card.append(button('btn btn-secondary volt-ai-example', question, () => ask(question, true)));
            }
            grid.append(card);
        }
        empty.append(grid);
        container.replaceChildren(empty);
        container.scrollTop = 0;
    }

    // 손님 화면(2026-12-03 결정): 대화 흉내 없이 "무엇을 해 주는지 · 함대원 전용 · 로그인/가입"만 보여 준다.
    function renderGuest(phase) {
        const signedIn = phase === 'nonMember';
        const card = el('section', 'volt-ai-guest');
        card.setAttribute('aria-label', t('ai.guest.label'));
        const list = el('ul', 'volt-ai-guest-list');
        for (let position = 1; position <= GUEST_TOPICS; position += 1) list.append(el('li', '', t(`ai.guest.topic.${position}`)));
        const notice = el('p', 'volt-ai-guest-notice');
        notice.append(el('strong', '', t('ai.guest.members')));
        notice.append(t(signedIn ? 'ai.guest.notice.nonMember' : 'ai.guest.notice.loggedOut'));
        const actions = el('div', 'volt-ai-guest-actions');
        if (!signedIn) actions.append(loginLink('btn btn-primary volt-ai-login-link', 'ai.guest.login'));
        actions.append(siteLink(`btn ${signedIn ? 'btn-primary' : 'btn-secondary'} volt-ai-join-link`, t('ai.guest.join'), '#join'));
        card.append(el('h3', 'volt-ai-guest-title', t('ai.guest.title')), el('p', 'volt-ai-guest-lead', t('ai.guest.lead')), list, notice, actions);
        return card;
    }

    function renderGate(phase) {
        const container = log();
        if (!container) return;
        if (guest(phase)) { container.replaceChildren(renderGuest(phase)); return; }
        const gate = el('div', `volt-ai-gate is-${phase}`);
        if (phase === 'loading') {
            gate.append(statusLine('ai.mode.loading'));
        } else {
            gate.append(el('p', 'volt-ai-gate-text', t(`ai.gate.${phase}`)));
            const actions = el('div', 'volt-ai-error-actions');
            if (phase === 'off') actions.append(siteLink('btn btn-secondary volt-ai-notices-link', t('ai.notices'), '#notices'));
            if (phase === 'offline') actions.append(button('btn btn-secondary volt-ai-retry', t('ai.retry'), load));
            gate.append(actions);
        }
        container.replaceChildren(gate);
    }

    // ---------- 입력 ----------

    function updateCounter() {
        const input = byId('volt-ai-input');
        const counter = byId('volt-ai-counter');
        if (!input || !counter) return;
        const count = input.value.length;
        counter.textContent = t('ai.counter', { count, max: MAX_INPUT });
        counter.setAttribute('aria-label', t('ai.counterLabel', { count, max: MAX_INPUT }));
        counter.classList.toggle('is-near', count >= MAX_INPUT - 50 && count < MAX_INPUT);
        counter.classList.toggle('is-full', count >= MAX_INPUT);
    }

    // 입력 칸이 내용에 맞춰 자라게 한다. css 의 field-sizing: content 를 아는 브라우저는 스스로 하므로,
    // 모르는 브라우저(Firefox · 예전 iOS Safari)에서만 높이를 직접 맞춘다. 가장 큰 높이는 css 와 같다.
    function fitInput() {
        const input = byId('volt-ai-input');
        if (!input || window.CSS?.supports?.('field-sizing', 'content')) return;
        input.style.height = ''; // 먼저 css 가 정한 한 줄 높이로 되돌린다
        if (input.scrollHeight <= input.clientHeight) return; // 그 안에 다 들어가면 그대로 둔다
        // scrollHeight 는 안쪽 여백까지 센다. 상자 크기 계산 방식에 맞춰 테두리를 더하거나 여백을 뺀다.
        const style = window.getComputedStyle(input);
        const extra = style.boxSizing === 'border-box'
            ? input.offsetHeight - input.clientHeight
            : -(parseFloat(style.paddingTop) + parseFloat(style.paddingBottom));
        input.style.height = `${Math.min(input.scrollHeight + extra, INPUT_MAX_HEIGHT)}px`;
    }

    function updateControls() {
        const input = byId('volt-ai-input');
        const send = byId('volt-ai-send');
        const newChat = byId('volt-ai-new-chat');
        const usable = ready();
        if (input) {
            input.disabled = !usable; // 기다리는 동안에도 다음 질문을 미리 적을 수 있다
            input.maxLength = MAX_INPUT;
            input.placeholder = t(`ai.placeholder.${state.phase}`);
        }
        if (send) send.disabled = !usable || state.sending;
        if (newChat) newChat.disabled = !usable || state.sending;
        // 손님에게 잠긴 단추의 풍선말은 실제 이유를 말한다.
        for (const control of [send, newChat]) {
            if (!control) continue;
            if (guest()) control.title = t(`ai.guest.reason.${state.phase}`);
            else control.removeAttribute('title');
        }
    }

    function setupForm() {
        const form = byId('volt-ai-form');
        const input = byId('volt-ai-input');
        if (!form || !input) return;
        // 보내기 단추와 Enter 가 같은 길을 쓴다. form.requestSubmit 이 없는 브라우저(Safari 16 이전)에서도 Enter 로 보낼 수 있다.
        const submit = () => {
            if (!ready() || state.sending) return;
            const text = input.value.trim();
            if (!text) return;
            if (ask(text, false)) { input.value = ''; updateCounter(); fitInput(); }
        };
        form.addEventListener('submit', (event) => { event.preventDefault(); submit(); });
        input.addEventListener('keydown', (event) => {
            // 한글 조합 중의 Enter는 글자를 확정하는 키다. 보내지 않는다.
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            submit();
        });
        input.addEventListener('input', () => { updateCounter(); fitInput(); });
        byId('volt-ai-new-chat')?.addEventListener('click', () => {
            if (!ready() || state.sending) return;
            clearContext();
            renderEmpty();
            announce(t('ai.live.reset'));
            input.focus();
        });
    }

    // ---------- 상태 ----------

    // 화면 배지(제목 · 대화 머리)와 메뉴 배지가 같은 상태를 말하게 한다(2026-12-03 결정):
    // 꺼져 있으면 모두 '준비 중', 켜져 있으면 '베타'. 손님에게는 화면 배지도 메뉴 배지도 '함대원 전용'이다
    // (2026-12-11: 이미 열린 기능인데 손님 메뉴에 '준비 중'·'베타'만 보여 덜 만든 기능처럼 읽혔다).
    // 메뉴 배지는 이 파일을 받기 전에도 '함대원 전용'이다(index.html · ai.navBadge).
    function setBadges(phase) {
        const screen = { ready: 'beta', off: 'off', loggedOut: 'members', nonMember: 'members', offline: 'offline' }[phase];
        if (!screen) return; // 확인 중에는 그대로 둔다
        document.querySelectorAll('.volt-ai-status-badge, .volt-ai-chat-badge').forEach((badge) => { badge.textContent = t(`ai.badge.${screen}`); });
        const nav = phase === 'off' ? 'ai.badge.off' : phase === 'offline' ? null : phase === 'ready' ? 'ai.badge.beta' : 'ai.navBadge';
        if (nav) document.querySelectorAll('a[href="#ai"] .nav-soon-tag').forEach((badge) => { badge.textContent = t(nav); });
    }

    // 화면 제목 아래 설명: 쓸 수 있을 때 · 손님 · 준비 중이 각각 다른 말을 한다. 언어를 바꿔도 같은 열쇠로 다시 그려진다.
    function setLead(phase) {
        const lead = document.querySelector('#ai .section-header p');
        if (!lead || phase === 'loading' || phase === 'offline') return;
        const key = phase === 'ready' ? 'ai.subtitle.ready' : guest(phase) ? 'ai.subtitle.guest' : 'ai.subtitle';
        lead.setAttribute('data-i18n', key);
        lead.textContent = t(key);
    }

    function applyPhase(phase, keepLog) {
        state.phase = phase;
        const section = byId('ai');
        section?.setAttribute('data-ai-phase', phase);
        // 손님 안내는 대화 칸 안에서 따로 스크롤하지 않고 한 번에 다 보이게 한다(css .volt-ai.is-guest).
        section?.classList.toggle('is-guest', guest(phase) && !keepLog);
        setBadges(phase);
        setLead(phase);
        const modeText = byId('volt-ai-mode-text');
        // 손님 화면에서는 제목 아래 설명이 같은 말을 하므로 안쪽 머리의 설명을 비운다.
        if (modeText) modeText.textContent = guest(phase) ? '' : t(phase === 'ready' ? (state.assisted ? 'ai.mode.assisted' : 'ai.mode.data') : `ai.mode.${phase}`);
        updateControls();
        updateCounter();
        renderContext();
        if (keepLog) return;
        if (phase === 'ready') { if (!state.turns) renderEmpty(); } else renderGate(phase);
    }

    // 로그인 상태: main.js 가 이미 확인했으면 그 값을 쓰고(두 번째 /auth/me 생략), 아니면 직접 묻는다.
    // 일시적인 실패(네트워크·5xx)는 "함대원 전용"으로 단정하지 않고 '연결 안 됨'으로 두어 다시 확인할 수 있게 한다.
    async function readAuth() {
        // main.js 가 아직 확인하는 중이면 잠깐 기다린다(주소로 바로 들어온 경우). 끝내 모르면 직접 묻는다.
        let known = window.VOLT_APP?.getAuth?.();
        for (let waited = 0; known?.status === 'loading' && waited < 2500; waited += 100) {
            await new Promise((resolve) => { window.setTimeout(resolve, 100); });
            known = window.VOLT_APP?.getAuth?.();
        }
        // 함대원인지는 서버가 준 features.fleetMember 로만 정한다. 역할 이름 목록(roles)은 표시용이라 권한이 아니다.
        if (known?.status === 'ready') {
            if (!known.loggedIn) return { signedIn: false, member: false };
            if (typeof known.fleetMember === 'boolean') return { signedIn: true, member: known.fleetMember };
            // main.js 가 함대원 여부를 넘겨주지 않으면 짐작하지 않고 직접 묻는다.
        }
        const auth = await fetchJson('/auth/me');
        if (!auth.ok && auth.status !== 401) return null;
        const signedIn = auth.data.logged_in === true;
        return { signedIn, member: signedIn && auth.data.features?.fleetMember === true };
    }

    let loading = false;
    async function load() {
        if (loading) return;
        loading = true;
        try {
            applyPhase('loading');
            let config; let auth;
            try {
                [config, auth] = await Promise.all([fetchJson('/api/ai/chat'), readAuth()]);
            } catch (_error) { applyPhase('offline'); return; }
            if (!config.ok) { applyPhase('offline'); return; }
            state.assisted = config.data.mode === 'assisted';
            if (!config.data.enabled) { applyPhase('off'); return; }
            if (!auth) { applyPhase('offline'); return; }
            applyPhase(auth.member ? 'ready' : auth.signedIn ? 'nonMember' : 'loggedOut');
        } finally { loading = false; }
    }

    // ---------- 다른 화면으로 갔다가 돌아오기 ----------

    function currentSection() { return window.location.hash.replace('#', '').split('?')[0]; }

    function rememberPlace() {
        state.returnArmed = true;
        state.returnScroll = { log: log()?.scrollTop || 0, page: window.scrollY };
    }

    function renderReturn() {
        const pill = byId('volt-ai-return');
        if (!pill) return;
        pill.querySelector('a').textContent = `← ${t('ai.return')}`;
        pill.querySelector('button').setAttribute('aria-label', t('ai.returnClose'));
    }

    function onRoute() {
        const pill = byId('volt-ai-return');
        if (currentSection() !== 'ai') { if (pill) pill.hidden = !state.returnArmed; return; }
        if (pill) pill.hidden = true;
        // 연결이 끊겨 상태를 못 읽었던 화면은 다시 열 때 한 번 더 묻는다.
        if (state.phase === 'offline') load();
        if (!state.returnArmed) return;
        const saved = state.returnScroll;
        state.returnArmed = false; state.returnScroll = null;
        // 화면 전환이 끝난 뒤에 보던 자리로 돌려놓는다.
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
            const container = log();
            if (container && saved) container.scrollTop = saved.log;
            if (saved) window.scrollTo({ top: saved.page, behavior: 'instant' });
        }));
    }

    function setupReturn() {
        const pill = el('div', 'volt-ai-return'); pill.id = 'volt-ai-return'; pill.hidden = true;
        const back = el('a', 'volt-ai-return-link'); back.href = '#ai';
        const close = button('volt-ai-return-close', '×', () => { state.returnArmed = false; pill.hidden = true; });
        pill.append(back, close);
        document.body.append(pill);
        renderReturn();
        window.addEventListener('hashchange', onRoute);
        window.addEventListener('popstate', onRoute);
    }

    async function init() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(CONTEXT_KEY) || 'null');
            if (saved?.context && ['loadout', 'ship', 'trade', 'journey'].includes(saved.context.kind) && JSON.stringify(saved.context).length <= 100000) { state.context = saved.context; state.contextLabel = String(saved.label || '').slice(0, 150); }
        } catch (_error) { /* optional handoff */ }
        setupForm();
        setupReturn();
        window.VOLT_I18N?.onChange(() => {
            renderReturn();
            // 이미 나눈 대화는 그대로 두고, 화면 틀과 빈 화면만 새 언어로 다시 그린다.
            applyPhase(state.phase, state.phase === 'ready' && state.turns > 0);
        });
        await load();
    }

    window.VOLT_AI = { openContext };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
