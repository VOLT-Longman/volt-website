/**
 * Cross-tool next actions: the "continue with your selection" bars, this-trip plan, craft plan and AI hand-off.
 * No external site's data or calculations are used.
 *
 * 이 파일은 첫 화면에 없다. 이 화면들을 그리는 탭(로드아웃 · 채광 · 무역플래너 · 무역 경로 · VOLT AI)이
 * VOLT_HELPER.loadTool 의 needs: ['journey'] 로 js/journey-calc.js 와 함께 먼저 받는다 (docs/helper-tools.md 1.1).
 * 선택 상태와 세션 저장은 첫 화면의 js/journey.js 에 있다. 여기서는 그 상태 객체(core.state)를 읽고
 * core.update 로만 고친 뒤, 같은 전역(window.VOLT_JOURNEY)에 화면 메서드를 더한다.
 */
(function () {
    'use strict';
    window.VOLT_JOURNEY?.attach?.((core) => {
        const calc = window.VOLT_JOURNEY_CALC;
        const { state, update, priceDays, currentContext } = core;
        const NBSP = '\u00a0'; // 숫자와 단위(SCU · aUEC)는 줄바꿈으로 갈라지지 않게 잇는다
        let mining = null, crafting = null, items = null, korean = null, pendingCatalog = null;
        // '제작 계획'은 채광 화면 위쪽 상자다. 그 단추로 들어왔으면 이어서 보기 줄에서 '채광'이 아니라 '제작 계획'을 켠다.
        let craftView = false;
        const tr = (ko, en) => window.VOLT_I18N?.getLang?.() === 'en' ? en : ko;
        const name = value => value?.[window.VOLT_I18N?.getLang?.() === 'en' ? 'en' : 'ko'] || value?.en || '';
        const number = value => Number.isFinite(value) ? value.toLocaleString(window.VOLT_I18N?.getLang?.() === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 3 }) : '—';
        // 함선 이름은 저장하지 않고 그릴 때마다 현재 언어로 계산한다(저장된 이름은 목록에 없는 함선의 대체값).
        const shipLabel = () => (state.shipId && window.VOLT_TOOLS?.shipName?.(state.shipId)) || state.shipLabel;
        function el(tag, text, klass) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (klass) node.className = klass; return node; }
        function button(label, action, klass = '') { const node = el('button', label, klass); node.type = 'button'; node.addEventListener('click', action); return node; }
        function note(ko, en) { return el('p', tr(ko, en), 'journey-note'); }
        // VOLT AI · 채광 화면 파일은 처음 쓸 때 받는다(VOLT_HELPER.loadTool). 이미 받았으면 바로 부른다.
        function useTool(section, global, use) {
            if (window[global]) { use(window[global]); return; }
            window.VOLT_HELPER?.loadTool?.(section).then(use).catch(() => { /* 화면이 '다시 시도'를 보여 준다 */ });
        }
        // 손님에게는 VOLT AI 가 잠겨 있다. 누르기 전에 알 수 있게 AI 단추에 '멤버 전용' 꼬리표를 단다(로그인 확인이 끝나기 전에는 달지 않는다).
        function markAi(node) {
            const guest = core.deps.isLoggedIn?.() === false;
            const tag = node.querySelector('.journey-members');
            // 앞의 빈칸: 화면 읽기가 단추 글과 꼬리표를 붙여 읽지 않게 한다(보이는 모양은 그대로).
            if (guest && !tag) node.append(el('small', ` ${tr('멤버 전용', 'Members only')}`, 'journey-members'));
            else if (!guest && tag) tag.remove();
        }
        function aiButton(label, origin, klass) {
            const node = button(label, () => ask(origin), klass);
            node.dataset.journeyAi = '';
            markAi(node);
            return node;
        }
        function onAuthChange() { for (const node of document.querySelectorAll('[data-journey-ai]')) markAi(node); }
        // 채광 화면이 마지막으로 그린 광물. AI 로 넘길 때 무엇을 넘겼는지 이름으로 보여 준다.
        let shownMineral = null;
        function ask(origin) {
            // 가격 기준일은 계산 파일(js/trade-engine.js)의 공용 선택값이다. 아직 받지 않은 화면(로드아웃)에서는 먼저 받는다.
            const run = () => {
                const context = currentContext(origin);
                const mineral = origin === 'mining' && shownMineral && shownMineral.id === state.mineralId ? name(shownMineral.name) : '';
                const label = [shipLabel(), mineral].filter(Boolean).join(' · ') || tr('현재 선택', 'Current selection');
                useTool('ai', 'VOLT_AI', (ai) => ai.openContext?.(context, label));
                window.VOLT_APP?.showSection?.('ai');
            };
            if (window.VOLT_TRADE_ENGINE || !window.VOLT_HELPER?.loadTool) run();
            else window.VOLT_HELPER.loadTool('trade-engine').then(run, run);
        }
        // 시세 패널(js/uex-panel.js)은 무역플래너 파일과 함께 처음 쓸 때 받는다. 받지 못하면 null.
        async function uexPanel() {
            if (!window.VOLT_UEX_PANEL) { try { await window.VOLT_HELPER?.loadTool?.('trade-planner'); } catch (_error) { return null; } }
            return window.VOLT_UEX_PANEL || null;
        }
        function open(section) {
            if (section === 'craft') { craftView = true; window.VOLT_APP?.showSection?.('mining'); renderBars(); showCrafts(); return; }
            if (section === 'mining') { craftView = false; window.VOLT_APP?.showSection?.('mining'); renderBars(); if (state.mineralId || state.locationId) useTool('mining', 'VOLT_MINING', (mining) => mining.open?.(state.mineralId, state.locationId)); return; }
            if (section === 'planner' && document.getElementById('logistics-ship')?.value) { window.VOLT_APP?.showSection?.('trade-planner'); renderBars(); return; }
            if (section === 'planner' && state.shipId && !window.VOLT_TOOLS?.canPlan?.(state.shipId)) {
                window.VOLT_APP?.showSection?.('trade-planner');
                core.deps.toast?.(tr('일반 화물을 운반할 함선을 별도로 골라 주세요. 채광선의 원광 공간은 일반 화물량에 포함하지 않습니다.', 'Choose a transport ship separately. Mining ore storage is not general cargo capacity.'));
                document.getElementById('logistics-ship-search')?.focus(); return;
            }
            if (state.shipId && ['ship', 'loadout', 'planner'].includes(section)) window.VOLT_TOOLS?.open?.(section, state.shipId);
            else window.VOLT_APP?.showSection?.(section === 'planner' ? 'trade-planner' : section === 'ship' ? 'ships' : section);
        }
        function renderBars() {
            // 띠의 단추가 데려가는 화면(함선DB · 로드아웃 · 무역플래너 · 채광)마다 같은 띠가 있어 계속 오갈 수 있다.
            // 로드아웃은 머리 링크 묶음이 같은 곳으로 가므로 없는 단추만 덧붙인다.
            for (const [section, hostId] of [['loadout', 'loadout-app'], ['mining', 'mining-app'], ['trade', 'logistics-ship-summary'], ['ship', 'ships-controls']]) {
                const host = document.getElementById(hostId); if (!host) continue;
                if (section === 'loadout') {
                    const links = host.querySelector('.loadout-identity > .volt-tool-links'); if (!links) continue;
                    let bar = document.getElementById('journey-loadout');
                    if (!bar) { bar = el('span', undefined, 'journey-loadout-links'); bar.id = 'journey-loadout'; links.append(bar); }
                    // '채광'은 채광 헤드가 달린 함선에서만 보인다(전투기에서 갈 곳이 아니다).
                    bar.replaceChildren(...(links.hasAttribute('data-loadout-mines') ? [button(tr('채광', 'Mining'), () => open('mining'))] : []), button(tr(`제작 계획${state.crafts.length ? ` (${state.crafts.length})` : ''}`, `Craft plan${state.crafts.length ? ` (${state.crafts.length})` : ''}`), () => open('craft')));
                    continue;
                }
                let bar = document.getElementById(`journey-${section}`);
                if (!bar) { bar = el('nav', undefined, 'journey-bar'); bar.id = `journey-${section}`; host.before(bar); }
                bar.setAttribute('aria-label', tr('선택한 정보로 이어서 보기', 'Continue with your selection'));
                bar.replaceChildren();
                // 채광 화면의 띠는 처음부터 자리를 잡는다 — 광물을 고르는 순간 생기면 보던 목록이 아래로 밀린다.
                bar.hidden = section !== 'mining' && !state.shipId && !state.mineralId && !state.crafts.length;
                if (bar.hidden) continue;
                const summary = el('div', undefined, 'journey-selection');
                summary.append(el('span', tr('이어서 보기', 'Continue')), el('strong', shipLabel() || tr('채광·제작 계획', 'Mining and crafting')));
                if (state.loadout) summary.append(el('small', tr(`장착 구성 ${state.loadout.slot} 유지`, `Equipment build ${state.loadout.slot} retained`)));
                if (section === 'trade' && document.getElementById('logistics-ship')?.value !== state.shipId) summary.append(el('small', tr(`운송 함선: ${document.getElementById('logistics-ship-search')?.value || '선택 필요'}`, `Transport: ${document.getElementById('logistics-ship-search')?.value || 'select a ship'}`)));
                bar.append(summary);
                const actions = el('div', undefined, 'journey-links');
                for (const [target, ko, en] of [['ship', '함선DB', 'Ship DB'], ['loadout', '함선 로드아웃', 'Ship Loadout'], ['planner', '무역플래너', 'Trade Planner'], ['mining', '채광', 'Mining'], ['craft', `제작 계획${state.crafts.length ? ` (${state.crafts.length})` : ''}`, `Craft plan${state.crafts.length ? ` (${state.crafts.length})` : ''}`]]) {
                    if ((target === 'ship' || target === 'loadout') && !state.shipId) continue;
                    const link = button(tr(ko, en), () => open(target));
                    if (target === (section === 'mining' && craftView ? 'craft' : section) || (target === 'planner' && section === 'trade')) link.setAttribute('aria-current', 'page');
                    actions.append(link);
                }
                actions.append(aiButton(tr('AI로 현재 계획 검토', 'Review plan with AI'), section, 'journey-primary'));
                bar.append(actions);
            }
        }
        async function catalog() {
            if (crafting && mining && items) return;
            if (!pendingCatalog) pendingCatalog = Promise.all(['/data/loadout/crafting.json', '/data/mining/mining.json', '/data/loadout/items.json', '/data/loadout/ko.json', '/data/loadout/meta.json'].map(async url => {
                // mining.json 은 1년 immutable 로 캐시되므로 캐시 버전(?v=)을 붙이는 공용 로더로 받는다(P1-3).
                if (url.startsWith('/data/mining/') && window.VOLT_HELPER?.loadJson) return window.VOLT_HELPER.loadJson(url);
                const response = await fetch(url); if (!response.ok) throw new Error('Source unavailable'); return response.json();
            })).then(([c, m, i, k, meta]) => {
                if (c.source !== 'game-files' || m.source !== 'game-files' || c.gameVersion !== m.gameVersion || c.gameVersion !== meta.gameVersion) throw new Error('Source version mismatch');
                crafting = c; mining = m; items = i.items; korean = k;
            }).finally(() => { pendingCatalog = null; });
            return pendingCatalog;
        }
        function resource(id) { return name(crafting?.resources?.[id]) || id; }
        function recipeName(id) {
            const entry = Object.entries(items || {}).find(([, item]) => item.cls === id);
            if (!entry) return tr('부품 자료 없음', 'Component unavailable');
            const [key, item] = entry;
            return (window.VOLT_I18N?.getLang?.() !== 'en' && korean?.names?.[key]) || item.name || id;
        }
        function findMineral(id) { return mining?.minerals.find(row => row.id === id || row.refined?.id === id); }
        async function addCraft(id) {
            try {
                await catalog();
                if (!Object.hasOwn(crafting.recipes, id)) return;
                const existing = state.crafts.find(row => row.id === id);
                const next = existing ? state.crafts.map(row => row.id === id ? { ...row, count: Math.min(100, row.count + 1) } : row) : [...state.crafts, { id, count: 1 }].slice(0, 30);
                update({ crafts: next });
                window.VOLT_APP?.showSection?.('mining'); showCrafts();
            } catch (_error) { core.deps.toast?.(tr('제작 자료를 불러오지 못했습니다. 다시 시도해 주세요.', 'Crafting data could not be loaded. Please retry.')); }
        }
        async function showCrafts() {
            const root = document.getElementById('mining-app'); if (!root) return;
            let panel = document.getElementById('journey-crafts');
            if (!panel) { panel = el('section', undefined, 'journey-crafts'); panel.id = 'journey-crafts'; root.before(panel); }
            panel.hidden = false; panel.replaceChildren(note('제작 자료를 불러오는 중…', 'Loading crafting data…'));
            try { await catalog(); renderCrafts(); panel.querySelector('h3')?.focus({ preventScroll: false }); }
            catch (_error) { panel.replaceChildren(note('제작 자료를 불러오지 못했습니다.', 'Crafting data could not be loaded.'), button(tr('다시 시도', 'Retry'), showCrafts)); }
        }
        function renderCrafts() {
            const panel = document.getElementById('journey-crafts'); if (!panel || !crafting) return;
            panel.replaceChildren();
            const header = el('div', undefined, 'journey-heading'), title = el('h3', tr('제작 계획 · 필요한 재료', 'Craft plan · required materials')); title.tabIndex = -1;
            header.append(title, button(tr('접기', 'Collapse'), () => { panel.hidden = true; document.getElementById('journey-mining')?.querySelector('button')?.focus(); })); panel.append(header);
            if (!state.crafts.length) { panel.append(note('로드아웃의 부품 상세 → 제작에서 부품을 추가하세요. 여러 부품에 필요한 재료를 함께 모아 보여줍니다.', 'Add parts from Loadout → component details → Crafting. Required materials are combined across parts.'), button(tr('로드아웃에서 부품 선택', 'Select components in Loadout'), () => open('loadout'))); return; }
            const list = el('div', undefined, 'journey-craft-items');
            for (const row of state.crafts) {
                const line = el('div', undefined, 'journey-craft-item'), label = recipeName(row.id);
                line.append(el('strong', label));
                const input = el('input'); input.type = 'number'; input.min = '1'; input.max = '100'; input.step = '1'; input.value = row.count; input.setAttribute('aria-label', `${label} · ${tr('제작 개수', 'quantity')}`);
                input.addEventListener('input', () => {
                    const count = Number(input.value); if (!Number.isInteger(count) || count < 1 || count > 100) return;
                    update({ crafts: state.crafts.map(item => item.id === row.id ? { ...item, count } : item) }); renderCraftMaterials(panel);
                });
                input.addEventListener('blur', () => { input.value = state.crafts.find(item => item.id === row.id)?.count || row.count; });
                line.append(input, button(tr('제거', 'Remove'), () => { update({ crafts: state.crafts.filter(item => item.id !== row.id) }); renderCrafts(); panel.querySelector('h3')?.focus(); })); list.append(line);
            }
            panel.append(list);
            renderCraftMaterials(panel);
        }
        function renderCraftMaterials(panel) {
            panel.querySelector('.journey-craft-totals')?.remove();
            const target = el('div', undefined, 'journey-craft-totals');
            const result = calc.materials(crafting, state.crafts), rows = el('div', undefined, 'journey-materials');
            for (const material of result.materials) {
                const row = el('article', undefined, 'journey-material'); row.dataset.journeyResource = material.id;
                row.append(el('strong', resource(material.id)), el('b', `${number(material.amount)}${NBSP}${material.unit === 'SCU' ? 'SCU' : tr('개', 'pieces')}`));
                const mineral = findMineral(material.id), links = el('div', undefined, 'journey-links');
                if (mineral) links.append(button(tr('채광 위치', 'Mining locations'), () => { update({ mineralId: mineral.id, locationId: '' }); useTool('mining', 'VOLT_MINING', (mining) => mining.open?.(mineral.id)); panel.hidden = true; }));
                else row.append(note('채집 장소 자료 없음', 'No verified gathering locations'));
                links.append(button(tr('판매처 확인', 'Check market'), () => marketResource(material.id, 'buy'))); row.append(links); rows.append(row);
            }
            target.append(rows, note('청사진 첫 단계 재료 합계입니다. SCU와 낱개는 따로 계산합니다. 채광량·정제 수율·제작 품질은 추정하지 않습니다.', 'Totals for the first recipe tier. SCU and pieces are kept separate. Mining yield, refining output and crafted quality are not estimated.'));
            if (result.missing.length) target.append(note('일부 청사진 자료가 없어 합계가 불완전합니다. 해당 부품을 다시 선택해 주세요.', 'Some recipes are unavailable. Totals are incomplete; please reselect those parts.'));
            target.append(aiButton(tr('AI로 재료 확보 계획 검토', 'Review material plan with AI'), 'craft', 'journey-primary')); panel.append(target);
        }
        async function marketResource(id, mode = 'sell') {
            try {
                await catalog();
                const mineral = findMineral(id), sold = mineral?.refined || mineral;
                const entry = crafting.resources[id] || sold?.name;
                const marketName = entry?.en || sold?.name?.en;
                if (!marketName) { core.deps.toast?.(tr('연결할 상품 자료가 없습니다.', 'No verified commodity mapping.')); return; }
                update({ mode, quantity: null, ...(mineral ? { mineralId: mineral.id } : {}) });
                open('planner');
                const found = await (await uexPanel())?.openCommodity?.({ name: marketName });
                if (!found) core.deps.toast?.(tr('일치하는 UEX 상품을 찾지 못했습니다. 상품명을 직접 검색해 주세요.', 'No unique UEX commodity match. Please search for the commodity.'));
                renderTradeControls();
            } catch (_error) { core.deps.toast?.(tr('상품 자료를 불러오지 못했습니다.', 'Commodity data could not be loaded.')); }
        }
        function drawMiningActions(mineral) {
            shownMineral = mineral || null;
            const detail = document.querySelector('#mining-app .mining-detail'); if (!detail || !mineral) return;
            const block = el('div', undefined, 'journey-mining-next'), sold = mineral.refined || mineral;
            block.append(el('strong', tr('채광 다음 단계', 'After mining')));
            block.append(note(mineral.refined ? `정제 후 상품: ${name(sold.name)} · 정제 수율과 시간 자료는 없습니다.` : '정제 없이 판매하는 상품입니다. 실제 보유량을 직접 입력하세요.', mineral.refined ? `Refined commodity: ${name(sold.name)} · refinery yields and times are unavailable.` : 'This commodity is sold without refining. Enter the quantity actually held.'));
            // 채광 화면이 그린 '정제소 찾기'도 같은 줄 맨 앞에 둔다 — 다음에 할 일은 이 한 묶음에만 있다.
            const links = el('div', undefined, 'journey-links'), own = detail.querySelector('.mining-detail-actions');
            if (own) { links.append(...own.children); own.remove(); }
            links.append(button(tr('팔 곳 찾기', 'Find buyers'), () => marketResource(sold.id)), button(tr('제작에 쓰는 부품 보기', 'Find recipes using this material'), () => showUses(sold.id)), aiButton(tr('AI로 채광 계획 검토', 'Review mining plan with AI'), 'mining'));
            block.append(links); detail.querySelector('header')?.after(block);
        }
        async function showUses(id) {
            await showCrafts(); const panel = document.getElementById('journey-crafts'); if (!crafting || !panel) return;
            const list = el('details', undefined, 'journey-recipe-list'); list.open = true;
            list.append(el('summary', tr(`${resource(id)}을 사용하는 부품`, `Components using ${resource(id)}`)));
            const found = Object.entries(crafting.recipes).filter(([, row]) => [...(row.m || []), ...(row.p || [])].some(([resourceId]) => resourceId === id));
            const search = el('input'); search.type = 'search'; search.placeholder = tr('부품 이름 검색', 'Search component names'); search.setAttribute('aria-label', search.placeholder);
            const results = el('div'); const render = () => {
                results.replaceChildren(); const matches = found.filter(([key]) => recipeName(key).toLowerCase().includes(search.value.toLowerCase()));
                results.append(el('p', tr(`${matches.length}개 부품`, `${matches.length} components`)));
                for (const [key] of matches.slice(0, 30)) results.append(button(`${recipeName(key)} +`, () => addCraft(key)));
                if (matches.length > 30) results.append(note('검색으로 범위를 좁혀 주세요. 앞의 30개를 표시합니다.', 'Showing the first 30. Narrow the search for more specific results.'));
            }; search.addEventListener('input', render); list.append(search, results); render(); panel.append(list); search.focus();
        }
        function mountTrade() {
            const anchor = document.getElementById('profit-selection-panel'); if (!anchor || document.getElementById('journey-trade-plan')) return;
            const panel = el('section', undefined, 'journey-trade-plan'); panel.id = 'journey-trade-plan';
            panel.append(el('h3', tr('이번 운송 계획', 'This trip')), el('div', undefined, 'journey-trade-controls'), el('div', undefined, 'journey-trade-result'));
            anchor.before(panel); renderTradeControls(); renderTrade();
        }
        // 이 칸은 좁아서(휴대폰 두 칸 배치) '(기본)' 꼬리표가 화살표 밑으로 들어간다. 고르는 값은 다른 화면과 같고 꼬리표만 뺀다.
        function fillAges(select) {
            select.replaceChildren(...window.VOLT_HELPER.priceAgeOptions(priceDays()).map(choice => { const option = el('option', choice.label.replace(/ \((?:기본|default)\)$/, '')); option.value = String(choice.value); return option; }));
            select.value = String(priceDays());
        }
        function renderTradeControls() {
            const root = document.querySelector('.journey-trade-controls'); if (!root) return;
            root.replaceChildren(); shownBudget = state.budget;
            const modeLabel = el('label', tr('거래 방식', 'Trade mode'), 'journey-mode');
            const mode = el('select'); mode.id = 'journey-trade-mode';
            for (const [value, ko, en] of [['buy', '사서 운송', 'Buy and haul'], ['sell', '이미 가진 상품 판매', 'Sell cargo already held']]) { const option = el('option', tr(ko, en)); option.value = value; mode.append(option); }
            mode.value = state.mode; mode.addEventListener('change', () => { update({ mode: mode.value }); recalculate(); }); modeLabel.append(mode); root.append(modeLabel);
            // 가격 기준은 한 번 왕복 · 여러 곳 돌기 · 시세와 같은 목록에서 고른다. 바꾸면 후보 순서와 '오래됨' 표시도 다시 그린다.
            const ageLabel = el('label', tr('가격 기준', 'Price age'));
            const ageInput = el('select'); ageInput.id = 'journey-price-age';
            fillAges(ageInput);
            ageInput.addEventListener('change', () => {
                window.VOLT_TRADE_ENGINE?.state?.set?.({ maxAgeDays: Number(ageInput.value) });
                renderTrade(); window.VOLT_UEX_PANEL?.refreshForPlannerInputs?.();
            });
            ageLabel.append(ageInput); root.append(ageLabel);
            const routes = el('a', tr('더 좋은 경로 찾기', 'Find trade routes')); routes.href = '#routes'; root.append(routes);
            for (const [key, ko, en] of [['budget', '예산 (aUEC)', 'Budget (aUEC)'], ['quantity', '운송할 양 (SCU)', 'Quantity (SCU)']]) {
                const label = el('label', tr(ko, en)), input = el('input'); input.id = `journey-${key}`; input.value = key === 'budget' ? budgetText(state.budget) : state[key] ?? '';
                if (key === 'budget') {
                    // 내 예산(공용 선택)과 같은 값이다. "100만", "1억 5천만", "200만원" 같은 표기도 읽는다(VOLT_HELPER.parseMoney).
                    input.type = 'text'; input.inputMode = 'decimal'; input.autocomplete = 'off'; input.placeholder = tr('예: 100만', 'e.g. 1.5m');
                    const error = el('small', undefined, 'journey-budget-error'); error.id = 'journey-budget-error'; error.setAttribute('role', 'alert'); error.hidden = true;
                    input.setAttribute('aria-describedby', error.id);
                    input.addEventListener('input', () => {
                        const value = readBudget(input.value);
                        if (value === undefined) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
                        error.hidden = value !== undefined;
                        error.textContent = value === undefined ? window.VOLT_HELPER.text('moneyBad') : '';
                        if (value !== undefined) { update({ budget: value }); renderTrade(); }
                    });
                    // 칸을 떠나면 다른 무역 화면처럼 쉼표 넣은 숫자로 고쳐 적는다. 읽을 수 없는 글은 그대로 두고 안내를 남긴다.
                    // 빠른 단추(+10만 · +100만 · 제한 없음)는 한 번 왕복 · 시세 · 여러 곳 돌기와 같은 공용 단추다. 단추는 칸 값을 바꾸고 change 를 보낸다.
                    input.addEventListener('change', () => {
                        const value = readBudget(input.value);
                        if (value === undefined) { input.setAttribute('aria-invalid', 'true'); error.hidden = false; error.textContent = window.VOLT_HELPER.text('moneyBad'); return; }
                        input.value = budgetText(value); input.removeAttribute('aria-invalid'); error.hidden = true; error.textContent = '';
                        if (value !== state.budget) { update({ budget: value }); renderTrade(); }
                    });
                    const cell = el('div', undefined, 'journey-budget-cell');
                    label.append(input, error); cell.append(label);
                    // VOLT_HELPER.budgetButtons 와 같은 단추(data-budget-for · data-increment)를 DOM 으로 만든다(innerHTML 래칫).
                    // .trade-budget-actions 는 붙이지 않는다: 그 공용 규칙은 줄바꿈을 막아 휴대폰의 좁은 칸(약 140px)에서 단추 셋이 겹친다.
                    // .journey-budget-quick 규칙은 줄을 바꿔 준다.
                    const quick = el('div', undefined, 'journey-budget-quick');
                    quick.setAttribute('role', 'group'); quick.setAttribute('aria-label', tr('예산 빠른 설정', 'Quick budget settings'));
                    for (const [step, ko2, en2] of [[100000, '+10만', '+100k'], [1000000, '+100만', '+1m'], [0, '제한 없음', 'Unlimited']]) {
                        const quickButton = el('button', tr(ko2, en2)); quickButton.type = 'button';
                        quickButton.id = `journey-budget-${step}`; quickButton.dataset.budgetFor = 'journey-budget'; quickButton.dataset.increment = String(step); quickButton.dataset.k = `journey-budget-${step}`;
                        quickButton.disabled = state.mode === 'sell';
                        quick.append(quickButton);
                    }
                    cell.append(quick);
                    if (!root.dataset.budgetBound) { window.VOLT_HELPER.bindBudgetButtons(root); root.dataset.budgetBound = '1'; }
                    root.append(cell);
                    continue;
                } else {
                    input.type = 'number'; input.min = '0'; input.max = '100000'; input.step = '.001'; input.placeholder = tr('비우면 최대', 'Empty = max');
                    // 빈칸은 '실을 수 있는 만큼'이다. 읽을 수 없는 값은 빈칸으로 보지 않는다: 예산 칸처럼 알려 주고 앞의 값을 그대로 쓴다.
                    const error = el('small', undefined, 'journey-budget-error'); error.id = 'journey-quantity-error'; error.setAttribute('role', 'alert'); error.hidden = true;
                    input.setAttribute('aria-describedby', error.id);
                    input.addEventListener('input', () => {
                        const bad = !input.validity.valid;
                        if (bad) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
                        error.hidden = !bad; error.textContent = bad ? tr('0~100,000 사이의 숫자로 적어 주세요. 계산은 바꾸지 않았습니다.', 'Enter a number from 0 to 100,000. The plan was not changed.') : '';
                        if (!bad) { update({ quantity: calc.amount(input.value), quantityFor: null }); recalculate(); }
                    });
                    label.append(input, error);
                }
                root.append(label);
            }
            root.append(button(tr('가능한 양 채우기', 'Fill available capacity'), () => {
                const capacity = calc.amount(document.getElementById('logistics-cargo')?.value) || null, field = document.getElementById('journey-quantity');
                field.value = capacity ?? ''; field.dispatchEvent(new Event('input'));
            }));
        }
        // 새 거래로 넘어갈 때(추천 카드 · 다음 운송 · 입력 초기화): 앞 거래의 양과 '이미 가진 상품 판매'를 물려받지 않는다.
        function startTrip() { update({ mode: 'buy', quantity: null, quantityFor: null }); renderTradeControls(); }
        // 상품을 고를 때마다 부른다. 무역 경로가 보낸 양은 그 상품의 것이라 다른 상품에는 남기지 않는다. 직접 적은 양은 남고, 계획이 그 양으로 계산했다고 적는다.
        function goodChosen(id) { if (state.quantityFor && state.quantityFor !== id) { update({ quantity: null, quantityFor: null }); renderTradeControls(); } }
        // 계획의 선택이 바뀌면 후보(js/uex-panel.js)를 같은 값으로 다시 계산한다. 그 끝에서 이 계획도 다시 그려진다(tradeSelection). 후보가 없으면 계획만 그린다.
        function recalculate() { if (core.tradeModel) window.VOLT_UEX_PANEL?.refreshForPlannerInputs?.(); else renderTrade(); }
        // 예산 글자 → 수. 빈칸은 null(제한 없음), 읽을 수 없거나 너무 크면 undefined.
        function readBudget(text) {
            const parse = window.VOLT_HELPER?.parseMoney;
            const value = parse ? parse(text) : (String(text).trim() === '' ? null : calc.amount(text) ?? undefined);
            return value !== null && value !== undefined && value > 1e10 ? undefined : value;
        }
        function budgetText(value) { return value === null || value === undefined ? '' : Number(value).toLocaleString('en-US'); }
        // 다른 화면에서 예산이나 가격 기준을 바꾸면 이 화면의 칸과 계산도 따라온다(입력 중인 칸은 건드리지 않는다).
        // 읽을 수 없는 글과 그 안내는 예산이 실제로 바뀔 때까지 남긴다: 함선이나 가격 기준만 바뀌었는데 칸을 비우면 '제한 없음'을 고른 것처럼 보인다.
        let shownBudget = null;
        function syncBudget() {
            const input = document.getElementById('journey-budget'), age = document.getElementById('journey-price-age');
            if (age && age.value !== String(priceDays())) fillAges(age);
            const keep = input?.hasAttribute('aria-invalid') && state.budget === shownBudget;
            shownBudget = state.budget;
            if (input && !keep && document.activeElement !== input) { input.value = budgetText(state.budget); input.removeAttribute('aria-invalid'); const error = document.getElementById('journey-budget-error'); if (error) error.hidden = true; }
            if (input && !core.tradeModel) renderTrade(); // 후보가 있으면 후보를 다시 계산하며 계획도 그린다(refreshForPlannerInputs): 먼저 그리면 보던 자리를 재기 전에 화면이 움직인다
            if (contextPanel?.hasAttribute('data-open')) fillContext();
        }

        // ── "내 함선 · 예산" 창 ───────────────────────────────────────────────
        // 도구 화면 머리의 단추(js/journey.js)가 연다. 넓은 화면은 단추 아래 팝오버, 휴대폰은 아래 시트다(VOLT_HELPER.sheet:
        // 초점 가둠 · Esc · 바깥 누르기 · 뒤로 가기로 닫힘, 닫으면 단추로 초점). 고른 값은 바로 공용 선택에 적는다.
        let contextPanel = null, contextSheet = null, contextOpener = null;
        function buildContext(H) {
            const close = H.el('button', { type: 'button', class: 'v-sheet-close', 'data-sheet-close': true }, '×');
            const title = H.el('h3', { id: 'v-context-title' });
            const note = H.el('p', { class: 'v-context-note' });
            const shipLabel = H.el('label', { for: 'v-context-ship' });
            const shipSelect = H.el('select', { id: 'v-context-ship' });
            const budgetLabel = H.el('label', { for: 'v-context-budget' });
            const budgetInput = H.el('input', { id: 'v-context-budget', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-describedby': 'v-context-budget-hint' });
            const quick = H.el('div', { class: 'trade-budget-actions', role: 'group' },
                [100000, 1000000, 0].map((step) => H.el('button', { type: 'button', 'data-budget-for': 'v-context-budget', 'data-increment': step })));
            const hint = H.el('p', { class: 'v-context-hint', id: 'v-context-budget-hint' });
            const clear = H.el('button', { type: 'button', class: 'v-btn is-quiet', 'data-context-clear': true });
            const done = H.el('button', { type: 'button', class: 'v-btn is-primary', 'data-sheet-close': true });
            contextPanel = H.el('div', { class: 'v-sheet v-context-sheet', id: 'v-context-sheet', role: 'dialog', 'aria-labelledby': 'v-context-title', tabindex: '-1' },
                H.el('div', { class: 'v-sheet-head' }, title, close),
                H.el('div', { class: 'v-sheet-body' }, note,
                    H.el('div', { class: 'v-context-field' }, shipLabel, shipSelect),
                    H.el('div', { class: 'v-context-field' }, budgetLabel, budgetInput, quick, hint)),
                H.el('div', { class: 'v-sheet-foot' }, clear, done));
            contextSheet = H.sheet(contextPanel, null, { getOpener: () => contextOpener });
            H.bindBudgetButtons(contextPanel);
            shipSelect.addEventListener('change', () => core.setContext({ ship: shipSelect.value || null }));
            budgetInput.addEventListener('change', () => {
                const value = readBudget(budgetInput.value);
                contextPanel.dataset.budgetError = value === undefined ? '1' : '';
                if (value !== undefined) core.setContext({ budget: value });
                fillContext();
            });
            budgetInput.addEventListener('keydown', (event) => {
                if (event.key !== 'Enter' || event.isComposing) return;
                event.preventDefault();
                budgetInput.dispatchEvent(new Event('change', { bubbles: true }));
            });
            clear.addEventListener('click', () => { contextPanel.dataset.budgetError = ''; core.setContext({ ship: null, budget: null }); fillContext(); shipSelect.focus(); });
        }
        function fillContext() {
            const H = window.VOLT_HELPER, now = core.context(), panel = contextPanel;
            if (!panel) return;
            const find = (selector) => panel.querySelector(selector);
            find('#v-context-title').textContent = tr('내 함선 · 예산', 'My ship and budget');
            find('.v-sheet-close').setAttribute('aria-label', tr('내 함선 · 예산 닫기', 'Close my ship and budget'));
            find('.v-context-note').textContent = tr('여기서 정한 함선과 예산을 무역 · 로드아웃 · 지도 등 모든 도구가 함께 씁니다.', 'Every tool — trade, loadout, map — uses the ship and budget chosen here.');
            find('label[for="v-context-ship"]').textContent = tr('내 함선', 'My ship');
            find('label[for="v-context-budget"]').textContent = tr('예산 (aUEC)', 'Budget (aUEC)');
            const ships = (window.VOLT_TOOLS?.ships?.() || []).sort((a, b) => a.name.localeCompare(b.name));
            if (now.ship && !ships.some((ship) => ship.id === now.ship)) ships.unshift({ id: now.ship, name: shipLabel() || now.ship, cargo: null });
            const select = find('#v-context-ship');
            const option = (ship) => H.el('option', { value: ship.id }, ship.cargo > 0 ? `${ship.name} · ${H.scu(ship.cargo)}` : ship.name);
            // wave2b:roster — 커뮤니티 멤버는 함대 보유 함선 화면에 등록한 "내 보유 함선"에서 먼저 고를 수 있다.
            const owned = rosterShipIds().map((id) => ships.find((ship) => ship.id === id)).filter(Boolean);
            select.replaceChildren(H.el('option', { value: '' }, tr('함선 고르지 않음', 'No ship chosen')),
                ...(owned.length ? [H.el('optgroup', { label: tr('내 보유 함선', 'My ships') }, owned.map(option)), H.el('optgroup', { label: tr('모든 함선', 'All ships') }, ships.map(option))] : ships.map(option)));
            select.value = now.ship || '';
            const bad = panel.dataset.budgetError === '1', input = find('#v-context-budget');
            if (!bad) input.value = now.budget === null ? '' : H.num(now.budget);
            if (bad) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
            const quick = find('.trade-budget-actions');
            quick.setAttribute('aria-label', tr('예산 빠른 설정', 'Quick budget settings'));
            [tr('+10만', '+100k'), tr('+100만', '+1m'), tr('제한 없음', 'No limit')].forEach((label, index) => { quick.children[index].textContent = label; });
            const hint = find('#v-context-budget-hint');
            hint.textContent = bad ? tr('금액을 읽지 못했습니다. 예: 100만, 1억 5천만, 2500000', 'That amount could not be read. Examples: 2.5m, 750k, 2500000')
                : tr('예: 100만, 1억 5천만. 비워 두면 제한이 없습니다.', 'Examples: 2.5m, 750k. Leave empty for no limit.');
            hint.classList.toggle('is-error', bad);
            if (bad) hint.setAttribute('role', 'alert'); else hint.removeAttribute('role');
            find('[data-context-clear]').textContent = tr('모두 지우기', 'Clear both');
            find('.v-sheet-foot [data-sheet-close]').textContent = tr('완료', 'Done');
        }
        // wave2b:roster — 내 보유 함선 id 목록(커뮤니티 멤버만). 처음에는 빈 목록을 주고, 받아 오면 열린 창을 다시 채운다.
        let rosterWatched = false;
        function rosterShipIds() {
            if (window.VOLT_APP?.getAuth?.()?.communityMember !== true) return [];
            const refill = () => { if (contextPanel?.hasAttribute('data-open')) fillContext(); };
            if (!rosterWatched) { rosterWatched = true; window.addEventListener('volt:my-ships', refill); }
            const fleet = window.VOLT_FLEET_CORE;
            if (!fleet) { window.VOLT_HELPER?.loadTool?.('fleet-core').then(refill).catch(() => { /* 내 보유 함선 없이 전체 목록만 쓴다 */ }); return []; }
            const cached = fleet.cachedShips();
            if (!cached) { fleet.myShips().then((data) => { if (data?.items?.length) refill(); }); return []; }
            return cached.available ? cached.items.map((item) => item.ship) : [];
        }
        function openContext(opener) {
            const H = window.VOLT_HELPER;
            if (!H?.sheet || !opener) return;
            if (!contextPanel) buildContext(H);
            if (contextSheet.isOpen()) {
                const same = contextOpener === opener;
                contextSheet.close();
                if (same) return;
            }
            contextOpener = opener;
            opener.after(contextPanel); // 그 화면의 단추 옆에 둔다: 넓은 화면은 단추 아래 팝오버, 휴대폰은 아래 시트
            opener.setAttribute('aria-controls', contextPanel.id);
            contextPanel.dataset.budgetError = '';
            fillContext();
            contextSheet.open();
        }

        function tradeChoices() { return { maxAgeDays: priceDays(), mode: state.mode, budget: state.budget, quantity: state.quantity, capacity: calc.amount(document.getElementById('logistics-cargo')?.value) }; }
        function renderTrade() {
            const root = document.querySelector('.journey-trade-result'); if (!root) return;
            document.querySelector('#journey-trade-plan h3').textContent = tr('이번 운송 계획', 'This trip');
            root.replaceChildren();
            const budgetInput = document.getElementById('journey-budget'); if (budgetInput) budgetInput.disabled = state.mode === 'sell';
            for (const quick of document.querySelectorAll('.journey-budget-quick button')) quick.disabled = state.mode === 'sell';
            document.getElementById('trade-planner')?.classList.remove('has-trip-plan');
            if (!core.tradeModel) { root.append(note('상품과 거래 후보를 고르면 구매·운송·판매 순서로 보여줍니다. 입력한 예산은 화면을 이동해도 유지됩니다.', 'Select a commodity and trade locations to see the steps. Your budget is retained when switching tools.')); return; }
            const model = core.tradeModel, result = calc.trade(model.bestBuy, model.bestSell, tradeChoices());
            document.getElementById('trade-planner')?.classList.toggle('has-trip-plan', result.status === 'ok' || state.mode === 'sell');
            const formatLocation = row => window.VOLT_UEX_PANEL?.formatLocation?.(row) || tr('장소 미선택', 'No location selected');
            root.append(el('strong', model.commodityLabel || model.commodityName));
            const steps = el('ol', undefined, 'journey-steps');
            for (const [title, detail] of [
                [state.mode === 'sell' ? tr('보유 상품', 'Cargo held') : tr('구매', 'Buy'), state.mode === 'sell' ? tr('채광·정제 후 실제 보유량을 입력하세요.', 'Enter the amount actually held after mining or refining.') : formatLocation(model.bestBuy)],
                [tr('적재', 'Load'), `${document.getElementById('logistics-ship-search')?.value || tr('운송 함선 선택 필요', 'Select a transport ship')} · ${number(result.quantity)}${NBSP}SCU`],
                [tr('판매', 'Sell'), formatLocation(model.bestSell)],
            ]) { const li = el('li'); li.append(el('span', title), el('strong', detail)); steps.append(li); }
            root.append(steps);
            const statuses = { unavailable: ['사는 값 또는 파는 값 자료가 없습니다.', 'Buy or sell prices are unavailable.'], unreadable: ['운송할 양이나 예산을 읽지 못해 계산을 보류합니다.', 'Calculation paused: the quantity or budget could not be read.'], stale: [`고른 후보의 가격 보고가 가격 기준(${priceDays()}일)보다 오래되어 금액 계산을 보류합니다. '가격 기준보다 오래됨' 표시가 없는 후보를 고르거나 가격 기준을 늘리세요.`, `Calculation paused: a selected location's price report is older than your price age (${priceDays()} days). Pick a candidate without the "older" tag or raise the price age.`], hold: ['운송 함선을 고르거나 화물량(SCU)을 입력하세요.', 'Choose a transport ship or enter a cargo amount (SCU).'] };
            const notes = calc.tradeNotes(result, number, model.otherBuy);
            const warn = text => { const line = note(...text); line.classList.add('is-warning'); return line; };
            if (result.status !== 'ok') root.append(note(...statuses[result.status]));
            else {
                const stats = el('dl', undefined, 'journey-totals');
                for (const [label, value, unit] of [[tr('계산 수량', 'Planned quantity'), result.quantity, 'SCU'], [tr('구매 금액', 'Purchase cost'), result.cost, 'aUEC'], [tr('판매 금액', 'Sale value'), result.revenue, 'aUEC'], [tr('매매 차익', 'Trade margin'), result.profit, 'aUEC']]) {
                    if (state.mode === 'sell' && value === null) continue;
                    const entry = el('div'); entry.append(el('dt', label), el('dd', `${number(unit === 'aUEC' && value !== null ? Math.round(value) : value)}${NBSP}${unit}`)); stats.append(entry);
                } root.append(stats);
                if (notes.why) root.append(result.quantity === 0 && result.limitedBy !== 'quantity' ? warn(notes.why) : note(...notes.why));
                if (!result.selling && result.budget === null) root.append(note('예산을 정하지 않아 돈으로 수량을 줄이지 않았습니다.', 'No budget set, so quantities are not limited by money.'));
                if (state.mode === 'sell') root.append(note('구매 원가를 모르므로 이익이 아닌 판매 금액만 표시합니다.', 'Only sale value is shown; profit requires a known acquisition cost.'));
            }
            if (notes.full) root.append(warn(notes.full));
            root.append(note(...notes.source));
            root.append(note('연료비·적재 시간·상자 배치는 계산하지 않습니다. 화물량은 플래너 입력값입니다. 아래 다품목 수익표는 별도 계획입니다. 표에 담은 양은 이 계획의 화물칸과 예산에서 빼지 않습니다.', 'Fuel costs, loading times and box placement are not calculated. Capacity is the planner input. The multi-item ledger below is a separate plan: what it holds is not taken off this hold or budget.'));
            const actions = el('div', undefined, 'journey-links');
            if (model.bestSell?.id_terminal) actions.append(button(tr('판매한 곳에서 다음 운송 찾기', 'Find next cargo at destination'), () => nextCargo(model.bestSell)));
            actions.append(aiButton(tr('AI로 이 운송 계획 검토', 'Review this trip with AI'), 'trade', 'journey-primary'));
            // 지도에서 보기 (함대원만: 성계지도 자료는 함대원 확인 뒤에만 받는다). 사는 곳 → 파는 곳, 한쪽만 있으면 그곳.
            const mapLinks = window.VOLT_STARMAP?.links;
            if (mapLinks) {
                const buy = state.mode === 'sell' ? null : Number(model.bestBuy?.id_terminal) || null, sell = Number(model.bestSell?.id_terminal) || null;
                const mapLink = mapLinks.node(buy && sell && buy !== sell ? { route: [buy, sell] } : { focus: sell || buy }, { cls: 'journey-maplink' });
                if (mapLink) actions.append(mapLink);
                else if (!mapLinks.ready()) mapLinks.load().then(ready => { if (ready && core.tradeModel === model) renderTrade(); });
            }
            root.append(actions);
        }
        async function nextCargo(place) {
            const root = document.querySelector('.journey-trade-result'); if (!root) return;
            let panel = document.getElementById('journey-next-cargo'); if (!panel) { panel = el('div', undefined, 'journey-next-cargo'); panel.id = 'journey-next-cargo'; root.append(panel); }
            panel.replaceChildren(note('이 판매처에서 살 수 있는 상품을 확인하는 중…', 'Checking commodities sold at this destination…'));
            try {
                const rows = await window.VOLT_UEX.fetchUexData(`location-prices?field=id_terminal&id=${encodeURIComponent(place.id_terminal)}`, 300000);
                if (!panel.isConnected) return;
                panel.replaceChildren(el('h4', tr('다음 운송 · 출발지 유지', 'Next trip · keep this departure')));
                const fresh = rows.filter(row => Number(row.id_commodity) > 0 && Number(row.price_buy) > 0 && calc.fresh(row, Date.now(), priceDays()));
                if (!fresh.length) panel.append(note('선택한 기간 안에 보고된 구매 가능 상품이 없습니다.', 'No buyable commodities reported within the selected period.'));
                for (const row of fresh.slice(0, 20)) panel.append(button(`${row.commodity_name} · ${number(Number(row.price_buy))}${NBSP}aUEC/SCU`, async () => {
                    startTrip();
                    await window.VOLT_UEX_PANEL.openCommodity({ id: row.id_commodity, buyTerminal: place.id_terminal });
                }));
                panel.append(note('수익 순위가 아닙니다. 상품을 선택하면 이 출발지의 가격으로 다시 확인합니다.', 'This is not a profit ranking. Select a commodity to check a new trip from this location.'));
            } catch (_error) { if (panel.isConnected) panel.replaceChildren(note('다음 운송 상품을 불러오지 못했습니다.', 'Could not load commodities for the next trip.'), button(tr('다시 시도', 'Retry'), () => nextCargo(place))); }
        }
        async function openRoute({ shipId, hold, budget, quantity, commodityId, buyTerminal, sellTerminal }) {
            if (shipId && window.VOLT_TOOLS?.canPlan?.(shipId)) window.VOLT_TOOLS.open('planner', shipId);
            else window.VOLT_APP?.showSection?.('trade-planner');
            // 플래너에 함선이 없거나, 같은 함선인데 칸에 적힌 크기(직접 적었거나 앞에 보낸 경로의 것)에 보낸 양이 들어가지 않으면 경로가 쓴 화물칸 크기를 적는다. 그러지 않으면 보낸 거래가 계산되지 않거나 그만큼으로 잘린다.
            // 플래너에 다른 함선이 남아 있으면(경로의 함선은 플래너에서 고를 수 없는 함선) 그 함선의 크기를 둔다: 다른 함선 이름 옆에 이 경로의 크기를 적지 않는다.
            const cargo = document.getElementById('logistics-cargo'), ship = document.getElementById('logistics-ship')?.value;
            if (cargo && hold > 0 && (!ship || !(Number(cargo.value) >= (ship === shipId ? Math.min(hold, quantity || hold) : 1)))) { cargo.value = String(hold); cargo.dispatchEvent(new Event('input', { bubbles: true })); }
            update({ budget, quantity, quantityFor: commodityId, commodityId, buyTerminal, sellTerminal, buyPicked: true, sellPicked: true, mode: 'buy' });
            renderTradeControls();
            const found = await (await uexPanel())?.openCommodity?.({ id: commodityId, buyTerminal, sellTerminal });
            if (!found) core.deps.toast?.(tr('이 상품의 시세를 불러오지 못했습니다.', 'Prices for this commodity could not be loaded.'));
        }
        // 상태 파일의 init 이 끝난 뒤(이미 끝났으면 이 파일을 받은 직후) 한 번 부른다.
        function start() {
            renderBars(); mountTrade();
            // 채광 화면을 떠나면 '제작 계획' 표시를 푼다 — 나중에 사이트 메뉴로 채광에 돌아왔을 때 '채광'이 켜지게.
            window.addEventListener('hashchange', () => { if (craftView && !location.hash.startsWith('#mining')) { craftView = false; renderBars(); } });
            window.VOLT_I18N?.onChange?.(() => { renderBars(); renderTradeControls(); renderTrade(); renderCrafts(); if (contextPanel) fillContext(); });
        }
        return {
            start, renderBars, renderTrade, syncBudget,
            api: { renderBars, openContext, ask, onAuthChange, open, addCraft, showCrafts, drawMiningActions, openRoute, startTrip, goodChosen, renderTrade, refreshTrade: () => { renderTradeControls(); renderTrade(); }, marketResource },
        };
    });
})();
