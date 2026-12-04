/**
 * VOLT "적재 검토" (Cargo fit check) — 시세 › 화물선 선택(#market?tab=ships) 맨 위에 놓이는 상자 넣어 보기.
 *
 * 받는 방법: VOLT_HELPER.loadTool('cargo-fit') (js/helper-common.js SHARED 한 줄). 화면은 js/market.js 가 빈 자리
 * (<div data-cargo-fit>)만 만들고 VOLT_CARGO_FIT.mount(자리, ctx) 로 채운다. 이 파일은 innerHTML 을 쓰지 않는다.
 *
 * 자료: data/trade/cargo.json 의 화물칸 구역(칸 수 c, 상자 한도 max · box · minBox, 개수 n)과
 *       data/trade/world.json 의 상자 모양(boxes[].cells). 모두 VOLT 가 게임 파일에서 뽑은 값이다.
 *       판단 방법은 이 파일이 직접 만든 것이다 (다른 사이트의 식 · 표 · 코드를 쓰지 않았다).
 *
 * 주소 값 (#market?tab=ships&...). js/market.js 가 읽고 쓴다:
 *   mix   상자 구성 "<SCU>x<개수>" 쉼표 목록. 예: mix=1x4,8x2,32x1
 *   est   1 = mix 가 운송 계약에서 추정해 채운 값
 *   min   1 = capacity(이미 있던 키)가 "최소 N SCU"
 *   fit   1 = 들어가는 함선만 보기
 *   cmp   나란히 비교할 함선 id (쉼표, 최대 3)
 *   box · capacity (이미 있던 키) — 상자 구성 없이 "가장 큰 상자 · 총량"만 볼 때
 * 내 함선은 주소에 넣지 않는다 (VOLT_JOURNEY.context).
 *
 * 공개 형태: window.VOLT_CARGO_FIT = { SIZES, parseMix, formatMix, mixTotal, check, mount }
 *   check(ship, mix, options) 는 화면과 무관한 계산이다 (tests/functions/cargo-fit.test.mjs).
 */
