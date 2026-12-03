/**
 * 수익 나누기 (js/payout.js) — window.VOLT_PAYOUT
 *
 * 채광 · 무역 · 임무로 번 돈을 함께 한 사람들에게 나누는 계산기. 이용자가 적은 숫자만 쓴다(게임 자료 · 시세 · 서버 요청 없음).
 * 채광 화면의 네 번째 탭(#mining?tab=split)에 js/mining.js 가 mount(el, params) 로 올린다. 처음 열 때 받는다(loadTool('payout')).
 *
 * 주소 키 — #mining?tab=split&key=value (모르는 키 · 읽을 수 없는 값은 조용히 무시한다)
 *   total  총액. cost 가 있으면 판매액
 *   cost   "정제비.연료비.기타" (있으면 '판매액 − 비용' 방식)
 *   cut    함대 몫 % (0~100)
 *   w      사람별 비율 "1,1,1.5" (사람 수 = 개수). w 가 없는 주소(예: 무역 경로의 total 만 있는 링크)는 내 인원 구성에 값만 채운다
 *   r      사람별 역할, 한 사람 한 글자: m 채광 · s 스카우트 · h 운반 · e 호위 · - 없음
 *   u      금액 단위 100 | 1000 | 10000 (1 은 적지 않는다)
 *   n      이름 "a,b,c" — "주소 공유" 단추로 만든 주소에만 들어간다. 화면이 평소에 적는 주소에는 없다
 *
 * 저장: localStorage `volt-payout-v1` (이 브라우저에만. 이름 포함).
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const STORE_KEY = 'volt-payout-v1';
    const KEYS = ['total', 'cost', 'cut', 'w', 'r', 'u', 'n'];
    const ROLES = ['m', 's', 'h', 'e'];
    const UNITS = [1, 100, 1000, 10000];
    const MAX_CREW = 30;
    const MAX_NAME = 24;
    const MAX_MONEY = 999999999999;
    const MAX_WEIGHT = 1000;

    const TEXT = {
        ko: {
            title: '수익 나누기',
            intro: '번 돈을 함께 한 사람들에게 나눕니다. 채광 · 무역 · 임무 어디에나 쓸 수 있습니다.',
            stepMoney: '① 나눌 돈', stepCrew: '② 함께 한 사람', stepResult: '③ 결과',
            modeLabel: '금액 적는 방법', modeTotal: '총액 바로 적기', modeSale: '판매액에서 비용 빼기',
            total: '총액', sale: '판매액', refine: '정제 비용', fuel: '연료', other: '기타 비용',
            moneyHint: '예: 2500000, 250만, 2.5m',
            moneyBad: '읽을 수 없는 금액입니다. 예: 2500000, 250만, 2.5m',
            moneyBig: '금액이 너무 큽니다. 9,999억 aUEC 까지 적을 수 있습니다.',
            costOver: '비용이 판매액보다 많습니다. 나눌 돈이 없습니다.',
            reads: '= {amount}',
            net: '비용을 뺀 금액',
            cut: '함대 몫 % (선택)', cutBad: '0에서 100 사이의 숫자를 적어 주세요(소수 첫째 자리까지).',
            unit: '금액 단위', unit1: '1 aUEC 까지', unitN: '{amount} 단위로 내림',
            colName: '이름', colRole: '역할', colWeight: '비율',
            person: '{n}번', nameOf: '{n}번 이름', roleOf: '{n}번 역할', weightOf: '{n}번 비율', removeOf: '{who} 빼기',
            namePlaceholder: '이름 (비워도 됩니다)',
            roleNone: '역할 없음', role_m: '채광', role_s: '스카우트', role_h: '운반', role_e: '호위',
            weightBad: '비율은 0에서 1000 사이의 숫자입니다(소수 둘째 자리까지).',
            weightZero: '비율이 모두 0입니다. 한 사람 이상은 0보다 커야 합니다.',
            add: '+ 사람 추가', equal: '모두 같은 비율로', reset: '처음부터 다시',
            crewMax: '한 번에 {count}명까지 나눌 수 있습니다.',
            rolesTitle: '역할별 기본 비율',
            rolesNote: '역할을 고르면 그 역할의 비율이 들어갑니다. 여기서 숫자를 바꾸면 그 역할인 사람이 모두 바뀝니다. 사람마다 따로 고칠 수도 있습니다.',
            roleWeightOf: '{role} 기본 비율',
            empty: '총액을 적으면 한 사람이 받을 금액이 여기에 나옵니다.',
            fixFirst: '위에 표시한 칸을 고치면 결과가 나옵니다.',
            summary: '나눌 금액 {amount} · {count}명',
            sumSale: '판매액', sumCost: '비용', sumFleet: '함대 몫 {percent}%', sumPool: '나눌 금액',
            listLabel: '한 사람이 받을 금액',
            rest: '남는 금액', restNote: '나누고 남은 금액입니다. 누가 가질지는 함께 정하세요.', restNone: '남는 금액 없음',
            copy: '디스코드용 글 복사', share: '주소 공유',
            copied: '글을 복사했습니다. 디스코드에 붙여 넣으세요.',
            copyFailed: '복사하지 못했습니다. 아래 칸의 글을 직접 복사해 주세요.',
            shared: '주소를 복사했습니다.', sharedNames: '주소를 복사했습니다. 이름 {count}개가 주소에 들어 있습니다.',
            shareFailed: '주소를 복사하지 못했습니다. 아래 칸의 주소를 직접 복사해 주세요.',
            nameNote: '이름이 주소에 들어갑니다. ‘주소 공유’로 만든 주소에만 들어가고, 평소 주소창의 주소에는 이름이 없습니다.',
            noNameNote: '이름을 적지 않으면 주소에는 숫자만 들어갑니다.',
            manual: '직접 복사할 글',
            preview: '복사될 글 미리 보기',
            received: '받은 주소의 값을 보고 있습니다. 값을 고치면 이 브라우저에 저장한 전 계산을 덮어씁니다.',
            source: '이 계산은 여기에 적은 숫자만 씁니다. 게임 자료나 시세는 쓰지 않고, 적은 값은 이 브라우저에만 저장됩니다.',
            dTitle: '**수익 나누기**',
            dSale: '판매액 {sale} − 비용 {cost} = {net}',
            dCosts: '(정제 비용 {refine} · 연료 {fuel} · 기타 {other})',
            dTotal: '총액 {net}',
            dFleet: '함대 몫 {percent}% → {amount}',
            dPool: '나눌 금액 {amount} · {count}명',
            dWeight: '비율 {weight}',
            dRest: '남는 금액 {amount}',
        },
        en: {
            title: 'Split the payout',
            intro: 'Share what you earned with the people who helped. Works for mining, trading and missions alike.',
            stepMoney: '① Money to split', stepCrew: '② Crew', stepResult: '③ Result',
            modeLabel: 'How to enter the amount', modeTotal: 'Enter the total', modeSale: 'Sale minus costs',
            total: 'Total', sale: 'Sale amount', refine: 'Refinery fee', fuel: 'Fuel', other: 'Other costs',
            moneyHint: 'e.g. 2500000, 2.5m, 750k',
            moneyBad: 'This amount cannot be read. Try 2500000, 2.5m or 750k.',
            moneyBig: 'The amount is too large. The limit is 999,999,999,999 aUEC.',
            costOver: 'The costs are higher than the sale amount. There is nothing to split.',
            reads: '= {amount}',
            net: 'After costs',
            cut: 'Fleet cut % (optional)', cutBad: 'Enter a number from 0 to 100 (one decimal at most).',
            unit: 'Round to', unit1: '1 aUEC', unitN: 'Down to {amount}',
            colName: 'Name', colRole: 'Role', colWeight: 'Share',
            person: 'Player {n}', nameOf: 'Name of player {n}', roleOf: 'Role of player {n}', weightOf: 'Share of player {n}', removeOf: 'Remove {who}',
            namePlaceholder: 'Name (optional)',
            roleNone: 'No role', role_m: 'Mining', role_s: 'Scout', role_h: 'Hauling', role_e: 'Escort',
            weightBad: 'A share is a number from 0 to 1000 (up to two decimals).',
            weightZero: 'Every share is 0. At least one person needs a share above 0.',
            add: '+ Add a person', equal: 'Make all shares equal', reset: 'Start over',
            crewMax: 'You can split between up to {count} people at once.',
            rolesTitle: 'Default share per role',
            rolesNote: 'Picking a role fills in that role\'s share. Changing a number here changes everyone with that role. You can still edit each person.',
            roleWeightOf: 'Default share for {role}',
            empty: 'Enter the total and each person\'s amount appears here.',
            fixFirst: 'Fix the marked fields above to see the result.',
            summary: '{amount} to split · {count} people',
            sumSale: 'Sale amount', sumCost: 'Costs', sumFleet: 'Fleet cut {percent}%', sumPool: 'To split',
            listLabel: 'Amount per person',
            rest: 'Left over', restNote: 'What is left after rounding down. Decide together who keeps it.', restNone: 'Nothing left over',
            copy: 'Copy text for Discord', share: 'Share link',
            copied: 'Text copied. Paste it into Discord.',
            copyFailed: 'Copying failed. Please copy the text from the box below.',
            shared: 'Link copied.', sharedNames: 'Link copied. Names in the link: {count}.',
            shareFailed: 'The link could not be copied. Please copy it from the box below.',
            nameNote: 'Names will be in the link. Only a link made with "Share link" has them; the address in your address bar never does.',
            noNameNote: 'Without names, the link holds numbers only.',
            manual: 'Text to copy by hand',
            preview: 'Preview the text',
            received: 'You are viewing the values from a link. Editing them replaces the calculation saved in this browser.',
            source: 'This calculator uses only the numbers typed here. It uses no game data or prices, and what you type is saved in this browser only.',
            dTitle: '**Payout split**',
            dSale: 'Sale {sale} − costs {cost} = {net}',
            dCosts: '(refinery {refine} · fuel {fuel} · other {other})',
            dTotal: 'Total {net}',
            dFleet: 'Fleet cut {percent}% → {amount}',
            dPool: '{amount} to split · {count} people',
            dWeight: 'share {weight}',
            dRest: 'Left over {amount}',
        },
    };
    const t = H.translator(TEXT);
    const el = H.el;

    // ── 계산 (순수 함수) ─────────────────────────────────────────────────────
    // total · costs: 0 이상의 정수 aUEC. cut: % (소수 한 자리까지). weights: 0 이상(소수 둘째 자리까지). unit: 내림 단위.
    // 함대 몫은 1 aUEC 아래를 버리고, 사람 몫은 unit 아래를 버린다. 버린 합이 rest(남는 금액)다.
    function split({ total, costs = [], cut = 0, weights = [], unit = 1 }) {
        const cost = costs.reduce((sum, value) => sum + value, 0);
        const net = total - cost;
        if (!(net >= 0)) return { ok: false, reason: 'costOver', cost, net };
        const hundredths = weights.map((weight) => Math.round(weight * 100));
        const weightSum = hundredths.reduce((sum, value) => sum + value, 0);
        if (!weights.length || !(weightSum > 0)) return { ok: false, reason: 'weightZero', cost, net };
        const fleet = Number((BigInt(net) * BigInt(Math.round(cut * 10))) / 1000n);
        const pool = net - fleet;
        const step = BigInt(unit);
        const shares = hundredths.map((weight) => Number((((BigInt(pool) * BigInt(weight)) / BigInt(weightSum)) / step) * step));
        const rest = pool - shares.reduce((sum, value) => sum + value, 0);
        return { ok: true, cost, net, fleet, pool, shares, rest, percents: hundredths.map((weight) => (weight / weightSum) * 100) };
    }

    // ── 상태 ────────────────────────────────────────────────────────────────
    const freshState = () => ({
        mode: 'total', total: '', refine: '', fuel: '', other: '', cut: '', unit: 1,
        crew: [{ name: '', role: '', weight: '1' }, { name: '', role: '', weight: '1' }],
        roleWeights: { m: '1', s: '1', h: '1', e: '1' },
    });
    let state = null;
    let root = null;
    let lastKey = null;
    let received = false;
    let notice = '';
    let manualText = '';

    const cleanName = (value) => String(value ?? '').replace(/[\r\n\t,]+/g, ' ').trim().slice(0, MAX_NAME);
    const weightText = (value) => String(Math.round(value * 100) / 100);
    // 비율 칸: 0~1000, 소수 둘째 자리까지. 읽을 수 없으면 undefined.
    function readWeight(value) {
        const textValue = String(value ?? '').trim();
        if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(textValue)) return undefined;
        const weight = Number(textValue);
        return weight <= MAX_WEIGHT ? weight : undefined;
    }
    // 금액 칸: 비었으면 null, 읽을 수 없으면 undefined, 너무 크면 Infinity.
    function readMoney(value) {
        const amount = H.parseMoney(value);
        if (amount === null || amount === undefined) return amount;
        return amount > MAX_MONEY ? Infinity : amount;
    }
    function readCut(value) {
        const textValue = String(value ?? '').trim();
        if (!textValue) return 0;
        if (!/^\d{1,3}(?:\.\d)?$/.test(textValue)) return undefined;
        const cut = Number(textValue);
        return cut <= 100 ? cut : undefined;
    }

    // 저장한 값 · 주소 값은 믿지 않고 모양을 다시 맞춘다.
    function normalize(raw) {
        const base = freshState();
        if (!raw || typeof raw !== 'object') return base;
        const textOf = (value, max = 24) => (typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, max) : '');
        base.mode = raw.mode === 'sale' ? 'sale' : 'total';
        for (const key of ['total', 'refine', 'fuel', 'other']) base[key] = textOf(raw[key]);
        base.cut = textOf(raw.cut, 5);
        base.unit = UNITS.includes(Number(raw.unit)) ? Number(raw.unit) : 1;
        if (Array.isArray(raw.crew) && raw.crew.length) {
            base.crew = raw.crew.slice(0, MAX_CREW).map((person) => ({
                name: cleanName(person?.name), role: ROLES.includes(person?.role) ? person.role : '', weight: textOf(person?.weight ?? '1', 8),
            }));
        }
        for (const role of ROLES) if (readWeight(raw.roleWeights?.[role]) !== undefined) base.roleWeights[role] = String(raw.roleWeights[role]);
        return base;
    }
    function loadSaved() {
        try {
            const saved = JSON.parse(H.safeStorage.local.getItem(STORE_KEY) || 'null');
            return saved?.v === 1 ? normalize(saved) : null;
        } catch (_error) { return null; }
    }
    function save() {
        try { H.safeStorage.local.setItem(STORE_KEY, JSON.stringify({ v: 1, ...state })); } catch (_error) { /* 저장이 막힌 브라우저: 이 탭에서만 쓴다 */ }
    }

    // 지금 상태의 주소 값. names: "주소 공유" 때만 true.
    function paramsOf(source, names = false) {
        const params = {};
        const total = readMoney(source.total);
        if (Number.isFinite(total)) params.total = String(total);
        if (source.mode === 'sale') params.cost = ['refine', 'fuel', 'other'].map((key) => { const value = readMoney(source[key]); return Number.isFinite(value) ? value : 0; }).join('.');
        const cut = readCut(source.cut);
        if (cut) params.cut = String(cut);
        params.w = source.crew.map((person) => weightText(readWeight(person.weight) ?? 0)).join(',');
        if (source.crew.some((person) => person.role)) params.r = source.crew.map((person) => person.role || '-').join('');
        if (source.unit !== 1) params.u = String(source.unit);
        if (names && source.crew.some((person) => person.name)) params.n = source.crew.map((person) => cleanName(person.name)).join(',');
        return params;
    }
    const keyOf = (params) => JSON.stringify(KEYS.map((key) => params?.[key] ?? ''));

    // 주소 값 → 상태. 계산기 키가 하나도 없으면 null. w 가 없으면 base(내 구성)에 값만 채운다.
    function fromParams(params, base) {
        if (!params || !KEYS.some((key) => params[key])) return null;
        const full = typeof params.w === 'string' && params.w !== '';
        const next = full ? freshState() : normalize(base || freshState());
        if (full) next.roleWeights = normalize(base).roleWeights;
        if (/^\d{1,12}$/.test(params.total || '')) next.total = String(Number(params.total));
        else if (full) next.total = '';
        const costs = String(params.cost || '').split('.');
        if (params.cost && costs.length === 3 && costs.every((value) => /^\d{1,12}$/.test(value))) {
            next.mode = 'sale';
            [next.refine, next.fuel, next.other] = costs.map((value) => (Number(value) ? String(Number(value)) : ''));
        } else if (full || params.total) {
            next.mode = 'total';
            next.refine = ''; next.fuel = ''; next.other = '';
        }
        if (params.cut !== undefined) next.cut = readCut(params.cut) ? String(readCut(params.cut)) : '';
        if (UNITS.includes(Number(params.u))) next.unit = Number(params.u);
        if (full) {
            const weights = params.w.split(',').slice(0, MAX_CREW).map((value) => readWeight(value));
            const roles = [...String(params.r || '')];
            const names = String(params.n || '').split(',');
            next.crew = weights.map((weight, index) => ({
                name: cleanName(names[index]), role: ROLES.includes(roles[index]) ? roles[index] : '', weight: weightText(weight ?? 1),
            }));
            if (!next.crew.length) next.crew = freshState().crew;
        }
        return next;
    }

    // ── 화면 값 ─────────────────────────────────────────────────────────────
    const who = (index) => state.crew[index].name || t('person', { n: index + 1 });
    const roleName = (role) => (role ? t(`role_${role}`) : '');
    const money = (value) => H.price(value, { unknown: 'game' });

    // 입력을 읽어 계산한다. errors: 칸 id → 문구.
    function compute() {
        const errors = {};
        const moneyOf = (key, id) => {
            const value = readMoney(state[key]);
            if (value === undefined) errors[id] = t('moneyBad');
            else if (value === Infinity) errors[id] = t('moneyBig');
            return Number.isFinite(value) ? value : null;
        };
        const total = moneyOf('total', 'payout-total');
        const sale = state.mode === 'sale';
        const costs = sale ? [moneyOf('refine', 'payout-refine'), moneyOf('fuel', 'payout-fuel'), moneyOf('other', 'payout-other')] : [];
        const cut = readCut(state.cut);
        if (cut === undefined) errors['payout-cut'] = t('cutBad');
        const weights = state.crew.map((person, index) => {
            const weight = readWeight(person.weight);
            if (weight === undefined) errors[`payout-weight-${index}`] = t('weightBad');
            return weight;
        });
        const blocked = Object.keys(errors).length > 0;
        if (total === null && !errors['payout-total']) return { errors, empty: true, sale, costs };
        if (blocked) return { errors, blocked: true, sale, costs };
        const result = split({ total, costs: costs.map((value) => value ?? 0), cut, weights, unit: state.unit });
        if (!result.ok) {
            if (result.reason === 'costOver') errors['payout-total'] = t('costOver');
            else errors['payout-crew'] = t('weightZero');
            return { errors, blocked: true, sale, costs, result };
        }
        return { errors, sale, total, cut, costs: costs.map((value) => value ?? 0), result };
    }

    // 디스코드에 붙였을 때 이름이 @everyone · @here 같은 호출이 되지 않게 @ 뒤에 보이지 않는 칸을 넣는다(받은 주소의 이름도 믿지 않는다).
    const calm = (name) => String(name).replace(/@/g, '@\u200b');
    function discordText(view) {
        const { result } = view;
        const plain = (value) => money(value).replace(/ /g, ' ');
        const lines = [t('dTitle')];
        if (view.sale) {
            lines.push(t('dSale', { sale: plain(view.total), cost: plain(result.cost), net: plain(result.net) }));
            lines.push(t('dCosts', { refine: H.num(view.costs[0]), fuel: H.num(view.costs[1]), other: H.num(view.costs[2]) }));
        } else lines.push(t('dTotal', { net: plain(result.net) }));
        if (view.cut) lines.push(t('dFleet', { percent: H.num(view.cut, { digits: 1 }), amount: plain(result.fleet) }));
        lines.push(t('dPool', { amount: plain(result.pool), count: H.num(state.crew.length) }));
        const sameWeight = new Set(state.crew.map((person) => readWeight(person.weight))).size === 1;
        state.crew.forEach((person, index) => {
            const extra = [roleName(person.role), sameWeight ? '' : t('dWeight', { weight: H.num(readWeight(person.weight), { digits: 2 }) })].filter(Boolean).join(' · ');
            lines.push(`${index + 1}. ${calm(who(index))}${extra ? ` (${extra})` : ''} — ${plain(result.shares[index])}`);
        });
        if (result.rest > 0) lines.push(t('dRest', { amount: plain(result.rest) }));
        return lines.join('\n');
    }

    // ── 그리기 ──────────────────────────────────────────────────────────────
    function moneyField(key, id, label) {
        return el('label', { class: 'payout-field', for: id },
            el('span', { class: 'payout-cap' }, label),
            el('input', { type: 'text', class: 'v-field', id, 'data-payout-money': key, value: state[key], placeholder: t('moneyHint'), autocomplete: 'off', inputmode: 'text', maxlength: '24', 'aria-describedby': `${id}-note` }),
            el('span', { class: 'payout-note', id: `${id}-note`, 'aria-live': 'polite' }));
    }
    function crewRow(person, index) {
        const number = t('person', { n: index + 1 });
        const role = el('select', { class: 'v-field', id: `payout-role-${index}`, 'data-payout-role': index, 'aria-label': t('roleOf', { n: index + 1 }) },
            el('option', { value: '' }, t('roleNone')),
            ROLES.map((code) => el('option', { value: code }, roleName(code))));
        role.value = person.role;
        return el('li', { class: 'payout-person', 'data-payout-row': index },
            el('span', { class: 'payout-no', 'aria-hidden': 'true' }, String(index + 1)),
            el('label', { class: 'payout-cell is-name' }, el('span', { class: 'payout-cap' }, t('colName')),
                el('input', { type: 'text', class: 'v-field', id: `payout-name-${index}`, 'data-payout-name': index, value: person.name, placeholder: number, maxlength: String(MAX_NAME), autocomplete: 'off', 'aria-label': t('nameOf', { n: index + 1 }) })),
            el('label', { class: 'payout-cell is-role' }, el('span', { class: 'payout-cap' }, t('colRole')), role),
            el('label', { class: 'payout-cell is-weight' }, el('span', { class: 'payout-cap' }, t('colWeight')),
                el('input', { type: 'number', class: 'v-field', id: `payout-weight-${index}`, 'data-payout-weight': index, value: person.weight, min: '0', max: String(MAX_WEIGHT), step: 'any', inputmode: 'decimal', 'aria-label': t('weightOf', { n: index + 1 }), 'aria-describedby': 'payout-crew-note' })),
            el('button', { type: 'button', class: 'v-btn is-quiet payout-remove', id: `payout-remove-${index}`, 'data-payout-remove': index, disabled: state.crew.length <= 1, 'aria-label': t('removeOf', { who: person.name || number }) }, '×'));
    }
    function build() {
        if (!root) return;
        const active = root.contains(document.activeElement) ? document.activeElement : null;
        const focusId = active?.id || '';
        const caret = active && active.tagName === 'INPUT' && active.type === 'text' ? active.selectionStart : null;
        const rolesOpen = root.querySelector('.payout-roles')?.open;
        const previewOpen = root.querySelector('.payout-preview')?.open;
        const seg = (mode, key) => el('button', { type: 'button', id: `payout-mode-${mode}`, 'data-payout-mode': mode, 'aria-pressed': String(state.mode === mode) }, t(key));
        const unit = el('select', { class: 'v-field', id: 'payout-unit' }, UNITS.map((value) => el('option', { value }, value === 1 ? t('unit1') : t('unitN', { amount: money(value) }))));
        unit.value = String(state.unit);
        const sale = state.mode === 'sale';

        const moneyCard = el('section', { class: 'payout-card payout-money', 'aria-labelledby': 'payout-money-title' },
            el('h4', { id: 'payout-money-title' }, t('stepMoney')),
            el('div', { class: 'v-seg payout-mode', role: 'group', 'aria-label': t('modeLabel') }, seg('total', 'modeTotal'), seg('sale', 'modeSale')),
            el('div', { class: `payout-fields${sale ? ' is-sale' : ''}` },
                moneyField('total', 'payout-total', t(sale ? 'sale' : 'total')),
                sale && moneyField('refine', 'payout-refine', t('refine')),
                sale && moneyField('fuel', 'payout-fuel', t('fuel')),
                sale && moneyField('other', 'payout-other', t('other'))),
            sale && el('p', { class: 'payout-net', id: 'payout-net' }));

        const crewCard = el('section', { class: 'payout-card payout-crew', 'aria-labelledby': 'payout-crew-title' },
            el('h4', { id: 'payout-crew-title' }, t('stepCrew')),
            el('div', { class: 'payout-crew-head', 'aria-hidden': 'true' }, el('span'), el('span', null, t('colName')), el('span', null, t('colRole')), el('span', null, t('colWeight')), el('span')),
            el('ol', { class: 'payout-people' }, state.crew.map(crewRow)),
            el('p', { class: 'payout-note', id: 'payout-crew-note', 'aria-live': 'polite' }),
            el('div', { class: 'payout-crew-actions' },
                el('button', { type: 'button', class: 'v-btn', id: 'payout-add', 'data-payout-add': '', disabled: state.crew.length >= MAX_CREW }, t('add')),
                el('button', { type: 'button', class: 'v-btn is-quiet', id: 'payout-equal', 'data-payout-equal': '' }, t('equal'))),
            state.crew.length >= MAX_CREW && el('p', { class: 'payout-note' }, t('crewMax', { count: MAX_CREW })),
            el('div', { class: 'payout-extras' },
                el('label', { class: 'payout-field', for: 'payout-cut' }, el('span', { class: 'payout-cap' }, t('cut')),
                    el('input', { type: 'number', class: 'v-field', id: 'payout-cut', value: state.cut, min: '0', max: '100', step: '0.1', inputmode: 'decimal', placeholder: '0', 'aria-describedby': 'payout-cut-note' }),
                    el('span', { class: 'payout-note', id: 'payout-cut-note', 'aria-live': 'polite' })),
                el('label', { class: 'payout-field', for: 'payout-unit' }, el('span', { class: 'payout-cap' }, t('unit')), unit)),
            el('details', { class: 'payout-roles', open: Boolean(rolesOpen) },
                el('summary', null, t('rolesTitle')),
                el('p', { class: 'payout-note' }, t('rolesNote')),
                el('div', { class: 'payout-role-grid' }, ROLES.map((code) => el('label', { class: 'payout-field', for: `payout-rw-${code}` },
                    el('span', { class: 'payout-cap' }, roleName(code)),
                    el('input', { type: 'number', class: 'v-field', id: `payout-rw-${code}`, 'data-payout-rw': code, value: state.roleWeights[code], min: '0', max: String(MAX_WEIGHT), step: 'any', inputmode: 'decimal', 'aria-label': t('roleWeightOf', { role: roleName(code) }) }))))));

        const resultCard = el('section', { class: 'payout-card payout-result', 'aria-labelledby': 'payout-result-title' },
            el('h4', { id: 'payout-result-title' }, t('stepResult')),
            el('div', { id: 'payout-out' }),
            el('div', { class: 'payout-actions' },
                el('button', { type: 'button', class: 'v-btn is-primary', id: 'payout-copy', 'data-payout-copy': '' }, t('copy')),
                el('button', { type: 'button', class: 'v-btn', id: 'payout-share', 'data-payout-share': '' }, t('share'))),
            el('p', { class: 'payout-note', id: 'payout-share-note' }),
            el('p', { class: 'payout-status', id: 'payout-status', role: 'status' }, notice),
            el('label', { class: 'payout-manual', id: 'payout-manual-box', hidden: !manualText }, el('span', { class: 'payout-cap' }, t('manual')),
                el('textarea', { class: 'v-field', id: 'payout-manual', readonly: true, rows: '6' })),
            el('details', { class: 'payout-preview', open: Boolean(previewOpen) }, el('summary', null, t('preview')), el('pre', { id: 'payout-preview-text', tabindex: '0' })));

        root.replaceChildren(...[
            el('header', { class: 'payout-head' }, el('h3', { id: 'payout-title' }, t('title')), el('p', null, t('intro'))),
            received && el('p', { class: 'payout-received', role: 'status' }, t('received')),
            el('div', { class: 'payout-layout' },
                el('div', { class: 'payout-inputs' }, moneyCard, crewCard), resultCard),
            el('div', { class: 'payout-foot' },
                el('button', { type: 'button', class: 'v-btn is-quiet', id: 'payout-reset', 'data-payout-reset': '' }, t('reset')),
                el('p', { class: 'payout-source' }, t('source')))].filter(Boolean));
        root.querySelector('#payout-manual').value = manualText;
        if (focusId) {
            const again = document.getElementById(focusId);
            again?.focus({ preventScroll: true });
            if (again && caret !== null) { try { again.setSelectionRange(caret, caret); } catch (_error) { /* 글자 위치를 못 옮기는 입력칸 */ } }
        }
        refresh();
    }

    // 결과 · 안내 줄만 고친다. 입력칸은 건드리지 않는다(한글 조합이 끊기지 않는다).
    let lastView = null;
    function refresh() {
        if (!root) return;
        const view = compute();
        lastView = view;
        const setNote = (id, textValue, bad) => {
            const note = document.getElementById(`${id}-note`);
            const field = document.getElementById(id);
            if (note) { note.textContent = textValue || ''; note.classList.toggle('is-error', Boolean(bad)); }
            if (field) { if (bad) field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid'); }
        };
        // 금액 칸 아래: 읽은 값(250만 → 2,500,000 aUEC) 또는 오류.
        for (const [key, id] of [['total', 'payout-total'], ['refine', 'payout-refine'], ['fuel', 'payout-fuel'], ['other', 'payout-other']]) {
            if (!document.getElementById(id)) continue;
            const value = readMoney(state[key]);
            if (view.errors[id]) setNote(id, view.errors[id], true);
            else setNote(id, Number.isFinite(value) && value >= 1000 ? t('reads', { amount: money(value) }) : '', false);
        }
        setNote('payout-cut', view.errors['payout-cut'], Boolean(view.errors['payout-cut']));
        const weightError = Object.keys(view.errors).find((id) => id.startsWith('payout-weight-'));
        const crewNote = document.getElementById('payout-crew-note');
        crewNote.textContent = view.errors['payout-crew'] || (weightError ? view.errors[weightError] : '');
        crewNote.classList.toggle('is-error', Boolean(crewNote.textContent));
        state.crew.forEach((_person, index) => {
            const field = document.getElementById(`payout-weight-${index}`);
            if (view.errors[`payout-weight-${index}`]) field?.setAttribute('aria-invalid', 'true'); else field?.removeAttribute('aria-invalid');
        });
        const net = document.getElementById('payout-net');
        if (net) net.textContent = view.result && view.result.net >= 0 ? `${t('net')}: ${money(view.result.net)}` : '';

        const out = document.getElementById('payout-out');
        const ready = Boolean(view.result?.ok);
        if (!ready) out.replaceChildren(el('p', { class: 'v-empty payout-empty' }, t(view.empty ? 'empty' : 'fixFirst')));
        else {
            const { result } = view;
            const row = (label, value, cls) => el('div', { class: cls || null }, el('dt', null, label), el('dd', null, value));
            out.replaceChildren(
                el('p', { class: 'payout-summary', id: 'payout-summary' }, t('summary', { amount: money(result.pool), count: H.num(state.crew.length) })),
                el('dl', { class: 'payout-sums' },
                    view.sale && row(t('sumSale'), money(view.total)),
                    view.sale && row(t('sumCost'), `− ${money(result.cost)}`),
                    view.cut > 0 && row(t('sumFleet', { percent: H.num(view.cut, { digits: 1 }) }), money(result.fleet), 'payout-fleet'),
                    row(t('sumPool'), money(result.pool), 'is-pool')),
                el('ol', { class: 'payout-list', 'aria-label': t('listLabel') }, state.crew.map((person, index) => el('li', null,
                    el('span', { class: 'payout-who' }, el('span', { class: 'payout-who-name' }, who(index)), person.role && el('span', { class: 'v-tag payout-role-tag' }, roleName(person.role))),
                    el('span', { class: 'payout-pct' }, `${H.num(result.percents[index], { digits: 1 })}%`),
                    el('strong', { class: 'payout-amount' }, money(result.shares[index]))))),
                el('p', { class: 'payout-rest', id: 'payout-rest' },
                    result.rest > 0 ? el('span', null, el('span', null, `${t('rest')} `), el('strong', null, money(result.rest))) : el('span', null, t('restNone')),
                    result.rest > 0 && el('small', null, t('restNote'))));
        }
        const copy = document.getElementById('payout-copy');
        copy.disabled = !ready;
        root.querySelector('.payout-preview').hidden = !ready;
        document.getElementById('payout-preview-text').textContent = ready ? discordText(view) : '';
        document.getElementById('payout-share-note').textContent = t(state.crew.some((person) => person.name) ? 'nameNote' : 'noNameNote');
    }

    // 이용자가 값을 바꿨다: 저장하고 주소(이름 없이)를 고쳐 쓴다.
    function changed() {
        if (received) { received = false; root.querySelector('.payout-received')?.remove(); }
        save();
        writeAddress();
    }
    function writeAddress() {
        if (!root?.isConnected || H.readHash('mining').tab !== 'split') return;
        const params = paramsOf(state);
        lastKey = keyOf(params);
        H.writeHash('mining', { tab: 'split', ...params });
    }
    function say(message) {
        notice = message;
        const status = document.getElementById('payout-status');
        if (status) status.textContent = message;
    }
    function showManual(textValue) {
        manualText = textValue;
        const box = document.getElementById('payout-manual-box');
        const area = document.getElementById('payout-manual');
        if (!box || !area) return;
        box.hidden = !textValue;
        area.value = textValue;
        if (textValue) { area.focus(); area.select(); }
    }
    // 클립보드: 비동기 API → 안 되면 임시 칸에서 복사 명령 → 그래도 안 되면 false(직접 복사할 칸을 보여 준다).
    async function copyText(textValue) {
        try {
            if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(textValue); return true; }
        } catch (_error) { /* 권한 없음 · 안전하지 않은 주소: 아래 방법으로 */ }
        const back = document.activeElement;
        const area = el('textarea', { class: 'payout-copybox', readonly: true, tabindex: '-1', 'aria-hidden': 'true' });
        area.value = textValue;
        root.append(area);
        let done = false;
        try { area.select(); done = document.execCommand('copy'); } catch (_error) { done = false; }
        area.remove();
        back?.focus?.({ preventScroll: true });
        return done;
    }
    async function onCopy() {
        if (!lastView?.result?.ok) return;
        const textValue = discordText(lastView);
        const done = await copyText(textValue);
        showManual(done ? '' : textValue);
        say(t(done ? 'copied' : 'copyFailed'));
    }
    async function onShare() {
        const params = paramsOf(state, true);
        const url = H.shareUrl('mining', { tab: 'split', ...params });
        const done = await copyText(url);
        showManual(done ? '' : url);
        const names = state.crew.filter((person) => person.name).length;
        say(done ? (names ? t('sharedNames', { count: H.num(names) }) : t('shared')) : t('shareFailed'));
    }

    function onClick(event) {
        const target = event.target.closest('button');
        if (!target || !root.contains(target)) return;
        if (target.dataset.payoutMode) {
            if (state.mode === target.dataset.payoutMode) return;
            state.mode = target.dataset.payoutMode;
            say(''); changed(); build();
            return;
        }
        if (target.hasAttribute('data-payout-add')) {
            if (state.crew.length >= MAX_CREW) return;
            state.crew.push({ name: '', role: '', weight: '1' });
            say(''); changed(); build();
            document.getElementById(`payout-name-${state.crew.length - 1}`)?.focus();
            return;
        }
        if (target.dataset.payoutRemove !== undefined) {
            if (state.crew.length <= 1) return;
            const index = Number(target.dataset.payoutRemove);
            state.crew.splice(index, 1);
            say(''); changed(); build();
            const next = document.getElementById(`payout-remove-${Math.min(index, state.crew.length - 1)}`);
            (next && !next.disabled ? next : document.getElementById('payout-add'))?.focus();
            return;
        }
        if (target.hasAttribute('data-payout-equal')) {
            for (const person of state.crew) person.weight = '1';
            say(''); changed(); build();
            return;
        }
        if (target.hasAttribute('data-payout-reset')) {
            state = freshState();
            showManual('');
            say(''); changed(); build();
            document.getElementById('payout-total')?.focus();
            return;
        }
        if (target.hasAttribute('data-payout-copy')) { onCopy(); return; }
        if (target.hasAttribute('data-payout-share')) onShare();
    }
    function onInput(event) {
        const field = event.target;
        const data = field.dataset || {};
        if (data.payoutMoney) state[data.payoutMoney] = field.value;
        else if (data.payoutName !== undefined) state.crew[Number(data.payoutName)].name = cleanName(field.value);
        else if (data.payoutWeight !== undefined) state.crew[Number(data.payoutWeight)].weight = field.value;
        else if (field.id === 'payout-cut') state.cut = field.value;
        else if (data.payoutRw) {
            state.roleWeights[data.payoutRw] = field.value;
            // 그 역할인 사람의 비율을 함께 바꾼다(읽을 수 있는 값일 때만).
            if (readWeight(field.value) !== undefined) state.crew.forEach((person, index) => {
                if (person.role !== data.payoutRw) return;
                person.weight = field.value;
                const input = document.getElementById(`payout-weight-${index}`);
                if (input) input.value = field.value;
            });
        } else return;
        say('');
        changed();
        refresh();
    }
    function onChange(event) {
        const field = event.target;
        if (field.id === 'payout-unit') state.unit = UNITS.includes(Number(field.value)) ? Number(field.value) : 1;
        else if (field.dataset?.payoutRole !== undefined) {
            const index = Number(field.dataset.payoutRole);
            const person = state.crew[index];
            person.role = ROLES.includes(field.value) ? field.value : '';
            // 역할을 고르면 그 역할의 기본 비율을 넣는다. 역할을 없애면 비율은 그대로 둔다.
            if (person.role && readWeight(state.roleWeights[person.role]) !== undefined) {
                person.weight = state.roleWeights[person.role];
                const input = document.getElementById(`payout-weight-${index}`);
                if (input) input.value = person.weight;
            }
        } else return;
        say('');
        changed();
        refresh();
    }

    // ── 올리기 ──────────────────────────────────────────────────────────────
    // mount(el, params): 처음이면 화면을 만들고, 주소 값이 지난번과 다르면 그 값을 받아들인다. 같은 값으로 다시 불려도 된다.
    function mount(target, params) {
        if (!target) return;
        const first = root !== target;
        if (first) {
            root = target;
            root.addEventListener('click', onClick);
            root.addEventListener('input', onInput);
            root.addEventListener('change', onChange);
        }
        const key = keyOf(params);
        if (!first && key === lastKey) return;
        const saved = state || loadSaved();
        const incoming = fromParams(params, saved);
        if (incoming) {
            // 주소의 값이 내가 저장한 계산과 같으면(내 주소를 다시 연 것) 저장한 쪽을 쓴다 — 이름이 남는다.
            const mine = saved && !params.n && keyOf(paramsOf(saved)) === keyOf(paramsOf(incoming));
            const full = Boolean(params.w);
            state = mine ? saved : incoming;
            received = !mine && full && Boolean(saved) && keyOf(paramsOf(saved)) !== keyOf(paramsOf(freshState()));
            lastKey = key;
            if (!mine && !full) { save(); build(); writeAddress(); return; } // total 만 온 링크: 내 구성에 채우고 주소를 정리한다
            build();
            return;
        }
        state = saved || freshState();
        received = false;
        lastKey = key;
        build();
        writeAddress();
    }

    window.VOLT_I18N?.onChange?.(() => { if (root?.isConnected && state) { notice = ''; build(); } });

    window.VOLT_PAYOUT = {
        mount,
        // 지금 계산의 주소 값(이름 없음). js/mining.js 가 탭을 열며 주소를 적을 때 쓴다.
        params: () => (state ? paramsOf(state) : paramsOf(loadSaved() || freshState())),
        split,
    };
})();
