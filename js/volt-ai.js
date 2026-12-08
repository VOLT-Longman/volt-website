// VOLT AI 화면 (응답 계약 v2, docs/volt-ai.md).
// - 모델·키에 직접 닿지 않는다: 모든 요청은 /api/ai/chat 하나로만 간다.
// - 답은 서버가 만든 블록(사실·표·비교·순서·목록·안내·바로가기)이고, 여기서는 그리기만 한다.
//   숫자·출처·자료 날짜를 화면에서 만들어 내지 않는다.
// - 대화는 저장하지 않는다. 이어 묻기에 쓰는 상태 값(state)은 메모리에만 두고 새 대화에서 버린다.
// - 그리기는 전부 DOM API와 textContent로만 한다 (innerHTML 없음).
(function () {
    'use strict';

    const MAX_INPUT = 500;
    const MAX_HISTORY = 3;
    const REQUEST_TIMEOUT_MS = 45000;
    const CONTEXT_KEY = 'volt-ai-selected-context';
    const TOPICS = ['trade', 'missions', 'mining', 'crafting', 'ships', 'gear', 'places', 'fleet'];
    const EXAMPLES_PER_TOPIC = 3;
    const HASH_PATTERN = /^#[a-z][a-z0-9-]{0,30}(?:\?[^\s#]{0,600})?$/;

    // phase: loading | ready | off | loggedOut | nonMember | offline
    const state = {
        phase: 'loading', assisted: false, sending: false,
        history: [], token: null, turns: 0,
        context: null, contextLabel: '', contextVersion: 0,
        returnArmed: false, returnScroll: null
    };

    const english = () => window.VOLT_I18N?.getLang() === 'en';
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
    const strings = (value) => typeof value === 'string' ? value : (value === null || value === undefined ? '' : String(value));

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
    function openContext(context, label) {
        state.context = JSON.parse(JSON.stringify(context));
        state.contextLabel = String(label || '').slice(0, 150);
        state.contextVersion += 1;
        try { sessionStorage.setItem(CONTEXT_KEY, JSON.stringify({ context: state.context, label: state.contextLabel })); } catch (_error) { /* optional handoff */ }
        renderContext();
        if (state.sending) return;
        resetConversation();
        if (ready()) renderEmpty();
        const input = byId('volt-ai-input');
        if (input) { input.value = t(context.kind === 'journey' ? 'ai.ctx.prefill.journey' : 'ai.ctx.prefill.build'); updateCounter(); }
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
        const remove = button('loadout-link', t('ai.ctx.clear'), () => { clearContext(); if (ready()) renderEmpty(); });
        remove.disabled = state.sending;
        heading.append(remove); panel.append(heading);
        panel.append(el('p', '', t(journey ? 'ai.ctx.note.journey' : context.kind === 'loadout' ? 'ai.ctx.note.loadout' : 'ai.ctx.note.ship')));
        if (journey) {
            const summary = [];
            if (context.loadout) summary.push(t('ai.ctx.sum.loadout', { slot: context.loadout.slot }));
            if (context.budget !== null && context.budget !== undefined) summary.push(`${Number(context.budget).toLocaleString()} aUEC`);
            if (context.quantity !== null && context.quantity !== undefined) summary.push(`${Number(context.quantity).toLocaleString()} SCU`);
            if (context.crafts?.length) summary.push(t('ai.ctx.sum.crafts', { n: context.crafts.length }));
            if (summary.length) panel.append(el('p', '', summary.join(' · ')));
        }
        const prompts = el('div', 'volt-ai-context-prompts');
        const keys = journey ? ['ai.ctx.q.journey.1', 'ai.ctx.q.journey.2'] : ['ai.ctx.q.build.1', 'ai.ctx.q.build.2', 'ai.ctx.q.build.3'];
        for (const key of keys) {
            const question = t(key);
            const prompt = button('', question, () => { const input = byId('volt-ai-input'); if (!input) return; input.value = question; updateCounter(); input.focus(); });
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
            section.append(el('p', 'volt-ai-block-foot', t('ai.table.more', { total: block.total.toLocaleString(), shown: block.shown.toLocaleString() })));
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
            row.append(siteLink('volt-ai-link-button', strings(item.label), hash));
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

    // 로드아웃·계획 검토 (기존 계약 그대로).
    function appendReview(bubble, review, actions) {
        if (!bubble || !review || !Array.isArray(review.metrics) || !Array.isArray(review.checks)) return;
        const section = el('section', 'volt-ai-review');
        section.append(el('h4', '', review.title));
        const metrics = el('dl', 'volt-ai-review-metrics');
        for (const metric of review.metrics.slice(0, 12)) {
            // Match the loadout cards' display precision; keep raw server values.
            const digits = metric.digits ?? (metric.key === 'power' ? 1 : 0);
            const number = value => Number.isFinite(value) ? value.toLocaleString(english() ? 'en-US' : 'ko-KR', { maximumFractionDigits: digits }) : '—';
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
            if (!['loadout', 'ship', 'planner'].includes(action.action) || !/^[a-z0-9_-]{1,100}$/.test(action.shipId || '')) continue;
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
        return t('ai.age.days', { n: Math.floor(minutes / 1440).toLocaleString() });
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

    // 답 하나를 그린다. final 이 아니면(스트림의 blocks 단계) 설명이 올 자리에 진행 문구를 둔다.
    function renderAnswer(article, data, final) {
        const prose = typeof data.prose === 'string' && data.prose ? data.prose : (typeof data.aiNote === 'string' && data.aiNote ? data.aiNote : '');
        const fresh = message('ai', final && data.intent !== 'refusal' ? (prose ? 'assisted' : 'data') : null);
        const bubble = bubbleOf(fresh);
        const seenLinks = new Set();
        if (prose) {
            const note = el('div', 'volt-ai-note');
            note.append(el('span', 'volt-ai-note-label', t('ai.proseLabel')), el('p', 'volt-ai-note-text', prose));
            bubble.append(note);
        } else if (!final) {
            bubble.append(statusLine('ai.status.explain'));
        }
        const blocks = renderBlocks(data.blocks, seenLinks);
        if (blocks.childElementCount) bubble.append(blocks);
        else if (data.answer) bubble.append(el('p', 'volt-ai-plain', strings(data.answer)));
        appendReview(bubble, data.review, data.actions);
        const links = linkButtons(data.links, seenLinks);
        if (links) bubble.append(links);
        const sources = sourcesFooter(data.sources, data.freshness);
        if (sources) fresh.append(sources);
        if (final && Array.isArray(data.suggestions) && data.suggestions.length) {
            const chips = el('div', 'volt-ai-suggestions');
            chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', t('ai.suggest'));
            chips.append(el('span', 'volt-ai-suggestions-title', t('ai.suggest')));
            for (const suggestion of data.suggestions.slice(0, 3)) {
                if (typeof suggestion !== 'string' || !suggestion.trim()) continue;
                chips.append(button('volt-ai-chip', suggestion, () => ask(suggestion, true)));
            }
            if (chips.childElementCount > 1) fresh.append(chips);
        }
        article.className = fresh.className;
        article.replaceChildren(...fresh.childNodes);
    }

    function errorKind(status, data) {
        if (status !== 429) return String(status);
        const code = strings(data?.code);
        const text = strings(data?.error);
        if (code === 'rate' || /잦|too many|frequent/i.test(text)) return '429.rate';
        if (code === 'daily' || code === 'user-daily' || /오늘|내일|today|tomorrow/i.test(text)) return '429.daily';
        return '429';
    }

    function renderError(article, kind, retry) {
        const known = ['400', '401', '403', '429', '429.rate', '429.daily', '500', '503', 'network'];
        const key = known.includes(kind) ? kind : '500';
        article.className = 'volt-ai-message is-error';
        const bubble = el('div', 'volt-ai-message-bubble');
        bubble.setAttribute('role', 'alert');
        const text = t(`ai.error.${key}`);
        bubble.append(el('p', 'volt-ai-plain', text));
        const actions = el('div', 'volt-ai-error-actions');
        if (['500', 'network', '429.rate'].includes(key) && retry) actions.append(button('volt-ai-chip volt-ai-retry', t('ai.retry'), retry));
        if (key === '401') { const login = el('a', 'volt-ai-login-link', t('ai.login')); login.href = '/auth/discord/login'; actions.append(login); }
        if (key === '403') actions.append(siteLink('volt-ai-login-link', t('ai.join'), '#join'));
        if (key === '503') actions.append(siteLink('volt-ai-login-link', t('ai.notices'), '#notices'));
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

    async function requestAnswer(payload, onProgress) {
        const response = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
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
        const response = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(15000) });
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
        setBusy(true);
        answer.className = 'volt-ai-message is-pending';
        answer.replaceChildren(el('span', 'volt-ai-message-meta', 'VOLT AI'), el('div', 'volt-ai-message-bubble'));
        bubbleOf(answer).append(statusLine('ai.status.reading'));
        scrollToEnd();
        announce(t('ai.live.sent'));
        const retry = () => { if (!state.sending && ready()) deliver(text, answer); };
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
                    renderAnswer(answer, data, false);
                }
            });
            if (!result.ok) {
                renderError(answer, errorKind(result.status, result.data), retry);
                if (result.status === 401) applyPhase('loggedOut', true);
                else if (result.status === 403) applyPhase('nonMember', true);
                return;
            }
            if (state.contextVersion === contextVersion) {
                state.history = [...state.history, text].slice(-MAX_HISTORY);
                state.token = typeof result.data.state === 'string' && result.data.state ? result.data.state : null;
            }
            renderAnswer(answer, result.data, true);
            announce(t('ai.live.answer', { text: strings(result.data.prose || result.data.answer).replace(/\s+/g, ' ').slice(0, 160) }));
        } catch (_error) {
            renderError(answer, 'network', retry);
        } finally {
            setBusy(false);
            scrollToTurn(answer.previousElementSibling?.classList.contains('is-user') ? answer.previousElementSibling : answer);
        }
    }

    // 질문 하나를 보낸다. fromChip: 예시나 이어 묻기 버튼에서 온 경우(입력창을 건드리지 않는다).
    function ask(text, fromChip) {
        const question = strings(text).trim().slice(0, MAX_INPUT);
        if (!question || !ready() || state.sending) return false;
        const container = log();
        if (!container) return false;
        if (!state.turns) container.replaceChildren();
        removeSuggestions();
        state.turns += 1;
        const user = message('user');
        bubbleOf(user).textContent = question;
        const answer = message('ai');
        container.append(user, answer);
        if (fromChip) {
            // 누른 버튼이 사라지므로 초점을 옮긴다. 손가락으로 쓰는 기기에서는 자판이 올라오지 않게 대화 영역에 둔다.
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
                card.append(button('volt-ai-example', question, () => ask(question, true)));
            }
            grid.append(card);
        }
        empty.append(grid);
        container.replaceChildren(empty);
        container.scrollTop = 0;
    }

    function renderGate(phase) {
        const container = log();
        if (!container) return;
        const gate = el('div', `volt-ai-gate is-${phase}`);
        if (phase === 'loading') {
            gate.append(statusLine('ai.mode.loading'));
        } else {
            gate.append(el('p', 'volt-ai-gate-text', t(`ai.gate.${phase}`)));
            const actions = el('div', 'volt-ai-error-actions');
            if (phase === 'loggedOut') { const login = el('a', 'volt-ai-login-link', t('ai.login')); login.href = '/auth/discord/login'; actions.append(login); }
            if (phase === 'nonMember') actions.append(siteLink('volt-ai-login-link', t('ai.join'), '#join'));
            if (phase === 'off') actions.append(siteLink('volt-ai-login-link', t('ai.notices'), '#notices'));
            if (phase === 'offline') actions.append(button('volt-ai-chip volt-ai-retry', t('ai.retry'), load));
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

    function updateControls() {
        const input = byId('volt-ai-input');
        const send = byId('volt-ai-send');
        const newChat = byId('volt-ai-new-chat');
        const usable = ready();
        if (input) {
            input.disabled = !usable; // 기다리는 동안에도 다음 질문을 미리 적을 수 있다
            input.maxLength = MAX_INPUT;
            input.placeholder = t(`ai.placeholder.${usable ? 'ready' : state.phase === 'offline' ? 'off' : state.phase}`);
        }
        if (send) send.disabled = !usable || state.sending;
        if (newChat) newChat.disabled = !usable || state.sending;
    }

    function setupForm() {
        const form = byId('volt-ai-form');
        const input = byId('volt-ai-input');
        if (!form || !input) return;
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!ready() || state.sending) return;
            const text = input.value.trim();
            if (!text) return;
            if (ask(text, false)) { input.value = ''; updateCounter(); }
        });
        input.addEventListener('keydown', (event) => {
            // 한글 조합 중의 Enter는 글자를 확정하는 키다. 보내지 않는다.
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            form.requestSubmit();
        });
        input.addEventListener('input', updateCounter);
        byId('volt-ai-new-chat')?.addEventListener('click', () => {
            if (!ready() || state.sending) return;
            clearContext();
            renderEmpty();
            announce(t('ai.live.reset'));
            input.focus();
        });
    }

    // ---------- 상태 ----------

    function applyPhase(phase, keepLog) {
        state.phase = phase;
        byId('ai')?.setAttribute('data-ai-phase', phase);
        const badge = { ready: 'beta', loading: 'beta', off: 'off', loggedOut: 'members', nonMember: 'members', offline: 'offline' }[phase];
        const badgeNode = byId('volt-ai-badge');
        if (badgeNode) badgeNode.textContent = t(`ai.badge.${badge}`);
        const modeText = byId('volt-ai-mode-text');
        if (modeText) modeText.textContent = t(phase === 'ready' ? (state.assisted ? 'ai.mode.assisted' : 'ai.mode.data') : `ai.mode.${phase}`);
        updateControls();
        updateCounter();
        renderContext();
        if (keepLog) return;
        if (phase === 'ready') { if (!state.turns) renderEmpty(); } else renderGate(phase);
    }

    async function load() {
        applyPhase('loading');
        let config; let auth;
        try {
            [config, auth] = await Promise.all([fetchJson('/api/ai/chat'), fetchJson('/auth/me')]);
        } catch (_error) { applyPhase('offline'); return; }
        if (!config.ok || !auth.ok) { applyPhase('offline'); return; }
        state.assisted = config.data.mode === 'assisted';
        if (!config.data.enabled) { applyPhase('off'); return; }
        if (!auth.data.logged_in) { applyPhase('loggedOut'); return; }
        applyPhase(auth.data.user?.roles?.length ? 'ready' : 'nonMember');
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
