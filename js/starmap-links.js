/**
 * VOLT 성계지도 링크 (window.VOLT_STARMAP.links · href · open) — 첫 화면부터 실린다.
 *
 * 성계지도 화면(js/starmap.js, 약 100KB)은 이용자가 #starmap 을 처음 열 때 VOLT_HELPER.loadTool 이 받는다.
 * 다른 화면(무역 경로·시세·순회 무역·임무·운송·채광·무역플래너)이 다는 "지도에서 보기" 링크와
 * "이전 화면으로 돌아가기" 기억은 지도 화면 없이도 동작해야 하므로 이 작은 파일에 둔다.
 * js/starmap.js 는 받은 뒤 같은 전역에 init · onRoute · onLanguageChange · debug 를 더한다.
 * 계약: docs/starmap.md 3.1, docs/helper-tools.md.
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    if (!H) return;
    const SECTION = 'starmap';
    const SYSTEMS = ['stanton', 'pyro', 'nyx'];

    // 지도에서 다른 도구 화면으로 돌아가는 링크: 도구 화면에서 #starmap 으로 넘어온 순간의 주소를 기억한다.
    let returnHash = '';
    window.addEventListener('hashchange', (event) => {
        const previous = new URL(event.oldURL).hash;
        if (!/^#starmap(?:\?|$)/.test(location.hash)) { returnHash = ''; return; }
        if (/^#(?:routes|market|missions|mining|hauling|tours|trade-planner)(?:\?|$)/.test(previous)) returnHash = previous;
    });

    const TEXT = {
        ko: { mapLinkCount: '{n}곳', actFocus: '지도에서 보기', guess: '추정' },
        en: { mapLinkCount: '{n} places', mapLinkCount1: '1 place', actFocus: 'Show on the map', guess: 'Estimate' },
    };
    const t = H.translator(TEXT);
    // 개수가 들어가는 문구: 영어는 하나일 때 단수 문구(<key>1)를 쓴다. 한국어는 그대로.
    function tn(key, n) {
        const one = H.lang() === 'en' && Number(n) === 1 && TEXT.en[`${key}1`] ? `${key}1` : key;
        return t(one, { n: typeof n === 'number' ? H.num(n) : n });
    }
    const esc = H.esc;
    function normalize(params) {
        const out = {};
        for (const [key, value] of Object.entries(params || {})) out[key] = Array.isArray(value) ? value.join(',') : value;
        return out;
    }

    // ── 다른 화면의 "지도에서 보기" ────────────────────────────────────────
    // 무역·임무·채광 화면은 장소 옆에 이 링크를 단다. 지도에 보일 수 있는 곳인지 /data/starmap/links.json
    // (scripts/starmap/build-link-index.mjs 가 지도 자료에서 만든 작은 목록)으로 먼저 확인하고, 아니면 빈 글자를 돌려준다.
    // 함대원 확인을 통과한 화면에서만 부른다. 통과하지 못했으면 요청 자체를 하지 않는다.
    const MARK_LIMIT = 140;
    const PIN_PATH = 'M8 1.2a4.6 4.6 0 0 0-4.6 4.6c0 3.3 4.6 9 4.6 9s4.6-5.7 4.6-9A4.6 4.6 0 0 0 8 1.2Zm0 6.4a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6Z';
    const PIN = `<svg class="volt-map-link-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="${PIN_PATH}"/></svg>`;
    const linkDb = { promise: null, ready: false, sysOf: new Map(), guess: new Set(), uex: new Map(), areas: {}, sites: {}, flat: [] };
    const names = new Map(); // 행성계 id → (장소 id → 이름 {en, ko})
    const linksAllowed = () => Boolean(document.getElementById(SECTION)?.hasAttribute('data-helper-allowed'));
    function loadLinks() {
        if (linkDb.ready) return Promise.resolve(true);
        if (!linksAllowed()) return Promise.resolve(false);
        if (!linkDb.promise) {
            linkDb.promise = H.loadJson('/data/starmap/links.json').then((data) => {
                for (const group of ['places', 'guess']) {
                    for (const sys of SYSTEMS) {
                        for (const id of data[group]?.[sys] || []) { linkDb.sysOf.set(id, sys); linkDb.flat.push(id); if (group === 'guess') linkDb.guess.add(id); }
                    }
                }
                for (const [terminal, id] of Object.entries(data.uex || {})) linkDb.uex.set(String(terminal), id);
                linkDb.areas = data.areas || {};
                linkDb.sites = data.sites || {};
                linkDb.ready = true;
                return true;
            }).catch(() => { linkDb.promise = null; return false; });
        }
        return linkDb.promise;
    }
    // 장소 글자(게임 기록 이름 또는 UEX 터미널 번호) → { id, sys, guess } 또는 null(지도에 보일 수 없음).
    function linkPlace(token) {
        if (!linkDb.ready || token === null || token === undefined || token === '') return null;
        const text = String(token);
        const id = linkDb.sysOf.has(text) ? text : (/^\d+$/.test(text) ? linkDb.uex.get(text) : null);
        return id ? { id, sys: linkDb.sysOf.get(id), guess: linkDb.guess.has(id) } : null;
    }
    // 지도에 적힌 이름(게임 한글 패치 이름). 그 행성계 자료를 이미 받아 두었을 때만 바로 돌려준다.
    function linkName(id) {
        for (const byId of names.values()) {
            if (byId.has(String(id))) { const name = byId.get(String(id)); return name ? H.name(name) : ''; }
        }
        return '';
    }
    // 이름이 필요하면 그 장소가 있는 행성계 자료 하나를 받아 온다 (임무 화면의 장소 조건 줄).
    // 성계지도 화면과 같은 주소라 VOLT_HELPER.loadJson 이 한 번만 받는다.
    function loadLinkName(id) {
        const hit = linkPlace(id);
        if (!hit || !linksAllowed()) return Promise.resolve('');
        return H.loadJson(`/data/starmap/${hit.sys}.json`).then((data) => {
            if (!names.has(hit.sys)) names.set(hit.sys, new Map((data.objects || []).map((object) => [object.id, object.name || null])));
            return linkName(hit.id);
        }).catch(() => '');
    }
    const linkArea = (id) => (linkDb.ready && Object.hasOwn(linkDb.areas, String(id)) ? linkDb.areas[String(id)] : null);
    function linkSite(id) {
        const site = linkDb.ready && Object.hasOwn(linkDb.sites, String(id)) ? linkDb.sites[String(id)] : null;
        if (!site) return null;
        const ids = (numbers) => (numbers || []).map((n) => linkDb.flat[n]).filter(Boolean);
        const at = ids(site.at);
        const near = ids(site.near);
        const first = at[0] || near[0];
        return { at, near, spots: site.spots || 0, sys: first ? linkDb.sysOf.get(first) : null };
    }
    // 화면이 준 값에서 지도에 보일 수 있는 것만 남긴다. 아무것도 안 남으면 null.
    //   focus: 장소 하나 · route: 장소들(순서대로, 둘 이상이 지도에 있어야 한다) · mark: 장소들 · area: 채광 구역 id(들) · site: 임무 현장 id
    function linkTarget(params) {
        if (!linkDb.ready) return null;
        const p = params || {};
        const arr = (value) => (Array.isArray(value) ? value : value === null || value === undefined || value === '' ? [] : [value]);
        const out = {};
        let sys = null;
        let shown = 0;
        let total = 0;
        let guess = false;
        const see = (hit) => { sys = sys || hit.sys; guess = guess || hit.guess; };
        if (arr(p.focus).length) {
            total += 1;
            const hit = linkPlace(p.focus);
            if (hit) { out.focus = hit.id; see(hit); shown += 1; }
        }
        const route = arr(p.route);
        if (route.length) {
            const hits = route.map(linkPlace);
            total += route.length;
            if (hits.filter(Boolean).length >= 2) {
                out.route = route.map((token, n) => (hits[n] ? hits[n].id : String(token)));
                hits.filter(Boolean).forEach(see);
                shown += hits.filter(Boolean).length;
            }
        }
        const mark = arr(p.mark);
        if (mark.length) {
            const hits = [...new Map(mark.map(linkPlace).filter(Boolean).map((hit) => [hit.id, hit])).values()];
            total += new Set(mark.map(String)).size;
            if (hits.length) {
                const kept = hits.slice(0, MARK_LIMIT);
                out.mark = kept.map((hit) => hit.id);
                kept.forEach(see);
                shown += kept.length;
            }
        }
        const areas = arr(p.area).map(String).filter((id) => linkArea(id));
        total += arr(p.area).length;
        if (areas.length) { out.area = [...new Set(areas)]; sys = sys || linkArea(areas[0])[0]; shown += out.area.length; }
        if (arr(p.site).length) {
            total += 1;
            const site = linkSite(p.site);
            if (site) { out.site = String(p.site); sys = sys || site.sys; shown += 1; guess = guess || (!site.at.length && !site.spots); }
        }
        if (!Object.keys(out).length) return null;
        if (SYSTEMS.includes(p.sys)) sys = p.sys;
        if (sys) out.sys = sys;
        return { params: out, href: H.buildHash(SECTION, normalize(out)), shown, total, guess, kind: Object.keys(out).find((key) => key !== 'sys') };
    }
    // 읽어 주는 이름은 화면에 보이는 글자(지도에서 보기 · 옆의 작은 말 · N곳 · 추정)로 시작하고, 그 뒤에 장소 이름을 붙인다.
    // 보이는 글자가 이름 안에 그대로 들어 있어야 음성 명령으로 누를 수 있다 (WCAG 2.5.3).
    const linkLabel = (shown, name) => `${shown.filter(Boolean).join(', ')}${name && !shown.includes(name) ? `: ${name}` : ''}`;
    // 링크 한 개의 HTML. 지도에 보일 것이 없으면 ''. opts: { name: 읽어 주는 이름, note: 옆에 작게 보일 말, count: true 면 "N곳"을 붙인다, cls: 덧붙일 class }
    function linkButton(params, opts = {}) {
        const target = linkTarget(params);
        if (!target) return '';
        const count = opts.count ? tn('mapLinkCount', target.shown) : '';
        const label = linkLabel([t('actFocus'), opts.note, count, target.guess && t('guess')], opts.name);
        return `<a class="volt-map-link${opts.cls ? ` ${esc(opts.cls)}` : ''}" href="${esc(target.href)}" data-map-link="${esc(target.kind)}" aria-label="${esc(label)}">${PIN}<span>${esc(t('actFocus'))}</span>${opts.note ? ` <small>${esc(opts.note)}</small>` : ''}${count ? ` <small>${esc(count)}</small>` : ''}${target.guess ? ` <small class="volt-map-link-guess">${esc(t('guess'))}</small>` : ''}</a>`;
    }

    // 같은 링크를 요소로 만든다 (HTML 글자를 쓰지 않고 요소를 직접 붙이는 화면용: 무역플래너). 보일 것이 없으면 null.
    function linkNode(params, opts = {}) {
        const target = linkTarget(params);
        if (!target) return null;
        const label = linkLabel([t('actFocus'), target.guess && t('guess')], opts.name);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        for (const [key, value] of [['class', 'volt-map-link-icon'], ['viewBox', '0 0 16 16'], ['aria-hidden', 'true'], ['focusable', 'false']]) svg.setAttribute(key, value);
        const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        shape.setAttribute('fill-rule', 'evenodd');
        shape.setAttribute('d', PIN_PATH);
        svg.append(shape);
        return H.el('a', { class: `volt-map-link${opts.cls ? ` ${opts.cls}` : ''}`, href: target.href, 'data-map-link': target.kind, 'aria-label': label }, svg, H.el('span', { text: t('actFocus') }),
            ...(target.guess ? [' ', H.el('small', { class: 'volt-map-link-guess', text: t('guess') })] : []));
    }

    window.VOLT_STARMAP = Object.assign(window.VOLT_STARMAP || {}, {
        links: { load: loadLinks, ready: () => linkDb.ready, place: linkPlace, area: linkArea, site: linkSite, target: linkTarget, button: linkButton, node: linkNode, name: linkName, loadName: loadLinkName },
        // 다른 화면이 쓰는 입구: href({ focus, route: [...], mark: [...], area, site, sys }) → '#starmap?...'
        href: (params) => H.buildHash(SECTION, normalize(params)),
        open: (params) => H.go(SECTION, normalize(params)),
        // 지도 화면의 "이전 화면으로 돌아가기" 주소 (도구 화면에서 넘어오지 않았으면 '').
        returnHash: () => returnHash,
    });
})();
