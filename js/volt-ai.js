// VOLT AI (M1) — 도구 기반 어시스턴트 프런트.
// 모델·키에 직접 접근하지 않는다: 모든 요청은 /api/ai/chat 단일 관문.
// 대화는 저장하지 않으며(새로고침 시 초기화), 렌더는 전부 DOM API(textContent)로만 한다.
(function () {
    'use strict';

    const state = { enabled: false, assisted: false, loggedIn: false, signedIn: false, authKnown: false, sending: false, history: [], context: null, contextLabel: '', contextVersion: 0 };
    const CONTEXT_KEY = 'volt-ai-selected-context';

    const english = () => window.VOLT_I18N?.getLang() === 'en';
    const tr = (ko, en) => english() ? en : ko;
    const intro = () => state.assisted
        ? tr(INTRO_MEMBER + ' 질문과 조회 결과가 Cloudflare AI로 전달되니 개인정보·비밀번호는 입력하지 마세요. 대화는 새로고침하면 초기화됩니다.', INTRO_MEMBER_EN + ' Questions and retrieved records are sent to Cloudflare AI, so do not enter personal information or passwords. Conversations reset on refresh.')
        : tr(INTRO_MEMBER + ' 대화는 새로고침하면 초기화됩니다.', INTRO_MEMBER_EN + ' Conversations reset on refresh.');

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function messagesContainer() { return document.getElementById('volt-ai-messages'); }

    // AbortSignal.timeout 이 없는 브라우저(iOS 15.0~15.3)용 대체.
    function timeoutSignal(ms) {
        if (window.VOLT_HELPER?.timeoutSignal) return window.VOLT_HELPER.timeoutSignal(ms);
        if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
        const controller = new AbortController();
        window.setTimeout(() => controller.abort(), ms);
        return controller.signal;
    }

    function clearContext() {
        state.context = null; state.contextLabel = ''; state.contextVersion += 1; state.history = [];
        try { sessionStorage.removeItem(CONTEXT_KEY); } catch (_error) { /* optional handoff */ }
        renderContext();
    }
    function openContext(context, label) {
        state.context = JSON.parse(JSON.stringify(context));
        state.contextLabel = String(label || '').slice(0, 150);
        state.contextVersion += 1; state.history = [];
        try { sessionStorage.setItem(CONTEXT_KEY, JSON.stringify({ context: state.context, label: state.contextLabel })); } catch (_error) { /* optional handoff */ }
        renderContext();
        if (state.loggedIn && !state.sending) clearLog(intro());
        const input = document.getElementById('volt-ai-input');
        if (input && !state.sending) input.value = context.kind === 'journey' ? tr('현재 계획의 선택 조건과 다음 단계를 검토해 줘', 'Review the current plan, its inputs and next steps') : tr('현재 구성의 장단점과 전력 상태를 검토해 줘', 'Review the current build, its trade-offs and power state');
    }
    function renderContext() {
        let panel = document.getElementById('volt-ai-context');
        if (!panel) {
            panel = el('section', 'volt-ai-context'); panel.id = 'volt-ai-context';
            messagesContainer()?.before(panel);
        }
        panel.replaceChildren(); panel.hidden = !state.context;
        if (!state.context) return;
        const journey = state.context.kind === 'journey';
        const description = journey ? tr(`연결된 계획 · ${state.context.origin === 'trade' ? `운송 입력 ${state.context.cargoScu ?? '—'}\u00a0SCU` : state.context.origin === 'craft' ? '제작 재료' : state.context.origin === 'mining' ? '채광 장소' : '함선·장착 구성'}`, `Connected plan · ${state.context.origin} · ${state.context.cargoScu ?? '—'}\u00a0SCU`)
            : state.context.kind === 'loadout' ? tr(`로드아웃 · 구성 ${state.context.slot}`, `Loadout · build ${state.context.slot}`)
            : state.context.kind === 'trade' ? tr(`운송 준비 · 기본 구성 · 입력 ${state.context.cargoScu}\u00a0SCU`, `Hauling preparation · stock build · input ${state.context.cargoScu}\u00a0SCU`) : tr('함선DB · 기본 구성', 'Ship DB · stock build');
        const heading = el('div', 'volt-ai-context-heading');
        heading.append(el('strong', '', state.contextLabel || state.context.shipId || state.context.ship), el('span', '', description));
        const remove = el('button', 'btn btn-secondary', tr('선택 해제', 'Clear selection')); remove.type = 'button'; remove.disabled = state.sending; remove.addEventListener('click', clearContext);
        heading.append(remove); panel.append(heading);
        panel.append(el('p', '', journey ? tr('가져온 함선·장착 구성·자금·상품·채광·제작 선택입니다. 전송하면 게임 자료와 시세를 서버에서 다시 확인합니다. 화면에서 조건을 바꿨다면 AI 버튼으로 다시 가져오세요.', 'This snapshot includes ship, equipment, budget, commodity, mining and crafting choices. Sending rechecks game data and prices on the server. Bring it here again after changing your choices.') : state.context.kind === 'loadout'
            ? tr('이동할 때 선택한 구성입니다. 전송하면 장착·전원·A/B 정보를 서버에서 다시 계산합니다. 편집 후 다시 가져오면 최신 구성이 반영됩니다.', 'This is the selection captured when you came here. Sending recalculates equipment, power and A/B choices on the server. Bring it here again after editing.')
            : tr('선택한 함선의 기본 장비 구성을 검토합니다. 교체한 장비나 A/B 구성은 로드아웃 화면의 AI 버튼으로 가져오세요.', 'Reviews the selected ship’s stock equipment. To review edited equipment or A/B builds, use the AI button in Loadout.')));
        const prompts = el('div', 'volt-ai-context-prompts');
        const questions = journey ? [tr('현재 계획과 다음 단계 검토', 'Review the plan and next steps'), tr('현재 계획에서 확인이 필요한 부분', 'What needs checking in this plan?')] : [tr('현재 구성의 장단점 검토', 'Review this build'), tr('현재 전력과 실드 상태 설명', 'Explain current power and shields'), tr('현재 구성과 비교 구성의 차이', 'Compare the current and reference builds')];
        if (journey) {
            const summary = [];
            if (state.context.loadout) summary.push(tr(`장착 구성 ${state.context.loadout.slot}`, `Equipment build ${state.context.loadout.slot}`));
            if (state.context.budget !== null) summary.push(`${Number(state.context.budget).toLocaleString(english() ? 'en-US' : 'ko-KR')}\u00a0aUEC`);
            if (state.context.quantity !== null) summary.push(`${Number(state.context.quantity).toLocaleString(english() ? 'en-US' : 'ko-KR')}\u00a0SCU`);
            if (state.context.crafts?.length) summary.push(tr(`제작 부품 ${state.context.crafts.length}종`, `${state.context.crafts.length} craft items`));
            panel.append(el('p', '', summary.join(' · ')));
        }
        for (const question of questions) {
            const button = el('button', '', question); button.type = 'button'; button.disabled = state.sending || !state.loggedIn;
            button.addEventListener('click', () => { const input = document.getElementById('volt-ai-input'); input.value = question; input.focus(); });
            prompts.append(button);
        }
        panel.append(prompts);
    }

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
                value.append(el('span', `loadout-change is-${favorable ? 'good' : 'bad'}`, `${diff > 0 ? '+' : '−'}${number(Math.abs(diff))} · ${favorable ? tr('유리', 'favorable') : tr('불리', 'unfavorable')}`));
            }
            cell.append(value);
            metrics.append(cell);
        }
        section.append(metrics, el('h4', '', tr('확인할 점', 'Things to check')));
        const checks = el('ul', 'volt-ai-review-checks');
        for (const check of review.checks.slice(0, 24)) {
            const li = el('li', check.kind === 'warning' ? 'is-warning' : '');
            li.append(el('strong', '', check.title), el('p', '', check.detail)); checks.append(li);
        }
        section.append(checks);
        const links = el('div', 'volt-tool-links');
        for (const action of (actions || []).slice(0, 4)) {
            if (['trade', 'mining', 'craft'].includes(action.action)) {
                links.append(buttonForJourney(action)); continue;
            }
            if (!['loadout', 'ship', 'planner'].includes(action.action) || !/^[a-z0-9_-]{1,100}$/.test(action.shipId || '')) continue;
            const button = el('button', '', action.label); button.type = 'button';
            button.addEventListener('click', () => window.VOLT_TOOLS?.open?.(action.action, action.shipId)); links.append(button);
        }
        section.append(links); bubble.append(section);
    }
    function buttonForJourney(action) {
        const button = el('button', '', action.label); button.type = 'button';
        button.addEventListener('click', () => window.VOLT_JOURNEY?.open?.(action.action === 'trade' ? 'planner' : action.action)); return button;
    }

    function appendMessage(who, text) {
        const container = messagesContainer();
        if (!container) return null;
        const article = el('article', `volt-ai-message${who === 'user' ? ' is-user' : ''}`);
        article.append(el('span', 'volt-ai-message-meta', who === 'user' ? tr('나', 'You') : 'VOLT AI'));
        article.append(el('div', 'volt-ai-message-bubble', text));
        container.append(article);
        container.scrollTop = container.scrollHeight;
        return article;
    }

    // 출처 카드 — 수치의 근거(도구 데이터)와 조회 시각을 항상 함께 보여준다 (M1 원칙).
    function appendSources(article, sources, freshness) {
        if (!article || (!sources?.length && !freshness)) return;
        const footer = el('div', 'volt-ai-sources');
        for (const source of sources || []) {
            const card = el('a', 'volt-ai-source-card');
            if (typeof source.url === 'string' && /^#[a-z-]+$/.test(source.url)) card.href = source.url;
            card.append(el('span', 'volt-ai-source-label', source.label));
            if (source.detail) card.append(el('span', 'volt-ai-source-detail', source.detail));
            footer.append(card);
        }
        if (freshness) {
            const status = freshness.status === 'unavailable' ? tr('데이터 연결 불가', 'Data unavailable') : (freshness.at ? `${tr('기준', 'As of')} ${formatTime(freshness.at)}` : tr('기준 시각 없음', 'Timestamp unavailable'));
            if (status) footer.append(el('span', `volt-ai-freshness${freshness.status === 'unavailable' ? ' is-unavailable' : ''}`, `${freshness.label} · ${status}`));
        }
        article.append(footer);
    }

    function formatTime(iso) {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return iso;
        return date.toLocaleString(english() ? 'en-GB' : 'ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    function clearLog(introText) {
        const container = messagesContainer();
        if (!container) return;
        container.replaceChildren();
        appendMessage('ai', introText);
    }

    // 첫 안내는 휴대폰 첫 화면에서 입력 칸과 빠른 질문이 보이도록 두세 문장으로 줄인다.
    const INTRO_MEMBER = 'VOLT AI입니다. 함선 추천·비교, UEX 시세, 일정·공지를 VOLT 자료에서 찾아 출처와 기준 시각을 함께 알려 드립니다. 다른 화면의 AI 단추로 지금 고른 내용을 가져와 검토할 수도 있습니다.';
    const INTRO_MEMBER_EN = 'This is VOLT AI. It answers ship recommendations and comparisons, UEX prices, events and notices from VOLT data, with sources and timestamps. Use the AI button on other screens to bring your current selection here for review.';

    function setControlsEnabled(enabled) {
        const input = document.getElementById('volt-ai-input');
        const send = document.getElementById('volt-ai-send');
        const newChat = document.getElementById('volt-ai-new-chat');
        [input, send, newChat].forEach((control) => {
            if (!control) return;
            control.disabled = !enabled;
            if (enabled) control.removeAttribute('title');
        });
        if (input && enabled) input.placeholder = tr('예: 화물 함선 추천', 'Try: recommend cargo ships');
    }

    // 화면 배지(제목 · 대화 머리)와 메뉴 배지가 같은 상태를 말하게 한다: 꺼져 있으면 '준비 중', 켜져 있으면 '베타'.
    // 손님에게는 화면 배지만 '함대원 전용'으로 바꾸고, 메뉴 배지는 기능의 상태(베타)를 그대로 둔다.
    function setBadges(text, navText = text) {
        document.querySelectorAll('.volt-ai-status-badge, .volt-ai-chat-badge').forEach((badge) => { badge.textContent = text; });
        document.querySelectorAll('a[href="#ai"] .nav-soon-tag').forEach((badge) => { badge.textContent = navText; });
    }
    const betaText = () => tr('베타', 'BETA');
    const soonText = () => tr('준비 중', 'Coming soon');

    function setSubtitle(text) {
        const subtitle = document.querySelector('.volt-ai-chat-subtitle');
        if (subtitle) subtitle.textContent = text;
    }

    async function fetchJson(url, options) {
        const response = await fetch(url, { ...options, signal: timeoutSignal(30000) });
        const data = await response.json().catch(() => ({}));
        return { status: response.status, ok: response.ok, data };
    }

    const ERROR_MESSAGES = {
        401: 'Discord 로그인 후 이용할 수 있습니다. 상단 메뉴에서 로그인해 주세요.',
        429: '요청 한도에 도달했습니다. 잠시 후(또는 내일) 다시 시도해 주세요.',
        503: 'VOLT AI가 현재 비활성화되어 있습니다. 공지를 확인해 주세요.'
    };

    async function sendMessage(message) {
        if (state.sending) return;
        state.sending = true;
        const contextVersion = state.contextVersion;
        renderContext();
        const send = document.getElementById('volt-ai-send');
        if (send) send.disabled = true;
        document.getElementById('volt-ai-new-chat').disabled = true;
        appendMessage('user', message);
        const pending = appendMessage('ai', tr('확인 중…', 'Checking…'));
        try {
            const result = await fetchJson('/api/ai/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ message, lang: english() ? 'en' : 'ko', history: state.history, ...(state.context ? { context: state.context } : {}) })
            });
            const bubble = pending?.querySelector('.volt-ai-message-bubble');
            if (!result.ok) {
                if (bubble) bubble.textContent = english() ? ({ 401: 'Please sign in with Discord.', 403: 'Discord membership is required.', 429: 'Request limit reached. Please try again later.', 503: 'VOLT AI is currently unavailable.' }[result.status] || 'Request failed. Please try again later.') : (ERROR_MESSAGES[result.status] || result.data.error || '요청에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                return;
            }
            if (state.contextVersion === contextVersion) state.history = [...state.history, message].slice(-3);
            if (bubble) bubble.textContent = result.data.answer || '';
            if (bubble && Array.isArray(result.data.compareIds)) {
                const ids = result.data.compareIds;
                if (result.data.compareChoices?.length && ids.length) {
                    const select = el('select');
                    const prompt = tr('비교할 F7C 기종 선택', 'Choose an F7C variant');
                    select.setAttribute('aria-label', prompt);
                    select.add(new Option(prompt, ''));
                    for (const id of result.data.compareChoices) select.add(new Option(id.replaceAll('-', ' ').toUpperCase(), id));
                    select.addEventListener('change', () => {
                        if (select.value) window.VOLT_TOOLS?.open('compare-ships', [...ids, select.value]);
                    });
                    bubble.append(select);
                } else if (ids.length >= 2) {
                    const button = el('button', 'btn btn-secondary', tr('함선 비교표 열기', 'Open ship comparison'));
                    button.type = 'button';
                    button.addEventListener('click', () => window.VOLT_TOOLS?.open('compare-ships', ids));
                    bubble.append(button);
                }
            }
            appendReview(bubble, result.data.review, result.data.actions);
            // 모델 보조 설명(M1.1) — 확정 답변과 시각적으로 분리, 참고용임을 명시
            if (result.data.aiNote && bubble) {
                const note = el('div', 'volt-ai-note');
                note.append(el('span', 'volt-ai-note-label', tr('AI 해설 · 참고용', 'AI commentary · reference only')));
                note.append(el('p', 'volt-ai-note-text', result.data.aiNote));
                bubble.append(note);
            } else if (state.assisted && result.data.sources?.length && bubble) {
                bubble.append(el('div', 'volt-ai-note', tr('이번 답변은 조회 데이터로 안내합니다. AI 해설은 한도·연결·검증 상태에 따라 생략될 수 있습니다.', 'This answer uses retrieved data. AI commentary may be omitted due to limits, connectivity or validation.')));
            }
            appendSources(pending, result.data.sources, result.data.freshness);
        } catch (_error) {
            const bubble = pending?.querySelector('.volt-ai-message-bubble');
            if (bubble) bubble.textContent = tr('연결이 지연되거나 끊겼습니다. 잠시 후 다시 시도해 주세요.', 'The connection timed out or failed. Please try again.');
        } finally {
            state.sending = false;
            setControlsEnabled(state.loggedIn);
            renderContext();
        }
    }

    function setupForm() {
        const form = document.getElementById('volt-ai-form');
        const input = document.getElementById('volt-ai-input');
        if (!form || !input) return;
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!state.enabled || !state.loggedIn || state.sending) return;
            const message = input.value.trim();
            if (!message) return;
            input.value = '';
            sendMessage(message);
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                form.requestSubmit();
            }
        });
        const newChat = document.getElementById('volt-ai-new-chat');
        if (newChat) newChat.addEventListener('click', () => { clearContext(); clearLog(intro()); });
    }

    async function init() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(CONTEXT_KEY) || 'null');
            if (saved?.context && ['loadout', 'ship', 'trade', 'journey'].includes(saved.context.kind) && JSON.stringify(saved.context).length <= 100000) { state.context = saved.context; state.contextLabel = String(saved.label || '').slice(0, 150); }
        } catch (_error) { /* optional handoff */ }
        renderContext();
        // 범위 외 컨트롤(이미지/음성/기록/설정)은 MVP에서 비활성 유지
        ['volt-ai-image-button', 'volt-ai-voice-button', 'volt-ai-file', 'volt-ai-history-button', 'volt-ai-settings-button']
            .forEach((id) => { const control = document.getElementById(id); if (control) { control.disabled = true; control.hidden = true; } });

        // 비활성일 때도 제출은 막는다(2차 방어). 활성화되면 setupForm 이 실제 제출을 처리한다.
        document.getElementById('volt-ai-form')?.addEventListener('submit', (event) => { if (!state.enabled) event.preventDefault(); });
        // 상태 조회(/api/ai/chat)와 로그인 확인은 AI 화면을 처음 열 때 한다 — 첫 화면에서 부르지 않는다.
        const section = document.getElementById('ai');
        if (!section) return;
        const onShow = () => {
            if (!section.classList.contains('active')) return;
            if (!activation) activation = activate();
            else if (state.enabled && !state.authKnown && !authChecking) recheckAuth();
        };
        new MutationObserver(onShow).observe(section, { attributes: true, attributeFilter: ['class'] });
        onShow();
    }

    let activation = null;
    let authChecking = false;
    let formReady = false;
    let disabledLangHooked = false;

    async function activate() {
        const config = await fetchJson('/api/ai/chat').catch(() => null);
        if (!config || !config.ok || !config.data.enabled) {
            // 비활성 — 기존 '준비 중' 마크업 그대로 유지하고, 배지(메뉴 포함)도 모두 '준비 중'으로 맞춘다. 연결 실패였다면 다음에 화면을 열 때 다시 묻는다.
            if (!config) activation = null;
            if (!state.enabled) setBadges(soonText());
            if (!disabledLangHooked) {
                disabledLangHooked = true;
                window.VOLT_I18N?.onChange(() => { if (!state.enabled) setBadges(soonText()); });
            }
            return;
        }
        state.enabled = true;
        state.assisted = config.data.mode === 'assisted';
        document.getElementById('ai')?.classList.add('is-data-beta');
        await readAuth();
        if (!formReady) {
            formReady = true;
            setupForm();
            window.VOLT_I18N?.onChange(() => {
                renderState(false);
                if (state.loggedIn && !state.history.length && !state.sending) clearLog(intro());
            });
        }
        renderState();
    }

    // 로그인 상태: main.js 가 이미 확인했으면 그 값을 쓰고(두 번째 /auth/me 생략), 아니면 직접 묻는다.
    // 일시적인 실패(네트워크·5xx)는 "멤버 전용"으로 단정하지 않고 다시 확인할 수 있게 둔다.
    async function readAuth() {
        const known = window.VOLT_APP?.getAuth?.();
        if (known?.status === 'ready') {
            state.loggedIn = Boolean(known.loggedIn && known.roles?.length);
            state.signedIn = Boolean(known.loggedIn);
            state.authKnown = true;
            return;
        }
        const auth = await fetchJson('/auth/me').catch(() => null);
        if (auth && (auth.ok || auth.status === 401)) {
            state.loggedIn = Boolean(auth.data?.logged_in && auth.data.user?.roles?.length);
            state.signedIn = Boolean(auth.data?.logged_in);
            state.authKnown = true;
        } else {
            state.loggedIn = false;
            state.signedIn = false;
            state.authKnown = false;
        }
    }

    async function recheckAuth() {
        authChecking = true;
        try { await readAuth(); } finally { authChecking = false; }
        renderState();
    }

    // 손님 화면: 대화 흉내 없이 "무엇을 해 주는지 · 함대원 전용 · 로그인/가입" 만 보여 준다.
    // 항목은 실제로 답할 수 있는 것만 적는다(functions/_shared/ai-tools.js 의 도구 목록과 같다).
    function renderGuestIntro() {
        const container = messagesContainer();
        if (!container) return;
        const card = el('section', 'volt-ai-guest');
        card.setAttribute('aria-label', tr('VOLT AI 안내', 'About VOLT AI'));
        const list = el('ul', 'volt-ai-guest-list');
        const topics = english()
            ? ['Ship recommendations and comparisons', 'Trade prices and hauling plans', 'Mining and crafting plans, loadout reviews', 'Fleet events and notices']
            : ['함선 추천과 비교', '무역 시세와 운송 계획', '채광·제작 계획과 장착 구성 검토', '함대 일정과 공지'];
        for (const topic of topics) list.append(el('li', '', topic));
        const notice = el('p', 'volt-ai-guest-notice');
        notice.append(el('strong', '', tr('함대원 전용', 'Fleet members only')));
        notice.append(state.signedIn
            ? tr(' 기능입니다. 로그인은 되어 있지만 함대원 역할이 아직 없습니다. 가입 안내를 확인해 주세요.', '. You are signed in, but your account has no fleet member role yet. See how to join.')
            : tr(' 기능입니다. Discord로 로그인하면 바로 쓸 수 있습니다.', '. Sign in with Discord to start using it.'));
        const actions = el('div', 'volt-ai-guest-actions');
        if (!state.signedIn) {
            const login = el('a', 'btn btn-primary volt-ai-login-link', tr('Discord 로그인 →', 'Sign in with Discord →'));
            login.href = '/auth/discord/login';
            actions.append(login);
        }
        const join = el('a', `btn ${state.signedIn ? 'btn-primary' : 'btn-secondary'} volt-ai-join-link`, tr('함대 가입 안내 보기', 'How to join the fleet'));
        join.href = '#join';
        actions.append(join);
        card.append(
            el('h3', 'volt-ai-guest-title', tr('VOLT AI가 하는 일', 'What VOLT AI does')),
            el('p', 'volt-ai-guest-lead', tr('이 사이트에 있는 자료에서 답을 찾아 알려 주는 도우미입니다. 숫자를 지어내지 않고, 어디서 가져온 값인지 함께 보여 줍니다.',
                'An assistant that answers from this site’s own data. It does not make numbers up, and every answer shows where the figures came from.')),
            list, notice, actions
        );
        container.replaceChildren(card);
        // 잠긴 단추에 남아 있던 "준비 중입니다" 풍선말을 실제 이유로 바꾼다.
        const reason = state.signedIn ? tr('함대원만 사용할 수 있습니다', 'Fleet members only') : tr('로그인 후 사용할 수 있습니다', 'Sign in to use this');
        document.querySelectorAll('#volt-ai-send, #volt-ai-new-chat, #ai .volt-ai-example').forEach((control) => { control.title = reason; });
    }

    function renderState(reset = true) {
        renderContext();
        const subtitle = state.assisted
            ? tr('AI 해설 베타 · 출처 있는 데이터에 짧은 설명을 더합니다.', 'AI commentary beta · Sourced data with a little more context.')
            : tr('데이터 기반 베타 · 함선, 시세, 일정과 공지를 출처와 함께 확인하세요.', 'Data-based beta · Ships, prices, events and notices, with sources.');
        // 손님(로그인 전·함대원 역할 없음)에게는 "무엇을 하는 화면인지 · 누가 쓸 수 있는지"를 먼저 말한다.
        const guest = !state.loggedIn && state.authKnown;
        // 손님 안내는 대화 칸 안에서 따로 스크롤하지 않고 한 번에 다 보이게 한다(css .volt-ai.is-guest).
        document.getElementById('ai')?.classList.toggle('is-guest', guest);
        const heading = document.querySelector('#ai .section-header p');
        if (heading) heading.textContent = guest ? tr('사이트 자료에서 답을 찾아 주는 도우미 · 함대원 전용', 'Answers from this site’s own data · Fleet members only') : subtitle;
        // 안쪽 머리의 설명은 화면 제목 아래 설명과 같은 말이라 손님 화면에서는 한 번만 보여 준다.
        setSubtitle(guest ? '' : subtitle);
        setBadges(guest ? tr('함대원 전용', 'MEMBERS ONLY') : betaText(), betaText());
        const input = document.getElementById('volt-ai-input');
        if (input) input.maxLength = 500;
        const sidebar = document.querySelector('.volt-ai-sidebar');
        document.querySelectorAll('#ai .volt-ai-example').forEach((node) => { node.remove(); });
        const examples = english() ? ['Recommend cargo ships', 'Gold prices', 'Upcoming events', 'Recent notices'] : ['화물 함선 추천', '금 시세', '다가오는 일정', '최근 공지'];
        for (const question of examples) {
            const button = el('button', 'volt-ai-tool-button volt-ai-example', question);
            button.type = 'button';
            button.disabled = !state.loggedIn;
            button.addEventListener('click', () => {
                if (state.sending || !input) return;
                input.value = question;
                input.focus();
            });
            sidebar?.append(button);
        }
        placeExamples();
        setControlsEnabled(state.loggedIn && !state.sending);
        if (!state.loggedIn && !state.authKnown) {
            if (input) input.placeholder = tr('로그인 확인 실패', 'Sign-in check failed');
            clearLog(tr('로그인 상태를 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.', 'Sign-in status could not be confirmed. Check your connection and try again.'));
            const retry = el('button', 'btn btn-secondary', tr('다시 확인', 'Check again'));
            retry.type = 'button';
            retry.disabled = authChecking;
            retry.addEventListener('click', () => { if (!authChecking) recheckAuth(); });
            messagesContainer()?.lastElementChild?.querySelector('.volt-ai-message-bubble')?.append(document.createElement('br'), retry);
            return;
        }
        if (!state.loggedIn) {
            if (input) input.placeholder = tr('로그인 후 이용하세요', 'Sign in to continue');
            renderGuestIntro();
            return;
        }
        if (reset) clearLog(intro());
    }

    // 휴대폰(768px 이하)에서는 빠른 질문 단추가 대화 칸 전체 아래(도구 묶음)로 밀려 처음 온 사람이 보지 못한다.
    // 함대원 화면에서는 입력 칸 바로 위의 한 줄(가로로 이어지는 단추 줄)로 옮기고, 넓은 화면에서는 옆 도구 묶음에 둔다.
    const phoneQuery = window.matchMedia('(max-width: 768px)');
    function placeExamples() {
        const form = document.getElementById('volt-ai-form');
        const sidebar = document.querySelector('.volt-ai-sidebar');
        if (!form || !sidebar) return;
        let row = form.querySelector('.volt-ai-quick');
        const above = phoneQuery.matches && state.loggedIn;
        if (above && !row) {
            row = el('div', 'volt-ai-context-prompts volt-ai-quick');
            row.setAttribute('role', 'group');
            row.style.marginBottom = '10px';
            form.querySelector('.volt-ai-input-row')?.before(row);
        }
        if (row) row.setAttribute('aria-label', tr('빠른 질문', 'Quick questions'));
        const buttons = [...document.querySelectorAll('#ai .volt-ai-example')];
        // 입력 칸 위 줄에서는 도구 묶음용 모양(한 줄을 다 차지하는 단추) 대신 가로로 이어지는 작은 단추 모양(.volt-ai-context-prompts button)을 쓴다.
        for (const button of buttons) button.classList.toggle('volt-ai-tool-button', !above);
        if (above) row.append(...buttons);
        else {
            sidebar.append(...buttons);
            row?.remove();
        }
    }
    phoneQuery.addEventListener?.('change', () => { if (state.enabled) placeExamples(); });

    window.VOLT_AI = { openContext };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