(function () {
    'use strict';

    const SIZES = [1, 2, 4, 8, 16, 24, 32];
    const MAX_COUNT = 999;
    const MAX_COMPARE = 3;
    const PAGE = 12;

    // ── 계산 (화면 없음) ────────────────────────────────────────────────────
    // mix = { 1: 4, 8: 2 } (SCU → 개수). 0 과 모르는 크기는 버린다.
    function cleanMix(mix) {
        const out = {};
        for (const size of SIZES) {
            const count = Math.floor(Number(mix && mix[size]) || 0);
            if (count > 0) out[size] = Math.min(count, MAX_COUNT);
        }
        return out;
    }
    function parseMix(value) {
        const out = {};
        for (const part of String(value || '').split(',')) {
            const match = /^(\d{1,2})x(\d{1,3})$/.exec(part.trim());
            if (!match) continue;
            const size = Number(match[1]);
            if (SIZES.includes(size)) out[size] = (out[size] || 0) + Number(match[2]);
        }
        return cleanMix(out);
    }
    function formatMix(mix) {
        const clean = cleanMix(mix);
        return SIZES.filter((size) => clean[size]).map((size) => `${size}x${clean[size]}`).join(',');
    }
    const mixTotal = (mix) => SIZES.reduce((sum, size) => sum + size * (Number(mix && mix[size]) || 0), 0);

    const volume = (dims) => dims[0] * dims[1] * dims[2];
    const sorted = (dims) => [...dims].sort((a, b) => a - b);
    const within = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] <= b[2];

    // 화물칸 구역을 낱개로 편다 (n 개짜리는 n 번).
    function expandGrids(ship) {
        const list = [];
        for (const grid of ship.g || []) {
            if (!Array.isArray(grid.c) || grid.c.length !== 3 || !grid.c.every((n) => Number.isInteger(n) && n > 0)) return null;
            const item = {
                c: grid.c, max: Array.isArray(grid.max) && grid.max.length === 3 ? grid.max : grid.c,
                box: Number(grid.box) || 0, minBox: Number(grid.minBox) || 1, volume: volume(grid.c),
            };
            for (let copy = 0; copy < (grid.n || 1); copy += 1) list.push(item);
        }
        return list;
    }

    // 상자를 놓는 방향. strict: 바닥에서 돌리기만 하고(세우지 않음) 각 축의 한도(max)를 축 그대로 지킨다.
    // loose: 세우거나 눕혀도 된다고 보고, 한도는 세 변을 크기순으로 맞대어 본다 (cargo.json 의 box 값과 같은 가정).
    function orientations(cells, grid, loose) {
        const [a, b, h] = cells;
        const all = loose ? [[a, b, h], [b, a, h], [a, h, b], [h, a, b], [b, h, a], [h, b, a]] : [[a, b, h], [b, a, h]];
        const seen = new Set();
        const limit = sorted(grid.max);
        return all.filter((dims) => {
            const key = dims.join('x');
            if (seen.has(key)) return false;
            seen.add(key);
            if (!within(dims, grid.c)) return false;
            return loose ? within(sorted(dims), limit) : within(dims, grid.max);
        });
    }

    // 한 구역에 상자 하나를 놓을 자리. 높이 지도(칸마다 지금 쌓인 높이)에서 바닥이 평평하고 가장 낮은 곳을 고른다.
    // 상자 밑이 전부 받쳐지는 자리만 쓰므로 뜬 상자나 겹치는 상자가 생기지 않는다.
    function findSpot(state, dims) {
        const [w, l, h] = dims;
        const W = state.c[0], L = state.c[1], H = state.c[2];
        const heights = state.heights;
        let best = null;
        for (let y = 0; y + l <= L; y += 1) {
            for (let x = 0; x + w <= W; x += 1) {
                const z = heights[y * W + x];
                if (z + h > H || (best && z >= best.z)) continue;
                let flat = true;
                for (let dy = 0; dy < l && flat; dy += 1) {
                    for (let dx = 0; dx < w; dx += 1) {
                        if (heights[(y + dy) * W + x + dx] !== z) { flat = false; break; }
                    }
                }
                if (!flat) continue;
                best = { x, y, z };
                if (z === 0) return best;
            }
        }
        return best;
    }

    // 큰 상자부터 차례로 놓아 본다. 다 놓으면 구역별로 쓴 양을, 하나라도 못 놓으면 null.
    function tryPack(grids, mix, shapes, loose, plan) {
        const states = grids.map((grid, index) => ({ ...grid, index, heights: new Uint8Array(grid.c[0] * grid.c[1]), used: 0, dead: new Set() }));
        const order = [...states].sort(plan.bigFirst
            ? (a, b) => b.volume - a.volume || a.index - b.index
            : (a, b) => a.box - b.box || a.volume - b.volume || a.index - b.index);
        const sizes = SIZES.filter((size) => mix[size]).sort((a, b) => b - a);
        for (const size of sizes) {
            const cells = shapes.get(size);
            for (let count = mix[size]; count > 0; count -= 1) {
                let placed = false;
                for (const state of order) {
                    // 같은 크기를 한 번 못 놓은 구역에는 다시 놓을 수 없다 (칸은 채워지기만 한다).
                    if (size > state.box || size < state.minBox || state.dead.has(size) || state.volume - state.used < size) continue;
                    let options = orientations(cells, state, loose);
                    if (plan.turned) options = [...options].reverse();
                    let best = null;
                    for (const dims of options) {
                        const spot = findSpot(state, dims);
                        if (spot && (!best || spot.z < best.spot.z)) best = { spot, dims };
                    }
                    if (!best) { state.dead.add(size); continue; }
                    const { spot, dims } = best;
                    for (let dy = 0; dy < dims[1]; dy += 1) {
                        for (let dx = 0; dx < dims[0]; dx += 1) state.heights[(spot.y + dy) * state.c[0] + spot.x + dx] = spot.z + dims[2];
                    }
                    state.used += size;
                    placed = true;
                    break;
                }
                if (!placed) return null;
            }
        }
        return states.map((state) => state.used);
    }

    const PLANS = [{ bigFirst: false, turned: false }, { bigFirst: true, turned: false }, { bigFirst: false, turned: true }, { bigFirst: true, turned: true }];
    function packAny(grids, mix, shapes, loose) {
        for (const plan of PLANS) {
            const used = tryPack(grids, mix, shapes, loose, plan);
            if (used) return used;
        }
        return null;
    }

    /**
     * 이 함선의 기본 화물칸에 이 상자들이 들어가는가.
     *   ship    = cargo.json 의 함선 한 줄 { scu, g: [{ c, max, box, minBox, n }] }
     *   mix     = { SCU: 개수 }
     *   options = { boxes: world.json 의 boxes, total: 총량만 알 때 SCU, maxBox: 총량만 알 때 가장 큰 상자 }
     * → { verdict, reason, ...숫자 }
     *   verdict  yes     직접 쌓아 보아 다 놓였다 (바닥에서 돌리기만, 축별 한도 지킴)
     *            maybe   아마 가능 (확인 필요): 세우거나 눕혀야 놓이거나, 상자 구성을 몰라 총량만 봤다
     *            unsure  부피는 남지만 다 쌓는 방법을 찾지 못했다 (안 들어간다는 증명은 아니다)
     *            no      확실히 안 들어간다 (가장 큰 상자 · 총량 · 큰 상자 자리 부족 · 화물칸 없음)
     *            unknown 화물칸 치수가 게임 자료에 없다
     */
    function check(ship, mixInput, options) {
        const opts = options || {};
        const mix = cleanMix(mixInput);
        const sizes = SIZES.filter((size) => mix[size]);
        const totalOnly = !sizes.length;
        const total = totalOnly ? Math.max(0, Number(opts.total) || 0) : mixTotal(mix);
        const largest = totalOnly ? (SIZES.includes(Number(opts.maxBox)) ? Number(opts.maxBox) : 0) : sizes[sizes.length - 1];
        const base = { total, largest };
        if (!ship || typeof ship.scu !== 'number') return { ...base, verdict: 'unknown', reason: 'no-data' };
        if (!(ship.scu > 0) || !ship.g || !ship.g.length) return { ...base, verdict: 'no', reason: 'no-hold', scu: 0 };
        const grids = expandGrids(ship);
        if (!grids || !grids.length) return { ...base, verdict: 'unknown', reason: 'no-data' };
        const shipMax = Math.max(...grids.map((grid) => grid.box));
        const info = { ...base, scu: ship.scu, shipMax, free: ship.scu - total };
        if (!total && !largest) return { ...info, verdict: 'empty', reason: 'empty' };
        if (largest > shipMax) return { ...info, verdict: 'no', reason: 'box-too-big', box: largest, limit: shipMax };
        if (total > ship.scu) return { ...info, verdict: 'no', reason: 'over-capacity', over: total - ship.scu };
        if (totalOnly) return { ...info, verdict: 'maybe', reason: 'total-only' };
        // 이 크기를 받는 구역이 하나도 없다 (예: 32 SCU 상자만 받는 화물칸에 작은 상자).
        for (const size of sizes) {
            if (!grids.some((grid) => size <= grid.box && size >= grid.minBox)) {
                return { ...info, verdict: 'no', reason: 'box-too-small', box: size, limit: Math.min(...grids.map((grid) => grid.minBox)) };
            }
        }
        // 부피 한도: s 이상인 상자는 s 이상을 받는 구역에만, s 이하인 상자는 최소 크기가 s 이하인 구역에만 들어간다.
        for (let index = sizes.length - 1; index >= 0; index -= 1) {
            const size = sizes[index];
            const need = sizes.filter((other) => other >= size).reduce((sum, other) => sum + other * mix[other], 0);
            const room = grids.filter((grid) => grid.box >= size).reduce((sum, grid) => sum + grid.volume, 0);
            if (need > room) return { ...info, verdict: 'no', reason: 'big-box-room', box: size, need, room };
        }
        for (const size of sizes) {
            const need = sizes.filter((other) => other <= size).reduce((sum, other) => sum + other * mix[other], 0);
            const room = grids.filter((grid) => grid.minBox <= size).reduce((sum, grid) => sum + grid.volume, 0);
            if (need > room) return { ...info, verdict: 'no', reason: 'small-box-room', box: size, need, room };
        }
        // 직접 쌓아 보기. 상자 모양(칸 수)이 자료에 없으면 쌓아 볼 수 없다.
        const shapes = new Map();
        for (const box of opts.boxes || []) {
            if (box && SIZES.includes(box.scu) && Array.isArray(box.cells) && box.cells.length === 3 && volume(box.cells) === box.scu) shapes.set(box.scu, box.cells);
        }
        if (sizes.some((size) => !shapes.has(size))) return { ...info, verdict: 'maybe', reason: 'no-box-shape' };
        const strict = packAny(grids, mix, shapes, false);
        if (strict) return { ...info, verdict: 'yes', reason: 'packed', used: strict };
        const loose = packAny(grids, mix, shapes, true);
        if (loose) return { ...info, verdict: 'maybe', reason: 'needs-turning', used: loose };
        return { ...info, verdict: 'unsure', reason: 'no-layout' };
    }

    // ── 화면 ────────────────────────────────────────────────────────────────
    const TEXT = {
        ko: {
            title: '적재 검토',
            lead: '적재할 상자 개수를 입력하면 함선별로 기본 화물칸 적재 가능 여부를 판정합니다.',
            boxLabel: '{n} SCU 상자',
            boxCount: '{n} SCU 상자 개수',
            minus: '{n} SCU 상자 1개 제거',
            plus: '{n} SCU 상자 1개 추가',
            total: '합계',
            totalBoxes: '상자 {n}개',
            clear: '비우기',
            share: '주소 복사',
            copied: '주소를 복사했습니다. 내 함선은 주소에 들어가지 않습니다.',
            copyFailed: '주소를 복사하지 못했습니다.',
            estTag: '추정',
            estNote: '운송 계약에서 채운 값입니다. 계약에는 상자 개수가 없어, 주문마다 가장 많은 양을 가장 큰 상자부터 채운 것으로 가정했습니다. 실제 상자는 게임에서 확인하세요.',
            totalOnly: '상자 구성 없이 총량만 봅니다: {total} · 가장 큰 상자 {box}.',
            totalOnlyLeast: '이 계약은 "최소 {total}"만 적혀 있어 총량만 채웠습니다 (가장 큰 상자 {box}). 실제 양은 더 많을 수 있습니다.',
            totalOnlyHint: '상자 개수를 넣으면 직접 쌓아 봅니다.',
            anyBox: '모름',
            empty: '아직 넣은 상자가 없습니다. 위에서 상자 개수를 넣어 보세요.',
            loading: '화물칸 자료를 불러오는 중입니다…',
            resultsTitle: '함선별 결과',
            summary: '적재 가능 {yes}척 · 조건부 가능 {maybe}척 · 확인 필요 {unsure}척 · 적재 불가 {no}척 · 알 수 없음 {unknown}척',
            filterLabel: '보여 줄 함선',
            filterAll: '전체',
            filterFit: '적재 가능 함선만',
            v_yes: '적재 가능',
            v_maybe: '조건부 가능 (확인 필요)',
            v_unsure: '확인 필요',
            v_no: '적재 불가',
            v_unknown: '알 수 없음',
            r_packed: '기본 화물칸에 다 쌓였습니다. 남는 자리 {free}.',
            r_needs_turning: '게임 자료에 적힌 방향 그대로는 다 놓이지 않고, 상자를 다른 방향으로 돌려야 다 쌓입니다. 그렇게 돌려도 되는지는 확인하지 못했습니다.',
            r_total_only: '총량과 가장 큰 상자만 봤습니다. 상자 구성에 따라 안 들어갈 수 있습니다. 남는 자리 {free}.',
            r_no_box_shape: '부피는 들어가지만 상자 모양이 자료에 없어 쌓아 보지 못했습니다.',
            r_no_layout: '부피는 {free} 남지만 다 쌓는 방법을 찾지 못했습니다. 안 들어갈 수 있습니다.',
            r_box_too_big: '가장 큰 상자({box}) 적재 불가. 이 함선은 {limit} 상자까지.',
            r_over_capacity: '총량이 화물칸보다 {over} 많음 ({total} / {scu}).',
            r_box_too_small: '{box} 상자를 받는 구역이 없음. 이 화물칸은 {limit} 상자부터.',
            r_big_box_room: '{box} 이상 상자를 넣을 구역이 모자람 (필요 {need} / 자리 {room}).',
            r_small_box_room: '{box} 이하 상자를 넣을 구역이 모자람 (필요 {need} / 자리 {room}).',
            r_no_hold: '기본 장착에 화물칸이 없음.',
            r_no_data: '화물칸 치수가 게임 자료에 없음.',
            mine: '내 함선',
            mineNone: '"내 함선"을 고르면 그 함선의 결과를 맨 위에 보여 줍니다.',
            holdLine: '화물칸 {scu} · 가장 큰 상자 {box}',
            holdLink: '{name} 화물칸 보기',
            compare: '비교',
            compareName: '비교: {name}',
            compareFull: '비교는 {n}척까지입니다.',
            compareTitle: '나란히 비교',
            compareHint: '함선 줄의 "비교"를 눌러 2~3척을 고르면 여기에 나란히 보입니다.',
            compareRemove: '{name} 비교에서 제외',
            compareClear: '비교 비우기',
            gridsTitle: '화물칸 구역',
            gridLine: '{w}×{l}×{h}칸 · {scu} · 최대 {box} 상자',
            gridCount: '{n}개',
            gridUsed: '쓴 양 {used} / {scu}',
            gridAria: '화물칸 구역 {i}: 가로 {w}칸, 세로 {l}칸, 높이 {h}칸',
            schematicNote: '구역의 가로×세로 칸 수만 그린 그림입니다. 함선 안의 위치와 실제 모양이 아닙니다 (자료에 없음).',
            rowFree: '남는 자리',
            rowBiggest: '가장 큰 상자',
            rowHold: '화물칸',
            more: '{n}척 더 보기',
            shown: '{n} / {total}척',
            noFit: '이 상자를 모두 적재할 수 있는 함선이 없습니다.',
            howTitle: '판정 기준',
            how1: '함선마다 게임 자료의 기본 화물칸 구역(가로×세로×높이 칸 수, 받을 수 있는 가장 큰 상자)과 상자 모양만 씁니다. 1칸 = 1 SCU 입니다.',
            how2: '"적재 불가"는 확실할 때만 적습니다: 가장 큰 상자가 한도보다 크거나, 총량이 화물칸보다 많거나, 큰 상자를 받는 구역의 자리가 모자랄 때입니다.',
            how3: '"적재 가능"은 큰 상자부터 구역 바닥에 차례로 쌓아 보아 전부 놓였을 때만 적습니다. 상자는 바닥에서 돌리기만 하고 세우지 않으며, 구역마다 자료에 적힌 가로 · 세로 · 높이 한도를 그대로 지키고, 밑이 다 받쳐지는 자리에만 놓습니다.',
            how4: '상자를 자료에 적힌 방향과 다르게 돌려야만(세우기 · 눕히기 포함) 놓이면 "조건부 가능 (확인 필요)", 부피는 남는데 쌓는 방법을 찾지 못하면 "확인 필요"입니다. VOLT 가 만든 간단한 방법이라 더 좋은 쌓는 방법이 있을 수 있습니다.',
            how5: '상자 회전 규칙은 확인되지 않았습니다. 화물칸 문 크기, 구역의 위치, 선택 모듈 · 광석 포드 · 인양 화물칸도 자료에 없어 넣지 않았습니다. 게임에서 확인한 값이 아닙니다.',
        },
        en: {
            title: 'Cargo fit check',
            lead: 'Enter how many boxes you need to carry to see, ship by ship, whether they fit the default cargo hold.',
            boxLabel: '{n} SCU box',
            boxCount: 'Number of {n} SCU boxes',
            minus: 'Remove one {n} SCU box',
            plus: 'Add one {n} SCU box',
            total: 'Total',
            totalBoxes: '{n} boxes',
            clear: 'Clear',
            share: 'Copy link',
            copied: 'Link copied. Your ship is not in the link.',
            copyFailed: 'The link could not be copied.',
            estTag: 'Estimate',
            estNote: 'Filled in from a hauling contract. The contract does not list box counts, so each order is assumed to be its largest amount packed into the largest boxes first. Check the real boxes in game.',
            totalOnly: 'Checking the total only, without a box mix: {total} · largest box {box}.',
            totalOnlyLeast: 'This contract only says "at least {total}", so only the total is filled in (largest box {box}). The real amount may be larger.',
            totalOnlyHint: 'Enter box counts to have them stacked for real.',
            anyBox: 'unknown',
            empty: 'No boxes yet. Enter box counts above.',
            loading: 'Loading cargo hold data…',
            resultsTitle: 'Result per ship',
            summary: 'Fits {yes} · Conditional {maybe} · Needs checking {unsure} · Does not fit {no} · Unknown {unknown}',
            filterLabel: 'Ships to show',
            filterAll: 'All',
            filterFit: 'Fitting ships only',
            v_yes: 'Fits',
            v_maybe: 'Conditional (verify in game)',
            v_unsure: 'Needs checking',
            v_no: 'Does not fit',
            v_unknown: 'Unknown',
            r_packed: 'Everything stacked in the default hold. {free} left over.',
            r_needs_turning: 'It does not all stack in the direction given in the game data, only with boxes turned another way. Whether that turn is allowed is not verified.',
            r_total_only: 'Only the total and the largest box were checked. Some box mixes may not fit. {free} left over.',
            r_no_box_shape: 'The volume fits, but the box shape is not in the data so stacking was not tried.',
            r_no_layout: '{free} of volume is left, but no way to stack everything was found. It may not fit.',
            r_box_too_big: 'The largest box ({box}) does not fit. This ship takes boxes up to {limit}.',
            r_over_capacity: 'The total is {over} more than the hold ({total} / {scu}).',
            r_box_too_small: 'No grid takes a {box} box. This hold starts at {limit} boxes.',
            r_big_box_room: 'Not enough room in the grids that take {box} boxes or larger (need {need} / room {room}).',
            r_small_box_room: 'Not enough room in the grids that take {box} boxes or smaller (need {need} / room {room}).',
            r_no_hold: 'No cargo hold in the default loadout.',
            r_no_data: 'The hold dimensions are not in the game data.',
            mine: 'My ship',
            mineNone: 'Choose "My ship" to see its result at the top.',
            holdLine: 'Hold {scu} · largest box {box}',
            holdLink: 'View the hold of {name}',
            compare: 'Compare',
            compareName: 'Compare: {name}',
            compareFull: 'You can compare up to {n} ships.',
            compareTitle: 'Side by side',
            compareHint: 'Tick "Compare" on 2 or 3 ships to see them side by side here.',
            compareRemove: 'Remove {name} from the comparison',
            compareClear: 'Clear comparison',
            gridsTitle: 'Cargo grids',
            gridLine: '{w}×{l}×{h} cells · {scu} · boxes up to {box}',
            gridCount: '×{n}',
            gridUsed: 'Used {used} / {scu}',
            gridAria: 'Cargo grid {i}: {w} cells wide, {l} cells long, {h} cells high',
            schematicNote: 'The drawing shows only each grid\'s width × length in cells. It is not the position or real shape inside the ship (not in the data).',
            rowFree: 'Left over',
            rowBiggest: 'Largest box',
            rowHold: 'Hold',
            more: 'Show {n} more',
            shown: '{n} of {total} ships',
            noFit: 'No ship fits these boxes.',
            howTitle: 'Assessment criteria',
            how1: 'For each ship only the default cargo grids from the game data (width × length × height in cells, largest box allowed) and the box shapes are used. 1 cell = 1 SCU.',
            how2: '"Does not fit" is shown only when it is certain: the largest box is over the limit, the total is over the hold, or the grids that take the big boxes do not have enough room.',
            how3: '"Fits" is shown only when every box was actually placed, largest first, on the floor of the grids. Boxes are only turned on the floor, never stood up, the width, length and height limits of each grid are kept as written in the data, and a box is placed only where it is fully supported.',
            how4: 'If it only works with boxes turned differently from the direction in the data (including stood up or laid down) it says "Conditional (verify in game)"; if volume is left but no stacking was found it says "Needs checking". This is VOLT\'s own simple method, so a better stacking may exist.',
            how5: 'Box rotation rules are not verified. Door sizes, grid positions, optional modules, ore pods and salvage holds are not in the data and are not included. These values were not checked in game.',
        },
    };

    const H = () => window.VOLT_HELPER;
    let translate = null;
    const t = (key, vars) => { translate = translate || H().translator(TEXT); return translate(key, vars); };

    const ORDER = { yes: 0, maybe: 1, unsure: 2, no: 3, unknown: 4, empty: 5 };
    const state = { mix: {}, est: false, least: false, fit: false, cmp: [], limit: PAGE, status: '' };
    let ctx = null;
    let node = null;         // 한 번 만든 뒤 다시 그릴 때마다 자리에 옮겨 넣는 뿌리
    let parts = null;
    let lastKey = '';
    let lastLang = '';
    let results = null;      // { key, rows }

    const el = (...args) => H().el(...args);
    const scu = (value) => H().scu(value);
    const myShip = () => {
        const own = window.VOLT_JOURNEY && window.VOLT_JOURNEY.context && typeof window.VOLT_JOURNEY.context.get === 'function' ? window.VOLT_JOURNEY.context.get() : null;
        return (own && own.ship) || (ctx && ctx.myShip) || null;
    };
    const totalOnly = () => !formatMix(state.mix) && ctx && (ctx.capacity || ctx.box) ? { total: ctx.capacity || 0, maxBox: ctx.box || 0 } : null;
    const hasQuery = () => Boolean(formatMix(state.mix)) || Boolean(totalOnly());

    function params() {
        return { mix: formatMix(state.mix) || null, est: state.est && formatMix(state.mix) ? 1 : null, min: state.least && !formatMix(state.mix) ? 1 : null, fit: state.fit ? 1 : null, cmp: state.cmp.join(',') || null };
    }
    function push() {
        if (ctx && typeof ctx.onChange === 'function') ctx.onChange(params());
    }

    function reasonText(result) {
        const key = `r_${result.reason.replace(/-/g, '_')}`;
        return t(key, {
            free: scu(Math.max(0, result.free || 0)), box: scu(result.box || 0), limit: scu(result.limit || 0), over: scu(result.over || 0),
            total: scu(result.total || 0), scu: scu(result.scu || 0), need: scu(result.need || 0), room: scu(result.room || 0),
        });
    }

    function compute() {
        const only = totalOnly();
        const key = JSON.stringify([formatMix(state.mix), only, ctx.ships.length]);
        if (results && results.key === key) return results.rows;
        const rows = [];
        for (const ship of ctx.ships) {
            // 화물칸이 없는 함선(0 SCU)은 목록에 넣지 않는다. 내 함선이면 따로 보여 준다.
            if (ship.scu === 0) continue;
            rows.push({ id: ship.id, ship, result: check(ship, state.mix, { boxes: ctx.boxes, ...(only || {}) }) });
        }
        results = { key, rows };
        return rows;
    }
    const resultFor = (id) => {
        const ship = ctx.ships.find((item) => item.id === id);
        if (!ship) return null;
        const only = totalOnly();
        return (compute().find((row) => row.id === id)) || { id, ship, result: check(ship, state.mix, { boxes: ctx.boxes, ...(only || {}) }) };
    };

    function tag(verdict) {
        return el('span', { class: `v-tag cargo-fit-verdict is-${verdict}`, 'data-verdict': verdict }, t(`v_${verdict}`));
    }

    // 구역 그림: 가로×세로 칸 수만. 위치 · 실제 모양은 그리지 않는다.
    function schematic(ship, used) {
        const SVG = 'http://www.w3.org/2000/svg';
        const list = el('ul', { class: 'cargo-fit-grids' });
        let index = 0;
        let offset = 0;
        for (const grid of ship.g || []) {
            index += 1;
            const [w, l, h] = grid.c;
            const copies = grid.n || 1;
            const cell = Math.max(4, Math.min(12, Math.floor(160 / Math.max(w, l))));
            const svg = document.createElementNS(SVG, 'svg');
            // 긴 변을 가로로 눕혀 그린다 (세로 = 가로 칸 수 w, 가로 = 세로 칸 수 l).
            svg.setAttribute('viewBox', `0 0 ${l * cell + 2} ${w * cell + 2}`);
            svg.setAttribute('width', String(l * cell + 2));
            svg.setAttribute('height', String(w * cell + 2));
            svg.setAttribute('class', 'cargo-fit-grid-svg');
            svg.setAttribute('role', 'img');
            svg.setAttribute('aria-label', t('gridAria', { i: index, w, l, h }));
            const frame = document.createElementNS(SVG, 'rect');
            frame.setAttribute('x', '1'); frame.setAttribute('y', '1');
            frame.setAttribute('width', String(l * cell)); frame.setAttribute('height', String(w * cell));
            frame.setAttribute('class', 'cargo-fit-grid-frame');
            svg.append(frame);
            for (let x = 1; x < l; x += 1) {
                const line = document.createElementNS(SVG, 'line');
                line.setAttribute('x1', String(1 + x * cell)); line.setAttribute('x2', String(1 + x * cell));
                line.setAttribute('y1', '1'); line.setAttribute('y2', String(1 + w * cell));
                line.setAttribute('class', 'cargo-fit-grid-line');
                svg.append(line);
            }
            for (let y = 1; y < w; y += 1) {
                const line = document.createElementNS(SVG, 'line');
                line.setAttribute('y1', String(1 + y * cell)); line.setAttribute('y2', String(1 + y * cell));
                line.setAttribute('x1', '1'); line.setAttribute('x2', String(1 + l * cell));
                line.setAttribute('class', 'cargo-fit-grid-line');
                svg.append(line);
            }
            const size = w * l * h;
            const lines = [el('span', {}, t('gridLine', { w, l, h, scu: scu(size), box: scu(grid.box) }) + (copies > 1 ? ` · ${t('gridCount', { n: copies })}` : ''))];
            if (used) {
                const sum = used.slice(offset, offset + copies).reduce((a, b) => a + b, 0);
                lines.push(el('small', {}, t('gridUsed', { used: scu(sum), scu: scu(size * copies) })));
            }
            offset += copies;
            list.append(el('li', {}, svg, el('div', { class: 'cargo-fit-grid-text' }, lines)));
        }
        return list;
    }

    function shipRow(row, mine) {
        const name = ctx.name(row.id);
        const result = row.result;
        const known = typeof row.ship.scu === 'number';
        const item = el('li', { class: `cargo-fit-row${mine ? ' is-mine' : ''}`, 'data-ship': row.id, 'data-verdict': result.verdict });
        const head = el('div', { class: 'cargo-fit-row-head' }, tag(result.verdict));
        if (mine) head.append(el('span', { class: 'v-tag cargo-fit-mine-tag' }, t('mine')));
        const link = el('a', { class: 'cargo-fit-name', href: ctx.holdHref(row.id), 'data-hold': row.id, 'data-k': `fit-hold-${mine ? 'mine-' : ''}${row.id}`, 'aria-label': t('holdLink', { name }) }, name);
        const hold = el('span', { class: 'cargo-fit-hold' }, known && row.ship.scu > 0
            ? t('holdLine', { scu: scu(row.ship.scu), box: scu(result.shipMax || 0) })
            : (known ? t('r_no_hold') : H().unknown('game')));
        const pressed = state.cmp.includes(row.id);
        const compare = el('button', {
            type: 'button', class: 'v-chip cargo-fit-compare', 'aria-pressed': String(pressed), 'data-fit-compare': row.id, 'data-k': `fit-cmp-${mine ? 'mine-' : ''}${row.id}`,
            'aria-label': t('compareName', { name }),
        }, t('compare'));
        if (!known || !(row.ship.scu > 0)) compare.disabled = true;
        item.append(head, el('div', { class: 'cargo-fit-row-main' }, link, hold), el('p', { class: 'cargo-fit-reason' }, reasonText(result)), compare);
        return item;
    }

    function drawCompare() {
        const box = parts.compare;
        box.replaceChildren();
        const ids = state.cmp.filter((id) => ctx.ships.some((ship) => ship.id === id));
        box.hidden = !ids.length;
        if (!ids.length) return;
        const head = el('div', { class: 'cargo-fit-compare-head' }, el('h4', {}, t('compareTitle')),
            el('button', { type: 'button', class: 'v-btn is-quiet is-sm', 'data-fit-act': 'cmp-clear', 'data-k': 'fit-cmp-clear' }, t('compareClear')));
        const cols = el('div', { class: 'cargo-fit-compare-cols', 'data-count': ids.length });
        const own = myShip();
        for (const id of ids) {
            const row = resultFor(id);
            const name = ctx.name(id);
            const result = row.result;
            const facts = el('dl', { class: 'cargo-fit-facts' },
                el('div', {}, el('dt', {}, t('rowHold')), el('dd', {}, scu(row.ship.scu))),
                el('div', {}, el('dt', {}, t('rowBiggest')), el('dd', {}, scu(result.shipMax || 0))),
                el('div', {}, el('dt', {}, t('rowFree')), el('dd', {}, result.verdict === 'empty' || result.free >= 0 ? scu(Math.max(0, result.free ?? row.ship.scu)) : `−${scu(-result.free)}`)));
            const card = el('article', { class: `v-card cargo-fit-card${id === own ? ' is-mine' : ''}`, 'data-compare-ship': id },
                el('header', { class: 'cargo-fit-card-head' },
                    el('h5', {}, name),
                    el('button', { type: 'button', class: 'v-btn is-quiet is-sm cargo-fit-remove', 'data-fit-compare': id, 'data-k': `fit-cmp-x-${id}`, 'aria-label': t('compareRemove', { name }) }, '×')),
                el('div', { class: 'cargo-fit-row-head' }, result.verdict === 'empty' ? null : tag(result.verdict), id === own ? el('span', { class: 'v-tag cargo-fit-mine-tag' }, t('mine')) : null),
                result.verdict === 'empty' ? null : el('p', { class: 'cargo-fit-reason' }, reasonText(result)),
                facts,
                el('h6', {}, t('gridsTitle')),
                schematic(row.ship, result.verdict === 'yes' ? result.used : null));
            cols.append(card);
        }
        box.append(...[head, ids.length < 2 ? el('p', { class: 'cargo-fit-note' }, t('compareHint')) : null, cols, el('p', { class: 'cargo-fit-note' }, t('schematicNote'))].filter(Boolean));
    }

    function drawResults() {
        const box = parts.results;
        box.replaceChildren();
        const own = myShip();
        if (!ctx.ships.length) { box.append(el('p', { class: 'v-empty', role: 'status' }, t('loading'))); return; }
        if (!hasQuery()) {
            box.append(el('p', { class: 'v-empty cargo-fit-empty' }, t('empty')));
            return;
        }
        const rows = compute();
        const counts = { yes: 0, maybe: 0, unsure: 0, no: 0, unknown: 0 };
        for (const row of rows) counts[row.result.verdict] = (counts[row.result.verdict] || 0) + 1;
        const seg = el('div', { class: 'v-seg cargo-fit-filter', role: 'group', 'aria-label': t('filterLabel') },
            el('button', { type: 'button', 'aria-pressed': String(!state.fit), 'data-fit-act': 'all', 'data-k': 'fit-all' }, t('filterAll')),
            el('button', { type: 'button', 'aria-pressed': String(state.fit), 'data-fit-act': 'fit', 'data-k': 'fit-only' }, t('filterFit')));
        box.append(el('div', { class: 'cargo-fit-results-head' }, el('h4', { id: 'cargo-fit-results-title' }, t('resultsTitle')), seg),
            el('p', { class: 'cargo-fit-note', role: 'status', 'data-fit-summary': '' }, t('summary', Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, H().num(value)])))));
        const list = el('ul', { class: 'cargo-fit-list', 'aria-labelledby': 'cargo-fit-results-title' });
        // 내 함선은 결과가 무엇이든 맨 위에 둔다.
        const mine = own ? resultFor(own) : null;
        if (mine) list.append(shipRow(mine, true));
        else box.append(el('p', { class: 'cargo-fit-note', 'data-fit-mine-none': '' }, t('mineNone')));
        const sortedRows = rows.filter((row) => row.id !== own && (!state.fit || row.result.verdict === 'yes' || row.result.verdict === 'maybe'))
            .sort((a, b) => ORDER[a.result.verdict] - ORDER[b.result.verdict] || (a.ship.scu ?? Infinity) - (b.ship.scu ?? Infinity) || ctx.name(a.id).localeCompare(ctx.name(b.id)));
        for (const row of sortedRows.slice(0, state.limit)) list.append(shipRow(row, false));
        box.append(list);
        if (!sortedRows.length && state.fit) box.append(el('p', { class: 'v-empty' }, t('noFit')));
        if (sortedRows.length > state.limit) {
            box.append(el('p', { class: 'cargo-fit-more' },
                el('span', { class: 'cargo-fit-note' }, t('shown', { n: H().num(Math.min(state.limit, sortedRows.length)), total: H().num(sortedRows.length) })),
                el('button', { type: 'button', class: 'v-btn', 'data-fit-act': 'more', 'data-k': 'fit-more' }, t('more', { n: H().num(Math.min(PAGE * 2, sortedRows.length - state.limit)) }))));
        }
    }

    function drawTotals() {
        const total = mixTotal(state.mix);
        const count = SIZES.reduce((sum, size) => sum + (state.mix[size] || 0), 0);
        parts.total.textContent = `${t('total')} ${scu(total)} · ${t('totalBoxes', { n: H().num(count) })}`;
        for (const size of SIZES) {
            const field = parts.fields.get(size);
            const value = String(state.mix[size] || 0);
            if (field.value !== value && document.activeElement !== field) field.value = value;
            parts.minus.get(size).disabled = !(state.mix[size] > 0);
            parts.plus.get(size).disabled = (state.mix[size] || 0) >= MAX_COUNT;
        }
        parts.clear.disabled = !count;
        const only = totalOnly();
        parts.note.replaceChildren();
        if (state.est && count) parts.note.append(el('p', { class: 'cargo-fit-note', 'data-fit-est': '' }, el('span', { class: 'v-tag' }, t('estTag')), ' ', t('estNote')));
        if (only) {
            parts.note.append(el('p', { class: 'cargo-fit-note', 'data-fit-total-only': '' },
                t(state.least ? 'totalOnlyLeast' : 'totalOnly', { total: scu(only.total), box: only.maxBox ? scu(only.maxBox) : t('anyBox') }), ' ', t('totalOnlyHint')));
        }
        parts.status.textContent = state.status;
    }

    function build() {
        const fields = new Map(), minus = new Map(), plus = new Map();
        const steppers = el('div', { class: 'cargo-fit-steppers', role: 'group', 'aria-labelledby': 'cargo-fit-title' });
        for (const size of SIZES) {
            const id = `cargo-fit-box-${size}`;
            const less = el('button', { type: 'button', class: 'v-btn cargo-fit-step', 'data-fit-step': '-1', 'data-size': size, 'data-k': `fit-minus-${size}`, 'aria-label': t('minus', { n: size }) }, '−');
            const field = el('input', { id, class: 'v-field cargo-fit-count', type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 3, value: '0', 'data-fit-count': size, 'data-k': `fit-count-${size}`, 'aria-label': t('boxCount', { n: size }) });
            const more = el('button', { type: 'button', class: 'v-btn cargo-fit-step', 'data-fit-step': '1', 'data-size': size, 'data-k': `fit-plus-${size}`, 'aria-label': t('plus', { n: size }) }, '+');
            fields.set(size, field); minus.set(size, less); plus.set(size, more);
            steppers.append(el('div', { class: 'cargo-fit-stepper' }, el('label', { for: id, class: 'cargo-fit-size' }, t('boxLabel', { n: size })), el('div', { class: 'cargo-fit-stepper-row' }, less, field, more)));
        }
        const total = el('strong', { class: 'cargo-fit-total', 'data-fit-total': '' });
        const clear = el('button', { type: 'button', class: 'v-btn', 'data-fit-act': 'clear', 'data-k': 'fit-clear' }, t('clear'));
        const share = el('button', { type: 'button', class: 'v-btn', 'data-fit-act': 'share', 'data-k': 'fit-share' }, t('share'));
        const status = el('p', { class: 'cargo-fit-note cargo-fit-status', role: 'status' });
        const note = el('div', { class: 'cargo-fit-notes' });
        const compare = el('section', { class: 'cargo-fit-comparebox', 'aria-label': t('compareTitle'), hidden: true });
        const resultsBox = el('div', { class: 'cargo-fit-results' });
        const how = el('details', { class: 'cargo-fit-how' }, el('summary', {}, t('howTitle')),
            el('ul', {}, ['how1', 'how2', 'how3', 'how4', 'how5'].map((key) => el('li', {}, t(key)))));
        // "게임 자료 기준" 줄은 시세 화면 바닥에 이미 있다 (같은 cargo.json) — 여기서 한 번 더 적지 않는다.
        parts = { fields, minus, plus, total, clear, share, status, note, compare, results: resultsBox, how };
        node.replaceChildren(
            el('h3', { id: 'cargo-fit-title' }, t('title')),
            el('p', { class: 'cargo-fit-note' }, t('lead')),
            steppers,
            el('div', { class: 'cargo-fit-bar' }, total, clear, share),
            status, note, compare, resultsBox, how);
    }

    function render() {
        if (!node || !ctx) return;
        const lang = H().lang();
        if (!parts || lang !== lastLang) { lastLang = lang; translate = null; const open = parts && parts.how.open; build(); if (open) parts.how.open = true; }
        drawTotals();
        drawCompare();
        drawResults();
    }

    function setCount(size, count) {
        const next = { ...state.mix, [size]: Math.max(0, Math.min(MAX_COUNT, Math.floor(Number(count) || 0))) };
        state.mix = cleanMix(next);
        state.est = false;       // 손으로 고치면 더는 계약에서 추정한 값이 아니다
        state.status = '';
        state.limit = PAGE;
        push();
        render();
    }

    function onClick(event) {
        const step = event.target.closest('[data-fit-step]');
        if (step && node.contains(step)) {
            const size = Number(step.getAttribute('data-size'));
            setCount(size, (state.mix[size] || 0) + Number(step.getAttribute('data-fit-step')));
            // 0 이 되어 "빼기"가 꺼지면 초점을 그 칸의 숫자로 옮긴다 (초점이 사라지지 않게).
            if (step.disabled) parts.fields.get(size).focus({ preventScroll: true });
            return;
        }
        const compare = event.target.closest('[data-fit-compare]');
        if (compare && node.contains(compare)) {
            const id = compare.getAttribute('data-fit-compare');
            const key = compare.getAttribute('data-k');
            state.status = '';
            if (state.cmp.includes(id)) state.cmp = state.cmp.filter((item) => item !== id);
            else if (state.cmp.length >= MAX_COMPARE) state.status = t('compareFull', { n: MAX_COMPARE });
            else state.cmp = [...state.cmp, id];
            push();
            render();
            const again = node.querySelector(`[data-k="${CSS.escape(key)}"]`) || node.querySelector(`[data-k="fit-cmp-${CSS.escape(id)}"]`) || node.querySelector(`[data-k="fit-cmp-mine-${CSS.escape(id)}"]`);
            if (again) again.focus({ preventScroll: true });
            return;
        }
        const target = event.target.closest('[data-fit-act]');
        if (!target || !node.contains(target)) return;
        const act = target.getAttribute('data-fit-act');
        const key = target.getAttribute('data-k');
        state.status = '';
        if (act === 'clear') {
            state.mix = {}; state.est = false; state.limit = PAGE;
            push(); render();
            parts.fields.get(SIZES[0]).focus({ preventScroll: true });
            return;
        }
        if (act === 'share') {
            Promise.resolve(ctx.share ? ctx.share() : false).then((ok) => { state.status = t(ok ? 'copied' : 'copyFailed'); if (parts) parts.status.textContent = state.status; });
            return;
        }
        if (act === 'cmp-clear') { state.cmp = []; push(); render(); return; }
        if (act === 'all' || act === 'fit') { state.fit = act === 'fit'; state.limit = PAGE; push(); render(); }
        if (act === 'more') {
            const before = parts.results.querySelectorAll('.cargo-fit-row').length;
            state.limit += PAGE * 2;
            render();
            const next = parts.results.querySelectorAll('.cargo-fit-row a')[before];
            if (next) next.focus({ preventScroll: true });
            return;
        }
        const again = key ? node.querySelector(`[data-k="${CSS.escape(key)}"]`) : null;
        if (again) again.focus({ preventScroll: true });
    }

    function onInput(event) {
        const field = event.target.closest('[data-fit-count]');
        if (!field || !node.contains(field)) return;
        const digits = field.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 3);
        if (digits !== field.value) field.value = digits;
        setCount(Number(field.getAttribute('data-fit-count')), Number(digits) || 0);
    }
    function onBlur(event) {
        const field = event.target.closest && event.target.closest('[data-fit-count]');
        if (field) field.value = String(state.mix[Number(field.getAttribute('data-fit-count'))] || 0);
    }
    function onFocus(event) {
        const field = event.target.closest && event.target.closest('[data-fit-count]');
        if (field && typeof field.select === 'function') field.select();
    }

    /**
     * host = js/market.js 가 만든 빈 자리. ctx = {
     *   ships, boxes, name(id), holdHref(id), params: { mix, est, min, fit, cmp }, box, capacity, myShip,
     *   onChange(params)  주소에 적을 값이 바뀌었을 때, share() → Promise<boolean>
     * }
     * 시세 화면은 그릴 때마다 HTML 을 통째로 바꾸므로, 한 번 만든 뿌리를 새 자리로 옮겨 넣는다 (입력 중인 칸이 유지된다).
     */
    function mount(host, context) {
        if (!host || !context) return;
        ctx = context;
        if (!node) {
            node = el('section', { class: 'cargo-fit-panel', 'aria-labelledby': 'cargo-fit-title' });
            node.addEventListener('click', onClick);
            node.addEventListener('input', onInput);
            node.addEventListener('focusout', onBlur);
            node.addEventListener('focusin', onFocus);
        }
        const p = context.params || {};
        const key = JSON.stringify([p.mix || '', p.est || '', p.min || '', p.fit || '', p.cmp || '']);
        if (key !== lastKey) {
            lastKey = key;
            const before = formatMix(state.mix);
            state.mix = parseMix(p.mix);
            state.est = String(p.est) === '1';
            state.least = String(p.min) === '1';
            state.fit = String(p.fit) === '1';
            state.cmp = [...new Set(String(p.cmp || '').split(',').filter((id) => /^[\w-]{1,60}$/.test(id)))].slice(0, MAX_COMPARE);
            if (before !== formatMix(state.mix)) state.limit = PAGE;
        }
        if (node.parentNode !== host) host.replaceChildren(node);
        render();
    }

    window.VOLT_CARGO_FIT = { SIZES, MAX_COMPARE, parseMix, formatMix, mixTotal, check, mount };
})();
